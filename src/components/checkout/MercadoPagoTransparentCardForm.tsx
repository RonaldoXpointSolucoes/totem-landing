"use client";

import React, { useEffect, useRef, useState } from "react";
import {
  Check,
  CreditCard,
  ExternalLink,
  Loader2,
  Lock,
  QrCode,
  ShieldCheck,
  Sparkles,
  AlertCircle,
  CheckCircle2,
  Building2,
} from "lucide-react";
import {
  buildLocalInstallmentPlansFromCardCharge,
  formatBRL,
  InstallmentPlanOption,
} from "@/modules/pricing/pricingEngine";
import { Button, Card } from "@/components/ui";

declare global {
  interface Window {
    MercadoPago?: any;
    MP_DEVICE_SESSION_ID?: string;
  }
}

interface IssuerOption {
  id: string;
  name: string;
  thumbnail?: string;
}

interface BrandInfo {
  id: string;
  name: string;
  thumbnail?: string;
}

export interface MercadoPagoTransparentCardFormProps {
  orderId: string;
  orderNumber: string;
  statusToken: string;
  cardBaseAmountCents: number;
  pixAmountCents: number;
  initialInstallments: number;
  defaultCardholderName: string;
  defaultEmail: string;
  defaultDocument: string;
  defaultPersonType: "individual" | "company";
  checkoutProUrl?: string;
  isBusyExternal?: boolean;
  externalNotice?: string;
  onInstallmentsChange?: (installments: number) => void;
  onPaymentSuccess: (result: {
    paymentId: string;
    installments: number;
    paidAt?: string;
  }) => void;
  onSwitchToPix: () => void;
  onOpenCheckoutPro: (installments: number) => void;
}

const MP_SDK_SRC = "https://sdk.mercadopago.com/js/v2";
const MP_SECURITY_SRC = "https://www.mercadopago.com/v2/security.js";

function loadExternalScript(
  src: string,
  attrs?: Record<string, string>,
  timeoutMs = 10000
): Promise<void> {
  return new Promise((resolve, reject) => {
    if (typeof window === "undefined") return reject(new Error("SSR"));
    if (src === MP_SDK_SRC && typeof window.MercadoPago === "function") {
      resolve();
      return;
    }
    if (src === MP_SECURITY_SRC && window.MP_DEVICE_SESSION_ID) {
      resolve();
      return;
    }

    const existing = window.document.querySelector(
      `script[src="${src}"]`
    ) as HTMLScriptElement | null;
    if (existing) {
      if (existing.dataset.loaded === "1") {
        resolve();
        return;
      }
      const timer = setTimeout(() => {
        if (src === MP_SECURITY_SRC) resolve();
        else reject(new Error(`Timeout ao carregar ${src}`));
      }, timeoutMs);
      existing.addEventListener(
        "load",
        () => {
          clearTimeout(timer);
          resolve();
        },
        { once: true }
      );
      existing.addEventListener(
        "error",
        () => {
          clearTimeout(timer);
          reject(new Error(`Falha ao carregar ${src}`));
        },
        { once: true }
      );
      return;
    }

    const timer = setTimeout(() => {
      if (src === MP_SECURITY_SRC) resolve();
      else reject(new Error(`Timeout ao carregar ${src}`));
    }, timeoutMs);

    const script = window.document.createElement("script");
    script.src = src;
    script.async = true;
    if (attrs) {
      for (const [k, v] of Object.entries(attrs)) {
        script.setAttribute(k, v);
      }
    }
    script.onload = () => {
      clearTimeout(timer);
      script.dataset.loaded = "1";
      resolve();
    };
    script.onerror = () => {
      clearTimeout(timer);
      reject(new Error(`Falha ao carregar ${src}`));
    };
    window.document.head.appendChild(script);
  });
}

function maskCpfCnpj(raw: string, type: "CPF" | "CNPJ"): string {
  const digits = raw.replace(/\D/g, "");
  if (type === "CNPJ") {
    return digits
      .slice(0, 14)
      .replace(/^(\d{2})(\d)/, "$1.$2")
      .replace(/^(\d{2})\.(\d{3})(\d)/, "$1.$2.$3")
      .replace(/\.(\d{3})(\d)/, ".$1/$2")
      .replace(/(\d{4})(\d)/, "$1-$2");
  }
  return digits
    .slice(0, 11)
    .replace(/(\d{3})(\d)/, "$1.$2")
    .replace(/(\d{3})(\d)/, "$1.$2")
    .replace(/(\d{3})(\d{1,2})$/, "$1-$2");
}

