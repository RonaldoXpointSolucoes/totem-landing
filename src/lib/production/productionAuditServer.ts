import { Query } from "node-appwrite";
import { APPWRITE_CONFIG } from "@/lib/appwrite/config";
import { getServerDatabases } from "@/lib/appwrite/server";
import {
  APP_SETTINGS_COLLECTION_ID,
  ensureAppSettingsCollection,
} from "@/modules/shipping/correiosSettingsPersistence";
import { logEcosystemEvent, queryEcosystemLogs } from "@/lib/logging/ecosystemLogger";
import { ProductionAuditEntry, ProductionAuditScope } from "./productionAudit";

export const PRODUCTION_AUDIT_DOC_ID = "production_audit_logs_v1";
const MAX_BOARD_AUDIT_LOGS = 160;
const MAX_AUDIT_JSON_CHARS = 58_000; // Margem segura abaixo do limite 65.535 chars do Appwrite
const AUDIT_CACHE_TTL_MS = 30_000;

let cachedBoardAuditLogs: ProductionAuditEntry[] | null = null;
let cachedBoardAuditAtMs = 0;

function hasUsableAppwriteServerConfig(): boolean {
  const key = (
    process.env.APPWRITE_API_KEY !== undefined
      ? process.env.APPWRITE_API_KEY
      : APPWRITE_CONFIG.apiKey || ""
  ).trim();
  return Boolean(key && !key.includes("placeholder"));
}

function normalizeAuditList(raw: unknown): ProductionAuditEntry[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((item): item is ProductionAuditEntry => Boolean(item && typeof item === "object" && (item as any).action))
    .slice(0, MAX_BOARD_AUDIT_LOGS);
}

export async function loadProductionBoardAuditLogs(options?: {
  forceRefresh?: boolean;
}): Promise<ProductionAuditEntry[]> {
  if (
    !options?.forceRefresh &&
    cachedBoardAuditLogs &&
    Date.now() - cachedBoardAuditAtMs < AUDIT_CACHE_TTL_MS
  ) {
    return cachedBoardAuditLogs;
  }

  let list: ProductionAuditEntry[] = cachedBoardAuditLogs ? [...cachedBoardAuditLogs] : [];

  if (hasUsableAppwriteServerConfig()) {
    try {
      const ready = await ensureAppSettingsCollection();
      if (ready) {
        const db = getServerDatabases();
        const doc = await db.getDocument(
          APPWRITE_CONFIG.databaseId,
          APP_SETTINGS_COLLECTION_ID,
          PRODUCTION_AUDIT_DOC_ID
        );
        if (doc?.value_json) {
          const parsed = JSON.parse(String(doc.value_json));
          list = normalizeAuditList(parsed?.entries ?? parsed);
        }
      }
    } catch (err: any) {
      if (err?.code !== 404 && err?.type !== "document_not_found") {
        console.warn("[PRODUCTION_AUDIT] Aviso ao ler logs do Appwrite:", err?.message || err);
      }
    }
  }

  cachedBoardAuditLogs = list;
  cachedBoardAuditAtMs = Date.now();
  return list;
}

export async function appendProductionAuditLogs(entries: ProductionAuditEntry[]): Promise<void> {
  if (!Array.isArray(entries) || entries.length === 0) return;

  // 1. Espelha imediatamente no ecosystemLogger (para aparecer no /admin/logs também)
  for (const entry of entries) {
    try {
      logEcosystemEvent({
        category: "orders",
        level: "info",
        action: entry.action,
        target: entry.orderNumber
          ? `Pedido #${entry.orderNumber}${entry.customerName ? ` (${entry.customerName})` : ""}`
          : entry.customerName || "Quadro CNC /produção",
        details: entry.details,
        actor: entry.actor,
        metadata: {
          scope: entry.scope,
          orderId: entry.orderId,
          orderNumber: entry.orderNumber,
          changes: entry.changes,
        },
      });
    } catch {}
  }

  // 2. Persiste na coleção `app_settings` do Appwrite (imune a redeploys do Coolify e limitado a <= 58k chars)
  try {
    const existing = await loadProductionBoardAuditLogs({
      forceRefresh: cachedBoardAuditLogs === null,
    });
    const seen = new Set(existing.map((e) => e.id));
    const fresh = entries.filter((e) => !seen.has(e.id));
    if (fresh.length === 0) return;

    const merged = [...fresh, ...existing].slice(0, MAX_BOARD_AUDIT_LOGS);
    const nowIso = new Date().toISOString();
    let payloadStr = JSON.stringify({
      updatedAt: nowIso,
      entries: merged,
    });
    while (payloadStr.length > MAX_AUDIT_JSON_CHARS && merged.length > 15) {
      merged.splice(Math.max(10, merged.length - 15), 15);
      payloadStr = JSON.stringify({
        updatedAt: nowIso,
        entries: merged,
      });
    }

    cachedBoardAuditLogs = merged;
    cachedBoardAuditAtMs = Date.now();

    if (!hasUsableAppwriteServerConfig()) return;
    const ready = await ensureAppSettingsCollection();
    if (!ready) return;

    const db = getServerDatabases();
    const auditPayload = {
      key: PRODUCTION_AUDIT_DOC_ID,
      value_json: payloadStr,
      updated_at: nowIso,
    };

    try {
      await db.updateDocument(
        APPWRITE_CONFIG.databaseId,
        APP_SETTINGS_COLLECTION_ID,
        PRODUCTION_AUDIT_DOC_ID,
        auditPayload
      );
    } catch (err: any) {
      if (err?.code === 404 || err?.type === "document_not_found") {
        await db.createDocument(
          APPWRITE_CONFIG.databaseId,
          APP_SETTINGS_COLLECTION_ID,
          PRODUCTION_AUDIT_DOC_ID,
          auditPayload
        );
      } else {
        throw err;
      }
    }
  } catch (err: any) {
    console.warn("[PRODUCTION_AUDIT] Aviso ao gravar auditoria no Appwrite:", err?.message || err);
  }
}

