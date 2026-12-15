export type ProductionRealtimeEventType =
  | "connected"
  | "presence_changed"
  | "order_updated"
  | "order_created"
  | "column_reordered"
  | "columns_updated"
  | "team_updated"
  | "odoo_synced";

export interface ProductionRealtimeEvent {
  id: string;
  revision: number;
  type: ProductionRealtimeEventType;
  actor: string;
  actorUserKey?: string;
  at: string;
  summary: string;
  orderId?: string;
  orderNumber?: string;
  connectedClients: number;
}

interface RealtimeClientSubscriber {
  id: string;
  userKey: string;
  label: string;
  connectedAt: string;
  send: (sseChunk: string) => void;
}

interface ProductionRealtimeHubState {
  revision: number;
  clients: Map<string, RealtimeClientSubscriber>;
  recentEvents: ProductionRealtimeEvent[];
  odooSyncTimer: ReturnType<typeof setInterval> | null;
  isOdooAutoSyncRunning: boolean;
  lastOdooAutoSyncAtMs: number;
}

const GLOBAL_KEY = "__totemProductionRealtimeHub_v1";
const ODOO_AUTO_SYNC_INTERVAL_MS = 18_000;

function getHubState(): ProductionRealtimeHubState {
  const g = globalThis as unknown as Record<string, ProductionRealtimeHubState | undefined>;
  if (!g[GLOBAL_KEY]) {
    g[GLOBAL_KEY] = {
      revision: 1,
      clients: new Map(),
      recentEvents: [],
      odooSyncTimer: null,
      isOdooAutoSyncRunning: false,
      lastOdooAutoSyncAtMs: 0,
    };
  }
  return g[GLOBAL_KEY]!;
}

function formatSseMessage(eventName: string, data: unknown): string {
  return `event: ${eventName}\ndata: ${JSON.stringify(data)}\n\n`;
}

function broadcastRawChunk(hub: ProductionRealtimeHubState, chunk: string): void {
  const deadIds: string[] = [];
  for (const [id, client] of hub.clients.entries()) {
    try {
      client.send(chunk);
    } catch {
      deadIds.push(id);
    }
  }
  for (const deadId of deadIds) {
    hub.clients.delete(deadId);
  }
}

export function publishProductionRealtimeEvent(input: {
  type: ProductionRealtimeEventType;
  actor: string;
  actorUserKey?: string;
  summary: string;
  orderId?: string;
  orderNumber?: string;
}): ProductionRealtimeEvent {
  const hub = getHubState();
  hub.revision += 1;

  const ev: ProductionRealtimeEvent = {
    id: `rt_${hub.revision}_${Date.now().toString(36)}`,
    revision: hub.revision,
    type: input.type,
    actor: String(input.actor || "Marcenaria CNC").trim().slice(0, 64),
    ...(input.actorUserKey ? { actorUserKey: String(input.actorUserKey).slice(0, 64) } : {}),
    at: new Date().toISOString(),
    summary: String(input.summary || "Quadro atualizado").trim().slice(0, 220),
    ...(input.orderId ? { orderId: String(input.orderId) } : {}),
    ...(input.orderNumber ? { orderNumber: String(input.orderNumber) } : {}),
    connectedClients: hub.clients.size,
  };

  hub.recentEvents = [ev, ...hub.recentEvents].slice(0, 40);

  if (hub.clients.size > 0) {
    broadcastRawChunk(hub, formatSseMessage("production_update", ev));
  }

  return ev;
}

