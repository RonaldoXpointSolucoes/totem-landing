import { Client, Databases, ID, Query } from "node-appwrite";
import { APPWRITE_CONFIG } from "./config";
import { serializeDeliveryAddressWithBudget } from "./deliveryAddressBudget";
import { CustomerInfo, DeliveryAddress, OrderStatus } from "@/types/order";
import { parseMonitorNotesEnvelope } from "@/modules/catalog/monitorCabinetImpact";

let serverDatabases: Databases | null = null;

export function getServerDatabases(): Databases {
  if (!serverDatabases) {
    const client = new Client()
      .setEndpoint(APPWRITE_CONFIG.endpoint)
      .setProject(APPWRITE_CONFIG.projectId)
      .setKey(APPWRITE_CONFIG.apiKey);

    const rawHeaders = (client as any).headers;
    if (rawHeaders && typeof rawHeaders === 'object') {
      delete rawHeaders['X-Appwrite-Response-Format'];
      delete rawHeaders['x-sdk-version'];
      rawHeaders['x-appwrite-response-format'] = '1.6.0';
    }

    serverDatabases = new Databases(client);
  }
  return serverDatabases;
}

export interface OrderItemSnapshot {
  cabinetName: string;
  colorName: string;
  monitorName?: string;
  printerName?: string;
  readerName?: string;
  unitPriceCents: number;
  quantity: number;
  subtotalCents: number;
}

export interface SaveOrderPayload {
  orderNumber: string;
  customer: CustomerInfo;
  deliveryAddress: DeliveryAddress;
  shippingMethod?: {
    id: string;
    name: string;
    carrier: string;
    priceCents: number;
    deliveryDaysMin: number;
    deliveryDaysMax: number;
  } | null;
  couponCode?: string;
  discountCents?: number;
  subtotalCents: number;
  shippingCents: number;
  totalCents: number;
  status?: OrderStatus;
  manufacturingSheetJson?: string;
  items: OrderItemSnapshot[];
  payment: {
    provider: string;
    amountCents: number;
    status: string;
    pixCode: string;
    expiresAt: string;
    method?: "pix" | "credit_card";
  };
}

/**
 * Salva uma ordem de pedido completa com Snapshot Imutável de venda no Appwrite.
 * Garante que alterações futuras no catálogo não modifiquem os itens e preços do pedido original.
 */
export async function saveOrderWithSnapshot(payload: SaveOrderPayload) {
  const db = getServerDatabases();
  const dbId = APPWRITE_CONFIG.databaseId;
  const cols = APPWRITE_CONFIG.collections;

  // 1. Criar Documento na Coleção 'orders'
  const orderDocId = ID.unique();
  const safeDeliveryAddress = serializeDeliveryAddressWithBudget({
    ...payload.deliveryAddress,
    shippingMethod: payload.shippingMethod || null,
    paymentMethod: payload.payment.method || "pix",
    couponCode: payload.couponCode || null,
    discountCents: payload.discountCents || 0,
  });
  const safeManufacturingSheetJson =
    payload.manufacturingSheetJson && payload.manufacturingSheetJson.length > 65000
      ? payload.manufacturingSheetJson.slice(0, 65000)
      : payload.manufacturingSheetJson || "";
  const orderDoc = await db.createDocument(
    dbId,
    cols.orders,
    orderDocId,
    {
      order_number: String(payload.orderNumber || "").slice(0, 64),
      status: payload.status || "awaiting_payment",
      customer_name: String(payload.customer.name || "Cliente").slice(0, 128),
      customer_document: String(payload.customer.document || "").slice(0, 64),
      customer_email: String(payload.customer.email || "").slice(0, 128),
      customer_whatsapp: String(payload.customer.whatsapp || "").slice(0, 64),
      delivery_address_json: safeDeliveryAddress.json,
      subtotal_cents: payload.subtotalCents,
      shipping_cents: payload.shippingCents,
      total_cents: payload.totalCents,
      manufacturing_sheet_json: safeManufacturingSheetJson,
    }
  );

  // 2. Criar Itens com Snapshots Imutáveis na Coleção 'order_items'
  const createdItems = [];
  for (const item of payload.items) {
    const itemDocId = ID.unique();
    const itemDoc = await db.createDocument(
      dbId,
      cols.orderItems,
      itemDocId,
      {
        order_id: orderDoc.$id,
        cabinet_name: String(item.cabinetName || "").slice(0, 128),
        color_name: String(item.colorName || "").slice(0, 64),
        monitor_name: String(item.monitorName || "Nenhum").slice(0, 128),
        printer_name: String(item.printerName || "Nenhum").slice(0, 128),
        reader_name: String(item.readerName || "Nenhum").slice(0, 128),
        unit_price_cents: item.unitPriceCents,
        quantity: item.quantity,
        subtotal_cents: item.subtotalCents,
      }
    );
    createdItems.push(itemDoc);
  }

  // 3. Criar Transação de Pagamento na Coleção 'payments'
  const paymentDocId = ID.unique();
  const paymentDoc = await db.createDocument(
    dbId,
    cols.payments,
    paymentDocId,
    {
      order_id: orderDoc.$id,
      provider: payload.payment.provider,
      amount_cents: payload.payment.amountCents,
      status: payload.payment.status,
      pix_code: payload.payment.pixCode,
      expires_at: payload.payment.expiresAt,
      ...(payload.payment.method ? { payment_method: payload.payment.method } : {}),
    }
  );

  const st = getGlobalOrdersCacheState();
  st.cachedOrdersAll = null;
  st.cachedOrdersTimestamp = 0;

  return {
    orderId: orderDoc.$id,
    orderNumber: payload.orderNumber,
    items: createdItems,
    payment: paymentDoc,
  };
}

