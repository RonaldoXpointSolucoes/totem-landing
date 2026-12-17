import {
  PRODUCTION_STAGE_COLUMNS,
  ProductionStageColumnDef,
} from "./productionStages";
import {
  CardStatusHistoryEntry,
  PRODUCTION_CARD_STATUS_LIST,
  ProductionLifecycleRecord,
  isActiveProductionCardStatus,
  resolveProductionCardStatus,
} from "./cardStatus";
import {
  ProductionCardAssignee,
  ProductionWorkTimerState,
  WorkTimerSession,
  sanitizeCardAssignees,
} from "./productionTeam";
import { SanitizedProductionOrder } from "./sanitizeOrderForProduction";

export type DemandLevel = "baixa" | "normal" | "alta" | "critica";

export type DelayRootCause =
  | "none"
  | "high_demand"
  | "technical_failure"
  | "material_shortage"
  | "waiting_customer";

export interface ProductionWipSnapshot {
  capturedAt: string;
  source?: "live_entry" | "stage_transition" | "initial_board_snapshot";
  designOrders: number;
  designUnits: number;
  preProductionOrders: number;
  preProductionUnits: number;
  inProductionOrders: number;
  inProductionUnits: number;
  readyOrders: number;
  readyUnits: number;
  activeTotalOrders: number;
  activeTotalUnits: number;
  capacityReferenceUnits: number;
  capacityRatioPct: number;
  demandLevel: DemandLevel;
  stageCounts?: Record<string, number>;
}

export interface StageHistoryEntry {
  id: string;
  stageKey: string;
  stageTitle: string;
  enteredAt: string;
  exitedAt?: string | null;
  durationMs?: number | null;
  actor?: string;
  entryWip?: ProductionWipSnapshot;
  note?: string;
}

export interface DelayIncidentEntry {
  id: string;
  cause: DelayRootCause;
  reason: string;
  stageKey: string;
  stageTitle: string;
  createdAt: string;
  actor: string;
}

export type AutoDelayDiagnosisCode =
  | "completed"
  | "on_track"
  | "due_soon"
  | "high_demand"
  | "technical_hold"
  | "technical_or_bottleneck";

export interface OrderStageDurationItem {
  stageKey: string;
  stageTitle: string;
  enteredAt: string;
  exitedAt: string | null;
  durationMs: number;
  isCurrent: boolean;
  actor?: string;
  entryWip?: ProductionWipSnapshot;
}

export interface OrderTraceabilityAnalysis {
  orderId: string;
  orderNumber: string;
  customerName: string;
  enteredAtIso: string;
  enteredTimestamp: number;
  dayMonthLabel: string;
  totalUnits: number;
  currentStageKey: string;
  currentStageTitle: string;
  currentStageEnteredAtIso: string;
  currentStageElapsedMs: number;
  totalQueueElapsedMs: number;
  dueDateIso: string;
  isOverdue: boolean;
  overdueDays: number;
  isCompleted: boolean;
  isProductionFinished: boolean;
  stageTimeline: OrderStageDurationItem[];
  durationByStageKey: Record<string, number>;
  entryWipSnapshot: ProductionWipSnapshot | null;
  manualCause: DelayRootCause;
  incidents: DelayIncidentEntry[];
  diagnosisCode: AutoDelayDiagnosisCode;
  diagnosisLabel: string;
  diagnosisDetail: string;
  assignedMembers: ProductionCardAssignee[];
  workStartedAtIso: string | null;
  workActiveElapsedMs: number;
  isTimerRunning: boolean;
  timerSessionsCount: number;
  enteredPauloAtIso: string | null;
  enteredCncAtIso: string | null;
  enteredProductionLineAtIso: string | null;
  enteredProductionLineTitle: string | null;
  activeProductionStartedAtIso: string | null;
  activeProductionStartedBy: string | null;
  activeProductionTriggerLabel: string | null;
  activeProductionStageEnteredAtIso: string | null;
  productionCompletedAtIso: string | null;
  productionCompletedStageTitle: string | null;
  productionCompletedBy: string | null;
  queueWaitBeforeActiveMs: number | null;
  activeToCollectionMs: number | null;
  productionLineToCollectionMs: number | null;
  blockedPauseMs: number;
  statusTimeline: CardStatusHistoryEntry[];
}

export interface ColumnAnalyticsStat {
  key: string;
  title: string;
  shortTitle: string;
  accentHex: string;
  currentOrders: number;
  currentUnits: number;
  wipLimit: number;
  occupancyPct: number;
  samplesCount: number;
  avgDurationMs: number;
  maxDurationMs: number;
  isBottleneck: boolean;
}

export interface WorkshopAnalyticsSummary {
  totalActiveOrders: number;
  totalActiveUnits: number;
  avgLeadTimeMs: number;
  onTimeRatePct: number;
  overdueOrdersCount: number;
  highDemandDelayedCount: number;
  technicalDelayedCount: number;
  waitingCustomerDelayedCount: number;
  materialShortageDelayedCount: number;
  currentWipLoadPct: number;
  currentDemandLevel: DemandLevel;
  bottleneckStage: ColumnAnalyticsStat | null;
  columnStats: ColumnAnalyticsStat[];
  orderAnalyses: OrderTraceabilityAnalysis[];
  avgQueueWaitBeforeStartMs: number;
  avgActiveToCollectionMs: number;
  completedToCollectionCount: number;
  activelyProducingNowCount: number;
  waitingToStartInProductionCount: number;
}

