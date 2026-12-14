import { resolveKitEquipmentSummary } from "@/modules/catalog/kitDefaults";

export interface ColorSwatchSpec {
  label: string;
  isDual: boolean;
  primaryHex: string;
  secondaryHex?: string;
}

export interface ProductionItemVisualSummary {
  cabinetName: string;
  cabinetShortLabel: string;
  quantity: number;
  imageUrl: string;
  color: ColorSwatchSpec;
  kitModeLabel: string;
  monitorLabel: string;
  monitorShortLabel: string;
  monitorRemoved: boolean;
  monitorCustom: boolean;
  cutoutSummary: string;
  printerLabel: string;
  printerShortLabel: string;
  printerRemoved: boolean;
  printerCustom: boolean;
  readerOrPinpadLabel: string;
  hasAssembly: boolean;
  itemNote: string;
  isOutOfStandard: boolean;
}

export interface ProductionAttachmentPreview {
  url: string;
  caption: string;
  type: "image" | "video" | "document";
}

export interface ProductionCutFilePreview {
  id: string;
  fileName: string;
  extension: string;
  sizeBytes?: number;
  url: string;
  downloadUrl: string;
  caption?: string;
  uploadedBy?: string;
  createdAt?: string;
}

export interface ProductionOdooAttachmentPreview {
  id: number;
  fileName: string;
  mimeType: string;
  fileSize: number;
  isImage: boolean;
  url: string;
  downloadUrl: string;
}

export interface ProductionOrderVisualSummary {
  totalUnits: number;
  isMultiUnit: boolean;
  primaryImageUrl: string;
  deliveryType: "pickup" | "correios" | "carrier";
  deliveryLabel: string;
  itemsSummary: ProductionItemVisualSummary[];
  hasAnyAlert: boolean;
  customerNotes: string;
  attachmentCount: number;
  attachmentsPreview: ProductionAttachmentPreview[];
  cutFileCount: number;
  cutFilesPreview: ProductionCutFilePreview[];
  hasReader: boolean;
  readerBadge: string;
  hasCamera: boolean;
  cameraBadge: string;
  odooTags: string[];
  rawOdooTags: string[];
  odooDescriptionHtml: string;
  odooAttachments: ProductionOdooAttachmentPreview[];
}

export function cleanDisplayLabel(text?: string | null): string {
  if (!text) return "";
  return String(text)
    .replace(/\(\s*MaDeFibra\s*BP\s*\)/gi, "")
    .replace(/\bMaDeFibra\s*BP\b/gi, "")
    .replace(/\(\s*[+-]?\s*R\$\s*[\d.,]+\s*\)/gi, "")
    .replace(/[+-]?\s*R\$\s*[\d.,]+/gi, "")
    .replace(/\s{2,}/g, " ")
    .trim();
}

/**
 * Converte a string da cor escolhida pelo cliente em swatch visual fiel (Branco, Preto, Bicolor ou Especial).
 */
export function extractColorSwatch(colorName?: string | null): ColorSwatchSpec {
  const clean = cleanDisplayLabel(colorName) || "Cor Padrão";
  const low = clean.toLowerCase();

  if (
    low.includes("bicolor") ||
    low.includes("black & white") ||
    low.includes("black and white") ||
    (low.includes("preto") && low.includes("branco"))
  ) {
    return {
      label: clean,
      isDual: true,
      primaryHex: "#18181b",
      secondaryHex: "#f8fafc",
    };
  }

  if (low.includes("preto") || low.includes("black") || low.includes("grafite")) {
    return {
      label: clean,
      isDual: false,
      primaryHex: "#18181b",
    };
  }

  if (low.includes("branco") || low.includes("white") || low.includes("neve")) {
    return {
      label: clean,
      isDual: false,
      primaryHex: "#f8fafc",
    };
  }

  if (low.includes("madeira") || low.includes("freijó") || low.includes("carvalho") || low.includes("amadeir")) {
    return {
      label: clean,
      isDual: false,
      primaryHex: "#b45309",
    };
  }

  return {
    label: clean,
    isDual: false,
    primaryHex: "#6366f1",
  };
}

/**
 * Retorna true quando a cor é um dos padrões visuais já identificáveis pela própria foto
 * do totem no card (Branco, Preto ou Black & White / Bicolor).
 */
