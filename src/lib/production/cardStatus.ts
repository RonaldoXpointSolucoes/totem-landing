export type ProductionCardOperationalStatusId =
  | "none"
  | "producing_today"
  | "cutting_now"
  | "assembling_kit"
  | "ship_today"
  | "quality_packaging"
  | "scheduled_tomorrow"
  | "waiting_material"
  | "waiting_definition";

export type ProductionCardExecutionPhase =
  | "active_production"
  | "queued_hold"
  | "blocked_pause"
  | "none";

export interface CardStatusHistoryEntry {
  id: string;
  statusId: ProductionCardOperationalStatusId;
  statusLabel: string;
  emoji: string;
  phase: ProductionCardExecutionPhase;
  stageKey: string;
  stageTitle: string;
  startedAt: string;
  endedAt?: string | null;
  durationMs?: number | null;
  actor: string;
  note?: string;
}

export interface ProductionLifecycleRecord {
  enteredQueueAt?: string | null;
  enteredProductionLineAt?: string | null;
  enteredProductionLineStageKey?: string | null;
  enteredProductionLineStageTitle?: string | null;
  enteredProductionLineActor?: string | null;
  enteredPauloAt?: string | null;
  enteredCncAt?: string | null;
  activeStartedAt?: string | null;
  activeStartedBy?: string | null;
  activeStartedStatusId?: ProductionCardOperationalStatusId | null;
  activeStartedStatusLabel?: string | null;
  activeStartedInStageKey?: string | null;
  activeStartedInStageTitle?: string | null;
  activeStartedStageEnteredAt?: string | null;
  lastResumedAt?: string | null;
  completedAt?: string | null;
  completedStageKey?: string | null;
  completedStageTitle?: string | null;
  completedBy?: string | null;
  reopenedCount?: number;
}

export interface ProductionCardStatusDef {
  id: ProductionCardOperationalStatusId;
  label: string;
  shortLabel: string;
  emoji: string;
  description: string;
  /** Define se o status inicia/mantém o cronômetro ativo ou pausa a produção */
  executionPhase: ProductionCardExecutionPhase;
  /** Conta no filtro e KPI "🔥 Hoje" (sendo executado/despachado hoje) */
  isTodayFocus: boolean;
  /** Ordem de prioridade ao ordenar a lista por "Produzindo Hoje 1º" */
  sortRank: number;
  accentHex: string;
  cardBorderCompactClass: string;
  cardBorderDetailedClass: string;
  topStripClass: string;
  pillClass: string;
  noteBoxClass: string;
  selectorActiveClass: string;
  dotClass: string;
}

