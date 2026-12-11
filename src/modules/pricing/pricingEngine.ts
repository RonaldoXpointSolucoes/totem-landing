import { CabinetModel, ColorOption, MonitorOption, PrinterOption, BarcodeReaderOption } from "@/types/catalog";
import { TotemConfiguration } from "@/types/order";
import { isItemKit, getEffectiveKitItems, calculateKitTotalCents, doesKitIncludeMonitor } from "@/modules/catalog/kitDefaults";
import { resolveMonitorCabinetImpact } from "@/modules/catalog/monitorCabinetImpact";

export interface CustomizationAdjustment {
  approved: boolean;
  priceAdjustmentCents: number;
  description?: string;
}

export const ASSEMBLY_SERVICE_PRICE_CENTS = 99900; // R$ 999,00 serviço de montagem completa do totem

/**
 * Constantes Oficiais da Integração Mercado Pago (Modo "Parcelado Cliente"):
 * - Taxa de intermediação à vista cobrada do vendedor pelo Mercado Pago: 4,98% (ex: R$ 77,59 sobre R$ 1.558,00)
 * - Divisor exato por dentro (Gross-Up): 1 - 0,0498 = 0,9502
 * - Divisor com margem de segurança recomendada (5,00% por dentro): 0,95
 *   Garante que 100% do valor do PIX caia líquido na conta do Mercado Pago na hora + margem de centavos.
 * - Acréscimo de parcelamento em 10x cobrado do comprador pelo Mercado Pago: 20,65%
 */
export const MERCADOPAGO_SELLER_CARD_FEE_RATE = 0.0498;
export const MERCADOPAGO_EXACT_CARD_DIVISOR = 1 - MERCADOPAGO_SELLER_CARD_FEE_RATE; // 0.9502
export const MERCADOPAGO_SAFE_CARD_DIVISOR = 0.95; // 5.00% por dentro (~ +5,2632% sobre o PIX)
export const MERCADOPAGO_BUYER_10X_FINANCING_RATE = 0.2065; // +20,65% em 10x no MP

/**
 * Tabela de coeficientes oficiais de parcelamento "Parcelado Cliente" do Mercado Pago (1x a 10x),
 * extraída diretamente do endpoint oficial `/v1/payment_methods/installments`.
 * Usada como fallback instantâneo antes ou em caso de falha de consulta à API ao vivo.
 */
export const MERCADOPAGO_INSTALLMENT_RATES: Record<number, number> = {
  1: 0,
  2: 0.0964,
  3: 0.1123,
  4: 0.1136,
  5: 0.1431,
  6: 0.1432,
  7: 0.1672,
  8: 0.1673,
  9: 0.1969,
  10: 0.2065,
};

export interface InstallmentPlanOption {
  installments: number;
  ratePercent: number;
  installmentAmountCents: number;
  totalAmountCents: number;
  hasInterest: boolean;
  recommendedMessage?: string;
}

/**
 * Gera a grade completa de parcelas (1x a N) sobre o valor base protegido de 1x no cartão.
 */
export function buildLocalInstallmentPlansFromCardCharge(
  cardChargeCents: number,
  maxInstallments = 10
): InstallmentPlanOption[] {
  const safeBase = Math.max(0, Math.round(Number(cardChargeCents) || 0));
  const limit = Math.max(1, Math.min(10, Math.round(Number(maxInstallments) || 10)));
  const plans: InstallmentPlanOption[] = [];

  for (let n = 1; n <= limit; n++) {
    const rateRatio = MERCADOPAGO_INSTALLMENT_RATES[n] ?? MERCADOPAGO_BUYER_10X_FINANCING_RATE;
    const ratePercent = Number((rateRatio * 100).toFixed(2));
    const totalAmountCents =
      n === 1 ? safeBase : Math.round(safeBase * (1 + rateRatio));
    const installmentAmountCents = Math.round(totalAmountCents / n);
    plans.push({
      installments: n,
      ratePercent,
      installmentAmountCents,
      totalAmountCents,
      hasInterest: n > 1 && ratePercent > 0,
    });
  }

  return plans;
}

