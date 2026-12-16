import type { CncCutFileTelemetry } from "./cncCutFileAnalyzer";
import type { SanitizedProductionOrder } from "./sanitizeOrderForProduction";
import { extractProductionCardSummary } from "./cabinetVisuals";

export type CutFileHomologationStatus = "homologado" | "teste" | "padrao" | "rascunho";

export interface CutFileOrderUsageEntry {
  orderId: string;
  orderNumber: string;
  customerName: string;
  customerMatchKey: string;
  linkedAt: string;
  linkedBy?: string;
}

export interface CutFileLibraryItem {
  id: string;
  title: string;
  fileName: string;
  extension: string;
  sizeBytes: number;
  mimeType: string;
  bucketId?: string;
  storageFileId?: string;
  localFileName?: string;
  url: string;
  downloadUrl: string;
  sha256?: string;
  homologationStatus: CutFileHomologationStatus;
  revisionCode: string;
  machineProfile: string;
  cabinetName: string;
  colorName: string;
  monitorName: string;
  printerName: string;
  hasReader: boolean;
  hasCamera: boolean;
  tags: string[];
  technicalNotes: string;
  telemetry?: CncCutFileTelemetry | null;
  originCustomerName: string;
  originCustomerRaw: string;
  customerMatchKey: string;
  customerSecondaryKeys: string[];
  originOrderId: string;
  originOrderNumber: string;
  usedInOrders: CutFileOrderUsageEntry[];
  uploadedBy: string;
  createdAt: string;
  updatedAt: string;
}

export interface CustomerIdentityExtracted {
  cleanDisplayName: string;
  primaryMatchKey: string;
  allMatchKeys: string[];
  orderCodePrefix: string | null;
}

export interface CardCutFileSmartSuggestion {
  isRepeatCustomer: boolean;
  previousOrdersCount: number;
  previousOrderNumbers: string[];
  sameCustomerCutFiles: CutFileLibraryItem[];
  compatibleHardwareCutFiles: Array<{
    item: CutFileLibraryItem;
    matchScore: number;
    matchReasons: string[];
  }>;
}

