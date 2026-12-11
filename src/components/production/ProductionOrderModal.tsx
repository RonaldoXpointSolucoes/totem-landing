"use client";

import React, { useEffect, useRef, useState } from "react";
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  Camera,
  Check,
  CheckCircle2,
  CheckSquare,
  Clock,
  Cpu,
  Download,
  FileCode2,
  FileText,
  Gauge,
  History,
  Home,
  MessageSquare,
  Monitor,
  Package,
  Pause,
  Play,
  Printer,
  RefreshCw,
  RotateCcw,
  Send,
  Square,
  Trash2,
  Truck,
  Upload,
  User,
  UserPlus,
  Users,
  Wrench,
  X,
  XCircle,
} from "lucide-react";
import { SanitizedProductionOrder } from "@/lib/production/sanitizeOrderForProduction";
import {
  PRODUCTION_STAGE_COLUMNS,
  ProductionStageColumnDef,
  ProductionStageKey,
} from "@/lib/production/productionStages";
import {
  analyzeOrderTraceability,
  DELAY_CAUSE_LABELS,
  DelayIncidentEntry,
  DelayRootCause,
  formatDurationCompact,
  formatDurationVerbose,
  formatStopwatchHms,
  resolveWorkTimerStats,
} from "@/lib/production/productionAnalytics";
import { OrderForecastResult } from "@/lib/production/productionForecasting";
import {
  ProductionCardAssignee,
  ProductionTeamMember,
} from "@/lib/production/productionTeam";
import {
  extractProductionCardSummary,
  handleCabinetImageError,
} from "@/lib/production/cabinetVisuals";
import {
  ProductionAuditEntry,
  formatFileBytesShort,
} from "@/lib/production/productionAudit";
import { ColorSwatchDot } from "./ProductionKanbanCard";
import { resolveKitEquipmentSummary, buildOrderDeliveryChecklist } from "@/modules/catalog/kitDefaults";

export interface ProductionOrderModalProps {
  order: SanitizedProductionOrder;
  columns?: ProductionStageColumnDef[];
  teamMembers?: ProductionTeamMember[];
  forecast?: OrderForecastResult;
  operatorDefaultName: string;
  onClose: () => void;
  onOpenPrintOp: (order: SanitizedProductionOrder) => void;
  onMoveStage: (orderId: string, targetStage: ProductionStageKey) => Promise<void>;
  onSaveMetadata: (
    orderId: string,
    payload: {
      trelloCard?: Record<string, any>;
      executionOrderPatch?: Record<string, any>;
    }
  ) => Promise<void>;
  onTimerAction?: (
    orderId: string,
    action: "start" | "pause" | "finish" | "set_start" | "reset",
    opts?: {
      memberId?: string | null;
      memberName?: string | null;
      customStartedAt?: string | null;
      note?: string;
    }
  ) => Promise<void>;
  onUpdateAssignees?: (
    orderId: string,
    assignees: ProductionCardAssignee[]
  ) => Promise<void>;
  onOpenTeamManager?: () => void;
  onZoomPhoto: (photoUrl: string, title: string) => void;
}