/**
 * Calcula o valor seguro a ser cobrado no Link/Preferência de Cartão do Mercado Pago
 * para que o lojista receba 100% do valor à vista (PIX) líquido na conta na hora.
 * Fórmula: Math.ceil(pixCents / 0.95)
 * Exemplo: R$ 1.558,00 (PIX) -> R$ 1.640,00 (Cobrado no Link) -> MP desconta 4,98% (R$ 81,67) -> Recebe líquido R$ 1.558,33
 */
export function calculateSafeCardChargeCents(pixCents: number): number {
  const safePix = Math.max(0, Math.round(Number(pixCents) || 0));
  if (safePix === 0) return 0;
  return Math.ceil(safePix / MERCADOPAGO_SAFE_CARD_DIVISOR);
}

/**
 * Calcula o valor matemático exato (sem folga extra) para cobrir os 4,98% do Mercado Pago.
 * Fórmula: Math.ceil(pixCents / 0.9502)
 * Exemplo: R$ 1.558,00 (PIX) -> R$ 1.639,66 (Cobrado no Link) -> MP desconta 4,98% (R$ 81,66) -> Recebe líquido R$ 1.558,00
 */
export function calculateExactCardChargeCents(pixCents: number): number {
  const safePix = Math.max(0, Math.round(Number(pixCents) || 0));
  if (safePix === 0) return 0;
  return Math.ceil(safePix / MERCADOPAGO_EXACT_CARD_DIVISOR);
}

export interface MercadoPagoCardSimulation {
  pixTargetCents: number;
  safeCardChargeCents: number;
  exactCardChargeCents: number;
  cardProtectionAdditionCents: number;
  mpSellerFeeCents: number;
  netReceivedCents: number;
  safetyBufferCents: number;
  ifChargedWithoutProtectionFeeCents: number;
  ifChargedWithoutProtectionNetCents: number;
  buyer10xInterestCents: number;
  buyer10xTotalCents: number;
  buyer10xInstallmentCents: number;
}

/**
 * Calcula a simulação de parcelamento em 10x aplicada pelo Mercado Pago sobre um valor já protegido (1x) do cartão.
 */
export function estimateMercadoPago10xFromCardCharge(cardChargeCents: number): {
  card1xCents: number;
  buyer10xInterestCents: number;
  buyer10xTotalCents: number;
  buyer10xInstallmentCents: number;
} {
  const safeCardChargeCents = Math.max(0, Math.round(Number(cardChargeCents) || 0));
  const buyer10xInterestCents = Math.round(safeCardChargeCents * MERCADOPAGO_BUYER_10X_FINANCING_RATE);
  const buyer10xTotalCents = safeCardChargeCents + buyer10xInterestCents;
  const buyer10xInstallmentCents = Math.round(buyer10xTotalCents / 10);
  return {
    card1xCents: safeCardChargeCents,
    buyer10xInterestCents,
    buyer10xTotalCents,
    buyer10xInstallmentCents,
  };
}

/**
 * Simula todos os valores financeiros da cobrança em Cartão de Crédito no Mercado Pago ("Parcelado Cliente").
 */