export function isStandardVisualColor(colorName?: string | null): boolean {
  const clean = cleanDisplayLabel(colorName)
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .trim();
  if (!clean) return true;
  if (clean === "cor padrao" || clean === "a confirmar") return true;

  const isCustomWord =
    clean.includes("amadeir") ||
    clean.includes("madeira") ||
    clean.includes("freijo") ||
    clean.includes("carvalho") ||
    clean.includes("especial") ||
    clean.includes("personaliz") ||
    clean.includes("azul") ||
    clean.includes("verde") ||
    clean.includes("vermelh") ||
    clean.includes("cinza");
  if (isCustomWord) return false;

  return (
    clean.includes("branco") ||
    clean.includes("white") ||
    clean.includes("preto") ||
    clean.includes("black") ||
    clean.includes("bicolor") ||
    clean.includes("blockwhite") ||
    clean.includes("block white")
  );
}

function resolveShortCabinetType(cabinetName?: string | null): string {
  const low = String(cabinetName || "").toLowerCase();
  if (low.includes("balc") || low.includes("mesa")) return "Balcão / Mesa";
  if (low.includes("parede")) return "Parede";
  return "Piso (Pedestal)";
}

/**
 * Retorna a imagem WebP local homologada conforme os 9 pares reais:
 * Modelo (Parede, Balcão, Piso) × Cor (Branco, Preto, Black & White).
 */
export function resolveLocalCabinetFallbackImageUrl(
  cabinetName?: string | null,
  colorName?: string | null
): string {
  const nameLower = String(cabinetName || "").toLowerCase();
  const swatch = extractColorSwatch(colorName);
  const isBlack = swatch.primaryHex === "#18181b" && !swatch.isDual;

  if (nameLower.includes("balc") || nameLower.includes("mesa")) {
    if (swatch.isDual) return "/images/totems/countertop/balcao-black-white-1.webp";
    return isBlack
      ? "/images/totems/countertop/balcao-preto-10.webp"
      : "/images/totems/countertop/balcao-branco-4.webp";
  }

  if (nameLower.includes("parede")) {
    if (swatch.isDual) return "/images/totems/wall/wall-black-white-42.webp";
    return isBlack
      ? "/images/totems/wall/parede-preto-1.webp"
      : "/images/totems/wall/wall-white-1.webp";
  }

  if (swatch.isDual) return "/images/totems/led/led-black-white-8.webp";
  return isBlack
    ? "/images/totems/floor/floor-black-31.webp"
    : "/images/totems/floor/base-branco-20.webp";
}

function urlMatchesTargetColor(url: unknown, swatch: ColorSwatchSpec): boolean {
  if (typeof url !== "string") return false;
  const trimmed = url.trim();
  // Prefere ativos locais homologados (/images/totems/...) evitando URLs externas legadas
  if (!trimmed.startsWith("/")) return false;
  const low = trimmed.toLowerCase();
  if (low.endsWith(".svg")) return false;

  const hasDualToken =
    low.includes("black-white") ||
    low.includes("black_white") ||
    low.includes("bicolor") ||
    (low.includes("preto") && low.includes("branco"));
  const hasBlackToken = low.includes("preto") || low.includes("black");
  const hasWhiteToken = low.includes("branco") || low.includes("white");

  if (swatch.isDual) return hasDualToken;
  const isBlack = swatch.primaryHex === "#18181b";
  if (isBlack) return hasBlackToken && !hasDualToken && !hasWhiteToken;
  if (swatch.primaryHex === "#f8fafc") return hasWhiteToken && !hasDualToken && !hasBlackToken;
  return false;
}

function urlMatchesTargetCabinet(url: string, cabinetNameLower: string): boolean {
  const low = url.toLowerCase();
  if (cabinetNameLower.includes("balc") || cabinetNameLower.includes("mesa")) {
    return low.includes("balc") || low.includes("countertop");
  }
  if (cabinetNameLower.includes("parede")) {
    return low.includes("parede") || low.includes("wall");
  }
  return low.includes("piso") || low.includes("base") || low.includes("floor") || low.includes("led");
}