async function runBackgroundOdooDeltaSync(): Promise<void> {
  const hub = getHubState();
  if (hub.clients.size === 0 || hub.isOdooAutoSyncRunning) return;
  if (Date.now() - hub.lastOdooAutoSyncAtMs < 10_000) return;

  hub.isOdooAutoSyncRunning = true;
  hub.lastOdooAutoSyncAtMs = Date.now();
  try {
    const { isOdooConfigured } = await import("@/lib/odoo/odooClient");
    if (!isOdooConfigured()) return;

    const { syncProductionBoardWithOdoo } = await import("@/lib/odoo/odooSyncService");
    await syncProductionBoardWithOdoo({
      syncColumnsLayout: false,
      createMissingFromOdoo: true,
      moveMissingActiveToDispatched: true,
      actor: "Odoo 18 (Tempo Real)",
    });
  } catch {
    // Falha transitória de rede com Odoo não interrompe o loop SSE
  } finally {
    hub.isOdooAutoSyncRunning = false;
  }
}

function ensureOdooBackgroundLoop(hub: ProductionRealtimeHubState): void {
  if (hub.clients.size === 0) {
    if (hub.odooSyncTimer) {
      clearInterval(hub.odooSyncTimer);
      hub.odooSyncTimer = null;
    }
    return;
  }

  if (!hub.odooSyncTimer) {
    hub.odooSyncTimer = setInterval(() => {
      void runBackgroundOdooDeltaSync();
    }, ODOO_AUTO_SYNC_INTERVAL_MS);
  }

  // Ao abrir o quadro, dispara conciliação imediata com o Odoo se a última ocorreu há >12s
  if (Date.now() - hub.lastOdooAutoSyncAtMs > 12_000) {
    setTimeout(() => {
      void runBackgroundOdooDeltaSync();
    }, 1200);
  }
}

export function subscribeProductionRealtimeClient(params: {
  userKey: string;
  label: string;
  send: (sseChunk: string) => void;
}): {
  clientId: string;
  revision: number;
  connectedClients: number;
  unsubscribe: () => void;
} {
  const hub = getHubState();
  const clientId = `cli_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;

  hub.clients.set(clientId, {
    id: clientId,
    userKey: params.userKey || "default",
    label: params.label || "Marcenaria",
    connectedAt: new Date().toISOString(),
    send: params.send,
  });

  ensureOdooBackgroundLoop(hub);

  const welcomeEvent: ProductionRealtimeEvent = {
    id: `rt_init_${clientId}`,
    revision: hub.revision,
    type: "connected",
    actor: params.label || "Marcenaria",
    actorUserKey: params.userKey,
    at: new Date().toISOString(),
    summary: "Conectado em tempo real",
    connectedClients: hub.clients.size,
  };

  try {
    params.send(formatSseMessage("connected", welcomeEvent));
  } catch {}

  // Notifica contagem de terminais ativos aos demais computadores
  const presencePayload: ProductionRealtimeEvent = {
    id: `rt_pres_${Date.now().toString(36)}`,
    revision: hub.revision,
    type: "presence_changed",
    actor: params.label || "Marcenaria",
    actorUserKey: params.userKey,
    at: new Date().toISOString(),
    summary: `${hub.clients.size} tela(s) online`,
    connectedClients: hub.clients.size,
  };
  broadcastRawChunk(hub, formatSseMessage("presence", presencePayload));

  return {
    clientId,
    revision: hub.revision,
    connectedClients: hub.clients.size,
    unsubscribe: () => {
      if (!hub.clients.has(clientId)) return;
      hub.clients.delete(clientId);
      ensureOdooBackgroundLoop(hub);
      if (hub.clients.size > 0) {
        const leavePayload: ProductionRealtimeEvent = {
          id: `rt_leave_${Date.now().toString(36)}`,
          revision: hub.revision,
          type: "presence_changed",
          actor: params.label || "Marcenaria",
          at: new Date().toISOString(),
          summary: `${hub.clients.size} tela(s) online`,
          connectedClients: hub.clients.size,
        };
        broadcastRawChunk(hub, formatSseMessage("presence", leavePayload));
      }
    },
  };
}

export function getProductionRealtimeSnapshot() {
  const hub = getHubState();
  return {
    revision: hub.revision,
    connectedClients: hub.clients.size,
    recentEvents: hub.recentEvents.slice(0, 15),
  };
}