/**
 * Consulta pedido completo com snapshot histórico.
 * Nunca transforma erro transitório (5xx/timeout do Appwrite) em falso 404 (null).
 */
export async function getOrderWithDetails(
  orderId: string,
  options?: { preferCache?: boolean }
) {
  const cacheState = getGlobalOrdersCacheState();
  const findCachedMatch = () => {
    const list = cacheState.cachedOrdersAll;
    if (!Array.isArray(list) || list.length === 0) return null;
    const hit = list.find((d: any) => d.$id === orderId || d.order_number === orderId);
    if (!hit) return null;
    const overlaid = applyOrderOverlayToDoc(hit);
    return {
      order: overlaid,
      items: Array.isArray(overlaid.items) ? overlaid.items : [],
      payment: overlaid.payment || null,
    };
  };

  if (options?.preferCache) {
    const cachedHit = findCachedMatch();
    if (cachedHit) return cachedHit;
  }

  const db = getServerDatabases();
  const dbId = APPWRITE_CONFIG.databaseId;
  const cols = APPWRITE_CONFIG.collections;

  try {
    let orderDoc: any;
    if (orderId.startsWith("TOT-") || orderId.startsWith("CUST-")) {
      const searchRes = await withAppwriteRetry(() =>
        db.listDocuments(dbId, cols.orders, [
          Query.equal("order_number", orderId),
          Query.limit(1),
        ])
      );
      if (searchRes.total === 0) return null;
      orderDoc = searchRes.documents[0];
    } else {
      orderDoc = await withAppwriteRetry(() => db.getDocument(dbId, cols.orders, orderId));
    }

    const cachedHit = findCachedMatch();
    let itemsDocs: any[];
    let paymentDoc: any;

    if (options?.preferCache && cachedHit && Array.isArray(cachedHit.items)) {
      itemsDocs = cachedHit.items;
      paymentDoc = cachedHit.payment;
    } else {
      const [itemsRes, paymentsRes] = await Promise.all([
        withAppwriteRetry(() =>
          db.listDocuments(dbId, cols.orderItems, [
            Query.equal("order_id", orderDoc.$id),
            Query.limit(100),
          ])
        ),
        withAppwriteRetry(() =>
          db.listDocuments(dbId, cols.payments, [
            Query.equal("order_id", orderDoc.$id),
            Query.orderDesc("$createdAt"),
            Query.limit(1),
          ])
        ),
      ]);
      itemsDocs = itemsRes.documents;
      paymentDoc = paymentsRes.documents[0] || null;
    }

    const overlaidOrder = applyOrderOverlayToDoc(orderDoc);
    return {
      order: overlaidOrder,
      items: itemsDocs,
      payment: paymentDoc,
    };
  } catch (err: any) {
    if (err?.code === 404 || err?.status === 404 || err?.type === "document_not_found") {
      return null;
    }
    const fallbackCached = findCachedMatch();
    if (fallbackCached) {
      return fallbackCached;
    }
    console.error("Erro transitório ao buscar pedido no Appwrite:", err?.message || err);
    throw err;
  }
}

let cachedCatalogData: any = null;
let cachedCatalogTimestamp = 0;
let isRevalidatingCatalog = false;
const CATALOG_CACHE_TTL_MS = 5 * 60 * 1000; // 5 min de cache em memória + Stale-While-Revalidate (SWR)

export function invalidateCatalogCache() {
  cachedCatalogData = null;
  cachedCatalogTimestamp = 0;
}

import { getOptimizedImageUrl } from "@/lib/media/imageCache";

function toFastWebp(url: string): string {
  return getOptimizedImageUrl(url);
}

/**
 * Carrega o catálogo dinâmico completo do Appwrite com cache em memória e imagens WebP.
 */