/**
 * Handler reutilizável de fallback visual caso uma URL remota antiga falhe no carregamento.
 */
export function handleCabinetImageError(
  event: { currentTarget: HTMLImageElement },
  cabinetName?: string | null,
  colorName?: string | null
): void {
  const img = event.currentTarget;
  if (!img || img.dataset.fallbackApplied === "1") return;
  img.dataset.fallbackApplied = "1";
  img.src = resolveLocalCabinetFallbackImageUrl(cabinetName, colorName);
}

/**
 * Resolve a foto real do gabinete respeitando obrigatoriamente o par Modelo × Cor
 * (Parede, Balcão, Piso × Branco, Preto, Black & White).
 */
export function resolveCabinetImageUrl(
  item: any,
  sheet?: any,
  catalogModels?: any[]
): string {
  const nameLower = String(item?.cabinet_name || "").toLowerCase();
  const swatch = extractColorSwatch(item?.color_name);

  const sheetImages = sheet?.dimensionsMm?.images;
  if (Array.isArray(sheetImages) && sheetImages.length > 0) {
    const exactSheet = sheetImages.find(
      (u: unknown) =>
        urlMatchesTargetColor(u, swatch) && urlMatchesTargetCabinet(String(u), nameLower)
    );
    if (exactSheet) return exactSheet;
  }

  if (Array.isArray(catalogModels) && catalogModels.length > 0) {
    const matched = catalogModels.find((m: any) => {
      const mName = String(m?.name || "").toLowerCase();
      return (
        mName === nameLower ||
        (nameLower.includes("balc") && (mName.includes("balc") || mName.includes("mesa"))) ||
        (nameLower.includes("parede") && mName.includes("parede")) ||
        (nameLower.includes("piso") && mName.includes("piso"))
      );
    });
    if (matched) {
      try {
        const dims =
          typeof matched.dimensions_json === "string"
            ? JSON.parse(matched.dimensions_json)
            : matched.dimensions;
        const imgs = Array.isArray(dims?.images) ? dims.images : matched.images;
        if (Array.isArray(imgs) && imgs.length > 0) {
          const colorHit = imgs.find(
            (u: unknown) =>
              urlMatchesTargetColor(u, swatch) && urlMatchesTargetCabinet(String(u), nameLower)
          );
          if (colorHit) return String(colorHit);
        }
      } catch {
        // Segue para fallback estático homologado por cor e modelo
      }
      if (
        matched.main_image &&
        urlMatchesTargetColor(matched.main_image, swatch) &&
        urlMatchesTargetCabinet(String(matched.main_image), nameLower)
      ) {
        return matched.main_image;
      }
      if (
        matched.mainImage &&
        urlMatchesTargetColor(matched.mainImage, swatch) &&
        urlMatchesTargetCabinet(String(matched.mainImage), nameLower)
      ) {
        return matched.mainImage;
      }
    }
  }

  return resolveLocalCabinetFallbackImageUrl(item?.cabinet_name, item?.color_name);
}

