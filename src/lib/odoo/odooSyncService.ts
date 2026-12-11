import {
  getOrderWithDetails,
  invalidateOrdersAdminCache,
  listAllOrdersAdmin,
  saveOrderWithSnapshot,
  updateOrderAdmin,
} from "@/lib/appwrite/server";
import {
  findOrderByNumber,
  getAllLocalOrders,
  saveLocalOrder,
  updateLocalOrderAdmin,
} from "@/lib/orders/orderStore";
import { loadConsolidatedOrders } from "@/lib/orders/loadConsolidatedOrders";
import {
  loadProductionWorkshopConfig,
  saveProductionColumns,
} from "@/lib/production/productionConfig";
import {
  PRODUCTION_STAGE_COLUMNS,
  ProductionStageColumnDef,
  ProductionStageKey,
  buildStatusUpdateForProductionStage,
  isOrderPaymentConfirmed,
  resolveOrderProductionStage,
} from "@/lib/production/productionStages";
import {
  computeCurrentWorkshopWipSnapshot,
  applyStageTransitionTelemetry,
} from "@/lib/production/productionTelemetryServer";
import { mergeProductionExecutionPatch } from "@/lib/production/sanitizeOrderForProduction";
import { logEcosystemEvent } from "@/lib/logging/ecosystemLogger";
import {
  OdooTaskRecord,
  createOdooTask,
  fetchOdooProjectStages,
  fetchOdooProjectTasks,
  isOdooConfigured,
  updateOdooTask,
} from "./odooClient";
import {
  ODOO_ACTIVE_WORKSHOP_STAGE_IDS,
  buildOdooTaskCreatePayloadFromOrder,
  mapOdooStageToProductionStage,
  normalizeOdooMatchName,
  parseOdooTaskIntoOrderPayload,
  resolveOdooStageIdForProductionStage,
} from "./odooStageMap";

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

function getCanonicalSyncColumns(
  currentColumns?: ReadonlyArray<ProductionStageColumnDef>
): ProductionStageColumnDef[] {
  const existingMap = new Map(
    (Array.isArray(currentColumns) ? currentColumns : []).map((c) => [c.key, c])
  );
  const canonicalKeys = new Set(PRODUCTION_STAGE_COLUMNS.map((c) => c.key));

  const orderedCanonical = PRODUCTION_STAGE_COLUMNS.map((defCol) => {
    const existing = existingMap.get(defCol.key);
    if (!existing) return { ...defCol };
    return {
      ...existing,
      odooStageId: existing.odooStageId ?? defCol.odooStageId,
      linkedOrderStatus: existing.linkedOrderStatus || defCol.linkedOrderStatus,
    };
  });

  // Preserva quaisquer colunas customizadas extras criadas manualmente além das 8 oficiais
  const extraCols = (Array.isArray(currentColumns) ? currentColumns : []).filter(
    (c) => !canonicalKeys.has(c.key)
  );

  // Mantém extras antes de `dispatched` para não quebrar fluxo
  if (extraCols.length === 0) return orderedCanonical;
  const dispatchedIdx = orderedCanonical.findIndex((c) => c.key === "dispatched");
  if (dispatchedIdx === -1) return [...orderedCanonical, ...extraCols];
  return [
    ...orderedCanonical.slice(0, dispatchedIdx),
    ...extraCols,
    ...orderedCanonical.slice(dispatchedIdx),
  ];
}

function sortOdooColumnTasks(tasks: OdooTaskRecord[]): OdooTaskRecord[] {
  return [...tasks].sort((a, b) => {
    const pa = Number(b.priority || 0) - Number(a.priority || 0);
    if (pa !== 0) return pa;
    const sa = Number(a.sequence || 0) - Number(b.sequence || 0);
    if (sa !== 0) return sa;
    return a.id - b.id;
  });
}

function isSameCopyMarker(a: string, b: string): boolean {
  const hasCopyA = /\bcopia\b/i.test(normalizeOdooMatchName(a));
  const hasCopyB = /\bcopia\b/i.test(normalizeOdooMatchName(b));
  return hasCopyA === hasCopyB;
}

