import {
  ProductionStageColumnDef,
  ProductionStageKey,
} from "@/lib/production/productionStages";
import { OdooTaskRecord } from "./odooClient";

export const ODOO_STAGE_IDS = {
  EM_ESTOQUE: 264,
  NEGOCIANDO_DANI: 252,
  PROJETAR_RONALDO: 285,
  MAQUINA_CORTE_PAULO: 316,
  PRE_PRODUCAO_PAULO: 253,
  EM_PRODUCAO_IVAN: 255,
  DISPONIVEL_COLETA: 256,
  RETIRADA_LOCAL: 282,
  ACOMPANHAMENTO_ENTREGA: 269,
  MANIFESTACAO: 270,
  ENTREGUE_CONF: 265,
  FEEDBACK: 257,
} as const;

/**
 * Colunas do Odoo que representam cards atualmente ativos no fluxo comercial/oficina.
 * Qualquer card em ACOMPANHAMENTO ENTREGA (269+), meses arquivados ou ausente dessas
 * colunas deve ir para `dispatched` ("Despachado / Entrega").
 */
export const ODOO_ACTIVE_WORKSHOP_STAGE_IDS: ReadonlySet<number> = new Set([
  ODOO_STAGE_IDS.NEGOCIANDO_DANI,
  ODOO_STAGE_IDS.PROJETAR_RONALDO,
  ODOO_STAGE_IDS.MAQUINA_CORTE_PAULO,
  ODOO_STAGE_IDS.PRE_PRODUCAO_PAULO,
  ODOO_STAGE_IDS.EM_PRODUCAO_IVAN,
  ODOO_STAGE_IDS.DISPONIVEL_COLETA,
  ODOO_STAGE_IDS.RETIRADA_LOCAL,
]);

export function mapOdooStageToProductionStage(
  odooStageId: number | null,
  odooStageName = "",
  columns?: ReadonlyArray<ProductionStageColumnDef>
): ProductionStageKey {
  // Se uma coluna personalizada declarar explicitamente esse odooStageId
  if (odooStageId && Array.isArray(columns)) {
    const customMatch = columns.find((c) => Number(c.odooStageId) === Number(odooStageId));
    if (customMatch) return customMatch.key;
  }

  switch (odooStageId) {
    case ODOO_STAGE_IDS.NEGOCIANDO_DANI:
      return "negotiating";
    case ODOO_STAGE_IDS.PROJETAR_RONALDO:
      return "design";
    case ODOO_STAGE_IDS.MAQUINA_CORTE_PAULO:
      return "pre_production";
    case ODOO_STAGE_IDS.PRE_PRODUCAO_PAULO:
      return "pre_production_paulo";
    case ODOO_STAGE_IDS.EM_PRODUCAO_IVAN:
      return "in_production";
    case ODOO_STAGE_IDS.DISPONIVEL_COLETA:
      return "ready_collection";
    case ODOO_STAGE_IDS.RETIRADA_LOCAL:
      return "ready_pickup";
    case ODOO_STAGE_IDS.ACOMPANHAMENTO_ENTREGA:
    case ODOO_STAGE_IDS.MANIFESTACAO:
    case ODOO_STAGE_IDS.ENTREGUE_CONF:
    case ODOO_STAGE_IDS.FEEDBACK:
      return "dispatched";
    default:
      break;
  }

  const low = String(odooStageName || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();

  if (low.includes("negociando")) return "negotiating";
  if (low.includes("projetar")) return "design";
  if (low.includes("maquina") && low.includes("corte")) return "pre_production";
  if (low.includes("pre produ")) return "pre_production_paulo";
  if (low.includes("em produ")) return "in_production";
  if (low.includes("coleta")) return "ready_collection";
  if (low.includes("retirada")) return "ready_pickup";

  return "dispatched";
}

export function resolveOdooStageIdForProductionStage(
  stageKey: ProductionStageKey,
  columns?: ReadonlyArray<ProductionStageColumnDef>
): number {
  const col = Array.isArray(columns) ? columns.find((c) => c.key === stageKey) : undefined;
  if (col?.odooStageId && Number.isInteger(col.odooStageId)) {
    return col.odooStageId;
  }

  switch (stageKey) {
    case "negotiating":
      return ODOO_STAGE_IDS.NEGOCIANDO_DANI;
    case "design":
      return ODOO_STAGE_IDS.PROJETAR_RONALDO;
    case "pre_production":
      return ODOO_STAGE_IDS.MAQUINA_CORTE_PAULO;
    case "pre_production_paulo":
      return ODOO_STAGE_IDS.PRE_PRODUCAO_PAULO;
    case "in_production":
      return ODOO_STAGE_IDS.EM_PRODUCAO_IVAN;
    case "ready_collection":
      return ODOO_STAGE_IDS.DISPONIVEL_COLETA;
    case "ready_pickup":
      return ODOO_STAGE_IDS.RETIRADA_LOCAL;
    case "dispatched":
      return ODOO_STAGE_IDS.ACOMPANHAMENTO_ENTREGA;
    default: {
      if (col?.linkedOrderStatus === "in_production") return ODOO_STAGE_IDS.EM_PRODUCAO_IVAN;
      if (col?.linkedOrderStatus === "ready") return ODOO_STAGE_IDS.DISPONIVEL_COLETA;
      if (col?.linkedOrderStatus === "shipped" || col?.linkedOrderStatus === "delivered") {
        return ODOO_STAGE_IDS.ACOMPANHAMENTO_ENTREGA;
      }
      return ODOO_STAGE_IDS.PROJETAR_RONALDO;
    }
  }
}

export function normalizeOdooMatchName(raw: string): string {
  return String(raw || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/\([^)]*\)/g, (m) => (m.includes("copia") ? " copia " : " "))
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function stripHtmlToCleanText(html: string): string {
  return String(html || "")
    .replace(/<\s*br\s*\/?>/gi, "\n")
    .replace(/<\/(p|div|li|tr|h[1-6])>/gi, "\n")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/[ \t]+/g, " ")
    .replace(/\n\s*\n+/g, "\n")
    .trim();
}

