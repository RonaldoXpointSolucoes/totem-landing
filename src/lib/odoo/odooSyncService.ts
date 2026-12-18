import {
  getOrderWithDetails,
  invalidateOrdersAdminCache,
  listAllOrdersAdmin,
  saveOrderWithSnapshot,
  updateOrderAdmin,
} from "@/lib/appwrite/server";
import {
  serializeDeliveryAddressWithBudget,
  stripBloatedHtmlAttributes,
} from "@/lib/appwrite/deliveryAddressBudget";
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
import {
  appendCardAuditEntriesToExec,
  createProductionAuditEntry,
  ProductionAuditEntry,
} from "@/lib/production/productionAudit";
import { appendProductionAuditLogs } from "@/lib/production/productionAuditServer";
import { publishProductionRealtimeEvent } from "@/lib/production/productionRealtimeHub";
import { logEcosystemEvent } from "@/lib/logging/ecosystemLogger";
import { isOrderLockedByRecentLocalMutation } from "./odooMutationLocks";
import {
  OdooTaskRecord,
  createOdooTask,
  fetchOdooProjectStages,
  fetchOdooProjectTasks,
  isOdooConfigured,
  resolveOdooTagIdsByNames,
  updateOdooTask,
} from "./odooClient";
import {
  OdooAttachmentRecord,
  extractInlineWebImageIdsFromHtml,
  fetchOdooAttachmentsForTasks,
  rewriteOdooDescriptionHtmlImages,
} from "./odooAttachments";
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
  const existingCols = Array.isArray(currentColumns) ? currentColumns : [];
  if (existingCols.length === 0) {
    return PRODUCTION_STAGE_COLUMNS.map((c) => ({ ...c }));
  }

  const canonicalMap = new Map(PRODUCTION_STAGE_COLUMNS.map((c) => [c.key, c]));
  const existingKeys = new Set(existingCols.map((c) => c.key));

  // Preserva integralmente a ordem, título, cor, limite WIP e estado dobrado (`collapsed`) definidos localmente
  const preservedExisting = existingCols.map((col) => {
    const defCol = canonicalMap.get(col.key);
    if (!defCol) return { ...col };
    return {
      ...col,
      odooStageId: col.odooStageId ?? defCol.odooStageId,
      linkedOrderStatus: col.linkedOrderStatus || defCol.linkedOrderStatus,
    };
  });

  // Apenas injeta colunas oficiais faltantes caso o quadro local ainda não as possua
  const missingCanonical = PRODUCTION_STAGE_COLUMNS.filter((c) => !existingKeys.has(c.key)).map(
    (c) => ({ ...c })
  );

  return [...preservedExisting, ...missingCanonical];
}