function findMatchingOrderForTask(
  task: OdooTaskRecord,
  orders: any[],
  usedOrderIds: Set<string>
): any | null {
  const available = orders.filter((o) => !usedOrderIds.has(String(o.$id || o.order_number)));

  // 1. Link explícito por odooTaskId
  const byOdooId = available.find((o) => {
    const addr = safeParseJson(o.delivery_address || o.delivery_address_json);
    return Number(addr?.executionOrder?.odooTaskId) === task.id;
  });
  if (byOdooId) return byOdooId;

  // 2. Referência direta por número de pedido (#TOT-xxxx)
  const blob = `${task.name} ${task.descriptionHtml}`;
  const orderNumMatch = blob.match(/\b((?:TOT|CUST)-\d{4}-[A-Z0-9]+)\b/i);
  if (orderNumMatch) {
    const targetNum = orderNumMatch[1].toUpperCase();
    const byNum = available.find(
      (o) => String(o.order_number || "").toUpperCase() === targetNum
    );
    if (byNum) return byNum;
  }

  // 3. Match exato normalizado do nome do cliente
  const normTask = normalizeOdooMatchName(task.name);
  if (!normTask) return null;

  const byExactName = available.find(
    (o) =>
      normalizeOdooMatchName(o.customer_name) === normTask &&
      String(o.status || "") !== "awaiting_payment" &&
      String(o.status || "") !== "cancelled"
  );
  if (byExactName) return byExactName;

  // 4. Match por prefixo / token principal forte (ex: "Robson" <-> "Robson Horizontal")
  const normTaskNoCopy = normTask.replace(/\bcopia\b/g, "").trim();
  const byPrefix = available.find((o) => {
    const st = String(o.status || "");
    if (st === "awaiting_payment" || st === "cancelled" || st === "custom_rejected") {
      return false;
    }
    if (!isSameCopyMarker(o.customer_name, task.name)) return false;
    const normOrder = normalizeOdooMatchName(o.customer_name).replace(/\bcopia\b/g, "").trim();
    if (!normOrder || normOrder.length < 5) return false;
    if (normTaskNoCopy === normOrder) return true;
    const firstWordOrder = normOrder.split(" ")[0] || "";
    const firstWordTask = normTaskNoCopy.split(" ")[0] || "";
    if (firstWordOrder.length >= 5 && firstWordOrder === firstWordTask) {
      // Evita falso positivo quando o segundo nome é completamente diferente
      const secondOrder = normOrder.split(" ")[1] || "";
      const secondTask = normTaskNoCopy.split(" ")[1] || "";
      if (!secondOrder || secondOrder === "horizontal" || secondTask === "horizontal" || secondOrder === secondTask) {
        return true;
      }
    }
    return false;
  });

  return byPrefix || null;
}

export interface OdooSyncSummary {
  ok: boolean;
  odooTasksFetched: number;
  activeOdooCardsCount: number;
  columnsCount: number;
  movedCount: number;
  reorderedCount: number;
  createdCount: number;
  dispatchedCount: number;
  linkedArchiveCount: number;
  details: {
    moved: Array<{ orderNumber: string; customerName: string; from: string; to: string; odooTaskId: number }>;
    created: Array<{ orderNumber: string; customerName: string; stage: string; odooTaskId: number }>;
    dispatched: Array<{ orderNumber: string; customerName: string; previousStage: string; odooTaskId?: number }>;
  };
}

/**
 * Executa sincronização completa Odoo -> Totem Pro:
 * - Garante a estrutura alinhada das colunas no Appwrite
 * - Atualiza posição (coluna + sequence/priority) dos cards existentes conforme o Odoo
 * - Cria novos cards que entraram no Odoo nas colunas ativas
 * - Move para `dispatched` pedidos ativos locais ausentes das colunas ativas do Odoo
 */