function addBusinessDaysYmd(baseDateStr: string, businessDays: number): string {
  const d = new Date(`${baseDateStr}T12:00:00Z`);
  if (Number.isNaN(d.getTime())) return new Date().toISOString().slice(0, 10);
  let added = 0;
  while (added < businessDays) {
    d.setUTCDate(d.getUTCDate() + 1);
    const day = d.getUTCDay();
    if (day !== 0 && day !== 6) added++;
  }
  return d.toISOString().slice(0, 10);
}

function extractEntryDateFromTask(task: OdooTaskRecord): string {
  // Ex.: tag "07/12." ou "10/12"
  const refYear =
    Number.parseInt(String(task.createDate || "").slice(0, 4), 10) ||
    new Date().getFullYear();

  const dateTags = task.tagNames
    .map((t) => t.trim().match(/^(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?\.?$/))
    .filter((m): m is RegExpMatchArray => Boolean(m));

  if (dateTags.length > 0) {
    // Se houver múltiplas datas (ex: CONFRARIAMP "02/12", "11/11"), pega a mais recente válida ou primeira
    const parsedDates = dateTags.map((m) => {
      const dd = m[1].padStart(2, "0");
      const mm = m[2].padStart(2, "0");
      const yyRaw = m[3];
      const yyyy = yyRaw
        ? yyRaw.length === 2
          ? `20${yyRaw}`
          : yyRaw
        : String(Number(mm) === 12 && refYear > 2026 ? refYear - 1 : refYear);
      return `${yyyy}-${mm}-${dd}`;
    });
    parsedDates.sort((a, b) => b.localeCompare(a));
    return parsedDates[0];
  }

  if (task.createDate && /^\d{4}-\d{2}-\d{2}/.test(task.createDate)) {
    return task.createDate.slice(0, 10);
  }
  return new Date().toISOString().slice(0, 10);
}

export interface ParsedOdooTaskOrderPayload {
  orderNumber: string;
  customerName: string;
  quantity: number;
  cabinetName: string;
  colorName: string;
  monitorName: string;
  printerName: string;
  readerName: string;
  hasReader?: boolean;
  hasCamera?: boolean;
  odooTagNames?: string[];
  isKit: boolean;
  hasMonitorInKit: boolean;
  hasPrinterInKit: boolean;
  shippingMethod: {
    id: string;
    name: string;
    carrier: string;
    priceCents: number;
    deliveryDaysMin: number;
    deliveryDaysMax: number;
  };
  originalEntryDate: string;
  deadlineDate: string;
  priority: "urgent" | "normal";
  customerNotes: string;
  cleanDescriptionText: string;
  stageKey: ProductionStageKey;
  status: string;
}

export function parseOdooTaskIntoOrderPayload(
  task: OdooTaskRecord,
  columns?: ReadonlyArray<ProductionStageColumnDef>
): ParsedOdooTaskOrderPayload {
  const stageKey = mapOdooStageToProductionStage(task.stageId, task.stageName, columns);
  const cleanDesc = stripHtmlToCleanText(task.descriptionHtml);
  const fullBlob = `${task.name} ${task.tagNames.join(" ")} ${cleanDesc}`;
  const low = fullBlob
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();

  // Quantidade (busca primeiro nas tags e depois na descrição, exigindo limite de palavra antes do número para não casar "t20x")
  let quantity = 1;
  const tagText = task.tagNames.join(" | ");
  const qtyMatch =
    tagText.match(/(?:^|[\s|[(*])(\d{1,2})\s*(?:un\b|und\b|unid\b|unidades?\b|x\b)/i) ||
    fullBlob.match(/(?:^|[\s|[(*])(\d{1,2})\s*(?:unid(?:ades?)?\b|und\b|x\s+(?:froltal|frontal|gabinete|totem))/i);
  if (qtyMatch) {
    const parsed = Number.parseInt(qtyMatch[1], 10);
    if (parsed >= 1 && parsed <= 50) quantity = parsed;
  }

  // Modelo do Gabinete
  let cabinetName = "Gabinete de Parede";
  if (low.includes("balc") || low.includes("mesa")) {
    cabinetName = "Gabinete de Balcão";
  } else if (
    low.includes("+ base") ||
    low.includes("+base") ||
    low.includes("c/base") ||
    low.includes("suporte de apoio") ||
    low.includes("suporte apoio") ||
    low.includes("piso") ||
    low.includes("pedestal")
  ) {
    cabinetName = "Gabinete de Piso";
  }

  // Cor
  let colorName = "Branco TX";
  if (
    low.includes("black white") ||
    low.includes("black & white") ||
    low.includes("bicolor") ||
    low.includes("bleck")
  ) {
    colorName = "Black & White (Bicolor)";
  } else if (
    low.includes("cor preto") ||
    low.includes("gabinete preto") ||
    low.includes("preto") ||
    low.includes("preta")
  ) {
    colorName = "Preto Fosco";
  }

  // Kit vs Só Gabinete (evita falso positivo em URLs do Mercado Livre contendo palavra "computador")
  const tagAndNameLow = `${task.name} ${task.tagNames.join(" ")}`
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
  const isKit =
    !low.includes("so gabinete") &&
    (low.includes("totem completo") ||
      low.includes("hardware completo") ||
      low.includes("impressora inclusa") ||
      low.includes("kit de montagem") ||
      tagAndNameLow.includes("computador") ||
      low.includes("incluso impressora"));
  const hasMonitorInKit = isKit && !low.includes("sem monitor");
  const hasPrinterInKit = isKit && !low.includes("sem impressora");

  // Monitor / Tela (marcas específicas antes de polegadas genéricas)
  let monitorName = "Tela a Confirmar";
  if (low.includes("uperfect")) monitorName = 'UPERFECT 24,5" Touch';
  else if (low.includes("aitek 27") || low.includes("aytek 27")) monitorName = 'Aytek 27"';
  else if (low.includes("dell")) {
    monitorName = 'Dell 24" (P2424HT)';
  } else if (low.includes("sigma") && (low.includes("24") || low.includes("241"))) {
    monitorName = 'Aitek Sigma 24"';
  } else if (low.includes("sigma") && low.includes("19")) {
    monitorName = 'Aytek Sigma 19"';
  } else if (low.includes("aitek 24") || low.includes("t5224")) {
    monitorName = 'Aitek 24" (All-in-One)';
  } else if (low.includes("k-mex") || low.includes("kmex") || low.includes("lp22s2") || low.includes("p22s2")) {
    monitorName = 'K-Mex 21,5" (LP22S2)';
  } else if (low.includes("grasep")) {
    monitorName = 'Grasep 21,5" All-in-One';
  } else if (low.includes("philips")) {
    monitorName = low.includes("24m2n32") ? 'Philips 24" (24M2N32)' : 'Philips 23,8"';
  } else if (low.includes("222b9")) {
    monitorName = 'Philips 21,5" (222B9)';
  } else if (low.includes("23.8") || low.includes("23,8")) {
    monitorName = 'Aitek 24" (All-in-One)';
  } else if (low.includes("21,5") || low.includes("21.5")) {
    monitorName = 'Tela 21,5"';
  }

  // Impressora
  let printerName = "Sem Impressora";
  if (low.includes("sem espaco pinpad e impressora") || low.includes("sem impressora")) {
    printerName = "Sem Impressora (Liso)";
  } else if (low.includes("elgin") && low.includes("i9")) {
    printerName = "Elgin i9";
  } else if (low.includes("epson") || low.includes("tmt-20") || low.includes("tmt20") || low.includes("tm-t20") || low.includes("t20")) {
    printerName = "Epson TM-T20X";
  } else if (low.includes("tomate") || low.includes("mdk-082") || low.includes("mdk-080")) {
    printerName = "Tomate MDK-082";
  } else if (low.includes("laranja") || low.includes("vt-8360")) {
    printerName = "Impressora Laranja (VT-8360)";
  } else if (low.includes("tectoy") || low.includes("q4")) {
    printerName = "Tectoy Q4";
  } else if (low.includes("control id")) {
    printerName = "Control iD";
  } else if (isKit) {
    printerName = "Impressora do Kit";
  }

  // Leitor / Acessórios
  let readerName = "Sem leitor / Padrão";
  if (low.includes("bematech")) readerName = "Leitor Bematech";
  else if (low.includes("com leitor") || low.includes("espaco p/leitor") || low.includes("espaco para leitor")) {
    readerName = "Com Espaço p/ Leitor";
  } else if (low.includes("camera") || low.includes("brio 100") || low.includes("c920")) {
    readerName = "Com Espaço p/ Câmera";
  } else if (low.includes("teclado e mouse")) {
    readerName = "Espaço Teclado & Mouse";
  } else if (low.includes("sem espaco pinpad")) {
    readerName = "Sem Pinpad";
  } else if (low.includes("pos na lateral")) {
    readerName = "POS na Lateral";
  }

  // Frete (usa \b para nunca confundir "espaco" com "pac")
  let shippingMethod = {
    id: "correios_sedex",
    name: "SEDEX Contrato AG (Correios)",
    carrier: "Correios",
    priceCents: 0,
    deliveryDaysMin: 1,
    deliveryDaysMax: 3,
  };
  if (low.includes("retirada")) {
    shippingMethod = {
      id: "retirada_fabrica",
      name: "Retirada na Fábrica",
      carrier: "X-Point Engenharia (SP)",
      priceCents: 0,
      deliveryDaysMin: 5,
      deliveryDaysMax: 8,
    };
  } else if (/\bpac\b/.test(low)) {
    shippingMethod = {
      id: "correios_pac",
      name: "PAC Contrato AG (Correios)",
      carrier: "Correios",
      priceCents: 0,
      deliveryDaysMin: 5,
      deliveryDaysMax: 9,
    };
  } else if (/\bsedex\b/.test(low)) {
    shippingMethod = {
      id: "correios_sedex",
      name: "SEDEX Contrato AG (Correios)",
      carrier: "Correios",
      priceCents: 0,
      deliveryDaysMin: 1,
      deliveryDaysMax: 3,
    };
  } else if (low.includes("rodonaves") || low.includes("jadlog") || low.includes("transportadora")) {
    shippingMethod = {
      id: "transportadora_rodoviaria",
      name: "Transportadora Rodoviária",
      carrier: "Transportadora",
      priceCents: 0,
      deliveryDaysMin: 3,
      deliveryDaysMax: 7,
    };
  }

  const originalEntryDate = extractEntryDateFromTask(task);
  const deadlineDate =
    task.dateDeadline && /^\d{4}-\d{2}-\d{2}/.test(task.dateDeadline)
      ? task.dateDeadline.slice(0, 10)
      : addBusinessDaysYmd(originalEntryDate, 5);

  const isUrgent =
    task.priority === "1" ||
    low.includes("frontal errada") ||
    low.includes("atrasad") ||
    low.includes("diferente!") ||
    low.includes("ate hoje");

  const mappedStatus =
    stageKey === "in_production"
      ? "in_production"
      : stageKey === "ready_collection" || stageKey === "ready_pickup"
      ? "ready"
      : stageKey === "dispatched"
      ? "shipped"
      : "paid";

  const tagsInline = task.tagNames.length > 0 ? task.tagNames.join(" • ") : "Sem etiquetas";
  const customerNotes = `[Odoo #${task.id} • ${task.stageName || stageKey}] ${tagsInline}${
    cleanDesc ? `\n${cleanDesc}` : ""
  }`.slice(0, 1800);

  // Refina leitura combinada de Leitor + Câmera sem perda quando ambos estão nas etiquetas/descrição
  const strippedNegatives = low
    .replace(/\bsem\s+(?:espaco\s+(?:para|p\/)\s+)?(?:leitor|pinpad|camera|impressora)\b/gi, " ")
    .replace(/\bs\/\s*(?:leitor|camera|impressora)\b/gi, " ");
  const hasReader =
    /\b(?:com\s+leitor|espaco\s*p\/?\s*leitor|p\/\s*leitor|leitor\s+(?:bematech|gebon|elgin|2d|qr|cod)|leitor:\s*incluso|\[.\]\s*leitor)\b/i.test(
      strippedNegatives
    ) || /\bleitor\b/i.test(strippedNegatives);
  const hasCamera =
    /\b(?:com\s+camera|para\s+camera|espaco\s*(?:para|p\/)?\s*camera|camera\s+embutida|logitech\s+brio|brio\s*100|camera:\s*inclus|\[.\]\s*camera|webcam)\b/i.test(
      strippedNegatives
    );

  const readerDetail = /leitor\s+bematech/i.test(strippedNegatives)
    ? "Espaço Leitor Bematech"
    : /leitor\s+gebon/i.test(strippedNegatives)
    ? "Leitor Gebon"
    : /espaco\s*p\/?\s*leitor/i.test(strippedNegatives)
    ? "Espaço p/ Leitor"
    : hasReader
    ? "Com Leitor"
    : "";

  const cameraDetail = /logitech\s+brio/i.test(strippedNegatives)
    ? /embutid/i.test(strippedNegatives)
      ? "Câmera Embutida (Brio 100)"
      : "Câmera Logitech Brio 100"
    : /camera\s+embutid|para\s+camera\s+embutid/i.test(strippedNegatives)
    ? "Câmera Embutida"
    : hasCamera
    ? "Com Câmera"
    : "";

  const combinedAccessories = [readerDetail, cameraDetail].filter(Boolean);
  if (combinedAccessories.length > 0) {
    readerName = combinedAccessories.join(" + ");
  }

  return {
    orderNumber: `TOT-2026-OD${task.id}`,
    customerName: task.name.slice(0, 128),
    quantity,
    cabinetName,
    colorName,
    monitorName,
    printerName,
    readerName,
    hasReader,
    hasCamera,
    odooTagNames: Array.isArray(task.tagNames) ? task.tagNames : [],
    isKit,
    hasMonitorInKit,
    hasPrinterInKit,
    shippingMethod,
    originalEntryDate,
    deadlineDate,
    priority: isUrgent ? "urgent" : "normal",
    customerNotes,
    cleanDescriptionText: cleanDesc,
    stageKey,
    status: mappedStatus,
  };
}

function escapeHtmlBasic(str: string): string {
  return String(str || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export function buildOdooTaskCreatePayloadFromOrder(params: {
  order: any;
  targetStageKey: ProductionStageKey;
  columns?: ReadonlyArray<ProductionStageColumnDef>;
  sequence?: number;
}): {
  name: string;
  stage_id: number;
  sequence: number;
  priority: "0" | "1";
  description: string;
  date_deadline?: string;
  tagNames: string[];
} {
  const { order, targetStageKey, columns, sequence = 0 } = params;
  const stageId = resolveOdooStageIdForProductionStage(targetStageKey, columns);

  let parsedAddr: Record<string, any> = {};
  try {
    parsedAddr =
      order?.delivery_address && typeof order.delivery_address === "object"
        ? order.delivery_address
        : order?.delivery_address_json
        ? JSON.parse(String(order.delivery_address_json))
        : {};
  } catch {}

  const exec = parsedAddr?.executionOrder || {};
  const items: any[] = Array.isArray(order?.items) ? order.items : [];
  const totalQty = items.reduce((acc, it) => acc + Math.max(1, Number(it?.quantity) || 1), 0) || 1;
  const customerName = String(order?.customer_name || "Cliente Site").trim();
  const orderNumber = String(order?.order_number || order?.$id || "").trim();
  const ship = order?.shipping_method || parsedAddr?.shippingMethod || null;

  const isUrgent =
    exec?.priority === "urgent" ||
    exec?.trelloCard?.priority === "urgent" ||
    totalQty >= 2;

  const isManualWorkshopCard =
    parsedAddr?.manualImportSource === "manual_production_ui" ||
    orderNumber.startsWith("MAN-");
  const qtyPrefix = totalQty > 1 ? `[${totalQty}x] ` : "";
  const title = isManualWorkshopCard
    ? `${qtyPrefix}${customerName}`.slice(0, 180)
    : `${qtyPrefix}${customerName} (${orderNumber})`.slice(0, 180);

  const itemLines = items.map((it, idx) => {
    const qty = Math.max(1, Number(it?.quantity) || 1);
    const mon = it?.monitor_name || "Não informado";
    const prt = it?.printer_name || "Não informado";
    const rdr = it?.reader_name || "Padrão";
    return `<li><strong>Item ${idx + 1} (${qty}x):</strong> ${escapeHtmlBasic(it?.cabinet_name)} • Cor: ${escapeHtmlBasic(it?.color_name)}<br/>Tela: ${escapeHtmlBasic(mon)} | Impressora: ${escapeHtmlBasic(prt)} | Leitor/Acess.: ${escapeHtmlBasic(rdr)}</li>`;
  });

  const addrParts = [
    parsedAddr?.street,
    parsedAddr?.number ? `nº ${parsedAddr.number}` : "",
    parsedAddr?.complement ? `(${parsedAddr.complement})` : "",
    parsedAddr?.neighborhood,
    parsedAddr?.city && parsedAddr?.state ? `${parsedAddr.city}/${parsedAddr.state}` : "",
    parsedAddr?.cep ? `CEP ${parsedAddr.cep}` : "",
  ]
    .filter(Boolean)
    .join(" — ");

  const deadlineDate =
    typeof exec?.deadlineDate === "string" && /^\d{4}-\d{2}-\d{2}/.test(exec.deadlineDate)
      ? exec.deadlineDate.slice(0, 10)
      : typeof exec?.trelloCard?.dueDate === "string" && /^\d{4}-\d{2}-\d{2}/.test(exec.trelloCard.dueDate)
      ? exec.trelloCard.dueDate.slice(0, 10)
      : addBusinessDaysYmd(new Date().toISOString().slice(0, 10), 5);

  const richOdooHtml = typeof exec?.odooDescriptionHtml === "string" ? exec.odooDescriptionHtml.trim() : "";

  const description =
    richOdooHtml ||
    [
      `<p><strong>Pedido Totem Pro:</strong> #${escapeHtmlBasic(orderNumber)}</p>`,
      `<p><strong>Cliente:</strong> ${escapeHtmlBasic(customerName)}</p>`,
      ship?.name ? `<p><strong>Envio:</strong> ${escapeHtmlBasic(ship.name)}</p>` : "",
      addrParts ? `<p><strong>Endereço:</strong> ${escapeHtmlBasic(addrParts)}</p>` : "",
      parsedAddr?.customerNotes
        ? `<p><strong>Observações do Cliente:</strong> ${escapeHtmlBasic(parsedAddr.customerNotes)}</p>`
        : "",
      itemLines.length > 0 ? `<ul>${itemLines.join("")}</ul>` : "",
    ]
      .filter(Boolean)
      .join("");

  const tagSet = new Set<string>();
  if (Array.isArray(exec?.odooTagNames)) {
    for (const t of exec.odooTagNames) {
      const clean = String(t || "").trim();
      if (clean) tagSet.add(clean);
    }
  } else {
    const now = new Date();
    const dm = `${String(now.getDate()).padStart(2, "0")}/${String(now.getMonth() + 1).padStart(2, "0")}`;
    tagSet.add(dm);
    if (totalQty >= 2) tagSet.add(`${totalQty} UNIDADES!`);
    const readerJoin = items.map((it) => String(it?.reader_name || "").toLowerCase()).join(" ");
    if (readerJoin.includes("leitor") && !readerJoin.includes("sem leitor")) tagSet.add("COM LEITOR");
    if (readerJoin.includes("camera") || readerJoin.includes("câmera")) tagSet.add("com camera");
    if (/sedex/i.test(String(ship?.name || ""))) tagSet.add("ENVIO SEDEX");
    else if (/pac/i.test(String(ship?.name || ""))) tagSet.add("CORREIO PAC");
    else if (/retirada/i.test(String(ship?.name || ""))) tagSet.add("RETIRADA NO LOCAL");
  }

  return {
    name: title,
    stage_id: stageId,
    sequence: Math.max(0, Math.round(sequence)),
    priority: isUrgent ? "1" : "0",
    description,
    date_deadline: deadlineDate,
    tagNames: Array.from(tagSet),
  };
}