export const PRODUCTION_CARD_STATUS_LIST: ReadonlyArray<ProductionCardStatusDef> = [
  {
    id: "producing_today",
    label: "Em Produção Hoje",
    shortLabel: "Produzindo Hoje",
    emoji: "🔥",
    description: "Separado para execução ativa na bancada / marcenaria hoje",
    executionPhase: "active_production",
    isTodayFocus: true,
    sortRank: 1,
    accentHex: "#10b981",
    cardBorderCompactClass:
      "border-emerald-400 ring-2 ring-emerald-400/35 shadow-md shadow-emerald-950/40",
    cardBorderDetailedClass:
      "border-emerald-400 ring-2 ring-emerald-400/35 shadow-xl shadow-emerald-950/45",
    topStripClass:
      "bg-gradient-to-r from-emerald-500 via-teal-400 to-emerald-500 text-slate-950",
    pillClass:
      "bg-emerald-500/25 hover:bg-emerald-500/35 border-emerald-400 text-emerald-200",
    noteBoxClass:
      "bg-emerald-950/55 border-emerald-500/45 text-emerald-100",
    selectorActiveClass:
      "bg-emerald-500/20 border-emerald-400 ring-2 ring-emerald-400/40 text-white",
    dotClass: "bg-emerald-400",
  },
  {
    id: "cutting_now",
    label: "Cortando na Router CNC",
    shortLabel: "Cortando na CNC",
    emoji: "⚙️",
    description: "Chapa MDF na mesa da Router CNC / usinagem em andamento",
    executionPhase: "active_production",
    isTodayFocus: true,
    sortRank: 2,
    accentHex: "#06b6d4",
    cardBorderCompactClass:
      "border-cyan-400 ring-2 ring-cyan-400/35 shadow-md shadow-cyan-950/40",
    cardBorderDetailedClass:
      "border-cyan-400 ring-2 ring-cyan-400/35 shadow-xl shadow-cyan-950/45",
    topStripClass:
      "bg-gradient-to-r from-cyan-400 via-sky-400 to-cyan-400 text-slate-950",
    pillClass:
      "bg-cyan-500/25 hover:bg-cyan-500/35 border-cyan-400 text-cyan-200",
    noteBoxClass:
      "bg-cyan-950/55 border-cyan-500/45 text-cyan-100",
    selectorActiveClass:
      "bg-cyan-500/20 border-cyan-400 ring-2 ring-cyan-400/40 text-white",
    dotClass: "bg-cyan-400",
  },
  {
    id: "ship_today",
    label: "Sai Hoje / Prioridade",
    shortLabel: "Sai Hoje!",
    emoji: "🚚",
    description: "Compromisso de despacho, coleta ou retirada do cliente ainda hoje",
    executionPhase: "active_production",
    isTodayFocus: true,
    sortRank: 3,
    accentHex: "#f43f5e",
    cardBorderCompactClass:
      "border-rose-500 ring-2 ring-rose-500/40 shadow-md shadow-rose-950/45",
    cardBorderDetailedClass:
      "border-rose-500 ring-2 ring-rose-500/40 shadow-xl shadow-rose-950/50",
    topStripClass:
      "bg-gradient-to-r from-rose-500 via-orange-400 to-rose-500 text-white",
    pillClass:
      "bg-rose-500/25 hover:bg-rose-500/35 border-rose-400 text-rose-200",
    noteBoxClass:
      "bg-rose-950/55 border-rose-500/45 text-rose-100",
    selectorActiveClass:
      "bg-rose-500/20 border-rose-400 ring-2 ring-rose-400/40 text-white",
    dotClass: "bg-rose-500",
  },
  {
    id: "assembling_kit",
    label: "Montagem & Elétrica",
    shortLabel: "Montagem / Kit",
    emoji: "🔧",
    description: "Acabamento MDF, fita, fechadura, coolers, tela e impressora",
    executionPhase: "active_production",
    isTodayFocus: true,
    sortRank: 4,
    accentHex: "#3b82f6",
    cardBorderCompactClass:
      "border-blue-400 ring-2 ring-blue-400/30 shadow-md shadow-blue-950/40",
    cardBorderDetailedClass:
      "border-blue-400 ring-2 ring-blue-400/30 shadow-xl shadow-blue-950/45",
    topStripClass:
      "bg-gradient-to-r from-blue-500 via-indigo-400 to-blue-500 text-white",
    pillClass:
      "bg-blue-500/25 hover:bg-blue-500/35 border-blue-400 text-blue-200",
    noteBoxClass:
      "bg-blue-950/55 border-blue-500/45 text-blue-100",
    selectorActiveClass:
      "bg-blue-500/20 border-blue-400 ring-2 ring-blue-400/40 text-white",
    dotClass: "bg-blue-400",
  },
  {
    id: "quality_packaging",
    label: "Revisão & Embalagem",
    shortLabel: "Embalando / QA",
    emoji: "📦",
    description: "Teste final do totem, limpeza e proteção com cantoneiras",
    executionPhase: "active_production",
    isTodayFocus: true,
    sortRank: 5,
    accentHex: "#14b8a6",
    cardBorderCompactClass:
      "border-teal-400 ring-1 ring-teal-400/30 shadow-sm",
    cardBorderDetailedClass:
      "border-teal-400 ring-2 ring-teal-400/30 shadow-lg",
    topStripClass:
      "bg-gradient-to-r from-teal-400 via-emerald-400 to-teal-400 text-slate-950",
    pillClass:
      "bg-teal-500/25 hover:bg-teal-500/35 border-teal-400 text-teal-200",
    noteBoxClass:
      "bg-teal-950/55 border-teal-500/45 text-teal-100",
    selectorActiveClass:
      "bg-teal-500/20 border-teal-400 ring-2 ring-teal-400/40 text-white",
    dotClass: "bg-teal-400",
  },
  {
    id: "scheduled_tomorrow",
    label: "Programado p/ Amanhã",
    shortLabel: "P/ Amanhã",
    emoji: "📅",
    description: "Organizado na fila para iniciar no próximo turno / amanhã",
    executionPhase: "queued_hold",
    isTodayFocus: false,
    sortRank: 60,
    accentHex: "#a855f7",
    cardBorderCompactClass:
      "border-violet-400/90 ring-1 ring-violet-400/25 shadow-sm",
    cardBorderDetailedClass:
      "border-violet-400/90 ring-2 ring-violet-400/25 shadow-lg",
    topStripClass:
      "bg-gradient-to-r from-violet-500 via-purple-400 to-violet-500 text-white",
    pillClass:
      "bg-violet-500/25 hover:bg-violet-500/35 border-violet-400 text-violet-200",
    noteBoxClass:
      "bg-violet-950/55 border-violet-500/45 text-violet-100",
    selectorActiveClass:
      "bg-violet-500/20 border-violet-400 ring-2 ring-violet-400/40 text-white",
    dotClass: "bg-violet-400",
  },
  {
    id: "waiting_material",
    label: "Falta Material / Peça",
    shortLabel: "Falta Peça/Mat.",
    emoji: "🧱",
    description: "Pausado aguardando chegar MDF, tela, impressora, fonte ou acessório",
    executionPhase: "blocked_pause",
    isTodayFocus: false,
    sortRank: 70,
    accentHex: "#f97316",
    cardBorderCompactClass:
      "border-orange-400 ring-1 ring-orange-400/30 shadow-sm",
    cardBorderDetailedClass:
      "border-orange-400 ring-2 ring-orange-400/30 shadow-lg",
    topStripClass:
      "bg-gradient-to-r from-orange-500 via-amber-400 to-orange-500 text-slate-950",
    pillClass:
      "bg-orange-500/25 hover:bg-orange-500/35 border-orange-400 text-orange-200",
    noteBoxClass:
      "bg-orange-950/55 border-orange-500/45 text-orange-100",
    selectorActiveClass:
      "bg-orange-500/20 border-orange-400 ring-2 ring-orange-400/40 text-white",
    dotClass: "bg-orange-400",
  },
  {
    id: "waiting_definition",
    label: "Aguardando Definição",
    shortLabel: "Aguard. Cliente",
    emoji: "⏸️",
    description: "Aguardando medida de tela, foto, gabarito CNC ou resposta comercial",
    executionPhase: "blocked_pause",
    isTodayFocus: false,
    sortRank: 80,
    accentHex: "#eab308",
    cardBorderCompactClass:
      "border-amber-400 ring-1 ring-amber-400/30 shadow-sm",
    cardBorderDetailedClass:
      "border-amber-400 ring-2 ring-amber-400/30 shadow-lg",
    topStripClass:
      "bg-gradient-to-r from-amber-400 via-yellow-300 to-amber-400 text-slate-950",
    pillClass:
      "bg-amber-500/25 hover:bg-amber-500/35 border-amber-400 text-amber-200",
    noteBoxClass:
      "bg-amber-950/55 border-amber-500/45 text-amber-100",
    selectorActiveClass:
      "bg-amber-500/20 border-amber-400 ring-2 ring-amber-400/40 text-white",
    dotClass: "bg-amber-400",
  },
];

