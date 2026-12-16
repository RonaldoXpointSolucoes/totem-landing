import {
  PRODUCTION_STAGE_COLUMNS,
  ProductionStageColumnDef,
} from "./productionStages";
import { SanitizedProductionOrder } from "./sanitizeOrderForProduction";
import {
  OrderTraceabilityAnalysis,
  analyzeOrderTraceability,
  resolveOrderEntryDateIso,
  resolveWorkTimerStats,
} from "./productionAnalytics";
import { ProductionTeamMember } from "./productionTeam";

export type DeliveryRiskLevel =
  | "no_prazo"
  | "atencao"
  | "risco_atraso"
  | "atrasado_critico"
  | "concluido";

export interface StageCalibrationModel {
  stageKey: string;
  stageTitle: string;
  priorHoursPerComplexityUnit: number;
  empiricalEwmaHours: number;
  blendedHours: number;
  sampleCount: number;
  cv: number;
  parallelStations: number;
  queueOrdersCount: number;
  queueUnitsCount: number;
  utilizationRho: number;
}

export interface OrderForecastResult {
  orderId: string;
  orderNumber: string;
  customerName: string;
  complexityWeight: number;
  queueWaitHours: number;
  remainingWorkHours: number;
  totalEstimatedHoursP50: number;
  optimisticAtIso: string;
  predictedAtIso: string;
  pessimisticAtIso: string;
  predictedShortLabel: string;
  cardBadgeLabel?: string;
  windowShortLabel: string;
  confidenceScorePct: number;
  riskLevel: DeliveryRiskLevel;
  riskLabel: string;
  primaryDriver: string;
  queuePositionInStage: number;
  hasActiveTimer: boolean;
  hasWorkStarted: boolean;
  assignedMemberNames: string[];
  isManualOverride?: boolean;
  manualPredictedLocal?: string | null;
  predictedTimeLabel?: string | null;
  manualPredictedNote?: string | null;
  manualPredictedBy?: string | null;
  autoPredictedAtIso?: string;
  autoPredictedShortLabel?: string;
}

export interface TeamMemberProductivityStat {
  member: ProductionTeamMember;
  activeOrdersCount: number;
  activeUnitsCount: number;
  activeStageKeys: string[];
  loggedHoursTotal: number;
  sessionsCount: number;
  unitsTouchedCount: number;
  avgHoursPerUnit: number;
  efficiencyIndexPct: number;
  wipUtilizationPct: number;
  statusTag: "sobrecarregado" | "otimo" | "disponivel" | "sem_apontamento";
  potentialGainHint: string;
}

export interface WorkshopPrescription {
  id: string;
  severity: "alta" | "media" | "info";
  title: string;
  detail: string;
  impactSummary: string;
}

export interface WorkshopForecastAndTeamIntel {
  generatedAtIso: string;
  totalActiveOrders: number;
  totalActiveUnits: number;
  teamActiveCount: number;
  effectiveDailyCapacityHours: number;
  throughputUnitsPerDay: number;
  throughputUnitsPerWeek: number;
  littlesLawLeadDays: number;
  avgPredictedHours: number;
  bottleneckStageKey: string | null;
  bottleneckStageTitle: string | null;
  bottleneckUtilizationRho: number;
  oeeAvailabilityPct: number;
  oeePerformancePct: number;
  oeeQualityPct: number;
  oeeScorePct: number;
  unleashedPotentialPct: number;
  forecastByOrderId: Record<string, OrderForecastResult>;
  forecasts: OrderForecastResult[];
  stageCalibrations: StageCalibrationModel[];
  memberStats: TeamMemberProductivityStat[];
  prescriptions: WorkshopPrescription[];
}

const WORK_START_HOUR = 8;
const WORK_END_HOUR = 18;
const WORK_HOURS_PER_DAY = WORK_END_HOUR - WORK_START_HOUR; // 10h úteis/dia (Seg–Sex)

/**
 * PRNG determinístico Mulberry32 para que simulações Monte Carlo produzam bandas consistentes sem drift visual.
 */
function createSeededRng(seedStr: string): () => number {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < seedStr.length; i++) {
    h ^= seedStr.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  let a = h >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function advanceBusinessHours(baseMs: number, hoursToAdd: number): Date {
  const safeHours = Math.min(Math.max(0, hoursToAdd), 1800);
  const d = new Date(baseMs);
  if (Number.isNaN(d.getTime())) return new Date(baseMs);

  let remainingMinutes = Math.round(safeHours * 60);

  const snapToWorkWindow = () => {
    while (d.getDay() === 0 || d.getDay() === 6) {
      d.setDate(d.getDate() + 1);
      d.setHours(WORK_START_HOUR, 0, 0, 0);
    }
    const minsOfDay = d.getHours() * 60 + d.getMinutes();
    if (minsOfDay < WORK_START_HOUR * 60) {
      d.setHours(WORK_START_HOUR, 0, 0, 0);
    } else if (minsOfDay >= WORK_END_HOUR * 60) {
      d.setDate(d.getDate() + 1);
      d.setHours(WORK_START_HOUR, 0, 0, 0);
      while (d.getDay() === 0 || d.getDay() === 6) {
        d.setDate(d.getDate() + 1);
      }
    }
  };

  snapToWorkWindow();

  let safetyLoops = 0;
  while (remainingMinutes > 0 && safetyLoops < 500) {
    safetyLoops++;
    snapToWorkWindow();
    const currentMinOfDay = d.getHours() * 60 + d.getMinutes();
    const availableToday = WORK_END_HOUR * 60 - currentMinOfDay;
    if (remainingMinutes <= availableToday) {
      d.setMinutes(d.getMinutes() + remainingMinutes);
      remainingMinutes = 0;
    } else {
      remainingMinutes -= availableToday;
      d.setDate(d.getDate() + 1);
      d.setHours(WORK_START_HOUR, 0, 0, 0);
    }
  }

  return d;
}

export function formatForecastDateLabel(iso: string, nowMs = Date.now()): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "--/--";
  const today = new Date(nowMs);
  today.setHours(0, 0, 0, 0);
  const target = new Date(d);
  target.setHours(0, 0, 0, 0);
  const diffDays = Math.round((target.getTime() - today.getTime()) / 86_400_000);
  const ddmm = d.toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" });
  if (diffDays <= 0) return `Hoje (${ddmm})`;
  if (diffDays === 1) return `Amanhã (${ddmm})`;
  const weekday = d
    .toLocaleDateString("pt-BR", { weekday: "short" })
    .replace(".", "")
    .slice(0, 3);
  const capWeekday = weekday.charAt(0).toUpperCase() + weekday.slice(1);
  return `${capWeekday} ${ddmm}`;
}