function normalizeAsciiSearchToken(input?: string | null): string {
  return String(input || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/\(\s*copia\s*\)/gi, " ")
    .replace(/\bcopia\b/gi, " ")
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\b(ltda|eireli|me|epp|s\s*a|comercio|industria|servicos)\b/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Extrai a identidade real do cliente removendo códigos variáveis de marketplace/pedido
 * (ex: "II20250604132 - INDEPENDENTE FUTEBOL CLUBE" -> "INDEPENDENTE FUTEBOL CLUBE")
 * para que futuros pedidos do mesmo cliente sejam reconhecidos automaticamente.
 */
export function extractCleanCustomerIdentity(
  rawCustomerName?: string | null
): CustomerIdentityExtracted {
  const raw = String(rawCustomerName || "")
    .replace(/\(\s*c[óo]pia\s*\)/gi, "")
    .trim();

  if (!raw) {
    return {
      cleanDisplayName: "Cliente",
      primaryMatchKey: "",
      allMatchKeys: [],
      orderCodePrefix: null,
    };
  }

  let orderCodePrefix: string | null = null;
  let cleanDisplay = raw;
  const candidateKeys = new Set<string>();

  const dashSplit = raw.match(/^([A-Z0-9#_-]{5,24})\s*[-–—]\s*(.+)$/i);
  if (dashSplit) {
    const prefix = dashSplit[1].trim();
    const suffix = dashSplit[2].trim();
    const prefixHasDigits = /\d{3,}/.test(prefix);
    const prefixIsUpperCode = /^[A-Z0-9]{8,22}$/.test(prefix) && !/\s/.test(prefix);

    if ((prefixHasDigits || prefixIsUpperCode) && suffix.length >= 3) {
      orderCodePrefix = prefix;
      cleanDisplay = suffix;
    }

    const normSuffix = normalizeAsciiSearchToken(suffix);
    if (normSuffix.length >= 4) candidateKeys.add(normSuffix);
    const normPrefix = normalizeAsciiSearchToken(prefix);
    if (!prefixHasDigits && normPrefix.length >= 5) candidateKeys.add(normPrefix);
  }

  const primaryKey = normalizeAsciiSearchToken(cleanDisplay);
  if (primaryKey.length >= 3) {
    candidateKeys.add(primaryKey);
  }
  const fullKey = normalizeAsciiSearchToken(raw);
  if (fullKey.length >= 4 && !orderCodePrefix) {
    candidateKeys.add(fullKey);
  }

  return {
    cleanDisplayName: cleanDisplay || raw,
    primaryMatchKey: primaryKey || fullKey,
    allMatchKeys: Array.from(candidateKeys).filter((k) => k.length >= 3),
    orderCodePrefix,
  };
}

export function isSameCustomerIdentity(
  idA: CustomerIdentityExtracted,
  keysB: string[]
): boolean {
  if (idA.allMatchKeys.length === 0 || keysB.length === 0) return false;
  for (const ka of idA.allMatchKeys) {
    if (ka.length < 4 || ka === "cliente" || ka === "cliente nao informado") continue;
    for (const kb of keysB) {
      if (kb.length < 4 || kb === "cliente" || kb === "cliente nao informado") continue;
      if (ka === kb) return true;
      if (ka.length >= 8 && kb.length >= 8 && (ka.includes(kb) || kb.includes(ka))) {
        return true;
      }
    }
  }
  return false;
}

function normalizeHardwareToken(raw?: string | null): string {
  const s = normalizeAsciiSearchToken(raw);
  if (
    !s ||
    s.includes("confirmar") ||
    s.includes("nenhum") ||
    s.includes("sem impressora") ||
    s.includes("s impr") ||
    s.includes("sem tela")
  ) {
    return "";
  }
  if (s.includes("uperfect")) return "uperfect 24";
  if (s.includes("vt 8360") || s.includes("8360") || s.includes("laranja")) return "vt8360 laranja";
  if (s.includes("tm t20") || s.includes("tmt20") || s.includes("epson")) return "epson t20";
  if (s.includes("elgin") || /\bi9\b/.test(s)) return "elgin i9";
  if (s.includes("tomate") || s.includes("mdk")) return "tomate mdk082";
  if (s.includes("bematech") || s.includes("4200")) return "bematech 4200";
  if (s.includes("aytek 27") || s.includes("aitek 27")) return "aitek 27";
  if (s.includes("sigma")) return "aitek sigma 24";
  if (s.includes("aitek 24") || s.includes("aitek 23")) return "aitek 24";
  if (s.includes("dell") || s.includes("p2422")) return "dell 24";
  if (s.includes("grasep")) return "grasep 21 5";
  if (s.includes("k mex") || s.includes("kmex")) return "kmex 21 5";
  if (s.includes("philips")) return "philips 24";
  if (s.includes("xintai") || s.includes("32")) return "tv 32 xintai";
  return s;
}

/**
 * Cruza um pedido/card com todo o histórico de pedidos e com a Coleção de Arquivos de Corte CNC:
 * 1. Detecta se este cliente já fez pedido(s) anteriormente;
 * 2. Lista arquivos de corte anteriores do MESMO cliente prontos para reuso em 1 clique;
 * 3. Ranqueia arquivos da coleção compatíveis com o mesmo Gabinete + Monitor + Impressora.
 */
export function computeCardCutFileSmartSuggestion(
  order: SanitizedProductionOrder,
  allOrders: SanitizedProductionOrder[],
  libraryItems: CutFileLibraryItem[]
): CardCutFileSmartSuggestion {
  const custId = extractCleanCustomerIdentity(order.customer_name);
  const summary = extractProductionCardSummary(order);
  const firstItem = summary.itemsSummary[0];

  const attachedIds = new Set<string>();
  const attachedShaOrNames = new Set<string>();
  for (const cf of summary.cutFilesPreview) {
    if (cf.id) attachedIds.add(cf.id);
    if (cf.fileName) attachedShaOrNames.add(cf.fileName.toLowerCase());
  }
  const rawExecCuts: any[] = Array.isArray(order.delivery_address?.executionOrder?.cutFiles)
    ? order.delivery_address!.executionOrder!.cutFiles
    : [];
  for (const cf of rawExecCuts) {
    if (cf?.libraryItemId) attachedIds.add(String(cf.libraryItemId));
    if (cf?.storageFileId) attachedIds.add(String(cf.storageFileId));
    if (cf?.sha256) attachedShaOrNames.add(String(cf.sha256));
  }

  const isAlreadyAttachedToThisOrder = (lib: CutFileLibraryItem): boolean => {
    if (attachedIds.has(lib.id)) return true;
    if (lib.storageFileId && attachedIds.has(lib.storageFileId)) return true;
    if (lib.sha256 && attachedShaOrNames.has(lib.sha256)) return true;
    if (attachedShaOrNames.has(lib.fileName.toLowerCase())) return true;
    return false;
  };

  // 1. Outros pedidos anteriores do mesmo cliente
  const previousOrders = allOrders.filter((other) => {
    if (other.$id === order.$id) return false;
    const otherCust = extractCleanCustomerIdentity(other.customer_name);
    return isSameCustomerIdentity(custId, otherCust.allMatchKeys);
  });

  // 2. Arquivos de corte da coleção pertencentes / já usados por este mesmo cliente
  const sameCustomerCutFiles = libraryItems.filter((lib) => {
    if (isAlreadyAttachedToThisOrder(lib)) return false;
    const libKeys = [
      lib.customerMatchKey,
      ...(Array.isArray(lib.customerSecondaryKeys) ? lib.customerSecondaryKeys : []),
      ...(Array.isArray(lib.usedInOrders)
        ? lib.usedInOrders.map((u) => u.customerMatchKey).filter(Boolean)
        : []),
    ].filter(Boolean);
    return isSameCustomerIdentity(custId, libKeys);
  });

  // 3. Arquivos compatíveis por especificações de hardware (Gabinete + Monitor + Impressora)
  const ordCabNorm = normalizeAsciiSearchToken(firstItem?.cabinetName);
  const ordMonNorm = normalizeHardwareToken(firstItem?.monitorShortLabel || firstItem?.monitorLabel);
  const ordPrtNorm = normalizeHardwareToken(firstItem?.printerShortLabel || firstItem?.printerLabel);

  const compatibleHardwareCutFiles: Array<{
    item: CutFileLibraryItem;
    matchScore: number;
    matchReasons: string[];
  }> = [];

  for (const lib of libraryItems) {
    if (isAlreadyAttachedToThisOrder(lib)) continue;
    let score = 0;
    const reasons: string[] = [];

    const libCabNorm = normalizeAsciiSearchToken(
      lib.cabinetName || lib.telemetry?.inferredCabinetHint
    );
    const libMonNorm = normalizeHardwareToken(
      lib.monitorName || lib.telemetry?.inferredMonitorHint
    );
    const libPrtNorm = normalizeHardwareToken(
      lib.printerName || lib.telemetry?.inferredPrinterHint
    );

    if (ordMonNorm && libMonNorm && ordMonNorm === libMonNorm) {
      score += 50;
      reasons.push(`Mesma Tela (${lib.monitorName || lib.telemetry?.inferredMonitorHint})`);
    }
    if (ordPrtNorm && libPrtNorm && ordPrtNorm === libPrtNorm) {
      score += 35;
      reasons.push(`Mesma Impressora (${lib.printerName || lib.telemetry?.inferredPrinterHint})`);
    }
    if (ordCabNorm && libCabNorm && ordCabNorm === libCabNorm) {
      score += 20;
      reasons.push(lib.cabinetName || "Mesmo Gabinete");
    }
    if (summary.hasReader && lib.hasReader) {
      score += 8;
      reasons.push("c/ Leitor");
    }
    if (summary.hasCamera && lib.hasCamera) {
      score += 8;
      reasons.push("c/ Câmera");
    }

    if (score >= 50) {
      compatibleHardwareCutFiles.push({
        item: lib,
        matchScore: score,
        matchReasons: reasons,
      });
    }
  }

  compatibleHardwareCutFiles.sort((a, b) => b.matchScore - a.matchScore);

  const hasCustomerHistoryInLibrary = sameCustomerCutFiles.length > 0 ||
    libraryItems.some((lib) => {
      if (lib.originOrderId === order.$id) return false;
      const libKeys = [
        lib.customerMatchKey,
        ...(lib.customerSecondaryKeys || []),
        ...(lib.usedInOrders || [])
          .filter((u) => u.orderId !== order.$id)
          .map((u) => u.customerMatchKey),
      ].filter(Boolean);
      return isSameCustomerIdentity(custId, libKeys);
    });

  return {
    isRepeatCustomer: previousOrders.length > 0 || hasCustomerHistoryInLibrary,
    previousOrdersCount: previousOrders.length,
    previousOrderNumbers: previousOrders.map((p) => p.order_number).filter(Boolean),
    sameCustomerCutFiles,
    compatibleHardwareCutFiles,
  };
}