function parseTimestampMs(raw?: string | null): number {
  if (!raw || typeof raw !== "string") return 0;
  const trimmed = raw.trim();
  if (!trimmed) return 0;
  const normalized = trimmed.includes("T") ? trimmed : `${trimmed.replace(" ", "T")}Z`;
  const parsed = Date.parse(normalized);
  return Number.isFinite(parsed) ? parsed : 0;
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
  mirroredCount?: number;
  errors?: Array<{ odooTaskId?: number; customerName: string; error: string }>;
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
  const syncErrors: Array<{ odooTaskId?: number; customerName: string; error: string }> = [];
  const perCardAuditEntries: ProductionAuditEntry[] = [];
  let reorderedCount = 0;
  let linkedArchiveCount = 0;
  let mirroredCount = 0;

  // Pré-processa HTML (reescrevendo `/web/image/{id}` para proxy autenticado) e busca anexos do Odoo em lote
  const rewrittenDescByTaskId = new Map<number, string>();
  const inlineIdsByTask = new Map<number, number[]>();
  for (const task of activeOdooTasks) {
    const rewritten = rewriteOdooDescriptionHtmlImages(task.descriptionHtml || "");
    rewrittenDescByTaskId.set(task.id, rewritten.html);
    if (rewritten.inlineImageIds.length > 0) {
      inlineIdsByTask.set(task.id, rewritten.inlineImageIds);
    }
  }
  const attachmentsByTaskId = await fetchOdooAttachmentsForTasks(
    activeOdooTasks.map((t) => t.id),
    inlineIdsByTask
  );

  // 1. Processa todos os cards ATIVOS do Odoo primeiro (prioridade máxima de vínculo)
  for (const task of activeOdooTasks) {
    try {
      const rewrittenOdooHtml = rewrittenDescByTaskId.get(task.id) || "";
      const taskAttachments: OdooAttachmentRecord[] = attachmentsByTaskId.get(task.id) || [];
      const nextOdooTags = Array.isArray(task.tagNames) ? task.tagNames : [];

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

        // Proteção rigorosa de especificações locais: a sincronização com o Odoo NUNCA sobrescreve
        // nome do cliente, itens, ficha técnica, tela, impressora, cor, prazos, notas ou equipe local.
        // Já a etapa/coluna (`stage_id`) acompanha o Odoo sempre que o card muda de coluna lá no Odoo!
        const odooWriteMs = parseTimestampMs(task.writeDate);
        const localStageMovedMs = parseTimestampMs(prevExec.localStageMovedAt);
        const localEditedMs = Math.max(
          parseTimestampMs(prevExec.localSpecsEditedAt),
          parseTimestampMs(prevExec.productionUpdatedAt)
        );
        const hasExistingOdooLink = Number(prevExec.odooTaskId) > 0;
        const isProtectedLocally = Boolean(
          prevExec.localDataProtected ||
            prevExec.localSpecsEditedAt ||
            prevAddr?.manualImportSource === "manual_production_ui"
        );
        const isUnlinkedManualCard =
          !hasExistingOdooLink && prevAddr?.manualImportSource === "manual_production_ui";

        const inMemoryMoveLock = isOrderLockedByRecentLocalMutation([
          matchedOrder.$id,
          matchedOrder.order_number,
          task.id,
        ]);

        const recentlyMovedLocally =
          inMemoryMoveLock ||
          (localStageMovedMs > 0 &&
            Date.now() - localStageMovedMs < 90_000 &&
            (odooWriteMs === 0 || odooWriteMs <= localStageMovedMs + 30_000));

        const odooStageChangedSinceLastKnown =
          hasExistingOdooLink &&
          Number(prevExec.odooStageId || 0) > 0 &&
          Number(prevExec.odooStageId) !== Number(task.stageId);
        const odooNewerThanLocalStageMove =
          localStageMovedMs === 0 || (odooWriteMs > 0 && odooWriteMs > localStageMovedMs + 12_000);
        const odooIsNewerThanLocal =
          odooWriteMs > 0 && (localEditedMs === 0 || odooWriteMs > localEditedMs + 12_000);

        const stageChangedInOdoo = currentStageKey !== targetStageKey;
        const allowStageFromOdoo =
          stageChangedInOdoo &&
          !isUnlinkedManualCard &&
          !recentlyMovedLocally &&
          (odooStageChangedSinceLastKnown || odooNewerThanLocalStageMove);

        // Se o card acabou de ser movido na Marcenaria e o Odoo ainda está atrasado, empurra a etapa local para o Odoo
        if (recentlyMovedLocally && stageChangedInOdoo && isOdooConfigured()) {
          const desiredOdooStageId = resolveOdooStageIdForProductionStage(
            currentStageKey,
            activeColumns
          );
          if (desiredOdooStageId && desiredOdooStageId !== Number(task.stageId)) {
            void updateOdooTask(task.id, { stage_id: desiredOdooStageId }).catch(() => {});
          }
        }

        const effectiveStageKey = allowStageFromOdoo ? targetStageKey : currentStageKey;
        const statusUpdate = buildStatusUpdateForProductionStage(
          matchedOrder,
          effectiveStageKey,
          activeColumns
        );

        const metaLinkMissingOrChanged =
          Number(prevExec.odooTaskId) !== task.id ||
          (allowStageFromOdoo && Number(prevExec.odooStageId) !== Number(task.stageId));
        const rankChanged =
          !recentlyMovedLocally &&
          odooIsNewerThanLocal &&
          (Number(prevExec.sortOrder) !== columnRank ||
            String(prevExec.odooPriority || "") !== task.priority);

        const prevTagsJson = JSON.stringify(
          Array.isArray(prevExec.odooTagNames) ? prevExec.odooTagNames : []
        );
        const nextTagsJson = JSON.stringify(nextOdooTags);
        const prevOdooHtml = String(prevExec.odooDescriptionHtml || "");
        const prevTechHtml = String(prevExec.technicalHtml || "");
        const hasLegacyBloatedTechHtml =
          prevTechHtml.length > 4000 &&
          (prevTechHtml.includes("--tw-") || prevTechHtml === prevOdooHtml);
        const prevOdooAttJson = JSON.stringify(
          Array.isArray(prevExec.odooAttachments) ? prevExec.odooAttachments : []
        );
        const nextOdooAttJson = JSON.stringify(taskAttachments);
        const prevOdooPrio = String(prevExec.odooPriority || "0");
        const prevOdooDdl = String(prevExec.odooDateDeadline || "");
        const nextOdooDdl = String(task.dateDeadline || "");
        const prevOdooTaskName = String(prevExec.odooTaskName || "");

        const odooMirrorChanged =
          prevTagsJson !== nextTagsJson ||
          prevOdooHtml !== rewrittenOdooHtml ||
          prevOdooAttJson !== nextOdooAttJson ||
          prevOdooPrio !== task.priority ||
          prevOdooDdl !== nextOdooDdl ||
          prevOdooTaskName !== task.name ||
          hasLegacyBloatedTechHtml;

        if (allowStageFromOdoo || metaLinkMissingOrChanged || rankChanged || odooMirrorChanged) {
          let baseAddrForPatch = prevAddr;
          let stageMoveAudit: ProductionAuditEntry | null = null;
          if (allowStageFromOdoo) {
            const fromTitle =
              activeColumns.find((c) => c.key === currentStageKey)?.shortTitle || currentStageKey;
            const toTitle =
              activeColumns.find((c) => c.key === targetStageKey)?.shortTitle || targetStageKey;
            stageMoveAudit = createProductionAuditEntry({
              actor: "Odoo 18",
              scope: "card",
              orderId: String(matchedOrder.$id || matchedOrder.order_number),
              orderNumber: String(matchedOrder.order_number || ""),
              customerName: String(matchedOrder.customer_name || "Cliente"),
              action: "Movido via Odoo",
              details: `Movido de "${fromTitle}" para "${toTitle}" (Odoo: ${task.stageName}).`,
              changes: [
                {
                  field: "productionStage",
                  label: "Lista / Etapa",
                  from: fromTitle,
                  to: toTitle,
                },
              ],
            });
            perCardAuditEntries.push(stageMoveAudit);
          }

          if (allowStageFromOdoo && wipSnapshot) {
            baseAddrForPatch = applyStageTransitionTelemetry(prevAddr, {
              targetStage: targetStageKey,
              columns: activeColumns,
              wipSnapshot,
              actor,
              orderCreatedAtIso: matchedOrder.$createdAt,
              note: `Etapa sincronizada do Odoo ("${task.stageName}", #${task.id}), mantendo dados locais intactos.`,
            });
          }

          const cleanedTechPatch = hasLegacyBloatedTechHtml
            ? prevTechHtml === prevOdooHtml
              ? ""
              : stripBloatedHtmlAttributes(prevTechHtml).slice(0, 12000)
            : undefined;

          const mergedAddr = mergeProductionExecutionPatch(baseAddrForPatch, {
            ...(allowStageFromOdoo ? { productionStage: targetStageKey, operatorName: actor } : {}),
            executionOrderPatch: {
              odooTaskId: task.id,
              ...(allowStageFromOdoo || !prevExec.odooStageId
                ? { odooStageId: task.stageId, odooStageName: task.stageName }
                : {}),
              ...(stageMoveAudit
                ? {
                    auditLog: appendCardAuditEntriesToExec(baseAddrForPatch?.executionOrder, [
                      stageMoveAudit,
                    ]),
                  }
                : {}),
              ...(rankChanged
                ? {
                    odooSequence: task.sequence,
                    odooPriority: task.priority,
                    sortOrder: columnRank,
                  }
                : {}),
              // Espelho fiel de etiquetas, prioridade, prazo, descrição HTML e fotos do card do Odoo (nunca apaga dados/anexos locais)
              odooTaskName: task.name,
              odooPriority: task.priority,
              odooDateDeadline: task.dateDeadline || null,
              odooTagNames: nextOdooTags,
              odooDescriptionHtml: rewrittenOdooHtml,
              odooAttachments: taskAttachments,
              ...(cleanedTechPatch !== undefined ? { technicalHtml: cleanedTechPatch } : {}),
              odooSyncedAt: new Date().toISOString(),
              // Backfill de prazo apenas quando ainda não houver prazo salvo localmente nem proteção local
              ...(!isProtectedLocally &&
              !prevExec.deadlineDate &&
              !prevExec.trelloCard?.dueDate &&
              task.dateDeadline
                ? { deadlineDate: task.dateDeadline.slice(0, 10) }
                : {}),
            },
          });

          const budgetedAddr = serializeDeliveryAddressWithBudget(mergedAddr);
          if (matchedOrder.$id && !String(matchedOrder.$id).startsWith("ord_")) {
            await updateOrderAdmin(matchedOrder.$id, {
              ...(allowStageFromOdoo && statusUpdate.nextStatus !== matchedOrder.status
                ? { status: statusUpdate.nextStatus }
                : {}),
              delivery_address_json: budgetedAddr.json,
            });
          }
          updateLocalOrderAdmin(matchedOrder.order_number, {
            ...(allowStageFromOdoo && statusUpdate.nextStatus !== matchedOrder.status
              ? { status: statusUpdate.nextStatus as any }
              : {}),
            deliveryAddress: budgetedAddr.object as any,
          });

          if (allowStageFromOdoo) {
            movedDetails.push({
              orderNumber: String(matchedOrder.order_number),
              customerName: String(matchedOrder.customer_name),
              from: currentStageKey,
              to: targetStageKey,
              odooTaskId: task.id,
            });
          } else if (rankChanged) {
            reorderedCount++;
          } else if (odooMirrorChanged) {
            mirroredCount++;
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

      const initialStageTitle =
        activeColumns.find((c) => c.key === parsed.stageKey)?.shortTitle || task.stageName;
      const initialCardAudit = createProductionAuditEntry({
        at: nowIso,
        actor: "Odoo 18",
        scope: "card",
        orderNumber: parsed.orderNumber,
        customerName: parsed.customerName,
        action: "Importado do Odoo",
        details: `Card sincronizado na lista "${initialStageTitle}" (Odoo #${task.id}).`,
        changes: [{ field: "productionStage", label: "Lista Inicial", from: "Odoo", to: initialStageTitle }],
      });

      const rawDeliveryAddressPayload: any = {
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
          productionLifecycle: {
            enteredQueueAt: `${parsed.originalEntryDate}T12:00:00.000Z`,
            ...(parsed.stageKey === "pre_production_paulo" || parsed.stageKey === "pre_production"
              ? {
                  enteredPauloAt: nowIso,
                  enteredProductionLineAt: nowIso,
                  enteredProductionLineStageKey: parsed.stageKey,
                  enteredProductionLineStageTitle: initialStageTitle,
                  enteredProductionLineActor: actor,
                }
              : parsed.stageKey === "in_production"
              ? {
                  enteredCncAt: nowIso,
                  enteredProductionLineAt: nowIso,
                  enteredProductionLineStageKey: parsed.stageKey,
                  enteredProductionLineStageTitle: initialStageTitle,
                  enteredProductionLineActor: actor,
                }
              : {}),
            ...(["ready_collection", "ready_pickup", "dispatched"].includes(parsed.stageKey)
              ? {
                  completedAt: nowIso,
                  completedStageKey: parsed.stageKey,
                  completedStageTitle: initialStageTitle,
                  completedBy: actor,
                }
              : {}),
          },
          ...(wipSnapshot ? { entryWipSnapshot: wipSnapshot } : {}),
          stageHistory: initialHistory,
          auditLog: [initialCardAudit],
          odooTaskId: task.id,
          odooStageId: task.stageId,
          odooStageName: task.stageName,
          odooSequence: task.sequence,
          odooPriority: task.priority,
          sortOrder: columnRank,
          odooSyncedAt: nowIso,
          odooTagNames: Array.isArray(task.tagNames) ? task.tagNames : [],
          odooDescriptionHtml: rewrittenOdooHtml,
          odooAttachments: taskAttachments,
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
                }${parsed.cleanDescriptionText ? `\n\nDetalhes:\n${parsed.cleanDescriptionText.slice(0, 1200)}` : ""}`,
                createdAt: nowIso,
              },
            ],
            updatedAt: nowIso,
          },
        },
      };

      const deliveryAddressPayload: any =
        serializeDeliveryAddressWithBudget(rawDeliveryAddressPayload).object;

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
    } catch (taskErr: any) {
      console.error(`[ODOO_SYNC] Falha na tarefa Odoo #${task.id} (${task.name}):`, taskErr?.message || taskErr);
      syncErrors.push({
        odooTaskId: task.id,
        customerName: String(task.name || `Odoo #${task.id}`),
        error: String(taskErr?.message || "Erro inesperado ao sincronizar card"),
      });
    }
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

      // Se já está em dispatched/shipped/delivered, garante o vínculo e espelho de etiquetas/descrição do Odoo se achou no arquivo
      const prevAddr = safeParseJson(order.delivery_address || order.delivery_address_json);
      if (currentStageKey === "dispatched" && (status === "shipped" || status === "delivered")) {
        const archiveMissingMirror =
          archiveMatch &&
          (!prevAddr?.executionOrder?.odooTaskId ||
            !Array.isArray(prevAddr?.executionOrder?.odooTagNames));
        if (archiveMissingMirror && archiveMatch) {
          const rewrittenArch = rewriteOdooDescriptionHtmlImages(archiveMatch.descriptionHtml || "");
          const patched = mergeProductionExecutionPatch(prevAddr, {
            executionOrderPatch: {
              odooTaskId: archiveMatch.id,
              odooStageId: archiveMatch.stageId,
              odooStageName: archiveMatch.stageName,
              odooTagNames: Array.isArray(archiveMatch.tagNames) ? archiveMatch.tagNames : [],
              ...(rewrittenArch.html ? { odooDescriptionHtml: rewrittenArch.html } : {}),
              odooSyncedAt: new Date().toISOString(),
            },
          });
          const budgetedArchMirror = serializeDeliveryAddressWithBudget(patched);
          if (order.$id && !String(order.$id).startsWith("ord_")) {
            await updateOrderAdmin(order.$id, {
              delivery_address_json: budgetedArchMirror.json,
            }).catch(() => {});
          }
          updateLocalOrderAdmin(order.order_number, {
            deliveryAddress: budgetedArchMirror.object as any,
          });
        }
        continue;
      }

      // Pedido estava em etapa ativa no Totem (ex: Disponível — Coleta), mas saiu das filas ativas do Odoo -> Despachado!
      // Preserva 100% das especificações locais (Tela, Impressora, Cor, Foto, Arquivos), movendo apenas a etapa
      // para acompanhar o Odoo. Pedidos locais sem nenhum vínculo com o Odoo não são afetados.
      const prevExecArch = prevAddr?.executionOrder || {};
      const hasOdooOriginOrLink =
        Number(prevExecArch.odooTaskId) > 0 ||
        prevAddr?.manualImportSource === "odoo_project_62" ||
        Boolean(archiveMatch);
      if (!hasOdooOriginOrLink) {
        continue;
      }

      const archiveWriteMs = parseTimestampMs(archiveMatch?.writeDate);
      const localStageMovedMsArch = parseTimestampMs(prevExecArch.localStageMovedAt);
      const justMovedLocally =
        isOrderLockedByRecentLocalMutation([
          order.$id,
          order.order_number,
          prevExecArch.odooTaskId,
          archiveMatch?.id,
        ]) ||
        (localStageMovedMsArch > 0 &&
          Date.now() - localStageMovedMsArch < 90_000 &&
          (!archiveWriteMs || archiveWriteMs <= localStageMovedMsArch + 30_000));
      if (justMovedLocally) {
        continue;
      }

      const fromArchTitle =
        activeColumns.find((c) => c.key === currentStageKey)?.shortTitle || currentStageKey;
      const toArchTitle =
        activeColumns.find((c) => c.key === "dispatched")?.shortTitle || "Despachado";
      const dispatchAudit = createProductionAuditEntry({
        actor: "Odoo 18",
        scope: "card",
        orderId: String(order.$id || order.order_number),
        orderNumber: String(order.order_number || ""),
        customerName: String(order.customer_name || "Cliente"),
        action: "Despachado via Odoo",
        details: archiveMatch
          ? `Movido de "${fromArchTitle}" para "${toArchTitle}" (Odoo: ${archiveMatch.stageName}).`
          : `Saiu de "${fromArchTitle}" nas filas ativas do Odoo → "${toArchTitle}".`,
        changes: [
          {
            field: "productionStage",
            label: "Lista / Etapa",
            from: fromArchTitle,
            to: toArchTitle,
          },
        ],
      });
      perCardAuditEntries.push(dispatchAudit);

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
          odooStageId: archiveMatch?.stageId ?? 269,
          ...(archiveMatch?.stageName ? { odooStageName: archiveMatch.stageName } : {}),
          ...(archiveMatch
            ? {
                odooTaskId: archiveMatch.id,
                odooTagNames: Array.isArray(archiveMatch.tagNames) ? archiveMatch.tagNames : [],
                ...(archiveMatch.descriptionHtml
                  ? {
                      odooDescriptionHtml: rewriteOdooDescriptionHtmlImages(
                        archiveMatch.descriptionHtml
                      ).html,
                    }
                  : {}),
              }
            : {}),
          auditLog: appendCardAuditEntriesToExec(baseAddrForPatch?.executionOrder, [
            dispatchAudit,
          ]),
          odooSyncedAt: new Date().toISOString(),
        },
      });

      const nextStatus = status === "delivered" ? "delivered" : "shipped";
      const budgetedArchAddr = serializeDeliveryAddressWithBudget(mergedAddr);

      try {
        if (order.$id && !String(order.$id).startsWith("ord_")) {
          await updateOrderAdmin(order.$id, {
            status: nextStatus,
            delivery_address_json: budgetedArchAddr.json,
          });
        }
        updateLocalOrderAdmin(order.order_number, {
          status: nextStatus as any,
          deliveryAddress: budgetedArchAddr.object as any,
        });

        dispatchedDetails.push({
          orderNumber: String(order.order_number),
          customerName: String(order.customer_name || "Cliente"),
          previousStage: currentStageKey,
          ...(archiveMatch ? { odooTaskId: archiveMatch.id } : {}),
        });
      } catch (dispErr: any) {
        syncErrors.push({
          ...(archiveMatch ? { odooTaskId: archiveMatch.id } : {}),
          customerName: String(order.customer_name || order.order_number || "Cliente"),
          error: String(dispErr?.message || "Erro ao atualizar card despachado"),
        });
      }
    }
  }

  invalidateOrdersAdminCache();

  try {
    if (
      movedDetails.length > 0 ||
      createdDetails.length > 0 ||
      dispatchedDetails.length > 0 ||
      reorderedCount > 0 ||
      mirroredCount > 0
    ) {
      const summaryText = `Movidos: ${movedDetails.length}, Reordenados: ${reorderedCount}, Espelhados: ${mirroredCount}, Criados: ${createdDetails.length}, Despachados: ${dispatchedDetails.length}`;
      await appendProductionAuditLogs([
        ...perCardAuditEntries.slice(0, 30),
        createProductionAuditEntry({
          actor,
          scope: "sync",
          action: "Sincronização Odoo Concluída",
          details: `${summaryText} (dados locais preservados).`,
        }),
      ]);
      publishProductionRealtimeEvent({
        type: "odoo_synced",
        actor,
        summary: `Odoo atualizado (${movedDetails.length + dispatchedDetails.length} movido(s)${
          createdDetails.length > 0 ? `, ${createdDetails.length} novo(s)` : ""
        })`,
      });
    } else {
      logEcosystemEvent({
        category: "orders",
        level: "info",
        action: "Sincronização Odoo Concluída",
        target: "Projeto 62 (TOTEM / GABINETES)",
        details: `Nenhuma alteração pendente do Odoo (Movidos: 0, Criados: 0, Despachados: 0).`,
        actor,
      });
    }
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
    mirroredCount,
    ...(syncErrors.length > 0 ? { errors: syncErrors } : {}),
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
  forceCreateNew?: boolean;
  desiredSequence?: number;
}): Promise<{ ok: boolean; odooTaskId?: number; odooStageId?: number; skipped?: string }> {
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

    let odooTaskId = 0;
    if (!params.forceCreateNew) {
      // Antes de criar, verifica se já não existe card no Odoo com esse order_number ou nome
      const orderNum = String(order.order_number || order.$id || "").trim();
      const { tasks } = await fetchOdooProjectTasks({ includeArchived: false, topLevelOnly: true });
      const existingInOdoo = tasks.find(
        (t) =>
          (orderNum && t.name.toUpperCase().includes(orderNum.toUpperCase())) ||
          normalizeOdooMatchName(t.name) === normalizeOdooMatchName(order.customer_name)
      );
      odooTaskId = existingInOdoo?.id || 0;
    }

    const odooStageId = resolveOdooStageIdForProductionStage(stageKey, activeColumns);

    if (!odooTaskId) {
      const createPayload = buildOdooTaskCreatePayloadFromOrder({
        order,
        targetStageKey: stageKey,
        columns: activeColumns,
        sequence: typeof params.desiredSequence === "number" ? params.desiredSequence : 0,
      });
      const tagIds = createPayload.tagNames?.length
        ? await resolveOdooTagIdsByNames(createPayload.tagNames, { createMissing: true }).catch(() => [])
        : [];
      odooTaskId = await createOdooTask({
        name: createPayload.name,
        stage_id: createPayload.stage_id,
        sequence: createPayload.sequence,
        priority: createPayload.priority,
        description: createPayload.description,
        date_deadline: createPayload.date_deadline,
        ...(tagIds.length > 0 ? { tag_ids: tagIds } : {}),
      });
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

    return { ok: true, odooTaskId, odooStageId };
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
  const appwriteWrites: Promise<unknown>[] = [];
  const backgroundOdooUpdates: Array<{
    odooTaskId: number;
    sequence: number;
    priority: "0" | "1";
  }> = [];

  invalidateOrdersAdminCache();

  for (let idx = 0; idx < params.orderedOrderIds.length; idx++) {
    const oid = String(params.orderedOrderIds[idx] || "").trim();
    if (!oid) continue;
    const match = byKey.get(oid) || (await getOrderWithDetails(oid).catch(() => null))?.order;
    if (!match) continue;

    const prevAddr = safeParseJson(
      match.delivery_address || match.delivery_address_json || match.deliveryAddress
    );
    const prevRank = prevAddr?.executionOrder?.sortOrder;
    const prevStage = prevAddr?.executionOrder?.productionStage;
    const rankReallyChanged = Number(prevRank) !== idx;
    const stageReallyChanged = prevStage !== params.stageKey;

    if (!rankReallyChanged && !stageReallyChanged) {
      continue;
    }

    const colTitle =
      activeCols.find((c) => c.key === params.stageKey)?.shortTitle || params.stageKey;
    const reorderCardAudit =
      rankReallyChanged && prevStage === params.stageKey
        ? createProductionAuditEntry({
            actor,
            scope: "card",
            orderId: String(match.$id || match.order_number || oid),
            orderNumber: String(match.order_number || match.orderNumber || oid),
            customerName: String(match.customer_name || match.customer?.name || "Cliente"),
            action: `Posição ${idx + 1}º na Fila`,
            details: `Reposicionado para ${idx + 1}º lugar em "${colTitle}".`,
            changes: [
              {
                field: "sortOrder",
                label: "Posição",
                from: typeof prevRank === "number" ? `${prevRank + 1}º` : "—",
                to: `${idx + 1}º`,
              },
            ],
          })
        : null;

    const nowReorderIso = new Date().toISOString();
    const mergedAddr = mergeProductionExecutionPatch(prevAddr, {
      productionStage: params.stageKey,
      operatorName: actor,
      executionOrderPatch: {
        sortOrder: idx,
        odooSequence: idx,
        odooStageId: targetOdooStageId,
        odooSyncedAt: nowReorderIso,
        ...(stageReallyChanged ? { localStageMovedAt: nowReorderIso } : {}),
        localDataProtected: true,
        ...(reorderCardAudit
          ? {
              auditLog: appendCardAuditEntriesToExec(prevAddr?.executionOrder, [
                reorderCardAudit,
              ]),
            }
          : {}),
      },
    });

    const statusUpdateForReorder = stageReallyChanged
      ? buildStatusUpdateForProductionStage(match, params.stageKey, activeCols)
      : null;
    const budgeted = serializeDeliveryAddressWithBudget(mergedAddr);
    if (match.$id && !String(match.$id).startsWith("ord_")) {
      appwriteWrites.push(
        updateOrderAdmin(match.$id, {
          ...(statusUpdateForReorder && statusUpdateForReorder.nextStatus !== match.status
            ? { status: statusUpdateForReorder.nextStatus }
            : {}),
          delivery_address_json: budgeted.json,
        })
      );
    }
    if (match.order_number || match.orderNumber) {
      updateLocalOrderAdmin(String(match.order_number || match.orderNumber), {
        ...(statusUpdateForReorder && statusUpdateForReorder.nextStatus !== match.status
          ? { status: statusUpdateForReorder.nextStatus as any }
          : {}),
        deliveryAddress: budgeted.object as any,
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
      backgroundOdooUpdates.push({
        odooTaskId,
        sequence: idx,
        priority: prio,
      });
    }
  }

  if (appwriteWrites.length > 0) {
    await Promise.all(appwriteWrites);
  }
  invalidateOrdersAdminCache();

  const colTitle = activeCols.find((c) => c.key === params.stageKey)?.title || params.stageKey;
  if (updatedCount > 0) {
    publishProductionRealtimeEvent({
      type: "column_reordered",
      actor,
      summary: `${actor} reordenou a fila "${colTitle}"`,
    });
  }

  // Espelha posições no Odoo e salva log consolidado em background sem travar a UI
  void (async () => {
    try {
      await Promise.allSettled(
        backgroundOdooUpdates.map((u) =>
          updateOdooTask(u.odooTaskId, {
            stage_id: targetOdooStageId,
            sequence: u.sequence,
            priority: u.priority,
          })
        )
      );
    } catch {}
    try {
      if (updatedCount > 0) {
        await appendProductionAuditLogs([
          createProductionAuditEntry({
            actor,
            scope: "board",
            action: "Fila Reordenada",
            details: `Ordem de ${updatedCount} card(s) atualizada em "${colTitle}".`,
            changes: [
              {
                field: "sortOrder",
                label: "Lista Reordenada",
                from: "Anterior",
                to: `${colTitle} (${updatedCount} cards)`,
              },
            ],
          }),
        ]);
      }
    } catch {}
  })();

  return { ok: true, updatedCount, odooUpdatedCount: backgroundOdooUpdates.length };
}