export async function syncProductionBoardWithOdoo(options?: {
  syncColumnsLayout?: boolean;
  createMissingFromOdoo?: boolean;
  moveMissingActiveToDispatched?: boolean;
  actor?: string;
}): Promise<OdooSyncSummary> {
  if (!isOdooConfigured()) {
    throw new Error("ODOO_API_KEY não configurada no backend.");
  }

  const actor = options?.actor || "Sincronização Odoo";
  const syncColumnsLayout = options?.syncColumnsLayout !== false;
  const createMissingFromOdoo = options?.createMissingFromOdoo !== false;
  const moveMissingActiveToDispatched = options?.moveMissingActiveToDispatched !== false;

  const workshopConfig = await loadProductionWorkshopConfig({ forceRefresh: true });
  let activeColumns = workshopConfig.columns;

  if (syncColumnsLayout) {
    const mergedCols = getCanonicalSyncColumns(workshopConfig.columns);
    const savedCfg = await saveProductionColumns(mergedCols, actor, workshopConfig.boardTitle);
    activeColumns = savedCfg.columns;
  }

  const [, { tasks: odooAllTasks }] = await Promise.all([
    fetchOdooProjectStages().catch(() => []),
    fetchOdooProjectTasks({ includeArchived: false, topLevelOnly: true }),
  ]);

  // Separa os cards que estão nas colunas ativas de fluxo (252, 285, 316, 253, 255, 256, 282)
  const activeOdooTasks = odooAllTasks.filter(
    (t) => t.stageId !== null && ODOO_ACTIVE_WORKSHOP_STAGE_IDS.has(t.stageId)
  );
  // Demais cards do Odoo (ex: Acompanhamento Entrega 269, Manifestação 270, meses anteriores)
  const nonActiveOdooTasks = odooAllTasks.filter(
    (t) => t.stageId === null || !ODOO_ACTIVE_WORKSHOP_STAGE_IDS.has(t.stageId)
  );

  // Calcula posição visual (0, 1, 2...) dentro de cada coluna ativa do Odoo
  const tasksByStage = new Map<number, OdooTaskRecord[]>();
  for (const t of activeOdooTasks) {
    if (!t.stageId) continue;
    const arr = tasksByStage.get(t.stageId) || [];
    arr.push(t);
    tasksByStage.set(t.stageId, arr);
  }
  const taskColumnRankMap = new Map<number, number>();
  for (const [, list] of tasksByStage.entries()) {
    const sorted = sortOdooColumnTasks(list);
    sorted.forEach((t, idx) => {
      taskColumnRankMap.set(t.id, idx);
    });
  }

  invalidateOrdersAdminCache();
  const { allConsolidated } = await loadConsolidatedOrders();
  const wipSnapshot = await computeCurrentWorkshopWipSnapshot({
    columns: activeColumns,
    source: "stage_transition",
  }).catch(() => null);

  const usedOrderIds = new Set<string>();
  const movedDetails: OdooSyncSummary["details"]["moved"] = [];
  const createdDetails: OdooSyncSummary["details"]["created"] = [];
  const dispatchedDetails: OdooSyncSummary["details"]["dispatched"] = [];
  let reorderedCount = 0;
  let linkedArchiveCount = 0;

  // 1. Processa todos os cards ATIVOS do Odoo primeiro (prioridade máxima de vínculo)
  for (const task of activeOdooTasks) {
    const targetStageKey = mapOdooStageToProductionStage(
      task.stageId,
      task.stageName,
      activeColumns
    );
    const columnRank = taskColumnRankMap.get(task.id) ?? task.sequence;
    const matchedOrder = findMatchingOrderForTask(task, allConsolidated, usedOrderIds);

    if (matchedOrder) {
      const orderKey = String(matchedOrder.$id || matchedOrder.order_number);
      usedOrderIds.add(orderKey);

      const currentStageKey =
        resolveOrderProductionStage(matchedOrder, activeColumns) || "design";
      const prevAddr = safeParseJson(
        matchedOrder.delivery_address || matchedOrder.delivery_address_json
      );
      const prevExec = prevAddr?.executionOrder || {};
      const statusUpdate = buildStatusUpdateForProductionStage(
        matchedOrder,
        targetStageKey,
        activeColumns
      );

      const stageChanged = currentStageKey !== targetStageKey;
      const rankChanged =
        Number(prevExec.sortOrder) !== columnRank ||
        Number(prevExec.odooTaskId) !== task.id ||
        Number(prevExec.odooStageId) !== Number(task.stageId) ||
        String(prevExec.odooPriority || "") !== task.priority;

      // Atualiza nome curto apenas quando for importação manual sem alteração de nome real do site
      const parsedOdoo = parseOdooTaskIntoOrderPayload(task, activeColumns);
      const isManualImport = prevAddr?.manualImportSource === "projetos_totem_gabinetes";
      const shouldUpdateCustomerName =
        isManualImport &&
        normalizeOdooMatchName(matchedOrder.customer_name) === "robson" &&
        task.name.toLowerCase().includes("horizontal");

      if (stageChanged || rankChanged || shouldUpdateCustomerName) {
        let baseAddrForPatch = prevAddr;
        if (stageChanged && wipSnapshot) {
          baseAddrForPatch = applyStageTransitionTelemetry(prevAddr, {
            targetStage: targetStageKey,
            columns: activeColumns,
            wipSnapshot,
            actor,
            orderCreatedAtIso: matchedOrder.$createdAt,
            note: `Sincronizado da etapa "${task.stageName}" do Odoo (#${task.id}).`,
          });
        }

        const mergedAddr = mergeProductionExecutionPatch(baseAddrForPatch, {
          productionStage: targetStageKey,
          operatorName: actor,
          executionOrderPatch: {
            odooTaskId: task.id,
            odooStageId: task.stageId,
            odooStageName: task.stageName,
            odooSequence: task.sequence,
            odooPriority: task.priority,
            sortOrder: columnRank,
            odooSyncedAt: new Date().toISOString(),
            ...(task.dateDeadline ? { deadlineDate: task.dateDeadline.slice(0, 10) } : {}),
            ...(parsedOdoo.priority === "urgent" ? { priority: "urgent" } : {}),
          },
          ...(parsedOdoo.priority === "urgent"
            ? { trelloCard: { priority: "urgent" } }
            : {}),
        });

        const serializedAddr = JSON.stringify(mergedAddr);
        if (matchedOrder.$id && !String(matchedOrder.$id).startsWith("ord_")) {
          await updateOrderAdmin(matchedOrder.$id, {
            ...(statusUpdate.nextStatus !== matchedOrder.status
              ? { status: statusUpdate.nextStatus }
              : {}),
            ...(shouldUpdateCustomerName ? { customer_name: task.name } : {}),
            delivery_address_json: serializedAddr,
          });
        }
        updateLocalOrderAdmin(matchedOrder.order_number, {
          ...(statusUpdate.nextStatus !== matchedOrder.status
            ? { status: statusUpdate.nextStatus as any }
            : {}),
          deliveryAddress: mergedAddr as any,
        });

        if (stageChanged) {
          movedDetails.push({
            orderNumber: String(matchedOrder.order_number),
            customerName: shouldUpdateCustomerName ? task.name : String(matchedOrder.customer_name),
            from: currentStageKey,
            to: targetStageKey,
            odooTaskId: task.id,
          });
        } else {
          reorderedCount++;
        }
      }
      continue;
    }

    // Novo card existente no Odoo que ainda não está no Totem-Landing
    if (!createMissingFromOdoo) continue;

    const parsed = parseOdooTaskIntoOrderPayload(task, activeColumns);
    const nowIso = new Date().toISOString();
    const initialHistory = [
      {
        id: `stg_odoo_${task.id}_${Date.now()}`,
        stageKey: parsed.stageKey,
        stageTitle:
          activeColumns.find((c) => c.key === parsed.stageKey)?.title || task.stageName,
        enteredAt: `${parsed.originalEntryDate}T12:00:00.000Z`,
        exitedAt: null,
        durationMs: null,
        actor: "Odoo Sync",
        ...(wipSnapshot ? { entryWip: wipSnapshot } : {}),
      },
    ];

    const deliveryAddressPayload: any = {
      cep: "",
      street: "Importado automaticamente do Odoo (Projeto 62)",
      number: "S/N",
      complement: "",
      neighborhood: "",
      city: "",
      state: "",
      customerNotes: parsed.customerNotes,
      manualImportSource: "odoo_project_62",
      originalEntryDate: parsed.originalEntryDate,
      executionOrder: {
        priority: parsed.priority,
        technicianName: "",
        deadlineDate: parsed.deadlineDate,
        productionStage: parsed.stageKey,
        productionUpdatedAt: nowIso,
        productionUpdatedBy: actor,
        enteredQueueAt: `${parsed.originalEntryDate}T12:00:00.000Z`,
        ...(wipSnapshot ? { entryWipSnapshot: wipSnapshot } : {}),
        stageHistory: initialHistory,
        odooTaskId: task.id,
        odooStageId: task.stageId,
        odooStageName: task.stageName,
        odooSequence: task.sequence,
        odooPriority: task.priority,
        sortOrder: columnRank,
        odooSyncedAt: nowIso,
        technicalHtml: task.descriptionHtml || "",
        trelloCard: {
          assignedOperator: "",
          priority: parsed.priority,
          dueDate: parsed.deadlineDate,
          checklist: [
            {
              id: "chk_cnc_1",
              text: "1. Corte de chapas MDF na Router CNC e acabamento de bordas",
              done: ["ready_collection", "ready_pickup", "dispatched"].includes(parsed.stageKey),
            },
            {
              id: "chk_cnc_2",
              text: "2. Conferir abertura da Tela, furação VESA e rasgo da Impressora",
              done: ["ready_collection", "ready_pickup", "dispatched"].includes(parsed.stageKey),
            },
            {
              id: "chk_cnc_3",
              text: "3. Conferir Kit (Coolers, Botão, Régua, Cabos, Chaves e Parafusos)",
              done: ["ready_collection", "ready_pickup", "dispatched"].includes(parsed.stageKey),
            },
            {
              id: "chk_cnc_4",
              text: "4. Embalagem protegida com cantoneiras e identificação do cliente",
              done: ["ready_collection", "ready_pickup", "dispatched"].includes(parsed.stageKey),
            },
          ],
          comments: [
            {
              id: `cmt_odoo_${task.id}`,
              author: "Odoo 18 Sync",
              text: `Importado de "${task.stageName}" (Odoo #${task.id} • Entrada ${parsed.originalEntryDate}). Etiquetas: ${
                task.tagNames.length > 0 ? task.tagNames.join(" • ") : "Nenhuma"
              }${parsed.cleanDescriptionText ? `\n\nDetalhes:\n${parsed.cleanDescriptionText}` : ""}`,
              createdAt: nowIso,
            },
          ],
          updatedAt: nowIso,
        },
      },
    };

    const sheetsPayload = [
      {
        itemIndex: 0,
        cabinetModelName: parsed.cabinetName,
        colorName: parsed.colorName,
        screenSpecs: parsed.monitorName,
        printerSpecs: parsed.printerName,
        scannerSpecs: parsed.readerName,
        customizationNotes: parsed.customerNotes,
        customerNotes: parsed.customerNotes,
        isKit: parsed.isKit,
        status: parsed.status,
      },
    ];

    const saved = await saveOrderWithSnapshot({
      orderNumber: parsed.orderNumber,
      customer: {
        personType: /ltda|cnpj|me\b|epp\b|clube|industria|comercio|solucoes/i.test(
          parsed.customerName
        )
          ? "company"
          : "individual",
        name: parsed.customerName,
        document: "A confirmar",
        email: "odoo-sync@xpoint.local",
        whatsapp: "A confirmar",
      },
      deliveryAddress: deliveryAddressPayload,
      shippingMethod: parsed.shippingMethod,
      subtotalCents: 0,
      shippingCents: 0,
      totalCents: 0,
      status: parsed.status as any,
      manufacturingSheetJson: JSON.stringify(sheetsPayload),
      items: [
        {
          cabinetName: parsed.cabinetName,
          colorName: parsed.colorName,
          monitorName: parsed.monitorName,
          printerName: parsed.printerName,
          readerName: parsed.readerName,
          quantity: parsed.quantity,
          unitPriceCents: 0,
          subtotalCents: 0,
        },
      ],
      payment: {
        provider: "manual_odoo",
        amountCents: 0,
        status: "paid",
        pixCode: `ODOO-${task.id}`,
        expiresAt: nowIso,
        method: "pix",
      },
    });

    usedOrderIds.add(saved.orderId);
    createdDetails.push({
      orderNumber: parsed.orderNumber,
      customerName: parsed.customerName,
      stage: parsed.stageKey,
      odooTaskId: task.id,
    });
  }

  // 2. Concilia pedidos que estavam em etapas ativas no Totem mas NÃO estão em etapas ativas do Odoo
  // (ou foram movidos para ACOMPANHAMENTO ENTREGA / mês concluído)
  if (moveMissingActiveToDispatched) {
    for (const order of allConsolidated) {
      const orderKey = String(order.$id || order.order_number);
      if (usedOrderIds.has(orderKey)) continue;

      const status = String(order.status || "");
      if (["awaiting_payment", "cancelled", "custom_rejected"].includes(status)) continue;

      const currentStageKey = resolveOrderProductionStage(order, activeColumns) || "design";
      const archiveMatch = findMatchingOrderForTaskInList(order, nonActiveOdooTasks);
      if (archiveMatch) linkedArchiveCount++;

      // Se já está em dispatched/shipped/delivered, apenas garante o vínculo `odooTaskId` se achou no arquivo
      const prevAddr = safeParseJson(order.delivery_address || order.delivery_address_json);
      if (currentStageKey === "dispatched" && (status === "shipped" || status === "delivered")) {
        if (archiveMatch && !prevAddr?.executionOrder?.odooTaskId) {
          const patched = mergeProductionExecutionPatch(prevAddr, {
            executionOrderPatch: {
              odooTaskId: archiveMatch.id,
              odooStageId: archiveMatch.stageId,
              odooStageName: archiveMatch.stageName,
              odooSyncedAt: new Date().toISOString(),
            },
          });
          if (order.$id && !String(order.$id).startsWith("ord_")) {
            await updateOrderAdmin(order.$id, {
              delivery_address_json: JSON.stringify(patched),
            }).catch(() => {});
          }
          updateLocalOrderAdmin(order.order_number, { deliveryAddress: patched as any });
        }
        continue;
      }

      // Pedido ainda estava em produção/coleta/retirada no Totem mas saiu das filas ativas do Odoo -> Despachado!
      let baseAddrForPatch = prevAddr;
      if (wipSnapshot) {
        baseAddrForPatch = applyStageTransitionTelemetry(prevAddr, {
          targetStage: "dispatched",
          columns: activeColumns,
          wipSnapshot,
          actor,
          orderCreatedAtIso: order.$createdAt,
          note: archiveMatch
            ? `Movido para Despachado conforme Odoo ("${archiveMatch.stageName}", #${archiveMatch.id}).`
            : "Ausente das listas ativas do Odoo — marcado como Despachado.",
        });
      }

      const mergedAddr = mergeProductionExecutionPatch(baseAddrForPatch, {
        productionStage: "dispatched",
        operatorName: actor,
        executionOrderPatch: {
          ...(archiveMatch
            ? {
                odooTaskId: archiveMatch.id,
                odooStageId: archiveMatch.stageId,
                odooStageName: archiveMatch.stageName,
              }
            : {}),
          odooSyncedAt: new Date().toISOString(),
        },
      });

      const nextStatus = status === "delivered" ? "delivered" : "shipped";
      const serializedAddr = JSON.stringify(mergedAddr);

      if (order.$id && !String(order.$id).startsWith("ord_")) {
        await updateOrderAdmin(order.$id, {
          status: nextStatus,
          delivery_address_json: serializedAddr,
        });
      }
      updateLocalOrderAdmin(order.order_number, {
        status: nextStatus as any,
        deliveryAddress: mergedAddr as any,
      });

      dispatchedDetails.push({
        orderNumber: String(order.order_number),
        customerName: String(order.customer_name || "Cliente"),
        previousStage: currentStageKey,
        ...(archiveMatch ? { odooTaskId: archiveMatch.id } : {}),
      });
    }
  }

  invalidateOrdersAdminCache();

  try {
    logEcosystemEvent({
      category: "orders",
      level: "info",
      action: "Sincronização Odoo Concluída",
      target: "Projeto 62 (TOTEM / GABINETES)",
      details: `Movidos: ${movedDetails.length}, Reordenados: ${reorderedCount}, Criados: ${createdDetails.length}, Despachados: ${dispatchedDetails.length}.`,
      actor,
    });
  } catch {}

  return {
    ok: true,
    odooTasksFetched: odooAllTasks.length,
    activeOdooCardsCount: activeOdooTasks.length,
    columnsCount: activeColumns.length,
    movedCount: movedDetails.length,
    reorderedCount,
    createdCount: createdDetails.length,
    dispatchedCount: dispatchedDetails.length,
    linkedArchiveCount,
    details: {
      moved: movedDetails,
      created: createdDetails,
      dispatched: dispatchedDetails,
    },
  };
}

