import { isOdooConfigured } from "./odooClient";
import { OdooSyncSummary, syncProductionBoardWithOdoo } from "./odooSyncService";
import {
  beginLocalBoardWrite,
  isOrderLockedByRecentLocalMutation,
  recordLocalOrderMutationLock,
  waitForLocalBoardWritesToSettle,
} from "./odooMutationLocks";

export {
  beginLocalBoardWrite,
  isOrderLockedByRecentLocalMutation,
  recordLocalOrderMutationLock,
  waitForLocalBoardWritesToSettle,
};

export const ODOO_AUTO_SYNC_INTERVAL_MS = 10 * 60 * 1000; // 10 minutos
const AUTO_SYNC_MIN_GAP_MS = 9.5 * 60 * 1000; // 9m30s de proteção contra disparos simultâneos de múltiplas telas

interface GlobalOdooAutoSyncState {
  inFlightPromise: Promise<OdooSyncSummary> | null;
  lastSyncedAtMs: number;
  lastSyncedAtIso: string | null;
  nextSyncAtIso: string | null;
  lastSummaryText: string | null;
  lastError: string | null;
  daemonStarted: boolean;
  intervalHandle: ReturnType<typeof setInterval> | null;
}

function getGlobalState(): GlobalOdooAutoSyncState {
  const g = globalThis as unknown as {
    __totemOdooAutoSyncSingleton?: GlobalOdooAutoSyncState;
  };
  if (!g.__totemOdooAutoSyncSingleton) {
    g.__totemOdooAutoSyncSingleton = {
      inFlightPromise: null,
      lastSyncedAtMs: 0,
      lastSyncedAtIso: null,
      nextSyncAtIso: null,
      lastSummaryText: null,
      lastError: null,
      daemonStarted: false,
      intervalHandle: null,
    };
  }
  return g.__totemOdooAutoSyncSingleton;
}

export interface OdooAutoSyncPublicStatus {
  enabled: boolean;
  intervalMinutes: number;
  isSyncing: boolean;
  lastSyncedAt: string | null;
  nextSyncAt: string | null;
  lastSummaryText: string | null;
  lastError: string | null;
}

export function getOdooAutoSyncStatus(): OdooAutoSyncPublicStatus {
  const st = getGlobalState();
  const enabled = isOdooConfigured();
  return {
    enabled,
    intervalMinutes: 10,
    isSyncing: Boolean(st.inFlightPromise),
    lastSyncedAt: st.lastSyncedAtIso,
    nextSyncAt:
      st.nextSyncAtIso ||
      (enabled
        ? new Date(
            (st.lastSyncedAtMs || Date.now()) + ODOO_AUTO_SYNC_INTERVAL_MS
          ).toISOString()
        : null),
    lastSummaryText: st.lastSummaryText,
    lastError: st.lastError,
  };
}

