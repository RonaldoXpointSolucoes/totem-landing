import { getOrderWithDetails, listAllOrdersAdmin, updateOrderAdmin } from "@/lib/appwrite/server";
import { getAllLocalOrders, updateLocalOrderAdmin } from "@/lib/orders/orderStore";
import { normalizeLocalOrderToConsolidated } from "@/lib/orders/loadConsolidatedOrders";
import { loadProductionWorkshopConfig } from "./productionConfig";
import {
  PRODUCTION_STAGE_COLUMNS,
  ProductionStageColumnDef,
  resolveOrderProductionStage,
} from "./productionStages";
import {
  ProductionWipSnapshot,
  StageHistoryEntry,
  classifyDemandLevel,
  resolveOrderEntryDateIso,
} from "./productionAnalytics";

function countOrderUnits(order: any): number {
  const items = Array.isArray(order?.items) ? order.items : [];
  return (
    items.reduce((acc: number, it: any) => acc + Math.max(1, Number(it?.quantity) || 1), 0) || 1
  );
}

/**
 * Calcula quantos pedidos e unidades estão exatamente neste instante em cada fila da produção
 * (Pré-produção, Em Produção CNC, Projetar, etc.) para registrar carga na entrada de novos cards.
 */
export async function computeCurrentWorkshopWipSnapshot(options?: {
  columns?: ReadonlyArray<ProductionStageColumnDef>;
  excludeOrderIdOrNumber?: string;
  source?: ProductionWipSnapshot["source"];
}): Promise<ProductionWipSnapshot> {
  const columns =
    options?.columns && options.columns.length > 0
      ? options.columns
      : (await loadProductionWorkshopConfig().catch(() => null))?.columns ||
        PRODUCTION_STAGE_COLUMNS;

  let allOrders: any[] = [];
  try {
    allOrders = await listAllOrdersAdmin();
  } catch {
    allOrders = [];
  }

  const seenNumbers = new Set(allOrders.map((o) => String(o.order_number || "")));
  for (const lo of getAllLocalOrders()) {
    if (!seenNumbers.has(lo.orderNumber)) {
      allOrders.push(normalizeLocalOrderToConsolidated(lo));
    }
  }

  const stageCounts: Record<string, number> = {};
  for (const col of columns) stageCounts[col.key] = 0;

  let designOrders = 0;
  let designUnits = 0;
  let preProductionOrders = 0;
  let preProductionUnits = 0;
  let inProductionOrders = 0;
  let inProductionUnits = 0;
  let readyOrders = 0;
  let readyUnits = 0;
  let activeTotalOrders = 0;
  let activeTotalUnits = 0;

  for (const ord of allOrders) {
    if (
      options?.excludeOrderIdOrNumber &&
      (ord.$id === options.excludeOrderIdOrNumber ||
        ord.order_number === options.excludeOrderIdOrNumber)
    ) {
      continue;
    }

    const st = String(ord.status || "");
    if (
      st === "awaiting_payment" ||
      st === "cancelled" ||
      st === "custom_rejected" ||
      st === "delivered"
    ) {
      continue;
    }

    const stage = resolveOrderProductionStage(ord, columns);
    if (!stage) continue;

    const units = countOrderUnits(ord);
    stageCounts[stage] = (stageCounts[stage] || 0) + 1;

    const colDef = columns.find((c) => c.key === stage);
    const linked = colDef?.linkedOrderStatus;

    if (stage === "design") {
      designOrders += 1;
      designUnits += units;
    } else if (stage === "pre_production" || (linked === "paid" && stage !== "design")) {
      preProductionOrders += 1;
      preProductionUnits += units;
    } else if (stage === "in_production" || linked === "in_production") {
      inProductionOrders += 1;
      inProductionUnits += units;
    } else if (
      stage === "ready_collection" ||
      stage === "ready_pickup" ||
      linked === "ready"
    ) {
      readyOrders += 1;
      readyUnits += units;
    }

    if (stage !== "dispatched" && st !== "shipped" && linked !== "shipped") {
      activeTotalOrders += 1;
      activeTotalUnits += units;
    }
  }

  const capacityRef =
    columns
      .filter((c) => c.key !== "dispatched" && c.linkedOrderStatus !== "shipped")
      .reduce((acc, c) => acc + Math.max(1, c.wipLimit || 10), 0) || 32;

  const capacityRatioPct = Math.round((activeTotalOrders / capacityRef) * 100);

  return {
    capturedAt: new Date().toISOString(),
    source: options?.source || "live_entry",
    designOrders,
    designUnits,
    preProductionOrders,
    preProductionUnits,
    inProductionOrders,
    inProductionUnits,
    readyOrders,
    readyUnits,
    activeTotalOrders,
    activeTotalUnits,
    capacityReferenceUnits: capacityRef,
    capacityRatioPct,
    demandLevel: classifyDemandLevel(capacityRatioPct),
    stageCounts,
  };
}

/**
 * Atualiza de forma idempotente `enteredQueueAt`, `entryWipSnapshot` e o histórico
 * `stageHistory[]` quando um pedido entra ou troca de lista na Marcenaria.
 */