function findMatchingOrderForTaskInList(order: any, tasks: OdooTaskRecord[]): OdooTaskRecord | null {
  const addr = safeParseJson(order.delivery_address || order.delivery_address_json);
  const linkedId = Number(addr?.executionOrder?.odooTaskId);
  if (linkedId > 0) {
    const exactId = tasks.find((t) => t.id === linkedId);
    if (exactId) return exactId;
  }

  const orderNum = String(order.order_number || "").toUpperCase();
  if (orderNum) {
    const byNum = tasks.find(
      (t) =>
        t.name.toUpperCase().includes(orderNum) ||
        t.descriptionHtml.toUpperCase().includes(orderNum)
    );
    if (byNum) return byNum;
  }

  const normOrder = normalizeOdooMatchName(order.customer_name);
  if (!normOrder) return null;
  const byName = tasks.find(
    (t) =>
      normalizeOdooMatchName(t.name) === normOrder &&
      isSameCopyMarker(order.customer_name, t.name)
  );
  return byName || null;
}

/**
 * Garante que um pedido pago no site possua card espelhado no Odoo 18 (Projeto 62).
 */
export async function ensureOdooTaskForOrder(params: {
  orderIdOrNumber: string;
  targetStageKey?: ProductionStageKey;
  actor?: string;
}): Promise<{ ok: boolean; odooTaskId?: number; skipped?: string }> {
  if (!isOdooConfigured()) {
    return { ok: false, skipped: "odoo_not_configured" };
  }

  try {
    const det = await getOrderWithDetails(params.orderIdOrNumber).catch(() => null);
    const localMatch = findOrderByNumber(params.orderIdOrNumber);
    const order: any = det
      ? { ...det.order, items: det.items || [], payment: det.payment || null }
      : localMatch;

    if (!order) return { ok: false, skipped: "order_not_found" };

    const status = String(order.status || "");
    if (!isOrderPaymentConfirmed(order) && status !== "awaiting_custom_analysis") {
      return { ok: false, skipped: "order_not_paid" };
    }

    const addr = safeParseJson(order.delivery_address || order.delivery_address_json);
    const existingTaskId = Number(addr?.executionOrder?.odooTaskId);
    if (existingTaskId > 0) {
      return { ok: true, odooTaskId: existingTaskId };
    }

    const config = await loadProductionWorkshopConfig().catch(() => null);
    const activeColumns = config?.columns || PRODUCTION_STAGE_COLUMNS;

    const stageKey =
      params.targetStageKey ||
      resolveOrderProductionStage(order, activeColumns) ||
      "design";

    // Antes de criar, verifica se já não existe card no Odoo com esse order_number
    const orderNum = String(order.order_number || order.$id || "").trim();
    const { tasks } = await fetchOdooProjectTasks({ includeArchived: false, topLevelOnly: true });
    const existingInOdoo = tasks.find(
      (t) =>
        (orderNum && t.name.toUpperCase().includes(orderNum.toUpperCase())) ||
        normalizeOdooMatchName(t.name) === normalizeOdooMatchName(order.customer_name)
    );

    let odooTaskId = existingInOdoo?.id || 0;
    const odooStageId = resolveOdooStageIdForProductionStage(stageKey, activeColumns);

    if (!odooTaskId) {
      const createPayload = buildOdooTaskCreatePayloadFromOrder({
        order,
        targetStageKey: stageKey,
        columns: activeColumns,
      });
      odooTaskId = await createOdooTask(createPayload);
    }

    if (odooTaskId > 0) {
      const mergedAddr = mergeProductionExecutionPatch(addr, {
        productionStage: stageKey,
        operatorName: params.actor || "Integração Odoo",
        executionOrderPatch: {
          odooTaskId,
          odooStageId,
          odooSyncedAt: new Date().toISOString(),
        },
      });
      const serialized = JSON.stringify(mergedAddr);
      if (det?.order?.$id) {
        await updateOrderAdmin(det.order.$id, {
          delivery_address_json: serialized,
        }).catch(() => {});
      }
      if (order.order_number || order.orderNumber) {
        updateLocalOrderAdmin(String(order.order_number || order.orderNumber), {
          deliveryAddress: mergedAddr as any,
        });
      }
      invalidateOrdersAdminCache();
    }

    return { ok: true, odooTaskId };
  } catch (err: any) {
    console.warn("[ODOO] Erro não bloqueante ao garantir task no Odoo:", err?.message || err);
    return { ok: false, skipped: err?.message || "odoo_error" };
  }
}