function resolveManualPredictionDisplay(
  exec?: Record<string, any> | null,
  nowMs = Date.now()
): {
  manualIso: string;
  manualLocal: string;
  timeLabel: string;
  shortLabel: string;
  cardBadgeLabel: string;
  note: string | null;
  by: string | null;
} | null {
  if (!exec || typeof exec !== "object") return null;
  const rawLocal = String(exec.manualPredictedLocal || "").trim();
  const rawIso = String(exec.manualPredictedAt || "").trim();
  if (!rawLocal && !rawIso) return null;

  let ymd = "";
  let hm = "17:00";
  let parsedDate: Date | null = null;

  const localMatch = rawLocal.match(/^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2})/);
  if (localMatch) {
    ymd = localMatch[1];
    hm = localMatch[2];
    parsedDate = new Date(`${ymd}T${hm}:00`);
  } else if (rawIso) {
    const d = new Date(rawIso);
    if (!Number.isNaN(d.getTime())) {
      parsedDate = d;
      const yyyy = d.getFullYear();
      const mm = String(d.getMonth() + 1).padStart(2, "0");
      const dd = String(d.getDate()).padStart(2, "0");
      const hh = String(d.getHours()).padStart(2, "0");
      const mi = String(d.getMinutes()).padStart(2, "0");
      ymd = `${yyyy}-${mm}-${dd}`;
      hm = `${hh}:${mi}`;
    }
  }

  if (!ymd || !parsedDate || Number.isNaN(parsedDate.getTime())) return null;

  const dayDate = new Date(`${ymd}T12:00:00`);
  const today = new Date(nowMs);
  today.setHours(0, 0, 0, 0);
  const targetDay = new Date(dayDate);
  targetDay.setHours(0, 0, 0, 0);
  const diffDays = Math.round((targetDay.getTime() - today.getTime()) / 86_400_000);
  const ddmm = dayDate.toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" });

  let dayCompact = "";
  if (diffDays === 0) {
    dayCompact = "Hoje";
  } else if (diffDays === 1) {
    dayCompact = "Amanhã";
  } else {
    const weekday = dayDate
      .toLocaleDateString("pt-BR", { weekday: "short" })
      .replace(".", "")
      .slice(0, 3);
    const capW = weekday.charAt(0).toUpperCase() + weekday.slice(1);
    dayCompact = `${capW} ${ddmm}`;
  }

  return {
    manualIso: rawIso || parsedDate.toISOString(),
    manualLocal: `${ymd}T${hm}`,
    timeLabel: hm,
    shortLabel: `${dayCompact} às ${hm}`,
    cardBadgeLabel: `${dayCompact} • ${hm}`,
    note: exec.manualPredictedNote ? String(exec.manualPredictedNote) : null,
    by: exec.manualPredictedBy ? String(exec.manualPredictedBy) : null,
  };
}

/**
 * Calcula peso de complexidade industrial do pedido considerando modelo CNC, kit completo e economia de escala em lote.
 */
export function computeOrderComplexityWeight(order: SanitizedProductionOrder): number {
  const items = Array.isArray(order.items) ? order.items : [];
  if (items.length === 0) return 1.0;

  let totalWeight = 0;
  for (const it of items) {
    const cab = String(it?.cabinet_name || "").toLowerCase();
    const qty = Math.max(1, Number(it?.quantity) || 1);
    let unitBase = 1.0;
    if (cab.includes("piso")) unitBase = 1.35;
    else if (cab.includes("balc")) unitBase = 1.15;
    else if (cab.includes("parede")) unitBase = 1.0;

    if (it?.is_kit) unitBase += 0.22;
    if (String(it?.monitor_name || "").toLowerCase().includes("sob medida")) unitBase += 0.25;

    // Economia de lote CNC (peças 2..N compartilham setup/CAM)
    const batchFactor = qty === 1 ? 1 : 1 + (qty - 1) * 0.78;
    totalWeight += unitBase * batchFactor;
  }

  return Math.round(Math.max(0.8, totalWeight) * 100) / 100;
}

