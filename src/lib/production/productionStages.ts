export type DefaultProductionStageKey =
  | "negotiating"
  | "design"
  | "pre_production"
  | "pre_production_paulo"
  | "in_production"
  | "ready_collection"
  | "ready_pickup"
  | "dispatched";

export type ProductionStageKey = string;

export type LinkedOrderStatus =
  | "awaiting_custom_analysis"
  | "paid"
  | "in_production"
  | "ready"
  | "shipped"
  | "delivered";

export type StageColorPresetId =
  | "orange"
  | "emerald"
  | "blue"
  | "purple"
  | "cyan"
  | "indigo"
  | "amber"
  | "rose"
  | "teal"
  | "slate";

export interface StageColorPreset {
  id: StageColorPresetId;
  label: string;
  accentHex: string;
  badgeClass: string;
  borderTopClass: string;
  headerGradientClass: string;
}

export const STAGE_COLOR_PRESETS: ReadonlyArray<StageColorPreset> = [
  {
    id: "orange",
    label: "Laranja (Projeto)",
    accentHex: "#f97316",
    badgeClass: "bg-orange-500/20 text-orange-300 border-orange-500/45",
    borderTopClass: "border-t-orange-500",
    headerGradientClass: "from-orange-950/75 via-slate-900 to-slate-900",
  },
  {
    id: "emerald",
    label: "Esmeralda (Fila)",
    accentHex: "#10b981",
    badgeClass: "bg-emerald-500/20 text-emerald-300 border-emerald-500/45",
    borderTopClass: "border-t-emerald-500",
    headerGradientClass: "from-emerald-950/75 via-slate-900 to-slate-900",
  },
  {
    id: "blue",
    label: "Azul (CNC / Usinagem)",
    accentHex: "#3b82f6",
    badgeClass: "bg-blue-500/20 text-blue-300 border-blue-500/45",
    borderTopClass: "border-t-blue-500",
    headerGradientClass: "from-blue-950/75 via-slate-900 to-slate-900",
  },
  {
    id: "amber",
    label: "Âmbar (Corte / Atenção)",
    accentHex: "#f59e0b",
    badgeClass: "bg-amber-500/20 text-amber-300 border-amber-500/45",
    borderTopClass: "border-t-amber-500",
    headerGradientClass: "from-amber-950/75 via-slate-900 to-slate-900",
  },
  {
    id: "purple",
    label: "Roxo (Coleta / Expedição)",
    accentHex: "#a855f7",
    badgeClass: "bg-purple-500/20 text-purple-300 border-purple-500/45",
    borderTopClass: "border-t-purple-500",
    headerGradientClass: "from-purple-950/75 via-slate-900 to-slate-900",
  },
  {
    id: "cyan",
    label: "Ciano (Retirada Local)",
    accentHex: "#06b6d4",
    badgeClass: "bg-cyan-500/20 text-cyan-300 border-cyan-500/45",
    borderTopClass: "border-t-cyan-500",
    headerGradientClass: "from-cyan-950/75 via-slate-900 to-slate-900",
  },
  {
    id: "indigo",
    label: "Índigo (Despacho / Trânsito)",
    accentHex: "#6366f1",
    badgeClass: "bg-indigo-500/20 text-indigo-300 border-indigo-500/45",
    borderTopClass: "border-t-indigo-500",
    headerGradientClass: "from-indigo-950/75 via-slate-900 to-slate-900",
  },
  {
    id: "rose",
    label: "Rosa (Prioridade / Retrabalho)",
    accentHex: "#f43f5e",
    badgeClass: "bg-rose-500/20 text-rose-300 border-rose-500/45",
    borderTopClass: "border-t-rose-500",
    headerGradientClass: "from-rose-950/75 via-slate-900 to-slate-900",
  },
  {
    id: "teal",
    label: "Verde-Água (Conferência / QA)",
    accentHex: "#14b8a6",
    badgeClass: "bg-teal-500/20 text-teal-300 border-teal-500/45",
    borderTopClass: "border-t-teal-500",
    headerGradientClass: "from-teal-950/75 via-slate-900 to-slate-900",
  },
  {
    id: "slate",
    label: "Ardósia (Espera / Arquivo)",
    accentHex: "#64748b",
    badgeClass: "bg-slate-500/20 text-slate-300 border-slate-500/45",
    borderTopClass: "border-t-slate-500",
    headerGradientClass: "from-slate-800/80 via-slate-900 to-slate-900",
  },
];