function translateCardTokenError(err: any): string {
  const rawList = Array.isArray(err) ? err : [err];
  const messages = rawList
    .map((item) => {
      const code = String(item?.code || item?.cause || "").toLowerCase();
      const field = String(item?.field || "").toLowerCase();
      if (code.includes("205") || field.includes("cardnumber")) {
        return "Confira o número completo do cartão.";
      }
      if (code.includes("208") || code.includes("209") || field.includes("expiration")) {
        return "Confira o mês e ano de validade do cartão (MM/AA).";
      }
      if (code.includes("224") || field.includes("security")) {
        return "Informe o código de segurança (CVV) no verso do cartão.";
      }
      if (code.includes("221") || field.includes("cardholder")) {
        return "Informe o nome completo impresso no cartão.";
      }
      if (code.includes("214") || code.includes("324") || field.includes("identification")) {
        return "Informe um CPF ou CNPJ válido do titular do cartão.";
      }
      return String(item?.message || "");
    })
    .filter(Boolean);

  if (messages.length > 0) {
    return Array.from(new Set(messages)).join(" ");
  }
  return "Confira os dados do cartão (número, validade, CVV, nome e CPF/CNPJ do titular) e tente novamente.";
}

export const MercadoPagoTransparentCardForm: React.FC<
  MercadoPagoTransparentCardFormProps