export const DELAY_CAUSE_LABELS: Record<DelayRootCause, string> = {
  none: "Dentro do Prazo / Normal",
  high_demand: "Alta Demanda (Pico na Fila)",
  technical_failure: "Falha Técnica / CNC / Retrabalho",
  material_shortage: "Falta de Insumo / Tela / Peça",
  waiting_customer: "Aguardando Medidas / Aprovação Cliente",
};

export function classifyDemandLevel(capacityRatioPct: number): DemandLevel {
  if (capacityRatioPct >= 115) return "critica";
  if (capacityRatioPct >= 85) return "alta";
  if (capacityRatioPct >= 45) return "normal";
  return "baixa";
}

export function resolveOrderEntryDateIso(order: any): string {
  const exec = order?.delivery_address?.executionOrder || {};
  const enteredQueueAt =
    typeof exec.enteredQueueAt === "string" ? exec.enteredQueueAt.trim() : "";
  if (enteredQueueAt && !Number.isNaN(Date.parse(enteredQueueAt))) {
    return enteredQueueAt;
  }

  const orig =
    typeof order?.delivery_address?.originalEntryDate === "string"
      ? order.delivery_address.originalEntryDate.trim()
      : "";
  if (orig) {
    const normalized = /^\d{4}-\d{2}-\d{2}$/.test(orig) ? `${orig}T12:00:00.000Z` : orig;
    if (!Number.isNaN(Date.parse(normalized))) return normalized;
  }

  return String(order?.$createdAt || new Date().toISOString());
}

export function resolveWorkTimerStats(
  order: any,
  nowMs = Date.now()
): {
  timer: ProductionWorkTimerState;
  startedAtIso: string | null;
  runningSinceIso: string | null;
  isRunning: boolean;
  activeElapsedMs: number;
  sessions: WorkTimerSession[];
} {
  const raw = order?.delivery_address?.executionOrder?.workTimer;
  const sessions: WorkTimerSession[] = Array.isArray(raw?.sessions) ? raw.sessions : [];
  const accumulated = Math.max(0, Number(raw?.accumulatedActiveMs) || 0);
  const runningSince =
    typeof raw?.runningSince === "string" && raw.runningSince.trim()
      ? raw.runningSince.trim()
      : null;
  const runningMs =
    runningSince && !Number.isNaN(Date.parse(runningSince))
      ? Math.max(0, nowMs - Date.parse(runningSince))
      : 0;
  const startedAt =
    typeof raw?.startedAt === "string" && raw.startedAt.trim()
      ? raw.startedAt.trim()
      : sessions[0]?.startedAt || null;

  return {
    timer: {
      startedAt,
      runningSince,
      accumulatedActiveMs: accumulated,
      completedAt: raw?.completedAt ? String(raw.completedAt) : null,
      activeMemberId: raw?.activeMemberId ? String(raw.activeMemberId) : null,
      activeMemberName: raw?.activeMemberName ? String(raw.activeMemberName) : null,
      sessions,
    },
    startedAtIso: startedAt,
    runningSinceIso: runningSince,
    isRunning: Boolean(runningSince),
    activeElapsedMs: accumulated + runningMs,
    sessions,
  };
}