export function resolveColorPresetByHexOrId(
  colorIdOrHex?: string | null
): StageColorPreset {
  const clean = String(colorIdOrHex || "").trim().toLowerCase();
  const byId = STAGE_COLOR_PRESETS.find((p) => p.id === clean);
  if (byId) return byId;
  const byHex = STAGE_COLOR_PRESETS.find((p) => p.accentHex.toLowerCase() === clean);
  if (byHex) return byHex;
  return STAGE_COLOR_PRESETS[2]; // blue fallback
}

export interface ProductionStageColumnDef {
  key: ProductionStageKey;
  title: string;
  shortTitle: string;
  subtitle: string;
  colorPreset?: StageColorPresetId;
  accentHex: string;
  badgeClass: string;
  borderTopClass: string;
  headerGradientClass: string;
  wipLimit: number;
  linkedOrderStatus?: LinkedOrderStatus;
  odooStageId?: number;
  collapsed?: boolean;
}

export const PRODUCTION_STAGE_COLUMNS: ReadonlyArray<ProductionStageColumnDef> = [
  {
    key: "negotiating",
    title: "Negociando (Dani)",
    shortTitle: "Negociando",
    subtitle: "Conferência comercial, frontal e especificações pendentes",
    colorPreset: "amber",
    accentHex: "#f59e0b",
    badgeClass: "bg-amber-500/20 text-amber-300 border-amber-500/45",
    borderTopClass: "border-t-amber-500",
    headerGradientClass: "from-amber-950/75 via-slate-900 to-slate-900",
    wipLimit: 10,
    linkedOrderStatus: "paid",
    odooStageId: 252,
  },
  {
    key: "design",
    title: "Projetar / Análise CNC",
    shortTitle: "Projetar",
    subtitle: "Projetar - Ronaldo • Projeto técnico, gabarito e medidas",
    colorPreset: "orange",
    accentHex: "#f97316",
    badgeClass: "bg-orange-500/20 text-orange-300 border-orange-500/45",
    borderTopClass: "border-t-orange-500",
    headerGradientClass: "from-orange-950/75 via-slate-900 to-slate-900",
    wipLimit: 10,
    linkedOrderStatus: "paid",
    odooStageId: 285,
  },
  {
    key: "pre_production",
    title: "Pré-produção (Fila)",
    shortTitle: "Pré-produção",
    subtitle: "Máquina / Corte (Paulo) • Aguardando chapa na Router CNC",
    colorPreset: "emerald",
    accentHex: "#10b981",
    badgeClass: "bg-emerald-500/20 text-emerald-300 border-emerald-500/45",
    borderTopClass: "border-t-emerald-500",
    headerGradientClass: "from-emerald-950/75 via-slate-900 to-slate-900",
    wipLimit: 14,
    linkedOrderStatus: "paid",
    odooStageId: 316,
  },
  {
    key: "pre_production_paulo",
    title: "Pré-produção — Paulo",
    shortTitle: "Pré-prod. Paulo",
    subtitle: "Pré-produção (Paulo) • Conferência pré-bancada e kit",
    colorPreset: "teal",
    accentHex: "#14b8a6",
    badgeClass: "bg-teal-500/20 text-teal-300 border-teal-500/45",
    borderTopClass: "border-t-teal-500",
    headerGradientClass: "from-teal-950/75 via-slate-900 to-slate-900",
    wipLimit: 10,
    linkedOrderStatus: "paid",
    odooStageId: 253,
  },
  {
    key: "in_production",
    title: "Em Produção (CNC)",
    shortTitle: "Em Produção",
    subtitle: "Em Produção (Ivan) • Corte CNC, acabamento, elétrica e kit",
    colorPreset: "blue",
    accentHex: "#3b82f6",
    badgeClass: "bg-blue-500/20 text-blue-300 border-blue-500/45",
    borderTopClass: "border-t-blue-500",
    headerGradientClass: "from-blue-950/75 via-slate-900 to-slate-900",
    wipLimit: 10,
    linkedOrderStatus: "in_production",
    odooStageId: 255,
  },
  {
    key: "ready_collection",
    title: "Disponível — Coleta",
    shortTitle: "Disp. Coleta",
    subtitle: "Embalado e pronto para Correios / Transportadora",
    colorPreset: "purple",
    accentHex: "#a855f7",
    badgeClass: "bg-purple-500/20 text-purple-300 border-purple-500/45",
    borderTopClass: "border-t-purple-500",
    headerGradientClass: "from-purple-950/75 via-slate-900 to-slate-900",
    wipLimit: 12,
    linkedOrderStatus: "ready",
    odooStageId: 256,
  },
  {
    key: "ready_pickup",
    title: "Retirada no Local",
    shortTitle: "Retirada Local",
    subtitle: "Conferido e pronto para retirada do cliente",
    colorPreset: "cyan",
    accentHex: "#06b6d4",
    badgeClass: "bg-cyan-500/20 text-cyan-300 border-cyan-500/45",
    borderTopClass: "border-t-cyan-500",
    headerGradientClass: "from-cyan-950/75 via-slate-900 to-slate-900",
    wipLimit: 12,
    linkedOrderStatus: "ready",
    odooStageId: 282,
  },
  {
    key: "dispatched",
    title: "Despachado / Entrega",
    shortTitle: "Despachado",
    subtitle: "Acompanhamento Entrega • Em trânsito ou entregue",
    colorPreset: "indigo",
    accentHex: "#6366f1",
    badgeClass: "bg-indigo-500/20 text-indigo-300 border-indigo-500/45",
    borderTopClass: "border-t-indigo-500",
    headerGradientClass: "from-indigo-950/75 via-slate-900 to-slate-900",
    wipLimit: 30,
    linkedOrderStatus: "shipped",
    odooStageId: 269,
  },
];