export function simulateMercadoPagoCardBreakdown(pixTargetCents: number): MercadoPagoCardSimulation {
  const safePix = Math.max(0, Math.round(Number(pixTargetCents) || 0));
  const safeCardChargeCents = calculateSafeCardChargeCents(safePix);
  const exactCardChargeCents = calculateExactCardChargeCents(safePix);
  const cardProtectionAdditionCents = Math.max(0, safeCardChargeCents - safePix);

  // Taxa real de 4,98% que o Mercado Pago retém do vendedor sobre o valor cobrado no link
  const mpSellerFeeCents = Math.round(safeCardChargeCents * MERCADOPAGO_SELLER_CARD_FEE_RATE);
  const netReceivedCents = Math.max(0, safeCardChargeCents - mpSellerFeeCents);
  const safetyBufferCents = netReceivedCents - safePix;

  // Caso fosse cobrado o valor do PIX sem proteção (ex: R$ 1.558,00 -> perde R$ 77,59 -> recebe R$ 1.480,41)
  const ifChargedWithoutProtectionFeeCents = Math.round(safePix * MERCADOPAGO_SELLER_CARD_FEE_RATE);
  const ifChargedWithoutProtectionNetCents = Math.max(0, safePix - ifChargedWithoutProtectionFeeCents);

  // Acréscimo de parcelamento cobrado do comprador pelo Mercado Pago caso ele escolha 10x (+20,65%)
  const { buyer10xInterestCents, buyer10xTotalCents, buyer10xInstallmentCents } =
    estimateMercadoPago10xFromCardCharge(safeCardChargeCents);

  return {
    pixTargetCents: safePix,
    safeCardChargeCents,
    exactCardChargeCents,
    cardProtectionAdditionCents,
    mpSellerFeeCents,
    netReceivedCents,
    safetyBufferCents,
    ifChargedWithoutProtectionFeeCents,
    ifChargedWithoutProtectionNetCents,
    buyer10xInterestCents,
    buyer10xTotalCents,
    buyer10xInstallmentCents,
  };
}

export interface PriceCalculationInput {
  cabinet: CabinetModel;
  color: ColorOption;
  monitor?: MonitorOption | null;
  printer?: PrinterOption | null;
  barcodeReader?: BarcodeReaderOption | null;
  customization?: CustomizationAdjustment | null;
  kitAdjustmentCents?: number;
  includeAssemblyService?: boolean;
}

export interface PriceBreakdown {
  basePriceCents: number;
  pixBasePriceCents: number;
  cardBasePriceCents: number;
  colorAdjustmentCents: number;
  cabinetStructureAdjustmentCents: number;
  equipmentAdjustmentCents: number;
  customizationAdjustmentCents: number;
  assemblyServiceAdjustmentCents: number;
  includeAssemblyService: boolean;
  totalPriceCents: number;
  pixTotalPriceCents: number;
  cardTotalPriceCents: number;
  card10xTotalPriceCents: number;
  card10xInstallmentCents: number;
  maxInstallments: number;
}

/**
 * Motor Único e Autoritativo de Precificação do Totem
 * Regra Comercial Inegociável:
 * - O gabinete possui preço-base configurável no Cartão e no PIX.
 * - Por padrão, a experiência visual do configurador expõe o preço com desconto no PIX.
 * - Cores podem possuir acréscimo (Branco = 0, Preto = +X, Black White = +Y).
 * - Monitores homologados padrão (até 24") mantêm o chassi padrão (+ R$ 0,00 de furação).
 * - Monitores de grande porte que ampliam/reforçam o chassi (ex: 27" e 32") somam o adicional
 *   estrutural do gabinete (`cabinetStructureAdjustmentCents`), mesmo quando o cliente usa tela própria.
 * - O Kit de Montagem soma o valor dinâmico dos seus sub-itens de hardware ativos.
 * - Personalizações fora do catálogo homologado entram com acréscimo apenas se previamente aprovadas pelo admin.
 */