function toDatetimeLocalValue(iso: string | null | undefined): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(
    d.getHours()
  )}:${pad(d.getMinutes())}`;
}

export function ProductionOrderModal({
  order,
  columns,
  teamMembers = [],
  forecast,
  operatorDefaultName,
  onClose,
  onOpenPrintOp,
  onMoveStage,
  onSaveMetadata,
  onTimerAction,
  onUpdateAssignees,
  onOpenTeamManager,
  onZoomPhoto,
}: ProductionOrderModalProps) {
  const stageColumns = columns && columns.length > 0 ? columns : PRODUCTION_STAGE_COLUMNS;
  const rawTimerStats = resolveWorkTimerStats(order);
  const [liveNowMs, setLiveNowMs] = useState<number>(() => Date.now());

  useEffect(() => {
    if (!rawTimerStats.isRunning) return;
    setLiveNowMs(Date.now());
    const interval = setInterval(() => setLiveNowMs(Date.now()), 1000);
    return () => clearInterval(interval);
  }, [rawTimerStats.isRunning, rawTimerStats.runningSinceIso]);

  const timerStats = rawTimerStats.isRunning
    ? resolveWorkTimerStats(order, liveNowMs)
    : rawTimerStats;
  const trace = analyzeOrderTraceability(
    order,
    stageColumns,
    rawTimerStats.isRunning ? liveNowMs : undefined
  );
  const summary = extractProductionCardSummary(order);
  const addr = order.delivery_address || {};
  const exec = addr.executionOrder || {};
  const trelloMeta = exec.trelloCard || {};

  const activeTeamMembers = teamMembers.filter((m) => m.active !== false);
  const cardAssignees = trace.assignedMembers;
  const [timerOperatorId, setTimerOperatorId] = useState<string>(
    timerStats.timer.activeMemberId || cardAssignees[0]?.memberId || ""
  );
  const [customStartInput, setCustomStartInput] = useState<string>(
    toDatetimeLocalValue(timerStats.startedAtIso)
  );
  useEffect(() => {
    setCustomStartInput(toDatetimeLocalValue(timerStats.startedAtIso));
  }, [timerStats.startedAtIso]);

  const initialChecklist: Array<{ id: string; text: string; done: boolean }> =
    Array.isArray(trelloMeta.checklist) && trelloMeta.checklist.length > 0
      ? trelloMeta.checklist
      : Array.isArray(exec.checklist) && exec.checklist.length > 0
      ? exec.checklist
      : [
          {
            id: "chk_cnc_1",
            text: "1. Corte de chapas MDF na Router CNC e acabamento de bordas",
            done: ["ready", "shipped", "delivered"].includes(order.status),
          },
          {
            id: "chk_cnc_2",
            text: "2. Conferir abertura da Tela, furação VESA e rasgo da Impressora",
            done: ["ready", "shipped", "delivered"].includes(order.status),
          },
          {
            id: "chk_cnc_3",
            text: "3. Conferir Kit (Coolers, Botão, Régua, Cabos, Chaves e Parafusos)",
            done: ["ready", "shipped", "delivered"].includes(order.status),
          },
          {
            id: "chk_cnc_4",
            text: "4. Embalagem protegida com cantoneiras e identificação do cliente",
            done: ["shipped", "delivered"].includes(order.status),
          },
        ];

  const [checklist, setChecklist] = useState(initialChecklist);
  const [newTaskText, setNewTaskText] = useState("");
  const [comments, setComments] = useState<
    Array<{ id: string; author: string; text: string; createdAt: string }>
  >(Array.isArray(trelloMeta.comments) ? trelloMeta.comments : []);
  const [newCommentText, setNewCommentText] = useState("");
  const [assignedOperator, setAssignedOperator] = useState<string>(
    trelloMeta.assignedOperator || exec.technicianName || ""
  );
  const [priority, setPriority] = useState<"normal" | "urgent">(
    trelloMeta.priority === "urgent" || exec.priority === "urgent" ? "urgent" : "normal"
  );
  const [dueDate, setDueDate] = useState<string>(
    trelloMeta.dueDate || exec.deadlineDate || ""
  );
  const [attachments, setAttachments] = useState<any[]>(
    Array.isArray(exec.attachments) ? exec.attachments : []
  );
  const [cutFiles, setCutFiles] = useState<any[]>(
    Array.isArray(exec.cutFiles) ? exec.cutFiles : []
  );
  const [isUploadingCutFiles, setIsUploadingCutFiles] = useState(false);
  const [isCutDropActive, setIsCutDropActive] = useState(false);
  const cutFileInputRef = useRef<HTMLInputElement | null>(null);
  const [delayCause, setDelayCause] = useState<DelayRootCause>(
    (exec.delayCause as DelayRootCause) || "none"
  );
  const [delayIncidents, setDelayIncidents] = useState<DelayIncidentEntry[]>(
    Array.isArray(exec.delayIncidents) ? exec.delayIncidents : []
  );
  const [incidentCause, setIncidentCause] = useState<DelayRootCause>(
    exec.delayCause && exec.delayCause !== "none"
      ? (exec.delayCause as DelayRootCause)
      : "technical_failure"
  );
  const [incidentReason, setIncidentReason] = useState("");
  const [isSaving, setIsSaving] = useState(false);
  const [isUploadingPhoto, setIsUploadingPhoto] = useState(false);
  const photoInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    setAttachments(Array.isArray(exec.attachments) ? exec.attachments : []);
    setCutFiles(Array.isArray(exec.cutFiles) ? exec.cutFiles : []);
  }, [order.$id, exec.attachments, exec.cutFiles]);

  const cardAuditLog: ProductionAuditEntry[] = Array.isArray(exec.auditLog)
    ? exec.auditLog
    : [];

  const handleChangeDelayCause = async (nextCause: DelayRootCause) => {
    setDelayCause(nextCause);
    await persistPatch({ executionOrderPatch: { delayCause: nextCause } });
  };

  const handleAddDelayIncident = async () => {
    const reason = incidentReason.trim();
    if (!reason) return;
    const nextEntry: DelayIncidentEntry = {
      id: `dly_${Date.now()}`,
      cause: incidentCause,
      reason,
      stageKey: trace.currentStageKey,
      stageTitle: trace.currentStageTitle,
      createdAt: new Date().toISOString(),
      actor: assignedOperator.trim() || operatorDefaultName || "Marcenaria CNC",
    };
    const nextIncidents = [nextEntry, ...delayIncidents];
    const nextCause = delayCause === "none" && incidentCause !== "none" ? incidentCause : delayCause;
    setIncidentReason("");
    setDelayIncidents(nextIncidents);
    setDelayCause(nextCause);
    await persistPatch({
      executionOrderPatch: {
        delayCause: nextCause,
        delayIncidents: nextIncidents,
      },
    });
  };

  const handleRemoveDelayIncident = async (incidentId: string) => {
    const nextIncidents = delayIncidents.filter((item) => item.id !== incidentId);
    setDelayIncidents(nextIncidents);
    await persistPatch({
      executionOrderPatch: { delayIncidents: nextIncidents },
    });
  };

  const doneCount = checklist.filter((c) => c.done).length;
  const chkPct = checklist.length > 0 ? Math.round((doneCount / checklist.length) * 100) : 0;

  const persistPatch = async (patch: {
    trelloCard?: Record<string, any>;
    executionOrderPatch?: Record<string, any>;
  }) => {
    setIsSaving(true);
    try {
      await onSaveMetadata(order.$id, patch);
    } finally {
      setIsSaving(false);
    }
  };

  const handleToggleChecklistItem = async (idx: number) => {
    const next = checklist.map((c, i) => (i === idx ? { ...c, done: !c.done } : c));
    setChecklist(next);
    await persistPatch({ trelloCard: { ...trelloMeta, checklist: next } });
  };

  const handleAddChecklistItem = async () => {
    const text = newTaskText.trim();
    if (!text) return;
    const next = [...checklist, { id: `chk_${Date.now()}`, text, done: false }];
    setNewTaskText("");
    setChecklist(next);
    await persistPatch({ trelloCard: { ...trelloMeta, checklist: next } });
  };

  const handleAddComment = async () => {
    const text = newCommentText.trim();
    if (!text) return;
    const entry = {
      id: `cmt_${Date.now()}`,
      author: assignedOperator.trim() || operatorDefaultName || "Marcenaria CNC",
      text,
      createdAt: new Date().toISOString(),
    };
    const next = [entry, ...comments];
    setNewCommentText("");
    setComments(next);
    await persistPatch({ trelloCard: { ...trelloMeta, comments: next } });
  };

  const handleUploadBenchPhoto = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    setIsUploadingPhoto(true);
    try {
      const added: any[] = [];
      for (const file of Array.from(files)) {
        const fd = new FormData();
        fd.append("file", file);
        fd.append("orderNumber", order.order_number || "OP");
        fd.append("caption", `Bancada (${operatorDefaultName || "Marcenaria"}): ${file.name}`);
        const res = await fetch("/api/production/media", { method: "POST", body: fd });
        const json = await res.json();
        if (json.ok && json.attachment) {
          added.push(json.attachment);
        }
      }
      if (added.length > 0) {
        const nextAtt = [...attachments, ...added];
        setAttachments(nextAtt);
        await persistPatch({ executionOrderPatch: { attachments: nextAtt } });
      }
    } finally {
      setIsUploadingPhoto(false);
    }
  };

  const handleUploadCutFiles = async (files: FileList | File[] | null) => {
    const fileArr = files ? Array.from(files) : [];
    if (fileArr.length === 0) return;
    setIsUploadingCutFiles(true);
    try {
      const added: any[] = [];
      for (const file of fileArr) {
        const fd = new FormData();
        fd.append("file", file);
        fd.append("fileCategory", "cut_file");
        fd.append("orderNumber", order.order_number || "OP");
        fd.append("operatorName", assignedOperator.trim() || operatorDefaultName || "Marcenaria CNC");
        fd.append("caption", file.name);
        const res = await fetch("/api/production/media", { method: "POST", body: fd });
        const json = await res.json();
        if (json.ok && json.attachment) {
          added.push(json.attachment);
        }
      }
      if (added.length > 0) {
        const nextCutFiles = [...added, ...cutFiles];
        setCutFiles(nextCutFiles);
        await persistPatch({ executionOrderPatch: { cutFiles: nextCutFiles } });
      }
    } finally {
      setIsUploadingCutFiles(false);
    }
  };

  const handleRemoveCutFile = async (fileId: string) => {
    const nextCutFiles = cutFiles.filter((cf) => cf.id !== fileId);
    setCutFiles(nextCutFiles);
    await persistPatch({ executionOrderPatch: { cutFiles: nextCutFiles } });
  };

  return (
    <div
      className="fixed inset-0 z-[70] bg-black/80 backdrop-blur-md flex items-end sm:items-center justify-center p-0 sm:p-4 overflow-y-auto"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full sm:max-w-4xl bg-slate-900 border-t-2 sm:border-2 border-slate-700 rounded-t-[28px] sm:rounded-3xl max-h-[94dvh] flex flex-col overflow-hidden shadow-2xl animate-in slide-in-from-bottom sm:zoom-in-95 duration-200"
      >
        <div className="sm:hidden w-12 h-1.5 rounded-full bg-slate-700 mx-auto mt-2.5 shrink-0" />

        {/* Cabeçalho Técnico (Sem Preços) */}
        <div className="px-4 sm:px-6 py-3.5 sm:py-4 border-b border-slate-800 bg-slate-950 flex items-start justify-between gap-3 shrink-0">
          <div className="space-y-1 min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="px-2.5 py-0.5 rounded-lg bg-cyan-500/20 border border-cyan-400/50 text-cyan-200 font-mono font-black text-xs">
                {order.order_number}
              </span>
              <span
                className={`px-2.5 py-0.5 rounded-lg font-black text-xs border ${
                  summary.isMultiUnit
                    ? "bg-rose-600 text-white border-amber-300"
                    : "bg-slate-800 text-slate-200 border-slate-700"
                }`}
              >
                {summary.totalUnits} {summary.totalUnits > 1 ? "UNIDADES" : "UNIDADE"}
              </span>
              {!order.is_payment_confirmed && (
                <span className="px-2 py-0.5 rounded-lg bg-orange-500 text-slate-950 font-black text-[10px] uppercase">
                  ORÇAMENTO — NÃO CORTAR
                </span>
              )}
              {isSaving && (
                <span className="text-[11px] font-bold text-emerald-400 animate-pulse">
                  • Salvando na produção...
                </span>
              )}
            </div>
            <h2 className="text-lg sm:text-xl font-black text-white leading-tight break-words">
              {order.customer_name}
            </h2>
            <div className="flex items-center gap-2 flex-wrap text-xs text-slate-400">
              <span className="inline-flex items-center gap-1 text-cyan-300 font-bold">
                {summary.deliveryType === "pickup" ? (
                  <Home className="w-3.5 h-3.5" />
                ) : (
                  <Truck className="w-3.5 h-3.5" />
                )}
                <span>{order.shipping_method?.name || summary.deliveryLabel}</span>
              </span>
              {addr.city && (
                <span>
                  • 📍 {addr.city}/{addr.state || "SP"} (CEP {addr.cep || "—"})
                </span>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => onOpenPrintOp(order)}
              className="min-h-[42px] px-3 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 active:scale-95 text-white font-black text-xs inline-flex items-center gap-1.5 cursor-pointer shadow-md"
            >
              <Printer className="w-4 h-4" />
              <span className="hidden sm:inline">Imprimir O.P. A4</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              className="w-10 h-10 rounded-xl bg-slate-800 hover:bg-rose-500/20 hover:text-rose-300 text-slate-300 flex items-center justify-center cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Conteúdo */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-5 text-xs">
          {/* Barra Rápida: Mover Coluna + Operador + Prioridade + Data Meta */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5 p-3.5 rounded-2xl bg-slate-950 border border-slate-800">
            <div>
              <label className="block text-[10px] font-black uppercase text-cyan-300 mb-1">
                Estágio na Marcenaria
              </label>
              <select
                value={order.production_stage}
                onChange={(e) => onMoveStage(order.$id, e.target.value as ProductionStageKey)}
                className="w-full min-h-[42px] px-2.5 py-2 bg-slate-900 border border-slate-700 rounded-xl text-white font-bold text-xs cursor-pointer"
              >
                {stageColumns.map((col) => (
                  <option key={col.key} value={col.key}>
                    {col.title}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-[10px] font-black uppercase text-slate-400 mb-1">
                <User className="w-3 h-3 inline mr-1 text-cyan-400" />
                Marceneiro / Bancada
              </label>
              <input
                type="text"
                value={assignedOperator}
                onChange={(e) => setAssignedOperator(e.target.value)}
                onBlur={() =>
                  persistPatch({ trelloCard: { ...trelloMeta, assignedOperator } })
                }
                placeholder="Nome na bancada..."
                className="w-full min-h-[42px] px-2.5 py-2 bg-slate-900 border border-slate-700 rounded-xl text-white font-bold text-xs"
              />
            </div>

            <div>
              <label className="block text-[10px] font-black uppercase text-slate-400 mb-1">
                Prioridade de Corte
              </label>
              <select
                value={priority}
                onChange={(e) => {
                  const val = e.target.value === "urgent" ? "urgent" : "normal";
                  setPriority(val);
                  persistPatch({ trelloCard: { ...trelloMeta, priority: val } });
                }}
                className="w-full min-h-[42px] px-2.5 py-2 bg-slate-900 border border-slate-700 rounded-xl text-white font-bold text-xs cursor-pointer"
              >
                <option value="normal">🟢 Fila Normal</option>
                <option value="urgent">🔴 URGENTE</option>
              </select>
            </div>

            <div>
              <label className="block text-[10px] font-black uppercase text-slate-400 mb-1">
                Meta de Prontidão
              </label>
              <input
                type="date"
                value={dueDate}
                onChange={(e) => {
                  setDueDate(e.target.value);
                  persistPatch({ trelloCard: { ...trelloMeta, dueDate: e.target.value } });
                }}
                className="w-full min-h-[42px] px-2.5 py-2 bg-slate-900 border border-slate-700 rounded-xl text-white font-mono text-xs"
              />
            </div>
          </div>

          {/* Observação Crítica do Pedido */}
          {summary.customerNotes && (
            <div className="p-3.5 rounded-2xl bg-amber-500/20 border-2 border-amber-400 space-y-1">
              <div className="font-black text-amber-300 uppercase text-[11px] flex items-center gap-1.5">
                <AlertTriangle className="w-4 h-4 shrink-0" />
                <span>ATENÇÃO MARCENARIA — OBSERVAÇÃO DO PEDIDO</span>
              </div>
              <p className="text-sm font-extrabold text-white">{summary.customerNotes}</p>
            </div>
          )}

          {/* Cronômetro de Trabalho, Data de Início, Equipe no Cartão & Previsão Preditiva */}
          <div className="p-4 rounded-2xl bg-slate-950 border border-cyan-500/35 space-y-4">
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              {/* Esquerda: Cronômetro & Data de Início */}
              <div className="p-3.5 rounded-2xl bg-slate-900 border border-slate-800 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-black uppercase text-[11px] text-emerald-300 flex items-center gap-1.5">
                    <Clock className="w-4 h-4" />
                    <span>Cronômetro & Data de Início</span>
                  </span>
                  <span
                    className={`font-mono font-black text-lg px-2.5 py-0.5 rounded-xl border ${
                      timerStats.isRunning
                        ? "bg-emerald-500/20 text-emerald-300 border-emerald-400/60 animate-pulse"
                        : "bg-slate-950 text-white border-slate-700"
                    }`}
                  >
                    {formatStopwatchHms(timerStats.activeElapsedMs)}
                  </span>
                </div>

                {onTimerAction && !trace.isCompleted && (
                  <div className="flex flex-wrap items-center gap-2">
                    {activeTeamMembers.length > 0 && (
                      <select
                        value={timerOperatorId}
                        onChange={(e) => setTimerOperatorId(e.target.value)}
                        className="flex-1 min-w-[140px] min-h-[38px] px-2.5 py-1.5 rounded-xl bg-slate-950 border border-slate-700 text-white font-bold text-xs cursor-pointer"
                      >
                        <option value="">Operador ativo ({operatorDefaultName})</option>
                        {activeTeamMembers.map((tm) => (
                          <option key={tm.id} value={tm.id}>
                            {tm.name} ({tm.role})
                          </option>
                        ))}
                      </select>
                    )}

                    {timerStats.isRunning ? (
                      <>
                        <button
                          type="button"
                          onClick={async () => {
                            await onTimerAction(order.$id, "pause", {});
                          }}
                          className="min-h-[38px] px-3.5 py-1.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-black text-xs inline-flex items-center gap-1.5 cursor-pointer shadow"
                        >
                          <Pause className="w-3.5 h-3.5" />
                          <span>Pausar</span>
                        </button>
                        <button
                          type="button"
                          onClick={async () => {
                            await onTimerAction(order.$id, "finish", {});
                          }}
                          className="min-h-[38px] px-3 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white font-black text-xs inline-flex items-center gap-1 cursor-pointer"
                        >
                          <Square className="w-3.5 h-3.5" />
                          <span>Concluir</span>
                        </button>
                      </>
                    ) : (
                      <button
                        type="button"
                        onClick={async () => {
                          const picked = activeTeamMembers.find((m) => m.id === timerOperatorId);
                          await onTimerAction(order.$id, "start", {
                            memberId: picked?.id || null,
                            memberName: picked?.name || operatorDefaultName || "Marcenaria CNC",
                          });
                        }}
                        className="min-h-[38px] px-4 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-black text-xs inline-flex items-center gap-1.5 cursor-pointer shadow"
                      >
                        <Play className="w-3.5 h-3.5" />
                        <span>{timerStats.activeElapsedMs > 0 ? "Retomar" : "Iniciar Produção"}</span>
                      </button>
                    )}

                    {timerStats.activeElapsedMs > 0 && (
                      <button
                        type="button"
                        onClick={async () => {
                          await onTimerAction(order.$id, "reset", {});
                        }}
                        className="min-h-[38px] p-2 rounded-xl bg-slate-950 hover:bg-rose-500/20 text-slate-400 hover:text-rose-300 border border-slate-800 cursor-pointer"
                        title="Zerar cronômetro"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                )}

                <div className="flex flex-wrap items-end gap-2 pt-1">
                  <div className="flex-1 min-w-[175px]">
                    <label className="block text-[9px] font-black uppercase text-slate-400 mb-1">
                      Data / Hora Real de Início
                    </label>
                    <input
                      type="datetime-local"
                      value={customStartInput}
                      onChange={(e) => setCustomStartInput(e.target.value)}
                      className="w-full min-h-[36px] px-2.5 py-1 rounded-xl bg-slate-950 border border-slate-700 text-white font-mono text-[11px]"
                    />
                  </div>
                  {onTimerAction && (
                    <button
                      type="button"
                      onClick={async () => {
                        if (!customStartInput) return;
                        await onTimerAction(order.$id, "set_start", {
                          customStartedAt: new Date(customStartInput).toISOString(),
                        });
                      }}
                      className="min-h-[36px] px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-cyan-300 border border-slate-700 font-black text-[11px] cursor-pointer"
                    >
                      Aplicar Início
                    </button>
                  )}
                </div>

                {timerStats.sessions.length > 0 && (
                  <div className="pt-2 border-t border-slate-800 space-y-1 max-h-24 overflow-y-auto">
                    <div className="text-[9px] font-black uppercase text-slate-400">
                      Sessões Apontadas ({timerStats.sessions.length})
                    </div>
                    {[...timerStats.sessions].reverse().map((s) => (
                      <div
                        key={s.id}
                        className="flex items-center justify-between gap-2 text-[10px] text-slate-300 font-mono"
                      >
                        <span className="truncate">
                          {s.stageTitle} {s.memberName ? `• ${s.memberName}` : ""}
                        </span>
                        <span className="font-black text-emerald-300 shrink-0">
                          {formatDurationCompact(s.durationMs)}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Direita: Membros Alocados + Previsão Preditiva */}
              <div className="space-y-3">
                <div className="p-3.5 rounded-2xl bg-slate-900 border border-slate-800 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-black uppercase text-[11px] text-cyan-300 flex items-center gap-1.5">
                      <Users className="w-4 h-4" />
                      <span>Membros Alocados ({cardAssignees.length})</span>
                    </span>
                    {onOpenTeamManager && (
                      <button
                        type="button"
                        onClick={onOpenTeamManager}
                        className="px-2.5 py-1 rounded-lg bg-cyan-600/20 hover:bg-cyan-600/35 text-cyan-200 border border-cyan-500/40 text-[10px] font-black inline-flex items-center gap-1 cursor-pointer"
                      >
                        <UserPlus className="w-3 h-3" />
                        <span>Cadastrar Time</span>
                      </button>
                    )}
                  </div>

                  {activeTeamMembers.length === 0 ? (
                    <p className="text-[11px] text-slate-400">
                      Cadastre os membros do time para vincular operadores a este pedido em 1 clique.
                    </p>
                  ) : (
                    <div className="flex flex-wrap gap-1.5">
                      {activeTeamMembers.map((tm) => {
                        const isAssigned = cardAssignees.some((a) => a.memberId === tm.id);
                        return (
                          <button
                            key={tm.id}
                            type="button"
                            onClick={async () => {
                              if (!onUpdateAssignees) return;
                              const nextAssignees = isAssigned
                                ? cardAssignees.filter((a) => a.memberId !== tm.id)
                                : [
                                    ...cardAssignees,
                                    {
                                      memberId: tm.id,
                                      name: tm.name,
                                      shortName: tm.shortName,
                                      role: tm.role,
                                      accentHex: tm.accentHex,
                                      assignedAt: new Date().toISOString(),
                                    },
                                  ];
                              setAssignedOperator(
                                nextAssignees.map((m) => m.name).join(", ")
                              );
                              await onUpdateAssignees(order.$id, nextAssignees);
                            }}
                            className={`px-2.5 py-1.5 rounded-xl border text-[11px] font-bold inline-flex items-center gap-1.5 cursor-pointer transition-all ${
                              isAssigned
                                ? "bg-cyan-600/25 text-white border-cyan-400 shadow"
                                : "bg-slate-950 text-slate-300 border-slate-800 hover:border-slate-600"
                            }`}
                          >
                            <span
                              className="w-4 h-4 rounded-full text-[9px] font-black text-slate-950 flex items-center justify-center shrink-0"
                              style={{ backgroundColor: tm.accentHex }}
                            >
                              {tm.shortName}
                            </span>
                            <span>{tm.name}</span>
                            {isAssigned && <Check className="w-3 h-3 text-cyan-300" />}
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>

                {forecast && forecast.riskLevel !== "concluido" && (
                  <div className="p-3.5 rounded-2xl bg-gradient-to-br from-indigo-950/60 to-slate-900 border border-indigo-500/40 space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-black uppercase text-[11px] text-indigo-300 flex items-center gap-1.5">
                        <Cpu className="w-4 h-4" />
                        <span>Previsão Preditiva (Monte Carlo)</span>
                      </span>
                      <span
                        className={`px-2 py-0.5 rounded-lg text-[10px] font-black border ${
                          forecast.riskLevel === "atrasado_critico"
                            ? "bg-rose-500/20 text-rose-200 border-rose-500/50"
                            : forecast.riskLevel === "risco_atraso" || forecast.riskLevel === "atencao"
                            ? "bg-amber-500/20 text-amber-200 border-amber-500/50"
                            : "bg-emerald-500/20 text-emerald-200 border-emerald-500/50"
                        }`}
                      >
                        {forecast.riskLabel}
                      </span>
                    </div>

                    <div className="grid grid-cols-3 gap-2">
                      <div>
                        <div className="text-[9px] font-bold uppercase text-slate-400">
                          Entrega Estimada (P50)
                        </div>
                        <div className="text-sm font-black text-white">
                          {forecast.predictedShortLabel}
                        </div>
                      </div>
                      <div>
                        <div className="text-[9px] font-bold uppercase text-slate-400">
                          Janela P20–P80
                        </div>
                        <div className="text-xs font-mono font-black text-cyan-300">
                          {forecast.windowShortLabel}
                        </div>
                      </div>
                      <div>
                        <div className="text-[9px] font-bold uppercase text-slate-400">
                          Confiança / Fila
                        </div>
                        <div className="text-xs font-mono font-black text-emerald-300">
                          {forecast.confidenceScorePct}% • #{forecast.queuePositionInStage}
                        </div>
                      </div>
                    </div>

                    <div className="text-[10px] text-slate-300 pt-0.5">
                      <strong className="text-cyan-300">
                        {forecast.queueWaitHours}h espera + {forecast.remainingWorkHours}h execução
                      </strong>{" "}
                      ({forecast.complexityWeight}x complexidade) — {forecast.primaryDriver}
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Rastreabilidade MES, Tempo em Cada Fila & Causa de Atraso */}
          <div className="p-4 rounded-2xl bg-slate-950 border border-slate-800 space-y-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-black uppercase text-[11px] text-cyan-400 flex items-center gap-1.5">
                <Activity className="w-4 h-4" />
                <span>Rastreabilidade de Fila & Diagnóstico de Gargalo</span>
              </span>
              <span
                className={`px-2.5 py-1 rounded-lg font-black text-[10px] border ${
                  trace.diagnosisCode === "completed"
                    ? "bg-emerald-500/20 text-emerald-300 border-emerald-500/40"
                    : trace.diagnosisCode === "high_demand"
                    ? "bg-amber-500/20 text-amber-300 border-amber-500/40"
                    : trace.diagnosisCode === "technical_hold" ||
                      trace.diagnosisCode === "technical_or_bottleneck"
                    ? "bg-rose-500/20 text-rose-300 border-rose-500/40"
                    : trace.diagnosisCode === "due_soon"
                    ? "bg-orange-500/20 text-orange-300 border-orange-500/40"
                    : "bg-cyan-500/15 text-cyan-300 border-cyan-500/30"
                }`}
              >
                {trace.diagnosisLabel}
              </span>
            </div>

            <div className="grid grid-cols-2 lg:grid-cols-4 gap-2">
              <div className="p-2.5 rounded-xl bg-slate-900 border border-slate-800">
                <div className="text-[9px] font-black uppercase text-slate-400">Entrada na Fila</div>
                <div className="text-sm font-black text-white mt-0.5">{trace.dayMonthLabel}</div>
                <div className="text-[10px] text-slate-400 font-mono">
                  {new Date(trace.enteredAtIso).toLocaleDateString("pt-BR")}
                </div>
              </div>

              <div className="p-2.5 rounded-xl bg-slate-900 border border-slate-800">
                <div className="text-[9px] font-black uppercase text-slate-400 flex items-center gap-1">
                  <Clock className="w-3 h-3 text-cyan-400" />
                  <span>Tempo nesta Lista</span>
                </div>
                <div className="text-sm font-black text-cyan-300 mt-0.5">
                  {formatDurationVerbose(trace.currentStageElapsedMs)}
                </div>
                <div className="text-[10px] text-slate-400 truncate">{trace.currentStageTitle}</div>
              </div>

              <div className="p-2.5 rounded-xl bg-slate-900 border border-slate-800">
                <div className="text-[9px] font-black uppercase text-slate-400">Tempo Total na Fila</div>
                <div
                  className={`text-sm font-black mt-0.5 ${
                    trace.isOverdue ? "text-rose-400" : "text-white"
                  }`}
                >
                  {formatDurationVerbose(trace.totalQueueElapsedMs)}
                </div>
                <div className="text-[10px] text-slate-400">
                  {trace.isOverdue
                    ? `⚠️ ${trace.overdueDays}d além da meta`
                    : trace.dueDateIso
                    ? `Meta ${new Date(trace.dueDateIso).toLocaleDateString("pt-BR")}`
                    : "Dentro do SLA"}
                </div>
              </div>

              <div className="p-2.5 rounded-xl bg-slate-900 border border-slate-800">
                <div className="text-[9px] font-black uppercase text-slate-400 flex items-center gap-1">
                  <Gauge className="w-3 h-3 text-amber-400" />
                  <span>Carga na Entrada</span>
                </div>
                {trace.entryWipSnapshot ? (
                  <>
                    <div className="text-xs font-black text-white mt-0.5">
                      Pré {trace.entryWipSnapshot.preProductionOrders} ped ({trace.entryWipSnapshot.preProductionUnits}u) • CNC {trace.entryWipSnapshot.inProductionOrders} ({trace.entryWipSnapshot.inProductionUnits}u)
                    </div>
                    <div className="text-[10px] text-amber-300 font-bold">
                      Demanda {trace.entryWipSnapshot.demandLevel.toUpperCase()} ({trace.entryWipSnapshot.capacityRatioPct}%)
                    </div>
                  </>
                ) : (
                  <div className="text-[10px] text-slate-500 mt-0.5">
                    Snapshot será gravado na próxima transição.
                  </div>
                )}
              </div>
            </div>

            <div className="px-3 py-2 rounded-xl bg-slate-900/90 border border-slate-800 text-[11px] text-slate-300">
              <strong className="text-white">Diagnóstico automático:</strong> {trace.diagnosisDetail}
            </div>

            {/* Permanência em cada Lista */}
            {trace.stageTimeline.length > 0 && (
              <div className="space-y-1.5">
                <div className="text-[10px] font-black uppercase text-slate-400 flex items-center gap-1.5">
                  <History className="w-3.5 h-3.5 text-cyan-400" />
                  <span>Tempo de Permanência por Lista ({trace.stageTimeline.length})</span>
                </div>
                <div className="space-y-1.5">
                  {trace.stageTimeline.map((item, idx) => {
                    const pct =
                      trace.totalQueueElapsedMs > 0
                        ? Math.max(4, Math.min(100, Math.round((item.durationMs / trace.totalQueueElapsedMs) * 100)))
                        : 100;
                    return (
                      <div
                        key={`${item.stageKey}_${idx}`}
                        className="p-2 rounded-xl bg-slate-900 border border-slate-800 space-y-1"
                      >
                        <div className="flex items-center justify-between gap-2 text-[11px]">
                          <div className="flex items-center gap-1.5 min-w-0">
                            <span
                              className={`w-2 h-2 rounded-full shrink-0 ${
                                item.isCurrent ? "bg-emerald-400 animate-pulse" : "bg-slate-500"
                              }`}
                            />
                            <span className="font-bold text-white truncate">{item.stageTitle}</span>
                            {item.isCurrent && (
                              <span className="px-1.5 py-0.2 rounded bg-emerald-500/20 text-emerald-300 text-[9px] font-black uppercase">
                                Atual
                              </span>
                            )}
                          </div>
                          <div className="flex items-center gap-2 shrink-0 font-mono text-[10px]">
                            <span className="text-slate-400">
                              {new Date(item.enteredAt).toLocaleDateString("pt-BR", {
                                day: "2-digit",
                                month: "2-digit",
                              })}
                            </span>
                            <span className="font-black text-cyan-300">
                              {formatDurationCompact(item.durationMs)}
                            </span>
                          </div>
                        </div>
                        <div className="h-1.5 w-full rounded-full bg-slate-800 overflow-hidden">
                          <div
                            className={`h-full rounded-full ${
                              item.isCurrent ? "bg-emerald-500" : "bg-cyan-500/70"
                            }`}
                            style={{ width: `${pct}%` }}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Classificação Manual de Causa + Registro de Ocorrência */}
            <div className="pt-2 border-t border-slate-800 space-y-2">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <div>
                  <label className="block text-[9px] font-black uppercase text-slate-400 mb-1">
                    Causa Principal / Status de Gargalo
                  </label>
                  <select
                    value={delayCause}
                    onChange={(e) => handleChangeDelayCause(e.target.value as DelayRootCause)}
                    className="w-full min-h-[38px] px-2.5 py-1.5 bg-slate-900 border border-slate-700 rounded-xl text-white font-bold text-[11px] cursor-pointer"
                  >
                    {(Object.keys(DELAY_CAUSE_LABELS) as DelayRootCause[]).map((causeKey) => (
                      <option key={causeKey} value={causeKey}>
                        {DELAY_CAUSE_LABELS[causeKey]}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-[9px] font-black uppercase text-slate-400 mb-1">
                    Registrar Ocorrência (Falha Técnica / Pico / Insumo)
                  </label>
                  <div className="flex items-center gap-1.5">
                    <select
                      value={incidentCause}
                      onChange={(e) => setIncidentCause(e.target.value as DelayRootCause)}
                      className="max-w-[130px] min-h-[38px] px-2 py-1.5 bg-slate-900 border border-slate-700 rounded-xl text-white font-bold text-[10px] cursor-pointer"
                    >
                      <option value="high_demand">Alta Demanda</option>
                      <option value="technical_failure">Falha Técnica</option>
                      <option value="material_shortage">Falta Insumo</option>
                      <option value="waiting_customer">Aguard. Cliente</option>
                    </select>
                    <input
                      type="text"
                      value={incidentReason}
                      onChange={(e) => setIncidentReason(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") {
                          e.preventDefault();
                          handleAddDelayIncident();
                        }
                      }}
                      placeholder="Ex: Fresa quebrou / aguardando medida..."
                      className="flex-1 min-w-0 min-h-[38px] px-2.5 py-1.5 bg-slate-900 border border-slate-700 rounded-xl text-white text-[11px]"
                    />
                    <button
                      type="button"
                      onClick={handleAddDelayIncident}
                      className="min-h-[38px] px-3 py-1.5 rounded-xl bg-amber-600 hover:bg-amber-500 text-white font-black text-[11px] cursor-pointer shrink-0"
                    >
                      + Log
                    </button>
                  </div>
                </div>
              </div>

              {delayIncidents.length > 0 && (
                <div className="space-y-1.5 max-h-32 overflow-y-auto">
                  {delayIncidents.map((inc) => (
                    <div
                      key={inc.id}
                      className="px-2.5 py-1.5 rounded-xl bg-slate-900 border border-slate-800 flex items-center justify-between gap-2 text-[11px]"
                    >
                      <div className="min-w-0">
                        <span className="font-black text-amber-300 mr-1.5">
                          [{DELAY_CAUSE_LABELS[inc.cause] || inc.cause}]
                        </span>
                        <span className="text-slate-100">{inc.reason}</span>
                        <span className="text-slate-500 ml-2 text-[10px]">
                          • {inc.stageTitle} ({new Date(inc.createdAt).toLocaleDateString("pt-BR")})
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleRemoveDelayIncident(inc.id)}
                        className="text-slate-500 hover:text-rose-400 p-1 cursor-pointer shrink-0"
                        title="Remover ocorrência"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* Lista Técnica de Todos os Gabinetes do Pedido */}
          <div className="space-y-3">
            <h3 className="font-black uppercase text-xs tracking-wider text-emerald-400 flex items-center gap-1.5">
              <Package className="w-4 h-4" />
              <span>Especificações de Corte & Itens do Pedido ({order.items.length})</span>
            </h3>

            {order.items.map((it, idx) => {
              const itemSum = summary.itemsSummary[idx] || summary.itemsSummary[0];
              const sheet = order.manufacturing_sheets[idx] || order.manufacturing_sheets[0] || {};
              const resolved = resolveKitEquipmentSummary({
                kitItemsSnapshot: (it.kit_items_snapshot as any) || sheet.kitItemsSnapshot || null,
                monitorName: it.monitor_name,
                printerName: it.printer_name,
                readerName: it.reader_name,
              });
              const checklistItems =
                Array.isArray(it.delivery_checklist) && it.delivery_checklist.length > 0
                  ? it.delivery_checklist
                  : Array.isArray(sheet.deliveryChecklist) && sheet.deliveryChecklist.length > 0
                  ? sheet.deliveryChecklist
                  : buildOrderDeliveryChecklist({
                      cabinetName: it.cabinet_name,
                      colorName: it.color_name,
                      quantity: it.quantity,
                      kitItemsSnapshot: (it.kit_items_snapshot as any) || sheet.kitItemsSnapshot || null,
                      monitorName: it.monitor_name,
                      printerName: it.printer_name,
                      readerName: it.reader_name,
                      includeAssemblyService: itemSum?.hasAssembly,
                    });

              const toDeliver = checklistItems.filter((c: any) => c.included);
              const notToDeliver = checklistItems.filter((c: any) => !c.included);

              return (
                <div
                  key={it.$id || idx}
                  className="p-3.5 rounded-2xl bg-slate-950 border border-slate-800 space-y-3"
                >
                  <div className="flex items-start gap-3">
                    {itemSum?.imageUrl && (
                      <button
                        type="button"
                        onClick={() => onZoomPhoto(itemSum.imageUrl, it.cabinet_name)}
                        className="w-20 h-20 rounded-xl bg-white p-1 border border-slate-700 shrink-0 cursor-zoom-in"
                      >
                        <img
                          src={itemSum.imageUrl}
                          alt={it.cabinet_name}
                          onError={(e) =>
                            handleCabinetImageError(e, it.cabinet_name, it.color_name)
                          }
                          className="w-full h-full object-contain"
                        />
                      </button>
                    )}

                    <div className="flex-1 min-w-0 space-y-1.5">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="px-2.5 py-0.5 rounded-lg bg-rose-600/90 text-white font-black text-xs">
                          {it.quantity}x UNIDADE(S)
                        </span>
                        <span className="font-black text-sm sm:text-base text-white">
                          {it.cabinet_name}
                        </span>
                      </div>

                      <div className="flex items-center gap-2 flex-wrap">
                        {itemSum && (
                          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-slate-900 border border-slate-700 font-black text-white">
                            <ColorSwatchDot swatch={itemSum.color} />
                            <span>Cor: {itemSum.color.label}</span>
                          </span>
                        )}
                        <span className="px-2.5 py-1 rounded-lg bg-indigo-500/20 border border-indigo-500/40 text-indigo-200 font-bold">
                          {itemSum?.kitModeLabel}
                        </span>
                        {sheet?.dimensionsMm?.heightMm && (
                          <span className="px-2.5 py-1 rounded-lg bg-slate-900 border border-slate-800 text-slate-300 font-mono">
                            {sheet.dimensionsMm.heightMm} × {sheet.dimensionsMm.widthMm} ×{" "}
                            {sheet.dimensionsMm.depthMm} mm
                          </span>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Tela / Impressora / Leitor */}
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                    <div
                      className={`p-2.5 rounded-xl border ${
                        resolved.isKit && !resolved.hasMonitorInKit
                          ? "bg-rose-950/60 border-rose-500/60"
                          : "bg-slate-900 border-slate-800"
                      }`}
                    >
                      <span className="text-[10px] font-black uppercase text-cyan-400 flex items-center gap-1 mb-0.5">
                        <Monitor className="w-3.5 h-3.5" />
                        <span>Tela / Recorte CNC</span>
                      </span>
                      <p className="font-extrabold text-white">{itemSum?.monitorLabel}</p>
                      {sheet?.screenSpecs?.screenCutoutMm && (
                        <p className="text-[10px] text-cyan-200 font-mono mt-0.5">
                          Recorte: {sheet.screenSpecs.screenCutoutMm}
                        </p>
                      )}
                    </div>

                    <div
                      className={`p-2.5 rounded-xl border ${
                        resolved.isKit && !resolved.hasPrinterInKit
                          ? "bg-rose-950/60 border-rose-500/60"
                          : "bg-slate-900 border-slate-800"
                      }`}
                    >
                      <span className="text-[10px] font-black uppercase text-emerald-400 flex items-center gap-1 mb-0.5">
                        <Printer className="w-3.5 h-3.5" />
                        <span>Impressora / Berço</span>
                      </span>
                      <p className="font-extrabold text-white">{itemSum?.printerLabel}</p>
                      {sheet?.printerSpecs?.slotOpeningMm && (
                        <p className="text-[10px] text-slate-300 font-mono mt-0.5">
                          {sheet.printerSpecs.slotOpeningMm}
                        </p>
                      )}
                    </div>

                    <div className="p-2.5 rounded-xl border bg-slate-900 border-slate-800">
                      <span className="text-[10px] font-black uppercase text-purple-300 block mb-0.5">
                        Leitor / Pinpad / Segurança
                      </span>
                      <p className="font-extrabold text-white">{itemSum?.readerOrPinpadLabel}</p>
                      {sheet?.securityLock && (
                        <p className="text-[10px] text-slate-400 mt-0.5">{sheet.securityLock}</p>
                      )}
                    </div>
                  </div>

                  {/* Nota Técnica do Item */}
                  {itemSum?.itemNote && (
                    <div className="p-2.5 rounded-xl bg-amber-950/40 border border-amber-500/45 text-amber-200 font-bold">
                      📌 Nota Técnica do Item: {itemSum.itemNote}
                    </div>
                  )}

                  {/* Entregar vs NÃO Entregar */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <div className="p-2.5 rounded-xl bg-emerald-950/25 border border-emerald-500/35 space-y-1">
                      <span className="font-black uppercase text-[10px] text-emerald-300 flex items-center gap-1">
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        <span>Separar & Enviar ({toDeliver.length})</span>
                      </span>
                      <ul className="space-y-0.5 text-[11px] text-slate-200">
                        {toDeliver.map((c: any, ci: number) => (
                          <li key={c.id || ci}>
                            ✓ <strong>{c.quantity || 1}x</strong> {c.name}
                          </li>
                        ))}
                      </ul>
                    </div>

                    {notToDeliver.length > 0 && (
                      <div className="p-2.5 rounded-xl bg-rose-950/35 border-2 border-rose-500/50 space-y-1">
                        <span className="font-black uppercase text-[10px] text-rose-300 flex items-center gap-1">
                          <XCircle className="w-3.5 h-3.5" />
                          <span>NÃO ENVIAR (Removidos do Kit)</span>
                        </span>
                        <ul className="space-y-0.5 text-[11px] text-rose-200 font-bold">
                          {notToDeliver.map((c: any, ri: number) => (
                            <li key={c.id || ri}>✕ {c.name}</li>
                          ))}
                        </ul>
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>

          {/* ARQUIVOS DE CORTE CNC (ROUTER) — DRAG & DROP + DOWNLOAD NO PC */}
          <div className="p-4 rounded-2xl bg-slate-950 border-2 border-emerald-500/40 space-y-3 shadow-lg">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="space-y-0.5">
                <span className="font-black uppercase text-[11px] text-emerald-300 flex items-center gap-1.5">
                  <FileCode2 className="w-4 h-4" />
                  <span>Arquivos de Corte CNC / Router ({summary.cutFilesPreview.length})</span>
                </span>
                <p className="text-[11px] text-slate-400">
                  Suba arquivos de programa/vetor (.dxf, .nc, .tap, .gcode, .crv, .skp, .svg, .pdf, .zip) para o operador baixar no PC da máquina.
                </p>
              </div>
              <input
                ref={cutFileInputRef}
                type="file"
                multiple
                accept=".dxf,.dwg,.nc,.tap,.gcode,.ngc,.cnc,.iso,.crv,.crv3d,.art,.skp,.stl,.obj,.cdr,.ai,.eps,.svg,.pdf,.zip,.rar,.7z,.txt,*"
                className="hidden"
                onChange={(e) => {
                  handleUploadCutFiles(e.target.files);
                  e.target.value = "";
                }}
              />
              <button
                type="button"
                disabled={isUploadingCutFiles}
                onClick={() => cutFileInputRef.current?.click()}
                className="min-h-[38px] px-3.5 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 active:scale-95 disabled:opacity-50 text-white font-black text-xs inline-flex items-center gap-1.5 cursor-pointer shadow"
              >
                {isUploadingCutFiles ? (
                  <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Upload className="w-3.5 h-3.5" />
                )}
                <span>{isUploadingCutFiles ? "Enviando arquivo..." : "+ Selecionar Arquivo de Corte"}</span>
              </button>
            </div>

            {/* Dropzone Interativa */}
            <div
              onDragOver={(e) => {
                e.preventDefault();
                e.stopPropagation();
                if (!isCutDropActive) setIsCutDropActive(true);
              }}
              onDragLeave={(e) => {
                if (!e.currentTarget.contains(e.relatedTarget as Node)) {
                  setIsCutDropActive(false);
                }
              }}
              onDrop={async (e) => {
                e.preventDefault();
                e.stopPropagation();
                setIsCutDropActive(false);
                if (e.dataTransfer.files?.length > 0) {
                  await handleUploadCutFiles(e.dataTransfer.files);
                }
              }}
              onClick={() => cutFileInputRef.current?.click()}
              className={`rounded-2xl border-2 border-dashed p-4 text-center cursor-pointer transition-all ${
                isCutDropActive
                  ? "border-emerald-400 bg-emerald-500/20 text-emerald-100 scale-[1.01]"
                  : "border-slate-700 hover:border-emerald-500/60 bg-slate-900/70 text-slate-300"
              }`}
            >
              <Upload className="w-5 h-5 mx-auto mb-1 text-emerald-400" />
              <p className="text-xs font-black">
                {isCutDropActive
                  ? "Solte os arquivos aqui para salvar no card!"
                  : "Arraste e solte os arquivos de corte aqui (ou clique para escolher do computador)"}
              </p>
              <p className="text-[10px] text-slate-400 mt-0.5">
                Suporta DXF, NC, TAP, GCODE, CRV, SKP, CDR, AI, SVG, PDF, ZIP e múltiplos arquivos
              </p>
            </div>

            {summary.cutFilesPreview.length > 0 && (
              <div className="space-y-2">
                {summary.cutFilesPreview.map((cf) => (
                  <div
                    key={cf.id}
                    className="p-2.5 sm:px-3.5 rounded-xl bg-slate-900 border border-slate-800 hover:border-emerald-500/45 flex items-center justify-between gap-3 flex-wrap"
                  >
                    <div className="flex items-center gap-2.5 min-w-0 flex-1">
                      <span className="px-2 py-1 rounded-lg bg-emerald-500/20 border border-emerald-500/45 text-emerald-300 font-mono text-[11px] font-black shrink-0">
                        .{cf.extension}
                      </span>
                      <div className="min-w-0">
                        <p className="text-xs sm:text-sm font-black text-white truncate">
                          {cf.fileName}
                        </p>
                        <p className="text-[10px] text-slate-400 flex items-center gap-2 flex-wrap">
                          {cf.sizeBytes ? <span>{formatFileBytesShort(cf.sizeBytes)}</span> : null}
                          {cf.uploadedBy ? <span>• Enviado por {cf.uploadedBy}</span> : null}
                          {cf.createdAt ? (
                            <span>• {new Date(cf.createdAt).toLocaleString("pt-BR")}</span>
                          ) : null}
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      <a
                        href={cf.downloadUrl}
                        download={cf.fileName}
                        className="min-h-[36px] px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-black inline-flex items-center gap-1.5 cursor-pointer shadow"
                      >
                        <Download className="w-3.5 h-3.5" />
                        <span>Baixar no PC</span>
                      </a>
                      <button
                        type="button"
                        onClick={() => handleRemoveCutFile(cf.id)}
                        className="w-9 h-9 rounded-xl bg-slate-800 hover:bg-rose-600/30 border border-slate-700 hover:border-rose-500/50 text-slate-400 hover:text-rose-200 flex items-center justify-center cursor-pointer"
                        title="Remover arquivo de corte"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Instruções O.S. + Fotos/Vídeos da Execução */}
          <div className="p-4 rounded-2xl bg-slate-950 border border-slate-800 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-black uppercase text-[11px] text-cyan-300 flex items-center gap-1.5">
                <FileText className="w-4 h-4" />
                <span>Instruções Técnicas & Fotos da Bancada ({attachments.length})</span>
              </span>
              <input
                ref={photoInputRef}
                type="file"
                accept="image/*,video/*"
                multiple
                className="hidden"
                onChange={(e) => {
                  handleUploadBenchPhoto(e.target.files);
                  e.target.value = "";
                }}
              />
              <button
                type="button"
                disabled={isUploadingPhoto}
                onClick={() => photoInputRef.current?.click()}
                className="min-h-[38px] px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 active:scale-95 disabled:opacity-50 text-white font-black text-[11px] inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Camera className="w-3.5 h-3.5" />
                <span>{isUploadingPhoto ? "Enviando foto..." : "+ Anexar Foto da Bancada"}</span>
              </button>
            </div>

            {exec.technicalHtml ? (
              <div
                className="p-3 rounded-xl bg-slate-900 border border-slate-800 prose prose-invert prose-xs max-w-none"
                dangerouslySetInnerHTML={{ __html: exec.technicalHtml }}
              />
            ) : exec.technicalSummary ? (
              <p className="p-3 rounded-xl bg-slate-900 border border-slate-800 text-slate-200 whitespace-pre-wrap">
                {exec.technicalSummary}
              </p>
            ) : (
              <p className="text-slate-500 italic">Sem instruções HTML extras anexadas pelo escritório.</p>
            )}

            {attachments.length > 0 && (
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 pt-1">
                {attachments.map((att: any) => (
                  <div
                    key={att.id}
                    className="rounded-xl bg-slate-900 border border-slate-800 overflow-hidden p-1.5 space-y-1"
                  >
                    {att.type === "video" ? (
                      <video
                        src={att.url}
                        controls
                        className="w-full h-24 object-contain bg-black rounded-lg"
                      />
                    ) : (
                      <img
                        src={att.url}
                        alt={att.caption || "Foto O.S."}
                        onClick={() => onZoomPhoto(att.url, att.caption || "Foto O.S.")}
                        className="w-full h-24 object-cover rounded-lg cursor-zoom-in"
                      />
                    )}
                    <p className="text-[10px] text-slate-400 truncate">{att.caption || att.fileName}</p>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Checklist Interativo da Bancada */}
          <div className="p-4 rounded-2xl bg-slate-950 border border-slate-800 space-y-3">
            <div className="flex items-center justify-between">
              <span className="font-black uppercase text-[11px] text-emerald-400 flex items-center gap-1.5">
                <CheckSquare className="w-4 h-4" />
                <span>
                  Checklist da Marcenaria ({doneCount}/{checklist.length})
                </span>
              </span>
              <span className="font-mono font-black text-emerald-300">{chkPct}%</span>
            </div>

            <div className="w-full h-2 rounded-full bg-slate-800 overflow-hidden">
              <div
                className={`h-full transition-all duration-300 ${
                  chkPct === 100 ? "bg-emerald-500" : "bg-cyan-500"
                }`}
                style={{ width: `${chkPct}%` }}
              />
            </div>

            <div className="space-y-1.5">
              {checklist.map((item, idx) => (
                <button
                  key={item.id || idx}
                  type="button"
                  onClick={() => handleToggleChecklistItem(idx)}
                  className={`w-full min-h-[44px] p-2.5 rounded-xl border flex items-center justify-between gap-2 text-left transition-all cursor-pointer active:scale-[0.99] ${
                    item.done
                      ? "bg-emerald-950/30 border-emerald-500/40 text-slate-400 line-through"
                      : "bg-slate-900 border-slate-800 text-white hover:border-cyan-500/45"
                  }`}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span
                      className={`w-5 h-5 rounded-md border flex items-center justify-center shrink-0 ${
                        item.done
                          ? "bg-emerald-500 border-emerald-400 text-slate-950 font-black"
                          : "border-slate-600 bg-slate-950"
                      }`}
                    >
                      {item.done ? "✓" : ""}
                    </span>
                    <span className="font-bold text-xs break-words">{item.text}</span>
                  </div>
                </button>
              ))}
            </div>

            <div className="flex items-center gap-2 pt-1">
              <input
                type="text"
                value={newTaskText}
                onChange={(e) => setNewTaskText(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    handleAddChecklistItem();
                  }
                }}
                placeholder="Adicionar etapa no checklist da oficina..."
                className="flex-1 min-h-[42px] px-3 py-2 bg-slate-900 border border-slate-800 rounded-xl text-white text-xs"
              />
              <button
                type="button"
                onClick={handleAddChecklistItem}
                className="min-h-[42px] px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-black text-xs cursor-pointer shrink-0"
              >
                + Adicionar
              </button>
            </div>
          </div>

          {/* Comentários da Oficina */}
          <div className="p-4 rounded-2xl bg-slate-950 border border-slate-800 space-y-3">
            <span className="font-black uppercase text-[11px] text-cyan-400 flex items-center gap-1.5">
              <MessageSquare className="w-4 h-4" />
              <span>Diário da Marcenaria / Comentários ({comments.length})</span>
            </span>

            <div className="flex items-center gap-2">
              <input
                type="text"
                value={newCommentText}
                onChange={(e) => setNewCommentText(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    handleAddComment();
                  }
                }}
                placeholder="Ex: Chapa cortada, aguardando secagem da fita ou conferência..."
                className="flex-1 min-h-[42px] px-3 py-2 bg-slate-900 border border-slate-800 rounded-xl text-white text-xs"
              />
              <button
                type="button"
                onClick={handleAddComment}
                className="min-h-[42px] px-3.5 py-2 rounded-xl bg-cyan-600 hover:bg-cyan-500 text-white font-black text-xs inline-flex items-center gap-1.5 cursor-pointer shrink-0"
              >
                <Send className="w-3.5 h-3.5" />
                <span>Registrar</span>
              </button>
            </div>

            {comments.length > 0 && (
              <div className="space-y-2 max-h-44 overflow-y-auto">
                {comments.map((cmt) => (
                  <div
                    key={cmt.id}
                    className="p-2.5 rounded-xl bg-slate-900 border border-slate-800 flex items-start justify-between gap-2"
                  >
                    <div>
                      <div className="flex items-center gap-2 text-[10px]">
                        <strong className="text-cyan-300">{cmt.author}</strong>
                        <span className="text-slate-500">
                          {new Date(cmt.createdAt).toLocaleString("pt-BR")}
                        </span>
                      </div>
                      <p className="text-xs text-slate-100 mt-0.5">{cmt.text}</p>
                    </div>
                    <button
                      type="button"
                      onClick={async () => {
                        const next = comments.filter((c) => c.id !== cmt.id);
                        setComments(next);
                        await persistPatch({ trelloCard: { ...trelloMeta, comments: next } });
                      }}
                      className="text-slate-500 hover:text-rose-400 p-1 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Histórico Completo de Auditoria deste Card (Tudo Que Foi Alterado) */}
          <div className="p-4 rounded-2xl bg-slate-950 border border-slate-800 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <span className="font-black uppercase text-[11px] text-amber-300 flex items-center gap-1.5">
                <History className="w-4 h-4" />
                <span>Histórico de Alterações (Logs deste Card • {cardAuditLog.length})</span>
              </span>
            </div>

            {cardAuditLog.length === 0 ? (
              <p className="text-xs text-slate-500 italic">
                Todas as próximas alterações (movimentações, edições de specs, arquivos de corte, checklist e cronômetro) aparecerão aqui automaticamente.
              </p>
            ) : (
              <div className="space-y-2 max-h-60 overflow-y-auto pr-1">
                {cardAuditLog.map((logItem) => (
                  <div
                    key={logItem.id}
                    className="p-2.5 rounded-xl bg-slate-900 border border-slate-800 space-y-1"
                  >
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <span className="text-xs font-black text-white">
                        {logItem.action}
                      </span>
                      <span className="text-[10px] font-mono text-slate-400">
                        <strong className="text-cyan-300">{logItem.actor}</strong> •{" "}
                        {new Date(logItem.at).toLocaleString("pt-BR")}
                      </span>
                    </div>
                    {logItem.details && (
                      <p className="text-[11px] text-slate-300">{logItem.details}</p>
                    )}
                    {Array.isArray(logItem.changes) && logItem.changes.length > 0 && (
                      <div className="flex flex-wrap gap-1 pt-0.5">
                        {logItem.changes.map((chg, cIdx) => (
                          <span
                            key={`${logItem.id}_c_${cIdx}`}
                            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-slate-950 border border-slate-800 text-[10px] font-bold"
                          >
                            <span className="text-slate-400">{chg.label}:</span>
                            {chg.from && (
                              <span className="text-rose-300 line-through">{chg.from}</span>
                            )}
                            <ArrowRight className="w-2.5 h-2.5 text-cyan-400" />
                            <span className="text-emerald-300">{chg.to || "—"}</span>
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