export function buildStageColumnFromInput(input: {
  key?: string;
  title: string;
  shortTitle?: string;
  subtitle?: string;
  colorPreset?: string;
  accentHex?: string;
  wipLimit?: number;
  linkedOrderStatus?: LinkedOrderStatus;
  odooStageId?: number;
  collapsed?: boolean;
}): ProductionStageColumnDef {
  const preset = resolveColorPresetByHexOrId(input.colorPreset || input.accentHex);
  const cleanTitle = String(input.title || "Nova Etapa").trim().slice(0, 60) || "Nova Etapa";
  const cleanShort =
    String(input.shortTitle || cleanTitle).trim().slice(0, 26) || cleanTitle.slice(0, 26);
  const cleanSub = String(input.subtitle || "").trim().slice(0, 110);
  const slugBase = cleanTitle
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 28);
  const key =
    String(input.key || "")
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9_-]/g, "")
      .slice(0, 48) || `stage_${slugBase || Date.now().toString(36)}`;
  const numericOdoo = Number(input.odooStageId);

  return {
    key,
    title: cleanTitle,
    shortTitle: cleanShort,
    subtitle: cleanSub || "Etapa personalizada do fluxo CNC",
    colorPreset: preset.id,
    accentHex: preset.accentHex,
    badgeClass: preset.badgeClass,
    borderTopClass: preset.borderTopClass,
    headerGradientClass: preset.headerGradientClass,
    wipLimit: Math.max(1, Math.min(200, Math.round(Number(input.wipLimit) || 10))),
    linkedOrderStatus: input.linkedOrderStatus || "in_production",
    ...(Number.isInteger(numericOdoo) && numericOdoo > 0 ? { odooStageId: numericOdoo } : {}),
    ...(typeof input.collapsed === "boolean" ? { collapsed: input.collapsed } : {}),
  };
}

