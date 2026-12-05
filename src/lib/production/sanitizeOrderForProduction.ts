import {
  PRODUCTION_STAGE_COLUMNS,
  ProductionStageColumnDef,
  ProductionStageKey,
  isOrderPaymentConfirmed,
  resolveOrderProductionStage,
} from "./productionStages";

export interface SanitizedProductionItem {
  $id?: string;
  cabinet_name: string;
  color_name: string;
  monitor_name?: string;
  printer_name?: string;
  reader_name?: string;
  quantity: number;
  is_kit?: boolean;
  has_monitor_in_kit?: boolean;
  has_printer_in_kit?: boolean;
  kit_items_snapshot?: Array<{
    id: string;
    name: string;
    category: string;
    selected?: boolean;
    paused?: boolean;
  }>;
  delivery_checklist?: Array<{
    id: string;
    name: string;
    category: string;
    included: boolean;
    quantity: number;
    badgeLabel: string;
    notes?: string;
  }>;
}

export interface SanitizedProductionOrder {
  $id: string;
  order_number: string;
  status: string;
  production_stage: ProductionStageKey;
  $createdAt: string;
  is_payment_confirmed: boolean;
  is_custom_quote: boolean;
  customer_name: string;
  delivery_address: {
    cep?: string;
    street?: string;
    number?: string;
    complement?: string;
    neighborhood?: string;
    city?: string;
    state?: string;
    customerNotes?: string | null;
    originalEntryDate?: string | null;
    executionOrder?: Record<string, any> | null;
  } | null;
  shipping_method: {
    id?: string;
    name: string;
    carrier?: string;
    deliveryDaysMin?: number;
    deliveryDaysMax?: number;
  } | null;
  items: SanitizedProductionItem[];
  manufacturing_sheets: Array<Record<string, any>>;
}

const EXCLUDED_PRODUCTION_STATUSES = new Set([
  "awaiting_payment",
  "cancelled",
  "custom_rejected",
]);

function safeParseJson<T = any>(raw: unknown, fallback: T): T {
  if (!raw) return fallback;
  if (typeof raw === "object") return raw as T;
  try {
    return JSON.parse(String(raw)) as T;
  } catch {
    return fallback;
  }
}

function stripSensitiveKeysDeep(input: unknown): any {
  if (Array.isArray(input)) {
    return input.map((v) => stripSensitiveKeysDeep(v));
  }
  if (!input || typeof input !== "object") {
    return input;
  }
  const forbiddenKeyRegex =
    /^(priceCents|unit_price_cents|subtotal_cents|shipping_cents|total_cents|discount_cents|discountCents|couponCode|coupon_code|additionalCharges|payment|paymentMethod|payment_method|paymentHistory|payment_history|gateway_diagnosis|lastGatewayDiag|last_gateway_diag|customer_payment_url|customer_document|customer_email|customer_whatsapp|pixCode|pix_code|secretPrice|amountCents)$/i;

  const out: Record<string, any> = {};
  for (const [k, v] of Object.entries(input as Record<string, any>)) {
    if (forbiddenKeyRegex.test(k)) continue;
    out[k] = stripSensitiveKeysDeep(v);
  }
  return out;
}

/**
 * Decide se o pedido deve aparecer no quadro Kanban da Marcenaria.
 * Bloqueia pedidos aguardando pagamento, cancelados e orçamentos rejeitados.
 */
export function isOrderEligibleForProduction(
  order: any,
  options?: { includeDelivered?: boolean }
): boolean {
  if (!order) return false;
  const status = String(order.status || "");
  if (EXCLUDED_PRODUCTION_STATUSES.has(status)) return false;
  if (status === "delivered" && !options?.includeDelivered) return false;
  return true;
}