export async function fetchCatalogFromAppwrite() {
  const db = getServerDatabases();
  const dbId = APPWRITE_CONFIG.databaseId;
  const cols = APPWRITE_CONFIG.collections;

  const [modelsRes, colorsRes, monitorsRes, printersRes, readersRes] =
    await Promise.all([
      db.listDocuments(dbId, cols.cabinetModels, [
        Query.equal("active", true),
        Query.orderAsc("sort_order"),
      ]),
      db.listDocuments(dbId, cols.colors, [Query.equal("active", true)]),
      db.listDocuments(dbId, cols.monitors, [Query.equal("active", true)]),
      db.listDocuments(dbId, cols.printers, [Query.equal("active", true)]),
      db.listDocuments(dbId, cols.barcodeReaders, [Query.equal("active", true)]),
    ]);

  const result = {
    cabinetModels: modelsRes.documents.map((doc: any) => {
      let dims: any = undefined;
      try {
        if (doc.dimensions_json) dims = JSON.parse(doc.dimensions_json);
      } catch (e) {}

      let galleryImages = Array.isArray(dims?.images) ? dims.images : [doc.main_image];
      const nonSvgImages = galleryImages.filter(
        (img: string) => typeof img === "string" && !img.endsWith(".svg")
      );
      if (nonSvgImages.length > 0) {
        galleryImages = nonSvgImages;
      }

      const effectiveMainImage =
        doc.main_image && !doc.main_image.endsWith(".svg")
          ? doc.main_image
          : galleryImages[0] || doc.main_image;

      const videoList = Array.isArray(dims?.videoUrls)
        ? dims.videoUrls
        : Array.isArray(dims?.instagramVideos)
        ? dims.instagramVideos
        : [];

      const pixPrice =
        dims?.pixPriceCents ??
        dims?.pix_price_cents ??
        doc.pix_price_cents ??
        (doc.base_price_cents >= 120000 ? Math.round(doc.base_price_cents * 0.825) : doc.base_price_cents);
      const targetNet = dims?.targetNetCents ?? dims?.target_net_cents ?? doc.target_net_cents ?? pixPrice;
      const anchorPrice = dims?.anchorPriceCents ?? dims?.anchor_price_cents ?? doc.anchor_price_cents ?? Math.round(doc.base_price_cents * 1.15);
      const maxInst = dims?.maxInstallments ?? dims?.max_installments ?? doc.max_installments ?? 10;

      return {
        id: doc.$id,
        name: doc.name,
        slug: doc.slug,
        description: doc.description,
        basePriceCents: doc.base_price_cents,
        pixPriceCents: pixPrice,
        targetNetCents: targetNet,
        anchorPriceCents: anchorPrice,
        maxInstallments: maxInst,
        active: doc.active,
        sortOrder: doc.sort_order,
        mainImage: toFastWebp(effectiveMainImage),
        images: galleryImages.map((img: string) => toFastWebp(img)),
        videoUrls: videoList,
        instagramVideos: videoList,
        weightKg: typeof dims?.weightKg === "number" ? dims.weightKg : undefined,
        package: dims?.package
          ? {
              heightCm: Number(dims.package.heightCm) || 90,
              widthCm: Number(dims.package.widthCm) || 48,
              depthCm: Number(dims.package.depthCm) || 25,
              grossWeightKg: Number(dims.package.grossWeightKg) || Number(dims?.weightKg) || 16,
            }
          : undefined,
        dimensions: dims,
      };
    }),
    colors: colorsRes.documents.map((doc: any) => ({
      id: doc.$id,
      name: doc.name,
      slug: doc.slug,
      hexReference: doc.hex_reference,
      priceAdjustmentCents: doc.price_adjustment_cents || 0,
      active: doc.active,
      sortOrder: typeof doc.sort_order === "number" ? doc.sort_order : (parseInt(doc.sort_order, 10) || 999),
      image: doc.image || "",
    })).sort((a: any, b: any) => (a.sortOrder ?? 999) - (b.sortOrder ?? 999)),
    monitors: monitorsRes.documents.map((doc: any) => {
      let isKit = false;
      let kitItems = undefined;
      let priceAdjustmentCents = typeof doc.price_adjustment_cents === "number" ? doc.price_adjustment_cents : (parseInt(doc.price_adjustment_cents, 10) || 0);

      const envelope = parseMonitorNotesEnvelope(doc.notes, { priceAdjustmentCents });
      const parsedJson = envelope.parsedJson;

      const name = (doc.display_name || doc.model || "").toLowerCase();
      if (doc.$id === "6ac6dbf90032d4f8586e" || name.includes("kit")) {
        isKit = true;
      }

      if (parsedJson && Array.isArray(parsedJson.kitItems)) {
        kitItems = parsedJson.kitItems.map((i: any) => ({
          ...i,
          paused: Boolean(i?.paused),
          selected: Boolean(i?.paused) ? false : i?.selected !== false,
        }));
        isKit = true;
        priceAdjustmentCents = kitItems
          .filter((i: any) => i.selected !== false && !i.paused)
          .reduce((acc: number, i: any) => acc + (i.priceCents || 0), 0);
      }

      const sortOrderNum = typeof doc.sort_order === "number" ? doc.sort_order : (parseInt(doc.sort_order, 10) || 999);

      return {
        id: doc.$id,
        brand: doc.brand,
        model: doc.model,
        displayName: doc.display_name,
        sizeInches: doc.size ? parseFloat(doc.size) : undefined,
        vesaPattern: doc.vesa_pattern,
        technicalCode: doc.technical_code,
        notes: isKit ? doc.notes : envelope.plainDescription || undefined,
        active: doc.active,
        image: toFastWebp(doc.image || ""),
        sortOrder: sortOrderNum,
        isKit,
        kitItems,
        priceAdjustmentCents,
        cabinetImpact: !isKit ? envelope.cabinetImpact : undefined,
        saleConfig: !isKit ? envelope.saleConfig || undefined : undefined,
      };
    }).sort((a: any, b: any) => (a.sortOrder ?? 999) - (b.sortOrder ?? 999)),
    printers: printersRes.documents.map((doc: any) => {
      const priceAdjustmentCents = typeof doc.price_adjustment_cents === "number" ? doc.price_adjustment_cents : (parseInt(doc.price_adjustment_cents, 10) || 0);
      const envelope = parseMonitorNotesEnvelope(doc.notes, { priceAdjustmentCents });
      return {
        id: doc.$id,
        brand: doc.brand,
        model: doc.model,
        displayName: doc.display_name,
        paperWidthMm: doc.paper_width_mm,
        technicalCode: doc.technical_code,
        notes: envelope.plainDescription || undefined,
        active: doc.active,
        sortOrder: typeof doc.sort_order === "number" ? doc.sort_order : (parseInt(doc.sort_order, 10) || 999),
        image: doc.image,
        priceAdjustmentCents,
        saleConfig: envelope.saleConfig || undefined,
      };
    }).sort((a: any, b: any) => (a.sortOrder ?? 999) - (b.sortOrder ?? 999)),
    barcodeReaders: readersRes.documents.map((doc: any) => {
      const priceAdjustmentCents = typeof doc.price_adjustment_cents === "number" ? doc.price_adjustment_cents : (parseInt(doc.price_adjustment_cents, 10) || 0);
      const envelope = parseMonitorNotesEnvelope(doc.notes, { priceAdjustmentCents });
      return {
        id: doc.$id,
        brand: doc.brand,
        model: doc.model,
        displayName: doc.display_name,
        is2D: doc.is_2d,
        technicalCode: doc.technical_code,
        notes: envelope.plainDescription || undefined,
        active: doc.active,
        sortOrder: typeof doc.sort_order === "number" ? doc.sort_order : (parseInt(doc.sort_order, 10) || 999),
        image: doc.image,
        priceAdjustmentCents,
        saleConfig: envelope.saleConfig || undefined,
      };
    }).sort((a: any, b: any) => (a.sortOrder ?? 999) - (b.sortOrder ?? 999)),
  };
  cachedCatalogData = result;
  cachedCatalogTimestamp = Date.now();
  return result;
}