export function normalizeProductionColumns(
  rawColumns?: ReadonlyArray<Partial<ProductionStageColumnDef>> | null
): ProductionStageColumnDef[] {
  if (!Array.isArray(rawColumns) || rawColumns.length === 0) {
    return PRODUCTION_STAGE_COLUMNS.map((c) => ({ ...c }));
  }
  const seen = new Set<string>();
  const out: ProductionStageColumnDef[] = [];
  for (const col of rawColumns) {
    if (!col || typeof col !== "object") continue;
    const keyClean = String(col.key || "")
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9_-]/g, "")
      .slice(0, 48);
    if (!keyClean || seen.has(keyClean)) continue;
    seen.add(keyClean);
    const defaultCol = PRODUCTION_STAGE_COLUMNS.find((d) => d.key === keyClean);
    const preset = resolveColorPresetByHexOrId(
      col.colorPreset || col.accentHex || defaultCol?.colorPreset
    );
    const validStatus: LinkedOrderStatus =
      col.linkedOrderStatus &&
      ["awaiting_custom_analysis", "paid", "in_production", "ready", "shipped", "delivered"].includes(
        col.linkedOrderStatus
      )
        ? col.linkedOrderStatus
        : defaultCol?.linkedOrderStatus || "in_production";

    const title = String(col.title || defaultCol?.title || keyClean).trim().slice(0, 60);
    const shortTitle = String(col.shortTitle || defaultCol?.shortTitle || title)
      .trim()
      .slice(0, 26);
    const subtitle = String(col.subtitle ?? defaultCol?.subtitle ?? "").trim().slice(0, 110);

    const numericOdoo = Number(col.odooStageId ?? defaultCol?.odooStageId);

    out.push({
      key: keyClean,
      title,
      shortTitle,
      subtitle,
      colorPreset: preset.id,
      accentHex: preset.accentHex,
      badgeClass: preset.badgeClass,
      borderTopClass: preset.borderTopClass,
      headerGradientClass: preset.headerGradientClass,
      wipLimit: Math.max(1, Math.min(200, Math.round(Number(col.wipLimit ?? defaultCol?.wipLimit) || 10))),
      linkedOrderStatus: validStatus,
      ...(Number.isInteger(numericOdoo) && numericOdoo > 0 ? { odooStageId: numericOdoo } : {}),
      ...(typeof col.collapsed === "boolean" ? { collapsed: col.collapsed } : {}),
    });
  }
  return out.length > 0 ? out : PRODUCTION_STAGE_COLUMNS.map((c) => ({ ...c }));
}

export const FACTORY_HIDDEN_STAGE_KEYS: ReadonlySet<string> = new Set([
  "negotiating",
  "design",
]);

export const FACTORY_HIDDEN_ODOO_STAGE_IDS: ReadonlySet<number> = new Set([
  252, // Negociando - Dani
  285, // Projetar - Ronaldo
]);

/**
 * Identifica se uma etapa/lista pertence exclusivamente ao pré-atendimento comercial/projeto do Escritório
 * (Negociando / Projetar) e portanto deve ficar oculta no Kanban do Chão de Fábrica (/producao).
 */
