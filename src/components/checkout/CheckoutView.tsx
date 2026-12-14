"use client";

import React, { useState, useEffect } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCart } from "@/modules/cart/CartContext";
import { CustomerAuthModal, GoogleColorIcon } from "@/components/auth/CustomerAuthModal";
import { startOneClickGoogleOAuth } from "@/lib/customers/googleClientAuth";
import {
  formatBRL,
  calculateTotemPrice,
  calculateSafeCardChargeCents,
  simulateMercadoPagoCardBreakdown,
  estimateMercadoPago10xFromCardCharge,
  buildLocalInstallmentPlansFromCardCharge,
  InstallmentPlanOption,
} from "@/modules/pricing/pricingEngine";
import { MercadoPagoTransparentCardForm } from "@/components/checkout/MercadoPagoTransparentCardForm";
import { resolveKitEquipmentSummary } from "@/modules/catalog/kitDefaults";
import { buildShippingQuoteItemPayload } from "@/modules/shipping/shippingPayload";
import {
  formatQuotePriceDisplay,
  orderQuotesForDisplay,
  resolveShippingSelectionAfterQuoteFetch,
} from "@/modules/shipping/shippingSelection";
import { CustomerInfo, DeliveryAddress, OrderDetails, ManufacturingSpec } from "@/types/order";
import { ShippingQuote, ShippingOptionId } from "@/types/shipping";
import { Card, Button, Input, Badge } from "@/components/ui";
import {
  ArrowLeft,
  ShieldCheck,
  CheckCircle2,
  Copy,
  Clock,
  QrCode,
  Printer,
  Sparkles,
  Building2,
  User,
  Truck,
  CreditCard,
  AlertCircle,
  Cpu,
  FileText,
  Wrench,
  Check,
  MapPin,
  Package,
  Loader2,
  RotateCcw,
  ExternalLink,
  Tag,
  Zap,
  UserCheck,
  ChevronDown,
  ChevronUp,
  Plus,
  Edit3,
  Save,
  Share2,
  Smartphone,
  RefreshCw,
} from "lucide-react";
import {
  trackEvent,
  ANALYTICS_EVENTS,
  getOrCreateSessionId,
  captureAndPersistAdsAttribution,
} from "@/lib/analytics/tracker";
import {
  savePendingPurchaseCheck,
  clearPendingPurchaseCheck,
  markAndTrackConfirmedPurchase,
} from "@/lib/analytics/purchaseRecovery";

interface CheckoutViewProps {
  onBackToCart: () => void;
  onOrderCompleted: () => void;
}

// Máscaras de entrada
function maskCPF(value: string) {
  return value
    .replace(/\D/g, "")
    .slice(0, 11)
    .replace(/(\d{3})(\d)/, "$1.$2")
    .replace(/(\d{3})(\d)/, "$1.$2")
    .replace(/(\d{3})(\d{1,2})$/, "$1-$2");
}

function maskCNPJ(value: string) {
  return value
    .replace(/\D/g, "")
    .slice(0, 14)
    .replace(/^(\d{2})(\d)/, "$1.$2")
    .replace(/^(\d{2})\.(\d{3})(\d)/, "$1.$2.$3")
    .replace(/\.(\d{3})(\d)/, ".$1/$2")
    .replace(/(\d{4})(\d)/, "$1-$2");
}

function maskPhone(value: string) {
  return value
    .replace(/\D/g, "")
    .slice(0, 11)
    .replace(/^(\d{2})(\d)/, "($1) $2")
    .replace(/(\d{5})(\d{4})$/, "$1-$2");
}

function maskCEP(value: string) {
  return value
    .replace(/\D/g, "")
    .slice(0, 8)
    .replace(/^(\d{5})(\d)/, "$1-$2");
}