function sanitizeManufacturingSheet(sheet: any): Record<string, any> {
  if (!sheet || typeof sheet !== "object") return {};
  const cleanedKit = Array.isArray(sheet.kitItemsSnapshot)
    ? sheet.kitItemsSnapshot.map((sub: any) => ({
        id: String(sub?.id || ""),
        name: String(sub?.name || ""),
        category: String(sub?.category || ""),
        selected: sub?.selected !== false,
        paused: Boolean(sub?.paused),
      }))
    : undefined;

  const cleanedChecklist = Array.isArray(sheet.deliveryChecklist)
    ? sheet.deliveryChecklist.map((c: any) => ({
        id: String(c?.id || ""),
        name: String(c?.name || ""),
        category: String(c?.category || ""),
        included: Boolean(c?.included),
        quantity: Math.max(1, Number(c?.quantity) || 1),
        badgeLabel: String(c?.badgeLabel || ""),
        ...(c?.notes ? { notes: String(c.notes) } : {}),
      }))
    : undefined;

  return stripSensitiveKeysDeep({
    itemIndex: sheet.itemIndex ?? 0,
    cabinetModelName: sheet.cabinetModelName,
    dimensionsMm: sheet.dimensionsMm,
    colorName: sheet.colorName,
    finishType: sheet.finishType,
    screenSpecs: sheet.screenSpecs,
    printerSpecs: sheet.printerSpecs,
    scannerSpecs: sheet.scannerSpecs,
    ventilationSpecs: sheet.ventilationSpecs,
    securityLock: sheet.securityLock,
    customizationNotes: sheet.customizationNotes,
    customerNotes: sheet.customerNotes,
    customNotes: sheet.customNotes,
    isCustomMonitor: Boolean(sheet.isCustomMonitor),
    isCustomRequest: Boolean(sheet.isCustomRequest),
    customDimensions: sheet.customDimensions,
    assemblyService: sheet.assemblyService,
    includeAssemblyService: Boolean(sheet.includeAssemblyService),
    isKit: Boolean(sheet.isKit),
    ...(cleanedKit ? { kitItemsSnapshot: cleanedKit } : {}),
    ...(cleanedChecklist ? { deliveryChecklist: cleanedChecklist } : {}),
    itemAttachments: Array.isArray(sheet.itemAttachments) ? sheet.itemAttachments : undefined,
    engineeringAnalysis: sheet.engineeringAnalysis,
    status: sheet.status,
  });
}

/**
 * Converte um pedido consolidado completo para DTO exclusivo do PWA da Marcenaria,
 * garantindo zero vazamento de preços, dados de pagamento, CPF/CNPJ, e-mail ou WhatsApp.
 */
export function sanitizeOrderForProduction(
  order: any,
  columns: ReadonlyArray<ProductionStageColumnDef> = PRODUCTION_STAGE_COLUMNS
): SanitizedProductionOrder {
  const rawAddr = safeParseJson<Record<string, any>>(
    order?.delivery_address || order?.delivery_address_json,
    {}
  );
  const rawShip = order?.shipping_method || rawAddr?.shippingMethod || null;
  const rawSheets = Array.isArray(order?.manufacturing_sheets)
    ? order.manufacturing_sheets
    : safeParseJson<any[]>(order?.manufacturing_sheet_json, []);

  const paid = isOrderPaymentConfirmed(order);
  const stage =
    resolveOrderProductionStage(order, columns) || columns[0]?.key || "pre_production";

  const sanitizedItems: SanitizedProductionItem[] = (
    Array.isArray(order?.items) ? order.items : []
  ).map((it: any, idx: number) => {
    const sheet = Array.isArray(rawSheets) ? rawSheets[idx] || rawSheets[0] || null : null;
    const effectiveKitSnapshot = Array.isArray(it?.kit_items_snapshot)
      ? it.kit_items_snapshot
      : Array.isArray(sheet?.kitItemsSnapshot)
      ? sheet.kitItemsSnapshot
      : undefined;
    const effectiveChecklist = Array.isArray(it?.delivery_checklist)
      ? it.delivery_checklist
      : Array.isArray(sheet?.deliveryChecklist)
      ? sheet.deliveryChecklist
      : undefined;

    return {
      ...(it?.$id ? { $id: String(it.$id) } : {}),
      cabinet_name: String(it?.cabinet_name || "Gabinete Padrão"),
      color_name: String(it?.color_name || ""),
      monitor_name: it?.monitor_name ? String(it.monitor_name) : undefined,
      printer_name: it?.printer_name ? String(it.printer_name) : undefined,
      reader_name: it?.reader_name ? String(it.reader_name) : undefined,
      quantity: Math.max(1, Number(it?.quantity) || 1),
      is_kit: Boolean(it?.is_kit ?? sheet?.isKit),
      has_monitor_in_kit:
        typeof it?.has_monitor_in_kit === "boolean" ? it.has_monitor_in_kit : undefined,
      has_printer_in_kit:
        typeof it?.has_printer_in_kit === "boolean" ? it.has_printer_in_kit : undefined,
      kit_items_snapshot: effectiveKitSnapshot
        ? effectiveKitSnapshot.map((sub: any) => ({
            id: String(sub?.id || ""),
            name: String(sub?.name || ""),
            category: String(sub?.category || ""),
            selected: sub?.selected !== false,
            paused: Boolean(sub?.paused),
          }))
        : undefined,
      delivery_checklist: effectiveChecklist
        ? effectiveChecklist.map((c: any) => ({
            id: String(c?.id || ""),
            name: String(c?.name || ""),
            category: String(c?.category || ""),
            included: Boolean(c?.included),
            quantity: Math.max(1, Number(c?.quantity) || 1),
            badgeLabel: String(c?.badgeLabel || ""),
            ...(c?.notes ? { notes: String(c.notes) } : {}),
          }))
        : undefined,
    };
  });

  const sanitizedExec = rawAddr?.executionOrder
    ? stripSensitiveKeysDeep(rawAddr.executionOrder)
    : null;

  return {
    $id: String(order?.$id || ""),
    order_number: String(order?.order_number || ""),
    status: String(order?.status || "paid"),
    production_stage: stage,
    $createdAt: String(order?.$createdAt || new Date().toISOString()),
    is_payment_confirmed: paid,
    is_custom_quote:
      String(order?.order_number || "").startsWith("CUST-") ||
      order?.status === "awaiting_custom_analysis",
    customer_name: String(order?.customer_name || "Cliente não informado"),
    delivery_address: {
      cep: rawAddr?.cep ? String(rawAddr.cep) : undefined,
      street: rawAddr?.street ? String(rawAddr.street) : undefined,
      number: rawAddr?.number ? String(rawAddr.number) : undefined,
      complement: rawAddr?.complement ? String(rawAddr.complement) : undefined,
      neighborhood: rawAddr?.neighborhood ? String(rawAddr.neighborhood) : undefined,
      city: rawAddr?.city ? String(rawAddr.city) : undefined,
      state: rawAddr?.state ? String(rawAddr.state) : undefined,
      customerNotes: rawAddr?.customerNotes ? String(rawAddr.customerNotes) : null,
      originalEntryDate: rawAddr?.originalEntryDate
        ? String(rawAddr.originalEntryDate)
        : null,
      executionOrder: sanitizedExec,
    },
    shipping_method: rawShip
      ? {
          id: rawShip.id ? String(rawShip.id) : undefined,
          name: String(rawShip.name || "A Definir"),
          carrier: rawShip.carrier ? String(rawShip.carrier) : undefined,
          deliveryDaysMin:
            typeof rawShip.deliveryDaysMin === "number" ? rawShip.deliveryDaysMin : undefined,
          deliveryDaysMax:
            typeof rawShip.deliveryDaysMax === "number" ? rawShip.deliveryDaysMax : undefined,
        }
      : null,
    items: sanitizedItems,
    manufacturing_sheets: (Array.isArray(rawSheets) ? rawSheets : []).map(
      sanitizeManufacturingSheet
    ),
  };
}