/**
 * Consulta administrativa de todos os itens do catálogo (ativos e inativos).
 */
export async function getAppwriteCatalog() {
  const now = Date.now();
  if (cachedCatalogData) {
    if (now - cachedCatalogTimestamp < CATALOG_CACHE_TTL_MS) {
      return cachedCatalogData;
    }
    if (!isRevalidatingCatalog) {
      isRevalidatingCatalog = true;
      fetchCatalogFromAppwrite()
        .catch(() => {})
        .finally(() => {
          isRevalidatingCatalog = false;
        });
    }
    return cachedCatalogData;
  }
  return fetchCatalogFromAppwrite();
}

export async function getAllCatalogAdmin() {
  const db = getServerDatabases();
  const dbId = APPWRITE_CONFIG.databaseId;
  const cols = APPWRITE_CONFIG.collections;

  const [modelsRes, colorsRes, monitorsRes, printersRes, readersRes] =
    await Promise.all([
      db.listDocuments(dbId, cols.cabinetModels, [Query.orderAsc("sort_order"), Query.limit(100)]),
      db.listDocuments(dbId, cols.colors, [Query.limit(100)]),
      db.listDocuments(dbId, cols.monitors, [Query.limit(100)]),
      db.listDocuments(dbId, cols.printers, [Query.limit(100)]),
      db.listDocuments(dbId, cols.barcodeReaders, [Query.limit(100)]),
    ]);

  return {
    models: modelsRes.documents,
    colors: colorsRes.documents,
    monitors: monitorsRes.documents,
    printers: printersRes.documents,
    readers: readersRes.documents,
  };
}

