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
  monitorRemoved: boolean;
  monitorCustom: boolean;
  cutoutSummary: string;
  printerLabel: string;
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

function resolveShortCabinetType(cabinetName?: string | null): string {
  const low = String(cabinetName || "").toLowerCase();
  if (low.includes("balc") || low.includes("mesa")) return "Balcão / Mesa";
  if (low.includes("parede")) return "Parede";
  return "Piso (Pedestal)";
}

/**
 * Retorna a imagem WebP local homologada conforme modelo do gabinete e cor escolhida.
 */
export function resolveLocalCabinetFallbackImageUrl(
  cabinetName?: string | null,
  colorName?: string | null
): string {
  const nameLower = String(cabinetName || "").toLowerCase();
  const swatch = extractColorSwatch(colorName);
  const isBlack = swatch.primaryHex === "#18181b" && !swatch.isDual;

  if (nameLower.includes("balc") || nameLower.includes("mesa")) {
    return isBlack
      ? "/images/totems/countertop/countertop-black-13.webp"
      : "/images/totems/countertop/countertop-white-1.webp";
  }

  if (nameLower.includes("parede")) {
    if (swatch.isDual) return "/images/totems/wall/wall-black-white-39.webp";
    return isBlack
      ? "/images/totems/wall/wall-black-18.webp"
      : "/images/totems/wall/wall-white-1.webp";
  }

  if (swatch.isDual) return "/images/totems/led/led-black-white-8.webp";
  return isBlack
    ? "/images/totems/floor/floor-black-31.webp"
    : "/images/totems/floor/floor-white-1.webp";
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
 * Resolve a foto real do gabinete considerando ficha salva, catálogo dinâmico e imagens locais WebP homologadas.
 */
export function resolveCabinetImageUrl(
  item: any,
  sheet?: any,
  catalogModels?: any[]
): string {
  const sheetImages = sheet?.dimensionsMm?.images;
  if (Array.isArray(sheetImages) && sheetImages.length > 0) {
    const valid = sheetImages.find(
      (u: unknown) =>
        typeof u === "string" &&
        (u.startsWith("http") || u.startsWith("/")) &&
        !u.toLowerCase().endsWith(".svg")
    );
    if (valid) return valid;
  }

  const nameLower = String(item?.cabinet_name || "").toLowerCase();
  const swatch = extractColorSwatch(item?.color_name);
  const isBlack = swatch.primaryHex === "#18181b" && !swatch.isDual;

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
          const colorHit = imgs.find((u: string) => {
            const uLow = String(u || "").toLowerCase();
            if (swatch.isDual) return uLow.includes("black-white") || uLow.includes("bicolor");
            return isBlack ? uLow.includes("preto") || uLow.includes("black") : uLow.includes("branco") || uLow.includes("white");
          });
          if (colorHit && !colorHit.endsWith(".svg")) return colorHit;
          const firstNonSvg = imgs.find((u: string) => typeof u === "string" && !u.endsWith(".svg"));
          if (firstNonSvg) return firstNonSvg;
        }
      } catch {
        // Segue para fallback estático
      }
      if (matched.main_image && !String(matched.main_image).endsWith(".svg")) {
        return matched.main_image;
      }
      if (matched.mainImage && !String(matched.mainImage).endsWith(".svg")) {
        return matched.mainImage;
      }
    }
  }

  return resolveLocalCabinetFallbackImageUrl(item?.cabinet_name, item?.color_name);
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

  if (Array.isArray(addr?.executionOrder?.attachments)) {
    for (const att of addr.executionOrder.attachments) {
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
      monitorRemoved,
      monitorCustom,
      cutoutSummary: cutoutText,
      printerLabel,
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

  return {
    totalUnits,
    isMultiUnit: totalUnits > 1,
    primaryImageUrl,
    deliveryType,
    deliveryLabel,
    itemsSummary,
    hasAnyAlert,
    customerNotes,
    attachmentCount: attachmentsPreview.length,
    attachmentsPreview,
  };
}
