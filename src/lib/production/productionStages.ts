export type ProductionStageKey =
  | "design"
  | "pre_production"
  | "in_production"
  | "ready_collection"
  | "ready_pickup"
  | "dispatched";

export interface ProductionStageColumnDef {
  key: ProductionStageKey;
  title: string;
  shortTitle: string;
  subtitle: string;
  accentHex: string;
  badgeClass: string;
  borderTopClass: string;
  headerGradientClass: string;
  wipLimit: number;
}

export const PRODUCTION_STAGE_COLUMNS: ReadonlyArray<ProductionStageColumnDef> = [
  {
    key: "design",
    title: "Projetar / Análise CNC",
    shortTitle: "Projetar",
    subtitle: "Projeto técnico, gabarito e medidas especiais",
    accentHex: "#f97316",
    badgeClass: "bg-orange-500/20 text-orange-300 border-orange-500/45",
    borderTopClass: "border-t-orange-500",
    headerGradientClass: "from-orange-950/75 via-slate-900 to-slate-900",
    wipLimit: 10,
  },
  {
    key: "pre_production",
    title: "Pré-produção (Fila)",
    shortTitle: "Pré-produção",
    subtitle: "Pedidos pagos aguardando chapa na Router CNC",
    accentHex: "#10b981",
    badgeClass: "bg-emerald-500/20 text-emerald-300 border-emerald-500/45",
    borderTopClass: "border-t-emerald-500",
    headerGradientClass: "from-emerald-950/75 via-slate-900 to-slate-900",
    wipLimit: 14,
  },
  {
    key: "in_production",
    title: "Em Produção (CNC)",
    shortTitle: "Em Produção",
    subtitle: "Corte Router CNC, acabamento, elétrica e kit",
    accentHex: "#3b82f6",
    badgeClass: "bg-blue-500/20 text-blue-300 border-blue-500/45",
    borderTopClass: "border-t-blue-500",
    headerGradientClass: "from-blue-950/75 via-slate-900 to-slate-900",
    wipLimit: 8,
  },
  {
    key: "ready_collection",
    title: "Disponível — Coleta",
    shortTitle: "Disp. Coleta",
    subtitle: "Embalado e pronto para Correios / Transportadora",
    accentHex: "#a855f7",
    badgeClass: "bg-purple-500/20 text-purple-300 border-purple-500/45",
    borderTopClass: "border-t-purple-500",
    headerGradientClass: "from-purple-950/75 via-slate-900 to-slate-900",
    wipLimit: 12,
  },
  {
    key: "ready_pickup",
    title: "Retirada no Local",
    shortTitle: "Retirada Local",
    subtitle: "Conferido e pronto para retirada do cliente",
    accentHex: "#06b6d4",
    badgeClass: "bg-cyan-500/20 text-cyan-300 border-cyan-500/45",
    borderTopClass: "border-t-cyan-500",
    headerGradientClass: "from-cyan-950/75 via-slate-900 to-slate-900",
    wipLimit: 12,
  },
  {
    key: "dispatched",
    title: "Despachado / Entrega",
    shortTitle: "Despachado",
    subtitle: "Em trânsito ou entregue pelo motorista",
    accentHex: "#6366f1",
    badgeClass: "bg-indigo-500/20 text-indigo-300 border-indigo-500/45",
    borderTopClass: "border-t-indigo-500",
    headerGradientClass: "from-indigo-950/75 via-slate-900 to-slate-900",
    wipLimit: 30,
  },
];

const VALID_STAGE_SET = new Set<ProductionStageKey>(
  PRODUCTION_STAGE_COLUMNS.map((c) => c.key)
);

const PAID_ORDER_STATUSES = new Set([
  "paid",
  "in_production",
  "ready",
  "shipped",
  "delivered",
]);

function safeParseDeliveryAddress(order: any): Record<string, any> {
  if (order?.delivery_address && typeof order.delivery_address === "object") {
    return order.delivery_address;
  }
  try {
    if (order?.delivery_address_json) {
      const parsed = JSON.parse(String(order.delivery_address_json));
      return parsed && typeof parsed === "object" ? parsed : {};
    }
  } catch {
    // Fallback vazio quando JSON legado estiver malformado
  }
  return {};
}

export function isValidProductionStage(stage: unknown): stage is ProductionStageKey {
  return typeof stage === "string" && VALID_STAGE_SET.has(stage as ProductionStageKey);
}