/**
 * Atualiza um item do catálogo (preço, status, descrição).
 */
export async function updateCatalogItemAdmin(collection: string, docId: string, data: Record<string, any>) {
  const db = getServerDatabases();
  const dbId = APPWRITE_CONFIG.databaseId;
  const res = await db.updateDocument(dbId, collection, docId, data);
  invalidateCatalogCache();
  return res;
}

/**
 * Cria um novo item no catálogo do Appwrite.
 */
export async function createCatalogItemAdmin(collection: string, data: Record<string, any>) {
  const db = getServerDatabases();
  const dbId = APPWRITE_CONFIG.databaseId;
  const res = await db.createDocument(dbId, collection, ID.unique(), data);
  invalidateCatalogCache();
  return res;
}

/**
 * Remove um item do catálogo no Appwrite.
 */
export async function deleteCatalogItemAdmin(collection: string, docId: string) {
  const db = getServerDatabases();
  const dbId = APPWRITE_CONFIG.databaseId;
  const res = await db.deleteDocument(dbId, collection, docId);
  invalidateCatalogCache();
  return res;
}

interface OrderWriteOverlayEntry {
  docPatch: Record<string, any>;
  itemsPatch?: any[];
  updatedAtMs: number;
}

interface GlobalOrdersCacheState {
  cachedOrdersAll: any[] | null;
  cachedOrdersTimestamp: number;
  inFlightListPromise: Promise<any[]> | null;
  writeOverlayById: Map<string, OrderWriteOverlayEntry>;
}

const ORDERS_CACHE_TTL_MS = 8_000;
const ORDER_WRITE_OVERLAY_TTL_MS = 5 * 60 * 1000; // 5 minutos de autoridade write-through em memória

function getGlobalOrdersCacheState(): GlobalOrdersCacheState {
  const g = globalThis as unknown as {
    __totemAppwriteOrdersCacheSingleton?: GlobalOrdersCacheState;
  };
  if (!g.__totemAppwriteOrdersCacheSingleton) {
    g.__totemAppwriteOrdersCacheSingleton = {
      cachedOrdersAll: null,
      cachedOrdersTimestamp: 0,
      inFlightListPromise: null,
      writeOverlayById: new Map(),
    };
  }
  return g.__totemAppwriteOrdersCacheSingleton;
}

function isTransientAppwriteError(err: any): boolean {
  const code = Number(err?.code || err?.status || 0);
  if (code >= 500 || code === 408 || code === 429) return true;
  const msg = String(err?.message || "").toLowerCase();
  return (
    msg.includes("server error") ||
    msg.includes("timeout") ||
    msg.includes("timed out") ||
    msg.includes("fetch failed") ||
    msg.includes("econnreset") ||
    msg.includes("socket")
  );
}

async function withAppwriteRetry<T>(
  fn: () => Promise<T>,
  retryDelaysMs: number[] = [0, 320, 850]
): Promise<T> {
  let lastErr: any;
  for (let i = 0; i < retryDelaysMs.length; i++) {
    if (retryDelaysMs[i] > 0) {
      await new Promise((r) => setTimeout(r, retryDelaysMs[i]));
    }
    try {
      return await fn();
    } catch (err: any) {
      lastErr = err;
      if (!isTransientAppwriteError(err) || i === retryDelaysMs.length - 1) {
        throw err;
      }
    }
  }
  throw lastErr;
}

function applyOrderOverlayToDoc(orderDoc: any): any {
  if (!orderDoc || !orderDoc.$id) return orderDoc;
  const st = getGlobalOrdersCacheState();
  const entry = st.writeOverlayById.get(String(orderDoc.$id));
  if (!entry) return orderDoc;
  if (Date.now() - entry.updatedAtMs > ORDER_WRITE_OVERLAY_TTL_MS) {
    st.writeOverlayById.delete(String(orderDoc.$id));
    return orderDoc;
  }
  return {
    ...orderDoc,
    ...entry.docPatch,
    ...(entry.itemsPatch ? { items: entry.itemsPatch } : {}),
  };
}

function recordOrderWriteThroughOverlay(
  orderId: string,
  docPatch: Record<string, any>,
  itemsPatch?: any[]
): void {
  const cleanId = String(orderId || "").trim();
  if (!cleanId) return;
  const st = getGlobalOrdersCacheState();
  const prev = st.writeOverlayById.get(cleanId);
  const mergedDocPatch = { ...(prev?.docPatch || {}), ...docPatch };
  st.writeOverlayById.set(cleanId, {
    docPatch: mergedDocPatch,
    ...(itemsPatch ? { itemsPatch } : prev?.itemsPatch ? { itemsPatch: prev.itemsPatch } : {}),
    updatedAtMs: Date.now(),
  });

  if (Array.isArray(st.cachedOrdersAll)) {
    st.cachedOrdersAll = st.cachedOrdersAll.map((ord: any) =>
      ord?.$id === cleanId
        ? {
            ...ord,
            ...mergedDocPatch,
            ...(itemsPatch ? { items: itemsPatch } : {}),
          }
        : ord
    );
  }
}