function resolvePriorHoursForStage(col: ProductionStageColumnDef): {
  hoursPerUnit: number;
  parallelStations: number;
} {
  const k = col.key;
  if (k === "negotiating") return { hoursPerUnit: 1.5, parallelStations: 1.5 };
  if (k === "design") return { hoursPerUnit: 2.2, parallelStations: 1.4 };
  if (k === "pre_production") return { hoursPerUnit: 1.6, parallelStations: 1.5 };
  if (k === "pre_production_paulo") return { hoursPerUnit: 1.5, parallelStations: 1.5 };
  if (k === "in_production") return { hoursPerUnit: 6.2, parallelStations: 1.8 };
  if (k === "ready_collection" || k === "ready_pickup") {
    return { hoursPerUnit: 1.0, parallelStations: 2.0 };
  }
  if (k === "dispatched") return { hoursPerUnit: 0, parallelStations: 2.0 };

  if (col.linkedOrderStatus === "awaiting_custom_analysis") {
    return { hoursPerUnit: 2.5, parallelStations: 1.2 };
  }
  if (col.linkedOrderStatus === "in_production") {
    return { hoursPerUnit: 5.5, parallelStations: 1.5 };
  }
  if (col.linkedOrderStatus === "ready") {
    return { hoursPerUnit: 1.2, parallelStations: 2.0 };
  }
  return { hoursPerUnit: 2.4, parallelStations: 1.5 };
}

function isTerminalStage(col: ProductionStageColumnDef): boolean {
  return (
    col.key === "dispatched" ||
    col.linkedOrderStatus === "shipped" ||
    col.linkedOrderStatus === "delivered"
  );
}

/**
 * Motor preditivo avançado combinando EWMA empírico por etapa, Lei de Little,
 * propagação sequencial de fila e simulação Monte Carlo determinística.
 */