export function calculateTotemPrice(input: PriceCalculationInput): PriceBreakdown {
  const rawCabinetBaseCents = Math.max(0, input.cabinet.basePriceCents || 0);
  const pixBasePriceCents = Math.max(
    0,
    input.cabinet.pixPriceCents ||
      (rawCabinetBaseCents >= 120000 ? Math.round(rawCabinetBaseCents * 0.825) : rawCabinetBaseCents)
  );
  // Preço-base seguro no Cartão (protegido contra os 4,98% do Mercado Pago com divisor 0,95)
  const cardBasePriceCents = calculateSafeCardChargeCents(pixBasePriceCents);
  const maxInstallments = input.cabinet.maxInstallments || 10;
  const colorAdjustmentCents = Math.max(0, input.color.priceAdjustmentCents || 0);

  let equipmentAdjustmentCents = 0;
  let cabinetStructureAdjustmentCents = 0;

  const isKitSelected = Boolean(input.monitor && isItemKit(input.monitor));
  if (isKitSelected && input.monitor) {
    const effectiveItems = getEffectiveKitItems(input.monitor);
    if (input.kitAdjustmentCents !== undefined) {
      equipmentAdjustmentCents = Math.max(0, input.kitAdjustmentCents);
    } else {
      equipmentAdjustmentCents = calculateKitTotalCents(effectiveItems);
    }

    // Se removeu o monitor do Kit (furação própria) OU comprou tela grande avulsa que exige gabinete ampliado (ex: 27"/32"), aplica adicional estrutural
    if (input.monitor.cutoutMonitor) {
      const cutoutRes = resolveMonitorCabinetImpact(input.monitor.cutoutMonitor);
      if (
        !doesKitIncludeMonitor(effectiveItems) ||
        cutoutRes.impact.feeMode === "enlarged_cabinet"
      ) {
        cabinetStructureAdjustmentCents += cutoutRes.cabinetStructureAdjustmentCents;
      }
    }
  } else if (input.monitor) {
    const monRes = resolveMonitorCabinetImpact(input.monitor);
    cabinetStructureAdjustmentCents = monRes.cabinetStructureAdjustmentCents;
    equipmentAdjustmentCents = monRes.equipmentMonitorPriceCents;
  }

  // Personalizações especiais avaliadas pelo admin
  const customizationAdjustmentCents =
    input.customization && input.customization.approved
      ? Math.max(0, input.customization.priceAdjustmentCents || 0)
      : 0;

  // Serviço opcional de montagem completa do Totem de fábrica (+ R$ 999,00) — exclusivo para Kit
  const includeAssembly = Boolean(isKitSelected && input.includeAssemblyService);
  const assemblyServiceAdjustmentCents = includeAssembly ? ASSEMBLY_SERVICE_PRICE_CENTS : 0;

  const pixTotalPriceCents =
    pixBasePriceCents +
    colorAdjustmentCents +
    cabinetStructureAdjustmentCents +
    equipmentAdjustmentCents +
    customizationAdjustmentCents +
    assemblyServiceAdjustmentCents;

  // Valor total a ser cobrado no Cartão com proteção integral (Gross-Up ÷ 0,95 sobre todo o item: Gabinete + Cor + Estrutura + Kit + Montagem)
  // e simulação fiel do parcelamento em 10x aplicado pelo Mercado Pago (+20,65% sobre o valor cobrado no link)
  const cardBreakdown = simulateMercadoPagoCardBreakdown(pixTotalPriceCents);
  const cardTotalPriceCents = cardBreakdown.safeCardChargeCents;

  return {
    basePriceCents: cardBasePriceCents,
    pixBasePriceCents,
    cardBasePriceCents,
    colorAdjustmentCents,
    cabinetStructureAdjustmentCents,
    equipmentAdjustmentCents,
    customizationAdjustmentCents,
    assemblyServiceAdjustmentCents,
    includeAssemblyService: includeAssembly,
    // O valor exibido como total do Totem no configurador passa a ser o PIX
    totalPriceCents: pixTotalPriceCents,
    pixTotalPriceCents,
    cardTotalPriceCents,
    card10xTotalPriceCents: cardBreakdown.buyer10xTotalCents,
    card10xInstallmentCents: cardBreakdown.buyer10xInstallmentCents,
    maxInstallments,
  };
}

/**
 * Formata centavos para a representação monetária oficial brasileira (R$ X.XXX,XX)
 */
export function formatBRL(cents: number): string {
  return new Intl.NumberFormat("pt-BR", {
    style: "currency",
    currency: "BRL",
  }).format((cents || 0) / 100);
}