export function getCachedOrdersAllSnapshot(): any[] | null {
  const st = getGlobalOrdersCacheState();
  if (!Array.isArray(st.cachedOrdersAll) || st.cachedOrdersAll.length === 0) return null;
  return st.cachedOrdersAll.map(applyOrderOverlayToDoc);
}

export function invalidateOrdersAdminCache() {
  const st = getGlobalOrdersCacheState();
  st.cachedOrdersTimestamp = 0;
}

/**
 * Lista todos os pedidos para o painel administrativo com seus itens e pagamentos.
 * Otimizado com coalescência de requisições concorrentes e overlay write-through imediato.
 */
export async function listAllOrdersAdmin(statusFilter?: string) {
  const st = getGlobalOrdersCacheState();
  const isAllQuery = !statusFilter || statusFilter === "all";
  const now = Date.now();
  if (
    isAllQuery &&
    st.cachedOrdersAll &&
    now - st.cachedOrdersTimestamp < ORDERS_CACHE_TTL_MS
  ) {
    return st.cachedOrdersAll.map(applyOrderOverlayToDoc);
  }

  if (isAllQuery && st.inFlightListPromise) {
    const shared = await st.inFlightListPromise;
    return shared.map(applyOrderOverlayToDoc);
  }

  const runFetch = async (): Promise<any[]> => {
    const db = getServerDatabases();
    const dbId = APPWRITE_CONFIG.databaseId;
    const cols = APPWRITE_CONFIG.collections;

    const queries = [Query.orderDesc("$createdAt"), Query.limit(250)];
    if (statusFilter && statusFilter !== "all") {
      queries.push(Query.equal("status", statusFilter));
    }

    try {
      const ordersRes = await withAppwriteRetry(() =>
        db.listDocuments(dbId, cols.orders, queries)
      );
      const orderDocs = ordersRes.documents || [];
      if (orderDocs.length === 0) {
        if (isAllQuery) {
          st.cachedOrdersAll = [];
          st.cachedOrdersTimestamp = Date.now();
        }
        return [];
      }

      const orderIds = orderDocs.map((d: any) => d.$id).filter(Boolean);

      // Busca todos os itens e pagamentos vinculados em lotes de até 80 IDs
      const idChunks: string[][] = [];
      for (let i = 0; i < orderIds.length; i += 80) {
        idChunks.push(orderIds.slice(i, i + 80));
      }

      const [itemBatchResults, paymentBatchResults] = await Promise.all([
        Promise.all(
          idChunks.map((chunk) =>
            db
              .listDocuments(dbId, cols.orderItems, [
                Query.equal("order_id", chunk),
                Query.limit(300),
              ])
              .catch(() => ({ documents: [] as any[] }))
          )
        ),
        Promise.all(
          idChunks.map((chunk) =>
            db
              .listDocuments(dbId, cols.payments, [
                Query.equal("order_id", chunk),
                Query.orderDesc("$createdAt"),
                Query.limit(200),
              ])
              .catch(() => ({ documents: [] as any[] }))
          )
        ),
      ]);

      const allItemsRes = { documents: itemBatchResults.flatMap((r) => r.documents || []) };
      const allPaymentsRes = {
        documents: paymentBatchResults.flatMap((r) => r.documents || []),
      };

      const itemsByOrderId = new Map<string, any[]>();
      for (const itemDoc of allItemsRes.documents) {
        const oid = itemDoc.order_id;
        if (!oid) continue;
        const list = itemsByOrderId.get(oid) || [];
        list.push(itemDoc);
        itemsByOrderId.set(oid, list);
      }

      const latestPaymentByOrderId = new Map<string, any>();
      for (const payDoc of allPaymentsRes.documents) {
        const oid = payDoc.order_id;
        if (!oid || latestPaymentByOrderId.has(oid)) continue;
        latestPaymentByOrderId.set(oid, payDoc);
      }

      const enrichedOrders = orderDocs.map((orderDoc: any) =>
        applyOrderOverlayToDoc({
          ...orderDoc,
          items: itemsByOrderId.get(orderDoc.$id) || [],
          payment: latestPaymentByOrderId.get(orderDoc.$id) || null,
        })
      );

      if (isAllQuery) {
        st.cachedOrdersAll = enrichedOrders;
        st.cachedOrdersTimestamp = Date.now();
      }

      return enrichedOrders;
    } catch (err) {
      if (isAllQuery && Array.isArray(st.cachedOrdersAll)) {
        return st.cachedOrdersAll.map(applyOrderOverlayToDoc);
      }
      throw err;
    }
  };

  if (isAllQuery) {
    st.inFlightListPromise = runFetch().finally(() => {
      st.inFlightListPromise = null;
    });
    return st.inFlightListPromise;
  }

  return runFetch();
}

