import fs from "node:fs";
import path from "node:path";
import { APPWRITE_CONFIG } from "@/lib/appwrite/config";
import { getServerDatabases } from "@/lib/appwrite/server";
import {
  APP_SETTINGS_COLLECTION_ID,
  ensureAppSettingsCollection,
} from "@/modules/shipping/correiosSettingsPersistence";
import {
  CNC_CUT_FILES_BUCKET_ID,
  ORDER_MEDIA_BUCKET_ID,
  getOrderMediaServerStorage,
} from "@/lib/media/orderMediaUpload";
import { extractProductionCardSummary } from "./cabinetVisuals";
import {
  analyzeCncCutFileBuffer,
  CncCutFileTelemetry,
} from "./cncCutFileAnalyzer";
import {
  CutFileHomologationStatus,
  CutFileLibraryItem,
  CutFileOrderUsageEntry,
  extractCleanCustomerIdentity,
} from "./cutFileLibraryTypes";

export const PRODUCTION_CUT_LIBRARY_DOC_ID = "production_cut_files_library_v1";

const LIBRARY_CACHE_TTL_MS = 10_000;
let memoryLibraryItems: CutFileLibraryItem[] | null = null;
let memoryLibraryAtMs = 0;
let lastBackfillAtMs = 0;

function hasUsableAppwriteServerConfig(): boolean {
  const key = (
    process.env.APPWRITE_API_KEY !== undefined
      ? process.env.APPWRITE_API_KEY
      : APPWRITE_CONFIG.apiKey || ""
  ).trim();
  return Boolean(key && !key.includes("placeholder"));
}