export const CheckoutView: React.FC<CheckoutViewProps> = ({
  onBackToCart,
  onOrderCompleted,
}) => {
  const router = useRouter();
  const {
    items,
    isInitialized,
    totalPriceCents,
    clearCart,
    appliedCoupon,
    couponDiscountCents,
    finalTotalPriceCents,
    eligibleCabinetsSubtotalCents,
    ineligibleSubtotalCents,
    applyCoupon,
    removeCoupon,
    couponError,
    isApplyingCoupon,
    campaignTracking,
    activeSharedAssembly,
  } = useCart();

  const [checkoutCouponInput, setCheckoutCouponInput] = useState("");
  const [urlSharedCode, setUrlSharedCode] = useState<string | null>(null);
  const [authModalState, setAuthModalState] = useState<{
    open: boolean;
    tab: "whatsapp" | "google";
  }>({ open: false, tab: "whatsapp" });

  // Estados do Fluxo
  const [step, setStep] = useState<"form" | "awaiting_pix" | "awaiting_card" | "paid">("form");
  const [paymentMethod, setPaymentMethod] = useState<"pix" | "credit_card">("pix");
  const [selectedInstallments, setSelectedInstallments] = useState<number>(1);
  const [liveInstallmentPlans, setLiveInstallmentPlans] = useState<InstallmentPlanOption[] | null>(null);
  const [isLoadingInstallments, setIsLoadingInstallments] = useState<boolean>(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [orderDetails, setOrderDetails] = useState<OrderDetails | null>(null);

  // Estados do Formulário
  const [personType, setPersonType] = useState<"individual" | "company">("individual");
  const [name, setName] = useState("");
  const [document, setDocument] = useState("");
  const [email, setEmail] = useState("");
  const [whatsapp, setWhatsapp] = useState("");

  // Endereço
  const [cep, setCep] = useState("");
  const [street, setStreet] = useState("");
  const [number, setNumber] = useState("");
  const [complement, setComplement] = useState("");
  const [neighborhood, setNeighborhood] = useState("");
  const [city, setCity] = useState("");
  const [state, setState] = useState("");
  const [isLoadingCep, setIsLoadingCep] = useState(false);
  const [cepSuccess, setCepSuccess] = useState(false);

  // Estados do Cliente Autenticado & Auto-Preenchimento Inteligente
  const [loggedCustomer, setLoggedCustomer] = useState<any | null>(null);
  const [isAutoFilled, setIsAutoFilled] = useState(false);
  const [authStatusNotice, setAuthStatusNotice] = useState<string | null>(null);
  const [isGoogleDirectLoading, setIsGoogleDirectLoading] = useState(false);
  const googleOAuthCleanupRef = React.useRef<(() => void) | null>(null);
  const [saveToProfile, setSaveToProfile] = useState(true);
  const [showAddressPicker, setShowAddressPicker] = useState(false);
  const [selectedAddressIndex, setSelectedAddressIndex] = useState<number | null>(null);
  const shippingSectionRef = React.useRef<HTMLDivElement | null>(null);
  const earlyLeadTrackedRef = React.useRef<boolean>(false);

  const scrollToShippingSection = React.useCallback(() => {
    shippingSectionRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
  }, []);

  // Estados Pix
  const [copied, setCopied] = useState(false);
  const [timeLeftSeconds, setTimeLeftSeconds] = useState(86400); // 24 horas
  const [paymentNotice, setPaymentNotice] = useState("");
  const [isRegeneratingPayment, setIsRegeneratingPayment] = useState(false);

  const handleRegenerateOrderPayment = async (
    targetMethod: "pix" | "credit_card",
    autoRedirectCard = false,
    installmentsOverride?: number
  ) => {
    if (!orderDetails?.id || !orderDetails?.payment?.statusToken || isRegeneratingPayment) return;
    setIsRegeneratingPayment(true);
    setPaymentNotice("");
    const effectiveInstallments =
      targetMethod === "credit_card"
        ? Math.max(
            1,
            Math.min(
              10,
              Math.round(Number(installmentsOverride ?? selectedInstallments) || 1)
            )
          )
        : undefined;
    try {
      const res = await fetch("/api/checkout/regenerate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          orderId: orderDetails.id,
          token: orderDetails.payment.statusToken,
          method: targetMethod,
          ...(effectiveInstallments ? { selectedInstallments: effectiveInstallments } : {}),
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        throw new Error(data.error || "Não foi possível gerar nova cobrança no Mercado Pago.");
      }
      const nextOrder: OrderDetails = {
        ...orderDetails,
        status: "awaiting_payment",
        totalCents: typeof data.totalCents === "number" && data.totalCents > 0 ? data.totalCents : orderDetails.totalCents,
        payment: {
          ...orderDetails.payment,
          ...data.payment,
          method: targetMethod,
          status: "pending",
          ...(effectiveInstallments ? { selectedInstallments: effectiveInstallments } : {}),
        },
      };
      setOrderDetails(nextOrder);
      savePendingPurchaseCheck(nextOrder);
      setPaymentMethod(targetMethod);
      if (effectiveInstallments) {
        setSelectedInstallments(effectiveInstallments);
      }
      setStep(targetMethod === "credit_card" ? "awaiting_card" : "awaiting_pix");
      if (autoRedirectCard && data.payment?.checkoutUrl) {
        window.location.assign(data.payment.checkoutUrl);
      }
    } catch (err: any) {
      setPaymentNotice(err?.message || "Erro ao gerar novo pagamento.");
    } finally {
      setIsRegeneratingPayment(false);
    }
  };

  useEffect(() => {
    try {
      const saved = sessionStorage.getItem("totem_pending_payment");
      if (saved) {
        const order: OrderDetails = JSON.parse(saved);
        if (order.payment?.statusToken && order.status === "awaiting_payment") {
          setOrderDetails(order);
          setPaymentMethod(order.payment.method);
          if (
            typeof order.payment.selectedInstallments === "number" &&
            order.payment.selectedInstallments >= 1 &&
            order.payment.selectedInstallments <= 10
          ) {
            setSelectedInstallments(order.payment.selectedInstallments);
          }
          setStep(order.payment.method === "credit_card" ? "awaiting_card" : "awaiting_pix");
        }
      }
    } catch { sessionStorage.removeItem("totem_pending_payment"); }
  }, []);

  // Estados de Frete & Entrega com Resiliência Avançada
  const [shippingQuotes, setShippingQuotes] = useState<ShippingQuote[]>([]);
  const [selectedShippingId, setSelectedShippingId] = useState<ShippingOptionId | null>(null);
  const [isLoadingShipping, setIsLoadingShipping] = useState(false);
  const [isAutoPollingShipping, setIsAutoPollingShipping] = useState(false);
  const [shippingError, setShippingError] = useState<string | null>(null);
  const [isCorreiosDown, setIsCorreiosDown] = useState(false);
  const [shippingCooldown, setShippingCooldown] = useState(0);
  const [shippingAuditMode, setShippingAuditMode] = useState<"live_cws" | "contingency">("contingency");

  // Timer decrescente para a tela de Pix
  useEffect(() => {
    if (step !== "awaiting_pix") return;
    const updateTimer = () => setTimeLeftSeconds(Math.max(0, Math.ceil((Date.parse(orderDetails?.payment.expiresAt || "") - Date.now()) / 1000)));
    updateTimer();
    const interval = setInterval(() => {
      updateTimer();
    }, 1000);
    return () => clearInterval(interval);
  }, [step, orderDetails?.payment.expiresAt]);

  // Live polling automático em tempo real para detectar compensação do Pix via Webhook
  useEffect(() => {
    if (!["awaiting_pix", "awaiting_card"].includes(step) || !orderDetails?.id) return;

    const pollInterval = setInterval(async () => {
      try {
        const res = await fetch(`/api/checkout/status?orderId=${encodeURIComponent(orderDetails.id)}&token=${encodeURIComponent(orderDetails.payment.statusToken || "")}`, { cache: "no-store" });
        const data = await res.json();
        if (data.ok && data.isPaid) {
          markAndTrackConfirmedPurchase(
            {
              orderId: orderDetails.id,
              orderNumber: orderDetails.orderNumber,
              totalCents: orderDetails.totalCents,
              shippingCents: orderDetails.shippingCents,
              paymentMethod: orderDetails.payment?.method,
              name: orderDetails.customer?.name || name,
              email: orderDetails.customer?.email || email,
              whatsapp: orderDetails.customer?.whatsapp || whatsapp,
              cep: orderDetails.deliveryAddress?.cep || cep,
              street: orderDetails.deliveryAddress?.street || street,
              number: orderDetails.deliveryAddress?.number || number,
              city: orderDetails.deliveryAddress?.city || city,
              state: orderDetails.deliveryAddress?.state || state,
              items: Array.isArray(orderDetails.items)
                ? orderDetails.items.map((it: any) => ({
                    id: it.id,
                    modelId: it.configuration?.model?.id || it.modelId,
                    cabinetName: it.configuration?.model?.name || it.cabinetName,
                    colorName: it.configuration?.color?.name || it.colorName,
                    isKitSelected: Boolean(it.configuration?.monitor?.isKit || it.isKitSelected),
                    unitPriceCents: it.unitPriceCents,
                    quantity: it.quantity || 1,
                  }))
                : undefined,
            },
            "webhook_polling"
          );
          setOrderDetails((prev) =>
            prev
              ? {
                  ...prev,
                  status: "paid",
                  payment: {
                    ...prev.payment,
                    status: "paid",
                    paidAt: data.paidAt || new Date().toISOString(),
                  },
                }
              : null
          );
          setStep("paid");
          clearPendingPurchaseCheck();
          clearCart();
          window.scrollTo({ top: 0, behavior: "smooth" });
        } else if (data.expired) {
          setPaymentNotice(
            data.statusTranslation?.customerMessage ||
              "O prazo deste código expirou. Clique abaixo para gerar um novo código ou link de pagamento imediatamente."
          );
        } else if (["failed", "cancelled", "refunded", "charged_back"].includes(data.paymentStatus)) {
          setPaymentNotice(
            data.statusTranslation?.customerMessage ||
              "Pagamento não autorizado na tentativa anterior. Você pode gerar uma nova cobrança ou alternar entre Pix e Cartão abaixo."
          );
        }
      } catch (err) {
        // Silencioso em caso de oscilação transitória
      }
    }, 5000);

    return () => clearInterval(pollInterval);
  }, [step, orderDetails?.id, clearCart]);

  // Formatação HH:MM:SS ou MM:SS
  const formatTimer = (seconds: number) => {
    const hrs = Math.floor(seconds / 3600);
    const mins = Math.floor((seconds % 3600) / 60);
    const secs = seconds % 60;
    if (hrs > 0) {
      return `${hrs.toString().padStart(2, "0")}:${mins.toString().padStart(2, "0")}:${secs.toString().padStart(2, "0")}`;
    }
    return `${mins.toString().padStart(2, "0")}:${secs.toString().padStart(2, "0")}`;
  };

  const [shippingRetryAttempt, setShippingRetryAttempt] = useState(0);

  // Cotação unificada de frete (Correios, Transportadora e Retirada) com 3 tentativas antes de desistir
  const fetchShippingQuotes = async (targetCep: string, isBackgroundAuto = false) => {
    const cleanCep = targetCep.replace(/\D/g, "");
    if (cleanCep.length !== 8 || items.length === 0) return;

    if (isBackgroundAuto) {
      setIsAutoPollingShipping(true);
    } else {
      setIsLoadingShipping(true);
      setShippingError(null);
      setShippingRetryAttempt(0);
    }

    const payloadItems = items.map((i) => buildShippingQuoteItemPayload(i));

    const MAX_ATTEMPTS = 2; // Exatamente 2 tentativas com comunicação transparente
    let lastErrorMessage = "Serviço dos Correios temporariamente indisponível.";

    try {
      for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
        if (!isBackgroundAuto) {
          setShippingRetryAttempt(attempt);
        }

        try {
          const res = await fetch("/api/shipping/quote", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              destinationCep: cleanCep,
              items: payloadItems,
            }),
          });

          const data = await res.json();
          if (res.ok && data.ok && Array.isArray(data.quotes) && data.quotes.length > 0) {
            setShippingQuotes(data.quotes);
            setShippingAuditMode(data.antiFailureStatus?.liveCwsActive ? "live_cws" : "contingency");
            setShippingError(null);
            setIsCorreiosDown(false);
            setShippingCooldown(0);
            setShippingRetryAttempt(0);

            setSelectedShippingId((prev) => {
              const nextId = resolveShippingSelectionAfterQuoteFetch({
                currentSelectedId: prev,
                quotes: data.quotes,
              });
              if (typeof window !== "undefined") {
                if (nextId) {
                  sessionStorage.setItem("totem_shipping_option_id", nextId);
                } else {
                  sessionStorage.removeItem("totem_shipping_option_id");
                  sessionStorage.removeItem("totem_shipping_explicit_choice");
                }
              }
              return nextId;
            });
            return;
          }

          lastErrorMessage = data?.error || "Serviço dos Correios temporariamente indisponível.";
          if (res.status === 400 && lastErrorMessage.toLowerCase().includes("cep")) {
            setShippingError(lastErrorMessage);
            setIsCorreiosDown(false);
            setShippingQuotes([]);
            return;
          }
        } catch (err: any) {
          console.warn(`[FRETE] Tentativa ${attempt}/${MAX_ATTEMPTS} falhou:`, err);
          lastErrorMessage = "Erro de conexão ao consultar os Correios.";
        }

        if (attempt < MAX_ATTEMPTS) {
          await new Promise((resolve) => setTimeout(resolve, 800));
        }
      }

      setShippingError(`${lastErrorMessage} (Tentamos ${MAX_ATTEMPTS} vezes automaticamente)`);
      setIsCorreiosDown(true);
      setShippingQuotes([]);
      setShippingCooldown((prev) => (prev > 0 ? prev : 20));
    } finally {
      setIsLoadingShipping(false);
      setIsAutoPollingShipping(false);
      setShippingRetryAttempt(0);
    }
  };

  // Auto-polling silencioso em background a cada 5 segundos enquanto os Correios estiverem instáveis
  useEffect(() => {
    const cleanCep = cep.replace(/\D/g, "");
    if (!isCorreiosDown || cleanCep.length !== 8 || items.length === 0) return;

    const interval = setInterval(() => {
      fetchShippingQuotes(cleanCep, true);
    }, 5000);

    return () => clearInterval(interval);
  }, [isCorreiosDown, cep, items]);

  // Contagem regressiva de 20s para o botão manual do cliente
  useEffect(() => {
    if (shippingCooldown <= 0) return;
    const interval = setInterval(() => {
      setShippingCooldown((prev) => (prev > 0 ? prev - 1 : 0));
    }, 1000);
    return () => clearInterval(interval);
  }, [shippingCooldown]);

  // Ação de retry manual do cliente com cooldown de 20s
  const handleManualRetryShipping = () => {
    if (shippingCooldown > 0) return;
    const cleanCep = cep.replace(/\D/g, "");
    if (cleanCep.length !== 8) return;
    setShippingCooldown(20);
    fetchShippingQuotes(cleanCep, false);
  };

  // Recota automaticamente se itens do carrinho forem modificados ou se houver CEP válido preenchido
  useEffect(() => {
    const cleanCep = cep.replace(/\D/g, "");
    if (cleanCep.length === 8 && items.length > 0) {
      fetchShippingQuotes(cleanCep);
    }
  }, [items, cep]);

  const selectedShippingQuote =
    shippingQuotes.find((q) => q.id === selectedShippingId && q.isAvailable) || null;
  const shippingCents = selectedShippingQuote ? selectedShippingQuote.priceCents : 0;
  const pixSubtotalCents = appliedCoupon && finalTotalPriceCents !== undefined ? finalTotalPriceCents : totalPriceCents;
  const pixTotalWithShippingCents = Math.max(0, pixSubtotalCents + shippingCents);
  const checkoutCardBreakdown = simulateMercadoPagoCardBreakdown(pixTotalWithShippingCents);
  const cardTotalWithShippingCents = checkoutCardBreakdown.safeCardChargeCents;
  const cardSubtotalCents = Math.max(0, cardTotalWithShippingCents - shippingCents);
  const effectiveSubtotalCents = paymentMethod === "credit_card" ? cardSubtotalCents : pixSubtotalCents;
  const finalTotalCents = paymentMethod === "credit_card" ? cardTotalWithShippingCents : pixTotalWithShippingCents;

  // Consulta tabela real de parcelas 1x a 10x direto no Mercado Pago quando valor base do cartão mudar
  useEffect(() => {
    if (cardTotalWithShippingCents <= 0) return;
    let cancelled = false;
    setIsLoadingInstallments(true);
    fetch(
      `/api/checkout/installments?amountCents=${encodeURIComponent(
        String(cardTotalWithShippingCents)
      )}`,
      { cache: "no-store" }
    )
      .then((res) => res.json())
      .then((data) => {
        if (cancelled) return;
        if (data?.ok && Array.isArray(data.plans) && data.plans.length > 0) {
          setLiveInstallmentPlans(data.plans);
        } else {
          setLiveInstallmentPlans(null);
        }
      })
      .catch(() => {
        if (!cancelled) setLiveInstallmentPlans(null);
      })
      .finally(() => {
        if (!cancelled) setIsLoadingInstallments(false);
      });
    return () => {
      cancelled = true;
    };
  }, [cardTotalWithShippingCents]);

  const fallbackInstallmentPlans = React.useMemo(
    () => buildLocalInstallmentPlansFromCardCharge(cardTotalWithShippingCents, 10),
    [cardTotalWithShippingCents]
  );
  const cardInstallmentPlans =
    liveInstallmentPlans && liveInstallmentPlans.length > 0
      ? liveInstallmentPlans
      : fallbackInstallmentPlans;
  const activeCardInstallmentPlan =
    cardInstallmentPlans.find((p) => p.installments === selectedInstallments) ||
    cardInstallmentPlans[0];
  const card10xPlan =
    cardInstallmentPlans[cardInstallmentPlans.length - 1] || activeCardInstallmentPlan;

  // Busca automática de CEP com alta resiliência (3 tentativas entre ViaCEP, BrasilAPI e OpenCEP)
  const lookupCep = async (cleanCep: string, options?: { preserveExistingAddress?: boolean }) => {
    if (cleanCep.length !== 8) return;
    setIsLoadingCep(true);
    setErrorMsg(null);

    // Dispara cotação de frete em paralelo
    fetchShippingQuotes(cleanCep);

    try {
      let foundData: { logradouro?: string; bairro?: string; localidade?: string; uf?: string } | null = null;

      for (let attempt = 1; attempt <= 3 && !foundData; attempt++) {
        // 1. Tentativa ViaCEP com timeout de 2.5s via AbortController
        const controller = new AbortController();
        const timeoutId = setTimeout(() => controller.abort(), 2500);

        try {
          const res = await fetch(`https://viacep.com.br/ws/${cleanCep}/json/`, {
            signal: controller.signal,
          });
          clearTimeout(timeoutId);
          if (res.ok) {
            const data = await res.json();
            if (!data.erro) {
              foundData = {
                logradouro: data.logradouro || "",
                bairro: data.bairro || "",
                localidade: data.localidade || "",
                uf: data.uf || "",
              };
              break;
            }
          }
        } catch {
          clearTimeout(timeoutId);
        }

        // 2. Fallback: BrasilAPI
        try {
          const resFallback = await fetch(`https://brasilapi.com.br/api/cep/v1/${cleanCep}`);
          if (resFallback.ok) {
            const dataFallback = await resFallback.json();
            foundData = {
              logradouro: dataFallback.street || "",
              bairro: dataFallback.neighborhood || "",
              localidade: dataFallback.city || "",
              uf: dataFallback.state || "",
            };
            break;
          }
        } catch {
          // Prossegue para OpenCEP / próxima tentativa
        }

        // 3. Fallback adicional: OpenCEP
        try {
          const resOpenCep = await fetch(`https://opencep.com/v1/${cleanCep}`);
          if (resOpenCep.ok) {
            const dataOpen = await resOpenCep.json();
            if (!dataOpen.erro) {
              foundData = {
                logradouro: dataOpen.logradouro || "",
                bairro: dataOpen.bairro || "",
                localidade: dataOpen.localidade || "",
                uf: dataOpen.uf || "",
              };
              break;
            }
          }
        } catch {
          // Prossegue para próxima tentativa se attempt < 3
        }

        if (attempt < 3 && !foundData) {
          await new Promise((r) => setTimeout(r, 400 * attempt));
        }
      }

      if (foundData) {
        if (options?.preserveExistingAddress) {
          setStreet((prev) => prev.trim() || foundData.logradouro || "");
          setNeighborhood((prev) => prev.trim() || foundData.bairro || "");
          setCity((prev) => prev.trim() || foundData.localidade || "");
          setState((prev) => prev.trim() || foundData.uf || "");
        } else {
          setStreet(foundData.logradouro || "");
          setNeighborhood(foundData.bairro || "");
          setCity(foundData.localidade || "");
          setState(foundData.uf || "");
        }
        setCepSuccess(true);
      } else if (!options?.preserveExistingAddress) {
        setErrorMsg("CEP não encontrado automaticamente após 3 tentativas. Preencha rua, bairro e cidade manualmente (o frete já foi calculado).");
      }
    } catch (err) {
      console.error("Erro na consulta de CEP:", err);
    } finally {
      setIsLoadingCep(false);
    }
  };

  const handleCepChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const rawVal = e.target.value;
    const masked = maskCEP(rawVal);
    setCep(masked);
    setCepSuccess(false);

    const cleanCep = rawVal.replace(/\D/g, "");
    if (typeof window !== "undefined") {
      if (cleanCep.length === 8) {
        sessionStorage.setItem("totem_shipping_cep", cleanCep);
      } else {
        sessionStorage.removeItem("totem_shipping_cep");
        sessionStorage.removeItem("totem_shipping_option_id");
        sessionStorage.removeItem("totem_shipping_explicit_choice");
      }
    }
    if (cleanCep.length === 8) {
      lookupCep(cleanCep);
    } else {
      setShippingQuotes([]);
      setSelectedShippingId(null);
      setIsCorreiosDown(false);
    }
  };

  const applyCustomerProfileToForm = (cust: any, options?: { isNewAccount?: boolean }) => {
    if (!cust) return;
    setLoggedCustomer(cust);

    if (options?.isNewAccount === true) {
      setAuthStatusNotice("Cadastro criado automaticamente com sua Conta Google! Complete seu WhatsApp, CPF/CNPJ e entrega abaixo.");
    } else if (options?.isNewAccount === false) {
      setAuthStatusNotice("Login automático realizado! Localizamos sua conta e carregamos seus dados.");
    }

    setName((prev) =>
      cust.name && cust.name !== "Cliente WhatsApp" && cust.name !== "Cliente Google"
        ? cust.name
        : prev
    );
    setEmail((prev) =>
      cust.email && !String(cust.email).endsWith("@cliente.totempro.com.br")
        ? cust.email
        : prev
    );
    setWhatsapp((prev) =>
      cust.whatsapp ? cust.whatsappFormatted || maskPhone(cust.whatsapp) : prev
    );
    if (cust.document) {
      setDocument(
        cust.personType === "company" ? maskCNPJ(cust.document) : maskCPF(cust.document)
      );
    }
    if (cust.personType) setPersonType(cust.personType);

    const defaultAddr =
      cust.defaultAddress ||
      (cust.addresses && cust.addresses.length > 0 ? cust.addresses[0] : null);

    if (defaultAddr && defaultAddr.cep) {
      const cleanCep = String(defaultAddr.cep).replace(/\D/g, "");
      setCep(maskCEP(defaultAddr.cep));
      setStreet(defaultAddr.street || "");
      setNumber(defaultAddr.number || "");
      setComplement(defaultAddr.complement || "");
      setNeighborhood(defaultAddr.neighborhood || "");
      setCity(defaultAddr.city || "");
      setState(defaultAddr.state || "");
      setCepSuccess(true);
      setSelectedAddressIndex(0);

      if (cleanCep.length === 8) {
        if (typeof window !== "undefined") {
          sessionStorage.setItem("totem_shipping_cep", cleanCep);
        }
        lookupCep(cleanCep);
      }
    } else if (typeof window !== "undefined") {
      const savedCep = sessionStorage.getItem("totem_shipping_cep");
      if (savedCep && savedCep.replace(/\D/g, "").length === 8) {
        const clean = savedCep.replace(/\D/g, "");
        const formatted = `${clean.slice(0, 5)}-${clean.slice(5)}`;
        setCep((prev) => (prev && prev.replace(/\D/g, "").length === 8 ? prev : formatted));
        lookupCep(clean);
      }
    }

    setIsAutoFilled(true);
  };

  const handleDirectGoogleButtonClick = () => {
    setErrorMsg(null);
    setIsGoogleDirectLoading(true);
    googleOAuthCleanupRef.current?.();
    const currentReturnTo =
      typeof window !== "undefined"
        ? `${window.location.pathname}${window.location.search}`
        : "/checkout";

    googleOAuthCleanupRef.current = startOneClickGoogleOAuth({
      returnTo: currentReturnTo,
      onSuccess: (cust, isNewAccount) => {
        applyCustomerProfileToForm(cust, { isNewAccount });
      },
      onError: (msg) => {
        setErrorMsg(msg);
      },
      onSettled: () => {
        setIsGoogleDirectLoading(false);
      },
    });
  };

  // Detecta ?montagem=COD na URL e redireciona para /montagem/COD se o carrinho estiver vazio
  useEffect(() => {
    if (typeof window === "undefined") return;
    const params = new URLSearchParams(window.location.search);
    const rawGoogleErr = params.get("google_auth_error");
    if (rawGoogleErr) {
      setErrorMsg(rawGoogleErr);
      params.delete("google_auth_error");
      const cleanQs = params.toString();
      window.history.replaceState(
        null,
        "",
        `${window.location.pathname}${cleanQs ? `?${cleanQs}` : ""}`
      );
    }

    const rawParam = params.get("montagem");
    if (rawParam) {
      const clean = rawParam.trim().toUpperCase();
      setUrlSharedCode(clean);
      if (isInitialized && items.length === 0 && step === "form") {
        router.replace(`/montagem/${encodeURIComponent(clean)}`);
      }
    }
  }, [isInitialized, items.length, step, router]);

  // Carrega a sessão do cliente para auto-preenchimento instantâneo e preserva frete/CEP do carrinho
  useEffect(() => {
    let isCancelled = false;

    async function loadCustomerSessionAndProfile() {
      const savedOptionId =
        typeof window !== "undefined" ? sessionStorage.getItem("totem_shipping_option_id") : null;
      const hasExplicitChoice =
        typeof window !== "undefined" ? sessionStorage.getItem("totem_shipping_explicit_choice") === "1" : false;
      const savedCep =
        typeof window !== "undefined" ? sessionStorage.getItem("totem_shipping_cep") : null;

      if (!urlSharedCode && savedOptionId && hasExplicitChoice) {
        setSelectedShippingId(savedOptionId as any);
      } else if (typeof window !== "undefined" && (urlSharedCode || savedOptionId)) {
        sessionStorage.removeItem("totem_shipping_option_id");
        sessionStorage.removeItem("totem_shipping_explicit_choice");
      }

      try {
        const res = await fetch("/api/auth/customer/session");
        if (res.ok) {
          const data = await res.json();

          if (!isCancelled && data?.ok && data.authenticated && data.customer) {
            applyCustomerProfileToForm(data.customer);
            return;
          }
        }
      } catch (err) {
        console.warn("Aviso ao carregar sessão no checkout:", err);
      }

      // Fallback: se não estiver autenticado ou não tiver endereço, recupera do localStorage
      try {
        const cached = localStorage.getItem("totem_saved_buyer_profile");
        if (cached) {
          const profile = JSON.parse(cached);
          if (profile.name) setName(profile.name);
          if (profile.email) setEmail(profile.email);
          if (profile.whatsapp) setWhatsapp(profile.whatsapp);
          if (profile.document) setDocument(profile.document);
          if (profile.personType) setPersonType(profile.personType);

          if (profile.address && profile.address.cep) {
            const cleanCep = profile.address.cep.replace(/\D/g, "");
            setCep(maskCEP(profile.address.cep));
            setStreet(profile.address.street || "");
            setNumber(profile.address.number || "");
            setComplement(profile.address.complement || "");
            setNeighborhood(profile.address.neighborhood || "");
            setCity(profile.address.city || "");
            setState(profile.address.state || "");
            setCepSuccess(true);

            if (cleanCep.length === 8) {
              lookupCep(cleanCep);
              return;
            }
          }
        }
      } catch {}

      // Complemento com CEP pré-calculado no carrinho caso ainda esteja vazio
      if (savedCep && savedCep.replace(/\D/g, "").length === 8) {
        const clean = savedCep.replace(/\D/g, "");
        const formatted = `${clean.slice(0, 5)}-${clean.slice(5)}`;
        setCep((prev) => prev || formatted);
        lookupCep(clean);
      }
    }

    loadCustomerSessionAndProfile();

    return () => {
      isCancelled = true;
      googleOAuthCleanupRef.current?.();
      googleOAuthCleanupRef.current = null;
    };
  }, []);

  // Auto-preenche dados cadastrais/entrega pré-montados pela IA ou link compartilhado (?montagem=CODE)
  useEffect(() => {
    if (typeof window === "undefined") return;
    const applySharedPrefill = (prefillData: any) => {
      if (!prefillData || typeof prefillData !== "object") return;
      const cust = prefillData.customer || null;
      const addr = prefillData.deliveryAddress || null;
      let appliedAny = false;

      if (cust) {
        if (cust.name) { setName((prev) => prev || cust.name); appliedAny = true; }
        if (cust.email) { setEmail((prev) => prev || cust.email); appliedAny = true; }
        if (cust.whatsapp) { setWhatsapp((prev) => prev || maskPhone(cust.whatsapp)); appliedAny = true; }
        if (cust.personType === "company" || cust.personType === "individual") {
          setPersonType(cust.personType);
        }
        if (cust.document) {
          const docDigits = String(cust.document).replace(/\D/g, "");
          if (docDigits.length === 14) setPersonType("company");
          setDocument((prev) =>
            prev || (docDigits.length === 14 ? maskCNPJ(docDigits) : maskCPF(docDigits))
          );
          appliedAny = true;
        }
      }

      if (prefillData.paymentMethod === "pix" || prefillData.paymentMethod === "credit_card") {
        setPaymentMethod(prefillData.paymentMethod);
      }

      const rawCep = String(addr?.cep || prefillData.cep || "").replace(/\D/g, "");
      if (addr) {
        if (addr.street) { setStreet((prev) => prev || addr.street); appliedAny = true; }
        if (addr.number) { setNumber((prev) => prev || addr.number); appliedAny = true; }
        if (addr.complement) { setComplement((prev) => prev || addr.complement); appliedAny = true; }
        if (addr.neighborhood) { setNeighborhood((prev) => prev || addr.neighborhood); appliedAny = true; }
        if (addr.city) { setCity((prev) => prev || addr.city); appliedAny = true; }
        if (addr.state) { setState((prev) => prev || addr.state); appliedAny = true; }
      }

      if (rawCep.length === 8) {
        sessionStorage.setItem("totem_shipping_cep", rawCep);
        setCep((prev) => prev || maskCEP(rawCep));
        setCepSuccess(true);
        lookupCep(rawCep, { preserveExistingAddress: Boolean(addr?.street) });
        appliedAny = true;
      }

      if (appliedAny) {
        setIsAutoFilled(true);
        setAuthStatusNotice((prev) =>
          prev || "Pré-carregamos sua montagem e os dados já informados no atendimento! Confira e escolha PIX ou Cartão para finalizar."
        );
      }
    };

    if (activeSharedAssembly?.prefill) {
      applySharedPrefill(activeSharedAssembly.prefill);
      return;
    }

    try {
      const rawSessionPrefill = sessionStorage.getItem("totem_shared_prefill_v1");
      if (rawSessionPrefill) {
        applySharedPrefill(JSON.parse(rawSessionPrefill));
        return;
      }
    } catch {}

    if (urlSharedCode) {
      fetch(`/api/carts/share/${encodeURIComponent(urlSharedCode)}`, { cache: "no-store" })
        .then((r) => (r.ok ? r.json() : null))
        .then((json) => {
          if (json?.ok && json?.assembly?.prefill) {
            applySharedPrefill(json.assembly.prefill);
          }
        })
        .catch(() => {});
    }
  }, [activeSharedAssembly?.shareCode, urlSharedCode]);

  // Sincronização imediata de dados do comprador e carrinho no localStorage e no Appwrite (ads_leads_carts)
  const syncCheckoutDraftNow = React.useCallback(
    (triggerReason = "auto") => {
      try {
        if (step !== "form") return;
        const hasAnyData = Boolean(
          name.trim() ||
            email.trim() ||
            whatsapp.trim() ||
            document.trim() ||
            (cep && cep.replace(/\D/g, "").length >= 5)
        );
        if (!hasAnyData) return;

        const profilePayload = {
          name: name.trim(),
          email: email.trim(),
          whatsapp: whatsapp.trim(),
          document: document.trim(),
          personType,
          cep: cep.trim(),
          street: street.trim(),
          number: number.trim(),
          complement: complement.trim(),
          neighborhood: neighborhood.trim(),
          city: city.trim(),
          state: state.trim(),
          address: {
            cep: cep.trim(),
            street: street.trim(),
            number: number.trim(),
            complement: complement.trim(),
            neighborhood: neighborhood.trim(),
            city: city.trim(),
            state: state.trim(),
          },
        };
        localStorage.setItem("totem_saved_buyer_profile", JSON.stringify(profilePayload));
        localStorage.setItem("totem_checkout_draft_v2", JSON.stringify(profilePayload));

        const cartItemsSnapshot = items.map((i) => {
          const p = calculateTotemPrice({
            cabinet: i.configuration.model,
            color: i.configuration.color,
            monitor: i.configuration.monitor,
            printer: i.configuration.printer,
            barcodeReader: i.configuration.barcodeReader,
            includeAssemblyService: i.configuration.includeAssemblyService,
          });
          const isKitSelected = Boolean(
            i.configuration.monitor?.isKit ||
              String(i.configuration.monitor?.displayName || "")
                .toLowerCase()
                .includes("kit")
          );
          return {
            id: i.id,
            cabinetModelId: i.configuration.model.id,
            cabinetName: i.configuration.model.name,
            colorId: i.configuration.color.id,
            colorName: i.configuration.color.name,
            monitorId: i.configuration.monitor?.id || undefined,
            monitorName: i.configuration.monitor?.displayName || undefined,
            cutoutMonitorId: i.configuration.monitor?.cutoutMonitor?.id || undefined,
            cutoutMonitorName: i.configuration.monitor?.cutoutMonitor?.displayName || undefined,
            kitItems: i.configuration.monitor?.kitItems || undefined,
            printerId: i.configuration.printer?.id || undefined,
            printerName: i.configuration.printer?.displayName || undefined,
            barcodeReaderId: i.configuration.barcodeReader?.id || undefined,
            barcodeReaderName: i.configuration.barcodeReader?.displayName || undefined,
            isKitSelected,
            purchaseMode: isKitSelected ? "complete_kit" : "cabinet_only",
            assemblyServiceSelected: Boolean(i.configuration.includeAssemblyService),
            assemblyFeeCents: i.configuration.includeAssemblyService ? 99900 : 0,
            customizationNotes: i.configuration.customizationNotes || "",
            quantity: i.quantity,
            unitPriceCents: p.pixTotalPriceCents,
            pixPriceCents: p.pixTotalPriceCents,
            cardPriceCents: p.cardTotalPriceCents,
            subtotalCents: p.pixTotalPriceCents * i.quantity,
          };
        });

        trackEvent(ANALYTICS_EVENTS.CHECKOUT_DRAFT, {
          customerName: name.trim(),
          name: name.trim(),
          email: email.trim(),
          whatsapp: whatsapp.trim(),
          phone: whatsapp.trim(),
          document: document.trim(),
          personType,
          cep: cep.trim(),
          street: street.trim(),
          number: number.trim(),
          complement: complement.trim(),
          neighborhood: neighborhood.trim(),
          city: city.trim(),
          state: state.trim(),
          totalCents: finalTotalCents,
          shippingCents,
          shippingCarrier:
            selectedShippingQuote?.carrier || selectedShippingQuote?.name || "",
          shippingDeliveryDays: selectedShippingQuote?.deliveryDaysMax || 0,
          paymentMethod,
          triggerReason,
          cartItems: cartItemsSnapshot,
        });

        const cleanWaDigits = whatsapp.replace(/\D/g, "");
        if (
          !earlyLeadTrackedRef.current &&
          cleanWaDigits.length >= 10 &&
          name.trim().length >= 2
        ) {
          earlyLeadTrackedRef.current = true;
          trackEvent(ANALYTICS_EVENTS.LEAD_SUBMITTED, {
            name: name.trim(),
            email: email.trim().toLowerCase(),
            whatsapp: whatsapp.trim(),
            phone: whatsapp.trim(),
            cep: cep.trim(),
            personType,
            city: city.trim(),
            state: state.trim(),
            shippingCents,
            totalCents: finalTotalCents,
            totalPriceCents: finalTotalCents,
            earlyMobileCapture: true,
            cartItems: cartItemsSnapshot,
          });
        }
      } catch {}
    },
    [
      name,
      email,
      whatsapp,
      document,
      personType,
      cep,
      street,
      number,
      complement,
      neighborhood,
      city,
      state,
      finalTotalCents,
      shippingCents,
      selectedShippingQuote,
      paymentMethod,
      items,
    ]
  );

  // Persistência contínua e silenciosa no localStorage e no Appwrite (ads_leads_carts) com debounce rápido (450ms)
  useEffect(() => {
    const draftTimer = setTimeout(() => {
      syncCheckoutDraftNow("debounced_input");
    }, 450);
    return () => clearTimeout(draftTimer);
  }, [syncCheckoutDraftNow]);

  // Garante envio imediato via sendBeacon se o usuário trocar de aba, abrir o WhatsApp ou fechar a janela
  useEffect(() => {
    const handleVisibilityChange = () => {
      if (window.document.visibilityState === "hidden") {
        syncCheckoutDraftNow("visibility_hidden");
      }
    };
    const handlePageHide = () => {
      syncCheckoutDraftNow("page_hide");
    };
    window.document.addEventListener("visibilitychange", handleVisibilityChange);
    window.addEventListener("pagehide", handlePageHide);
    return () => {
      window.document.removeEventListener("visibilitychange", handleVisibilityChange);
      window.removeEventListener("pagehide", handlePageHide);
    };
  }, [syncCheckoutDraftNow]);

  // Alterna para um endereço salvo na conta do cliente
  const handleSelectAddress = (addr: DeliveryAddress, index: number) => {
    const cleanCep = (addr.cep || "").replace(/\D/g, "");
    setCep(maskCEP(addr.cep));
    setStreet(addr.street || "");
    setNumber(addr.number || "");
    setComplement(addr.complement || "");
    setNeighborhood(addr.neighborhood || "");
    setCity(addr.city || "");
    setState(addr.state || "");
    setCepSuccess(true);
    setSelectedAddressIndex(index);
    setShowAddressPicker(false);

    if (cleanCep.length === 8) {
      lookupCep(cleanCep);
    }
  };

  // Limpa os campos para permitir comprar em nome de outro comprador
  const handleClearBuyerFields = () => {
    setName("");
    setDocument("");
    setWhatsapp("");
    setEmail("");
    setCep("");
    setStreet("");
    setNumber("");
    setComplement("");
    setNeighborhood("");
    setCity("");
    setState("");
    setCepSuccess(false);
    setIsAutoFilled(false);
    setSelectedAddressIndex(null);
    try {
      localStorage.removeItem("totem_saved_buyer_profile");
    } catch {}
  };

  // Envio do Pedido para o Backend (com recálculo server-side)
  const focusCheckoutField = React.useCallback((elementId: string) => {
    if (typeof window === "undefined") return;
    const el = window.document.getElementById(elementId) as HTMLInputElement | null;
    if (el) {
      el.scrollIntoView({ behavior: "smooth", block: "center" });
      setTimeout(() => el.focus({ preventScroll: true }), 220);
    }
  }, []);

  const handleSubmitOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);

    // Salva imediatamente no painel ADS qualquer dado já digitado antes mesmo das validações
    syncCheckoutDraftNow("submit_button_click");

    // Validações com foco e rolagem automática ao campo pendente
    if (!name.trim()) {
      focusCheckoutField("checkout-name");
      return setErrorMsg("Por favor, preencha o Nome Completo ou Razão Social.");
    }
    if (!whatsapp.trim() || whatsapp.replace(/\D/g, "").length < 10) {
      focusCheckoutField("checkout-whatsapp");
      return setErrorMsg("Por favor, informe um WhatsApp válido com DDD.");
    }
    if (!email.trim() || !email.includes("@")) {
      focusCheckoutField(personType === "company" ? "checkout-email-pj" : "checkout-email-pf");
      return setErrorMsg("Por favor, informe um e-mail válido.");
    }
    if (personType === "company" && (!document.trim() || document.replace(/\D/g, "").length < 14)) {
      focusCheckoutField("checkout-cnpj");
      return setErrorMsg("Por favor, preencha um CNPJ válido da empresa.");
    }
    if (personType === "individual" && document.replace(/\D/g, "").length !== 11) {
      focusCheckoutField("checkout-cpf");
      return setErrorMsg("Informe seu CPF para processar o pagamento.");
    }
    if (!cep.trim() || cep.replace(/\D/g, "").length !== 8) {
      focusCheckoutField("checkout-cep");
      return setErrorMsg("Por favor, informe um CEP válido de 8 dígitos para calcular o frete.");
    }
    if (!street.trim()) {
      focusCheckoutField("checkout-street");
      return setErrorMsg("Por favor, informe o Logradouro / Rua para entrega.");
    }
    if (!number.trim()) {
      focusCheckoutField("checkout-number");
      return setErrorMsg("Por favor, informe o Número do endereço de entrega.");
    }
    if (!city.trim()) {
      scrollToShippingSection();
      return setErrorMsg("Por favor, complete a cidade no endereço de entrega para calcular o frete.");
    }
    if (isLoadingShipping) {
      scrollToShippingSection();
      return setErrorMsg("Aguarde a finalização do cálculo de frete para definir a forma de entrega.");
    }
    if (!selectedShippingQuote || !selectedShippingQuote.isAvailable || !selectedShippingId) {
      scrollToShippingSection();
      return setErrorMsg("Defina obrigatoriamente a forma de entrega (Correios, Transportadora ou Retirada na Fábrica) para incluir o frete antes do pagamento.");
    }

    setIsSubmitting(true);

    try {
      const payload = {
        sessionId: getOrCreateSessionId(),
        paymentMethod,
        ...(paymentMethod === "credit_card" ? { selectedInstallments } : {}),
        customer: {
          personType,
          name: name.trim(),
          document: document.trim(),
          email: email.trim().toLowerCase(),
          whatsapp: whatsapp.trim(),
        },
        deliveryAddress: {
          cep: cep.trim(),
          street: street.trim(),
          number: number.trim(),
          complement: complement.trim(),
          neighborhood: neighborhood.trim(),
          city: city.trim(),
          state: state.trim(),
        },
        shippingOptionId: selectedShippingId,
        shippingCents,
        couponCode: appliedCoupon?.code || undefined,
        campaignTracking: campaignTracking || undefined,
        adsAttribution: captureAndPersistAdsAttribution(),
        items: items.map((i) => ({
          id: i.id,
          modelId: i.configuration.model.id,
          cabinetName: i.configuration.model.name,
          colorId: i.configuration.color.id,
          colorName: i.configuration.color.name,
          monitorId: i.configuration.monitor?.id || null,
          monitorName: i.configuration.monitor?.displayName || null,
          cutoutMonitorId: i.configuration.monitor?.cutoutMonitor?.id || null,
          cutoutMonitorName: i.configuration.monitor?.cutoutMonitor?.displayName || null,
          kitItems: i.configuration.monitor?.kitItems || undefined,
          customMonitor: i.configuration.monitor?.isCustom
            ? i.configuration.monitor
            : i.configuration.monitor?.cutoutMonitor?.isCustom
            ? i.configuration.monitor.cutoutMonitor
            : undefined,
          printerId: i.configuration.printer?.id || null,
          printerName: i.configuration.printer?.displayName || null,
          readerId: i.configuration.barcodeReader?.id || null,
          readerName: i.configuration.barcodeReader?.displayName || null,
          hasScanner: !!i.configuration.barcodeReader,
          isKitSelected: Boolean(
            i.configuration.monitor?.isKit ||
              String(i.configuration.monitor?.displayName || "")
                .toLowerCase()
                .includes("kit")
          ),
          customizationNotes: i.configuration.customizationNotes || "",
          includeAssemblyService: Boolean(i.configuration.includeAssemblyService),
          unitPriceCents: i.unitPriceCents,
          quantity: i.quantity,
        })),
      };

      const res = await fetch("/api/checkout/order", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });

      const data = await res.json();

      if (!res.ok || !data.ok) {
        throw new Error(data.error || "Não foi possível gerar a ordem de pedido.");
      }

      if (!earlyLeadTrackedRef.current) {
        earlyLeadTrackedRef.current = true;
        trackEvent(ANALYTICS_EVENTS.LEAD_SUBMITTED, {
          orderNumber: data.order.orderNumber,
          name: name.trim(),
          email: email.trim().toLowerCase(),
          whatsapp: whatsapp.trim(),
          phone: whatsapp.trim(),
          cep: cep.trim(),
          personType,
          city: city.trim(),
          state: state.trim(),
          shippingCents: data.order.shippingCents,
          totalCents: data.order.totalCents,
          totalPriceCents: data.order.totalCents,
        });
      }

      // Sincroniza em background o perfil atualizado do cliente para próximas compras
      try {
        const profilePayload = {
          name: name.trim(),
          document: document.trim(),
          personType,
          whatsapp: whatsapp.trim(),
          address: {
            cep: cep.trim(),
            street: street.trim(),
            number: number.trim(),
            complement: complement.trim(),
            neighborhood: neighborhood.trim(),
            city: city.trim(),
            state: state.trim(),
          },
          setAsDefaultAddress: saveToProfile,
        };
        localStorage.setItem("totem_saved_buyer_profile", JSON.stringify(profilePayload));
        if (loggedCustomer) {
          fetch("/api/customer/profile", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(profilePayload),
          }).catch(() => {});
        }
      } catch {}

      setOrderDetails(data.order);
      setPaymentNotice("");
      savePendingPurchaseCheck(data.order);
      if (data.order.payment.method === "credit_card") {
        setStep("awaiting_card");
        window.scrollTo({ top: 0, behavior: "smooth" });
        return;
      }
      trackEvent(ANALYTICS_EVENTS.PIX_GENERATED, {
        orderId: data.order.id,
        orderNumber: data.order.orderNumber,
        shippingCents: data.order.shippingCents,
        totalPriceCents: data.order.totalCents,
        totalCents: data.order.totalCents,
        itemCount: data.order.items.length,
        name: name.trim(),
        email: email.trim().toLowerCase(),
        whatsapp: whatsapp.trim(),
        phone: whatsapp.trim(),
        cep: cep.trim(),
        paymentMethod: "pix",
      });
      setStep("awaiting_pix");
      window.scrollTo({ top: 0, behavior: "smooth" });
    } catch (err: any) {
      console.error("Erro no checkout:", err);
      setErrorMsg(err.message || "Erro inesperado ao gerar pedido.");
    } finally {
      setIsSubmitting(false);
    }
  };

  // Ação de Copiar Código Pix
  const handleCopyPix = () => {
    if (!orderDetails?.payment.pixCode) return;
    navigator.clipboard.writeText(orderDetails.payment.pixCode);
    setCopied(true);
    setTimeout(() => setCopied(false), 2500);
  };

  // ----------------------------------------------------
  // TELA 3: PAGAMENTO CONFIRMADO & FICHA TÉCNICA CNC
  // ----------------------------------------------------
  if (step === "paid" && orderDetails) {
    return (
      <div className="max-w-4xl mx-auto px-4 py-8 space-y-8 animate-in fade-in-50 duration-500">
        {/* Banner de Sucesso */}
        <Card className="p-6 md:p-8 border-emerald-500/30 bg-gradient-to-b from-emerald-50 via-white to-slate-50 dark:from-emerald-950/40 dark:via-slate-900 dark:to-slate-950 text-center space-y-4 shadow-sm dark:shadow-xl">
          <div className="w-16 h-16 mx-auto rounded-full bg-emerald-500/20 border-2 border-emerald-500 flex items-center justify-center text-emerald-500 dark:text-emerald-400 shadow-xl shadow-emerald-500/20 animate-in zoom-in-75">
            <CheckCircle2 className="w-10 h-10" />
          </div>

          <Badge variant="success" className="mx-auto text-xs py-1 px-3">
            PAGAMENTO CONFIRMADO ✓
          </Badge>

          <h1 className="text-2xl sm:text-3xl font-extrabold text-[#1d1d1f] dark:text-white tracking-tight">
            Ordem de Fabricação Liberada!
          </h1>

          <p className="text-sm text-slate-600 dark:text-slate-300 max-w-lg mx-auto leading-relaxed">
            Seu pagamento foi autenticado com sucesso. A ordem de produção já foi enviada à nossa
            fábrica com as medidas milimétricas e cortes técnicos para início imediato na Router CNC.
          </p>

          {/* Aviso de Prazo de Produção e Envio (Até 5 dias) */}
          <div className="max-w-xl mx-auto p-4 rounded-2xl bg-amber-500/10 dark:bg-amber-950/35 border border-amber-500/35 text-left flex items-start gap-3.5 shadow-xs">
            <div className="w-10 h-10 rounded-xl bg-amber-500 text-white flex items-center justify-center shrink-0 shadow-sm mt-0.5">
              <Clock className="w-5 h-5" />
            </div>
            <div className="space-y-1 text-xs sm:text-sm">
              <p className="font-black text-amber-900 dark:text-amber-200 uppercase tracking-wide text-xs sm:text-sm">
                ⏱️ Aviso Importante: Prazo de Produção e Envio de até 5 dias
              </p>
              <p className="text-amber-800 dark:text-amber-300/90 text-xs leading-relaxed">
                Seu gabinete passa por usinagem computadorizada CNC sob medida, acabamento, montagem de
                fechaduras e inspeção de qualidade. O <strong>prazo de produção e envio (postagem) é de até 5 dias</strong>, e nossa equipe enviará o código de rastreio diretamente no seu WhatsApp.
              </p>
            </div>
          </div>

          <div className="pt-2 flex flex-wrap justify-center items-center gap-4 text-xs font-mono text-slate-600 dark:text-slate-400">
            <span className="p-2 rounded-lg bg-slate-100 dark:bg-slate-950/80 border border-black/10 dark:border-slate-800">
              Protocolo: <strong className="text-emerald-600 dark:text-emerald-400">{orderDetails.orderNumber}</strong>
            </span>
            <span className="p-2 rounded-lg bg-slate-100 dark:bg-slate-950/80 border border-black/10 dark:border-slate-800">
              Data: <strong className="text-slate-900 dark:text-slate-200">{new Date(orderDetails.payment.paidAt || Date.now()).toLocaleString("pt-BR")}</strong>
            </span>
            <span className="p-2 rounded-lg bg-slate-100 dark:bg-slate-950/80 border border-black/10 dark:border-slate-800">
              Total Pago: <strong className="text-[#0071e3] dark:text-white">{formatBRL(orderDetails.totalCents)}</strong>
            </span>
          </div>

          <div className="pt-4 flex flex-wrap justify-center gap-3">
            <Button
              variant="secondary"
              onClick={() => window.print()}
              className="font-semibold text-xs border-black/10 dark:border-slate-700 bg-slate-100 dark:bg-slate-800/80 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200"
            >
              <Printer className="w-4 h-4 mr-2 text-cyan-600 dark:text-cyan-400" />
              Imprimir Ficha Técnica de Produção
            </Button>
            <Button
              variant="outline"
              onClick={onOrderCompleted}
              className="font-semibold text-xs border-black/15 dark:border-slate-700 text-slate-700 dark:text-slate-300"
            >
              Voltar ao Início / Novo Totem
            </Button>
          </div>
        </Card>

        {/* Ficha Técnica de Fabricação para CNC (Print-friendly) */}
        <div id="ficha-tecnica-cnc" className="space-y-6">
          <div className="flex items-center justify-between border-b border-black/10 dark:border-slate-800 pb-3">
            <div className="flex items-center gap-2">
              <div className="w-7 h-7 rounded-lg bg-blue-50 dark:bg-indigo-600/30 border border-blue-200 dark:border-indigo-500/40 flex items-center justify-center text-[#0071e3] dark:text-indigo-400">
                <Wrench className="w-4 h-4" />
              </div>
              <h2 className="text-lg font-bold text-[#1d1d1f] dark:text-white tracking-tight">
                Ficha Técnica de Engenharia & Usinagem CNC
              </h2>
            </div>
            <span className="text-xs font-mono text-[#0071e3] dark:text-indigo-400 bg-blue-50 dark:bg-indigo-950/50 px-2.5 py-1 rounded border border-blue-200 dark:border-indigo-800/50 font-bold">
              STATUS: LIBERADO PARA CORTE
            </span>
          </div>

          {/* Dados do Cliente e Local de Entrega */}
          <Card className="p-5 border-black/10 dark:border-slate-800/80 bg-white dark:bg-slate-900/60 grid grid-cols-1 md:grid-cols-2 gap-4 text-xs shadow-sm dark:shadow-xl">
            <div>
              <span className="text-slate-500 uppercase tracking-wider font-bold block mb-1">
                Destinatário / Empresa
              </span>
              <p className="font-bold text-[#1d1d1f] dark:text-white text-sm">{orderDetails.customer.name}</p>
              <p className="text-slate-600 dark:text-slate-400">
                {orderDetails.customer.document
                  ? `${orderDetails.customer.personType === "individual" ? "CPF: " : "CNPJ: "}${orderDetails.customer.document}`
                  : "Pessoa Física (Sem CPF solicitado)"}
              </p>
              <p className="text-slate-600 dark:text-slate-400">WhatsApp: {orderDetails.customer.whatsapp}</p>
              <p className="text-slate-600 dark:text-slate-400">E-mail: {orderDetails.customer.email}</p>
            </div>
            <div>
              <span className="text-slate-500 uppercase tracking-wider font-bold block mb-1">
                Endereço de Expedição
              </span>
              <p className="font-semibold text-slate-800 dark:text-slate-200">
                {orderDetails.deliveryAddress.street}, {orderDetails.deliveryAddress.number}
                {orderDetails.deliveryAddress.complement ? ` - ${orderDetails.deliveryAddress.complement}` : ""}
              </p>
              <p className="text-slate-600 dark:text-slate-400">
                {orderDetails.deliveryAddress.neighborhood} — {orderDetails.deliveryAddress.city}/{orderDetails.deliveryAddress.state}
              </p>
              <p className="text-slate-600 dark:text-slate-400">CEP: {orderDetails.deliveryAddress.cep}</p>
            </div>
          </Card>

          {/* Detalhamento de Cada Totem para a Fábrica */}
          <div className="space-y-4">
            {orderDetails.manufacturingSheets.map((sheet) => (
              <Card
                key={sheet.itemIndex}
                className="p-5 border-black/10 dark:border-slate-800 bg-white dark:bg-slate-950/70 space-y-4 shadow-sm dark:shadow-xl"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-black/10 dark:border-slate-800/80 pb-3">
                  <div className="flex items-center gap-2">
                    <span className="w-6 h-6 rounded bg-blue-100 dark:bg-indigo-600/30 text-[#0071e3] dark:text-indigo-300 text-xs font-mono font-bold flex items-center justify-center border border-blue-200 dark:border-indigo-500/40">
                      #{sheet.itemIndex}
                    </span>
                    <h3 className="text-base font-bold text-[#1d1d1f] dark:text-white">{sheet.cabinetModelName}</h3>
                  </div>
                  <Badge variant="secondary" className="text-[11px] font-mono">
                    Cor: {sheet.colorName}
                  </Badge>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
                  {/* Chassi e Dimensões */}
                  <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-900/60 border border-black/10 dark:border-slate-800/60 space-y-1.5">
                    <div className="font-bold text-slate-800 dark:text-slate-300 flex items-center gap-1.5">
                      <Cpu className="w-3.5 h-3.5 text-[#0071e3] dark:text-indigo-400" />
                      Dimensões Externas do Gabinete:
                    </div>
                    <p className="text-slate-600 dark:text-slate-400 font-mono text-[11px]">
                      Altura: <strong>{sheet.dimensionsMm.heightMm} mm</strong> | Largura: <strong>{sheet.dimensionsMm.widthMm} mm</strong> | Profundidade: <strong>{sheet.dimensionsMm.depthMm} mm</strong>
                    </p>
                    <p className="text-slate-500 text-[11px]">
                      Acabamento: {sheet.finishType}
                    </p>
                  </div>

                  {/* Recorte do Monitor */}
                  <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-900/60 border border-black/10 dark:border-slate-800/60 space-y-1.5">
                    <div className="font-bold text-slate-800 dark:text-slate-300 flex items-center gap-1.5">
                      <FileText className="w-3.5 h-3.5 text-cyan-600 dark:text-cyan-400" />
                      Recorte da Tela / Berço do Monitor:
                    </div>
                    <p className="text-slate-800 dark:text-slate-200 font-medium">{sheet.screenSpecs.monitorName}</p>
                    <p className="text-slate-600 dark:text-slate-400 font-mono text-[11px]">
                      Rasgo: {sheet.screenSpecs.screenCutoutMm}
                    </p>
                    <p className="text-slate-600 dark:text-slate-400 font-mono text-[11px]">
                      Fixação: {sheet.screenSpecs.vesaPattern}
                    </p>
                  </div>

                  {/* Recorte da Impressora */}
                  <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-900/60 border border-black/10 dark:border-slate-800/60 space-y-1.5">
                    <div className="font-bold text-slate-800 dark:text-slate-300 flex items-center gap-1.5">
                      <Printer className="w-3.5 h-3.5 text-amber-500 dark:text-amber-400" />
                      Abertura da Impressora Térmica:
                    </div>
                    <p className="text-slate-800 dark:text-slate-200 font-medium">{sheet.printerSpecs.printerName}</p>
                    <p className="text-slate-600 dark:text-slate-400 font-mono text-[11px]">
                      Saída: {sheet.printerSpecs.slotOpeningMm}
                    </p>
                    <p className="text-slate-600 dark:text-slate-400 font-mono text-[11px]">
                      Capacidade: {sheet.printerSpecs.rollSize}
                    </p>
                  </div>

                  {/* Scanner & Fechamento */}
                  <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-900/60 border border-black/10 dark:border-slate-800/60 space-y-1.5">
                    <div className="font-bold text-slate-800 dark:text-slate-300 flex items-center gap-1.5">
                      <ShieldCheck className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                      Leitor Óptico & Segurança:
                    </div>
                    <p className="text-slate-800 dark:text-slate-200 font-medium">{sheet.scannerSpecs.scannerName}</p>
                    <p className="text-slate-600 dark:text-slate-400 font-mono text-[11px]">
                      {sheet.scannerSpecs.windowSpecs}
                    </p>
                    <p className="text-slate-500 text-[11px]">
                      {sheet.securityLock}
                    </p>
                  </div>
                </div>

                <div className="p-2.5 rounded-lg bg-slate-50 dark:bg-slate-950 border border-black/10 dark:border-slate-800/60 text-[11px] text-slate-600 dark:text-slate-400 font-mono flex items-center justify-between">
                  <span>Ventilação: {sheet.ventilationSpecs}</span>
                  <span className="text-emerald-600 dark:text-emerald-400 font-bold">100% Homologado CNC</span>
                </div>
              </Card>
            ))}
          </div>
        </div>
      </div>
    );
  }

  // ----------------------------------------------------
  // TELA 2B: CHECKOUT TRANSPARENTE DO CARTÃO (1X A 10X NO SITE)
  // ----------------------------------------------------
  if (step === "awaiting_card" && orderDetails) {
    const fallbackPixEstimateCents =
      pixTotalWithShippingCents > 0
        ? pixTotalWithShippingCents
        : Math.round(orderDetails.totalCents * 0.95);
    const initialInstallmentsForCard =
      typeof orderDetails.payment.selectedInstallments === "number" &&
      orderDetails.payment.selectedInstallments >= 1 &&
      orderDetails.payment.selectedInstallments <= 10
        ? orderDetails.payment.selectedInstallments
        : selectedInstallments;

    return (
      <div className="max-w-3xl mx-auto px-4 py-8 space-y-5 animate-in fade-in-50 duration-400">
        <div className="flex items-center justify-between gap-2">
          <Button
            variant="ghost"
            size="sm"
            onClick={() => {
              clearPendingPurchaseCheck();
              setStep("form");
            }}
            className="text-xs text-slate-600 dark:text-slate-400 hover:text-black dark:hover:text-white"
          >
            <ArrowLeft className="w-3.5 h-3.5 mr-1.5" />
            Voltar e alterar dados / entrega
          </Button>

          <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-600 dark:text-emerald-400">
            <ShieldCheck className="w-4 h-4 shrink-0" />
            <span>Pedido {orderDetails.orderNumber}</span>
          </span>
        </div>

        <MercadoPagoTransparentCardForm
          orderId={orderDetails.id}
          orderNumber={orderDetails.orderNumber}
          statusToken={orderDetails.payment.statusToken || ""}
          cardBaseAmountCents={orderDetails.totalCents}
          pixAmountCents={fallbackPixEstimateCents}
          initialInstallments={initialInstallmentsForCard}
          defaultCardholderName={orderDetails.customer?.name || name}
          defaultEmail={orderDetails.customer?.email || email}
          defaultDocument={orderDetails.customer?.document || document}
          defaultPersonType={
            orderDetails.customer?.personType || personType
          }
          checkoutProUrl={orderDetails.payment.checkoutUrl}
          isBusyExternal={isRegeneratingPayment}
          externalNotice={paymentNotice}
          onInstallmentsChange={(inst) => {
            setSelectedInstallments(inst);
          }}
          onPaymentSuccess={(res) => {
            markAndTrackConfirmedPurchase(
              {
                orderId: orderDetails.id,
                orderNumber: orderDetails.orderNumber,
                totalCents: orderDetails.totalCents,
                shippingCents: orderDetails.shippingCents,
                paymentMethod: "credit_card",
                name: orderDetails.customer?.name || name,
                email: orderDetails.customer?.email || email,
                whatsapp: orderDetails.customer?.whatsapp || whatsapp,
                cep: orderDetails.deliveryAddress?.cep || cep,
                street: orderDetails.deliveryAddress?.street || street,
                number: orderDetails.deliveryAddress?.number || number,
                city: orderDetails.deliveryAddress?.city || city,
                state: orderDetails.deliveryAddress?.state || state,
                items: Array.isArray(orderDetails.items)
                  ? orderDetails.items.map((it: any) => ({
                      id: it.id,
                      modelId: it.configuration?.model?.id || it.modelId,
                      cabinetName:
                        it.configuration?.model?.name || it.cabinetName,
                      colorName: it.configuration?.color?.name || it.colorName,
                      isKitSelected: Boolean(
                        it.configuration?.monitor?.isKit || it.isKitSelected
                      ),
                      unitPriceCents: it.unitPriceCents,
                      quantity: it.quantity || 1,
                    }))
                  : undefined,
              },
              "transparent_card_checkout"
            );
            setOrderDetails((prev) =>
              prev
                ? {
                    ...prev,
                    status: "paid",
                    payment: {
                      ...prev.payment,
                      status: "paid",
                      gatewayPaymentId: res.paymentId,
                      selectedInstallments: res.installments,
                      paidAt: res.paidAt || new Date().toISOString(),
                    },
                  }
                : null
            );
            setStep("paid");
            clearPendingPurchaseCheck();
            clearCart();
            window.scrollTo({ top: 0, behavior: "smooth" });
          }}
          onSwitchToPix={() => handleRegenerateOrderPayment("pix", false)}
          onOpenCheckoutPro={(inst) =>
            handleRegenerateOrderPayment("credit_card", true, inst)
          }
        />
      </div>
    );
  }

  if (step === "awaiting_pix" && orderDetails) {
    const qrCodeUrl = orderDetails.payment.qrCodeUrl || "";

    return (
      <div className="max-w-2xl mx-auto px-4 py-8 space-y-6 animate-in fade-in-50 duration-500">
        <Button
          variant="ghost"
          size="sm"
          onClick={() => { clearPendingPurchaseCheck(); setStep("form"); }}
          className="text-xs text-slate-600 dark:text-slate-400 hover:text-black dark:hover:text-white"
        >
          <ArrowLeft className="w-3.5 h-3.5 mr-1.5" />
          Voltar e alterar dados
        </Button>

        <Card className="p-6 md:p-8 border-black/10 dark:border-indigo-500/30 bg-white dark:bg-slate-900/90 backdrop-blur-xl space-y-6 text-center shadow-md dark:shadow-xl">
          {/* Header do Pix */}
          <div className="space-y-2">
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-amber-500/10 border border-amber-500/30 text-amber-700 dark:text-amber-300 text-xs font-semibold">
              <Clock className="w-3.5 h-3.5 animate-pulse" />
              Aguardando Pagamento Pix — Expira em: {formatTimer(timeLeftSeconds)}
            </div>

            <h1 className="text-xl sm:text-2xl font-bold text-[#1d1d1f] dark:text-white tracking-tight">
              Pague com Pix para Iniciar a Fabricação
            </h1>
            <p className="text-xs text-slate-600 dark:text-slate-400 max-w-md mx-auto">
              Pedido <strong className="text-[#0071e3] dark:text-indigo-400 font-mono">{orderDetails.orderNumber}</strong> • Escaneie o QR Code abaixo no app do seu banco ou utilize o código Copia e Cola.
            </p>
          </div>

          {/* Valor em Destaque */}
          <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-950 border border-black/10 dark:border-slate-800 flex flex-col items-center justify-center">
            <span className="text-xs uppercase tracking-wider text-slate-500 font-bold">
              Valor Total do Pix
            </span>
            <span className="text-3xl sm:text-4xl font-black text-[#0071e3] dark:text-indigo-400 mt-1">
              {formatBRL(orderDetails.totalCents)}
            </span>
            <span className="text-[11px] text-slate-500 mt-1">
              Pagamento processado pelo Mercado Pago
            </span>
          </div>

          {/* QR Code Gráfico */}
          <div className="flex flex-col items-center justify-center space-y-3">
            <div className="p-3 bg-white rounded-2xl shadow-xl shadow-blue-900/10 dark:shadow-indigo-950/50 border-4 border-slate-200 dark:border-slate-800 inline-block">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={qrCodeUrl}
                alt="QR Code Pix"
                width={220}
                height={220}
                className="w-48 h-48 sm:w-56 sm:h-56 block object-contain"
              />
            </div>
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-emerald-500/10 border border-emerald-500/20 text-emerald-600 dark:text-emerald-400 text-xs font-semibold">
              <span className="w-2 h-2 rounded-full bg-emerald-500 dark:bg-emerald-400 animate-pulse" />
              <span>Detecção em Tempo Real Ativa (compensação sem refresh)</span>
            </div>
            <span className="text-xs text-slate-600 dark:text-slate-400 flex items-center gap-1.5">
              <QrCode className="w-4 h-4 text-cyan-600 dark:text-cyan-400" />
              Aponte a câmera do seu aplicativo bancário
            </span>
          </div>

          {/* Pix Copia e Cola */}
          <div className="space-y-2 text-left">
            <label className="text-xs font-semibold text-slate-700 dark:text-slate-300 block">
              Código Pix Copia e Cola
            </label>
            <div className="flex items-center gap-2">
              <input
                type="text"
                readOnly
                value={orderDetails.payment.pixCode}
                className="w-full bg-slate-50 dark:bg-slate-950 border border-black/15 dark:border-slate-800 rounded-xl px-3 py-2.5 text-xs font-mono text-slate-800 dark:text-slate-400 select-all focus:outline-none"
              />
              <Button
                variant={copied ? "primary" : "secondary"}
                onClick={handleCopyPix}
                className="shrink-0 h-10 px-4 font-bold text-xs"
              >
                {copied ? (
                  <>
                    <Check className="w-4 h-4 mr-1.5 text-emerald-500 dark:text-emerald-400" />
                    Copiado!
                  </>
                ) : (
                  <>
                    <Copy className="w-4 h-4 mr-1.5 text-[#0071e3] dark:text-cyan-400" />
                    Copiar
                  </>
                )}
              </Button>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-2">
            <Button
              type="button"
              variant="outline"
              disabled={isRegeneratingPayment}
              onClick={() => handleRegenerateOrderPayment("pix", false)}
              className="text-xs font-bold"
            >
              <RotateCcw className="w-3.5 h-3.5 mr-1.5" />
              Gerar Novo QR Code Pix (24h)
            </Button>
            <Button
              type="button"
              variant="secondary"
              disabled={isRegeneratingPayment}
              onClick={() => handleRegenerateOrderPayment("credit_card", false)}
              className="text-xs font-bold text-blue-700 dark:text-blue-300"
            >
              <CreditCard className="w-3.5 h-3.5 mr-1.5" />
              Pagar com Cartão (1x a 10x)
            </Button>
          </div>

          <p className="text-sm text-slate-600 dark:text-slate-300">A confirmação será automática após o Mercado Pago aprovar o pagamento.</p>
          {paymentNotice && <p role="status" className="text-sm text-amber-700 dark:text-amber-300 bg-amber-500/10 border border-amber-500/30 rounded-xl p-3">{paymentNotice}</p>}
        </Card>
      </div>
    );
  }

  // ----------------------------------------------------
  // TELA 1: FORMULÁRIO ENXUTO DE CHECKOUT
  // ----------------------------------------------------
  return (
    <div className="max-w-5xl mx-auto px-4 py-8 space-y-6 animate-in fade-in-50 duration-300">
      {/* Top Header */}
      <div className="flex items-center justify-between">
        <Button
          variant="ghost"
          size="sm"
          onClick={onBackToCart}
          className="text-xs text-slate-600 dark:text-slate-400 hover:text-black dark:hover:text-white"
        >
          <ArrowLeft className="w-3.5 h-3.5 mr-1.5" />
          Voltar ao Carrinho
        </Button>

        <div className="flex items-center gap-1.5 text-xs text-slate-600 dark:text-slate-400">
          <ShieldCheck className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
          <span>Checkout seguro · Mercado Pago</span>
        </div>
      </div>

      <div className="space-y-1">
        <h1 className="text-2xl sm:text-3xl font-extrabold text-[#1d1d1f] dark:text-white tracking-tight">
          Finalização do Pedido
        </h1>
        <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-400">
          Informe seus dados de faturamento e o endereço de entrega para gerarmos a ordem de fabricação.
        </p>
      </div>

      {(activeSharedAssembly || urlSharedCode) && (
        <div className="p-3.5 sm:p-4 rounded-2xl border border-[#0071e3]/30 bg-blue-50/70 dark:bg-indigo-950/35 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 shadow-sm">
          <div className="flex items-start gap-2.5">
            <div className="w-8 h-8 rounded-xl bg-[#0071e3] text-white flex items-center justify-center shrink-0 mt-0.5">
              <Share2 className="w-4 h-4" />
            </div>
            <div className="space-y-0.5">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs sm:text-sm font-black text-[#1d1d1f] dark:text-white">
                  Montagem compartilhada pronta ✓
                </span>
                {(activeSharedAssembly?.shareCode || urlSharedCode) && (
                  <span className="px-2 py-0.5 rounded-full bg-white dark:bg-slate-900 border border-[#0071e3]/25 text-[10px] font-mono font-bold text-[#0071e3] dark:text-cyan-300">
                    {activeSharedAssembly?.shareCode || urlSharedCode}
                  </span>
                )}
              </div>
              <p className="text-[11px] sm:text-xs text-slate-600 dark:text-slate-300">
                {activeSharedAssembly?.title
                  ? `Referência "${activeSharedAssembly.title}" carregada no carrinho. Selecione sua conta de login, entrega e pagamento abaixo.`
                  : "Seus totens já estão carregados no resumo ao lado. Selecione sua conta de login, entrega e pagamento abaixo."}
              </p>
              {activeSharedAssembly?.unavailableWarnings &&
                activeSharedAssembly.unavailableWarnings.length > 0 && (
                  <p className="text-[11px] font-semibold text-amber-700 dark:text-amber-300 pt-0.5">
                    ⚠️ {activeSharedAssembly.unavailableWarnings.join(" ")}
                  </p>
                )}
            </div>
          </div>

          <Link
            href="/carrinho"
            className="text-xs font-bold text-[#0071e3] dark:text-cyan-300 hover:underline shrink-0 self-end sm:self-center"
          >
            Revisar ou alterar itens no carrinho →
          </Link>
        </div>
      )}

      {errorMsg && (
        <div className="p-4 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-300 dark:border-rose-500/40 text-rose-700 dark:text-rose-300 text-xs flex items-center gap-3">
          <AlertCircle className="w-4 h-4 shrink-0 text-rose-500 dark:text-rose-400" />
          <span>{errorMsg}</span>
        </div>
      )}

      <form onSubmit={handleSubmitOrder} noValidate className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
        {/* Coluna Esquerda: Dados do Cliente e Endereço */}
        <div className="lg:col-span-7 space-y-6">
          {/* Seleção / Reconhecimento de Conta do Cliente (WhatsApp ou Google sem sair do Checkout) */}
          {loggedCustomer ? (
            <div className="p-4 sm:p-5 rounded-2xl border border-blue-500/20 bg-gradient-to-r from-blue-500/10 via-indigo-500/5 to-cyan-500/10 dark:from-blue-900/30 dark:via-indigo-900/20 dark:to-cyan-900/20 backdrop-blur-xl shadow-sm dark:shadow-md flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 animate-in fade-in-50 duration-300">
              <div className="flex items-start gap-3.5">
                <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-[#0071e3] to-indigo-600 flex items-center justify-center text-white shadow-md shadow-blue-500/25 shrink-0 mt-0.5">
                  <UserCheck className="w-5 h-5" />
                </div>
                <div>
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-sm font-bold text-slate-900 dark:text-white">
                      Olá, {loggedCustomer.name ? loggedCustomer.name.split(" ")[0] : "Cliente"}!
                    </span>
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-500/15 border border-emerald-500/30 text-emerald-700 dark:text-emerald-400">
                      <Sparkles className="w-3 h-3" />
                      Conta Selecionada
                    </span>
                  </div>
                  <p className="text-xs text-slate-600 dark:text-slate-300 mt-1 leading-relaxed">
                    {authStatusNotice ||
                      (cepSuccess && street
                        ? "Preenchemos seus dados cadastrais e endereço automaticamente para agilizar sua compra."
                        : "Preenchemos seus dados cadastrais automaticamente com base na sua conta TotemPro.")}
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2 self-end sm:self-center shrink-0">
                {loggedCustomer.addresses && loggedCustomer.addresses.length > 0 && (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => setShowAddressPicker(!showAddressPicker)}
                    className="text-xs font-semibold text-blue-700 dark:text-blue-300 border-blue-200 dark:border-blue-800/60 bg-white/80 dark:bg-slate-800/80 hover:bg-blue-50 dark:hover:bg-slate-700"
                  >
                    <MapPin className="w-3.5 h-3.5 mr-1 text-[#0071e3]" />
                    {showAddressPicker ? "Ocultar Endereços" : `Meus Endereços (${loggedCustomer.addresses.length})`}
                  </Button>
                )}
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setAuthModalState({ open: true, tab: "whatsapp" })}
                  className="text-xs font-semibold"
                >
                  <RefreshCw className="w-3 h-3 mr-1" />
                  Trocar de Conta
                </Button>
                <button
                  type="button"
                  onClick={handleClearBuyerFields}
                  className="text-[11px] text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-white underline font-medium transition-colors cursor-pointer px-1"
                >
                  Limpar dados
                </button>
              </div>
            </div>
          ) : (
            <div className="px-3.5 py-2.5 rounded-2xl border border-[#0071e3]/20 bg-blue-50/60 dark:bg-slate-900/80 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 shadow-xs">
              <div className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300">
                <UserCheck className="w-4 h-4 text-[#0071e3] dark:text-cyan-400 shrink-0" />
                <span>
                  <strong className="text-[#1d1d1f] dark:text-white">Já comprou antes?</strong>{" "}
                  <span className="text-slate-500 dark:text-slate-400">Preenchimento automático (opcional):</span>
                </span>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={() => setAuthModalState({ open: true, tab: "whatsapp" })}
                  className="py-1.5 px-3 h-auto font-bold text-[11px] bg-emerald-600 hover:bg-emerald-500 text-white border-transparent shadow-xs"
                >
                  <Smartphone className="w-3.5 h-3.5 mr-1 shrink-0" />
                  <span>WhatsApp</span>
                </Button>

                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={isGoogleDirectLoading}
                  onClick={handleDirectGoogleButtonClick}
                  className="py-1.5 px-3 h-auto font-bold text-[11px] bg-white dark:bg-slate-950 border-black/15 dark:border-slate-700 text-slate-800 dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-slate-800 active:scale-[0.98] transition-transform"
                >
                  {isGoogleDirectLoading ? (
                    <>
                      <Loader2 className="w-3 h-3 mr-1 animate-spin text-[#0071e3] shrink-0" />
                      <span>Conectando...</span>
                    </>
                  ) : (
                    <>
                      <GoogleColorIcon className="w-3.5 h-3.5 mr-1 shrink-0" />
                      <span>Entrar com Conta Google</span>
                    </>
                  )}
                </Button>
              </div>
            </div>
          )}

          {/* Card 1: Tipo de Comprador e Dados */}
          <Card className="p-5 sm:p-6 border-black/10 dark:border-slate-800 bg-white dark:bg-slate-900/60 backdrop-blur-xl space-y-5 shadow-sm dark:shadow-xl">
            <div className="flex items-center justify-between pb-3 border-b border-black/10 dark:border-slate-800">
              <h2 className="text-sm font-bold text-[#1d1d1f] dark:text-white flex items-center gap-2">
                <User className="w-4 h-4 text-[#0071e3] dark:text-indigo-400" />
                1. Dados do Comprador
              </h2>

              {/* Seletor PF / PJ */}
              <div className="flex items-center bg-slate-100 dark:bg-slate-950 p-0.5 rounded-lg border border-black/10 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => {
                    setPersonType("individual");
                    setDocument("");
                  }}
                  className={`px-3 py-1 text-xs font-semibold rounded-md transition-all ${
                    personType === "individual"
                      ? "bg-[#0071e3] dark:bg-indigo-600 text-white shadow"
                      : "text-slate-600 dark:text-slate-400 hover:text-black dark:hover:text-slate-200"
                  }`}
                >
                  Pessoa Física
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setPersonType("company");
                    setDocument("");
                  }}
                  className={`px-3 py-1 text-xs font-semibold rounded-md transition-all ${
                    personType === "company"
                      ? "bg-[#0071e3] dark:bg-indigo-600 text-white shadow"
                      : "text-slate-600 dark:text-slate-400 hover:text-black dark:hover:text-slate-200"
                  }`}
                >
                  Pessoa Jurídica
                </button>
              </div>
            </div>

            <div className="space-y-4 text-xs">
              {/* Bloco Prioritário Mobile-First: Captura Imediata de WhatsApp + Nome */}
              <div className="p-3.5 sm:p-4 rounded-xl border border-emerald-500/30 bg-emerald-500/5 dark:bg-emerald-950/20 space-y-3">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <span className="inline-flex items-center gap-1.5 text-[11px] font-bold text-emerald-700 dark:text-emerald-300">
                    <Smartphone className="w-3.5 h-3.5 shrink-0" />
                    Passo Rápido: Salve seu contato para garantir sua configuração
                  </span>
                  {whatsapp.replace(/\D/g, "").length >= 10 && name.trim().length >= 2 ? (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-500/15 border border-emerald-500/30 text-[10px] font-bold text-emerald-700 dark:text-emerald-300">
                      <CheckCircle2 className="w-3 h-3" />
                      Contato salvo ✓
                    </span>
                  ) : (
                    <span className="text-[10px] text-slate-500 dark:text-slate-400">
                      Leva 10 segundos
                    </span>
                  )}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                  <div>
                    <label htmlFor="checkout-whatsapp" className="block text-slate-800 dark:text-slate-200 font-bold mb-1">
                      WhatsApp com DDD *
                    </label>
                    <Input
                      id="checkout-whatsapp"
                      name="tel"
                      type="tel"
                      inputMode="tel"
                      autoComplete="tel"
                      placeholder="(11) 99999-9999"
                      value={whatsapp}
                      onChange={(e) => setWhatsapp(maskPhone(e.target.value))}
                      onBlur={() => syncCheckoutDraftNow("whatsapp_blur")}
                      required
                    />
                  </div>

                  <div>
                    <label htmlFor="checkout-name" className="block text-slate-800 dark:text-slate-200 font-bold mb-1">
                      {personType === "individual" ? "Nome Completo" : "Razão Social da Empresa"} *
                    </label>
                    <Input
                      id="checkout-name"
                      name="name"
                      type="text"
                      autoComplete="name"
                      placeholder={personType === "individual" ? "Ex: João da Silva" : "Ex: X-Point Soluções Tecnológicas Ltda"}
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      onBlur={() => syncCheckoutDraftNow("name_blur")}
                      required
                    />
                  </div>
                </div>
              </div>

              {personType === "company" ? (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label htmlFor="checkout-email-pj" className="block text-slate-700 dark:text-slate-300 font-semibold mb-1">
                      E-mail Corporativo / Faturamento *
                    </label>
                    <Input
                      id="checkout-email-pj"
                      name="email"
                      type="email"
                      autoComplete="email"
                      placeholder="contato@empresa.com.br"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      onBlur={() => syncCheckoutDraftNow("email_blur")}
                      required
                    />
                  </div>

                  <div>
                    <label htmlFor="checkout-cnpj" className="block text-slate-700 dark:text-slate-300 font-semibold mb-1">
                      CNPJ da Empresa *
                    </label>
                    <Input
                      id="checkout-cnpj"
                      name="cnpj"
                      type="text"
                      inputMode="numeric"
                      placeholder="00.000.000/0000-00"
                      value={document}
                      onChange={(e) => setDocument(maskCNPJ(e.target.value))}
                      onBlur={() => syncCheckoutDraftNow("document_blur")}
                      required
                    />
                  </div>
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label htmlFor="checkout-email-pf" className="block text-slate-700 dark:text-slate-300 font-semibold mb-1">
                      E-mail para Acompanhamento e Rastreio *
                    </label>
                    <Input
                      id="checkout-email-pf"
                      name="email"
                      type="email"
                      autoComplete="email"
                      placeholder="seuemail@exemplo.com.br"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      onBlur={() => syncCheckoutDraftNow("email_blur")}
                      required
                    />
                  </div>

                  <div>
                    <label htmlFor="checkout-cpf" className="block text-slate-700 dark:text-slate-300 font-semibold mb-1">
                      CPF do Comprador *
                    </label>
                    <Input
                      id="checkout-cpf"
                      name="cpf"
                      inputMode="numeric"
                      placeholder="000.000.000-00"
                      value={document}
                      onChange={(e) => setDocument(maskCPF(e.target.value))}
                      onBlur={() => syncCheckoutDraftNow("document_blur")}
                      required
                    />
                  </div>
                </div>
              )}
            </div>
          </Card>

          {/* Card 2: Endereço de Entrega */}
          <Card className="p-5 sm:p-6 border-black/10 dark:border-slate-800 bg-white dark:bg-slate-900/60 backdrop-blur-xl space-y-5 shadow-sm dark:shadow-xl">
            <div className="pb-3 border-b border-black/10 dark:border-slate-800 flex items-center justify-between flex-wrap gap-2">
              <div className="flex items-center gap-2">
                <h2 className="text-sm font-bold text-[#1d1d1f] dark:text-white flex items-center gap-2">
                  <Truck className="w-4 h-4 text-cyan-600 dark:text-cyan-400" />
                  2. Endereço de Entrega da Carga
                </h2>
                {loggedCustomer && loggedCustomer.addresses && loggedCustomer.addresses.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setShowAddressPicker(!showAddressPicker)}
                    className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#0071e3] hover:underline cursor-pointer ml-1"
                  >
                    <MapPin className="w-3 h-3" />
                    Trocar endereço ({loggedCustomer.addresses.length})
                  </button>
                )}
              </div>
              {isLoadingCep ? (
                <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-blue-50 border border-blue-200 text-[#0071e3] text-xs font-semibold animate-pulse">
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  <span>Consultando CEP...</span>
                </span>
              ) : cepSuccess ? (
                <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-700 text-xs font-semibold animate-in fade-in">
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                  <span>Endereço preenchido</span>
                </span>
              ) : null}
            </div>

            <div className="space-y-4 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div>
                  <label htmlFor="checkout-cep" className="block text-slate-700 dark:text-slate-300 font-semibold mb-1">CEP *</label>
                  <div className="relative">
                    <Input
                      id="checkout-cep"
                      name="postal-code"
                      type="text"
                      inputMode="numeric"
                      autoComplete="postal-code"
                      placeholder="00000-000"
                      value={cep}
                      onChange={handleCepChange}
                      onBlur={() => syncCheckoutDraftNow("cep_blur")}
                      required
                      className={isLoadingCep ? "pr-9 border-[#0071e3] ring-1 ring-[#0071e3]/20" : ""}
                    />
                    {isLoadingCep && (
                      <div className="absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none">
                        <Loader2 className="w-4 h-4 text-[#0071e3] animate-spin" />
                      </div>
                    )}
                    {!isLoadingCep && cepSuccess && (
                      <div className="absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none">
                        <CheckCircle2 className="w-4 h-4 text-emerald-500 animate-in zoom-in" />
                      </div>
                    )}
                  </div>
                </div>
                <div className="sm:col-span-2 flex items-end">
                  <span className="text-[11px] text-slate-500 mb-2">
                    Preenchimento automático via ViaCEP ao digitar 8 números.
                  </span>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div className="sm:col-span-2">
                  <label htmlFor="checkout-street" className="block text-slate-700 dark:text-slate-300 font-semibold mb-1">Logradouro / Rua *</label>
                  <Input
                    id="checkout-street"
                    name="street-address"
                    type="text"
                    autoComplete="address-line1"
                    placeholder={isLoadingCep ? "Buscando logradouro..." : "Ex: Av. Paulista"}
                    value={street}
                    onChange={(e) => setStreet(e.target.value)}
                    onBlur={() => syncCheckoutDraftNow("street_blur")}
                    required
                    className={isLoadingCep ? "animate-pulse bg-blue-50/30" : ""}
                  />
                </div>
                <div>
                  <label htmlFor="checkout-number" className="block text-slate-700 dark:text-slate-300 font-semibold mb-1">Número *</label>
                  <Input
                    id="checkout-number"
                    name="address-number"
                    type="text"
                    placeholder="Ex: 1000"
                    value={number}
                    onChange={(e) => setNumber(e.target.value)}
                    onBlur={() => syncCheckoutDraftNow("number_blur")}
                    required
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div>
                  <label htmlFor="checkout-complement" className="block text-slate-700 dark:text-slate-300 font-semibold mb-1">Complemento</label>
                  <Input
                    id="checkout-complement"
                    name="address-line2"
                    type="text"
                    autoComplete="address-line2"
                    placeholder="Sala 402, Bloco B"
                    value={complement}
                    onChange={(e) => setComplement(e.target.value)}
                    onBlur={() => syncCheckoutDraftNow("complement_blur")}
                  />
                </div>
                <div>
                  <label htmlFor="checkout-neighborhood" className="block text-slate-700 dark:text-slate-300 font-semibold mb-1">Bairro *</label>
                  <Input
                    id="checkout-neighborhood"
                    name="neighborhood"
                    type="text"
                    placeholder={isLoadingCep ? "Buscando bairro..." : "Bela Vista"}
                    value={neighborhood}
                    onChange={(e) => setNeighborhood(e.target.value)}
                    onBlur={() => syncCheckoutDraftNow("neighborhood_blur")}
                    required
                    className={isLoadingCep ? "animate-pulse bg-blue-50/30" : ""}
                  />
                </div>
                <div>
                  <label htmlFor="checkout-city" className="block text-slate-700 dark:text-slate-300 font-semibold mb-1">Cidade / UF *</label>
                  <div className="flex gap-2">
                    <Input
                      id="checkout-city"
                      name="city"
                      type="text"
                      autoComplete="address-level2"
                      placeholder={isLoadingCep ? "Buscando cidade..." : "São Paulo"}
                      value={city}
                      onChange={(e) => setCity(e.target.value)}
                      onBlur={() => syncCheckoutDraftNow("city_blur")}
                      required
                      className={`flex-1 ${isLoadingCep ? "animate-pulse bg-blue-50/30" : ""}`}
                    />
                    <Input
                      id="checkout-state"
                      name="state"
                      type="text"
                      autoComplete="address-level1"
                      aria-label="UF (Estado)"
                      placeholder="SP"
                      value={state}
                      onChange={(e) => setState(e.target.value)}
                      onBlur={() => syncCheckoutDraftNow("state_blur")}
                      required
                      className="w-14 text-center uppercase"
                      maxLength={2}
                    />
                  </div>
                </div>
              </div>

              {/* Seletor Visual de Endereços Cadastrados */}
              {loggedCustomer && loggedCustomer.addresses && loggedCustomer.addresses.length > 0 && showAddressPicker && (
                <div className="p-4 rounded-xl border border-blue-200 dark:border-blue-900/60 bg-blue-50/50 dark:bg-slate-950/60 space-y-3 animate-in fade-in-50">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-slate-800 dark:text-slate-200 flex items-center gap-1.5">
                      <MapPin className="w-3.5 h-3.5 text-[#0071e3]" />
                      Selecione um endereço cadastrado na sua conta:
                    </span>
                    <button
                      type="button"
                      onClick={() => setShowAddressPicker(false)}
                      className="text-[11px] text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white underline cursor-pointer"
                    >
                      Fechar
                    </button>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    {loggedCustomer.addresses.map((addr: any, idx: number) => {
                      const isSelected = selectedAddressIndex === idx || (addr.cep === cep.replace(/\D/g, "") && addr.number === number);
                      return (
                        <div
                          key={idx}
                          onClick={() => handleSelectAddress(addr, idx)}
                          className={`p-3 rounded-lg border text-xs cursor-pointer transition-all ${
                            isSelected
                              ? "border-[#0071e3] bg-blue-500/10 shadow-sm"
                              : "border-black/10 dark:border-slate-800 bg-white dark:bg-slate-900 hover:border-blue-300 dark:hover:border-slate-700"
                          }`}
                        >
                          <div className="flex items-center justify-between gap-1 mb-1">
                            <span className="font-bold text-slate-900 dark:text-white">
                              {addr.street}, {addr.number}
                            </span>
                            {idx === 0 && (
                              <span className="text-[10px] px-1.5 py-0.5 rounded bg-blue-100 dark:bg-blue-950 text-blue-700 dark:text-blue-300 font-semibold">
                                Padrão
                              </span>
                            )}
                          </div>
                          <p className="text-slate-500 dark:text-slate-400 text-[11px]">
                            {addr.complement ? `${addr.complement} - ` : ""}{addr.neighborhood}
                          </p>
                          <p className="text-slate-500 dark:text-slate-400 text-[11px]">
                            {addr.city}/{addr.state} — CEP {addr.cep}
                          </p>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Opção para Salvar/Atualizar Endereço na Conta */}
              {loggedCustomer && (
                <div className="pt-2 border-t border-black/5 dark:border-slate-800/80">
                  <label className="flex items-center gap-2 cursor-pointer text-xs text-slate-600 dark:text-slate-300">
                    <input
                      type="checkbox"
                      checked={saveToProfile}
                      onChange={(e) => setSaveToProfile(e.target.checked)}
                      className="rounded border-slate-300 dark:border-slate-700 text-[#0071e3] focus:ring-[#0071e3] h-4 w-4"
                    />
                    <span>Salvar ou atualizar este endereço como padrão para minhas próximas compras</span>
                  </label>
                </div>
              )}
            </div>
          </Card>

          {/* Card 3: Opções de Frete e Retirada */}
          <div id="checkout-shipping-section" ref={shippingSectionRef} className="scroll-mt-24">
          <Card className={`p-5 sm:p-6 backdrop-blur-xl space-y-4 shadow-sm dark:shadow-xl transition-colors ${
            !selectedShippingQuote
              ? "border-amber-400/70 dark:border-amber-500/50 bg-white dark:bg-slate-900/60"
              : "border-black/10 dark:border-slate-800 bg-white dark:bg-slate-900/60"
          }`}>
            <div className="pb-3 border-b border-black/10 dark:border-slate-800 flex items-center justify-between flex-wrap gap-2">
              <h2 className="text-sm font-bold text-[#1d1d1f] dark:text-white flex items-center gap-2">
                <Truck className="w-4 h-4 text-[#0071e3] dark:text-indigo-400" />
                3. Modalidade de Envio & Frete
              </h2>
              {isLoadingShipping && (
                <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-blue-50 border border-blue-200 text-[#0071e3] text-xs font-semibold animate-pulse">
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  <span>
                    {shippingRetryAttempt === 2
                      ? "Conectando Rota Segura (Tentativa 2 de 2)..."
                      : "Consultando Correios (Tentativa 1 de 2)..."}
                  </span>
                </span>
              )}
            </div>

            {shippingError && !isCorreiosDown && (
              <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-300 dark:border-amber-600/40 text-amber-800 dark:text-amber-300 text-xs flex items-center gap-2">
                <AlertCircle className="w-4 h-4 shrink-0 text-amber-600 dark:text-amber-400" />
                <span>{shippingError}</span>
              </div>
            )}

            {/* Estado 1: Nenhum CEP digitado ainda */}
            {cep.replace(/\D/g, "").length !== 8 && shippingQuotes.length === 0 && !isLoadingShipping ? (
              <div className="p-5 rounded-xl bg-slate-50 dark:bg-slate-950/50 border border-dashed border-black/15 dark:border-slate-800 text-center text-xs text-slate-500">
                <Truck className="w-8 h-8 mx-auto mb-2 text-slate-400 stroke-[1.5]" />
                <p className="font-semibold text-slate-700 dark:text-slate-300">
                  Informe o CEP de entrega no campo acima
                </p>
                <p className="text-[11px] text-slate-400 mt-1 max-w-sm mx-auto">
                  O sistema calculará automaticamente os prazos e taxas oficiais para Correios (SEDEX / PAC com contrato), Transportadora Rodoviária Especial e Retirada Grátis.
                </p>
              </div>
            ) : isLoadingShipping && shippingQuotes.length === 0 ? (
              /* Estado 2: Loading Inicial Aprimorado com Identificação em Tempo Real */
              <div className="space-y-3 animate-in fade-in duration-300">
                <div className="p-4 rounded-2xl bg-gradient-to-br from-blue-50/90 via-indigo-50/70 to-slate-50 dark:from-slate-900 dark:via-indigo-950/40 dark:to-slate-950 border border-blue-200 dark:border-indigo-800/80 shadow-md space-y-3">
                  <div className="flex items-center gap-3">
                    <div className="w-10 h-10 rounded-xl bg-gradient-to-tr from-[#0071e3] to-blue-500 text-white flex items-center justify-center shrink-0 shadow-md shadow-blue-500/25">
                      <Truck className="w-5 h-5 animate-bounce" />
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center justify-between flex-wrap gap-1">
                        <span className="text-xs sm:text-sm font-bold text-[#1d1d1f] dark:text-white flex items-center gap-2">
                          <span>
                            {shippingRetryAttempt === 2
                              ? "Servidores da ECT oscilaram. Conectando via Rota Segura (Tentativa 2 de 2)..."
                              : "Consultando cotação oficial dos Correios (Tentativa 1 de 2)..."}
                          </span>
                          <span className="w-2 h-2 rounded-full bg-[#0071e3] animate-ping" />
                        </span>
                        <span className="text-[10px] font-bold text-[#0071e3] dark:text-cyan-400 bg-white dark:bg-slate-900 px-2.5 py-0.5 rounded-full border border-blue-200 dark:border-indigo-800 shadow-sm">
                          Garantia Contrato ECT
                        </span>
                      </div>
                      <p className="text-[11px] text-slate-600 dark:text-slate-400 mt-0.5">
                        {shippingRetryAttempt === 2
                          ? "Garantindo tarifa oficial e prazos com base no Contrato AG 9912722993 da fábrica (AC Taboão da Serra)..."
                          : `Calculando cubagem oficial por unidade, seguro postal de valor declarado e tarifas contratuais para o CEP ${cep}...`}
                      </p>
                    </div>
                  </div>

                  {/* Barra de Progresso Suave Indeterminada */}
                  <div className="w-full bg-blue-100 dark:bg-slate-800 h-1.5 rounded-full overflow-hidden">
                    <div className="bg-[#0071e3] h-full rounded-full w-2/3 animate-[pulse_1.5s_infinite]" />
                  </div>
                </div>

                {/* Skeletons animados das opções */}
                {[1, 2, 3].map((idx) => (
                  <div
                    key={idx}
                    className="p-3.5 rounded-xl border border-black/10 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-900/40 space-y-2 animate-pulse"
                  >
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2.5">
                        <div className="w-4 h-4 rounded-full bg-slate-200 dark:bg-slate-800" />
                        <div className="h-4 bg-slate-200 dark:bg-slate-800 rounded w-36" />
                      </div>
                      <div className="h-4 bg-blue-100 dark:bg-indigo-900/50 rounded w-20" />
                    </div>
                    <div className="h-3 bg-slate-100 dark:bg-slate-800/60 rounded w-48 ml-6" />
                  </div>
                ))}
              </div>
            ) : isCorreiosDown ? (
              /* Estado 3: Tela Amigável de Instabilidade / Manutenção dos Correios com Auto-polling (5s) e Botão (20s) */
              <div className="p-4 sm:p-5 rounded-2xl bg-gradient-to-br from-amber-50/90 via-orange-50/50 to-slate-50 dark:from-slate-900 dark:via-amber-950/30 dark:to-slate-950 border border-amber-300/80 dark:border-amber-600/40 shadow-lg space-y-4 animate-in fade-in zoom-in-95 duration-200">
                <div className="flex items-start gap-3">
                  <div className="w-10 h-10 rounded-xl bg-amber-500 text-white flex items-center justify-center shrink-0 shadow-md shadow-amber-500/25 mt-0.5">
                    <AlertCircle className="w-5 h-5" />
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center justify-between flex-wrap gap-1">
                      <h3 className="text-xs sm:text-sm font-bold text-amber-950 dark:text-amber-200">
                        Serviço dos Correios em Manutenção ou Instabilidade
                      </h3>
                      <span className="inline-flex items-center gap-1.5 text-[10px] font-bold text-emerald-700 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/60 px-2.5 py-0.5 rounded-full border border-emerald-200 dark:border-emerald-800">
                        <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-ping" />
                        Auto-Reconexão Ativa
                      </span>
                    </div>
                    <p className="text-xs text-amber-800 dark:text-amber-300/90 mt-1 leading-relaxed">
                      A API oficial dos Correios está passando por uma oscilação momentânea para o cálculo de SEDEX e PAC. <strong>Fique tranquilo!</strong> Nosso sistema já está consultando automaticamente em segundo plano a cada <strong>5 segundos</strong> para carregar suas tarifas assim que a conexão restabelecer.
                    </p>
                  </div>
                </div>

                {/* Status do Polling em Tempo Real */}
                <div className="flex items-center justify-between p-2.5 rounded-xl bg-white/80 dark:bg-slate-950/60 border border-amber-200 dark:border-amber-900/60 text-xs">
                  <div className="flex items-center gap-2 text-slate-700 dark:text-slate-300">
                    <Loader2 className={`w-3.5 h-3.5 text-amber-600 dark:text-amber-400 ${isAutoPollingShipping ? "animate-spin" : "opacity-50"}`} />
                    <span className="text-[11px] font-medium">
                      {isAutoPollingShipping
                        ? "Verificando servidores dos Correios agora..."
                        : "Monitorando restabelecimento da API a cada 5 segundos..."}
                    </span>
                  </div>
                  <span className="text-[10px] font-mono text-slate-500 dark:text-slate-400 hidden sm:inline">
                    CEP: {cep}
                  </span>
                </div>

                {/* Botão de Consulta Manual do Cliente com Cooldown de 20s */}
                <div className="flex flex-col sm:flex-row items-center gap-2 pt-1">
                  <button
                    type="button"
                    onClick={handleManualRetryShipping}
                    disabled={shippingCooldown > 0 || isLoadingShipping}
                    className={`w-full sm:w-auto px-4 py-2.5 rounded-xl text-xs font-bold flex items-center justify-center gap-2 transition-all shadow-sm ${
                      shippingCooldown > 0 || isLoadingShipping
                        ? "bg-slate-100 dark:bg-slate-800 text-slate-400 border border-slate-200 dark:border-slate-700 cursor-not-allowed"
                        : "bg-amber-600 hover:bg-amber-500 text-white shadow-amber-600/20 active:scale-95 cursor-pointer"
                    }`}
                  >
                    {shippingCooldown > 0 ? (
                      <>
                        <Clock className="w-3.5 h-3.5 animate-spin text-amber-500" />
                        <span>Consultar Novamente ({shippingCooldown}s)</span>
                      </>
                    ) : (
                      <>
                        <RotateCcw className="w-3.5 h-3.5" />
                        <span>Consultar Novamente Agora</span>
                      </>
                    )}
                  </button>

                  <a
                    href="https://wa.me/5511991649959?text=Ol%C3%A1%2C%20a%20API%20dos%20Correios%20est%C3%A1%20oscilando%20no%20site.%20Poderia%20cotar%20meu%20frete%20manualmente%3F"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="w-full sm:w-auto px-4 py-2.5 rounded-xl text-xs font-bold text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/40 hover:bg-emerald-100 border border-emerald-200 dark:border-emerald-800/60 flex items-center justify-center gap-1.5 transition-all cursor-pointer"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                    <span>Cotar via WhatsApp com Logística</span>
                  </a>
                </div>

                {/* Opção Alternativa Imediata: Retirada Grátis */}
                <div className="pt-2 border-t border-amber-200/80 dark:border-slate-800 flex items-center justify-between flex-wrap gap-2 text-xs">
                  <span className="text-[11px] text-slate-600 dark:text-slate-400">
                    Prefere não aguardar? Você pode retirar sem custo em nossa fábrica em Taboão da Serra - SP.
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      const pickupFallback: ShippingQuote = {
                        id: "retirada_fabrica",
                        name: "Retirada na Fábrica (Pronta Entrega / Agendada)",
                        carrier: "X-Point Engenharia (SP)",
                        priceCents: 0,
                        deliveryDaysMin: 5,
                        deliveryDaysMax: 8,
                        description: "Coleta direta sem custo após produção e usinagem CNC no galpão industrial (Taboão da Serra - SP)",
                        isAvailable: true,
                        badge: "Grátis",
                      };
                      setShippingQuotes([pickupFallback]);
                      setSelectedShippingId("retirada_fabrica");
                      setIsCorreiosDown(false);
                      setShippingError(null);
                    }}
                    className="text-[11px] font-bold text-[#0071e3] hover:underline cursor-pointer"
                  >
                    Selecionar Retirada Grátis
                  </button>
                </div>
              </div>
            ) : shippingQuotes.length > 0 ? (
              /* Estado 4: Cotações Carregadas com Sucesso */
              <div className="space-y-3">
                {isLoadingShipping && shippingQuotes.length > 0 && (
                  <div className="p-2 rounded-lg bg-blue-50 border border-blue-200 text-[#0071e3] text-xs font-semibold flex items-center gap-2 animate-pulse">
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    <span>Recalculando cotações com base no novo endereço...</span>
                  </div>
                )}

                {shippingAuditMode === "live_cws" ? (
                  <div className="flex items-center gap-2 p-2.5 rounded-lg bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800/50 text-[11px] text-emerald-800 dark:text-emerald-300">
                    <ShieldCheck className="w-4 h-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
                    <span>
                      <strong>API Oficial Correios CWS Ativa:</strong> Tarifas calculadas em tempo real pelo Contrato ECT 9912722993 com cubagem e seguro de carga inclusos.
                    </span>
                  </div>
                ) : (
                  <div className="flex items-center gap-2 p-2.5 rounded-lg bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/50 text-[11px] text-amber-900 dark:text-amber-300">
                    <ShieldCheck className="w-4 h-4 shrink-0 text-amber-600 dark:text-amber-400" />
                    <span>
                      <strong>Modo Contingência Segura (Contrato ECT 9912722993):</strong> Consulta online CWS indisponível no momento; tarifa calculada pela matriz contratual recalibrada com margem de proteção.
                    </span>
                  </div>
                )}

                {!selectedShippingQuote && (
                  <div className="flex items-center gap-2 p-2.5 rounded-lg bg-amber-50 dark:bg-amber-950/30 border border-amber-300 dark:border-amber-700/60 text-xs font-bold text-amber-900 dark:text-amber-200">
                    <AlertCircle className="w-4 h-4 shrink-0 text-amber-600 dark:text-amber-400" />
                    <span>
                      Selecione abaixo como deseja receber ou retirar seu pedido para liberar o pagamento:
                    </span>
                  </div>
                )}

                {orderQuotesForDisplay(shippingQuotes).map((quote) => {
                  const isSelected = selectedShippingId === quote.id;
                  const isAvailable = quote.isAvailable;
                  const priceDisplay = formatQuotePriceDisplay(quote);

                  return (
                    <div
                      key={quote.id}
                      onClick={() => {
                        if (isAvailable) {
                          setSelectedShippingId(quote.id);
                          setErrorMsg(null);
                          if (typeof window !== "undefined") {
                            sessionStorage.setItem("totem_shipping_option_id", quote.id);
                            sessionStorage.setItem("totem_shipping_explicit_choice", "1");
                          }
                        }
                      }}
                      className={`p-3.5 rounded-xl border transition-all select-none ${
                        !isAvailable
                          ? "opacity-60 bg-slate-50/60 dark:bg-slate-950/40 border-black/10 dark:border-slate-800/60 cursor-not-allowed"
                          : isSelected
                          ? "border-[#0071e3] bg-blue-50/60 dark:bg-blue-950/20 shadow-sm ring-1 ring-[#0071e3] cursor-pointer"
                          : "border-black/10 dark:border-slate-800 hover:border-black/20 dark:hover:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800/40 cursor-pointer"
                      }`}
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div className="flex items-start gap-3">
                          <div
                            className={`w-5 h-5 rounded-full border flex items-center justify-center shrink-0 mt-0.5 transition-colors ${
                              !isAvailable
                                ? "border-slate-300 dark:border-slate-700 bg-slate-200 dark:bg-slate-800 text-slate-400"
                                : isSelected
                                ? "border-[#0071e3] bg-[#0071e3] text-white"
                                : "border-black/20 dark:border-slate-600 bg-white dark:bg-slate-800"
                            }`}
                          >
                            {isSelected && <Check className="w-3 h-3 stroke-[3]" />}
                          </div>

                          <div className="space-y-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="font-bold text-xs sm:text-sm text-[#1d1d1f] dark:text-white">
                                {quote.name}
                              </span>
                              {quote.badge && (
                                <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-blue-100 dark:bg-blue-900/50 text-[#0071e3] dark:text-blue-300 border border-blue-200 dark:border-blue-800">
                                  {quote.badge}
                                </span>
                              )}
                            </div>
                            <p className="text-[11px] text-slate-600 dark:text-slate-400">
                              {quote.description}
                            </p>
                            {isAvailable ? (
                              <div className="space-y-1">
                                <div className="flex items-center gap-2 text-[11px] text-slate-500 font-medium">
                                  <Clock className="w-3 h-3 text-slate-400" />
                                  <span>
                                    Prazo estimado: {quote.deliveryDaysMin} a {quote.deliveryDaysMax} dias úteis
                                  </span>
                                </div>
                                {quote.provenance && (
                                  <div className="flex items-center gap-1.5 text-[10px] text-emerald-600 dark:text-emerald-400 font-mono">
                                    <ShieldCheck className="w-3 h-3 shrink-0" />
                                    <span>
                                      {quote.provenance.source === "correios_live_cws_api"
                                        ? `Auditado (${quote.provenance.antiFailureChecksum}) • Online CWS`
                                        : quote.provenance.source === "correios_contract_ground_truth"
                                        ? `Contingência Segura (${quote.provenance.antiFailureChecksum}) • Contrato ECT`
                                        : `Auditado (${quote.provenance.antiFailureChecksum}) • Contrato ECT`}
                                    </span>
                                  </div>
                                )}
                              </div>
                            ) : (
                              <p className="text-[11px] text-rose-600 dark:text-rose-400 font-medium flex items-center gap-1 mt-1">
                                <AlertCircle className="w-3 h-3 shrink-0" />
                                {quote.unavailableReason}
                              </p>
                            )}
                          </div>
                        </div>


                        <div className="text-right shrink-0">
                          <span
                            className={`text-sm sm:text-base font-extrabold ${
                              priceDisplay.isUnavailable
                                ? "text-xs font-bold text-rose-600 dark:text-rose-400"
                                : priceDisplay.isFree
                                ? "text-emerald-600 dark:text-emerald-400"
                                : isSelected
                                ? "text-[#0071e3] dark:text-indigo-400"
                                : "text-[#1d1d1f] dark:text-white"
                            }`}
                          >
                            {priceDisplay.label}
                          </span>
                          {quote.packageCount && quote.packageCount > 1 && quote.unitPriceCents && quote.priceCents > 0 ? (
                            <span className="block text-[10px] text-[#0071e3] dark:text-indigo-300 font-bold">
                              {quote.packageCount}× {formatBRL(quote.unitPriceCents)} / un.
                            </span>
                          ) : null}
                          <span className="block text-[10px] text-slate-400 uppercase font-mono">
                            {quote.carrier}
                          </span>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            ) : (
              /* Estado 5: CEP preenchido aguardando cotação */
              <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-center space-y-3">
                <Truck className="w-6 h-6 mx-auto text-[#0071e3] animate-pulse" />
                <p className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                  Calcular opções de frete para o CEP {cep}
                </p>
                <button
                  type="button"
                  onClick={() => fetchShippingQuotes(cep.replace(/\D/g, ""), false)}
                  className="px-4 py-2 rounded-xl bg-[#0071e3] hover:bg-blue-600 text-white text-xs font-bold transition-all shadow-sm active:scale-95 cursor-pointer inline-flex items-center gap-1.5"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>Calcular Frete Agora</span>
                </button>
              </div>
            )}
          </Card>
          </div>
        </div>

        {/* Coluna Direita: Resumo do Pedido & Botão de Pagamento */}
        <div className="lg:col-span-5 sticky top-24 space-y-4">
          <Card className="p-6 border-black/10 dark:border-slate-800 bg-white dark:bg-slate-900/80 backdrop-blur-xl space-y-5 shadow-sm dark:shadow-xl">
            <h2 className="text-base font-bold text-[#1d1d1f] dark:text-white pb-3 border-b border-black/10 dark:border-slate-800 flex items-center gap-2">
              <CreditCard className="w-4 h-4 text-[#0071e3] dark:text-indigo-400" />
              Resumo da Compra
            </h2>

            {/* Lista dos Totens do Pedido */}
            <div className="space-y-3 max-h-72 overflow-y-auto pr-1">
              {items.map((item, idx) => {
                const itemPricing = calculateTotemPrice({
                  cabinet: item.configuration.model,
                  color: item.configuration.color,
                  monitor: item.configuration.monitor,
                  printer: item.configuration.printer,
                  barcodeReader: item.configuration.barcodeReader,
                  includeAssemblyService: item.configuration.includeAssemblyService,
                });
                const kitEq = resolveKitEquipmentSummary({
                  monitor: item.configuration.monitor,
                  printerName: item.configuration.printer?.displayName,
                  readerName: item.configuration.barcodeReader?.displayName,
                });
                const itemPixSubtotal = itemPricing.pixTotalPriceCents * item.quantity;
                const itemCardSim = simulateMercadoPagoCardBreakdown(itemPixSubtotal);
                const monitorSummaryText = kitEq.isKit
                  ? kitEq.hasMonitorInKit
                    ? kitEq.includedSubItems.find((s) => s.category === "monitor")?.name || kitEq.kitMonitorModel
                    : `${item.configuration.monitor?.cutoutMonitor?.displayName || kitEq.cutoutMonitorName || "Monitor do Cliente"} (Furação no Gabinete)`
                  : item.configuration.monitor?.displayName || "Padrão";
                const printerSummaryText = kitEq.isKit
                  ? kitEq.hasPrinterInKit
                    ? kitEq.includedSubItems.find((s) => s.category === "printer")?.name || "Impressora do Kit"
                    : `${item.configuration.printer?.displayName || kitEq.cutoutPrinterName || "Impressora do Cliente"} (Suporte no Gabinete)`
                  : item.configuration.printer?.displayName || "Padrão";

                return (
                  <div
                    key={item.id}
                    className="flex flex-col gap-2 p-3 rounded-xl bg-slate-50 dark:bg-slate-950/60 border border-black/10 dark:border-slate-800/80 text-xs"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex items-start gap-2.5 min-w-0">
                        <span className="w-5 h-5 rounded bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-300 text-[10px] font-bold flex items-center justify-center shrink-0 mt-0.5">
                          {idx + 1}
                        </span>
                        <div className="min-w-0 space-y-0.5">
                          <p className="font-bold text-slate-900 dark:text-slate-200 leading-tight">
                            {item.configuration.model.name}
                          </p>
                          <p className="text-[10px] text-slate-500 dark:text-slate-400">
                            Cor: <strong className="text-slate-700 dark:text-slate-300">{item.configuration.color.name}</strong> • Qtd: {item.quantity}
                          </p>
                        </div>
                      </div>
                      <div className="text-right shrink-0">
                        <div className="font-black text-emerald-600 dark:text-emerald-400 text-xs sm:text-sm">
                          {formatBRL(itemPixSubtotal)} <span className="text-[9px] uppercase font-extrabold">no PIX</span>
                        </div>
                        <div className="text-[10px] text-slate-500 dark:text-slate-400">
                          Cartão: 1x {formatBRL(itemCardSim.safeCardChargeCents)} · 10x ~{formatBRL(itemCardSim.buyer10xInstallmentCents)} (MP)
                        </div>
                      </div>
                    </div>

                    <div className="pl-7 space-y-1 text-[11px] text-slate-600 dark:text-slate-400 border-t border-black/5 dark:border-slate-800/60 pt-1.5">
                      <p className="leading-snug">
                        🖥️ <strong className="text-slate-800 dark:text-slate-200">Monitor:</strong> {monitorSummaryText}
                      </p>
                      <p className="leading-snug">
                        🖨️ <strong className="text-slate-800 dark:text-slate-200">Impressora:</strong> {printerSummaryText}
                      </p>
                      {itemPricing.equipmentAdjustmentCents > 0 && (
                        <p className="text-[10px] font-bold text-[#0071e3] dark:text-cyan-400">
                          📦 + Kit de Montagem ({kitEq.selectedCount}/{kitEq.totalCount} itens): +{formatBRL(itemPricing.equipmentAdjustmentCents)}
                        </p>
                      )}
                      {item.configuration.includeAssemblyService && (
                        <p className="text-[10px] font-bold text-amber-600 dark:text-amber-400">
                          🛠️ 100% Montado de Fábrica (+ R$ 999)
                        </p>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Valores Financeiros */}
            <div className="space-y-2 pt-3 border-t border-black/10 dark:border-slate-800 text-xs">
              <div className="flex justify-between text-slate-600 dark:text-slate-400">
                <span>Subtotal dos Gabinetes (no PIX):</span>
                <span className="font-semibold text-slate-900 dark:text-slate-200">
                  {formatBRL(eligibleCabinetsSubtotalCents)}
                </span>
              </div>

              {ineligibleSubtotalCents > 0 && (
                <div className="flex justify-between text-[#0071e3] dark:text-cyan-400 font-semibold">
                  <span>+ Kits, Peças & Adicionais:</span>
                  <span>+ {formatBRL(ineligibleSubtotalCents)}</span>
                </div>
              )}

              {appliedCoupon && couponDiscountCents > 0 && (
                <div className="flex justify-between text-emerald-600 dark:text-emerald-400 font-bold">
                  <span>Desconto ({appliedCoupon.code} • {appliedCoupon.discountPercent}% no Gabinete):</span>
                  <span>-{formatBRL(couponDiscountCents)}</span>
                </div>
              )}
              <div className="flex justify-between text-slate-600 dark:text-slate-400 items-center">
                <span>
                  Frete / Entrega
                  {selectedShippingQuote?.packageCount && selectedShippingQuote.packageCount > 1
                    ? ` (${selectedShippingQuote.packageCount} volumes)`
                    : ""}:
                </span>
                <span className="font-semibold text-right">
                  {isLoadingShipping ? (
                    <span className="inline-flex items-center gap-1.5 text-xs text-[#0071e3] font-semibold animate-pulse">
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      Calculando...
                    </span>
                  ) : selectedShippingQuote ? (
                    selectedShippingQuote.priceCents === 0 ? (
                      <span className="text-emerald-600 dark:text-emerald-400 font-bold">Grátis (Retirada)</span>
                    ) : (
                      <span className="text-slate-900 dark:text-slate-200">
                        {formatBRL(selectedShippingQuote.priceCents)}{" "}
                        {selectedShippingQuote.packageCount &&
                        selectedShippingQuote.packageCount > 1 &&
                        selectedShippingQuote.unitPriceCents ? (
                          <span className="text-[10px] text-[#0071e3] dark:text-indigo-300 font-bold">
                            ({selectedShippingQuote.packageCount}× {formatBRL(selectedShippingQuote.unitPriceCents)})
                          </span>
                        ) : (
                          <span className="text-[10px] text-slate-500 font-normal">({selectedShippingQuote.carrier})</span>
                        )}
                      </span>
                    )
                  ) : (
                    <span className="text-amber-600 dark:text-amber-400 text-[11px]">Informe o CEP</span>
                  )}
                </span>
              </div>
              {/* Campo de Inserção de Cupom de Desconto no Checkout */}
              <div className="pt-3 border-t border-black/10 dark:border-slate-800 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-slate-800 dark:text-slate-200 flex items-center gap-1.5">
                    <Tag className="w-3.5 h-3.5 text-[#0071e3] dark:text-indigo-400" />
                    Cupom de Desconto
                  </span>
                  {appliedCoupon && (
                    <button
                      type="button"
                      onClick={removeCoupon}
                      className="text-[11px] text-rose-500 hover:text-rose-600 font-semibold cursor-pointer"
                    >
                      Remover
                    </button>
                  )}
                </div>

                {appliedCoupon ? (
                  <div className="p-2.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800/60 flex items-center justify-between text-xs">
                    <div className="flex items-center gap-2">
                      <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                      <div>
                        <div className="font-bold text-emerald-800 dark:text-emerald-300 font-mono">
                          {appliedCoupon.code}
                        </div>
                        <div className="text-[10px] text-emerald-700 dark:text-emerald-400">
                          {appliedCoupon.discountPercent}% OFF exclusivo no Gabinete
                        </div>
                      </div>
                    </div>
                    <span className="font-bold text-emerald-700 dark:text-emerald-400">
                      -{formatBRL(couponDiscountCents)}
                    </span>
                  </div>
                ) : (
                  <div className="space-y-1.5">
                    <div className="flex gap-2">
                      <input
                        id="checkout-coupon-code"
                        name="couponCode"
                        type="text"
                        aria-label="Código do cupom de desconto"
                        placeholder="Código do cupom (ex: CARLOS10)..."
                        value={checkoutCouponInput}
                        onChange={(e) => setCheckoutCouponInput(e.target.value.toUpperCase())}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") {
                            e.preventDefault();
                            applyCoupon(checkoutCouponInput);
                          }
                        }}
                        className="flex-1 px-3 py-2 bg-slate-50 dark:bg-slate-950 border border-black/15 dark:border-slate-800 rounded-xl text-xs font-mono uppercase placeholder-slate-400 text-slate-900 dark:text-white focus:outline-none focus:border-[#0071e3]"
                      />
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => applyCoupon(checkoutCouponInput)}
                        disabled={isApplyingCoupon || !checkoutCouponInput.trim()}
                        className="h-auto py-1 px-3 text-xs font-bold shrink-0"
                      >
                        {isApplyingCoupon ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          "Aplicar"
                        )}
                      </Button>
                    </div>
                    {couponError && (
                      <p className="text-[11px] text-rose-500 font-semibold">{couponError}</p>
                    )}
                  </div>
                )}
              </div>

              <div className="pt-3 border-t border-black/10 dark:border-slate-800 space-y-2">
                <div className="p-3 rounded-xl bg-emerald-50/90 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800/70 flex justify-between items-center">
                  <span className="text-xs sm:text-sm font-extrabold text-emerald-800 dark:text-emerald-300 flex items-center gap-1.5">
                    <Zap className="w-4 h-4 fill-emerald-500 text-emerald-600 shrink-0" />
                    <span>Total no PIX à vista:</span>
                  </span>
                  <span className="text-2xl font-black text-emerald-600 dark:text-emerald-400">
                    {formatBRL(pixSubtotalCents + shippingCents)}
                  </span>
                </div>
                <div className="space-y-1 text-[11px] text-slate-500 dark:text-slate-400 px-1">
                  <div className="flex justify-between items-center gap-2">
                    <span>Cartão 1x (à vista no cartão):</span>
                    <span className="font-semibold text-slate-700 dark:text-slate-300">
                      {formatBRL(checkoutCardBreakdown.safeCardChargeCents)}
                    </span>
                  </div>
                  <div className="flex justify-between items-center gap-2">
                    <span>Parcelado em 10x (juros MP):</span>
                    <span className="font-semibold text-indigo-600 dark:text-indigo-400">
                      ~10x de {formatBRL(checkoutCardBreakdown.buyer10xInstallmentCents)} ({formatBRL(checkoutCardBreakdown.buyer10xTotalCents)})
                    </span>
                  </div>
                </div>
              </div>
            </div>

            <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-950 border border-black/10 dark:border-slate-800/80 text-[11px] text-slate-600 dark:text-slate-400 space-y-1">
              <div className="flex items-center gap-1.5 font-semibold text-slate-800 dark:text-slate-300">
                <ShieldCheck className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                <span>Pagamento seguro</span>
              </div>
              <p>
                Os dados do cartão são informados no ambiente seguro do Mercado Pago. No Pix, use o QR Code ou o código copia e cola.
              </p>
            </div>

            {/* Confirmação Obrigatória da Forma de Entrega & Frete antes do Pagamento */}
            {selectedShippingQuote ? (
              <div className="p-3 rounded-xl bg-emerald-50/90 dark:bg-emerald-950/35 border border-emerald-200 dark:border-emerald-800/70 text-xs flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="font-extrabold text-emerald-800 dark:text-emerald-300 flex items-center gap-1.5">
                    <Truck className="w-3.5 h-3.5 shrink-0" />
                    <span className="truncate">Entrega definida: {selectedShippingQuote.name}</span>
                  </div>
                  <span className="text-[10px] text-emerald-700/90 dark:text-emerald-400">
                    Frete já incluído no valor do pagamento
                  </span>
                </div>
                <span className="font-black text-emerald-700 dark:text-emerald-300 shrink-0">
                  {shippingCents === 0 ? "Grátis" : formatBRL(shippingCents)}
                </span>
              </div>
            ) : (
              <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-950/35 border border-amber-300 dark:border-amber-700/70 text-xs space-y-2">
                <div className="flex items-start gap-2 text-amber-900 dark:text-amber-200 font-bold">
                  <AlertCircle className="w-4 h-4 shrink-0 text-amber-600 mt-0.5" />
                  <span>
                    {isLoadingShipping
                      ? "Calculando opções de entrega e frete para seu CEP..."
                      : "Obrigatório definir a forma de entrega e o frete antes de pagar."}
                  </span>
                </div>
                {!isLoadingShipping && (
                  <button
                    type="button"
                    onClick={scrollToShippingSection}
                    className="w-full py-2 px-3 rounded-lg bg-amber-500 hover:bg-amber-600 text-white text-[11px] font-extrabold transition-colors cursor-pointer"
                  >
                    Definir CEP / Forma de Entrega na Etapa 3 ↑
                  </button>
                )}
              </div>
            )}

            <fieldset className="space-y-3">
              <legend className="text-sm font-extrabold text-[#1d1d1f] dark:text-white mb-1 flex items-center gap-1.5">
                <CreditCard className="w-4 h-4 text-[#0071e3]" />
                <span>Como você quer pagar?</span>
              </legend>

              {/* Opção 1: PIX à Vista */}
              <label
                className={`flex items-start gap-3 rounded-2xl border p-3.5 cursor-pointer transition-all active:scale-[0.99] ${
                  paymentMethod === "pix"
                    ? "border-emerald-500 bg-emerald-50/75 dark:bg-emerald-950/35 ring-2 ring-emerald-500/20 shadow-xs"
                    : "border-black/10 dark:border-slate-700 hover:border-black/20"
                }`}
              >
                <input
                  type="radio"
                  name="paymentMethod"
                  value="pix"
                  checked={paymentMethod === "pix"}
                  onChange={() => setPaymentMethod("pix")}
                  className="mt-1 accent-emerald-600"
                />
                <div className="flex-1 min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center justify-between gap-1.5">
                    <span className="text-sm font-extrabold text-[#1d1d1f] dark:text-white flex items-center gap-1.5">
                      <Zap className="w-3.5 h-3.5 fill-emerald-500 text-emerald-600 shrink-0" />
                      <span>Pix à vista</span>
                    </span>
                    <span className="text-[10px] font-black px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 uppercase">
                      Melhor Valor
                    </span>
                  </div>
                  <div className="text-xs text-slate-600 dark:text-slate-300">
                    <strong className="text-emerald-700 dark:text-emerald-400 font-black">
                      {formatBRL(pixSubtotalCents + shippingCents)}
                    </strong>{" "}
                    · QR Code e Copia e Cola (aprovação instantânea)
                  </div>
                </div>
              </label>

              {/* Opção 2: Cartão de Crédito 1x a 10x */}
              <div
                className={`rounded-2xl border transition-all overflow-hidden ${
                  paymentMethod === "credit_card"
                    ? "border-[#0071e3] bg-blue-50/60 dark:bg-indigo-950/30 ring-2 ring-[#0071e3]/25 shadow-sm"
                    : "border-black/10 dark:border-slate-700 hover:border-black/20"
                }`}
              >
                <label className="flex items-start gap-3 p-3.5 cursor-pointer">
                  <input
                    type="radio"
                    name="paymentMethod"
                    value="credit_card"
                    checked={paymentMethod === "credit_card"}
                    onChange={() => setPaymentMethod("credit_card")}
                    className="mt-1 accent-[#0071e3]"
                  />
                  <div className="flex-1 min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center justify-between gap-1.5">
                      <span className="text-sm font-extrabold text-[#1d1d1f] dark:text-white">
                        Cartão de crédito (1x a 10x)
                      </span>
                      <span className="text-[10px] font-black px-2 py-0.5 rounded-full bg-[#0071e3]/10 text-[#0071e3] dark:text-cyan-300 uppercase">
                        Direto no Site
                      </span>
                    </div>
                    <p className="text-xs text-slate-600 dark:text-slate-300 leading-snug">
                      <strong>1x de {formatBRL(checkoutCardBreakdown.safeCardChargeCents)}</strong>{" "}
                      (sem juros de parcelamento) · ou{" "}
                      <strong>até 10x de {formatBRL(card10xPlan.installmentAmountCents)}</strong>
                    </p>
                  </div>
                </label>

                {/* Seletor Interativo de Parcelas (1x a 10x) diretamente na tela de Checkout */}
                {paymentMethod === "credit_card" && (
                  <div className="px-3.5 pb-3.5 pt-2 border-t border-blue-200/70 dark:border-indigo-500/25 space-y-2.5 animate-in fade-in duration-200">
                    <div className="flex items-center justify-between gap-2">
                      <span
                        className="text-[11px] font-extrabold text-[#1d1d1f] dark:text-indigo-100"
                      >
                        Escolha em quantas vezes deseja pagar:
                      </span>
                      {isLoadingInstallments && (
                        <Loader2 className="w-3 h-3 animate-spin text-[#0071e3]" />
                      )}
                    </div>

                    {/* Grid Interativa 1x a 10x Mobile-First */}
                    <div
                      role="radiogroup"
                      aria-label="Quantidade de parcelas no cartão"
                      className="grid grid-cols-2 gap-1.5"
                    >
                      {cardInstallmentPlans.map((plan) => {
                        const isPicked = selectedInstallments === plan.installments;
                        return (
                          <button
                            key={plan.installments}
                            type="button"
                            role="radio"
                            aria-checked={isPicked}
                            onClick={() => setSelectedInstallments(plan.installments)}
                            className={`min-h-[48px] px-2.5 py-2 rounded-xl border text-left transition-all cursor-pointer active:scale-95 flex flex-col justify-center ${
                              isPicked
                                ? "border-[#0071e3] bg-white dark:bg-slate-900 ring-2 ring-[#0071e3]/35 shadow-xs"
                                : "border-black/10 dark:border-slate-700/80 bg-white/65 dark:bg-slate-950/60 hover:bg-white dark:hover:bg-slate-900"
                            }`}
                          >
                            <div className="flex items-center justify-between gap-1">
                              <span
                                className={`text-xs font-black ${
                                  isPicked
                                    ? "text-[#0071e3] dark:text-cyan-300"
                                    : "text-slate-900 dark:text-white"
                                }`}
                              >
                                {plan.installments}x de {formatBRL(plan.installmentAmountCents)}
                              </span>
                              {isPicked && (
                                <Check className="w-3 h-3 text-[#0071e3] dark:text-cyan-400 shrink-0 stroke-[3]" />
                              )}
                            </div>
                            <span className="text-[10px] text-slate-500 dark:text-slate-400">
                              {plan.hasInterest
                                ? `Total: ${formatBRL(plan.totalAmountCents)}`
                                : "Sem juros parcelamento"}
                            </span>
                          </button>
                        );
                      })}
                    </div>

                    <p className="text-[10px] text-indigo-900/80 dark:text-indigo-200/80 leading-relaxed">
                      Na próxima tela você digita os dados do cartão aqui mesmo no site com{" "}
                      <strong>{selectedInstallments}x já selecionado</strong> (ou pode abrir sua Conta Mercado Pago / 2 cartões).
                    </p>
                  </div>
                )}
              </div>

              <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-950/70 border border-black/10 dark:border-slate-800 space-y-1">
                <div className="flex justify-between items-baseline text-sm font-black text-[#1d1d1f] dark:text-white">
                  <span>
                    {paymentMethod === "credit_card"
                      ? `Total no Cartão (${selectedInstallments}x)`
                      : "Total no PIX à vista"}
                  </span>
                  <span
                    className={
                      paymentMethod === "pix"
                        ? "text-emerald-600 dark:text-emerald-400"
                        : "text-[#0071e3] dark:text-cyan-400"
                    }
                  >
                    {paymentMethod === "credit_card"
                      ? `${selectedInstallments}x de ${formatBRL(activeCardInstallmentPlan.installmentAmountCents)}`
                      : formatBRL(finalTotalCents)}
                  </span>
                </div>
                {paymentMethod === "credit_card" && (
                  <p className="flex justify-between text-[11px] text-slate-500 dark:text-slate-400 font-medium">
                    <span>
                      {activeCardInstallmentPlan.hasInterest
                        ? "Total final c/ juros do Mercado Pago:"
                        : "Valor total em 1x (cobre tarifa de 4,98%):"}
                    </span>
                    <span className="font-bold text-slate-700 dark:text-slate-200">
                      {formatBRL(activeCardInstallmentPlan.totalAmountCents)}
                    </span>
                  </p>
                )}
              </div>
            </fieldset>

            {errorMsg && (
              <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-300 dark:border-rose-500/40 text-rose-700 dark:text-rose-300 text-xs flex items-start gap-2 animate-in fade-in">
                <AlertCircle className="w-4 h-4 shrink-0 text-rose-500 dark:text-rose-400 mt-0.5" />
                <span>{errorMsg}</span>
              </div>
            )}

            <Button
              type="submit"
              variant="primary"
              size="lg"
              onClick={() => syncCheckoutDraftNow("submit_button_click")}
              disabled={isSubmitting || items.length === 0}
              className="w-full min-h-[50px] font-extrabold shadow-blue-500/25 shadow-lg text-sm bg-[#0071e3] hover:bg-[#0077ed] active:scale-[0.99] transition-transform rounded-2xl"
            >
              {isSubmitting ? (
                <span className="flex items-center justify-center gap-2">
                  <Loader2 className="w-4 h-4 animate-spin text-white" />
                  <span>Preparando pagamento...</span>
                </span>
              ) : isLoadingShipping ? (
                <span className="flex items-center justify-center gap-2">
                  <Loader2 className="w-4 h-4 animate-spin text-white" />
                  <span>Calculando entrega e frete...</span>
                </span>
              ) : !selectedShippingQuote ? (
                <>
                  <span>Definir entrega e pagar</span>
                  <ArrowLeft className="w-4 h-4 ml-2 rotate-180" />
                </>
              ) : (
                <>
                  {paymentMethod === "pix"
                    ? `Gerar PIX (${formatBRL(finalTotalCents)})`
                    : `Inserir Cartão — ${selectedInstallments}x de ${formatBRL(activeCardInstallmentPlan.installmentAmountCents)}`}
                  <ArrowLeft className="w-4 h-4 ml-2 rotate-180" />
                </>
              )}
            </Button>

            <a
              href={`https://wa.me/5511991649959?text=${encodeURIComponent(
                `Olá! Estou no checkout do Totem Pro${name ? ` (${name})` : ""}${cep ? ` - CEP ${cep}` : ""}. Quero concluir meu pedido (${items
                  .map(
                    (it) =>
                      `${it.quantity}x ${it.configuration.model.name} (${it.configuration.color.name})`
                  )
                  .join(", ")}) no valor de ${formatBRL(finalTotalCents)} via ${
                  paymentMethod === "credit_card"
                    ? `Cartão de Crédito (${selectedInstallments}x de ${formatBRL(activeCardInstallmentPlan.installmentAmountCents)})`
                    : "PIX"
                }.`
              )}`}
              target="_blank"
              rel="noopener noreferrer"
              onClick={() => {
                syncCheckoutDraftNow("checkout_whatsapp_assist");
                trackEvent(ANALYTICS_EVENTS.WHATSAPP_CLICK, {
                  source: "checkout_payment_assist",
                  buttonId: "btn-checkout-whatsapp-assist",
                  customerName: name.trim(),
                  whatsapp: whatsapp.trim(),
                  email: email.trim(),
                  cep: cep.trim(),
                  city: city.trim(),
                  state: state.trim(),
                  totalCents: finalTotalCents,
                  paymentMethod,
                });
              }}
              className="w-full py-2.5 px-3 rounded-xl border border-emerald-500/30 bg-emerald-500/10 hover:bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 text-xs font-bold flex items-center justify-center gap-2 transition-all cursor-pointer text-center"
            >
              <ExternalLink className="w-3.5 h-3.5 shrink-0" />
              <span>Dúvida no pagamento ou limite do cartão? Finalizar no WhatsApp</span>
            </a>
          </Card>
        </div>
      </form>

      <CustomerAuthModal
        isOpen={authModalState.open}
        initialTab={authModalState.tab}
        redirectOnSuccess={null}
        onClose={() => setAuthModalState((prev) => ({ ...prev, open: false }))}
        onSuccess={(cust, isNewAccount) => {
          applyCustomerProfileToForm(cust, { isNewAccount });
          setAuthModalState((prev) => ({ ...prev, open: false }));
        }}
      />
    </div>
  );
};