/**
 * Determina se o pedido possui confirmação financeira para entrar em corte na marcenaria.
 */
export function isOrderPaymentConfirmed(order: any): boolean {
  if (!order) return false;
  if (typeof order.is_payment_confirmed === "boolean") {
    return order.is_payment_confirmed;
  }
  return (
    PAID_ORDER_STATUSES.has(String(order.status || "")) ||
    String(order.payment?.status || "") === "paid"
  );
}

/**
 * Identifica se a modalidade logística configurada no pedido é retirada presencial na fábrica.
 */
export function isFactoryPickupShipping(order: any): boolean {
  const addr = safeParseDeliveryAddress(order);
  const ship = order?.shipping_method || addr?.shippingMethod || {};
  const idLower = String(ship?.id || "").toLowerCase();
  const nameLower = String(ship?.name || "").toLowerCase();
  const carrierLower = String(ship?.carrier || "").toLowerCase();

  return (
    idLower.includes("retirada") ||
    nameLower.includes("retirada") ||
    nameLower.includes("fábrica") ||
    nameLower.includes("fabrica") ||
    nameLower.includes("local") ||
    carrierLower.includes("retirada")
  );
}

/**
 * Resolve em qual das 6 colunas da marcenaria o pedido deve ser posicionado,
 * mantendo coerência automática com status alterados pelo escritório.
 */
export function resolveOrderProductionStage(order: any): ProductionStageKey | null {
  if (!order) return null;
  const status = String(order.status || "");

  if (
    status === "awaiting_payment" ||
    status === "cancelled" ||
    status === "custom_rejected"
  ) {
    return null;
  }

  const addr = safeParseDeliveryAddress(order);
  const explicitStage = addr?.executionOrder?.productionStage;

  if (status === "awaiting_custom_analysis" || status === "custom_approved") {
    return "design";
  }

  if (status === "paid") {
    return explicitStage === "design" ? "design" : "pre_production";
  }

  if (status === "in_production") {
    return "in_production";
  }

  if (status === "ready") {
    if (explicitStage === "ready_pickup" || explicitStage === "ready_collection") {
      return explicitStage;
    }
    return isFactoryPickupShipping(order) ? "ready_pickup" : "ready_collection";
  }

  if (status === "shipped" || status === "delivered") {
    return "dispatched";
  }

  return "pre_production";
}

/**
 * Valida se uma movimentação de card pela marcenaria é permitida.
 * Impede avanço para corte de orçamentos customizados ainda não pagos.
 */
export function validateProductionTransition(
  order: any,
  targetStage: ProductionStageKey
): { ok: true } | { ok: false; statusCode: number; error: string } {
  if (!isValidProductionStage(targetStage)) {
    return {
      ok: false,
      statusCode: 400,
      error: `Estágio de produção inválido: "${String(targetStage)}".`,
    };
  }

  const paid = isOrderPaymentConfirmed(order);
  if (!paid && targetStage !== "design") {
    return {
      ok: false,
      statusCode: 409,
      error:
        "Pedido em orçamento ainda não foi pago pelo cliente. Aguarde a confirmação financeira do escritório antes de liberar para corte ou produção.",
    };
  }

  return { ok: true };
}

/**
 * Mapeia uma coluna alvo da marcenaria para o status oficial sincronizado do pedido no escritório.
 */
export function buildStatusUpdateForProductionStage(
  order: any,
  targetStage: ProductionStageKey
): { nextStatus: string; nextProductionStage: ProductionStageKey } {
  const paid = isOrderPaymentConfirmed(order);

  switch (targetStage) {
    case "design":
      return {
        nextStatus: paid ? "paid" : String(order?.status || "awaiting_custom_analysis"),
        nextProductionStage: "design",
      };
    case "pre_production":
      return { nextStatus: "paid", nextProductionStage: "pre_production" };
    case "in_production":
      return { nextStatus: "in_production", nextProductionStage: "in_production" };
    case "ready_collection":
      return { nextStatus: "ready", nextProductionStage: "ready_collection" };
    case "ready_pickup":
      return { nextStatus: "ready", nextProductionStage: "ready_pickup" };
    case "dispatched":
      return {
        nextStatus: String(order?.status) === "delivered" ? "delivered" : "shipped",
        nextProductionStage: "dispatched",
      };
  }
}