export const CARD_STATUS_QUICK_NOTES: ReadonlyArray<string> = [
  "Cortando chapas na Router agora",
  "Prioridade máxima de hoje",
  "Montando gabinete na bancada",
  "Instalando tela + impressora + kit",
  "Finaliza e embala ainda hoje",
  "Coleta / Transportadora hoje",
  "Cliente retira hoje no local",
  "Em teste final e limpeza",
  "Separado p/ cortar amanhã cedo",
  "Aguardando chegar tela / hardware",
  "Falta chapa MDF / insumo",
  "Falta confirmar medida da tela",
];

const STATUS_MAP = new Map<string, ProductionCardStatusDef>(
  PRODUCTION_CARD_STATUS_LIST.map((s) => [s.id, s])
);

export function resolveProductionCardStatus(
  rawStatusId?: string | null
): ProductionCardStatusDef | null {
  const clean = String(rawStatusId || "").trim().toLowerCase();
  if (!clean || clean === "none") return null;
  return STATUS_MAP.get(clean) || null;
}

export function getCardStatusExecutionPhase(
  rawStatusId?: string | null
): ProductionCardExecutionPhase {
  const def = resolveProductionCardStatus(rawStatusId);
  return def ? def.executionPhase : "none";
}

export function isActiveProductionCardStatus(rawStatusId?: string | null): boolean {
  return getCardStatusExecutionPhase(rawStatusId) === "active_production";
}

export function isPausedOrHoldCardStatus(rawStatusId?: string | null): boolean {
  const phase = getCardStatusExecutionPhase(rawStatusId);
  return phase === "blocked_pause" || phase === "queued_hold";
}

export function extractOrderCardOperationalStatus(order: {
  delivery_address?: { executionOrder?: Record<string, any> | null } | null;
}): {
  statusId: ProductionCardOperationalStatusId;
  statusDef: ProductionCardStatusDef | null;
  statusNote: string;
  updatedAt: string | null;
  updatedBy: string | null;
} {
  const exec = order?.delivery_address?.executionOrder || {};
  const def = resolveProductionCardStatus(exec?.cardStatus);
  const note = typeof exec?.cardStatusNote === "string" ? exec.cardStatusNote.trim().slice(0, 140) : "";
  return {
    statusId: def ? def.id : "none",
    statusDef: def,
    statusNote: note,
    updatedAt: typeof exec?.cardStatusUpdatedAt === "string" ? exec.cardStatusUpdatedAt : null,
    updatedBy: typeof exec?.cardStatusUpdatedBy === "string" ? exec.cardStatusUpdatedBy : null,
  };
}