export function applyStageTransitionTelemetry(
  existingAddress: Record<string, any> | null,
  params: {
    targetStage: string;
    targetStageTitle?: string;
    columns?: ReadonlyArray<ProductionStageColumnDef>;
    wipSnapshot: ProductionWipSnapshot;
    actor: string;
    orderCreatedAtIso?: string;
    note?: string;
  }
): Record<string, any> {
  const baseAddr =
    existingAddress && typeof existingAddress === "object" ? { ...existingAddress } : {};
  const prevExec =
    baseAddr.executionOrder && typeof baseAddr.executionOrder === "object"
      ? { ...baseAddr.executionOrder }
      : {};

  const nowIso = new Date().toISOString();
  const nowMs = Date.parse(nowIso);
  const cols = params.columns || PRODUCTION_STAGE_COLUMNS;
  const targetCol = cols.find((c) => c.key === params.targetStage);
  const targetTitle = params.targetStageTitle || targetCol?.title || params.targetStage;

  const prevHistory: StageHistoryEntry[] = Array.isArray(prevExec.stageHistory)
    ? prevExec.stageHistory.map((h: any) => ({ ...h }))
    : [];

  const enteredQueueAt =
    prevExec.enteredQueueAt ||
    resolveOrderEntryDateIso({
      delivery_address: baseAddr,
      $createdAt: params.orderCreatedAtIso,
    });

  const entryWipSnapshot: ProductionWipSnapshot =
    prevExec.entryWipSnapshot || params.wipSnapshot;

  // Se o histórico estava vazio mas o pedido já existia antes em outra etapa, fecha etapa anterior sinteticamente
  if (prevHistory.length === 0) {
    const prevStageKey = String(prevExec.productionStage || "").trim();
    const entryMs = Date.parse(enteredQueueAt);
    if (prevStageKey && prevStageKey !== params.targetStage && !Number.isNaN(entryMs)) {
      const prevCol = cols.find((c) => c.key === prevStageKey);
      prevHistory.push({
        id: `stg_${entryMs}_${prevStageKey}`,
        stageKey: prevStageKey,
        stageTitle: prevCol?.title || prevStageKey,
        enteredAt: new Date(entryMs).toISOString(),
        exitedAt: nowIso,
        durationMs: Math.max(0, nowMs - entryMs),
        actor: prevExec.productionUpdatedBy || "Sistema",
        entryWip: entryWipSnapshot,
      });
    }
  } else {
    const lastIdx = prevHistory.length - 1;
    const last = prevHistory[lastIdx];
    if (last && !last.exitedAt && last.stageKey !== params.targetStage) {
      const lastStartMs = Date.parse(last.enteredAt);
      last.exitedAt = nowIso;
      last.durationMs = Number.isNaN(lastStartMs) ? 0 : Math.max(0, nowMs - lastStartMs);
    }
  }

  const lastEntry = prevHistory[prevHistory.length - 1];
  if (!lastEntry || lastEntry.stageKey !== params.targetStage || lastEntry.exitedAt) {
    prevHistory.push({
      id: `stg_${nowMs}_${params.targetStage}`,
      stageKey: params.targetStage,
      stageTitle: targetTitle,
      enteredAt: nowIso,
      exitedAt: null,
      durationMs: null,
      actor: params.actor.slice(0, 60),
      entryWip: params.wipSnapshot,
      ...(params.note ? { note: params.note.slice(0, 160) } : {}),
    });
  }

  // Limita histórico a 30 passagens mantendo JSON leve no Appwrite
  const trimmedHistory = prevHistory.slice(-30);

  return {
    ...baseAddr,
    executionOrder: {
      ...prevExec,
      enteredQueueAt,
      entryWipSnapshot,
      stageHistory: trimmedHistory,
      productionStage: params.targetStage,
      productionUpdatedAt: nowIso,
      productionUpdatedBy: params.actor.slice(0, 60),
      updatedAt: nowIso,
    },
  };
}

/**
 * Grava automaticamente `enteredQueueAt`, `entryWipSnapshot` e transição em `stageHistory`
 * quando o pedido é pago (via Mercado Pago / Pix / Admin) ou muda de etapa no Escritório.
 */
export async function stampOrderStageTelemetryInAppwrite(params: {
  orderIdOrNumber: string;
  targetStatus: string;
  actor: string;
  explicitStageKey?: string;
}): Promise<void> {
  if (
    ["awaiting_payment", "cancelled", "custom_rejected"].includes(params.targetStatus)
  ) {
    return;
  }

  const workshopConfig = await loadProductionWorkshopConfig().catch(() => null);
  const columns = workshopConfig?.columns || PRODUCTION_STAGE_COLUMNS;
  const details = await getOrderWithDetails(params.orderIdOrNumber).catch(() => null);
  if (!details?.order) return;

  const orderDoc = details.order;
  let existingAddr: Record<string, any> = {};
  try {
    existingAddr = orderDoc.delivery_address_json
      ? JSON.parse(String(orderDoc.delivery_address_json))
      : {};
  } catch {
    existingAddr = {};
  }

  const resolvedStage =
    params.explicitStageKey ||
    resolveOrderProductionStage(
      {
        ...orderDoc,
        status: params.targetStatus,
        delivery_address: existingAddr,
      },
      columns
    );
  if (!resolvedStage) return;

  const wipSnapshot = await computeCurrentWorkshopWipSnapshot({
    columns,
    excludeOrderIdOrNumber: orderDoc.$id,
    source: existingAddr?.executionOrder?.entryWipSnapshot
      ? "stage_transition"
      : "live_entry",
  });

  const nextAddr = applyStageTransitionTelemetry(existingAddr, {
    targetStage: resolvedStage,
    columns,
    wipSnapshot,
    actor: params.actor,
    orderCreatedAtIso: orderDoc.$createdAt,
  });

  const serialized = JSON.stringify(nextAddr);
  if (serialized.length <= 65000) {
    await updateOrderAdmin(orderDoc.$id, {
      delivery_address_json: serialized,
    }).catch(() => {});
  }

  const orderNum = String(orderDoc.order_number || params.orderIdOrNumber);
  updateLocalOrderAdmin(orderNum, {
    deliveryAddress: nextAddr as any,
  });
}