/**
 * Atualiza o status de um pedido e transita o pagamento se necessário.
 */
export async function updateOrderStatusAdmin(orderId: string, newStatus: string) {
  const db = getServerDatabases();
  const dbId = APPWRITE_CONFIG.databaseId;
  const cols = APPWRITE_CONFIG.collections;

  const updatedOrder = await db.updateDocument(dbId, cols.orders, orderId, {
    status: newStatus,
  });

  // Se o pedido foi marcado como pago, atualiza a transação Pix correspondente
  if (newStatus === "paid") {
    const paymentsRes = await db.listDocuments(dbId, cols.payments, [
      Query.equal("order_id", orderId),
      Query.limit(1),
    ]);
    if (paymentsRes.documents.length > 0) {
      await db.updateDocument(dbId, cols.payments, paymentsRes.documents[0].$id, {
        status: "paid",
        paid_at: new Date().toISOString(),
      });
    }
  }

  invalidateOrdersAdminCache();
  return updatedOrder;
}

export interface AdminOrderUpdatePayload {
  status?: string;
  customer_name?: string;
  customer_document?: string;
  customer_email?: string;
  customer_whatsapp?: string;
  subtotal_cents?: number;
  shipping_cents?: number;
  total_cents?: number;
  delivery_address_json?: string;
  manufacturing_sheet_json?: string;
  items?: {
    $id?: string;
    cabinet_name: string;
    color_name: string;
    monitor_name?: string;
    printer_name?: string;
    reader_name?: string;
    unit_price_cents: number;
    quantity: number;
    subtotal_cents: number;
  }[];
  payment_method?: "pix" | "credit_card";
}

/**
 * Atualiza integralmente os dados de um pedido, seus itens e método de pagamento no Appwrite.
 */