/**
 * Empurra movimentação de etapa, prioridade, prazo ou posição para o Odoo.
 */
export async function syncOrderChangesToOdoo(params: {
  order: any;
  targetStageKey?: ProductionStageKey;
  sequence?: number;
  priority?: "urgent" | "normal";
  deadlineDate?: string | null;
  columns?: ReadonlyArray<ProductionStageColumnDef>;
  actor?: string;
}): Promise<{ ok: boolean; odooTaskId?: number }> {
  if (!isOdooConfigured()) return { ok: false };

  try {
    const addr = safeParseJson(params.order?.delivery_address || params.order?.delivery_address_json);
    let odooTaskId = Number(addr?.executionOrder?.odooTaskId);

    if (!odooTaskId && params.order?.order_number) {
      const ensured = await ensureOdooTaskForOrder({
        orderIdOrNumber: String(params.order.$id || params.order.order_number),
        targetStageKey: params.targetStageKey,
        actor: params.actor,
      });
      odooTaskId = Number(ensured.odooTaskId || 0);
    }

    if (!odooTaskId) return { ok: false };

    const activeCols =
      params.columns ||
      (await loadProductionWorkshopConfig().catch(() => null))?.columns ||
      PRODUCTION_STAGE_COLUMNS;

    const patch: Partial<{
      stage_id: number;
      sequence: number;
      priority: "0" | "1";
      date_deadline: string | false;
    }> = {};

    if (params.targetStageKey) {
      patch.stage_id = resolveOdooStageIdForProductionStage(params.targetStageKey, activeCols);
    }
    if (typeof params.sequence === "number" && Number.isFinite(params.sequence)) {
      patch.sequence = Math.max(0, Math.round(params.sequence));
    }
    if (params.priority) {
      patch.priority = params.priority === "urgent" ? "1" : "0";
    }
    if (params.deadlineDate !== undefined) {
      patch.date_deadline =
        params.deadlineDate && /^\d{4}-\d{2}-\d{2}/.test(params.deadlineDate)
          ? params.deadlineDate.slice(0, 10)
          : false;
    }

    if (Object.keys(patch).length > 0) {
      await updateOdooTask(odooTaskId, patch);
    }

    return { ok: true, odooTaskId };
  } catch (err: any) {
    console.warn("[ODOO] Erro ao sincronizar atualização de card:", err?.message || err);
    return { ok: false };
  }
}