export function isFactoryHiddenStage(
  stageOrCol:
    | string
    | Partial<ProductionStageColumnDef>
    | null
    | undefined
): boolean {
  if (!stageOrCol) return false;
  if (typeof stageOrCol === "string") {
    const cleanKey = stageOrCol.trim().toLowerCase();
    if (!cleanKey) return false;
    if (FACTORY_HIDDEN_STAGE_KEYS.has(cleanKey)) return true;
    const norm = cleanKey
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "");
    return (
      norm === "negociando" ||
      norm.startsWith("negociando_") ||
      norm === "projetar" ||
      norm.startsWith("projetar_")
    );
  }

  const key = String(stageOrCol.key || "").trim().toLowerCase();
  if (key && FACTORY_HIDDEN_STAGE_KEYS.has(key)) return true;

  const odooId = Number(stageOrCol.odooStageId);
  if (Number.isInteger(odooId) && FACTORY_HIDDEN_ODOO_STAGE_IDS.has(odooId)) {
    return true;
  }

  const titleNorm = String(stageOrCol.title || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .trim()
    .toLowerCase();
  const shortNorm = String(stageOrCol.shortTitle || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .trim()
    .toLowerCase();

  if (
    titleNorm.startsWith("negociando") ||
    shortNorm.startsWith("negociando") ||
    titleNorm.startsWith("projetar") ||
    shortNorm.startsWith("projetar")
  ) {
    return true;
  }

  return false;
}

/**
 * Retorna apenas as colunas visíveis no Kanban da Fábrica (excluindo Negociando e Projetar),
 * sem removê-las da configuração completa usada pelo Escritório / Sync Odoo.
 */
export function filterFactoryVisibleColumns(
  columns?: ReadonlyArray<ProductionStageColumnDef> | null
): ProductionStageColumnDef[] {
  const source =
    Array.isArray(columns) && columns.length > 0
      ? columns
      : PRODUCTION_STAGE_COLUMNS;
  const visible = source.filter((c) => !isFactoryHiddenStage(c));
  if (visible.length > 0) {
    return visible.map((c) => ({ ...c }));
  }
  return PRODUCTION_STAGE_COLUMNS.filter((c) => !isFactoryHiddenStage(c)).map(
    (c) => ({ ...c })
  );
}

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

export function isValidProductionStage(
  stage: unknown,
  columns: ReadonlyArray<ProductionStageColumnDef> = PRODUCTION_STAGE_COLUMNS
): stage is ProductionStageKey {
  if (typeof stage !== "string" || !stage.trim()) return false;
  return columns.some((c) => c.key === stage);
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

function findColumnByKeyOrLinkedStatus(
  columns: ReadonlyArray<ProductionStageColumnDef>,
  preferredKeys: string[],
  fallbackStatus?: LinkedOrderStatus
): string {
  for (const k of preferredKeys) {
    const found = columns.find((c) => c.key === k);
    if (found) return found.key;
  }
  if (fallbackStatus) {
    const byLinked = columns.find((c) => c.linkedOrderStatus === fallbackStatus);
    if (byLinked) return byLinked.key;
  }
  return columns[0]?.key || "pre_production";
}

/**
 * Resolve em qual coluna configurada da marcenaria o pedido deve ser posicionado,
 * respeitando listas customizadas e mantendo coerência com alterações vindas do escritório.
 */
export function resolveOrderProductionStage(
  order: any,
  columns: ReadonlyArray<ProductionStageColumnDef> = PRODUCTION_STAGE_COLUMNS
): ProductionStageKey | null {
  if (!order) return null;
  const activeCols = columns.length > 0 ? columns : PRODUCTION_STAGE_COLUMNS;
  const status = String(order.status || "");

  if (
    status === "awaiting_payment" ||
    status === "cancelled" ||
    status === "custom_rejected"
  ) {
    return null;
  }

  const addr = safeParseDeliveryAddress(order);
  const explicitStage =
    typeof addr?.executionOrder?.productionStage === "string"
      ? addr.executionOrder.productionStage.trim()
      : "";
  const explicitCol = explicitStage ? activeCols.find((c) => c.key === explicitStage) : undefined;

  if (status === "awaiting_custom_analysis" || status === "custom_approved") {
    if (explicitCol) return explicitCol.key;
    return findColumnByKeyOrLinkedStatus(activeCols, ["design"], "awaiting_custom_analysis");
  }

  if (status === "paid") {
    if (explicitCol && (!explicitCol.linkedOrderStatus || explicitCol.linkedOrderStatus === "paid")) {
      return explicitCol.key;
    }
    return findColumnByKeyOrLinkedStatus(activeCols, ["pre_production", "design"], "paid");
  }

  if (status === "in_production") {
    if (explicitCol && explicitCol.linkedOrderStatus === "in_production") {
      return explicitCol.key;
    }
    return findColumnByKeyOrLinkedStatus(activeCols, ["in_production"], "in_production");
  }

  if (status === "ready") {
    if (explicitCol && explicitCol.linkedOrderStatus === "ready") {
      return explicitCol.key;
    }
    if (explicitStage === "ready_pickup" || explicitStage === "ready_collection") {
      return findColumnByKeyOrLinkedStatus(activeCols, [explicitStage], "ready");
    }
    return isFactoryPickupShipping(order)
      ? findColumnByKeyOrLinkedStatus(activeCols, ["ready_pickup", "ready_collection"], "ready")
      : findColumnByKeyOrLinkedStatus(activeCols, ["ready_collection", "ready_pickup"], "ready");
  }

  if (status === "shipped" || status === "delivered") {
    if (explicitCol && (explicitCol.linkedOrderStatus === "shipped" || explicitCol.linkedOrderStatus === "delivered")) {
      return explicitCol.key;
    }
    return findColumnByKeyOrLinkedStatus(activeCols, ["dispatched"], "shipped");
  }

  return explicitCol?.key || findColumnByKeyOrLinkedStatus(activeCols, ["pre_production"], "paid");
}

/**
 * Valida se uma movimentação de card pela marcenaria é permitida.
 * Impede avanço para corte de orçamentos customizados ainda não pagos.
 */
export function validateProductionTransition(
  order: any,
  targetStage: ProductionStageKey,
  columns: ReadonlyArray<ProductionStageColumnDef> = PRODUCTION_STAGE_COLUMNS
): { ok: true } | { ok: false; statusCode: number; error: string } {
  if (!isValidProductionStage(targetStage, columns)) {
    return {
      ok: false,
      statusCode: 400,
      error: `Estágio de produção inválido: "${String(targetStage)}".`,
    };
  }

  const paid = isOrderPaymentConfirmed(order);
  if (!paid && !isFactoryHiddenStage(targetStage)) {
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
  targetStage: ProductionStageKey,
  columns: ReadonlyArray<ProductionStageColumnDef> = PRODUCTION_STAGE_COLUMNS
): { nextStatus: string; nextProductionStage: ProductionStageKey } {
  const paid = isOrderPaymentConfirmed(order);
  const targetCol = columns.find((c) => c.key === targetStage);

  switch (targetStage) {
    case "negotiating":
      return {
        nextStatus: paid ? "paid" : String(order?.status || "awaiting_custom_analysis"),
        nextProductionStage: "negotiating",
      };
    case "design":
      return {
        nextStatus: paid ? "paid" : String(order?.status || "awaiting_custom_analysis"),
        nextProductionStage: "design",
      };
    case "pre_production":
      return { nextStatus: "paid", nextProductionStage: "pre_production" };
    case "pre_production_paulo":
      return { nextStatus: "paid", nextProductionStage: "pre_production_paulo" };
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
    default: {
      const mapped = targetCol?.linkedOrderStatus || "in_production";
      const safeStatus =
        !paid && mapped !== "awaiting_custom_analysis"
          ? String(order?.status || "awaiting_custom_analysis")
          : String(order?.status) === "delivered" && mapped === "shipped"
          ? "delivered"
          : mapped;
      return {
        nextStatus: safeStatus,
        nextProductionStage: targetStage,
      };
    }
  }
}