/**
 * Mescla alterações enviadas pela Marcenaria (estágio, checklist, comentários, anexos, operador)
 * dentro do delivery_address existente no servidor sem apagar dados financeiros ou comerciais do escritório.
 */
export function mergeProductionExecutionPatch(
  existingDeliveryAddress: Record<string, any> | null,
  patch: {
    productionStage?: ProductionStageKey;
    trelloCard?: Record<string, any>;
    executionOrderPatch?: Record<string, any>;
    operatorName?: string;
  }
): Record<string, any> {
  const baseAddr =
    existingDeliveryAddress && typeof existingDeliveryAddress === "object"
      ? { ...existingDeliveryAddress }
      : {};
  const prevExec =
    baseAddr.executionOrder && typeof baseAddr.executionOrder === "object"
      ? { ...baseAddr.executionOrder }
      : {};

  const safeExecPatch = patch.executionOrderPatch
    ? stripSensitiveKeysDeep(patch.executionOrderPatch)
    : {};
  const safeTrelloPatch = patch.trelloCard
    ? stripSensitiveKeysDeep(patch.trelloCard)
    : undefined;

  const nowIso = new Date().toISOString();

  const nextExec: Record<string, any> = {
    ...prevExec,
    ...safeExecPatch,
    ...(patch.productionStage ? { productionStage: patch.productionStage } : {}),
    ...(patch.productionStage ? { productionUpdatedAt: nowIso } : {}),
    ...(patch.operatorName ? { productionUpdatedBy: patch.operatorName.slice(0, 60) } : {}),
    ...(safeTrelloPatch?.assignedOperator !== undefined
      ? { technicianName: String(safeTrelloPatch.assignedOperator || "") }
      : {}),
    ...(safeTrelloPatch?.priority !== undefined
      ? { priority: safeTrelloPatch.priority === "urgent" ? "urgent" : "normal" }
      : {}),
    ...(safeTrelloPatch?.dueDate !== undefined
      ? { deadlineDate: String(safeTrelloPatch.dueDate || "") }
      : {}),
    updatedAt: nowIso,
  };

  if (safeTrelloPatch) {
    nextExec.trelloCard = {
      ...(prevExec.trelloCard || {}),
      ...safeTrelloPatch,
      updatedAt: nowIso,
    };
  }

  return {
    ...baseAddr,
    executionOrder: nextExec,
  };
}

/**
 * Calcula quantos pedidos existem em cada uma das 6 colunas oficiais da Marcenaria.
 */
export function computeProductionStageCounts(
  orders: SanitizedProductionOrder[],
  columns: ReadonlyArray<ProductionStageColumnDef> = PRODUCTION_STAGE_COLUMNS
): Record<string, number> {
  const counts: Record<string, number> = {};

  for (const col of columns) {
    counts[col.key] = 0;
  }

  for (const ord of orders) {
    const st = ord?.production_stage;
    if (st) {
      counts[st] = (counts[st] || 0) + 1;
    }
  }

  return counts;
}
