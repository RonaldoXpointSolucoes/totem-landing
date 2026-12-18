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
    /^(priceCents|unit_price_cents|subtotal_cents|shipping_cents|total_cents|discount_cents|discountCents|paid_cents|paidCents|amount_paid|amountPaid|valor_pago|valorPago|totalPaid|sinalCents|remainingCents|couponCode|coupon_code|additionalCharges|payment|payments|paymentMethod|payment_method|paymentHistory|payment_history|paymentStatus|payment_status|gateway_diagnosis|lastGatewayDiag|last_gateway_diag|customer_payment_url|paymentUrl|payment_url|checkoutUrl|customer_document|customerDocument|cpf|cnpj|cpfCnpj|customer_email|customerEmail|customer_whatsapp|customerWhatsapp|customer_phone|customerPhone|phone|mobile|telefone|celular|whatsapp|partnerPhone|partnerMobile|pixCode|pix_code|pixQrCode|secretPrice|amountCents|amount_cents)$/i;

  const out: Record<string, any> = {};
  for (const [k, v] of Object.entries(input as Record<string, any>)) {
    if (forbiddenKeyRegex.test(k)) continue;
    out[k] = stripSensitiveKeysDeep(v);
  }
  return out;
}

/**
 * Remove telefones de contato de clientes (WhatsApp, celular, fixo, links wa.me/tel:)
 * e valores pagos / monetários (R$, sinal, total pago, parcelas, frete em R$) de textos livres
 * exibidos no Kanban da Fábrica, preservando medidas CNC (mm, pol), CEPs, datas e códigos de hardware.
 */