function compactMonitorShort(monitorLabel: string, rawMonitor?: string | null): string {
  const source = cleanDisplayLabel(monitorLabel || rawMonitor || "");
  if (!source) return "";
  const low = source.toLowerCase();
  if (low.includes("não enviar monitor") || low === "nenhum / sem tela") {
    return "S/ Tela";
  }

  const cutMatch = source.match(/Corte\s+p\/\s+([^)]+)/i);
  let target = cutMatch?.[1]?.trim() || source;

  target = target
    .replace(/^SEM TELA NO KIT\s*/i, "")
    .replace(/^Kit de Montagem\s*[—-]\s*/i, "")
    .replace(/^Totem Completo(?:\s+de\s+Balc[ãa]o)?\s*/i, "")
    .replace(/^Hardware Completo\s*[—-]?\s*/i, "")
    .replace(/^Monitor\s+/i, "")
    .replace(/Computador All-in-One\s*/gi, "")
    .replace(/\bAll-in-One\b\s*/gi, "")
    .replace(/\bAIO\b\s*/gi, "")
    .replace(/\((?:[^)]*)\)/g, "")
    .replace(/\bTela\s+(?=[A-Z][a-zA-Z0-9-]*)/g, "")
    .replace(/Touch\s+Core\s+i[357].*$/i, "")
    .replace(/D-AI25T/gi, "")
    .replace(/\s*[•—-]\s*Tela diferente/gi, " (Tela dif.)")
    .replace(/Gabinete Diferente\s*[—-]?\s*A confirmar(?:\s*tela)?/i, "Tela a conf.")
    .replace(/\bTouch\s+Incluso\b/gi, "")
    .replace(/\bIncluso\b/gi, "")
    .replace(/\bMOLDURA TOUCH\s+([\d.,"]+)\s+MOLDURA TOUCH.*/i, "Moldura $1")
    .replace(/TV\s+Samsung\s+32["']?\s*\+\s*Moldura\s+Xintai.*/i, 'TV 32" + Xintai')
    .replace(/\s{2,}/g, " ")
    .trim();

  if (!target || target === '21,5"' || target === '21.5"') {
    const inch = source.match(/(\d{2}(?:[.,]\d)?["']?)/)?.[1];
    return inch ? `Tela ${inch}` : "Tela Kit";
  }
  if (/^A confirmar\b/i.test(target)) return "Tela a conf.";
  return target.length > 24 ? `${target.slice(0, 22).trim()}…` : target;
}

function compactPrinterShort(printerLabel: string, rawPrinter?: string | null): string {
  const source = cleanDisplayLabel(printerLabel || rawPrinter || "");
  if (!source) return "";
  const low = source.toLowerCase();
  if (
    low === "não informado" ||
    low === "nao informado" ||
    low === "nenhum" ||
    low === "a confirmar (só gabinete)"
  ) {
    return "";
  }
  if (
    low.includes("não inclusa") ||
    low.includes("nao inclusa") ||
    low.includes("sem impressora") ||
    low.includes("sem espaço")
  ) {
    return "S/ Impr.";
  }

  const supMatch = source.match(/(?:Sup\.|Suporte)\s+p\/\s+([^)]+)/i);
  const prefix = supMatch ? "Sup. " : "";
  let target = supMatch?.[1]?.trim() || source;

  target = target
    .replace(/^SEM IMPR\.\s+NO KIT\s*/i, "")
    .replace(/^IMPRESSORA PDV\s*-\s*/i, "")
    .replace(/^Impressora\s+(?=[A-Z])/i, (m) => (target.toLowerCase().includes("laranja") || target.toLowerCase().includes("diferente") ? "Impr. " : ""))
    .replace(/\((?:Inclus[oa]|Suporte|P\/)[^)]*\)/gi, "")
    .replace(/\b80mm\b/gi, "")
    .replace(/\s+-\s+/g, " ")
    .replace(/\s{2,}/g, " ")
    .trim();

  // Padroniza capitalização Epson TM-T20 / T20X
  target = target.replace(/^EPSON\s+/i, "Epson ");
  const out = `${prefix}${target}`.trim();
  return out.length > 22 ? `${out.slice(0, 20).trim()}…` : out;
}

function compactMonitorName(rawMonitor?: string | null, cutoutMonitorName?: string): string {
  if (cutoutMonitorName) return cutoutMonitorName;
  const cleaned = cleanDisplayLabel(rawMonitor)
    .replace(/^Kit de Montagem\s*[—-]\s*/i, "")
    .replace(/Computador All-in-One\s*/i, "AIO ")
    .replace(/\(Fura[çc][ãa]o[^)]*\)/i, "")
    .replace(/\(Inclus[oa] no Kit\)/i, "")
    .trim();
  return cleaned || "Nenhum / Sem Tela";
}

function compactPrinterName(rawPrinter?: string | null, cutoutPrinterName?: string): string {
  if (cutoutPrinterName) return cutoutPrinterName;
  const cleaned = cleanDisplayLabel(rawPrinter)
    .replace(/^IMPRESSORA PDV\s*-\s*/i, "")
    .replace(/\(Inclus[oa] no Kit\)/i, "")
    .replace(/\(Suporte[^)]*\)/i, "")
    .trim();
  return cleaned || "Sem Impressora";
}

/**
 * Extrai um resumo estruturado e legível para exibição imediata ("Zero-Click") nos cards de Produção e Escritório.
 */
export function extractProductionCardSummary(
  order: any,
  catalogModels?: any[]
): ProductionOrderVisualSummary {
  const addr =
    order?.delivery_address && typeof order.delivery_address === "object"
      ? order.delivery_address
      : (() => {
          try {
            return order?.delivery_address_json
              ? JSON.parse(String(order.delivery_address_json))
              : {};
          } catch {
            return {};
          }
        })();

  const sheets: any[] = Array.isArray(order?.manufacturing_sheets)
    ? order.manufacturing_sheets
    : (() => {
        try {
          if (!order?.manufacturing_sheet_json) return [];
          const parsed = JSON.parse(String(order.manufacturing_sheet_json));
          return Array.isArray(parsed) ? parsed : parsed ? [parsed] : [];
        } catch {
          return [];
        }
      })();

  const items = Array.isArray(order?.items) ? order.items : [];
  const totalUnits =
    items.reduce((acc: number, it: any) => acc + Math.max(1, Number(it?.quantity) || 1), 0) || 1;

  const shipping = order?.shipping_method || addr?.shippingMethod || {};
  const shipIdLower = String(shipping?.id || "").toLowerCase();
  const shipNameClean = cleanDisplayLabel(shipping?.name || "");
  const shipLower = shipNameClean.toLowerCase();

  let deliveryType: "pickup" | "correios" | "carrier" = "carrier";
  if (
    shipIdLower.includes("retirada") ||
    shipLower.includes("retirada") ||
    shipLower.includes("fábrica") ||
    shipLower.includes("fabrica") ||
    shipLower.includes("local")
  ) {
    deliveryType = "pickup";
  } else if (shipIdLower.includes("correios") || shipLower.includes("correios") || shipLower.includes("sedex") || shipLower.includes("pac")) {
    deliveryType = "correios";
  }

  const deliveryLabel =
    deliveryType === "pickup"
      ? "RETIRADA NO LOCAL"
      : shipNameClean.split("(")[0].trim() || "Transportadora";

  const customerNotes = cleanDisplayLabel(addr?.customerNotes || "");
  const attachmentsPreview: ProductionAttachmentPreview[] = [];
  const cutFilesMap = new Map<string, ProductionCutFilePreview>();

  const pushCutFileCandidate = (cf: any) => {
    if (!cf || (!cf.url && !cf.downloadUrl && !cf.storageFileId && !cf.localFileName)) return;
    const rawName = String(cf.fileName || cf.caption || "arquivo-corte.dxf");
    const ext =
      String(cf.extension || "").replace(/^\./, "").toUpperCase() ||
      (rawName.includes(".") ? rawName.split(".").pop()?.toUpperCase() || "ARQ" : "ARQ");
    const id = String(cf.id || `${rawName}_${cf.createdAt || ""}`);
    let downloadUrl = String(cf.downloadUrl || "").trim();
    if (!downloadUrl) {
      const qs = new URLSearchParams();
      if (cf.bucketId) qs.set("bucket", String(cf.bucketId));
      if (cf.storageFileId || cf.id) qs.set("fileId", String(cf.storageFileId || cf.id));
      qs.set("name", rawName);
      if (cf.localFileName) qs.set("local", String(cf.localFileName));
      downloadUrl = qs.has("bucket") || qs.has("local")
        ? `/api/production/cut-files/download?${qs.toString()}`
        : String(cf.url || "");
    }
    if (order?.$id && downloadUrl.startsWith("/api/production/cut-files/download") && !downloadUrl.includes("orderId=")) {
      downloadUrl += `&orderId=${encodeURIComponent(String(order.$id))}&orderNumber=${encodeURIComponent(String(order.order_number || ""))}`;
    }
    cutFilesMap.set(id, {
      id,
      fileName: rawName,
      extension: ext,
      sizeBytes: typeof cf.sizeBytes === "number" ? cf.sizeBytes : undefined,
      url: String(cf.url || downloadUrl),
      downloadUrl,
      caption: cf.caption ? String(cf.caption) : undefined,
      uploadedBy: cf.uploadedBy ? String(cf.uploadedBy) : undefined,
      createdAt: cf.createdAt ? String(cf.createdAt) : undefined,
    });
  };

  if (Array.isArray(addr?.executionOrder?.cutFiles)) {
    for (const cf of addr.executionOrder.cutFiles) {
      pushCutFileCandidate(cf);
    }
  }

  if (Array.isArray(addr?.executionOrder?.attachments)) {
    for (const att of addr.executionOrder.attachments) {
      if (att?.category === "cut_file" || att?.type === "cut_file") {
        pushCutFileCandidate(att);
        continue;
      }
      if (att?.url) {
        attachmentsPreview.push({
          url: String(att.url),
          caption: String(att.caption || att.fileName || "Anexo O.S."),
          type: att.type === "video" ? "video" : att.type === "document" ? "document" : "image",
        });
      }
    }
  }

  const itemsSummary: ProductionItemVisualSummary[] = items.map((it: any, idx: number) => {
    const sheet = sheets[idx] || sheets[0] || null;
    const qty = Math.max(1, Number(it?.quantity) || 1);
    const kitSnapshot = Array.isArray(it?.kit_items_snapshot)
      ? it.kit_items_snapshot
      : Array.isArray(sheet?.kitItemsSnapshot)
      ? sheet.kitItemsSnapshot
      : null;

    const resolved = resolveKitEquipmentSummary({
      kitItemsSnapshot: kitSnapshot,
      monitorName: it?.monitor_name,
      printerName: it?.printer_name,
      readerName: it?.reader_name,
    });

    const cutoutText = cleanDisplayLabel(sheet?.screenSpecs?.screenCutoutMm || "");
    const monitorCustom =
      Boolean(sheet?.isCustomMonitor || sheet?.customDimensions || sheet?.isCustomRequest) ||
      /sob medida|custom|outro|especial|tv|samsung|lg|tcl|xintai/i.test(String(it?.monitor_name || "")) ||
      cutoutText.includes("Monitor Inteiro:") ||
      cutoutText.includes("Barras");

    const monitorRemoved = Boolean(resolved.isKit && !resolved.hasMonitorInKit);
    const monitorLabel = monitorRemoved
      ? resolved.cutoutMonitorName
        ? `SEM TELA NO KIT (Corte p/ ${resolved.cutoutMonitorName})`
        : "SEM TELA NO KIT (Não enviar monitor)"
      : compactMonitorName(resolved.monitorDisplay || it?.monitor_name, resolved.cutoutMonitorName);

    const printerRemoved = Boolean(resolved.isKit && !resolved.hasPrinterInKit);
    const printerCustom = /sob medida|custom|outro|especial|tomate|control id|elgin/i.test(
      String(it?.printer_name || "")
    );
    const printerLabel = printerRemoved
      ? resolved.cutoutPrinterName
        ? `SEM IMPR. NO KIT (Sup. p/ ${resolved.cutoutPrinterName})`
        : "SEM IMPRESSORA NO KIT"
      : compactPrinterName(resolved.printerDisplay || it?.printer_name, resolved.cutoutPrinterName);

    const hasAssembly = Boolean(
      sheet?.assemblyService?.includes("Montagem Especializada") ||
        sheet?.includeAssemblyService ||
        it?.include_assembly ||
        String(it?.monitor_name || "").includes("100% Montado")
    );

    const kitModeLabel = hasAssembly
      ? "⚙️ 100% Montado"
      : resolved.isKit
      ? resolved.removedSubItems.length > 0
        ? `Kit Parcial (${resolved.selectedCount}/${resolved.totalCount})`
        : "Kit Completo"
      : "Só Gabinete CNC";

    const rawReader = cleanDisplayLabel(resolved.hasReader ? resolved.readerDisplay : it?.reader_name || "");
    const isNoReader =
      !rawReader ||
      /sem leitor|nenhum|coolers|acessórios do kit/i.test(rawReader);
    const readerOrPinpadLabel = isNoReader
      ? hasAssembly
        ? "Sem leitor • Montado"
        : "Sem leitor / Padrão"
      : rawReader;

    const itemNote = cleanDisplayLabel(
      sheet?.customizationNotes ||
        sheet?.customerNotes ||
        sheet?.customNotes ||
        ""
    );

    if (Array.isArray(sheet?.itemAttachments)) {
      for (const att of sheet.itemAttachments) {
        if (att?.url) {
          attachmentsPreview.push({
            url: String(att.url),
            caption: String(att.caption || att.fileName || "Foto Item"),
            type: att.type === "video" ? "video" : att.type === "document" ? "document" : "image",
          });
        }
      }
    }

    const isOutOfStandard =
      monitorCustom ||
      printerCustom ||
      Boolean(itemNote) ||
      Boolean(customerNotes) ||
      Boolean(String(order?.order_number || "").startsWith("CUST-")) ||
      /sob medida|custom|especial/i.test(String(it?.color_name || ""));

    return {
      cabinetName: cleanDisplayLabel(it?.cabinet_name || "Gabinete Padrão"),
      cabinetShortLabel: resolveShortCabinetType(it?.cabinet_name),
      quantity: qty,
      imageUrl: resolveCabinetImageUrl(it, sheet, catalogModels),
      color: extractColorSwatch(it?.color_name),
      kitModeLabel,
      monitorLabel,
      monitorShortLabel: compactMonitorShort(monitorLabel, it?.monitor_name),
      monitorRemoved,
      monitorCustom,
      cutoutSummary: cutoutText,
      printerLabel,
      printerShortLabel: compactPrinterShort(printerLabel, it?.printer_name),
      printerRemoved,
      printerCustom,
      readerOrPinpadLabel,
      hasAssembly,
      itemNote,
      isOutOfStandard,
    };
  });

  const primaryImageUrl =
    itemsSummary[0]?.imageUrl || "/images/totems/floor/floor-white-1.webp";

  const hasAnyAlert =
    Boolean(customerNotes) ||
    addr?.executionOrder?.priority === "urgent" ||
    itemsSummary.some((it) => it.isOutOfStandard || it.monitorRemoved || it.printerRemoved);

  const cutFilesPreview = Array.from(cutFilesMap.values());

  const execOrder = addr?.executionOrder || {};
  const rawOdooTags: string[] = Array.isArray(execOrder?.odooTagNames)
    ? execOrder.odooTagNames.map((t: any) => cleanDisplayLabel(String(t || ""))).filter(Boolean)
    : [];

  // Concatena fontes técnicas para extrair sinais de Leitor & Câmera mesmo em cards legados ou modificados
  const combinedSignalsRaw = [
    ...rawOdooTags,
    ...items.map((it: any) => String(it?.reader_name || "")),
    ...sheets.map((sh: any) => String(sh?.scannerSpecs || sh?.readerName || "")),
    String(execOrder?.technicalSummary || ""),
    String(customerNotes || ""),
    String(execOrder?.odooDescriptionHtml || execOrder?.technicalHtml || "").replace(/<[^>]+>/g, " "),
  ]
    .filter(Boolean)
    .join(" | ");

  const normalizedSignals = combinedSignalsRaw
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();

  // Remove menções negativas explicitamente ("sem leitor", "sem espaço para camera", "s/ leitor")
  const signalsWithoutNegatives = normalizedSignals
    .replace(/\bsem\s+(?:espaco\s+(?:para|p\/)\s+)?(?:(?:pinpad|impressora)\s+(?:e|ou)\s+)?(?:leitor|camera)\b/gi, " ")
    .replace(/\bsem\s+(?:leitor|camera)\b/gi, " ")
    .replace(/\bs\/\s*(?:leitor|camera)\b/gi, " ");

  const hasReaderSignal =
    /\b(?:com\s+leitor|espaco\s*(?:para|p\/)?\s*leitor|p\/\s*leitor|leitor\s+(?:bematech|gebon|elgin|2d|qr|cod)|leitor:\s*inclus|leitor\s+incluso|\[.\]\s*leitor)\b/i.test(
      signalsWithoutNegatives
    ) ||
    itemsSummary.some((it) => {
      const rl = it.readerOrPinpadLabel.toLowerCase();
      return (
        rl.includes("leitor") &&
        !rl.includes("sem leitor") &&
        !rl.includes("s/ leitor")
      );
    });

  const hasCameraSignal =
    /\b(?:com\s+camera|para\s+camera|espaco\s*(?:para|p\/)?\s*camera|camera\s+embutida|logitech\s+brio|brio\s*100|camera:\s*inclus|camera\s+inclus|\[.\]\s*camera|webcam)\b/i.test(
      signalsWithoutNegatives
    );

  let readerBadge = "";
  if (hasReaderSignal) {
    if (/leitor\s+bematech/i.test(signalsWithoutNegatives)) readerBadge = "com: Leitor Bematech";
    else if (/leitor\s+gebon/i.test(signalsWithoutNegatives)) readerBadge = "com: Leitor Gebon";
    else if (/espaco\s*(?:para|p\/)?\s*leitor/i.test(signalsWithoutNegatives)) readerBadge = "com: Espaço Leitor";
    else readerBadge = "com: Leitor";
  }

  let cameraBadge = "";
  if (hasCameraSignal) {
    if (/logitech\s+brio|brio\s*100/i.test(signalsWithoutNegatives)) {
      cameraBadge = /embutid/i.test(signalsWithoutNegatives)
        ? "com: Câmera Embutida (Brio)"
        : "com: Câmera Logitech Brio";
    } else if (/camera\s+embutid|para\s+camera\s+embutid/i.test(signalsWithoutNegatives)) {
      cameraBadge = "com: Câmera Embutida";
    } else {
      cameraBadge = "com: Câmera";
    }
  }

  const odooTags = rawOdooTags.filter((tag) => {
    const cleanTagNorm = tag
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .trim()
      .toLowerCase()
      .replace(/\.+$/, "");
    if (!cleanTagNorm) return false;
    // Ignora tags puramente de data (ex: "03/12", "11/12.") pois a data já aparece no topo do card
    if (/^\d{1,2}\/\d{1,2}(?:\/\d{2,4})?$/.test(cleanTagNorm)) return false;
    // Ignora redundância pura de quantidade/modo quando já destacados em pílulas principais
    if (/^\d+\s*unidades?!?$/.test(cleanTagNorm)) return false;
    if (/^\(?so\s*gabinete\)?$/.test(cleanTagNorm)) return false;
    if (hasReaderSignal && /^com\s+leitor$/.test(cleanTagNorm)) return false;
    if (hasCameraSignal && /^com\s+camera$/.test(cleanTagNorm)) return false;
    return true;
  });

  const odooAttachments: ProductionOdooAttachmentPreview[] = Array.isArray(execOrder?.odooAttachments)
    ? execOrder.odooAttachments
        .filter((att: any) => att && (att.url || att.id))
        .map((att: any) => {
          const id = Number(att.id || 0);
          const mimeType = String(att.mimeType || att.mimetype || "application/octet-stream");
          const fileName = String(att.fileName || att.name || `anexo-odoo-${id}`);
          const isImage =
            typeof att.isImage === "boolean"
              ? att.isImage
              : (mimeType.startsWith("image/") && !mimeType.includes("svg")) ||
                /\.(png|jpe?g|webp|gif|bmp)$/i.test(fileName);
          const url = String(att.url || (id > 0 ? `/api/production/odoo/image?id=${id}` : ""));
          const downloadUrl = String(
            att.downloadUrl || (id > 0 ? `/api/production/odoo/image?id=${id}&download=1` : url)
          );
          return {
            id,
            fileName,
            mimeType,
            fileSize: Math.max(0, Number(att.fileSize || 0)),
            isImage,
            url,
            downloadUrl,
          };
        })
    : [];

  const odooDescriptionHtml = String(
    execOrder?.odooDescriptionHtml || execOrder?.technicalHtml || ""
  ).trim();

  const totalAttachmentCount = attachmentsPreview.length + odooAttachments.filter((a) => a.isImage).length;

  return {
    totalUnits,
    isMultiUnit: totalUnits > 1,
    primaryImageUrl,
    deliveryType,
    deliveryLabel,
    itemsSummary,
    hasAnyAlert,
    customerNotes,
    attachmentCount: totalAttachmentCount,
    attachmentsPreview,
    cutFileCount: cutFilesPreview.length,
    cutFilesPreview,
    hasReader: hasReaderSignal,
    readerBadge,
    hasCamera: hasCameraSignal,
    cameraBadge,
    odooTags,
    rawOdooTags,
    odooDescriptionHtml,
    odooAttachments,
  };
}