function safeParseJson(raw: unknown): Record<string, any> {
  if (!raw) return {};
  if (typeof raw === "object") return raw as Record<string, any>;
  try {
    const parsed = JSON.parse(String(raw));
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

function compactTelemetryForStorage(
  tel?: CncCutFileTelemetry | null
): CncCutFileTelemetry | null {
  if (!tel || typeof tel !== "object") return null;
  return {
    ...tel,
    operationsBlocks: Array.isArray(tel.operationsBlocks)
      ? tel.operationsBlocks.slice(0, 64)
      : [],
    detectedElementsSummary: Array.isArray(tel.detectedElementsSummary)
      ? tel.detectedElementsSummary.slice(0, 20)
      : [],
    warnings: Array.isArray(tel.warnings) ? tel.warnings.slice(0, 8) : [],
  };
}

function inferDefaultHomologation(fileName: string): CutFileHomologationStatus {
  if (/teste/i.test(fileName)) return "teste";
  if (/padr[aã]o/i.test(fileName)) return "padrao";
  if (/rascunho|draft/i.test(fileName)) return "rascunho";
  return "homologado";
}

function buildFriendlyLibraryTitle(params: {
  fileName: string;
  cabinetName?: string;
  monitorName?: string;
  printerName?: string;
  telemetry?: CncCutFileTelemetry | null;
}): string {
  const parts: string[] = [];
  const cab = (params.cabinetName || params.telemetry?.inferredCabinetHint || "").trim();
  const mon = (params.monitorName || params.telemetry?.inferredMonitorHint || "").trim();
  const prt = (params.printerName || params.telemetry?.inferredPrinterHint || "").trim();

  if (cab && !/confirmar/i.test(cab)) parts.push(cab);
  if (mon && !/confirmar|nenhum/i.test(mon)) parts.push(mon);
  if (prt && !/confirmar/i.test(prt)) parts.push(prt);

  if (parts.length >= 2) {
    return parts.join(" • ").slice(0, 120);
  }
  return params.fileName.replace(/\.[^.]+$/, "").replace(/[_-]+/g, " ").trim().slice(0, 120) || params.fileName;
}

export async function loadCutFileLibrary(options?: {
  forceRefresh?: boolean;
}): Promise<CutFileLibraryItem[]> {
  if (
    !options?.forceRefresh &&
    memoryLibraryItems !== null &&
    Date.now() - memoryLibraryAtMs < LIBRARY_CACHE_TTL_MS
  ) {
    return memoryLibraryItems;
  }

  if (!hasUsableAppwriteServerConfig()) {
    memoryLibraryItems = memoryLibraryItems || [];
    memoryLibraryAtMs = Date.now();
    return memoryLibraryItems;
  }

  try {
    const ready = await ensureAppSettingsCollection();
    if (!ready) return memoryLibraryItems || [];

    const db = getServerDatabases();
    const doc = await db.getDocument(
      APPWRITE_CONFIG.databaseId,
      APP_SETTINGS_COLLECTION_ID,
      PRODUCTION_CUT_LIBRARY_DOC_ID
    );
    if (doc?.value_json) {
      const parsed = JSON.parse(String(doc.value_json));
      const arr = Array.isArray(parsed?.items)
        ? parsed.items
        : Array.isArray(parsed)
        ? parsed
        : [];
      memoryLibraryItems = arr;
      memoryLibraryAtMs = Date.now();
      return arr;
    }
  } catch (err: any) {
    if (err?.code !== 404 && err?.type !== "document_not_found") {
      console.warn("[CUT_FILE_LIBRARY] Aviso ao ler biblioteca:", err?.message || err);
    }
  }

  memoryLibraryItems = memoryLibraryItems || [];
  memoryLibraryAtMs = Date.now();
  return memoryLibraryItems;
}

export async function saveCutFileLibrary(
  items: CutFileLibraryItem[],
  actor = "Marcenaria CNC"
): Promise<CutFileLibraryItem[]> {
  const sorted = [...items]
    .map((it) => ({
      ...it,
      telemetry: compactTelemetryForStorage(it.telemetry),
      usedInOrders: Array.isArray(it.usedInOrders) ? it.usedInOrders.slice(0, 40) : [],
    }))
    .sort((a, b) => new Date(b.updatedAt || b.createdAt).getTime() - new Date(a.updatedAt || a.createdAt).getTime())
    .slice(0, 250);

  memoryLibraryItems = sorted;
  memoryLibraryAtMs = Date.now();

  if (!hasUsableAppwriteServerConfig()) {
    return sorted;
  }

  const ready = await ensureAppSettingsCollection();
  if (!ready) return sorted;

  const db = getServerDatabases();
  const updatedAt = new Date().toISOString();
  const payload = {
    key: PRODUCTION_CUT_LIBRARY_DOC_ID,
    value_json: JSON.stringify({
      updatedAt,
      updatedBy: actor,
      items: sorted,
    }),
    updated_at: updatedAt,
  };

  try {
    await db.updateDocument(
      APPWRITE_CONFIG.databaseId,
      APP_SETTINGS_COLLECTION_ID,
      PRODUCTION_CUT_LIBRARY_DOC_ID,
      payload
    );
  } catch (err: any) {
    if (err?.code !== 404 && err?.type !== "document_not_found") {
      throw err;
    }
    await db.createDocument(
      APPWRITE_CONFIG.databaseId,
      APP_SETTINGS_COLLECTION_ID,
      PRODUCTION_CUT_LIBRARY_DOC_ID,
      payload
    );
  }

  return sorted;
}

async function tryDownloadCutFileBytesForAnalysis(att: any): Promise<Buffer | null> {
  const bucket = String(att?.bucketId || "").trim();
  const fileId = String(att?.storageFileId || att?.id || "").trim();
  const allowed = new Set([CNC_CUT_FILES_BUCKET_ID, ORDER_MEDIA_BUCKET_ID]);

  if (bucket && fileId && allowed.has(bucket)) {
    try {
      const storage = getOrderMediaServerStorage();
      const arrBuf = await storage.getFileDownload({ bucketId: bucket, fileId });
      if (arrBuf && arrBuf.byteLength > 0) {
        return Buffer.from(arrBuf);
      }
    } catch {}
  }

  const localRel = String(att?.localFileName || "").trim();
  if (localRel) {
    try {
      const uploadsRoot = path.resolve(process.cwd(), "public", "uploads");
      const resolved = path.resolve(uploadsRoot, localRel.replace(/^\/+/, ""));
      if (resolved.startsWith(uploadsRoot + path.sep) && fs.existsSync(resolved)) {
        return fs.readFileSync(resolved);
      }
    } catch {}
  }

  return null;
}

function buildDownloadUrlForAttachment(att: any): string {
  const existing = String(att?.downloadUrl || "").trim();
  if (existing) return existing.replace(/&orderId=[^&]*(&orderNumber=[^&]*)?/g, "");
  const qs = new URLSearchParams();
  if (att?.bucketId) qs.set("bucket", String(att.bucketId));
  if (att?.storageFileId || att?.id) qs.set("fileId", String(att.storageFileId || att.id));
  qs.set("name", String(att?.fileName || "arquivo-corte.tap"));
  if (att?.localFileName) qs.set("local", String(att.localFileName));
  return qs.has("bucket") || qs.has("local")
    ? `/api/production/cut-files/download?${qs.toString()}`
    : String(att?.url || "");
}

export interface UpsertCutFileLibraryInput {
  attachment: any;
  telemetry?: CncCutFileTelemetry | null;
  orderId?: string;
  orderNumber?: string;
  rawCustomerName?: string;
  cabinetName?: string;
  colorName?: string;
  monitorName?: string;
  printerName?: string;
  hasReader?: boolean;
  hasCamera?: boolean;
  tags?: string[];
  technicalNotes?: string;
  actor?: string;
}

export async function upsertCutFileIntoLibrary(
  input: UpsertCutFileLibraryInput
): Promise<CutFileLibraryItem | null> {
  const att = input.attachment;
  if (!att || (!att.url && !att.downloadUrl && !att.storageFileId && !att.localFileName)) {
    return null;
  }

  const currentItems = await loadCutFileLibrary({ forceRefresh: true });
  const nowIso = new Date().toISOString();
  const rawName = String(att.fileName || att.caption || "arquivo-corte.tap").trim();
  const ext =
    String(att.extension || "")
      .replace(/^\./, "")
      .toUpperCase() ||
    (rawName.includes(".") ? rawName.split(".").pop()?.toUpperCase() || "TAP" : "TAP");

  let telemetry: CncCutFileTelemetry | null =
    input.telemetry || att.telemetry || null;

  if (!telemetry) {
    const buf = await tryDownloadCutFileBytesForAnalysis(att);
    if (buf) {
      telemetry = analyzeCncCutFileBuffer(buf, rawName);
    }
  }

  const sha256 = String(telemetry?.sha256 || att.sha256 || "").trim() || undefined;
  const storageFileId = att.storageFileId
    ? String(att.storageFileId)
    : att.bucketId && att.id
    ? String(att.id)
    : undefined;

  const custIdentity = extractCleanCustomerIdentity(input.rawCustomerName);
  const downloadUrl = buildDownloadUrlForAttachment(att);

  const existingIdx = currentItems.findIndex((item) => {
    if (sha256 && item.sha256 && item.sha256 === sha256) return true;
    if (storageFileId && item.storageFileId && item.storageFileId === storageFileId) return true;
    if (att.libraryItemId && item.id === String(att.libraryItemId)) return true;
    if (att.localFileName && item.localFileName === String(att.localFileName)) return true;
    return false;
  });

  const usageEntry: CutFileOrderUsageEntry | null = input.orderId
    ? {
        orderId: String(input.orderId),
        orderNumber: String(input.orderNumber || input.orderId),
        customerName: custIdentity.cleanDisplayName,
        customerMatchKey: custIdentity.primaryMatchKey,
        linkedAt: String(att.createdAt || nowIso),
        linkedBy: input.actor || att.uploadedBy || "Marcenaria CNC",
      }
    : null;

  const isMeaningfulSpec = (val?: string | null) =>
    Boolean(val && !/confirmar|nenhum|^s\/\s*impr/i.test(val));

  if (existingIdx >= 0) {
    const prev = currentItems[existingIdx];
    const nextUsed = [...(prev.usedInOrders || [])];
    if (usageEntry && !nextUsed.some((u) => u.orderId === usageEntry.orderId)) {
      nextUsed.unshift(usageEntry);
    }

    const mergedTags = Array.from(
      new Set([...(prev.tags || []), ...(input.tags || [])].filter(Boolean))
    ).slice(0, 16);

    const mergedKeys = Array.from(
      new Set([
        ...(prev.customerSecondaryKeys || []),
        ...custIdentity.allMatchKeys,
      ].filter(Boolean))
    );

    const updated: CutFileLibraryItem = {
      ...prev,
      telemetry: telemetry || prev.telemetry || null,
      sha256: sha256 || prev.sha256,
      bucketId: att.bucketId || prev.bucketId,
      storageFileId: storageFileId || prev.storageFileId,
      localFileName: att.localFileName || prev.localFileName,
      url: String(att.url || prev.url || downloadUrl),
      downloadUrl: downloadUrl || prev.downloadUrl,
      cabinetName: isMeaningfulSpec(prev.cabinetName)
        ? prev.cabinetName
        : input.cabinetName || telemetry?.inferredCabinetHint || prev.cabinetName || "Gabinete CNC",
      colorName: prev.colorName || input.colorName || "Padrão",
      monitorName: isMeaningfulSpec(prev.monitorName)
        ? prev.monitorName
        : input.monitorName || telemetry?.inferredMonitorHint || prev.monitorName || "",
      printerName: isMeaningfulSpec(prev.printerName)
        ? prev.printerName
        : input.printerName || telemetry?.inferredPrinterHint || prev.printerName || "",
      hasReader: Boolean(prev.hasReader || input.hasReader),
      hasCamera: Boolean(prev.hasCamera || input.hasCamera),
      tags: mergedTags,
      originCustomerName:
        prev.originCustomerName && prev.originCustomerName !== "Cliente"
          ? prev.originCustomerName
          : custIdentity.cleanDisplayName,
      originCustomerRaw: prev.originCustomerRaw || input.rawCustomerName || "",
      customerMatchKey: prev.customerMatchKey || custIdentity.primaryMatchKey,
      customerSecondaryKeys: mergedKeys,
      originOrderId: prev.originOrderId || input.orderId || "",
      originOrderNumber: prev.originOrderNumber || input.orderNumber || "",
      usedInOrders: nextUsed,
      updatedAt: nowIso,
    };

    const nextList = [...currentItems];
    nextList[existingIdx] = updated;
    await saveCutFileLibrary(nextList, input.actor || "Marcenaria CNC");
    return updated;
  }

  const cab =
    input.cabinetName || telemetry?.inferredCabinetHint || "Gabinete CNC";
  const mon =
    input.monitorName || telemetry?.inferredMonitorHint || "";
  const prt =
    input.printerName || telemetry?.inferredPrinterHint || "";

  const newId = sha256
    ? `cflib_${sha256.slice(0, 16)}`
    : storageFileId
    ? `cflib_${storageFileId}`
    : `cflib_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;

  const createdItem: CutFileLibraryItem = {
    id: newId,
    title: buildFriendlyLibraryTitle({
      fileName: rawName,
      cabinetName: cab,
      monitorName: mon,
      printerName: prt,
      telemetry,
    }),
    fileName: rawName,
    extension: ext,
    sizeBytes: Number(att.sizeBytes || telemetry?.sizeBytes || 0),
    mimeType: String(att.mimeType || "application/octet-stream"),
    bucketId: att.bucketId ? String(att.bucketId) : undefined,
    storageFileId,
    localFileName: att.localFileName ? String(att.localFileName) : undefined,
    url: String(att.url || downloadUrl),
    downloadUrl,
    sha256,
    homologationStatus: inferDefaultHomologation(rawName),
    revisionCode: telemetry?.revisionTag || "R01",
    machineProfile: "Router CNC / Mach3",
    cabinetName: cab,
    colorName: input.colorName || "Padrão",
    monitorName: mon,
    printerName: prt,
    hasReader: Boolean(input.hasReader),
    hasCamera: Boolean(input.hasCamera),
    tags: Array.from(new Set((input.tags || []).filter(Boolean))).slice(0, 16),
    technicalNotes: input.technicalNotes || "",
    telemetry: compactTelemetryForStorage(telemetry),
    originCustomerName: custIdentity.cleanDisplayName,
    originCustomerRaw: String(input.rawCustomerName || ""),
    customerMatchKey: custIdentity.primaryMatchKey,
    customerSecondaryKeys: custIdentity.allMatchKeys,
    originOrderId: String(input.orderId || ""),
    originOrderNumber: String(input.orderNumber || ""),
    usedInOrders: usageEntry ? [usageEntry] : [],
    uploadedBy: String(att.uploadedBy || input.actor || "Marcenaria CNC"),
    createdAt: String(att.createdAt || nowIso),
    updatedAt: nowIso,
  };

  await saveCutFileLibrary([createdItem, ...currentItems], input.actor || "Marcenaria CNC");
  return createdItem;
}

/**
 * Sincroniza todos os arquivos de corte anexados a um pedido para dentro da Coleção Inteligente,
 * enriquecendo automaticamente com o nome do cliente, gabinete, monitor, impressora e etiquetas.
 */
export async function syncOrderCutFilesIntoLibrary(
  order: any,
  actor = "Marcenaria CNC"
): Promise<void> {
  if (!order) return;
  const addr = safeParseJson(order.delivery_address || order.delivery_address_json);
  const rawCuts: any[] = Array.isArray(addr?.executionOrder?.cutFiles)
    ? addr.executionOrder.cutFiles
    : [];
  if (rawCuts.length === 0) return;

  const summary = extractProductionCardSummary({
    ...order,
    delivery_address: addr,
  });
  const firstItem = summary.itemsSummary[0];

  for (const cf of rawCuts) {
    await upsertCutFileIntoLibrary({
      attachment: cf,
      orderId: String(order.$id || order.id || ""),
      orderNumber: String(order.order_number || order.orderNumber || ""),
      rawCustomerName: String(order.customer_name || order.customer?.name || ""),
      cabinetName: firstItem?.cabinetName,
      colorName: firstItem?.color.label,
      monitorName: firstItem?.monitorShortLabel || firstItem?.monitorLabel,
      printerName: firstItem?.printerShortLabel || firstItem?.printerLabel,
      hasReader: summary.hasReader,
      hasCamera: summary.hasCamera,
      tags: summary.odooTags,
      actor,
    });
  }
}

/**
 * Varre todos os pedidos existentes para garantir que arquivos de corte já enviados anteriormente
 * (como Uperfect_24-ImpLaranja.tap) entrem automaticamente na Coleção com telemetria G-code completa.
 */
export async function ensureCutFileLibraryBackfilledFromOrders(
  allOrders: any[]
): Promise<CutFileLibraryItem[]> {
  const current = await loadCutFileLibrary();
  if (Date.now() - lastBackfillAtMs < 25_000 && current.length > 0) {
    return current;
  }
  lastBackfillAtMs = Date.now();

  const knownStorageIds = new Set(
    current.map((it) => it.storageFileId).filter(Boolean) as string[]
  );
  const knownLocalNames = new Set(
    current.map((it) => it.localFileName).filter(Boolean) as string[]
  );

  let addedOrUpdated = false;
  for (const ord of allOrders) {
    const addr = safeParseJson(ord.delivery_address || ord.delivery_address_json);
    const rawCuts: any[] = Array.isArray(addr?.executionOrder?.cutFiles)
      ? addr.executionOrder.cutFiles
      : [];
    if (rawCuts.length === 0) continue;

    for (const cf of rawCuts) {
      const stId = cf?.storageFileId || (cf?.bucketId ? cf?.id : "");
      const locName = cf?.localFileName || "";
      const alreadyIndexed =
        (stId && knownStorageIds.has(String(stId))) ||
        (locName && knownLocalNames.has(String(locName)));
      if (!alreadyIndexed) {
        await syncOrderCutFilesIntoLibrary(ord, "Indexador Automático CNC");
        addedOrUpdated = true;
        break;
      }
    }
  }

  return addedOrUpdated ? loadCutFileLibrary({ forceRefresh: true }) : current;
}

export async function updateCutFileLibraryItemMetadata(
  id: string,
  patch: Partial<{
    title: string;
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
  }>,
  actor = "Marcenaria CNC"
): Promise<CutFileLibraryItem | null> {
  const items = await loadCutFileLibrary({ forceRefresh: true });
  const idx = items.findIndex((it) => it.id === id);
  if (idx < 0) return null;

  const curr = items[idx];
  const nextItem: CutFileLibraryItem = {
    ...curr,
    ...(patch.title !== undefined
      ? { title: String(patch.title).trim().slice(0, 120) || curr.title }
      : {}),
    ...(patch.homologationStatus !== undefined
      ? { homologationStatus: patch.homologationStatus }
      : {}),
    ...(patch.revisionCode !== undefined
      ? { revisionCode: String(patch.revisionCode).trim().slice(0, 24) || "R01" }
      : {}),
    ...(patch.machineProfile !== undefined
      ? { machineProfile: String(patch.machineProfile).trim().slice(0, 60) || curr.machineProfile }
      : {}),
    ...(patch.cabinetName !== undefined
      ? { cabinetName: String(patch.cabinetName).trim().slice(0, 80) }
      : {}),
    ...(patch.colorName !== undefined
      ? { colorName: String(patch.colorName).trim().slice(0, 60) }
      : {}),
    ...(patch.monitorName !== undefined
      ? { monitorName: String(patch.monitorName).trim().slice(0, 80) }
      : {}),
    ...(patch.printerName !== undefined
      ? { printerName: String(patch.printerName).trim().slice(0, 80) }
      : {}),
    ...(typeof patch.hasReader === "boolean" ? { hasReader: patch.hasReader } : {}),
    ...(typeof patch.hasCamera === "boolean" ? { hasCamera: patch.hasCamera } : {}),
    ...(Array.isArray(patch.tags)
      ? {
          tags: patch.tags
            .map((t) => String(t || "").trim())
            .filter(Boolean)
            .slice(0, 16),
        }
      : {}),
    ...(patch.technicalNotes !== undefined
      ? { technicalNotes: String(patch.technicalNotes || "").trim().slice(0, 600) }
      : {}),
    updatedAt: new Date().toISOString(),
  };

  const nextList = [...items];
  nextList[idx] = nextItem;
  await saveCutFileLibrary(nextList, actor);
  return nextItem;
}

export async function deleteCutFileLibraryItem(
  id: string,
  actor = "Marcenaria CNC"
): Promise<boolean> {
  const items = await loadCutFileLibrary({ forceRefresh: true });
  const filtered = items.filter((it) => it.id !== id);
  if (filtered.length === items.length) return false;
  await saveCutFileLibrary(filtered, actor);
  return true;
}

export function buildOrderAttachmentFromLibraryItem(
  lib: CutFileLibraryItem,
  actor = "Marcenaria CNC"
): Record<string, any> {
  return {
    id: `${lib.storageFileId || lib.id}_${Date.now().toString(36)}`,
    libraryItemId: lib.id,
    type: "cut_file",
    category: "cut_file",
    extension: lib.extension,
    bucketId: lib.bucketId,
    storageFileId: lib.storageFileId,
    localFileName: lib.localFileName,
    url: lib.url,
    downloadUrl: lib.downloadUrl,
    fileName: lib.fileName,
    mimeType: lib.mimeType || "application/octet-stream",
    sizeBytes: lib.sizeBytes,
    sha256: lib.sha256,
    telemetry: lib.telemetry || null,
    caption: lib.title || lib.fileName,
    reusedFromLibrary: true,
    originCustomerName: lib.originCustomerName,
    uploadedBy: actor,
    createdAt: new Date().toISOString(),
  };
}