export function formatStopwatchHms(ms: number): string {
  const totalSec = Math.max(0, Math.floor(ms / 1000));
  const hours = Math.floor(totalSec / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  const secs = totalSec % 60;
  const pad = (n: number) => String(n).padStart(2, "0");
  if (hours > 0) return `${pad(hours)}:${pad(mins)}:${pad(secs)}`;
  return `${pad(mins)}:${pad(secs)}`;
}

export function formatOrderDayMonth(order: any): string {
  const iso = resolveOrderEntryDateIso(order);
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "--/--";
  return d.toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" });
}

export function formatDurationCompact(ms: number): string {
  const safe = Math.max(0, Math.round(ms));
  const totalMinutes = Math.floor(safe / 60_000);
  if (totalMinutes < 60) {
    return `${Math.max(1, totalMinutes)}m`;
  }
  const totalHours = Math.floor(totalMinutes / 60);
  if (totalHours < 24) {
    return `${totalHours}h`;
  }
  const days = Math.floor(totalHours / 24);
  const remHours = totalHours % 24;
  return days < 7 && remHours > 0 ? `${days}d ${remHours}h` : `${days}d`;
}

export function formatDurationVerbose(ms: number): string {
  const safe = Math.max(0, Math.round(ms));
  const totalMinutes = Math.floor(safe / 60_000);
  const days = Math.floor(totalMinutes / (60 * 24));
  const hours = Math.floor((totalMinutes % (60 * 24)) / 60);
  const mins = totalMinutes % 60;
  const parts: string[] = [];
  if (days > 0) parts.push(`${days} dia${days > 1 ? "s" : ""}`);
  if (hours > 0) parts.push(`${hours}h`);
  if (days === 0 && mins > 0) parts.push(`${mins}min`);
  return parts.length > 0 ? parts.join(" ") : "Agora";
}

export function formatOrderTimestampPtBr(iso?: string | null): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleString("pt-BR", {
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function addBusinessDaysIsoFromIso(startIso: string, businessDays: number): string {
  const d = new Date(startIso || Date.now());
  if (Number.isNaN(d.getTime())) return new Date().toISOString().slice(0, 10);
  let added = 0;
  while (added < businessDays) {
    d.setDate(d.getDate() + 1);
    const day = d.getDay();
    if (day !== 0 && day !== 6) added++;
  }
  return d.toISOString().slice(0, 10);
}

export function analyzeOrderTraceability(
  order: SanitizedProductionOrder,
  columns: ReadonlyArray<ProductionStageColumnDef> = PRODUCTION_STAGE_COLUMNS,
  nowMs = Date.now()
): OrderTraceabilityAnalysis {
  const exec = order?.delivery_address?.executionOrder || {};
  const trello = exec?.trelloCard || {};
  const enteredAtIso = resolveOrderEntryDateIso(order);
  const enteredMs = new Date(enteredAtIso).getTime();
  const safeEnteredMs = Number.isNaN(enteredMs) ? nowMs : enteredMs;
  const totalUnits =
    (order.items || []).reduce((acc, it) => acc + Math.max(1, Number(it?.quantity) || 1), 0) || 1;

  const currentStageKey = order.production_stage || columns[0]?.key || "pre_production";
  const currentCol = columns.find((c) => c.key === currentStageKey);
  const currentStageTitle = currentCol?.title || currentStageKey;

  const isCompleted =
    order.status === "delivered" ||
    order.status === "shipped" ||
    currentStageKey === "dispatched";

  const isProductionFinished =
    isCompleted ||
    currentStageKey === "ready_collection" ||
    currentStageKey === "ready_pickup" ||
    order.status === "ready" ||
    currentCol?.linkedOrderStatus === "ready" ||
    currentCol?.linkedOrderStatus === "shipped" ||
    currentCol?.linkedOrderStatus === "delivered";

  const rawHistory: StageHistoryEntry[] = Array.isArray(exec.stageHistory)
    ? exec.stageHistory
    : [];

  const durationByStageKey: Record<string, number> = {};
  const stageTimeline: OrderStageDurationItem[] = [];

  if (rawHistory.length > 0) {
    rawHistory.forEach((entry, idx) => {
      const startMs = Date.parse(entry.enteredAt || enteredAtIso);
      const safeStart = Number.isNaN(startMs) ? safeEnteredMs : startMs;
      const isLast = idx === rawHistory.length - 1;
      const hasExited = Boolean(entry.exitedAt);
      const endMs = hasExited
        ? Date.parse(String(entry.exitedAt))
        : isLast
        ? nowMs
        : safeStart;
      const safeEnd = Number.isNaN(endMs) ? nowMs : endMs;
      const computedDur =
        typeof entry.durationMs === "number" && hasExited
          ? Math.max(0, entry.durationMs)
          : Math.max(0, safeEnd - safeStart);

      const resolvedCol = columns.find((c) => c.key === entry.stageKey);
      const title = resolvedCol?.title || entry.stageTitle || entry.stageKey;

      durationByStageKey[entry.stageKey] = (durationByStageKey[entry.stageKey] || 0) + computedDur;
      stageTimeline.push({
        stageKey: entry.stageKey,
        stageTitle: title,
        enteredAt: new Date(safeStart).toISOString(),
        exitedAt: hasExited ? new Date(safeEnd).toISOString() : null,
        durationMs: computedDur,
        isCurrent: !hasExited && isLast && entry.stageKey === currentStageKey,
        actor: entry.actor,
        entryWip: entry.entryWip,
      });
    });

    // Garante que o estágio atual aparece aberto caso exec tenha mudado sem passar pela trilha completa
    const lastStage = stageTimeline[stageTimeline.length - 1];
    if (!lastStage || lastStage.stageKey !== currentStageKey || lastStage.exitedAt) {
      const fallbackStart = Date.parse(String(exec.productionUpdatedAt || enteredAtIso));
      const safeStart = Number.isNaN(fallbackStart) ? safeEnteredMs : fallbackStart;
      const dur = Math.max(0, nowMs - safeStart);
      durationByStageKey[currentStageKey] = (durationByStageKey[currentStageKey] || 0) + dur;
      stageTimeline.push({
        stageKey: currentStageKey,
        stageTitle: currentStageTitle,
        enteredAt: new Date(safeStart).toISOString(),
        exitedAt: null,
        durationMs: dur,
        isCurrent: true,
        actor: exec.productionUpdatedBy,
      });
    }
  } else {
    const dur = Math.max(0, nowMs - safeEnteredMs);
    durationByStageKey[currentStageKey] = dur;
    stageTimeline.push({
      stageKey: currentStageKey,
      stageTitle: currentStageTitle,
      enteredAt: new Date(safeEnteredMs).toISOString(),
      exitedAt: null,
      durationMs: dur,
      isCurrent: true,
      actor: exec.productionUpdatedBy || "Sistema",
      entryWip: exec.entryWipSnapshot || undefined,
    });
  }

  const currentItem = stageTimeline[stageTimeline.length - 1];
  const currentStageEnteredAtIso = currentItem?.enteredAt || enteredAtIso;
  const currentStageElapsedMs = currentItem?.durationMs ?? Math.max(0, nowMs - safeEnteredMs);

  const totalQueueElapsedMs = isCompleted
    ? stageTimeline
        .filter((s) => s.stageKey !== "dispatched")
        .reduce((acc, s) => acc + s.durationMs, 0) || Math.max(0, nowMs - safeEnteredMs)
    : Math.max(0, nowMs - safeEnteredMs);

  const dueDateIso = String(
    trello?.dueDate ||
      exec?.deadlineDate ||
      exec?.targetDispatchDate ||
      addBusinessDaysIsoFromIso(enteredAtIso, 5)
  ).slice(0, 10);

  const todayMidnight = new Date(nowMs);
  todayMidnight.setHours(0, 0, 0, 0);
  const dueDateObj = new Date(`${dueDateIso}T12:00:00`);
  dueDateObj.setHours(0, 0, 0, 0);
  const diffDays = Math.round(
    (dueDateObj.getTime() - todayMidnight.getTime()) / (1000 * 60 * 60 * 24)
  );
  const isOverdue = !isProductionFinished && diffDays < 0;
  const overdueDays = isOverdue ? Math.abs(diffDays) : 0;

  const entryWipSnapshot: ProductionWipSnapshot | null =
    exec?.entryWipSnapshot && typeof exec.entryWipSnapshot === "object"
      ? (exec.entryWipSnapshot as ProductionWipSnapshot)
      : stageTimeline[0]?.entryWip || null;

  const incidents: DelayIncidentEntry[] = Array.isArray(exec?.delayIncidents)
    ? exec.delayIncidents
    : [];
  const manualCause: DelayRootCause =
    exec?.delayCause && DELAY_CAUSE_LABELS[exec.delayCause as DelayRootCause]
      ? (exec.delayCause as DelayRootCause)
      : "none";

  const notesLower = String(order.delivery_address?.customerNotes || "").toLowerCase();
  const hasWaitingMeasureText =
    notesLower.includes("aguardando medidas") ||
    notesLower.includes("a confirmar") ||
    notesLower.includes("enviar layout");
  const hasTechnicalIncident =
    manualCause === "technical_failure" ||
    incidents.some((i) => i.cause === "technical_failure");
  const hasMaterialIncident =
    manualCause === "material_shortage" ||
    incidents.some((i) => i.cause === "material_shortage");
  const hasWaitingIncident =
    manualCause === "waiting_customer" ||
    hasWaitingMeasureText ||
    incidents.some((i) => i.cause === "waiting_customer");
  const hadHighDemandAtEntry = Boolean(
    manualCause === "high_demand" ||
      (entryWipSnapshot &&
        (entryWipSnapshot.demandLevel === "alta" ||
          entryWipSnapshot.demandLevel === "critica" ||
          entryWipSnapshot.preProductionOrders + entryWipSnapshot.inProductionOrders >= 8))
  );

  let diagnosisCode: AutoDelayDiagnosisCode = "on_track";
  let diagnosisLabel = "No Prazo (SLA Saudável)";
  let diagnosisDetail = "Fluxo dentro da meta de 5 dias úteis da marcenaria.";

  if (isCompleted) {
    diagnosisCode = "completed";
    diagnosisLabel = "Concluído / Expedido";
    diagnosisDetail = `Ciclo fabril concluído com permanência registrada em ${stageTimeline.length} etapa(s).`;
  } else if (isProductionFinished) {
    diagnosisCode = "completed";
    diagnosisLabel = "Pronto na Coleta / Produção Concluída";
    diagnosisDetail = `Produção concluída e entregue na etapa "${currentStageTitle}" aguardando retirada/coleta.`;
  } else if (hasTechnicalIncident) {
    diagnosisCode = "technical_or_bottleneck";
    diagnosisLabel = "Falha Técnica / Retrabalho";
    diagnosisDetail =
      "Ocorrência técnica registrada na produção impactando o tempo de usinagem ou montagem.";
  } else if (hasWaitingIncident || hasMaterialIncident) {
    diagnosisCode = "technical_hold";
    diagnosisLabel = hasMaterialIncident
      ? "Aguardando Insumo / Hardware"
      : "Aguardando Medidas / Cliente";
    diagnosisDetail = hasMaterialIncident
      ? "Dependência de componente/peça externa segurando a liberação do gabinete."
      : "Pedido requer confirmação de medidas, layout ou retorno do cliente antes da CNC.";
  } else if (isOverdue || currentStageElapsedMs > 4 * 24 * 60 * 60 * 1000) {
    if (hadHighDemandAtEntry) {
      diagnosisCode = "high_demand";
      diagnosisLabel = "Atraso por Alta Demanda";
      diagnosisDetail = entryWipSnapshot
        ? `Entrou com fila carregada (${entryWipSnapshot.preProductionOrders} pré-prod. + ${entryWipSnapshot.inProductionOrders} em CNC • ${entryWipSnapshot.capacityRatioPct}% ocupação).`
        : "Pedido classificado sob janela de alta demanda na linha.";
    } else {
      diagnosisCode = "technical_or_bottleneck";
      diagnosisLabel = "Gargalo / Investigar Falha Técnica";
      diagnosisDetail = entryWipSnapshot
        ? `Atraso mesmo com fila moderada na entrada (${entryWipSnapshot.capacityRatioPct}% ocupação) — provável trava técnica ou de execução.`
        : "Tempo elevado nesta etapa sem pico de demanda registrado — verificar parada técnica ou falta de peça.";
    }
  } else if (diffDays <= 1) {
    diagnosisCode = "due_soon";
    diagnosisLabel = diffDays === 0 ? "Vence Hoje" : "Vence Amanhã";
    diagnosisDetail = "Priorizar conclusão imediata para não ultrapassar o SLA de 5 dias úteis.";
  }

  const timerStats = resolveWorkTimerStats(order, nowMs);
  const assignedMembers = sanitizeCardAssignees(exec?.assignedMembers);

  // Rastreabilidade Industrial do Ciclo Real: Entrada Paulo/CNC -> Status "Em Produção Hoje" -> Coleta
  const rawLifecycle: ProductionLifecycleRecord =
    exec?.productionLifecycle && typeof exec.productionLifecycle === "object"
      ? (exec.productionLifecycle as ProductionLifecycleRecord)
      : {};

  const firstPauloEntry = stageTimeline.find(
    (s) => s.stageKey === "pre_production_paulo" || s.stageKey === "pre_production"
  );
  const firstCncEntry = stageTimeline.find((s) => s.stageKey === "in_production");
  const firstMainProdEntry = stageTimeline.find((s) => {
    const c = columns.find((col) => col.key === s.stageKey);
    return (
      s.stageKey === "pre_production_paulo" ||
      s.stageKey === "in_production" ||
      c?.linkedOrderStatus === "in_production"
    );
  });

  const enteredPauloAtIso =
    (rawLifecycle.enteredPauloAt && !Number.isNaN(Date.parse(rawLifecycle.enteredPauloAt))
      ? rawLifecycle.enteredPauloAt
      : null) ||
    firstPauloEntry?.enteredAt ||
    null;

  const enteredCncAtIso =
    (rawLifecycle.enteredCncAt && !Number.isNaN(Date.parse(rawLifecycle.enteredCncAt))
      ? rawLifecycle.enteredCncAt
      : null) ||
    firstCncEntry?.enteredAt ||
    null;

  const enteredProductionLineAtIso =
    (rawLifecycle.enteredProductionLineAt &&
    !Number.isNaN(Date.parse(rawLifecycle.enteredProductionLineAt))
      ? rawLifecycle.enteredProductionLineAt
      : null) ||
    firstMainProdEntry?.enteredAt ||
    enteredPauloAtIso ||
    null;

  const enteredProductionLineTitle =
    rawLifecycle.enteredProductionLineStageTitle ||
    firstMainProdEntry?.stageTitle ||
    firstPauloEntry?.stageTitle ||
    null;

  // Histórico de status operacionais + inferência retroativa via auditLog / cardStatusUpdatedAt
  const rawStatusHistory: CardStatusHistoryEntry[] = Array.isArray(exec?.statusHistory)
    ? exec.statusHistory.filter((s: any) => s && typeof s === "object" && s.startedAt)
    : [];

  let activeProductionStartedAtIso: string | null =
    rawLifecycle.activeStartedAt && !Number.isNaN(Date.parse(rawLifecycle.activeStartedAt))
      ? rawLifecycle.activeStartedAt
      : null;
  let activeProductionStartedBy: string | null = rawLifecycle.activeStartedBy || null;
  let activeProductionTriggerLabel: string | null = rawLifecycle.activeStartedStatusLabel || null;

  if (!activeProductionStartedAtIso && timerStats.startedAtIso) {
    activeProductionStartedAtIso = timerStats.startedAtIso;
    activeProductionStartedBy =
      timerStats.timer.activeMemberName || timerStats.sessions[0]?.memberName || activeProductionStartedBy;
    activeProductionTriggerLabel = activeProductionTriggerLabel || "⏱ Cronômetro Manual";
  }

  if (!activeProductionStartedAtIso && rawStatusHistory.length > 0) {
    const firstActiveHist = rawStatusHistory.find((s) => s.phase === "active_production");
    if (firstActiveHist) {
      activeProductionStartedAtIso = firstActiveHist.startedAt;
      activeProductionStartedBy = firstActiveHist.actor || activeProductionStartedBy;
      activeProductionTriggerLabel =
        `${firstActiveHist.emoji || ""} ${firstActiveHist.statusLabel}`.trim() || activeProductionTriggerLabel;
    }
  }

  if (!activeProductionStartedAtIso && Array.isArray(exec?.auditLog)) {
    const chronoAudits = [...exec.auditLog].reverse();
    for (const aud of chronoAudits) {
      if (!aud || typeof aud !== "object" || !aud.at) continue;
      const chgs: any[] = Array.isArray(aud.changes) ? aud.changes : [];
      const stChg = chgs.find((c) => c?.field === "cardStatus");
      if (stChg?.to) {
        const matchedDef = PRODUCTION_CARD_STATUS_LIST.find(
          (def) =>
            stChg.to.includes(def.shortLabel) ||
            stChg.to.includes(def.label)
        );
        if (matchedDef && matchedDef.executionPhase === "active_production") {
          activeProductionStartedAtIso = String(aud.at);
          activeProductionStartedBy = String(aud.actor || "");
          activeProductionTriggerLabel = `${matchedDef.emoji} ${matchedDef.shortLabel}`;
          break;
        }
      }
    }
  }

  if (
    !activeProductionStartedAtIso &&
    isActiveProductionCardStatus(exec?.cardStatus) &&
    typeof exec?.cardStatusUpdatedAt === "string" &&
    !Number.isNaN(Date.parse(exec.cardStatusUpdatedAt))
  ) {
    const curDef = resolveProductionCardStatus(exec.cardStatus);
    activeProductionStartedAtIso = exec.cardStatusUpdatedAt;
    activeProductionStartedBy = exec?.cardStatusUpdatedBy ? String(exec.cardStatusUpdatedBy) : null;
    activeProductionTriggerLabel = curDef ? `${curDef.emoji} ${curDef.shortLabel}` : "Em Produção Hoje";
  }

  const firstReadyEntry = stageTimeline.find((s) => {
    const c = columns.find((col) => col.key === s.stageKey);
    return (
      s.stageKey === "ready_collection" ||
      s.stageKey === "ready_pickup" ||
      s.stageKey === "dispatched" ||
      c?.linkedOrderStatus === "ready" ||
      c?.linkedOrderStatus === "shipped"
    );
  });

  const productionCompletedAtIso: string | null = isProductionFinished
    ? (rawLifecycle.completedAt && !Number.isNaN(Date.parse(rawLifecycle.completedAt))
        ? rawLifecycle.completedAt
        : null) ||
      firstReadyEntry?.enteredAt ||
      timerStats.timer.completedAt ||
      (exec?.productionUpdatedAt && !Number.isNaN(Date.parse(String(exec.productionUpdatedAt)))
        ? String(exec.productionUpdatedAt)
        : null)
    : null;

  const productionCompletedStageTitle: string | null = isProductionFinished
    ? rawLifecycle.completedStageTitle || firstReadyEntry?.stageTitle || currentStageTitle
    : null;

  const productionCompletedBy: string | null = isProductionFinished
    ? rawLifecycle.completedBy || firstReadyEntry?.actor || exec?.productionUpdatedBy || null
    : null;

  const effectiveEndMs =
    productionCompletedAtIso && !Number.isNaN(Date.parse(productionCompletedAtIso))
      ? Date.parse(productionCompletedAtIso)
      : nowMs;

  const statusTimeline: CardStatusHistoryEntry[] = rawStatusHistory.map((item, idx) => {
    const startMs = Date.parse(item.startedAt);
    const hasEnded = Boolean(item.endedAt);
    const endMs = hasEnded
      ? Date.parse(String(item.endedAt))
      : idx === rawStatusHistory.length - 1
      ? effectiveEndMs
      : startMs;
    const dur =
      typeof item.durationMs === "number" && hasEnded
        ? Math.max(0, item.durationMs)
        : !Number.isNaN(startMs) && !Number.isNaN(endMs)
        ? Math.max(0, endMs - startMs)
        : 0;
    return {
      ...item,
      endedAt: hasEnded ? item.endedAt : null,
      durationMs: dur,
    };
  });

  const blockedPauseMs = statusTimeline
    .filter((s) => s.phase === "blocked_pause" || s.phase === "queued_hold")
    .reduce((acc, s) => acc + Math.max(0, Number(s.durationMs) || 0), 0);

  const activeProductionStageEnteredAtIso =
    (rawLifecycle.activeStartedStageEnteredAt &&
    !Number.isNaN(Date.parse(rawLifecycle.activeStartedStageEnteredAt))
      ? rawLifecycle.activeStartedStageEnteredAt
      : null) ||
    enteredProductionLineAtIso ||
    currentStageEnteredAtIso;

  let queueWaitBeforeActiveMs: number | null = null;
  if (activeProductionStartedAtIso && !Number.isNaN(Date.parse(activeProductionStartedAtIso))) {
    const startMs = Date.parse(activeProductionStartedAtIso);
    const baseWaitIso = activeProductionStageEnteredAtIso || enteredAtIso;
    const baseWaitMs = Date.parse(baseWaitIso);
    if (!Number.isNaN(baseWaitMs)) {
      queueWaitBeforeActiveMs = Math.max(0, startMs - baseWaitMs);
    }
  } else if (
    !isProductionFinished &&
    (currentStageKey === "pre_production_paulo" ||
      currentStageKey === "in_production" ||
      currentStageKey === "pre_production" ||
      currentCol?.linkedOrderStatus === "in_production")
  ) {
    const curStartMs = Date.parse(currentStageEnteredAtIso);
    if (!Number.isNaN(curStartMs)) {
      queueWaitBeforeActiveMs = Math.max(0, nowMs - curStartMs);
    }
  }

  let activeToCollectionMs: number | null = null;
  if (activeProductionStartedAtIso && !Number.isNaN(Date.parse(activeProductionStartedAtIso))) {
    activeToCollectionMs = Math.max(0, effectiveEndMs - Date.parse(activeProductionStartedAtIso));
  }

  let productionLineToCollectionMs: number | null = null;
  if (enteredProductionLineAtIso && !Number.isNaN(Date.parse(enteredProductionLineAtIso))) {
    productionLineToCollectionMs = Math.max(
      0,
      effectiveEndMs - Date.parse(enteredProductionLineAtIso)
    );
  } else if (productionCompletedAtIso) {
    productionLineToCollectionMs = Math.max(0, effectiveEndMs - safeEnteredMs);
  }

  return {
    orderId: order.$id,
    orderNumber: order.order_number,
    customerName: order.customer_name,
    enteredAtIso,
    enteredTimestamp: safeEnteredMs,
    dayMonthLabel: formatOrderDayMonth(order),
    totalUnits,
    currentStageKey,
    currentStageTitle,
    currentStageEnteredAtIso,
    currentStageElapsedMs,
    totalQueueElapsedMs,
    dueDateIso,
    isOverdue,
    overdueDays,
    isCompleted,
    isProductionFinished,
    stageTimeline,
    durationByStageKey,
    entryWipSnapshot,
    manualCause,
    incidents,
    diagnosisCode,
    diagnosisLabel,
    diagnosisDetail,
    assignedMembers,
    workStartedAtIso: timerStats.startedAtIso,
    workActiveElapsedMs: timerStats.activeElapsedMs,
    isTimerRunning: timerStats.isRunning,
    timerSessionsCount: timerStats.sessions.length,
    enteredPauloAtIso,
    enteredCncAtIso,
    enteredProductionLineAtIso,
    enteredProductionLineTitle,
    activeProductionStartedAtIso,
    activeProductionStartedBy,
    activeProductionTriggerLabel,
    activeProductionStageEnteredAtIso,
    productionCompletedAtIso,
    productionCompletedStageTitle,
    productionCompletedBy,
    queueWaitBeforeActiveMs,
    activeToCollectionMs,
    productionLineToCollectionMs,
    blockedPauseMs,
    statusTimeline,
  };
}

export function computeWorkshopAnalytics(
  orders: SanitizedProductionOrder[],
  columns: ReadonlyArray<ProductionStageColumnDef> = PRODUCTION_STAGE_COLUMNS,
  nowMs = Date.now()
): WorkshopAnalyticsSummary {
  const analyses = orders.map((o) => analyzeOrderTraceability(o, columns, nowMs));
  const activeAnalyses = analyses.filter((a) => !a.isCompleted);

  const totalActiveOrders = activeAnalyses.length;
  const totalActiveUnits = activeAnalyses.reduce((acc, a) => acc + a.totalUnits, 0);
  const overdueOrdersCount = activeAnalyses.filter((a) => a.isOverdue).length;

  const avgLeadTimeMs =
    activeAnalyses.length > 0
      ? activeAnalyses.reduce((acc, a) => acc + a.totalQueueElapsedMs, 0) / activeAnalyses.length
      : 0;

  const onTimeCount = activeAnalyses.filter((a) => !a.isOverdue).length;
  const onTimeRatePct =
    activeAnalyses.length > 0 ? Math.round((onTimeCount / activeAnalyses.length) * 100) : 100;

  const highDemandDelayedCount = activeAnalyses.filter(
    (a) => a.isOverdue && (a.diagnosisCode === "high_demand" || a.manualCause === "high_demand")
  ).length;
  const technicalDelayedCount = activeAnalyses.filter(
    (a) =>
      a.isOverdue &&
      (a.diagnosisCode === "technical_or_bottleneck" || a.manualCause === "technical_failure")
  ).length;
  const waitingCustomerDelayedCount = activeAnalyses.filter(
    (a) =>
      a.isOverdue &&
      (a.manualCause === "waiting_customer" ||
        (a.diagnosisCode === "technical_hold" && a.manualCause !== "material_shortage"))
  ).length;
  const materialShortageDelayedCount = activeAnalyses.filter(
    (a) => a.isOverdue && a.manualCause === "material_shortage"
  ).length;

  const totalWorkshopCapacity = columns
    .filter((c) => c.linkedOrderStatus !== "shipped" && c.linkedOrderStatus !== "delivered" && c.key !== "dispatched")
    .reduce((acc, c) => acc + Math.max(1, c.wipLimit || 10), 0);

  const currentWipLoadPct =
    totalWorkshopCapacity > 0
      ? Math.round((totalActiveOrders / totalWorkshopCapacity) * 100)
      : 0;

  const columnStatsRaw: ColumnAnalyticsStat[] = columns.map((col) => {
    const inCol = analyses.filter((a) => a.currentStageKey === col.key);
    const currentOrders = inCol.length;
    const currentUnits = inCol.reduce((acc, a) => acc + a.totalUnits, 0);

    const durations: number[] = [];
    for (const a of analyses) {
      const d = a.durationByStageKey[col.key];
      if (typeof d === "number" && d > 0) {
        durations.push(d);
      }
    }
    const avgDurationMs =
      durations.length > 0 ? durations.reduce((acc, v) => acc + v, 0) / durations.length : 0;
    const maxDurationMs = durations.length > 0 ? Math.max(...durations) : 0;
    const wipLimit = Math.max(1, col.wipLimit || 10);
    const occupancyPct = Math.round((currentOrders / wipLimit) * 100);

    return {
      key: col.key,
      title: col.title,
      shortTitle: col.shortTitle,
      accentHex: col.accentHex,
      currentOrders,
      currentUnits,
      wipLimit,
      occupancyPct,
      samplesCount: durations.length,
      avgDurationMs,
      maxDurationMs,
      isBottleneck: false,
    };
  });

  // Identifica gargalo principal entre colunas ativas (excluindo saída final "Despachado")
  const candidateCols = columnStatsRaw.filter(
    (c) => c.key !== "dispatched" && c.currentOrders > 0
  );
  let bottleneckStage: ColumnAnalyticsStat | null = null;
  if (candidateCols.length > 0) {
    const sorted = [...candidateCols].sort((a, b) => {
      const scoreA = (a.avgDurationMs / (1000 * 60 * 60)) * (1 + a.occupancyPct / 100);
      const scoreB = (b.avgDurationMs / (1000 * 60 * 60)) * (1 + b.occupancyPct / 100);
      return scoreB - scoreA;
    });
    bottleneckStage = sorted[0];
  }

  const columnStats = columnStatsRaw.map((c) => ({
    ...c,
    isBottleneck: Boolean(bottleneckStage && bottleneckStage.key === c.key),
  }));

  const queueWaitSamples = analyses
    .filter((a) => a.activeProductionStartedAtIso !== null && a.queueWaitBeforeActiveMs !== null)
    .map((a) => Number(a.queueWaitBeforeActiveMs));
  const avgQueueWaitBeforeStartMs =
    queueWaitSamples.length > 0
      ? queueWaitSamples.reduce((acc, v) => acc + v, 0) / queueWaitSamples.length
      : 0;

  const finishedActiveSamples = analyses
    .filter((a) => a.isProductionFinished && a.activeToCollectionMs !== null)
    .map((a) => Number(a.activeToCollectionMs));
  const avgActiveToCollectionMs =
    finishedActiveSamples.length > 0
      ? finishedActiveSamples.reduce((acc, v) => acc + v, 0) / finishedActiveSamples.length
      : 0;

  const completedToCollectionCount = analyses.filter((a) => a.isProductionFinished).length;
  const activelyProducingNowCount = activeAnalyses.filter(
    (a) => !a.isProductionFinished && (a.isTimerRunning || Boolean(a.activeProductionStartedAtIso))
  ).length;
  const waitingToStartInProductionCount = activeAnalyses.filter(
    (a) =>
      !a.isProductionFinished &&
      !a.activeProductionStartedAtIso &&
      (a.currentStageKey === "pre_production_paulo" || a.currentStageKey === "in_production")
  ).length;

  return {
    totalActiveOrders,
    totalActiveUnits,
    avgLeadTimeMs,
    onTimeRatePct,
    overdueOrdersCount,
    highDemandDelayedCount,
    technicalDelayedCount,
    waitingCustomerDelayedCount,
    materialShortageDelayedCount,
    currentWipLoadPct,
    currentDemandLevel: classifyDemandLevel(currentWipLoadPct),
    bottleneckStage,
    columnStats,
    orderAnalyses: analyses,
    avgQueueWaitBeforeStartMs,
    avgActiveToCollectionMs,
    completedToCollectionCount,
    activelyProducingNowCount,
    waitingToStartInProductionCount,
  };
}

export function buildProductionAnalyticsCsv(
  analyses: OrderTraceabilityAnalysis[],
  columns: ReadonlyArray<ProductionStageColumnDef>
): string {
  const stageHeaders = columns.map((c) => `Tempo_${c.shortTitle.replace(/;/g, ",")}`);
  const headers = [
    "Pedido",
    "Cliente",
    "Data_Entrada",
    "Qtd_Gabinetes",
    "Lista_Atual",
    "Entrada_Paulo",
    "Entrada_CNC_Ivan",
    "Inicio_Producao_Hoje",
    "Status_Gatilho_Inicio",
    "Quem_Iniciou_Prod",
    "Espera_Fila_Antes_Iniciar",
    "Chegou_Coleta_Pronto",
    "Tempo_Em_Prod_Ate_Coleta_Corrido",
    "Tempo_Cronometro_Liquido",
    "Tempo_Pausado_Bloqueio",
    "Tempo_Total_Prod_Ate_Coleta",
    "Tempo_Lista_Atual",
    "Tempo_Total_Fila",
    "Meta_Prazo",
    "Status_SLA",
    "Entrada_WIP_PreProd",
    "Entrada_WIP_CNC",
    "Entrada_WIP_Total_Unid",
    "Entrada_Ocupacao_Pct",
    "Nivel_Demanda_Entrada",
    "Diagnostico_Atraso",
    "Causa_Confirmada",
    "Membros_Alocados",
    ...stageHeaders,
  ];

  const escapeCsv = (val: unknown) => {
    const str = String(val ?? "").replace(/"/g, '""');
    return `"${str}"`;
  };

  const rows = analyses.map((a) => {
    const stageCols = columns.map((c) =>
      a.durationByStageKey[c.key] ? formatDurationCompact(a.durationByStageKey[c.key]) : "0m"
    );
    return [
      a.orderNumber,
      a.customerName,
      a.dayMonthLabel,
      a.totalUnits,
      a.currentStageTitle,
      a.enteredPauloAtIso ? formatOrderTimestampPtBr(a.enteredPauloAtIso) : "—",
      a.enteredCncAtIso ? formatOrderTimestampPtBr(a.enteredCncAtIso) : "—",
      a.activeProductionStartedAtIso ? formatOrderTimestampPtBr(a.activeProductionStartedAtIso) : "Aguardando",
      a.activeProductionTriggerLabel || "—",
      a.activeProductionStartedBy || "—",
      a.queueWaitBeforeActiveMs !== null ? formatDurationCompact(a.queueWaitBeforeActiveMs) : "—",
      a.productionCompletedAtIso ? formatOrderTimestampPtBr(a.productionCompletedAtIso) : "Em aberto",
      a.activeToCollectionMs !== null ? formatDurationCompact(a.activeToCollectionMs) : "—",
      a.workActiveElapsedMs > 0 ? formatDurationCompact(a.workActiveElapsedMs) : "0m",
      a.blockedPauseMs > 0 ? formatDurationCompact(a.blockedPauseMs) : "0m",
      a.productionLineToCollectionMs !== null ? formatDurationCompact(a.productionLineToCollectionMs) : "—",
      formatDurationCompact(a.currentStageElapsedMs),
      formatDurationCompact(a.totalQueueElapsedMs),
      a.dueDateIso,
      a.isCompleted
        ? "Expedido"
        : a.isProductionFinished
        ? "Pronto p/ Coleta"
        : a.isOverdue
        ? `Atrasado ${a.overdueDays}d`
        : "No Prazo",
      a.entryWipSnapshot?.preProductionOrders ?? "",
      a.entryWipSnapshot?.inProductionOrders ?? "",
      a.entryWipSnapshot?.activeTotalUnits ?? "",
      a.entryWipSnapshot ? `${a.entryWipSnapshot.capacityRatioPct}%` : "",
      a.entryWipSnapshot?.demandLevel ?? "",
      a.diagnosisLabel,
      DELAY_CAUSE_LABELS[a.manualCause],
      a.assignedMembers.map((m) => m.name).join(" / ") || "-",
      ...stageCols,
    ]
      .map(escapeCsv)
      .join(";");
  });

  return "\uFEFF" + [headers.map(escapeCsv).join(";"), ...rows].join("\n");
}