/**
 * Reordena os cards dentro de uma coluna no Appwrite e espelha `sequence` + `priority` no Odoo.
 */
export async function reorderProductionColumnAndOdoo(params: {
  stageKey: ProductionStageKey;
  orderedOrderIds: string[];
  actor?: string;
}): Promise<{ ok: boolean; updatedCount: number; odooUpdatedCount: number }> {
  const actor = params.actor || "Marcenaria CNC";
  const workshopConfig = await loadProductionWorkshopConfig().catch(() => null);
  const activeCols = workshopConfig?.columns || PRODUCTION_STAGE_COLUMNS;
  const targetOdooStageId = resolveOdooStageIdForProductionStage(params.stageKey, activeCols);

  const allOrders = await listAllOrdersAdmin().catch(() => []);
  const localOrders = getAllLocalOrders();
  const byKey = new Map<string, any>();
  for (const o of allOrders) {
    byKey.set(String(o.$id), o);
    byKey.set(String(o.order_number), o);
  }
  for (const lo of localOrders) {
    if (!byKey.has(lo.id)) byKey.set(lo.id, lo);
    if (!byKey.has(lo.orderNumber)) byKey.set(lo.orderNumber, lo);
  }

  let updatedCount = 0;
  let odooUpdatedCount = 0;

  for (let idx = 0; idx < params.orderedOrderIds.length; idx++) {
    const oid = String(params.orderedOrderIds[idx] || "").trim();
    if (!oid) continue;
    const match = byKey.get(oid) || (await getOrderWithDetails(oid).catch(() => null))?.order;
    if (!match) continue;

    const prevAddr = safeParseJson(match.delivery_address || match.delivery_address_json || match.deliveryAddress);
    const mergedAddr = mergeProductionExecutionPatch(prevAddr, {
      productionStage: params.stageKey,
      operatorName: actor,
      executionOrderPatch: {
        sortOrder: idx,
        odooSequence: idx,
        odooStageId: targetOdooStageId,
        odooSyncedAt: new Date().toISOString(),
      },
    });

    const serialized = JSON.stringify(mergedAddr);
    if (match.$id && !String(match.$id).startsWith("ord_")) {
      await updateOrderAdmin(match.$id, { delivery_address_json: serialized }).catch(() => {});
    }
    if (match.order_number || match.orderNumber) {
      updateLocalOrderAdmin(String(match.order_number || match.orderNumber), {
        deliveryAddress: mergedAddr as any,
      });
    }
    updatedCount++;

    const odooTaskId = Number(mergedAddr?.executionOrder?.odooTaskId);
    if (odooTaskId > 0 && isOdooConfigured()) {
      const prio: "0" | "1" =
        mergedAddr?.executionOrder?.priority === "urgent" ||
        mergedAddr?.executionOrder?.odooPriority === "1"
          ? "1"
          : "0";
      const okOdoo = await updateOdooTask(odooTaskId, {
        stage_id: targetOdooStageId,
        sequence: idx,
        priority: prio,
      }).catch(() => false);
      if (okOdoo) odooUpdatedCount++;
    }
  }

  invalidateOrdersAdminCache();
  return { ok: true, updatedCount, odooUpdatedCount };
}