export async function runCoalescedOdooSync(options?: {
  syncColumnsLayout?: boolean;
  createMissingFromOdoo?: boolean;
  moveMissingActiveToDispatched?: boolean;
  actor?: string;
  auto?: boolean;
}): Promise<{
  skipped: boolean;
  summary: OdooSyncSummary | null;
  status: OdooAutoSyncPublicStatus;
}> {
  const st = getGlobalState();
  if (!isOdooConfigured()) {
    return { skipped: true, summary: null, status: getOdooAutoSyncStatus() };
  }

  // Se uma sincronização já está em andamento, reaproveita a mesma execução (evita concorrência)
  if (st.inFlightPromise) {
    const existing = await st.inFlightPromise;
    return { skipped: false, summary: existing, status: getOdooAutoSyncStatus() };
  }

  // Para disparos automáticos (timer servidor ou heartbeat de múltiplas TVs), respeita janela mínima de ~10 min
  if (
    options?.auto &&
    st.lastSyncedAtMs > 0 &&
    Date.now() - st.lastSyncedAtMs < AUTO_SYNC_MIN_GAP_MS
  ) {
    return { skipped: true, summary: null, status: getOdooAutoSyncStatus() };
  }

  const runPromise = (async () => {
    try {
      await waitForLocalBoardWritesToSettle(4000);
      const actorLabel =
        options?.actor || (options?.auto ? "Auto-Sync Odoo (10m)" : "Marcenaria / Sync Odoo");
      const summary = await syncProductionBoardWithOdoo({
        syncColumnsLayout: options?.syncColumnsLayout === true,
        createMissingFromOdoo: options?.createMissingFromOdoo !== false,
        moveMissingActiveToDispatched: options?.moveMissingActiveToDispatched !== false,
        actor: actorLabel,
      });
      const now = Date.now();
      st.lastSyncedAtMs = now;
      st.lastSyncedAtIso = new Date(now).toISOString();
      st.nextSyncAtIso = new Date(now + ODOO_AUTO_SYNC_INTERVAL_MS).toISOString();
      st.lastSummaryText = `${summary.movedCount} movido(s), ${summary.createdCount} novo(s), ${summary.dispatchedCount} despachado(s)`;
      st.lastError = null;

      if (
        !options?.auto ||
        summary.movedCount > 0 ||
        summary.createdCount > 0 ||
        summary.dispatchedCount > 0 ||
        summary.reorderedCount > 0 ||
        (summary.mirroredCount || 0) > 0
      ) {
        try {
          const { publishProductionRealtimeEvent } = await import(
            "@/lib/production/productionRealtimeHub"
          );
          publishProductionRealtimeEvent({
            type: "odoo_synced",
            actor: actorLabel,
            summary: `Odoo sincronizado (${st.lastSummaryText})`,
          });
        } catch {}
      }

      return summary;
    } catch (err: any) {
      st.lastError = String(err?.message || "Falha na sincronização Odoo");
      st.nextSyncAtIso = new Date(Date.now() + ODOO_AUTO_SYNC_INTERVAL_MS).toISOString();
      throw err;
    } finally {
      st.inFlightPromise = null;
    }
  })();

  st.inFlightPromise = runPromise;
  const summary = await runPromise;
  return { skipped: false, summary, status: getOdooAutoSyncStatus() };
}

/**
 * Inicia (apenas 1 vez por processo Node.js em produção) o agendador automático
 * de sincronização com o Odoo a cada 10 minutos.
 */
export function ensureOdooAutoSyncDaemon(): OdooAutoSyncPublicStatus {
  const st = getGlobalState();
  if (
    st.daemonStarted ||
    process.env.NEXT_PHASE === "phase-production-build" ||
    !isOdooConfigured()
  ) {
    return getOdooAutoSyncStatus();
  }

  st.daemonStarted = true;
  st.nextSyncAtIso = new Date(Date.now() + ODOO_AUTO_SYNC_INTERVAL_MS).toISOString();

  // Warmup inicial suave 35s após subir o servidor caso ainda não tenha sincronizado
  const warmup = setTimeout(() => {
    if (st.lastSyncedAtMs === 0 && isOdooConfigured()) {
      void runCoalescedOdooSync({
        auto: true,
        syncColumnsLayout: false,
        createMissingFromOdoo: true,
        moveMissingActiveToDispatched: true,
        actor: "Auto-Sync Odoo (10m)",
      }).catch((err) => {
        console.warn("[ODOO_AUTO_SYNC] Falha no warmup inicial:", err?.message || err);
      });
    }
  }, 35_000);
  (warmup as any)?.unref?.();

  const handle = setInterval(() => {
    if (!isOdooConfigured()) return;
    void runCoalescedOdooSync({
      auto: true,
      syncColumnsLayout: false,
      createMissingFromOdoo: true,
      moveMissingActiveToDispatched: true,
      actor: "Auto-Sync Odoo (10m)",
    }).catch((err) => {
      console.warn("[ODOO_AUTO_SYNC] Erro no ciclo automático de 10 min:", err?.message || err);
    });
  }, ODOO_AUTO_SYNC_INTERVAL_MS);
  (handle as any)?.unref?.();
  st.intervalHandle = handle;

  return getOdooAutoSyncStatus();
}
