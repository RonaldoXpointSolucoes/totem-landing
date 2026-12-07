import { ShippingQuote } from "@/types/shipping";
import { CorreiosPackageInput } from "./correiosService";
import { CORREIOS_CONTRACT_METADATA } from "./receiptGroundTruth";
import { loadPersistentCorreiosConfig } from "./correiosSettingsPersistence";
import { resolveOriginCep } from "./packageSpec";

interface CachedToken {
  token: string;
  expiresAt: number;
  nuContrato?: string;
  nuDR?: string;
}

let inMemoryToken: CachedToken | null = null;

const CWS_BASE_URL = "https://api.correios.com.br";
const REQUEST_TIMEOUT_MS = 3500; // 3.5s timeout por tentativa para consulta online CWS
export const MAX_CORREIOS_RETRY_ATTEMPTS = 2; // 2 tentativas com proteção antifalha
export const CORREIOS_PAC_MAX_DECLARED_VALUE_CENTS = 466829; // R$ 4.668,29 — teto oficial ERP-013 do PAC (03298)

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Invalida o cache do JWT CWS (deve ser chamado quando credenciais forem atualizadas no Admin).
 */
export function invalidateCorreiosOnlineTokenCache(): void {
  inMemoryToken = null;
}

/**
 * Autentica no Cws Correios via Cartão de Postagem e obtém JWT + nuContrato/nuDR.
 */
async function getCorreiosAuthContext(forceRefresh = false): Promise<{
  token: string;
  nuContrato?: string;
  nuDR?: string;
  originCep?: string;
} | null> {
  const persistent = await loadPersistentCorreiosConfig({ forceRefresh });
  const usuario = (
    persistent?.cwsUser ||
    process.env.CORREIOS_USUARIO ||
    process.env.CORREIOS_CNPJ ||
    ""
  ).trim();
  const senhaApi = persistent?.cwsPasswordCleared
    ? ""
    : (
        persistent?.cwsPassword ||
        process.env.CORREIOS_SENHA_API ||
        process.env.CORREIOS_TOKEN ||
        ""
      ).trim();
  const cartao = (
    persistent?.postcardNumber ||
    process.env.CORREIOS_CARTAO_POSTAGEM ||
    CORREIOS_CONTRACT_METADATA.postcardNumber
  ).replace(/\D/g, "");

  const originCep = resolveOriginCep(
    persistent?.senderAddress?.cep || process.env.SHIPPING_ORIGIN_CEP
  );

  if (!usuario || !senhaApi) {
    return null;
  }

  if (forceRefresh) {
    inMemoryToken = null;
  }

  // Verifica validade do token em cache (com margem de 10 minutos)
  if (inMemoryToken && inMemoryToken.expiresAt > Date.now() + 10 * 60 * 1000) {
    return {
      token: inMemoryToken.token,
      nuContrato: inMemoryToken.nuContrato,
      nuDR: inMemoryToken.nuDR,
      originCep,
    };
  }

  const basicAuth = Buffer.from(`${usuario}:${senhaApi}`).toString("base64");

  for (let attempt = 1; attempt <= MAX_CORREIOS_RETRY_ATTEMPTS; attempt++) {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

    try {
      const response = await fetch(`${CWS_BASE_URL}/token/v1/autentica/cartaopostagem`, {
        method: "POST",
        headers: {
          Authorization: `Basic ${basicAuth}`,
          "Content-Type": "application/json",
          Accept: "application/json",
        },
        body: JSON.stringify({ numero: cartao }),
        signal: controller.signal,
      });

      clearTimeout(timeoutId);

      if (!response.ok) {
        console.warn(
          `[CORREIOS CWS] Tentativa ${attempt}/${MAX_CORREIOS_RETRY_ATTEMPTS} falhou ao autenticar token (HTTP ${response.status})`
        );
        if (response.status === 401 || response.status === 403) {
          return null;
        }
        if (attempt < MAX_CORREIOS_RETRY_ATTEMPTS) {
          await sleep(350 * attempt);
          continue;
        }
        return null;
      }

      const data = await response.json();
      if (data && data.token) {
        const expMillis = data.expiraEm
          ? new Date(data.expiraEm).getTime()
          : Date.now() + 23 * 3600 * 1000;
        const nuContrato = String(
          data.cartaoPostagem?.contrato ||
            persistent?.contractNumber ||
            process.env.CORREIOS_CONTRATO ||
            CORREIOS_CONTRACT_METADATA.contractNumber
        ).trim();
        const rawDr = data.cartaoPostagem?.dr ?? process.env.CORREIOS_DR;
        const nuDR = rawDr !== undefined && rawDr !== null && String(rawDr).trim() !== ""
          ? String(rawDr).trim()
          : undefined;

        inMemoryToken = {
          token: data.token,
          expiresAt: expMillis,
          nuContrato,
          nuDR,
        };
        return {
          token: data.token,
          nuContrato,
          nuDR,
          originCep,
        };
      }
    } catch (err: any) {
      clearTimeout(timeoutId);
      console.warn(
        `[CORREIOS CWS] Tentativa ${attempt}/${MAX_CORREIOS_RETRY_ATTEMPTS} erro de conexão na autenticação Cws: ${err.message}`
      );
      if (attempt < MAX_CORREIOS_RETRY_ATTEMPTS) {
        await sleep(350 * attempt);
      }
    }
  }

  return null;
}