export function scrubFactorySensitiveText(raw: unknown): string {
  if (raw === null || raw === undefined) return "";
  let text = String(raw);
  if (!text.trim()) return "";

  // 1. Links diretos de WhatsApp e tel:
  text = text.replace(
    /https?:\/\/(?:wa\.me|api\.whatsapp\.com|web\.whatsapp\.com)\/[^\s<>"')]+/gi,
    ""
  );
  text = text.replace(/\btel:\+?[\d\s().-]+/gi, "");

  // 2. Telefones rotulados (Tel, Telefone, WhatsApp, Zap, Celular, Fone, Contato)
  text = text.replace(
    /\b(?:tel(?:efone)?|cel(?:ular)?|whats(?:app)?|zap|fone|contato\s*(?:tel(?:efone)?|whats(?:app)?|celular|cliente)?)\s*[:=.-]?\s*(?:\+?\d{1,3}[\s.-]*)?(?:\(?\d{2,3}\)?[\s.-]*)?\d{4,5}[\s.-]*\d{4}\b/gi,
    ""
  );

  // 3. Telefones brasileiros com DDD formatado: (11) 99999-8888, +55 42 99126-6074, 11 3456-7890
  text = text.replace(
    /(?<![\d/A-Za-z#-])(?:\+?55[\s.-]*)?(?:\([1-9]\d\)[\s.-]*|[1-9]\d[\s.-]+)(?:9[\s.-]?\d{4}|[2-9]\d{3})[\s.-]+\d{4}\b/g,
    ""
  );
  text = text.replace(
    /(?<![\d/A-Za-z#-])(?:\+?55[\s.-]*)?\([1-9]\d\)\s*(?:9\d{4}|[2-9]\d{3})-?\d{4}\b/g,
    ""
  );

  // 4. Telefones brasileiros contíguos (10 a 13 dígitos: DDD + celular 9 dígitos ou fixo 8 dígitos)
  text = text.replace(
    /(?<![\d/A-Za-z#-])(?:\+?55)?[1-9]\d(?:9\d{8}|[2-5]\d{7})(?![\dA-Za-z-])/g,
    ""
  );

  // 5. Parcelamentos explícitos com centavos (antes das frases rotuladas para não dividir "Parcelado em: 10x de ...")
  text = text.replace(
    /(?:\bparcelado\s+em\s*[:=-]?\s*)?\b\d{1,2}\s*x\s*(?:de\s*)?(?:R\$\s*)?\d{1,3}(?:[.\s]\d{3})*,\d{2}\b/gi,
    ""
  );

  // 6. Valores seguidos de "reais" (ex: Total de 4.500,00 reais / 3200 reais)
  text = text.replace(
    /(?:\b(?:valor|total)\s+de\s+)?\b\d{1,3}(?:\.\d{3})*(?:,\d{2})?\s+reais\b/gi,
    ""
  );

  // 7. Frases financeiras rotuladas (Valor pago, Sinal, Total pago, Restante, Entrada, Frete R$, etc.)
  text = text.replace(
    /\b(?:valor\s*(?:total|pago|do\s+pedido|l[íi]quido|bruto|final|recebido|restante|pendente|frete|sinal|entrada)?|total\s*(?:pago|geral|do\s+pedido|recebido)|pago\s*(?:no\s+pix|via\s+pix|no\s+cart[ãa]o|em\s+dinheiro|sinal|entrada|total|valor)?|sinal\s*(?:pago|recebido)?|entrada\s*(?:paga|recebida)?|saldo\s*(?:restante|devedor|a\s+pagar)?|restante\s*(?:a\s+pagar|na\s+entrega|na\s+retirada)?|frete\s*(?:pago|cobrado|valor)|parcelado\s+em)\s*[:=-]\s*(?:R\$\s*)?\d{1,3}(?:[.\s]\d{3})*(?:,\d{2})?(?:\s*\([^)\n]{0,40}\))?/gi,
    ""
  );

  // 8. Qualquer valor monetário explícito em R$ ou BRL (ex: R$ 4.590,00 / R$4500 / BRL 3.200,00)
  text = text.replace(
    /(?:R\$|BRL)\s*\d[\d.,]*(?:\s*(?:mil|reais|pago[s]?|no\s+pix|via\s+pix|no\s+cart[ãa]o|à\s+vista|a\s+vista))?/gi,
    ""
  );

  // 9. Rótulos órfãos que ficaram vazios após remoção do número/valor
  text = text.replace(
    /(?:^|[\n•|;-])\s*(?:tel(?:efone)?|cel(?:ular)?|whats(?:app)?|zap|fone|valor\s*pago|valor\s*total|sinal\s*pago|total\s*pago)\s*[:=-]?\s*(?=$|[\n•|;-])/gim,
    ""
  );

  // Limpeza de parênteses/colchetes vazios e separadores duplicados na mesma linha
  text = text
    .replace(/\(\s*[-•|,/]*\s*\)/g, "")
    .replace(/\[\s*[-•|,/]*\s*\]/g, "")
    .replace(/[ \t]{2,}/g, " ")
    .replace(/(?:\s*[•|]\s*){2,}/g, " • ")
    .replace(/^[ \t]*[•|,-][ \t]*$/gm, "")
    .replace(/\n{3,}/g, "\n\n");

  return text
    .split("\n")
    .map((line) =>
      line
        .replace(/^[ \t]*[•|][ \t]*/, (m) => m)
        .replace(/[ \t]*[•|,-][ \t]*$/, "")
        .trimEnd()
    )
    .join("\n")
    .trim();
}

/**
 * Sanitiza HTML técnico vindo do Odoo removendo âncoras de WhatsApp/tel e aplicando
 * o filtro de telefones e valores pagos sem quebrar a estrutura visual das instruções CNC.
 */
export function scrubFactorySensitiveHtml(rawHtml: unknown): string {
  if (rawHtml === null || rawHtml === undefined) return "";
  let html = String(rawHtml);
  if (!html.trim()) return "";

  // Remove tags <a> que apontam para wa.me, whatsapp ou tel:
  html = html.replace(
    /<a\b[^>]*href=["'](?:https?:\/\/(?:wa\.me|api\.whatsapp\.com|web\.whatsapp\.com)|tel:)[^"']*["'][^>]*>[\s\S]*?<\/a>/gi,
    ""
  );

  // Aplica scrubbing apenas nos trechos de texto fora das tags HTML para não corromper atributos/classes
  html = html
    .split(/(<[^>]+>)/g)
    .map((segment) => {
      if (segment.startsWith("<") && segment.endsWith(">")) {
        return segment;
      }
      return scrubFactorySensitiveText(segment);
    })
    .join("");

  // Remove parágrafos ou itens de lista que ficaram completamente vazios
  html = html
    .replace(/<li>\s*(?:<br\s*\/?>|\s|&nbsp;|[-•:|])*<\/li>/gi, "")
    .replace(/<p>\s*(?:<br\s*\/?>|\s|&nbsp;|[-•:|])*<\/p>/gi, "");

  return html.trim();
}

function scrubStringsDeep(input: unknown): any {
  if (typeof input === "string") {
    return scrubFactorySensitiveText(input);
  }
  if (Array.isArray(input)) {
    return input.map((v) => scrubStringsDeep(v));
  }
  if (!input || typeof input !== "object") {
    return input;
  }
  const out: Record<string, any> = {};
  for (const [k, v] of Object.entries(input as Record<string, any>)) {
    if (
      k === "url" ||
      k === "downloadUrl" ||
      k === "proxyUrl" ||
      k === "mimeType" ||
      k === "mimetype" ||
      k === "fileName" ||
      k === "extension" ||
      k === "id" ||
      k === "$id" ||
      k === "bucketId" ||
      k === "storageFileId" ||
      k === "localFileName" ||
      k === "createdAt" ||
      k === "updatedAt" ||
      k === "at" ||
      k === "enteredAt" ||
      k === "exitedAt" ||
      k === "startedAt" ||
      k === "endedAt" ||
      k === "completedAt" ||
      k === "runningSince" ||
      k === "assignedAt" ||
      k === "enteredQueueAt" ||
      k === "enteredPauloAt" ||
      k === "enteredCncAt" ||
      k === "enteredProductionLineAt" ||
      k === "activeStartedAt" ||
      k === "activeStartedStageEnteredAt" ||
      k === "lastResumedAt" ||
      k === "cardStatusUpdatedAt" ||
      k === "localStageMovedAt" ||
      k === "productionUpdatedAt" ||
      k === "stageKey" ||
      k === "statusId" ||
      k === "iconKey" ||
      k === "tone" ||
      k === "phase" ||
      k === "productionStage"
    ) {
      out[k] = v;
      continue;
    }
    if (k === "technicalHtml" || k === "odooDescriptionHtml") {
      out[k] = scrubFactorySensitiveHtml(v);
      continue;
    }
    out[k] = scrubStringsDeep(v);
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
    customizationNotes: sheet.customizationNotes
      ? scrubFactorySensitiveText(sheet.customizationNotes)
      : undefined,
    customerNotes: sheet.customerNotes
      ? scrubFactorySensitiveText(sheet.customerNotes)
      : undefined,
    customNotes: sheet.customNotes
      ? scrubFactorySensitiveText(sheet.customNotes)
      : undefined,
    isCustomMonitor: Boolean(sheet.isCustomMonitor),
    isCustomRequest: Boolean(sheet.isCustomRequest),
    customDimensions: sheet.customDimensions,
    assemblyService: sheet.assemblyService,
    includeAssemblyService: Boolean(sheet.includeAssemblyService),
    isKit: Boolean(sheet.isKit),
    ...(cleanedKit ? { kitItemsSnapshot: cleanedKit } : {}),
    ...(cleanedChecklist ? { deliveryChecklist: cleanedChecklist } : {}),
    itemAttachments: Array.isArray(sheet.itemAttachments) ? sheet.itemAttachments : undefined,
    engineeringAnalysis: sheet.engineeringAnalysis
      ? scrubStringsDeep(sheet.engineeringAnalysis)
      : undefined,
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
    ? scrubStringsDeep(stripSensitiveKeysDeep(rawAddr.executionOrder))
    : null;

  const scrubbedCustomerName =
    scrubFactorySensitiveText(order?.customer_name) || "Cliente não informado";
  const scrubbedNotes = rawAddr?.customerNotes
    ? scrubFactorySensitiveText(rawAddr.customerNotes) || null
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
    customer_name: scrubbedCustomerName,
    delivery_address: {
      cep: rawAddr?.cep ? String(rawAddr.cep) : undefined,
      street: rawAddr?.street ? String(rawAddr.street) : undefined,
      number: rawAddr?.number ? String(rawAddr.number) : undefined,
      complement: rawAddr?.complement
        ? scrubFactorySensitiveText(rawAddr.complement)
        : undefined,
      neighborhood: rawAddr?.neighborhood ? String(rawAddr.neighborhood) : undefined,
      city: rawAddr?.city ? String(rawAddr.city) : undefined,
      state: rawAddr?.state ? String(rawAddr.state) : undefined,
      customerNotes: scrubbedNotes,
      originalEntryDate: rawAddr?.originalEntryDate
        ? String(rawAddr.originalEntryDate)
        : null,
      executionOrder: sanitizedExec,
    },
    shipping_method: rawShip
      ? {
          id: rawShip.id ? String(rawShip.id) : undefined,
          name: scrubFactorySensitiveText(rawShip.name) || "A Definir",
          carrier: rawShip.carrier
            ? scrubFactorySensitiveText(rawShip.carrier)
            : undefined,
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