/**
 * Mescla logs globais do quadro + histórico embutido nos pedidos + logs recentes do ecossistema.
 */
export async function queryCombinedProductionAuditLogs(params?: {
  scope?: string;
  orderId?: string;
  search?: string;
  limit?: number;
}): Promise<ProductionAuditEntry[]> {
  const boardLogs = await loadProductionBoardAuditLogs({ forceRefresh: false });
  const map = new Map<string, ProductionAuditEntry>();
  for (const item of boardLogs) {
    map.set(item.id, item);
  }

  // Hidrata eventos armazenados nos últimos pedidos do Appwrite
  if (hasUsableAppwriteServerConfig()) {
    try {
      const db = getServerDatabases();
      const res = await db.listDocuments(
        APPWRITE_CONFIG.databaseId,
        APPWRITE_CONFIG.collections.orders,
        [Query.orderDesc("$updatedAt"), Query.limit(60)]
      );
      for (const ord of res.documents) {
        let parsedAddr: any = {};
        try {
          parsedAddr = ord.delivery_address_json ? JSON.parse(String(ord.delivery_address_json)) : {};
        } catch {}
        const execAudit: any[] = Array.isArray(parsedAddr?.executionOrder?.auditLog)
          ? parsedAddr.executionOrder.auditLog
          : [];
        for (const a of execAudit) {
          if (!a || typeof a !== "object" || !a.id) continue;
          if (!map.has(String(a.id))) {
            map.set(String(a.id), {
              id: String(a.id),
              at: String(a.at || ord.$updatedAt || new Date().toISOString()),
              actor: String(a.actor || "Marcenaria CNC"),
              scope: (a.scope as ProductionAuditScope) || "card",
              action: String(a.action || "Alteração no Card"),
              orderId: String(a.orderId || ord.$id),
              orderNumber: String(a.orderNumber || ord.order_number || ""),
              customerName: String(a.customerName || ord.customer_name || ""),
              details: String(a.details || ""),
              ...(Array.isArray(a.changes) ? { changes: a.changes } : {}),
            });
          }
        }
      }
    } catch {}
  }

  // Inclui eventos de pedidos do ecosystemLogger caso existam no disco
  try {
    const eco = queryEcosystemLogs({ category: "orders", limit: 80 });
    for (const ev of eco.logs) {
      if (String(ev.target || "").includes("TOT-TEST-ONLY")) continue;
      if (!ev.action?.toLowerCase().includes("marcenaria") && !ev.action?.toLowerCase().includes("lista") && !ev.action?.toLowerCase().includes("odoo") && !ev.action?.toLowerCase().includes("corte") && !ev.action?.toLowerCase().includes("equipe")) {
        continue;
      }
      if (!map.has(ev.id)) {
        map.set(ev.id, {
          id: ev.id,
          at: ev.timestamp,
          actor: ev.actor,
          scope: (ev.metadata?.scope as ProductionAuditScope) || "card",
          action: ev.action,
          ...(ev.metadata?.orderId ? { orderId: String(ev.metadata.orderId) } : {}),
          ...(ev.metadata?.orderNumber ? { orderNumber: String(ev.metadata.orderNumber) } : {}),
          customerName: ev.target,
          details: ev.details,
          ...(Array.isArray(ev.metadata?.changes) ? { changes: ev.metadata.changes } : {}),
        });
      }
    }
  } catch {}

  let all = Array.from(map.values()).sort(
    (a, b) => new Date(b.at).getTime() - new Date(a.at).getTime()
  );

  if (params?.scope && params.scope !== "all") {
    all = all.filter((e) => e.scope === params.scope);
  }
  if (params?.orderId) {
    all = all.filter(
      (e) => e.orderId === params.orderId || e.orderNumber === params.orderId
    );
  }
  if (params?.search) {
    const q = params.search.trim().toLowerCase();
    all = all.filter((e) => {
      const hay = [
        e.actor,
        e.action,
        e.orderNumber,
        e.customerName,
        e.details,
        ...(e.changes || []).map((c) => `${c.label} ${c.from || ""} ${c.to || ""}`),
      ]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();
      return hay.includes(q);
    });
  }

  const limit = Math.max(10, Math.min(300, Number(params?.limit) || 120));
  return all.slice(0, limit);
}