async function fetchLiveCorreiosDeadlines(params: {
  token: string;
  originCep: string;
  destCep: string;
  sedexCode: string;
  pacCode?: string;
}): Promise<{ sedexDays?: number; pacDays?: number }> {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 2500);
  try {
    const parametrosPrazo = [
      {
        coProduto: params.sedexCode,
        cepOrigem: params.originCep,
        cepDestino: params.destCep,
        nuRequisicao: "1",
      },
      ...(params.pacCode
        ? [
            {
              coProduto: params.pacCode,
              cepOrigem: params.originCep,
              cepDestino: params.destCep,
              nuRequisicao: "2",
            },
          ]
        : []),
    ];

    const res = await fetch(`${CWS_BASE_URL}/prazo/v1/nacional`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${params.token}`,
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      body: JSON.stringify({
        idLote: "1",
        parametrosPrazo,
      }),
      signal: controller.signal,
    });
    clearTimeout(timeoutId);
    if (!res.ok) return {};
    const data = await res.json();
    if (!Array.isArray(data)) return {};
    const sedexObj = data.find((d: any) => d.coProduto === params.sedexCode);
    const pacObj = params.pacCode ? data.find((d: any) => d.coProduto === params.pacCode) : undefined;
    const sedexDays = parseInt(String(sedexObj?.prazoEntrega || ""), 10);
    const pacDays = parseInt(String(pacObj?.prazoEntrega || ""), 10);
    return {
      sedexDays: Number.isFinite(sedexDays) && sedexDays > 0 ? sedexDays : undefined,
      pacDays: Number.isFinite(pacDays) && pacDays > 0 ? pacDays : undefined,
    };
  } catch {
    clearTimeout(timeoutId);
    return {};
  }
}

function formatCwsServiceUnavailableReason(serviceLabel: string, txErro?: string): string {
  const raw = String(txErro || "").trim();
  if (!raw) {
    return `${serviceLabel} indisponível para este trecho/configuração nos Correios.`;
  }
  if (raw.toUpperCase().includes("ERP-013")) {
    return `O valor declarado deste item ultrapassa o teto de seguro do ${serviceLabel} nos Correios (R$ 4.668,29). Utilize SEDEX, Transportadora Especial ou Retirada na Fábrica.`;
  }
  return `Indisponível no ${serviceLabel} dos Correios: ${raw}`;
}

/**
 * Tenta cotar preço e prazo reais na API Oficial Online dos Correios (Cws REST).
 * Envia o peso físico real em `psObjeto` (gramas) junto com dimensões reais (C/L/A) e contrato/DR
 * para que a própria API dos Correios calcule a cubagem oficial e as tarifas negociadas do contrato.
 */
export async function fetchLiveCorreiosQuotes(
  input: CorreiosPackageInput
): Promise<ShippingQuote[] | null> {
  let authCtx = await getCorreiosAuthContext();
  if (!authCtx) {
    return null; // Sem credenciais CWS -> segue para contingência recalibrada
  }

  const {
    destinationCep,
    totalGrossWeightKg,
    maxDimensionCm,
    declaredValueCents = 0,
    packageDimensionsCm,
  } = input;

  const originCep = authCtx.originCep || resolveOriginCep(process.env.SHIPPING_ORIGIN_CEP);
  const destCep = destinationCep.replace(/\D/g, "");

  // Na API CWS (/preco/v1/nacional), psObjeto deve ser o PESO FÍSICO REAL em gramas (<= 30.000g).
  // Enviar peso cúbico em psObjeto causaria rejeição (>30kg) em caixas como 96x45x42 (30,24kg cúbico).
  // A própria API dos Correios calcula o peso cúbico a partir de comprimento, largura e altura.
  const physicalWeightGrams = Math.min(
    30000,
    Math.max(300, Math.round(totalGrossWeightKg * 1000))
  );

  const rawDims = packageDimensionsCm
    ? [...packageDimensionsCm].sort((a, b) => b - a)
    : [Math.round(maxDimensionCm || 68), 45, 25];

  const comprimento = String(Math.min(100, Math.max(16, Math.round(rawDims[0] || 68))));
  const largura = String(Math.min(100, Math.max(11, Math.round(rawDims[1] || 45))));
  const altura = String(Math.min(100, Math.max(2, Math.round(rawDims[2] || 25))));

  const sedexCode = process.env.CORREIOS_COD_SERVICO_SEDEX || CORREIOS_CONTRACT_METADATA.sedexServiceCode;
  const pacCode = process.env.CORREIOS_COD_SERVICO_PAC || CORREIOS_CONTRACT_METADATA.pacServiceCode;
  // Evita ERP-013 recorrente no PAC (03298) quando o valor declarado ultrapassa R$ 4.668,29
  const isPacAllowedByDeclaredValue = declaredValueCents <= CORREIOS_PAC_MAX_DECLARED_VALUE_CENTS;

  for (let attempt = 1; attempt <= MAX_CORREIOS_RETRY_ATTEMPTS; attempt++) {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

    try {
      const contractFields =
        authCtx.nuContrato && authCtx.nuDR
          ? { nuContrato: authCtx.nuContrato, nuDR: authCtx.nuDR }
          : authCtx.nuContrato
          ? { nuContrato: authCtx.nuContrato }
          : {};

      const parametrosProduto = [
        {
          coProduto: sedexCode,
          nuRequisicao: "1",
          cepOrigem: originCep,
          cepDestino: destCep,
          psObjeto: String(physicalWeightGrams),
          tpObjeto: "2",
          comprimento,
          largura,
          altura,
          ...contractFields,
          vlDeclarado: (declaredValueCents / 100).toFixed(2),
          servicosAdicionais: declaredValueCents > 2600 ? ["019"] : [],
        },
        ...(isPacAllowedByDeclaredValue
          ? [
              {
                coProduto: pacCode,
                nuRequisicao: "2",
                cepOrigem: originCep,
                cepDestino: destCep,
                psObjeto: String(physicalWeightGrams),
                tpObjeto: "2",
                comprimento,
                largura,
                altura,
                ...contractFields,
                vlDeclarado: (declaredValueCents / 100).toFixed(2),
                servicosAdicionais: declaredValueCents > 2600 ? ["064"] : [],
              },
            ]
          : []),
      ];

      const payload = {
        idLote: String(attempt),
        parametrosProduto,
      };

      const [priceRes, deadlines] = await Promise.all([
        fetch(`${CWS_BASE_URL}/preco/v1/nacional`, {
          method: "POST",
          headers: {
            Authorization: `Bearer ${authCtx.token}`,
            "Content-Type": "application/json",
            Accept: "application/json",
          },
          body: JSON.stringify(payload),
          signal: controller.signal,
        }),
        fetchLiveCorreiosDeadlines({
          token: authCtx.token,
          originCep,
          destCep,
          sedexCode,
          pacCode: isPacAllowedByDeclaredValue ? pacCode : undefined,
        }),
      ]);

      clearTimeout(timeoutId);

      // Se o token expirou, renova e tenta novamente
      if ((priceRes.status === 401 || priceRes.status === 403) && attempt < MAX_CORREIOS_RETRY_ATTEMPTS) {
        const refreshed = await getCorreiosAuthContext(true);
        if (refreshed) {
          authCtx = refreshed;
          continue;
        }
        return null;
      }

      if (!priceRes.ok) {
        console.warn(
          `[CORREIOS CWS] Tentativa ${attempt}/${MAX_CORREIOS_RETRY_ATTEMPTS} de preço retornou HTTP ${priceRes.status}`
        );
        if (attempt < MAX_CORREIOS_RETRY_ATTEMPTS) {
          await sleep(400 * attempt);
          continue;
        }
        return null;
      }

      const data = await priceRes.json();
      if (!Array.isArray(data)) {
        if (attempt < MAX_CORREIOS_RETRY_ATTEMPTS) {
          await sleep(400 * attempt);
          continue;
        }
        return null;
      }

      const sedexRes = data.find((p: any) => p.coProduto === sedexCode);
      const pacRes = isPacAllowedByDeclaredValue
        ? data.find((p: any) => p.coProduto === pacCode)
        : undefined;

      if (sedexRes?.txErro) {
        console.warn(`[CORREIOS CWS] Erro SEDEX (${sedexCode}) para ${destCep}: ${sedexRes.txErro}`);
      }
      if (isPacAllowedByDeclaredValue && pacRes?.txErro) {
        console.warn(`[CORREIOS CWS] Erro PAC (${pacCode}) para ${destCep}: ${pacRes.txErro}`);
      }

      if (!sedexRes && !pacRes) {
        if (attempt < MAX_CORREIOS_RETRY_ATTEMPTS) {
          await sleep(400 * attempt);
          continue;
        }
        return null;
      }

      const parsePriceCents = (p: any) => {
        if (!p || p.txErro) return 0;
        const valStr = p?.pcFinal || p?.vlPrecoFrete || p?.valor || "0";
        const valNum = parseFloat(String(valStr).replace(",", "."));
        return Number.isFinite(valNum) ? Math.round(valNum * 100) : 0;
      };

      const sedexPrice = parsePriceCents(sedexRes);
      const pacPrice = parsePriceCents(pacRes);

      if (sedexPrice > 0 || pacPrice > 0) {
        const buildServiceQuote = (opts: {
          id: "correios_sedex" | "correios_pac";
          name: string;
          label: string;
          resObj: any;
          priceCents: number;
          deadlineDays?: number;
          defaultPrazo: string;
          minClamp: number;
          minOffset: number;
          maxClamp: number;
          activeDesc: string;
          inactiveDesc: string;
          badge: string;
          unavailableReasonOverride?: string;
        }): ShippingQuote => {
          if (opts.resObj && opts.priceCents > 0) {
            const prazo = opts.deadlineDays || parseInt(opts.resObj.prazoEntrega || opts.defaultPrazo, 10);
            return {
              id: opts.id,
              name: opts.name,
              carrier: "Correios",
              priceCents: opts.priceCents,
              unitPriceCents: opts.priceCents,
              packageCount: 1,
              deliveryDaysMin: Math.max(opts.minClamp, prazo - opts.minOffset),
              deliveryDaysMax: Math.max(opts.maxClamp, prazo),
              description: opts.activeDesc,
              isAvailable: true,
              badge: opts.badge,
            };
          }
          return {
            id: opts.id,
            name: opts.name,
            carrier: "Correios",
            priceCents: 0,
            unitPriceCents: 0,
            packageCount: 1,
            deliveryDaysMin: 0,
            deliveryDaysMax: 0,
            description: opts.inactiveDesc,
            isAvailable: false,
            unavailableReason:
              opts.unavailableReasonOverride ||
              formatCwsServiceUnavailableReason(opts.label, opts.resObj?.txErro),
          };
        };

        return [
          buildServiceQuote({
            id: "correios_sedex",
            name: "SEDEX Contrato AG (Correios)",
            label: "SEDEX",
            resObj: sedexRes,
            priceCents: sedexPrice,
            deadlineDays: deadlines.sedexDays,
            defaultPrazo: "3",
            minClamp: 1,
            minOffset: 1,
            maxClamp: 1,
            activeDesc: "Entrega expressa prioritária oficial online CWS com seguro de carga incluso",
            inactiveDesc: "Entrega expressa dos Correios com seguro total",
            badge: "Mais Rápido",
          }),
          buildServiceQuote({
            id: "correios_pac",
            name: "PAC Contrato AG (Correios)",
            label: "PAC",
            resObj: pacRes,
            priceCents: pacPrice,
            deadlineDays: deadlines.pacDays,
            defaultPrazo: "7",
            minClamp: 3,
            minOffset: 2,
            maxClamp: 4,
            activeDesc: "Entrega econômica oficial online CWS com seguro de carga incluso",
            inactiveDesc: "Entrega econômica dos Correios com seguro",
            badge: "Econômico",
            unavailableReasonOverride: !isPacAllowedByDeclaredValue
              ? formatCwsServiceUnavailableReason("PAC", "ERP-013")
              : undefined,
          }),
        ];
      }
    } catch (err: any) {
      clearTimeout(timeoutId);
      console.warn(
        `[CORREIOS CWS] Tentativa ${attempt}/${MAX_CORREIOS_RETRY_ATTEMPTS} falhou ao consultar endpoint Cws: ${err.message}`
      );
      if (attempt < MAX_CORREIOS_RETRY_ATTEMPTS) {
        await sleep(400 * attempt);
      }
    }
  }

  return null;
}