export async function updateOrderAdmin(orderId: string, payload: AdminOrderUpdatePayload) {
  const db = getServerDatabases();
  const dbId = APPWRITE_CONFIG.databaseId;
  const cols = APPWRITE_CONFIG.collections;

  const docUpdates: Record<string, any> = {};
  if (payload.status !== undefined) docUpdates.status = payload.status;
  if (payload.customer_name !== undefined) {
    docUpdates.customer_name = String(payload.customer_name || "").slice(0, 128);
  }
  if (payload.customer_document !== undefined) {
    docUpdates.customer_document = String(payload.customer_document || "").slice(0, 64);
  }
  if (payload.customer_email !== undefined) {
    docUpdates.customer_email = String(payload.customer_email || "").slice(0, 128);
  }
  if (payload.customer_whatsapp !== undefined) {
    docUpdates.customer_whatsapp = String(payload.customer_whatsapp || "").slice(0, 64);
  }
  if (payload.subtotal_cents !== undefined) docUpdates.subtotal_cents = payload.subtotal_cents;
  if (payload.shipping_cents !== undefined) docUpdates.shipping_cents = payload.shipping_cents;
  if (payload.total_cents !== undefined) docUpdates.total_cents = payload.total_cents;
  if (payload.delivery_address_json !== undefined) {
    docUpdates.delivery_address_json = serializeDeliveryAddressWithBudget(
      payload.delivery_address_json
    ).json;
  }
  if (payload.manufacturing_sheet_json !== undefined) {
    docUpdates.manufacturing_sheet_json =
      payload.manufacturing_sheet_json.length > 65000
        ? payload.manufacturing_sheet_json.slice(0, 65000)
        : payload.manufacturing_sheet_json;
  }

  // Aplica imediatamente em memória (write-through) para que todas as telas vejam a mudança sem janela de leitura antiga
  recordOrderWriteThroughOverlay(orderId, docUpdates, payload.items);

  let updatedOrder: any;
  try {
    updatedOrder = await withAppwriteRetry(() =>
      db.updateDocument(dbId, cols.orders, orderId, docUpdates)
    );
  } catch (err: any) {
    if (isTransientAppwriteError(err)) {
      // Mantém o estado write-through visível em tempo real e conclui a persistência em background assim que o worker liberar
      void (async () => {
        for (const delay of [2000, 5000, 12000]) {
          await new Promise((r) => setTimeout(r, delay));
          try {
            await db.updateDocument(dbId, cols.orders, orderId, docUpdates);
            return;
          } catch {}
        }
      })();
      updatedOrder = { $id: orderId, ...docUpdates };
    } else {
      getGlobalOrdersCacheState().writeOverlayById.delete(String(orderId));
      throw err;
    }
  }

  // Atualiza itens vinculados se enviados
  if (Array.isArray(payload.items)) {
    const existingItemsRes = await withAppwriteRetry(() =>
      db.listDocuments(dbId, cols.orderItems, [
        Query.equal("order_id", orderId),
        Query.limit(100),
      ])
    );
    const existingIds = new Set(existingItemsRes.documents.map((d: any) => d.$id));
    const incomingIds = new Set(payload.items.map((i) => i.$id).filter(Boolean));

    // Remove itens que foram excluídos na edição
    for (const oldDoc of existingItemsRes.documents) {
      if (!incomingIds.has(oldDoc.$id)) {
        try {
          await db.deleteDocument(dbId, cols.orderItems, oldDoc.$id);
        } catch {}
      }
    }

    // Atualiza ou cria itens
    const persistedItems: any[] = [];
    for (const item of payload.items) {
      const itemData = {
        order_id: orderId,
        cabinet_name: String(item.cabinet_name || "").slice(0, 128),
        color_name: String(item.color_name || "").slice(0, 64),
        monitor_name: String(item.monitor_name || "Nenhum").slice(0, 128),
        printer_name: String(item.printer_name || "Nenhum").slice(0, 128),
        reader_name: String(item.reader_name || "Nenhum").slice(0, 128),
        unit_price_cents: Number(item.unit_price_cents) || 0,
        quantity: Number(item.quantity) || 1,
        subtotal_cents: Number(item.subtotal_cents) || 0,
      };
      if (item.$id && existingIds.has(item.$id)) {
        const savedIt = await withAppwriteRetry(() =>
          db.updateDocument(dbId, cols.orderItems, item.$id!, itemData)
        );
        persistedItems.push(savedIt);
      } else {
        const savedIt = await withAppwriteRetry(() =>
          db.createDocument(dbId, cols.orderItems, ID.unique(), itemData)
        );
        persistedItems.push(savedIt);
      }
    }
    recordOrderWriteThroughOverlay(orderId, docUpdates, persistedItems);
  }

  // Sincroniza pagamento APENAS se valor total, método ou transição explícita para 'paid' foi solicitada
  if (
    payload.total_cents !== undefined ||
    payload.payment_method !== undefined ||
    payload.status === "paid"
  ) {
    try {
      const paymentsRes = await db.listDocuments(dbId, cols.payments, [
        Query.equal("order_id", orderId),
        Query.limit(10),
      ]);
      if (paymentsRes.documents.length > 0) {
        const paymentDoc = paymentsRes.documents[0];
        const payUpdates: Record<string, any> = {};
        if (payload.total_cents !== undefined) payUpdates.amount_cents = payload.total_cents;
        if (payload.payment_method !== undefined)
          payUpdates.payment_method = payload.payment_method;
        if (payload.status === "paid" && paymentDoc.status !== "paid") {
          payUpdates.status = "paid";
          payUpdates.paid_at = new Date().toISOString();
        }
        if (Object.keys(payUpdates).length > 0) {
          await db.updateDocument(dbId, cols.payments, paymentDoc.$id, payUpdates);
        }
      }
    } catch {}
  }

  return updatedOrder;
}

/**
 * Exclui permanentemente um pedido e todos os seus itens e registros de pagamento vinculados no Appwrite.
 */
export async function deleteOrderAdmin(orderId: string) {
  const db = getServerDatabases();
  const dbId = APPWRITE_CONFIG.databaseId;
  const cols = APPWRITE_CONFIG.collections;

  // 1. Buscar e remover order_items vinculados
  try {
    const itemsRes = await db.listDocuments(dbId, cols.orderItems, [
      Query.equal("order_id", orderId),
      Query.limit(100),
    ]);
    for (const itemDoc of itemsRes.documents) {
      await db.deleteDocument(dbId, cols.orderItems, itemDoc.$id);
    }
  } catch (err) {
    console.warn("Aviso ao excluir itens do pedido:", err);
  }

  // 2. Buscar e remover payments vinculados
  try {
    const paymentsRes = await db.listDocuments(dbId, cols.payments, [
      Query.equal("order_id", orderId),
      Query.limit(100),
    ]);
    for (const payDoc of paymentsRes.documents) {
      await db.deleteDocument(dbId, cols.payments, payDoc.$id);
    }
  } catch (err) {
    console.warn("Aviso ao excluir pagamentos do pedido:", err);
  }

  // 3. Excluir o documento principal do pedido
  await db.deleteDocument(dbId, cols.orders, orderId);
  const st = getGlobalOrdersCacheState();
  st.writeOverlayById.delete(String(orderId));
  if (Array.isArray(st.cachedOrdersAll)) {
    st.cachedOrdersAll = st.cachedOrdersAll.filter((o: any) => o?.$id !== orderId);
  }
  invalidateOrdersAdminCache();
  return { deleted: true, orderId };
}