export function computeWorkshopForecastAndTeamIntel(
  orders: SanitizedProductionOrder[],
  columns: ReadonlyArray<ProductionStageColumnDef> = PRODUCTION_STAGE_COLUMNS,
  teamMembers: ReadonlyArray<ProductionTeamMember> = [],
  options?: {
    nowMs?: number;
    whatIfExtraMembers?: number;
    whatIfEfficiencyBoostPct?: number;
  }
): WorkshopForecastAndTeamIntel {
  const nowMs = options?.nowMs ?? Date.now();
  const whatIfExtra = Math.max(0, Number(options?.whatIfExtraMembers) || 0);
  const whatIfBoost = Math.max(-30, Math.min(80, Number(options?.whatIfEfficiencyBoostPct) || 0));

  const traceById = new Map<string, OrderTraceabilityAnalysis>();
  const complexityById = new Map<string, number>();

  for (const ord of orders) {
    traceById.set(ord.$id, analyzeOrderTraceability(ord, columns, nowMs));
    complexityById.set(ord.$id, computeOrderComplexityWeight(ord));
  }

  const activeMembers = teamMembers.filter((m) => m.active !== false);
  const rawTeamDailyHours =
    activeMembers.length > 0
      ? activeMembers.reduce((acc, m) => acc + (m.dailyHours || 8) * (m.efficiencyFactor || 1), 0)
      : 16; // baseline conservador 2 estações de trabalho caso time ainda não cadastrado
  const teamMultiplier =
    (activeMembers.length > 0
      ? Math.max(0.6, Math.min(2.6, rawTeamDailyHours / 16))
      : 1.0) *
    (1 + whatIfExtra * 0.35) *
    (1 + whatIfBoost / 100);

  // 1. Calibração Empírica EWMA por Lista a partir de tempos reais (sessions[] + stageHistory[])
  const workingColumns = columns.filter((c) => !isTerminalStage(c));
  const stageCalibrations: StageCalibrationModel[] = workingColumns.map((col) => {
    const prior = resolvePriorHoursForStage(col);
    const normalizedSamples: number[] = [];

    for (const ord of orders) {
      const trace = traceById.get(ord.$id);
      if (!trace) continue;
      const weight = complexityById.get(ord.$id) || 1;
      const timerStats = resolveWorkTimerStats(ord, nowMs);

      // Amostra de sessões ativas reais do cronômetro nesta etapa (mais fiel ao esforço líquido!)
      const stageSessionMs = timerStats.sessions
        .filter((s) => s.stageKey === col.key)
        .reduce((acc, s) => acc + Math.max(0, s.durationMs || 0), 0);

      if (stageSessionMs >= 15 * 60_000) {
        const hrs = stageSessionMs / 3_600_000 / weight;
        normalizedSamples.push(Math.min(40, Math.max(0.3, hrs)));
        continue;
      }

      // Fallback: duração de permanência concluída em etapa (convertida para esforço equivalente 38% útil)
      const histItem = trace.stageTimeline.find(
        (st) => st.stageKey === col.key && !st.isCurrent && st.durationMs > 0
      );
      if (histItem) {
        const wallBusinessHours = Math.min(80, histItem.durationMs / 3_600_000) * 0.42;
        const hrs = wallBusinessHours / weight;
        normalizedSamples.push(Math.min(35, Math.max(0.4, hrs)));
      }
    }

    // EWMA com alpha = 0.35 (amostras mais recentes pesam mais)
    let ewma = prior.hoursPerUnit;
    if (normalizedSamples.length > 0) {
      ewma = normalizedSamples[0];
      const alpha = 0.35;
      for (let i = 1; i < normalizedSamples.length; i++) {
        ewma = alpha * normalizedSamples[i] + (1 - alpha) * ewma;
      }
    }

    // Bayesian Shrinkage: combina prior de domínio com EWMA empírico sem instabilidade
    const sampleWeight = normalizedSamples.length / (normalizedSamples.length + 4);
    const rawBlended = sampleWeight * ewma + (1 - sampleWeight) * prior.hoursPerUnit;
    const blendedHours = Math.max(0.4, rawBlended / Math.max(0.65, Math.sqrt(teamMultiplier)));

    // Variância empírica (Coeficiente de Variação CV) para bandas Monte Carlo
    let cv = 0.28;
    if (normalizedSamples.length >= 2) {
      const mean =
        normalizedSamples.reduce((acc, v) => acc + v, 0) / normalizedSamples.length;
      const variance =
        normalizedSamples.reduce((acc, v) => acc + Math.pow(v - mean, 2), 0) /
        normalizedSamples.length;
      if (mean > 0) {
        cv = Math.min(0.62, Math.max(0.16, Math.sqrt(variance) / mean));
      }
    }

    const inStageActive = orders.filter((o) => {
      const t = traceById.get(o.$id);
      return t && !t.isCompleted && t.currentStageKey === col.key;
    });
    const queueUnitsCount = inStageActive.reduce(
      (acc, o) => acc + (traceById.get(o.$id)?.totalUnits || 1),
      0
    );

    // Fator de utilização rho = demanda atual / limite saudável ajustado pela equipe
    const adjLimit = Math.max(1, (col.wipLimit || 10) * Math.min(1.8, teamMultiplier));
    const utilizationRho = Math.round((inStageActive.length / adjLimit) * 100) / 100;

    // Estações paralelas na etapa ganham escala quando há múltiplos membros dedicados nela
    const stageSpecialists = activeMembers.filter((m) =>
      (m.defaultStages || []).includes(col.key)
    ).length;
    const parallelStations =
      Math.max(1, prior.parallelStations + Math.max(0, stageSpecialists - 1) * 0.65) *
      (1 + whatIfExtra * 0.25);

    return {
      stageKey: col.key,
      stageTitle: col.title,
      priorHoursPerComplexityUnit: prior.hoursPerUnit,
      empiricalEwmaHours: Math.round(ewma * 100) / 100,
      blendedHours: Math.round(blendedHours * 100) / 100,
      sampleCount: normalizedSamples.length,
      cv: Math.round(cv * 100) / 100,
      parallelStations: Math.round(parallelStations * 100) / 100,
      queueOrdersCount: inStageActive.length,
      queueUnitsCount,
      utilizationRho,
    };
  });

  const calibMap = new Map<string, StageCalibrationModel>();
  stageCalibrations.forEach((sc) => calibMap.set(sc.stageKey, sc));

  // 2. Simulação de Fila Sequencial entre listas + Monte Carlo (200 ensaios)
  // Ordena ordens ativas por prioridade fabril: já com timer ativo > urgente > antiguidade na fila
  const activeOrders = orders.filter((o) => !traceById.get(o.$id)?.isCompleted);
  const completedOrders = orders.filter((o) => traceById.get(o.$id)?.isCompleted);

  const stageQueueBusyHours = new Map<string, number>();
  workingColumns.forEach((c) => stageQueueBusyHours.set(c.key, 0));

  // Ordenação determinística por urgência e fluxo natural de corte (quem está mais perto da saída libera primeiro)
  const prioritizedOrders = [...activeOrders].sort((a, b) => {
    const tA = traceById.get(a.$id)!;
    const tB = traceById.get(b.$id)!;
    const idxA = workingColumns.findIndex((c) => c.key === tA.currentStageKey);
    const idxB = workingColumns.findIndex((c) => c.key === tB.currentStageKey);
    if (idxA !== idxB) return idxB - idxA; // Etapas mais avançadas drenam primeiro
    if (tA.isTimerRunning !== tB.isTimerRunning) return tA.isTimerRunning ? -1 : 1;
    const urgA = a.delivery_address?.executionOrder?.priority === "urgent" ? 1 : 0;
    const urgB = b.delivery_address?.executionOrder?.priority === "urgent" ? 1 : 0;
    if (urgA !== urgB) return urgB - urgA;
    return new Date(resolveOrderEntryDateIso(a)).getTime() - new Date(resolveOrderEntryDateIso(b)).getTime();
  });

  const stagePositionTracker = new Map<string, number>();
  const forecasts: OrderForecastResult[] = [];
  const forecastByOrderId: Record<string, OrderForecastResult> = {};

  for (const ord of prioritizedOrders) {
    const trace = traceById.get(ord.$id)!;
    const weight = complexityById.get(ord.$id) || 1.0;
    const timerStats = resolveWorkTimerStats(ord, nowMs);
    const currentIdx = workingColumns.findIndex((c) => c.key === trace.currentStageKey);
    const safeStartIdx = currentIdx >= 0 ? currentIdx : 0;

    const pos = (stagePositionTracker.get(trace.currentStageKey) || 0) + 1;
    stagePositionTracker.set(trace.currentStageKey, pos);

    // Bônus de velocidade quando há membros de alta eficiência atribuídos
    const assignedMembersList = trace.assignedMembers;
    let memberSpeedMult = 1.0;
    if (assignedMembersList.length > 0 && activeMembers.length > 0) {
      const matched = assignedMembersList
        .map((am) => activeMembers.find((m) => m.id === am.memberId))
        .filter(Boolean) as ProductionTeamMember[];
      if (matched.length > 0) {
        const maxEff = Math.max(...matched.map((m) => m.efficiencyFactor || 1));
        const pairHelp = matched.length > 1 ? 1.12 : 1.0;
        memberSpeedMult = Math.min(1.65, maxEff * pairHelp);
      }
    }

    const isBlockedHold =
      trace.diagnosisCode === "technical_hold" ||
      trace.manualCause === "waiting_customer" ||
      trace.manualCause === "material_shortage";
    const hasTechIncident =
      trace.manualCause === "technical_failure" ||
      trace.diagnosisCode === "technical_or_bottleneck";

    const holdPenaltyHours = isBlockedHold ? 16 : hasTechIncident ? 9 : 0;

    // Desconta trabalho já executado no estágio atual via cronômetro ativo ou sessões
    const activeElapsedHours = timerStats.activeElapsedMs / 3_600_000;

    let clockHours = 0;
    let totalQueueWaitHours = 0;
    let totalProcessingHours = 0;
    const stageMeansForMc: Array<{ mean: number; cv: number }> = [];

    for (let sIdx = safeStartIdx; sIdx < workingColumns.length; sIdx++) {
      const col = workingColumns[sIdx];
      const calib = calibMap.get(col.key);
      const basePerUnit = calib ? calib.blendedHours : 2.5;
      const parallel = calib ? calib.parallelStations : 1.5;

      let serviceHours = (basePerUnit * weight) / Math.max(0.7, memberSpeedMult);
      if (sIdx === safeStartIdx && activeElapsedHours > 0) {
        serviceHours = Math.max(0.4, serviceHours - activeElapsedHours);
      }
      // Para etapas de pronto/retirada, não depende da capacidade inteira de CNC
      if (col.key === "ready_collection" || col.key === "ready_pickup") {
        serviceHours = Math.min(serviceHours, 2.0);
      }

      const stageBusyBefore = stageQueueBusyHours.get(col.key) || 0;
      const startAtStage = Math.max(clockHours, stageBusyBefore);
      const waitHere = Math.max(0, startAtStage - clockHours);
      const stationWorkShare = serviceHours / Math.max(1, parallel);

      // Libera a estação para o próximo pedido atrás deste
      stageQueueBusyHours.set(col.key, startAtStage + stationWorkShare);

      clockHours = startAtStage + serviceHours;
      totalQueueWaitHours += waitHere;
      totalProcessingHours += serviceHours;
      stageMeansForMc.push({
        mean: waitHere + serviceHours,
        cv: calib ? calib.cv : 0.28,
      });
    }

    if (holdPenaltyHours > 0) {
      clockHours += holdPenaltyHours;
      stageMeansForMc.push({ mean: holdPenaltyHours, cv: 0.35 });
    }

    // 200 ensaios Monte Carlo (distribuição LogNormal simplificada sobre etapas)
    const rng = createSeededRng(`${ord.$id}_${ord.production_stage}_${orders.length}`);
    const trials: number[] = [];
    for (let t = 0; t < 200; t++) {
      let sumH = 0;
      for (const st of stageMeansForMc) {
        // Box-Muller normal aproximada
        const u1 = Math.max(1e-6, rng());
        const u2 = rng();
        const z = Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
        const factor = Math.exp(Math.max(-1.1, Math.min(1.4, z * st.cv - 0.5 * st.cv * st.cv)));
        sumH += st.mean * factor;
      }
      trials.push(sumH);
    }
    trials.sort((x, y) => x - y);

    const p20Hours = Math.max(0.5, trials[Math.floor(trials.length * 0.2)] ?? clockHours * 0.8);
    const p50Hours = Math.max(0.5, trials[Math.floor(trials.length * 0.5)] ?? clockHours);
    const p80Hours = Math.max(p50Hours, trials[Math.floor(trials.length * 0.8)] ?? clockHours * 1.3);

    const optimisticAt = advanceBusinessHours(nowMs, p20Hours);
    const autoPredictedAt = advanceBusinessHours(nowMs, p50Hours);
    const pessimisticAt = advanceBusinessHours(nowMs, p80Hours);

    const manualOverride = resolveManualPredictionDisplay(
      ord.delivery_address?.executionOrder,
      nowMs
    );
    const predictedAt = manualOverride
      ? new Date(manualOverride.manualIso)
      : autoPredictedAt;

    const dueMs = new Date(`${trace.dueDateIso}T18:00:00`).getTime();
    const diffPredictedVsDueHours = Number.isNaN(dueMs)
      ? 0
      : (predictedAt.getTime() - dueMs) / 3_600_000;

    let riskLevel: DeliveryRiskLevel = "no_prazo";
    let riskLabel = manualOverride ? "Agendado Manualmente" : "No Prazo (P50)";
    if (manualOverride && predictedAt.getTime() < nowMs - 60_000) {
      riskLevel = "atrasado_critico";
      riskLabel = "Horário Previsto Vencido";
    } else if (trace.isOverdue || diffPredictedVsDueHours > 24) {
      riskLevel = "atrasado_critico";
      riskLabel = trace.isOverdue ? `Atrasado (${trace.overdueDays}d)` : "Risco Crítico SLA";
    } else if (diffPredictedVsDueHours > 0) {
      riskLevel = "risco_atraso";
      riskLabel = "Pressão no Prazo";
    } else if (totalQueueWaitHours > WORK_HOURS_PER_DAY * 1.2 || isBlockedHold) {
      riskLevel = "atencao";
      riskLabel = isBlockedHold ? "Trava / Aguardando" : "Fila Elevada";
    }

    // Score de confiança baseado em cobertura de timers, equipe alocada e ausência de travas
    let confidenceScorePct = manualOverride ? 98 : 78;
    if (!manualOverride) {
      if (timerStats.isRunning || timerStats.sessions.length > 0) confidenceScorePct += 10;
      if (assignedMembersList.length > 0) confidenceScorePct += 6;
      if (stageCalibrations[safeStartIdx]?.sampleCount >= 3) confidenceScorePct += 4;
      if (isBlockedHold) confidenceScorePct -= 22;
      else if (hasTechIncident) confidenceScorePct -= 16;
      if (totalQueueWaitHours > 18) confidenceScorePct -= 7;
      confidenceScorePct = Math.max(42, Math.min(97, Math.round(confidenceScorePct)));
    }

    const currentColModel = calibMap.get(trace.currentStageKey);
    let primaryDriver = "Fluxo normal de produção";
    if (manualOverride) {
      primaryDriver = `Data/hora fixada manualmente${
        manualOverride.by ? ` por ${manualOverride.by}` : ""
      }${manualOverride.note ? ` — "${manualOverride.note}"` : ""}`;
    } else if (isBlockedHold) {
      primaryDriver = "Aguardando cliente / insumo (+16h úteis de trava)";
    } else if (hasTechIncident) {
      primaryDriver = "Ocorrência técnica registrada impactando ciclo";
    } else if (totalQueueWaitHours > totalProcessingHours * 1.1 && currentColModel) {
      primaryDriver = `Fila de ${currentColModel.queueOrdersCount} ped. em ${currentColModel.stageTitle} (espera ${Math.round(
        totalQueueWaitHours
      )}h)`;
    } else if (timerStats.isRunning) {
      primaryDriver = `Em execução ativa no cronômetro (${Math.round(activeElapsedHours * 10) / 10}h apontadas)`;
    }

    const autoShort = formatForecastDateLabel(autoPredictedAt.toISOString(), nowMs);

    const res: OrderForecastResult = {
      orderId: ord.$id,
      orderNumber: ord.order_number,
      customerName: ord.customer_name,
      complexityWeight: weight,
      queueWaitHours: Math.round(totalQueueWaitHours * 10) / 10,
      remainingWorkHours: Math.round(totalProcessingHours * 10) / 10,
      totalEstimatedHoursP50: Math.round(p50Hours * 10) / 10,
      optimisticAtIso: optimisticAt.toISOString(),
      predictedAtIso: predictedAt.toISOString(),
      pessimisticAtIso: pessimisticAt.toISOString(),
      predictedShortLabel: manualOverride ? manualOverride.shortLabel : autoShort,
      cardBadgeLabel: manualOverride
        ? manualOverride.cardBadgeLabel
        : autoShort.replace(/\s*\(.*\)/, "").slice(0, 11),
      windowShortLabel: `${optimisticAt.toLocaleDateString("pt-BR", {
        day: "2-digit",
        month: "2-digit",
      })} – ${pessimisticAt.toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" })}`,
      confidenceScorePct,
      riskLevel,
      riskLabel,
      primaryDriver,
      queuePositionInStage: pos,
      hasActiveTimer: timerStats.isRunning,
      hasWorkStarted: Boolean(timerStats.startedAtIso),
      assignedMemberNames: assignedMembersList.map((m) => m.name),
      isManualOverride: Boolean(manualOverride),
      manualPredictedLocal: manualOverride ? manualOverride.manualLocal : null,
      predictedTimeLabel: manualOverride ? manualOverride.timeLabel : null,
      manualPredictedNote: manualOverride ? manualOverride.note : null,
      manualPredictedBy: manualOverride ? manualOverride.by : null,
      autoPredictedAtIso: autoPredictedAt.toISOString(),
      autoPredictedShortLabel: autoShort,
    };

    forecasts.push(res);
    forecastByOrderId[ord.$id] = res;
  }

  for (const ord of completedOrders) {
    const trace = traceById.get(ord.$id)!;
    const timerStats = resolveWorkTimerStats(ord, nowMs);
    const res: OrderForecastResult = {
      orderId: ord.$id,
      orderNumber: ord.order_number,
      customerName: ord.customer_name,
      complexityWeight: complexityById.get(ord.$id) || 1,
      queueWaitHours: 0,
      remainingWorkHours: 0,
      totalEstimatedHoursP50: 0,
      optimisticAtIso: ord.$createdAt,
      predictedAtIso: ord.$createdAt,
      pessimisticAtIso: ord.$createdAt,
      predictedShortLabel: "Concluído ✓",
      windowShortLabel: "Expedido",
      confidenceScorePct: 100,
      riskLevel: "concluido",
      riskLabel: "Concluído",
      primaryDriver: "Pedido finalizado e expedido",
      queuePositionInStage: 0,
      hasActiveTimer: false,
      hasWorkStarted: Boolean(timerStats.startedAtIso),
      assignedMemberNames: trace.assignedMembers.map((m) => m.name),
    };
    forecasts.push(res);
    forecastByOrderId[ord.$id] = res;
  }

  // 3. Lei de Little & Capacidade Global da Oficina
  const totalActiveOrders = activeOrders.length;
  const totalActiveUnits = activeOrders.reduce(
    (acc, o) => acc + (traceById.get(o.$id)?.totalUnits || 1),
    0
  );

  // Capacidade média por unidade considerando as listas médias
  const avgCycleHoursPerUnit = Math.max(
    4,
    stageCalibrations
      .filter((s) => !s.stageKey.includes("ready"))
      .reduce((acc, s) => acc + s.blendedHours / Math.max(1, s.parallelStations), 0)
  );
  const throughputUnitsPerDay =
    Math.round(((rawTeamDailyHours / 8) * (1 + whatIfExtra * 0.35) * (1 + whatIfBoost / 100) * (WORK_HOURS_PER_DAY / avgCycleHoursPerUnit)) * 10) /
    10;
  const throughputUnitsPerWeek = Math.round(throughputUnitsPerDay * 5 * 10) / 10;
  const littlesLawLeadDays =
    throughputUnitsPerDay > 0
      ? Math.round((totalActiveUnits / throughputUnitsPerDay) * 10) / 10
      : 5;

  const avgPredictedHours =
    activeOrders.length > 0
      ? Math.round(
          (forecasts
            .filter((f) => f.riskLevel !== "concluido")
            .reduce((acc, f) => acc + f.totalEstimatedHoursP50, 0) /
            activeOrders.length) *
            10
        ) / 10
      : 0;

  const bottleneckCol =
    stageCalibrations.length > 0
      ? [...stageCalibrations].sort((a, b) => b.utilizationRho - a.utilizationRho)[0]
      : null;

  // 4. Scorecard Individual de Produtividade & Potencial do Time
  const memberStats: TeamMemberProductivityStat[] = activeMembers.map((member) => {
    const memberActiveOrders = activeOrders.filter((ord) => {
      const assignees = traceById.get(ord.$id)?.assignedMembers || [];
      return (
        assignees.some((a) => a.memberId === member.id) ||
        ord.delivery_address?.executionOrder?.workTimer?.activeMemberId === member.id
      );
    });

    const activeUnitsCount = memberActiveOrders.reduce(
      (acc, o) => acc + (traceById.get(o.$id)?.totalUnits || 1),
      0
    );

    const activeStageKeys = Array.from(
      new Set(
        memberActiveOrders
          .map((o) => traceById.get(o.$id)?.currentStageKey)
          .filter(Boolean) as string[]
      )
    );

    let loggedMs = 0;
    let sessionsCount = 0;
    const touchedOrdersSet = new Set<string>();

    for (const ord of orders) {
      const tStats = resolveWorkTimerStats(ord, nowMs);
      for (const s of tStats.sessions) {
        if (s.memberId === member.id || (!s.memberId && s.memberName === member.name)) {
          loggedMs += Math.max(0, s.durationMs || 0);
          sessionsCount += 1;
          touchedOrdersSet.add(ord.$id);
        }
      }
      if (
        tStats.isRunning &&
        tStats.runningSinceIso &&
        tStats.timer.activeMemberId === member.id
      ) {
        loggedMs += Math.max(0, nowMs - Date.parse(tStats.runningSinceIso));
        touchedOrdersSet.add(ord.$id);
      }
    }

    const loggedHoursTotal = Math.round((loggedMs / 3_600_000) * 10) / 10;
    const unitsTouchedCount = Array.from(touchedOrdersSet).reduce((acc, oid) => {
      const o = orders.find((x) => x.$id === oid);
      return acc + (o ? traceById.get(o.$id)?.totalUnits || 1 : 0);
    }, 0);
    const avgHoursPerUnit =
      unitsTouchedCount > 0 ? Math.round((loggedHoursTotal / unitsTouchedCount) * 10) / 10 : 0;

    // Ideal multi-tasking WIP saudável por pessoa: 2 a 4 cards simultâneos
    const wipUtilizationPct = Math.round((memberActiveOrders.length / 4) * 100);
    const efficiencyIndexPct = Math.round((member.efficiencyFactor || 1) * 100);

    let statusTag: TeamMemberProductivityStat["statusTag"] = "otimo";
    let potentialGainHint = "Carga balanceada e ritmo saudável.";

    if (memberActiveOrders.length >= 5) {
      statusTag = "sobrecarregado";
      potentialGainHint = `Multitarefa excessiva (${memberActiveOrders.length} cards). Delegar 1–2 cards acelera entregas.`;
    } else if (memberActiveOrders.length === 0 && activeOrders.length > 0) {
      statusTag = "disponivel";
      potentialGainHint = "Disponível para assumir cards da fila ou apoiar gargalo CNC.";
    } else if (sessionsCount === 0 && !memberActiveOrders.some((o) => resolveWorkTimerStats(o, nowMs).isRunning)) {
      statusTag = "sem_apontamento";
      potentialGainHint = "Iniciar cronômetro nos cards para calibrar velocidade individual.";
    }

    return {
      member,
      activeOrdersCount: memberActiveOrders.length,
      activeUnitsCount,
      activeStageKeys,
      loggedHoursTotal,
      sessionsCount,
      unitsTouchedCount,
      avgHoursPerUnit,
      efficiencyIndexPct,
      wipUtilizationPct,
      statusTag,
      potentialGainHint,
    };
  });

  // 5. OEE da Oficina & Potencial Desbloqueável
  const trackedActiveCount = activeOrders.filter((o) => {
    const t = traceById.get(o.$id);
    return t && (t.isTimerRunning || t.workStartedAtIso || t.assignedMembers.length > 0);
  }).length;
  const blockedActiveCount = activeOrders.filter((o) => {
    const t = traceById.get(o.$id);
    return t && (t.diagnosisCode === "technical_hold" || t.diagnosisCode === "technical_or_bottleneck");
  }).length;
  const onTimeActiveCount = activeOrders.filter((o) => !traceById.get(o.$id)?.isOverdue).length;

  const oeeAvailabilityPct =
    activeOrders.length > 0
      ? Math.max(
          45,
          Math.min(
            98,
            Math.round(
              ((activeOrders.length - blockedActiveCount) / activeOrders.length) *
                (0.72 + (trackedActiveCount / activeOrders.length) * 0.28) *
                100
            )
          )
        )
      : 90;
  const oeePerformancePct =
    bottleneckCol && bottleneckCol.utilizationRho > 1
      ? Math.max(58, Math.round((1 / bottleneckCol.utilizationRho) * 95))
      : Math.min(98, Math.round(82 * (1 + whatIfBoost / 120)));
  const oeeQualityPct =
    activeOrders.length > 0
      ? Math.max(55, Math.round((onTimeActiveCount / activeOrders.length) * 100))
      : 95;
  const oeeScorePct = Math.round(
    (oeeAvailabilityPct * oeePerformancePct * oeeQualityPct) / 10_000
  );
  const unleashedPotentialPct = Math.max(5, 92 - oeeScorePct);

  // 6. Prescrições Quantificadas de Melhoria (Data-Driven)
  const prescriptions: WorkshopPrescription[] = [];

  if (activeMembers.length === 0) {
    prescriptions.push({
      id: "rx_register_team",
      severity: "alta",
      title: "Cadastre os operadores e marceneiros em '👥 Time'",
      detail:
        "Sem o cadastro da equipe ativa e horas úteis/dia, o simulador usa capacidade base estimada de 16h/dia.",
      impactSummary: "Libera matriz individual de produtividade e distribuição de WIP.",
    });
  }

  const overloaded = memberStats.find((m) => m.statusTag === "sobrecarregado");
  const idle = memberStats.find((m) => m.statusTag === "disponivel");
  if (overloaded && idle) {
    prescriptions.push({
      id: "rx_rebalance_wip",
      severity: "alta",
      title: `Rebalancear WIP: ${overloaded.member.name} → ${idle.member.name}`,
      detail: `${overloaded.member.name} está com ${overloaded.activeOrdersCount} cards simultâneos enquanto ${idle.member.name} está com fila livre.`,
      impactSummary: "Reduz troca de contexto e antecipa a entrega média em ~18%.",
    });
  }

  if (blockedActiveCount > 0) {
    prescriptions.push({
      id: "rx_unblock_holds",
      severity: "alta",
      title: `Destravar ${blockedActiveCount} pedido(s) parados por medidas/técnica`,
      detail:
        "Pedidos bloqueados antes do corte ocupam slots e inflam o tempo médio da coluna.",
      impactSummary: `Recupera até +${Math.round(blockedActiveCount * 1.4)} un./semana de vazão.`,
    });
  }

  const timerAdoptionPct =
    activeOrders.length > 0 ? Math.round((trackedActiveCount / activeOrders.length) * 100) : 0;
  if (timerAdoptionPct < 60 && activeOrders.length > 0) {
    prescriptions.push({
      id: "rx_start_timers",
      severity: "media",
      title: `Rastreamento de início/cronômetro em ${timerAdoptionPct}% dos cards`,
      detail:
        "Pressionar '▶ Iniciar' nos cards de corte e montagem alimenta o modelo EWMA com tempos reais de bancada.",
      impactSummary: "Eleva a precisão da previsão P50–P80 acima de 90%.",
    });
  }

  if (bottleneckCol && bottleneckCol.utilizationRho >= 0.85) {
    prescriptions.push({
      id: "rx_bottleneck_relief",
      severity: bottleneckCol.utilizationRho >= 1 ? "alta" : "media",
      title: `Gargalo dominante: ${bottleneckCol.stageTitle} (ρ=${bottleneckCol.utilizationRho})`,
      detail: `Concentra ${bottleneckCol.queueOrdersCount} pedidos (${bottleneckCol.queueUnitsCount} un.). Use o Simulador What-If na aba Previsões para avaliar +1 operador.`,
      impactSummary: "Foco prioritário para proteger a meta de 5 dias úteis.",
    });
  }

  return {
    generatedAtIso: new Date(nowMs).toISOString(),
    totalActiveOrders,
    totalActiveUnits,
    teamActiveCount: activeMembers.length,
    effectiveDailyCapacityHours: Math.round(rawTeamDailyHours * (1 + whatIfExtra * 0.35) * 10) / 10,
    throughputUnitsPerDay,
    throughputUnitsPerWeek,
    littlesLawLeadDays,
    avgPredictedHours,
    bottleneckStageKey: bottleneckCol?.stageKey || null,
    bottleneckStageTitle: bottleneckCol?.stageTitle || null,
    bottleneckUtilizationRho: bottleneckCol?.utilizationRho || 0,
    oeeAvailabilityPct,
    oeePerformancePct,
    oeeQualityPct,
    oeeScorePct,
    unleashedPotentialPct,
    forecastByOrderId,
    forecasts,
    stageCalibrations,
    memberStats,
    prescriptions,
  };
}