> = ({
  orderId,
  orderNumber,
  statusToken,
  cardBaseAmountCents,
  pixAmountCents,
  initialInstallments,
  defaultCardholderName,
  defaultEmail,
  defaultDocument,
  defaultPersonType,
  checkoutProUrl,
  isBusyExternal = false,
  externalNotice = "",
  onInstallmentsChange,
  onPaymentSuccess,
  onSwitchToPix,
  onOpenCheckoutPro,
}) => {
  const clampedInitial = Math.max(
    1,
    Math.min(10, Math.round(Number(initialInstallments) || 1))
  );

  const [selectedInstallments, setSelectedInstallments] =
    useState<number>(clampedInitial);
  const [plans, setPlans] = useState<InstallmentPlanOption[]>(() =>
    buildLocalInstallmentPlansFromCardCharge(cardBaseAmountCents, 10)
  );
  const [publicKey, setPublicKey] = useState<string>("");
  const [isLoadingInstallments, setIsLoadingInstallments] = useState<boolean>(true);
  const [installmentsSource, setInstallmentsSource] = useState<string>("local");

  const [sdkReady, setSdkReady] = useState<boolean>(false);
  const [sdkError, setSdkError] = useState<string | null>(null);

  const [cardholderName, setCardholderName] = useState<string>(
    defaultCardholderName || ""
  );
  const [identificationType, setIdentificationType] = useState<"CPF" | "CNPJ">(
    defaultPersonType === "company" ? "CNPJ" : "CPF"
  );
  const [identificationNumber, setIdentificationNumber] = useState<string>(() =>
    maskCpfCnpj(
      defaultDocument || "",
      defaultPersonType === "company" ? "CNPJ" : "CPF"
    )
  );
  const [payerEmail, setPayerEmail] = useState<string>(defaultEmail || "");

  const [detectedBrand, setDetectedBrand] = useState<BrandInfo | null>(null);
  const [issuers, setIssuers] = useState<IssuerOption[]>([]);
  const [selectedIssuerId, setSelectedIssuerId] = useState<string>("");

  const [focusedField, setFocusedField] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<{
    cardNumber?: string;
    expirationDate?: string;
    securityCode?: string;
  }>({});

  const [isProcessing, setIsProcessing] = useState<boolean>(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [gatewayWarning, setGatewayWarning] = useState<string | null>(null);
  const [threeDsChallenge, setThreeDsChallenge] = useState<{
    externalResourceUrl: string;
    creq: string;
    paymentId: string;
  } | null>(null);

  const mpRef = useRef<any>(null);
  const fieldsControllerRef = useRef<any>(null);
  const mountedElementsRef = useRef<any[]>([]);
  const threeDsFormSubmittedRef = useRef<string>("");

  // Atualiza plano padrão caso o valor mude
  useEffect(() => {
    setPlans(buildLocalInstallmentPlansFromCardCharge(cardBaseAmountCents, 10));
  }, [cardBaseAmountCents]);

  // Busca tabela real de parcelas e public_key do Mercado Pago via BFF
  useEffect(() => {
    let cancelled = false;
    setIsLoadingInstallments(true);

    fetch(
      `/api/checkout/installments?amountCents=${encodeURIComponent(
        String(cardBaseAmountCents)
      )}`,
      { cache: "no-store" }
    )
      .then((res) => res.json())
      .then((data) => {
        if (cancelled) return;
        if (data?.ok && Array.isArray(data.plans) && data.plans.length > 0) {
          setPlans(data.plans);
          setInstallmentsSource(data.source || "mercadopago_live");
        }
        if (data?.publicKey) {
          setPublicKey(String(data.publicKey));
        } else {
          setSdkError(
            "Formulário direto de cartão indisponível nesta configuração. Utilize o botão do Mercado Pago abaixo."
          );
        }
      })
      .catch(() => {
        if (!cancelled) {
          setSdkError(
            "Não foi possível conectar ao serviço direto de cartão. Use a opção Mercado Pago abaixo ou Pix."
          );
        }
      })
      .finally(() => {
        if (!cancelled) setIsLoadingInstallments(false);
      });

    return () => {
      cancelled = true;
    };
  }, [cardBaseAmountCents]);

  // Inicializa SDK JS v2 Secure Fields + Anti-fraude security.js
  useEffect(() => {
    if (!publicKey) return;
    let cancelled = false;

    const cleanupFields = () => {
      for (const el of mountedElementsRef.current) {
        try {
          el?.unmount?.();
        } catch {}
      }
      mountedElementsRef.current = [];
      for (const id of [
        "mp-sf-card-number",
        "mp-sf-expiration-date",
        "mp-sf-security-code",
      ]) {
        const container = window.document.getElementById(id);
        if (container) container.innerHTML = "";
      }
    };

    async function initMercadoPagoFields() {
      try {
        await Promise.all([
          loadExternalScript(MP_SDK_SRC),
          loadExternalScript(MP_SECURITY_SRC, { view: "checkout" }).catch(
            () => {}
          ),
        ]);

        if (cancelled) return;
        if (typeof window.MercadoPago !== "function") {
          throw new Error("MercadoPago SDK v2 indisponível.");
        }

        cleanupFields();

        const isDark =
          window.document.documentElement.classList.contains("dark");
        const fieldStyle = {
          fontSize: "15px",
          fontFamily:
            'ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
          fontWeight: "600",
          color: isDark ? "#f8fafc" : "#0f172a",
          placeholder: {
            color: isDark ? "#64748b" : "#94a3b8",
          },
        };

        const mp = new window.MercadoPago(publicKey, { locale: "pt-BR" });
        mpRef.current = mp;
        fieldsControllerRef.current = mp.fields;

        const cardNumberEl = mp.fields
          .create("cardNumber", {
            placeholder: "0000 0000 0000 0000",
            style: fieldStyle,
          })
          .mount("mp-sf-card-number");

        const expirationEl = mp.fields
          .create("expirationDate", {
            placeholder: "MM/AA",
            style: fieldStyle,
          })
          .mount("mp-sf-expiration-date");

        const securityEl = mp.fields
          .create("securityCode", {
            placeholder: "CVV",
            style: fieldStyle,
          })
          .mount("mp-sf-security-code");

        mountedElementsRef.current = [cardNumberEl, expirationEl, securityEl];

        // Eventos visuais de foco & validação
        cardNumberEl.on("focus", () => setFocusedField("cardNumber"));
        cardNumberEl.on("blur", () =>
          setFocusedField((prev) => (prev === "cardNumber" ? null : prev))
        );
        expirationEl.on("focus", () => setFocusedField("expirationDate"));
        expirationEl.on("blur", () =>
          setFocusedField((prev) => (prev === "expirationDate" ? null : prev))
        );
        securityEl.on("focus", () => setFocusedField("securityCode"));
        securityEl.on("blur", () =>
          setFocusedField((prev) => (prev === "securityCode" ? null : prev))
        );

        cardNumberEl.on("validityChange", (data: any) => {
          const msgs = Array.isArray(data?.errorMessages)
            ? data.errorMessages
            : [];
          setFieldErrors((prev) => ({
            ...prev,
            cardNumber: msgs[0]?.message || undefined,
          }));
        });
        expirationEl.on("validityChange", (data: any) => {
          const msgs = Array.isArray(data?.errorMessages)
            ? data.errorMessages
            : [];
          setFieldErrors((prev) => ({
            ...prev,
            expirationDate: msgs[0]?.message || undefined,
          }));
        });
        securityEl.on("validityChange", (data: any) => {
          const msgs = Array.isArray(data?.errorMessages)
            ? data.errorMessages
            : [];
          setFieldErrors((prev) => ({
            ...prev,
            securityCode: msgs[0]?.message || undefined,
          }));
        });

        // Detecção de bandeira (BIN), banco emissor e atualização em tempo real das parcelas
        cardNumberEl.on("binChange", async (data: any) => {
          if (cancelled) return;
          const bin = String(data?.bin || "").replace(/\D/g, "");
          if (bin.length < 6) {
            setDetectedBrand(null);
            setIssuers([]);
            setSelectedIssuerId("");
            return;
          }

          try {
            const pmData = await mp.getPaymentMethods({ bin });
            const creditPm =
              (pmData?.results || []).find(
                (r: any) => r?.payment_type_id === "credit_card"
              ) || pmData?.results?.[0];

            if (!cancelled && creditPm?.id) {
              setDetectedBrand({
                id: String(creditPm.id),
                name: String(creditPm.name || creditPm.id).toUpperCase(),
                thumbnail:
                  creditPm.secure_thumbnail || creditPm.thumbnail || undefined,
              });

              // Carrega bancos emissores para o BIN
              try {
                const issuersList = await mp.getIssuers({
                  paymentMethodId: creditPm.id,
                  bin,
                });
                if (!cancelled && Array.isArray(issuersList)) {
                  const mappedIssuers: IssuerOption[] = issuersList.map(
                    (iss: any) => ({
                      id: String(iss.id),
                      name: String(iss.name || "Banco Emissor"),
                      thumbnail: iss.secure_thumbnail || iss.thumbnail,
                    })
                  );
                  setIssuers(mappedIssuers);
                  if (mappedIssuers[0]?.id) {
                    setSelectedIssuerId(mappedIssuers[0].id);
                  }
                }
              } catch {}

              // Carrega tabela exata de parcelas para este cartão / BIN
              try {
                const instRes = await mp.getInstallments({
                  amount: (cardBaseAmountCents / 100).toFixed(2),
                  bin,
                  paymentTypeId: "credit_card",
                });
                const firstInst = Array.isArray(instRes) ? instRes[0] : null;
                if (!cancelled && firstInst?.issuer?.id) {
                  setSelectedIssuerId((prev) => prev || String(firstInst.issuer.id));
                }
                const payerCosts = Array.isArray(firstInst?.payer_costs)
                  ? firstInst.payer_costs
                  : [];
                const liveBinPlans: InstallmentPlanOption[] = payerCosts
                  .filter(
                    (p: any) =>
                      Number(p?.installments) >= 1 &&
                      Number(p?.installments) <= 10
                  )
                  .map((p: any) => {
                    const n = Number(p.installments);
                    const ratePercent = Number(
                      Number(p.installment_rate || 0).toFixed(2)
                    );
                    return {
                      installments: n,
                      ratePercent,
                      installmentAmountCents: Math.round(
                        Number(p.installment_amount || 0) * 100
                      ),
                      totalAmountCents: Math.round(
                        Number(p.total_amount || 0) * 100
                      ),
                      hasInterest: n > 1 && ratePercent > 0,
                      recommendedMessage: p.recommended_message,
                    };
                  });

                if (!cancelled && liveBinPlans.length > 0) {
                  setPlans(liveBinPlans);
                  setInstallmentsSource("mercadopago_bin_live");
                  setSelectedInstallments((curr) => {
                    const stillValid = liveBinPlans.some(
                      (p) => p.installments === curr
                    );
                    if (stillValid) return curr;
                    return liveBinPlans[liveBinPlans.length - 1].installments;
                  });
                }
              } catch {}
            }
          } catch {}
        });

        if (!cancelled) {
          setSdkReady(true);
          setSdkError(null);
        }
      } catch (err: any) {
        if (!cancelled) {
          console.warn("[MercadoPago Transparent] Erro ao montar campos:", err);
          setSdkError(
            "Não foi possível inicializar os campos criptografados do cartão neste navegador. Você pode finalizar normalmente pelo link seguro do Mercado Pago abaixo."
          );
          setSdkReady(false);
        }
      }
    }

    initMercadoPagoFields();

    return () => {
      cancelled = true;
      cleanupFields();
    };
  }, [publicKey, cardBaseAmountCents]);

  // Submete form oculto para abrir desafio 3DS 2.0 dentro do iframe quando exigido pelo banco
  useEffect(() => {
    if (!threeDsChallenge || threeDsFormSubmittedRef.current === threeDsChallenge.paymentId) {
      return;
    }
    threeDsFormSubmittedRef.current = threeDsChallenge.paymentId;
    const form = window.document.createElement("form");
    form.method = "POST";
    form.action = threeDsChallenge.externalResourceUrl;
    form.target = "mp-3ds-challenge-iframe";

    const creqInput = window.document.createElement("input");
    creqInput.type = "hidden";
    creqInput.name = "creq";
    creqInput.value = threeDsChallenge.creq;
    form.appendChild(creqInput);

    window.document.body.appendChild(form);
    form.submit();
    form.remove();
  }, [threeDsChallenge]);

  const activePlan =
    plans.find((p) => p.installments === selectedInstallments) || plans[0];

  const handleSelectPlan = (n: number) => {
    setSelectedInstallments(n);
    onInstallmentsChange?.(n);
  };

  const handleTransparentSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    setGatewayWarning(null);

    if (!fieldsControllerRef.current || !sdkReady) {
      return setFormError(
        "Os campos seguros do cartão ainda estão carregando. Aguarde um instante ou use o botão do Mercado Pago abaixo."
      );
    }

    if (cardholderName.trim().length < 3) {
      return setFormError("Informe o nome completo impresso no cartão.");
    }

    const cleanDoc = identificationNumber.replace(/\D/g, "");
    if (
      (identificationType === "CPF" && cleanDoc.length !== 11) ||
      (identificationType === "CNPJ" && cleanDoc.length !== 14)
    ) {
      return setFormError(
        `Informe um ${identificationType} válido do titular do cartão.`
      );
    }

    if (!payerEmail.trim() || !payerEmail.includes("@")) {
      return setFormError("Informe um e-mail válido para o comprovante.");
    }

    setIsProcessing(true);

    try {
      const cardToken = await fieldsControllerRef.current.createCardToken({
        cardholderName: cardholderName.trim().toUpperCase(),
        identificationType,
        identificationNumber: cleanDoc,
      });

      if (!cardToken?.id) {
        throw new Error(
          "Não foi possível criptografar os dados do cartão. Confira os campos e tente novamente."
        );
      }

      const resolvedMethodId = detectedBrand?.id || "visa";
      const res = await fetch("/api/checkout/card-payment", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          orderId,
          statusToken,
          token: cardToken.id,
          installments: selectedInstallments,
          paymentMethodId: resolvedMethodId,
          issuerId: selectedIssuerId || undefined,
          payerEmail: payerEmail.trim().toLowerCase(),
          identificationType,
          identificationNumber: cleanDoc,
          cardholderName: cardholderName.trim().toUpperCase(),
          deviceSessionId: window.MP_DEVICE_SESSION_ID || undefined,
          attemptKey: String(Date.now()),
        }),
      });

      const data = await res.json();

      if (!res.ok) {
        throw new Error(
          data?.error ||
            "Não foi possível concluir o pagamento no cartão. Tente novamente."
        );
      }

      if (data.isPaid) {
        onPaymentSuccess({
          paymentId: String(data.paymentId || ""),
          installments: Number(data.installments || selectedInstallments),
          paidAt: data.paidAt || new Date().toISOString(),
        });
        return;
      }

      if (
        data.status === "pending" &&
        data.statusDetail === "pending_challenge" &&
        data.threeDsInfo?.external_resource_url &&
        data.threeDsInfo?.creq
      ) {
        setThreeDsChallenge({
          externalResourceUrl: data.threeDsInfo.external_resource_url,
          creq: data.threeDsInfo.creq,
          paymentId: String(data.paymentId || ""),
        });
        setGatewayWarning(
          "Seu banco solicitou uma rápida verificação de segurança (3DS). Conclua a validação abaixo para aprovar."
        );
        return;
      }

      if (data.rejected) {
        setFormError(
          data?.translation?.customerMessage ||
            "O pagamento não foi autorizado pelo emissor do cartão. Confira os dados, tente outro cartão ou alterne para Pix."
        );
        return;
      }

      // in_process / análise de segurança
      setGatewayWarning(
        data?.translation?.customerMessage ||
          "Seu pagamento foi enviado e está em análise instantânea pelo Mercado Pago. Esta tela atualizará automaticamente em instantes."
      );
    } catch (err: any) {
      const msg = err?.message
        ? err.message
        : translateCardTokenError(err);
      setFormError(msg);
    } finally {
      setIsProcessing(false);
    }
  };

  return (
    <div className="max-w-2xl mx-auto space-y-5">
      <Card className="p-5 sm:p-7 border-black/10 dark:border-slate-800 bg-white/95 dark:bg-slate-900/90 backdrop-blur-xl shadow-lg dark:shadow-2xl rounded-3xl space-y-6">
        {/* Cabeçalho do Pagamento Transparente */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-black/10 dark:border-slate-800">
          <div className="space-y-1">
            <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-indigo-500/10 border border-indigo-500/25 text-indigo-700 dark:text-indigo-300 text-[10px] font-black uppercase tracking-wider">
              <Lock className="w-3 h-3 shrink-0" />
              <span>Checkout Transparente Seguro • Mercado Pago</span>
            </div>
            <h1 className="text-xl sm:text-2xl font-black text-[#1d1d1f] dark:text-white tracking-tight">
              Cartão de Crédito em até 10x
            </h1>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Pedido <strong className="font-mono text-[#0071e3] dark:text-cyan-400">{orderNumber}</strong> • Pague direto aqui com aprovação imediata
            </p>
          </div>

          {/* Valor Base & Parcela Selecionada */}
          <div className="p-3 rounded-2xl bg-slate-50 dark:bg-slate-950/80 border border-black/10 dark:border-slate-800 sm:text-right shrink-0">
            <span className="text-[10px] font-black uppercase tracking-wider text-slate-400 block">
              Plano Escolhido
            </span>
            <span className="text-lg sm:text-xl font-black text-[#0071e3] dark:text-cyan-400 block leading-tight">
              {selectedInstallments}x de {formatBRL(activePlan?.installmentAmountCents || cardBaseAmountCents)}
            </span>
            <span className="text-[11px] text-slate-500 dark:text-slate-400 font-medium">
              {activePlan?.hasInterest
                ? `Total c/ juros MP: ${formatBRL(activePlan.totalAmountCents)}`
                : `Sem acréscimo de parcelamento (${formatBRL(cardBaseAmountCents)})`}
            </span>
          </div>
        </div>

        {(externalNotice || gatewayWarning) && (
          <div className="p-3.5 rounded-2xl bg-amber-500/10 border border-amber-500/35 text-xs text-amber-800 dark:text-amber-200 flex items-start gap-2.5">
            <AlertCircle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
            <div className="space-y-1">
              <p className="font-bold">Aviso sobre o pagamento</p>
              <p>{gatewayWarning || externalNotice}</p>
            </div>
          </div>
        )}

        {/* Desafio 3DS 2.0 quando exigido pelo banco emissor */}
        {threeDsChallenge && (
          <div className="p-4 rounded-2xl bg-blue-50/80 dark:bg-slate-950 border border-blue-200 dark:border-indigo-500/40 space-y-3 text-center">
            <p className="text-xs font-extrabold text-[#1d1d1f] dark:text-white">
              Confirmação de Segurança do Seu Banco (3D Secure)
            </p>
            <iframe
              id="mp-3ds-challenge-iframe"
              name="mp-3ds-challenge-iframe"
              title="Autenticação de Segurança do Cartão"
              className="w-full h-[420px] rounded-xl border border-black/10 bg-white"
            />
          </div>
        )}

        {/* Seletor Interativo de Parcelas (1x a 10x) SEMPRE VISÍVEL */}
        <div className="space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <label
              htmlFor="transparent-installments-select"
              className="text-xs sm:text-sm font-extrabold text-[#1d1d1f] dark:text-white flex items-center gap-1.5"
            >
              <Sparkles className="w-4 h-4 text-[#0071e3] dark:text-cyan-400 shrink-0" />
              <span>Escolha a quantidade de parcelas (1x a 10x):</span>
            </label>
            <span className="text-[10px] font-bold text-slate-500 dark:text-slate-400 flex items-center gap-1">
              {isLoadingInstallments ? (
                <>
                  <Loader2 className="w-3 h-3 animate-spin" /> Atualizando taxas...
                </>
              ) : (
                <>
                  <CheckCircle2 className="w-3 h-3 text-emerald-500" />
                  {installmentsSource.includes("bin")
                    ? `Taxas ao vivo p/ ${detectedBrand?.name || "seu cartão"}`
                    : "Tabela oficial Mercado Pago"}
                </>
              )}
            </span>
          </div>

          {/* Grid Clicável 1x a 10x Mobile-First */}
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
            {plans.map((plan) => {
              const isSelected = selectedInstallments === plan.installments;
              return (
                <button
                  key={plan.installments}
                  type="button"
                  onClick={() => handleSelectPlan(plan.installments)}
                  className={`min-h-[54px] p-2.5 rounded-2xl border text-left transition-all cursor-pointer active:scale-95 flex flex-col justify-between ${
                    isSelected
                      ? "border-[#0071e3] bg-blue-50/90 dark:bg-indigo-950/60 ring-2 ring-[#0071e3]/35 shadow-sm"
                      : "border-black/10 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 hover:border-black/25 dark:hover:border-slate-600"
                  }`}
                >
                  <div className="flex items-center justify-between gap-1">
                    <span
                      className={`text-xs font-black ${
                        isSelected
                          ? "text-[#0071e3] dark:text-cyan-300"
                          : "text-slate-800 dark:text-slate-200"
                      }`}
                    >
                      {plan.installments}x
                    </span>
                    {!plan.hasInterest ? (
                      <span className="text-[9px] font-black px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-700 dark:text-emerald-300">
                        SEM JUROS
                      </span>
                    ) : isSelected ? (
                      <Check className="w-3.5 h-3.5 text-[#0071e3] dark:text-cyan-400 shrink-0" />
                    ) : null}
                  </div>
                  <div className="mt-1">
                    <div className="text-xs font-extrabold text-[#1d1d1f] dark:text-white leading-tight">
                      {formatBRL(plan.installmentAmountCents)}
                    </div>
                    <div className="text-[9px] text-slate-500 dark:text-slate-400 truncate">
                      {plan.hasInterest ? `Tot. ${formatBRL(plan.totalAmountCents)}` : "1x no cartão"}
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Formulário Direto PCI-Compliant (Secure Fields Mercado Pago) */}
        {!sdkError ? (
          <form onSubmit={handleTransparentSubmit} className="space-y-4">
            <div className="p-4 rounded-2xl bg-slate-50/80 dark:bg-slate-950/70 border border-black/10 dark:border-slate-800 space-y-4">
              {/* Número do Cartão */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-bold text-slate-700 dark:text-slate-300 flex items-center gap-1.5">
                    <CreditCard className="w-3.5 h-3.5 text-[#0071e3]" />
                    <span>Número do Cartão de Crédito *</span>
                  </label>
                  {detectedBrand && (
                    <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full bg-white dark:bg-slate-900 border border-black/10 dark:border-slate-700 text-[10px] font-black text-slate-800 dark:text-slate-200">
                      {detectedBrand.thumbnail && (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={detectedBrand.thumbnail}
                          alt={detectedBrand.name}
                          className="h-3.5 w-auto object-contain"
                        />
                      )}
                      <span>{detectedBrand.name}</span>
                    </span>
                  )}
                </div>
                <div
                  className={`h-12 px-3.5 rounded-xl bg-white dark:bg-slate-900 border transition-all flex items-center ${
                    fieldErrors.cardNumber
                      ? "border-rose-500 ring-2 ring-rose-500/20"
                      : focusedField === "cardNumber"
                      ? "border-[#0071e3] ring-4 ring-[#0071e3]/15"
                      : "border-black/15 dark:border-slate-700"
                  }`}
                >
                  <div id="mp-sf-card-number" className="w-full h-8" />
                </div>
                {fieldErrors.cardNumber && (
                  <p className="text-[11px] font-semibold text-rose-500">
                    {fieldErrors.cardNumber}
                  </p>
                )}
              </div>

              {/* Validade + CVV */}
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <label className="text-xs font-bold text-slate-700 dark:text-slate-300 block">
                    Validade (MM/AA) *
                  </label>
                  <div
                    className={`h-12 px-3.5 rounded-xl bg-white dark:bg-slate-900 border transition-all flex items-center ${
                      fieldErrors.expirationDate
                        ? "border-rose-500 ring-2 ring-rose-500/20"
                        : focusedField === "expirationDate"
                        ? "border-[#0071e3] ring-4 ring-[#0071e3]/15"
                        : "border-black/15 dark:border-slate-700"
                    }`}
                  >
                    <div id="mp-sf-expiration-date" className="w-full h-8" />
                  </div>
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-bold text-slate-700 dark:text-slate-300 block">
                    Código (CVV) *
                  </label>
                  <div
                    className={`h-12 px-3.5 rounded-xl bg-white dark:bg-slate-900 border transition-all flex items-center ${
                      fieldErrors.securityCode
                        ? "border-rose-500 ring-2 ring-rose-500/20"
                        : focusedField === "securityCode"
                        ? "border-[#0071e3] ring-4 ring-[#0071e3]/15"
                        : "border-black/15 dark:border-slate-700"
                    }`}
                  >
                    <div id="mp-sf-security-code" className="w-full h-8" />
                  </div>
                </div>
              </div>

              {/* Banco Emissor (exibido quando houver múltiplas opções para o BIN) */}
              {issuers.length > 1 && (
                <div className="space-y-1.5">
                  <label
                    htmlFor="mp-card-issuer"
                    className="text-xs font-bold text-slate-700 dark:text-slate-300 flex items-center gap-1.5"
                  >
                    <Building2 className="w-3.5 h-3.5 text-slate-400" />
                    <span>Banco Emissor do Cartão *</span>
                  </label>
                  <select
                    id="mp-card-issuer"
                    value={selectedIssuerId}
                    onChange={(e) => setSelectedIssuerId(e.target.value)}
                    className="w-full h-11 px-3 rounded-xl bg-white dark:bg-slate-900 border border-black/15 dark:border-slate-700 text-xs sm:text-sm font-semibold text-slate-900 dark:text-white focus:outline-none focus:border-[#0071e3]"
                  >
                    {issuers.map((iss) => (
                      <option key={iss.id} value={iss.id}>
                        {iss.name}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {/* Nome do Titular + Documento */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <label
                    htmlFor="mp-cardholder-name"
                    className="text-xs font-bold text-slate-700 dark:text-slate-300 block"
                  >
                    Nome Impresso no Cartão *
                  </label>
                  <input
                    id="mp-cardholder-name"
                    type="text"
                    required
                    placeholder="COMO ESTÁ NO CARTÃO"
                    value={cardholderName}
                    onChange={(e) => setCardholderName(e.target.value)}
                    className="w-full h-11 px-3.5 rounded-xl bg-white dark:bg-slate-900 border border-black/15 dark:border-slate-700 text-xs sm:text-sm font-semibold uppercase text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:border-[#0071e3]"
                  />
                </div>

                <div className="space-y-1.5">
                  <label
                    htmlFor="mp-cardholder-doc"
                    className="text-xs font-bold text-slate-700 dark:text-slate-300 block"
                  >
                    CPF ou CNPJ do Titular *
                  </label>
                  <div className="flex gap-1.5">
                    <select
                      aria-label="Tipo de documento"
                      value={identificationType}
                      onChange={(e) => {
                        const next = e.target.value === "CNPJ" ? "CNPJ" : "CPF";
                        setIdentificationType(next);
                        setIdentificationNumber(
                          maskCpfCnpj(identificationNumber, next)
                        );
                      }}
                      className="w-20 h-11 px-2 rounded-xl bg-white dark:bg-slate-900 border border-black/15 dark:border-slate-700 text-xs font-bold text-slate-800 dark:text-slate-200 focus:outline-none focus:border-[#0071e3]"
                    >
                      <option value="CPF">CPF</option>
                      <option value="CNPJ">CNPJ</option>
                    </select>
                    <input
                      id="mp-cardholder-doc"
                      type="text"
                      inputMode="numeric"
                      required
                      placeholder={
                        identificationType === "CNPJ"
                          ? "00.000.000/0001-00"
                          : "000.000.000-00"
                      }
                      value={identificationNumber}
                      onChange={(e) =>
                        setIdentificationNumber(
                          maskCpfCnpj(e.target.value, identificationType)
                        )
                      }
                      className="flex-1 h-11 px-3 rounded-xl bg-white dark:bg-slate-900 border border-black/15 dark:border-slate-700 text-xs sm:text-sm font-mono font-semibold text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:border-[#0071e3]"
                    />
                  </div>
                </div>
              </div>

              {/* E-mail do Comprovante + Select acessível sincronizado */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <label
                    htmlFor="mp-cardholder-email"
                    className="text-xs font-bold text-slate-700 dark:text-slate-300 block"
                  >
                    E-mail para Comprovante *
                  </label>
                  <input
                    id="mp-cardholder-email"
                    type="email"
                    required
                    placeholder="seu@email.com"
                    value={payerEmail}
                    onChange={(e) => setPayerEmail(e.target.value)}
                    className="w-full h-11 px-3.5 rounded-xl bg-white dark:bg-slate-900 border border-black/15 dark:border-slate-700 text-xs sm:text-sm font-semibold text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:border-[#0071e3]"
                  />
                </div>

                <div className="space-y-1.5">
                  <label
                    htmlFor="transparent-installments-select"
                    className="text-xs font-bold text-slate-700 dark:text-slate-300 block"
                  >
                    Confirmar Parcelas (1x a 10x) *
                  </label>
                  <select
                    id="transparent-installments-select"
                    value={selectedInstallments}
                    onChange={(e) => handleSelectPlan(Number(e.target.value))}
                    className="w-full h-11 px-3.5 rounded-xl bg-white dark:bg-slate-900 border border-[#0071e3]/40 dark:border-indigo-500/40 text-xs sm:text-sm font-bold text-[#1d1d1f] dark:text-white focus:outline-none focus:border-[#0071e3]"
                  >
                    {plans.map((p) => (
                      <option key={p.installments} value={p.installments}>
                        {p.installments}x de {formatBRL(p.installmentAmountCents)}{" "}
                        {p.hasInterest
                          ? `(Total: ${formatBRL(p.totalAmountCents)} • juros MP)`
                          : "(Sem juros de parcelamento)"}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            </div>

            {formError && (
              <div
                role="alert"
                className="p-3.5 rounded-2xl bg-rose-500/10 border border-rose-500/35 text-xs font-semibold text-rose-700 dark:text-rose-300 flex items-start gap-2.5"
              >
                <AlertCircle className="w-4 h-4 shrink-0 text-rose-500 mt-0.5" />
                <span>{formError}</span>
              </div>
            )}

            <Button
              type="submit"
              variant="primary"
              size="lg"
              disabled={isProcessing || !sdkReady || isBusyExternal}
              className="w-full min-h-[52px] rounded-2xl font-extrabold text-sm sm:text-base bg-[#0071e3] hover:bg-[#0077ed] shadow-xl shadow-blue-500/25 active:scale-[0.99] transition-all"
            >
              {isProcessing ? (
                <span className="flex items-center justify-center gap-2">
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Processando pagamento em {selectedInstallments}x...</span>
                </span>
              ) : !sdkReady ? (
                <span className="flex items-center justify-center gap-2">
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Conectando ambiente seguro do cartão...</span>
                </span>
              ) : (
                <span>
                  Finalizar Compra: {selectedInstallments}x de{" "}
                  {formatBRL(activePlan?.installmentAmountCents || cardBaseAmountCents)} →
                </span>
              )}
            </Button>

            <div className="flex items-center justify-center gap-2 text-[11px] text-slate-500 dark:text-slate-400">
              <ShieldCheck className="w-4 h-4 text-emerald-500 shrink-0" />
              <span>
                Dados criptografados ponta a ponta diretamente pelo Mercado Pago (PCI-DSS)
              </span>
            </div>
          </form>
        ) : (
          <div className="p-4 rounded-2xl bg-blue-50/70 dark:bg-blue-950/30 border border-blue-200 dark:border-blue-800/60 space-y-3 text-center">
            <p className="text-xs text-slate-700 dark:text-slate-300 font-medium">
              {sdkError}
            </p>
            <Button
              type="button"
              variant="primary"
              size="lg"
              disabled={isBusyExternal}
              onClick={() => onOpenCheckoutPro(selectedInstallments)}
              className="w-full min-h-[48px] font-bold bg-[#0071e3] hover:bg-[#0077ed]"
            >
              Pagar {selectedInstallments}x no Ambiente Mercado Pago →
            </Button>
          </div>
        )}

        {/* Alternativas Transparentes (Checkout Pro p/ 2 Cartões/Saldo ou Pix à Vista) */}
        <div className="pt-4 border-t border-black/10 dark:border-slate-800 space-y-2.5">
          <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400 text-center">
            Outras opções para concluir este pedido
          </p>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <Button
              type="button"
              variant="outline"
              disabled={isBusyExternal || isProcessing}
              onClick={() => onOpenCheckoutPro(selectedInstallments)}
              className="min-h-[44px] text-xs font-bold border-black/15 dark:border-slate-700 active:scale-95 transition-transform"
              title={checkoutProUrl ? "Abrir ambiente externo Mercado Pago" : undefined}
            >
              <ExternalLink className="w-3.5 h-3.5 mr-1.5 text-[#0071e3] shrink-0" />
              <span>Usar Conta MP / 2 Cartões ({selectedInstallments}x)</span>
            </Button>
            <Button
              type="button"
              variant="secondary"
              disabled={isBusyExternal || isProcessing}
              onClick={onSwitchToPix}
              className="min-h-[44px] text-xs font-bold text-emerald-700 dark:text-emerald-300 bg-emerald-500/10 hover:bg-emerald-500/20 border border-emerald-500/25 active:scale-95 transition-transform"
            >
              <QrCode className="w-3.5 h-3.5 mr-1.5 shrink-0" />
              <span>Alternar p/ PIX ({formatBRL(pixAmountCents)})</span>
            </Button>
          </div>
        </div>
      </Card>
    </div>
  );
};
