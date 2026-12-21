"use client";

import React, { useEffect, useRef, useState } from "react";
import {
  Calendar,
  AlertTriangle,
  Camera,
  CheckSquare,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Clock,
  Cpu,
  Download,
  FileCode2,
  Flame,
  FolderKanban,
  GripVertical,
  Home,
  MessageSquare,
  Monitor,
  Package,
  Pause,
  Pencil,
  Play,
  Plus,
  Printer,
  QrCode,
  RefreshCw,
  Repeat,
  Sparkles,
  Trash2,
  Truck,
  Upload,
  User,
  Wrench,
  X,
  Zap,
  ZoomIn,
} from "lucide-react";
import { SanitizedProductionOrder } from "@/lib/production/sanitizeOrderForProduction";
import {
  ProductionStageColumnDef,
  ProductionStageKey,
} from "@/lib/production/productionStages";
import {
  ColorSwatchSpec,
  extractProductionCardSummary,
  handleCabinetImageError,
  isStandardVisualColor,
} from "@/lib/production/cabinetVisuals";
import {
  analyzeOrderTraceability,
  formatDurationCompact,
  formatOrderDayMonth,
  formatOrderTimestampPtBr,
  formatStopwatchHms,
  resolveOrderEntryDateIso,
  resolveWorkTimerStats,
} from "@/lib/production/productionAnalytics";
import { OrderForecastResult } from "@/lib/production/productionForecasting";
import { ProductionTeamMember } from "@/lib/production/productionTeam";
import { extractOrderCardOperationalStatus } from "@/lib/production/cardStatus";
import {
  CardCutFileSmartSuggestion,
  CutFileLibraryItem,
} from "@/lib/production/cutFileLibraryTypes";
import { resolveCustomTagToneStyle } from "@/lib/production/customTags";
import { ProductionCustomTagIcon } from "./ProductionCustomTagIcon";

export interface ProductionKanbanCardProps {
  order: SanitizedProductionOrder;
  allColumns?: ReadonlyArray<ProductionStageColumnDef>;
  prevStage: ProductionStageColumnDef | null;
  nextStage: ProductionStageColumnDef | null;
  forecast?: OrderForecastResult;
  compactMode?: boolean;
  onToggleCompactCard?: (orderId: string) => void;
  tvMacro?: boolean;
  isDragging?: boolean;
  isCelebrating?: boolean;
  onDragStart: (e: React.DragEvent<HTMLDivElement>, orderId: string) => void;
  onDragEnd: () => void;
  onOpenModal: (order: SanitizedProductionOrder) => void;
  onOpenPrintOp: (order: SanitizedProductionOrder) => void;
  onMoveStage: (orderId: string, targetStage: ProductionStageKey) => void;
  onZoomPhoto: (photoUrl: string, title: string) => void;
  onQuickEditSpec?: (
    order: SanitizedProductionOrder,
    tab: "cabinet_color" | "monitor" | "printer"
  ) => void;
  onQuickEditStatus?: (order: SanitizedProductionOrder) => void;
  onQuickManageCustomTags?: (
    order: SanitizedProductionOrder,
    focusTagId?: string | null
  ) => void;
  onEditForecastDate?: (order: SanitizedProductionOrder) => void;
  onUploadCutFiles?: (orderId: string, files: FileList | File[]) => Promise<void>;
  onRemoveCutFile?: (orderId: string, cutFileId: string) => Promise<void>;
  onOpenCutFileLibrary?: (
    order: SanitizedProductionOrder,
    inspectLibraryItemId?: string | null
  ) => void;
  onQuickAttachLibraryFile?: (
    orderId: string,
    libraryItem: CutFileLibraryItem
  ) => Promise<void>;
  cutFileSuggestion?: CardCutFileSmartSuggestion | null;
  cutFileLibraryCount?: number;
  onTimerAction?: (
    orderId: string,
    action: "start" | "pause",
    member?: ProductionTeamMember | null
  ) => void;
  onDragOverCard?: (e: React.DragEvent<HTMLDivElement>, targetOrderId: string) => void;
  onDropOnCard?: (e: React.DragEvent<HTMLDivElement>, targetOrderId: string) => void;
  onMoveWithinColumn?: (orderId: string, delta: -1 | 1) => void;
  onTouchDragStart?: (
    order: SanitizedProductionOrder,
    clientX: number,
    clientY: number,
    cardEl: HTMLDivElement | null,
    mode: "grip" | "longpress"
  ) => void;
}

function addBusinessDays(startIso: string, businessDays: number): Date {
  const d = new Date(startIso || Date.now());
  let added = 0;
  while (added < businessDays) {
    d.setDate(d.getDate() + 1);
    const day = d.getDay();
    if (day !== 0 && day !== 6) added++;
  }
  return d;
}

function formatCustomerCardTitle(rawName?: string | null): string {
  const raw = String(rawName || "").trim();
  if (!raw) return "Cliente não informado";
  return raw
    .replace(/(\S)\s+[-–—]\s*(\S)/g, "$1 - $2")
    .replace(/(\S)\s*[-–—]\s+(\S)/g, "$1 - $2")
    .replace(/\b([A-Z0-9]{7,})-([A-ZÀ-Úa-zà-ú])/g, "$1 - $2")
    .replace(/\s{2,}/g, " ");
}

interface CardRecentActivityItem {
  id: string;
  actionShort: string;
  actorTimeShort: string;
  fullTooltip: string;
  accentType: "move" | "edit" | "sync";
}

function formatShortActorName(rawActor?: string | null): string {
  const clean = String(rawActor || "").trim();
  if (!clean) return "Oficina";
  if (/odoo/i.test(clean)) return "Odoo";
  if (/marcenaria\s*cnc|sistema/i.test(clean)) return "Oficina";
  const withoutDomain = clean.includes("@") ? clean.split("@")[0] : clean;
  const firstToken = withoutDomain.split(/[\s._-]+/)[0] || withoutDomain;
  const formatted = firstToken.charAt(0).toUpperCase() + firstToken.slice(1).toLowerCase();
  return formatted.slice(0, 10);
}

function formatShortTimestamp(iso?: string | null): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const now = new Date();
  const sameDay =
    d.getDate() === now.getDate() &&
    d.getMonth() === now.getMonth() &&
    d.getFullYear() === now.getFullYear();
  if (sameDay) {
    return d.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
  }
  const dd = String(d.getDate()).padStart(2, "0");
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  const hh = String(d.getHours()).padStart(2, "0");
  const min = String(d.getMinutes()).padStart(2, "0");
  return `${dd}/${mm} ${hh}:${min}`;
}

function formatFullTimestamp(iso?: string | null): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleString("pt-BR", {
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function extractCardRecentUpdates(
  order: SanitizedProductionOrder,
  maxItems = 2
): CardRecentActivityItem[] {
  const exec = order.delivery_address?.executionOrder || {};
  const result: CardRecentActivityItem[] = [];
  const seenStageSignatures = new Set<string>();

  const rawAudits: any[] = Array.isArray(exec.auditLog) ? exec.auditLog : [];
  for (const entry of rawAudits) {
    if (result.length >= maxItems) break;
    if (!entry || typeof entry !== "object") continue;

    const changes: any[] = Array.isArray(entry.changes) ? entry.changes : [];
    const stageChange = changes.find((c) => c?.field === "productionStage");
    const firstChange = changes[0];
    let actionShort = String(entry.action || "Atualizado").trim();
    let accentType: CardRecentActivityItem["accentType"] =
      /odoo/i.test(String(entry.actor || "")) || /odoo/i.test(actionShort) ? "sync" : "edit";

    if (stageChange?.to) {
      actionShort = `→ ${stageChange.to}`;
      accentType = "move";
      seenStageSignatures.add(
        `${String(stageChange.to).toLowerCase()}_${String(entry.at || "").slice(0, 13)}`
      );
    } else if (firstChange?.field === "cardStatus" && firstChange?.to) {
      actionShort = `${firstChange.to}`;
    } else if (firstChange?.field === "cardStatusNote" && firstChange?.to) {
      actionShort = `💬 ${firstChange.to}`;
    } else if (firstChange?.field === "customTags" && firstChange?.to) {
      actionShort = `🏷️ ${firstChange.to}`;
    } else if (firstChange?.field === "manualPredictedLocal" && firstChange?.to) {
      actionShort = `Prev: ${firstChange.to}`;
    } else if (firstChange?.field?.startsWith("monitor") && firstChange?.to) {
      actionShort = `Tela: ${firstChange.to}`;
    } else if (firstChange?.field?.startsWith("printer") && firstChange?.to) {
      actionShort = `Impr: ${firstChange.to}`;
    } else if (firstChange?.field?.startsWith("color") && firstChange?.to) {
      actionShort = `Cor: ${firstChange.to}`;
    } else if (firstChange?.field?.startsWith("cabinet") && firstChange?.to) {
      actionShort = `${firstChange.to}`;
    } else if (firstChange?.field === "sortOrder" && firstChange?.to) {
      actionShort = `Fila: ${firstChange.to}`;
    } else if (/corte/i.test(actionShort)) {
      actionShort = "Arq. Corte";
    } else if (/cron[ôo]metro/i.test(actionShort)) {
      actionShort = actionShort.replace(/cron[ôo]metro:\s*/i, "⏱ ");
    }

    const actorShort = formatShortActorName(entry.actor);
    const timeShort = formatShortTimestamp(entry.at);
    const fullTime = formatFullTimestamp(entry.at);

    result.push({
      id: String(entry.id || `aud_${result.length}`),
      actionShort: actionShort.slice(0, 28),
      actorTimeShort: timeShort ? `${actorShort} • ${timeShort}` : actorShort,
      fullTooltip: `${fullTime ? `[${fullTime}] ` : ""}${entry.actor || actorShort}: ${
        entry.action || ""
      }${entry.details ? ` — ${entry.details}` : ""}`,
      accentType,
    });
  }

  if (result.length < maxItems && Array.isArray(exec.stageHistory)) {
    const reversedHistory = [...exec.stageHistory].reverse();
    for (const st of reversedHistory) {
      if (result.length >= maxItems) break;
      if (!st || typeof st !== "object") continue;
      const stTitle = String(st.stageTitle || st.stageKey || "Fila").trim();
      const sig = `${stTitle.toLowerCase()}_${String(st.enteredAt || "").slice(0, 13)}`;
      if (seenStageSignatures.has(sig)) continue;
      seenStageSignatures.add(sig);

      const actorRaw = st.actor || exec.productionUpdatedBy || "Odoo";
      const actorShort = formatShortActorName(actorRaw);
      const timeShort = formatShortTimestamp(st.enteredAt);
      const fullTime = formatFullTimestamp(st.enteredAt);

      result.push({
        id: String(st.id || `sth_${result.length}`),
        actionShort: `→ ${stTitle}`.slice(0, 28),
        actorTimeShort: timeShort ? `${actorShort} • ${timeShort}` : actorShort,
        fullTooltip: `${fullTime ? `[${fullTime}] ` : ""}${actorRaw}: Entrada em "${stTitle}"${
          st.note ? ` (${st.note})` : ""
        }`,
        accentType: "move",
      });
    }
  }

  return result.slice(0, maxItems);
}

function getDueBadge(order: SanitizedProductionOrder) {
  if (order.status === "shipped" || order.status === "delivered") {
    return {
      label: order.status === "delivered" ? "Entregue ✓" : "Despachado ✓",
      className: "bg-emerald-500/20 text-emerald-300 border-emerald-500/40",
    };
  }
  const exec = order.delivery_address?.executionOrder || {};
  const dueStr =
    exec?.trelloCard?.dueDate ||
    exec?.deadlineDate ||
    exec?.targetDispatchDate ||
    addBusinessDays(resolveOrderEntryDateIso(order), 5).toISOString().slice(0, 10);
  if (!dueStr) return null;

  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const due = new Date(dueStr + "T12:00:00");
  due.setHours(0, 0, 0, 0);
  const diffDays = Math.round((due.getTime() - today.getTime()) / (1000 * 60 * 60 * 24));
  const formatted = due.toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" });

  if (diffDays < 0) {
    return {
      label: `Atrasado ${Math.abs(diffDays)}d (${formatted})`,
      className: "bg-rose-500/25 text-rose-200 border-rose-500 animate-pulse",
    };
  }
  if (diffDays <= 1) {
    return {
      label: diffDays === 0 ? `Vence Hoje (${formatted})` : `Amanhã (${formatted})`,
      className: "bg-amber-500/25 text-amber-200 border-amber-400",
    };
  }
  return {
    label: `Meta ${formatted}`,
    className: "bg-slate-800/90 text-slate-300 border-slate-700",
  };
}

export function ColorSwatchDot({
  swatch,
  size = "md",
}: {
  swatch: ColorSwatchSpec;
  size?: "sm" | "md";
}) {
  const sizeClass = size === "sm" ? "w-3 h-3 border" : "w-4 h-4 border-2";
  return (
    <span
      className={`${sizeClass} rounded-full border-white/80 ring-1 ring-slate-400/70 shadow-sm shrink-0 inline-block`}
      style={
        swatch.isDual
          ? {
              background: `linear-gradient(135deg, ${swatch.primaryHex} 50%, ${
                swatch.secondaryHex || "#f8fafc"
              } 50%)`,
            }
          : { backgroundColor: swatch.primaryHex }
      }
      title={swatch.label}
    />
  );
}

export function ProductionKanbanCard({
  order,
  allColumns,
  prevStage,
  nextStage,
  forecast,
  compactMode = true,
  onToggleCompactCard,
  tvMacro = false,
  isDragging = false,
  isCelebrating = false,
  onDragStart,
  onDragEnd,
  onOpenModal,
  onOpenPrintOp,
  onMoveStage,
  onZoomPhoto,
  onQuickEditSpec,
  onQuickEditStatus,
  onQuickManageCustomTags,
  onEditForecastDate,
  onUploadCutFiles,
  onRemoveCutFile,
  onOpenCutFileLibrary,
  onQuickAttachLibraryFile,
  cutFileSuggestion,
  cutFileLibraryCount = 0,
  onTimerAction,
  onDragOverCard,
  onDropOnCard,
  onMoveWithinColumn,
  onTouchDragStart,
}: ProductionKanbanCardProps) {
  const [isFileDropHover, setIsFileDropHover] = useState(false);
  const [isUploadingCutFile, setIsUploadingCutFile] = useState(false);
  const [confirmRemoveCutId, setConfirmRemoveCutId] = useState<string | null>(null);
  const [removingCutId, setRemovingCutId] = useState<string | null>(null);
  const [isAttachingSuggestion, setIsAttachingSuggestion] = useState(false);
  const [showRepeatCutDrawer, setShowRepeatCutDrawer] = useState(false);
  const cutFileInputRef = useRef<HTMLInputElement | null>(null);
  const cardRootRef = useRef<HTMLDivElement | null>(null);
  const longPressTimerRef = useRef<number | null>(null);
  const touchOriginRef = useRef<{ x: number; y: number } | null>(null);
  const wasDraggingRef = useRef(false);
  const lastDraggingTrueAtRef = useRef<number>(0);

  useEffect(() => {
    if (isDragging) {
      wasDraggingRef.current = true;
      lastDraggingTrueAtRef.current = Date.now();
    } else if (wasDraggingRef.current) {
      wasDraggingRef.current = false;
      lastDraggingTrueAtRef.current = Date.now();
    }
  }, [isDragging]);

  const clearLongPressTimer = () => {
    if (longPressTimerRef.current !== null) {
      window.clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
    touchOriginRef.current = null;
  };

  useEffect(() => {
    return () => {
      if (longPressTimerRef.current !== null) {
        window.clearTimeout(longPressTimerRef.current);
      }
    };
  }, []);

  const handleCardTouchStart = (e: React.TouchEvent<HTMLDivElement>) => {
    if (!onTouchDragStart || !e.touches || e.touches.length !== 1) return;
    const targetEl = e.target as HTMLElement | null;
    if (
      targetEl?.closest(
        "button, a, select, input, textarea, [data-no-touch-drag], [data-touch-grip]"
      )
    ) {
      return;
    }
    clearLongPressTimer();
    const t = e.touches[0];
    const startX = t.clientX;
    const startY = t.clientY;
    touchOriginRef.current = { x: startX, y: startY };
    longPressTimerRef.current = window.setTimeout(() => {
      longPressTimerRef.current = null;
      touchOriginRef.current = null;
      lastDraggingTrueAtRef.current = Date.now();
      onTouchDragStart(order, startX, startY, cardRootRef.current, "longpress");
    }, 230);
  };

  const handleCardTouchMove = (e: React.TouchEvent<HTMLDivElement>) => {
    if (!touchOriginRef.current || !e.touches || e.touches.length !== 1) {
      clearLongPressTimer();
      return;
    }
    const t = e.touches[0];
    const dx = t.clientX - touchOriginRef.current.x;
    const dy = t.clientY - touchOriginRef.current.y;
    if (dx * dx + dy * dy > 64) {
      clearLongPressTimer();
    }
  };

  const handleCardClickCapture = (e: React.MouseEvent<HTMLDivElement>) => {
    if (isDragging || Date.now() - lastDraggingTrueAtRef.current < 320) {
      e.preventDefault();
      e.stopPropagation();
    }
  };

  const triggerImmediateGripDrag = (e: React.TouchEvent<HTMLButtonElement>) => {
    if (!onTouchDragStart || !e.touches || e.touches.length !== 1) return;
    e.stopPropagation();
    clearLongPressTimer();
    const t = e.touches[0];
    lastDraggingTrueAtRef.current = Date.now();
    onTouchDragStart(order, t.clientX, t.clientY, cardRootRef.current, "grip");
  };

  const triggerImmediateGripPointerDown = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (!onTouchDragStart) return;
    if (e.pointerType === "mouse" && e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    clearLongPressTimer();
    lastDraggingTrueAtRef.current = Date.now();
    onTouchDragStart(order, e.clientX, e.clientY, cardRootRef.current, "grip");
  };

  const isFileTransfer = (e: React.DragEvent) =>
    Array.from(e.dataTransfer?.types || []).includes("Files");

  const handleCardDragOver = (e: React.DragEvent<HTMLDivElement>) => {
    if (isFileTransfer(e) && onUploadCutFiles) {
      e.preventDefault();
      e.stopPropagation();
      if (!isFileDropHover) setIsFileDropHover(true);
      return;
    }
    onDragOverCard?.(e, order.$id);
  };

  const handleCardDragLeave = (e: React.DragEvent<HTMLDivElement>) => {
    if (!e.currentTarget.contains(e.relatedTarget as Node)) {
      setIsFileDropHover(false);
    }
  };

  const handleCardDrop = async (e: React.DragEvent<HTMLDivElement>) => {
    setIsFileDropHover(false);
    if (isFileTransfer(e) && onUploadCutFiles && e.dataTransfer.files?.length > 0) {
      e.preventDefault();
      e.stopPropagation();
      setIsUploadingCutFile(true);
      try {
        await onUploadCutFiles(order.$id, e.dataTransfer.files);
      } finally {
        setIsUploadingCutFile(false);
      }
      return;
    }
    onDropOnCard?.(e, order.$id);
  };

  const handleCutFileInputChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0 || !onUploadCutFiles) {
      e.target.value = "";
      return;
    }
    const selectedFiles = Array.from(files);
    e.target.value = "";
    setIsUploadingCutFile(true);
    try {
      await onUploadCutFiles(order.$id, selectedFiles);
    } finally {
      setIsUploadingCutFile(false);
    }
  };

  const triggerCutFilePicker = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (!onUploadCutFiles || isUploadingCutFile) return;
    cutFileInputRef.current?.click();
  };

  const summary = extractProductionCardSummary(order);
  const firstItem = summary.itemsSummary[0];
  const exec = order.delivery_address?.executionOrder || {};
  const trelloMeta = exec?.trelloCard || {};
  const checklist: Array<{ id: string; text: string; done: boolean }> = Array.isArray(
    trelloMeta?.checklist
  )
    ? trelloMeta.checklist
    : Array.isArray(exec?.checklist)
    ? exec.checklist
    : [];
  const doneChk = checklist.filter((c) => c.done).length;
  const totalChk = checklist.length;
  const chkPct = totalChk > 0 ? Math.round((doneChk / totalChk) * 100) : 0;
  const commentsCount = Array.isArray(trelloMeta?.comments) ? trelloMeta.comments.length : 0;
  const isUrgent = trelloMeta?.priority === "urgent" || exec?.priority === "urgent";
  const operator = trelloMeta?.assignedOperator || exec?.technicianName || "";
  const dueBadge = getDueBadge(order);

  const rawTimerStats = resolveWorkTimerStats(order);
  const [liveNowMs, setLiveNowMs] = useState<number>(() => Date.now());

  useEffect(() => {
    if (!rawTimerStats.isRunning) return;
    setLiveNowMs(Date.now());
    const t = setInterval(() => setLiveNowMs(Date.now()), 1000);
    return () => clearInterval(t);
  }, [rawTimerStats.isRunning, rawTimerStats.runningSinceIso]);

  const timerStats = rawTimerStats.isRunning
    ? resolveWorkTimerStats(order, liveNowMs)
    : rawTimerStats;
  const stopwatchLabel = formatStopwatchHms(timerStats.activeElapsedMs);

  const odooTaskId = Number(exec?.odooTaskId || 0);
  const shortOrderCode = order.order_number
    ? `#${order.order_number.slice(-8)}`
    : `#${order.$id.slice(0, 8)}`;
  const orderDateShort = formatOrderDayMonth(order);
  const trace = analyzeOrderTraceability(
    order,
    allColumns,
    rawTimerStats.isRunning ? liveNowMs : undefined
  );
  const queueTimeCompact = formatDurationCompact(trace.currentStageElapsedMs);
  const assignees = trace.assignedMembers;
  const recentCardUpdates = extractCardRecentUpdates(order, 2);
  const cardOpStatus = extractOrderCardOperationalStatus(order);
  const formattedCustomerTitle = formatCustomerCardTitle(order.customer_name);

  const renderHiddenCutFileInput = () =>
    onUploadCutFiles ? (
      <input
        ref={cutFileInputRef}
        type="file"
        multiple
        accept=".dxf,.nc,.tap,.gcode,.cnc,.plt,.svg,.ai,.cdr,.crv,.crv3d,.pdf,.zip,.rar,*/*"
        className="hidden"
        onClick={(e) => e.stopPropagation()}
        onChange={handleCutFileInputChange}
      />
    ) : null;

  const renderCardCutFileBar = (isCompactCard: boolean) => {
    const cutFiles = summary.cutFilesPreview;
    const sameCustFiles = cutFileSuggestion?.sameCustomerCutFiles || [];
    const compatFiles = cutFileSuggestion?.compatibleHardwareCutFiles || [];
    const topRepeatFile = sameCustFiles[0] || null;
    const hasRepeatCustomerFlag = Boolean(
      cutFileSuggestion?.isRepeatCustomer || topRepeatFile
    );

    if (
      cutFiles.length === 0 &&
      !onUploadCutFiles &&
      !onOpenCutFileLibrary &&
      !topRepeatFile
    ) {
      return null;
    }

    const handleConfirmDeleteCut = async (cutFileId: string) => {
      if (!onRemoveCutFile) return;
      setRemovingCutId(cutFileId);
      try {
        await onRemoveCutFile(order.$id, cutFileId);
        setConfirmRemoveCutId(null);
      } finally {
        setRemovingCutId(null);
      }
    };

    const handleQuickUseRepeatFile = async (libItem: CutFileLibraryItem) => {
      if (!onQuickAttachLibraryFile) return;
      setIsAttachingSuggestion(true);
      try {
        await onQuickAttachLibraryFile(order.$id, libItem);
        setShowRepeatCutDrawer(false);
      } finally {
        setIsAttachingSuggestion(false);
      }
    };

    // Pílula compacta "Cliente já pediu" alinhada à direita na linha única de "ARQUIVO DE CORTE"
    const renderRepeatCustomerBadge = (toggleableDrawer: boolean) => {
      if (!hasRepeatCustomerFlag) return null;
      return (
        <button
          type="button"
          onClick={() => {
            if (toggleableDrawer && topRepeatFile) {
              setShowRepeatCutDrawer((prev) => !prev);
            } else if (onOpenCutFileLibrary) {
              onOpenCutFileLibrary(order, topRepeatFile?.id || null);
            }
          }}
          className={`px-1.5 py-0.5 rounded bg-amber-500/20 hover:bg-amber-500/35 border text-[7.5px] font-black uppercase tracking-tight leading-none inline-flex items-center gap-0.5 shrink-0 cursor-pointer active:scale-95 transition-all ${
            toggleableDrawer && showRepeatCutDrawer
              ? "border-amber-300 text-amber-100 bg-amber-500/30"
              : "border-amber-400/50 text-amber-200"
          }`}
          title={
            topRepeatFile
              ? toggleableDrawer
                ? `Cliente já pediu antes! Clique para ver/aplicar corte anterior: ${topRepeatFile.fileName}`
                : `Cliente recorrente • corte anterior disponível: ${topRepeatFile.fileName}`
              : `Cliente recorrente (${cutFileSuggestion?.previousOrdersCount || 1} pedido anterior)`
          }
        >
          <Repeat className="w-2 h-2 text-amber-300 shrink-0" />
          <span>Cliente já pediu</span>
          {toggleableDrawer && topRepeatFile && (
            <ChevronDown
              className={`w-2.5 h-2.5 text-amber-300 transition-transform ${
                showRepeatCutDrawer ? "rotate-180" : ""
              }`}
            />
          )}
        </button>
      );
    };

    // Linha rápida de reuso de arquivo anterior do cliente (embutida no mesmo container)
    const renderRepeatFileQuickRow = () => {
      if (!topRepeatFile) return null;
      return (
        <div className="space-y-1">
          <div className="flex items-center justify-between gap-1.5 px-1.5 py-1 rounded-lg bg-slate-950/80 border border-amber-500/40">
            <span
              onClick={() => {
                if (onOpenCutFileLibrary) {
                  onOpenCutFileLibrary(order, topRepeatFile.id);
                }
              }}
              className={`inline-flex items-center gap-1 min-w-0 flex-1 ${
                onOpenCutFileLibrary ? "cursor-pointer hover:text-amber-200" : ""
              }`}
              title={`Corte anterior do cliente: ${topRepeatFile.fileName}`}
            >
              <span className="px-1 py-0.5 rounded bg-amber-500/25 text-amber-200 font-mono text-[8px] font-black leading-none shrink-0">
                {topRepeatFile.extension}
              </span>
              <span className="text-[10px] font-extrabold text-white truncate">
                {topRepeatFile.fileName}
              </span>
            </span>

            <div className="flex items-center gap-1 shrink-0">
              {onOpenCutFileLibrary && sameCustFiles.length > 1 && (
                <button
                  type="button"
                  onClick={() => onOpenCutFileLibrary(order)}
                  className="text-[8.5px] font-black text-amber-200 underline shrink-0 cursor-pointer px-1"
                  title="Ver todos os arquivos anteriores deste cliente"
                >
                  +{sameCustFiles.length - 1}
                </button>
              )}
              {onQuickAttachLibraryFile && (
                <button
                  type="button"
                  disabled={isAttachingSuggestion}
                  onClick={() => handleQuickUseRepeatFile(topRepeatFile)}
                  className="px-2 py-0.5 rounded-md bg-amber-400 hover:bg-amber-300 active:scale-95 disabled:opacity-50 text-slate-950 text-[9.5px] font-black inline-flex items-center gap-1 shrink-0 cursor-pointer shadow-xs"
                  title="Usar este mesmo arquivo de corte no novo pedido em 1 clique"
                >
                  {isAttachingSuggestion ? (
                    <RefreshCw className="w-2.5 h-2.5 animate-spin" />
                  ) : (
                    <Zap className="w-2.5 h-2.5" />
                  )}
                  <span>Usar Corte</span>
                </button>
              )}
            </div>
          </div>
        </div>
      );
    };

    const renderColecaoButton = (compactPill: boolean) =>
      onOpenCutFileLibrary ? (
        <button
          type="button"
          onClick={() => onOpenCutFileLibrary(order, cutFiles[0]?.libraryItemId || null)}
          className={
            compactPill
              ? "px-1.5 py-0.5 rounded-md bg-slate-900/90 hover:bg-cyan-500/25 border border-slate-700 hover:border-cyan-400/55 text-cyan-200 text-[9px] font-black inline-flex items-center justify-center gap-0.5 cursor-pointer active:scale-95 transition-all"
              : `${
                  onUploadCutFiles ? "col-span-2" : "col-span-1"
                } min-h-[30px] px-2 py-1 rounded-xl border text-[10px] font-black flex items-center justify-center gap-1 cursor-pointer active:scale-95 transition-all ${
                  compatFiles.length > 0
                    ? "bg-cyan-500/15 hover:bg-cyan-500/25 border-cyan-400/55 text-cyan-200"
                    : "bg-slate-950/75 hover:bg-slate-800 border-slate-700 text-slate-300 hover:text-white"
                }`
          }
          title={
            compatFiles.length > 0
              ? `${compatFiles.length} arquivo(s) compatível(is) com esta Tela/Impressora disponível(is) na Coleção!`
              : "Abrir Coleção & Mapa Técnico CNC"
          }
        >
          <FolderKanban className="w-2.5 h-2.5 text-cyan-400 shrink-0" />
          <span className="truncate">
            {compactPill
              ? compatFiles.length > 0
                ? `Coleção (${compatFiles.length}★)`
                : "Coleção"
              : compatFiles.length > 0
              ? `Coleção (${compatFiles.length}★)`
              : `Coleção${cutFileLibraryCount > 0 ? ` (${cutFileLibraryCount})` : ""}`}
          </span>
        </button>
      ) : null;

    const renderAddUploadMiniButton = () =>
      onUploadCutFiles ? (
        <button
          type="button"
          disabled={isUploadingCutFile}
          onClick={triggerCutFilePicker}
          className="px-1.5 py-0.5 rounded-md bg-emerald-500/20 hover:bg-emerald-500/35 border border-emerald-400/45 text-emerald-200 text-[9px] font-black inline-flex items-center justify-center gap-0.5 cursor-pointer active:scale-95 transition-all disabled:opacity-50"
          title="Subir outro arquivo de corte CNC para este card"
        >
          {isUploadingCutFile ? (
            <RefreshCw className="w-2.5 h-2.5 animate-spin" />
          ) : (
            <Upload className="w-2.5 h-2.5" />
          )}
          <span>+ Subir</span>
        </button>
      ) : null;

    return (
      <div onClick={(e) => e.stopPropagation()} className="space-y-1.5">
        {cutFiles.length > 0 ? (
          <div className="card-cutfile-ready-bar rounded-xl bg-emerald-950/55 border border-emerald-400/55 p-1.5 space-y-1 shadow-xs">
            {/* Linha única compacta: "ARQUIVO DE CORTE" (esquerda) + "Cliente já pediu" pequeno (direita) */}
            <div className="flex items-center justify-between gap-1.5 px-0.5 min-w-0">
              <span className="inline-flex items-center gap-1 text-[8px] font-black uppercase tracking-tight text-emerald-300 leading-none shrink-0">
                <FileCode2 className="w-2.5 h-2.5 text-emerald-400 shrink-0" />
                <span>
                  Arquivo de Corte{cutFiles.length > 1 ? ` (${cutFiles.length})` : ""}
                </span>
              </span>

              {hasRepeatCustomerFlag ? (
                renderRepeatCustomerBadge(true)
              ) : (
                <div className="flex items-center gap-1 shrink-0">
                  {renderColecaoButton(true)}
                  {renderAddUploadMiniButton()}
                </div>
              )}
            </div>

            {/* Gaveta recolhível com o arquivo anterior do cliente recorrente (quando expandido) */}
            {hasRepeatCustomerFlag && showRepeatCutDrawer && renderRepeatFileQuickRow()}

            <div className="space-y-1">
              {(isCompactCard ? cutFiles.slice(0, 2) : cutFiles).map((cf) => {
                const isConfirmingDel = confirmRemoveCutId === cf.id;
                const isRemovingThis = removingCutId === cf.id;
                const tel = cf.telemetry;

                return (
                  <div
                    key={cf.id}
                    className="card-cutfile-download-link w-full px-2 py-1 rounded-lg bg-slate-950/85 border border-emerald-500/40 hover:border-emerald-300/75 space-y-0.5 transition-all"
                  >
                    <div className="flex items-center justify-between gap-1.5">
                      <span
                        onClick={() => {
                          if (onOpenCutFileLibrary) {
                            onOpenCutFileLibrary(order, cf.libraryItemId || null);
                          }
                        }}
                        className={`inline-flex items-center gap-1.5 min-w-0 flex-1 ${
                          onOpenCutFileLibrary ? "cursor-pointer hover:text-cyan-200" : ""
                        }`}
                        title={
                          onOpenCutFileLibrary
                            ? `${cf.fileName} — Clique para abrir detalhes técnicos na Coleção`
                            : cf.fileName
                        }
                      >
                        <span className="px-1.5 py-0.5 rounded bg-emerald-500/25 text-emerald-200 font-mono text-[9px] font-black leading-none shrink-0">
                          {cf.extension}
                        </span>
                        <span className="text-[11px] font-extrabold text-white truncate">
                          {cf.fileName}
                        </span>
                      </span>

                      <div className="flex items-center gap-1 shrink-0">
                        {!isConfirmingDel && (
                          <a
                            href={cf.downloadUrl}
                            download={cf.fileName}
                            onClick={(e) => e.stopPropagation()}
                            className="px-2 py-0.5 rounded-md bg-emerald-500 hover:bg-emerald-400 active:scale-95 text-slate-950 text-[10px] font-black inline-flex items-center gap-1 shrink-0 shadow-xs cursor-pointer"
                            title={`Baixar arquivo de corte (${cf.extension}): ${cf.fileName}`}
                          >
                            <Download className="w-3 h-3 shrink-0" />
                            <span>Baixar</span>
                          </a>
                        )}

                        {onRemoveCutFile &&
                          (isConfirmingDel ? (
                            <div className="inline-flex items-center gap-1">
                              <button
                                type="button"
                                disabled={isRemovingThis}
                                onClick={() => handleConfirmDeleteCut(cf.id)}
                                className="px-2 py-0.5 rounded-md bg-rose-600 hover:bg-rose-500 text-white text-[9.5px] font-black inline-flex items-center gap-0.5 cursor-pointer"
                                title="Confirmar exclusão deste arquivo de corte do card"
                              >
                                {isRemovingThis ? (
                                  <RefreshCw className="w-2.5 h-2.5 animate-spin" />
                                ) : (
                                  <Trash2 className="w-2.5 h-2.5" />
                                )}
                                <span>Excluir?</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmRemoveCutId(null)}
                                className="w-5 h-5 rounded-md bg-slate-800 hover:bg-slate-700 text-slate-300 flex items-center justify-center cursor-pointer"
                                title="Cancelar exclusão"
                              >
                                <X className="w-3 h-3" />
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setConfirmRemoveCutId(cf.id)}
                              className="w-6 h-6 rounded-md bg-slate-900 hover:bg-rose-600/30 border border-slate-700/90 hover:border-rose-500/60 text-slate-400 hover:text-rose-200 flex items-center justify-center cursor-pointer active:scale-95 transition-all"
                              title={`Excluir "${cf.fileName}" deste card`}
                              aria-label={`Excluir arquivo de corte ${cf.fileName}`}
                            >
                              <Trash2 className="w-3 h-3" />
                            </button>
                          ))}
                      </div>
                    </div>

                    {tel?.isGcodeProgram && tel.lineCount > 0 && (
                      <div
                        onClick={() => {
                          if (onOpenCutFileLibrary) {
                            onOpenCutFileLibrary(order, cf.libraryItemId || null);
                          }
                        }}
                        className="flex items-center gap-1.5 flex-wrap text-[9px] font-mono font-bold text-emerald-200/85 pl-0.5 cursor-pointer"
                        title="Clique para inspecionar Mapa Técnico completo deste programa CNC"
                      >
                        <span>{tel.lineCount.toLocaleString("pt-BR")} lin.</span>
                        {tel.nominalPieceMm && (
                          <span>
                            • ~{tel.nominalPieceMm.widthMm}×{tel.nominalPieceMm.heightMm}mm
                          </span>
                        )}
                        {tel.maxCutDepthMm !== null && <span>• Z {tel.maxCutDepthMm}mm</span>}
                        {tel.estimatedMachineMinutes > 0 && (
                          <span>• ~{tel.estimatedMachineMinutes}min</span>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}

              {isCompactCard && cutFiles.length > 2 && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onOpenModal(order);
                  }}
                  className="w-full py-0.5 text-center text-[10px] font-extrabold text-emerald-300 hover:text-emerald-200 cursor-pointer"
                >
                  Ver mais +{cutFiles.length - 2} arquivo(s) de corte na ficha
                </button>
              )}
            </div>

            {hasRepeatCustomerFlag && (onOpenCutFileLibrary || onUploadCutFiles) && (
              <div className="grid grid-cols-2 gap-1 pt-0.5">
                {renderColecaoButton(true)}
                {renderAddUploadMiniButton()}
              </div>
            )}
          </div>
        ) : (
          <div
            className={
              hasRepeatCustomerFlag
                ? "card-cutfile-empty-bar rounded-xl bg-amber-950/35 border border-amber-400/50 p-1.5 space-y-1 shadow-xs"
                : "space-y-1"
            }
          >
            {hasRepeatCustomerFlag && (
              <div className="flex items-center justify-between gap-1.5 px-0.5 min-w-0">
                <span className="inline-flex items-center gap-1 text-[8px] font-black uppercase tracking-tight text-amber-200 leading-none shrink-0">
                  <FileCode2 className="w-2.5 h-2.5 text-amber-400 shrink-0" />
                  <span>Arquivo de Corte</span>
                </span>
                {renderRepeatCustomerBadge(false)}
              </div>
            )}

            {topRepeatFile && renderRepeatFileQuickRow()}

            <div
              className={`grid gap-1.5 ${
                onUploadCutFiles && onOpenCutFileLibrary ? "grid-cols-5" : "grid-cols-1"
              }`}
            >
              {onUploadCutFiles && (
                <button
                  type="button"
                  disabled={isUploadingCutFile}
                  onClick={triggerCutFilePicker}
                  className={`card-cutfile-upload-btn ${
                    onOpenCutFileLibrary ? "col-span-3" : "col-span-1"
                  } min-h-[30px] px-2 py-1 rounded-xl bg-slate-950/75 hover:bg-emerald-500/15 border border-dashed border-slate-700 hover:border-emerald-400/60 text-slate-300 hover:text-emerald-200 text-[10.5px] font-extrabold flex items-center justify-center gap-1 cursor-pointer active:scale-[0.99] transition-all disabled:opacity-60`}
                  title="Clique para enviar novo arquivo de corte CNC (.tap, .nc, .dxf, .crv, .pdf) ou arraste sobre o card"
                >
                  {isUploadingCutFile ? (
                    <>
                      <RefreshCw className="w-3 h-3 animate-spin text-emerald-400 shrink-0" />
                      <span className="truncate">Salvando...</span>
                    </>
                  ) : (
                    <>
                      <Upload className="w-3 h-3 text-emerald-400 shrink-0" />
                      <span className="truncate">
                        {onOpenCutFileLibrary ? "Subir Corte" : "Subir Arquivo de Corte"}
                      </span>
                    </>
                  )}
                </button>
              )}

              {renderColecaoButton(false)}
            </div>
          </div>
        )}
      </div>
    );
  };

  const renderStageMoveIconButtons = (sizeClass = "w-8 h-8 rounded-xl") => {
    const canMoveLeft = Boolean(prevStage);
    const canMoveRight = Boolean(nextStage) && Boolean(order.is_payment_confirmed);

    return (
      <>
        <button
          type="button"
          disabled={!canMoveLeft}
          onClick={(e) => {
            e.stopPropagation();
            if (prevStage) onMoveStage(order.$id, prevStage.key);
          }}
          title={
            prevStage
              ? `Mover para o final da lista à esquerda: ${prevStage.title}`
              : "Este card já está na primeira lista"
          }
          aria-label={
            prevStage
              ? `Mover para ${prevStage.shortTitle}`
              : "Primeira lista"
          }
          className={`card-move-left-btn ${sizeClass} bg-slate-800/90 hover:bg-slate-700 disabled:opacity-25 disabled:pointer-events-none active:scale-95 text-slate-200 border border-slate-700/90 hover:border-slate-500 inline-flex items-center justify-center cursor-pointer transition-all shrink-0`}
        >
          <ChevronLeft className="w-3.5 h-3.5 shrink-0" />
        </button>

        <button
          type="button"
          disabled={!canMoveRight}
          onClick={(e) => {
            e.stopPropagation();
            if (nextStage && order.is_payment_confirmed) {
              onMoveStage(order.$id, nextStage.key);
            }
          }}
          title={
            !nextStage
              ? "Este card já está na última lista"
              : order.is_payment_confirmed
              ? `Mover para o final da lista à direita: ${nextStage.title}`
              : "Orçamento aguardando pagamento antes de avançar para corte"
          }
          aria-label={
            nextStage
              ? `Mover para ${nextStage.shortTitle}`
              : "Última lista"
          }
          className={`card-move-right-btn ${sizeClass} bg-cyan-600/20 hover:bg-cyan-600/35 disabled:opacity-25 disabled:pointer-events-none active:scale-95 text-cyan-200 border border-cyan-500/45 hover:border-cyan-400 inline-flex items-center justify-center cursor-pointer transition-all shrink-0`}
        >
          <ChevronRight className="w-3.5 h-3.5 shrink-0" />
        </button>
      </>
    );
  };

  const renderUnderPhotoRecentUpdates = (widthClass = "w-[74px]") => {
    if (recentCardUpdates.length === 0) return null;
    return (
      <div
        onClick={(e) => {
          e.stopPropagation();
          onOpenModal(order);
        }}
        className={`${widthClass} pt-0.5 flex flex-col gap-1 cursor-pointer`}
      >
        {recentCardUpdates.map((upd, uIdx) => (
          <div
            key={upd.id}
            title={upd.fullTooltip}
            className={`pl-1.5 py-0.5 border-l-2 leading-[1.12] rounded-r bg-slate-950/45 ${
              uIdx === 0
                ? upd.accentType === "move"
                  ? "border-cyan-400/85"
                  : upd.accentType === "sync"
                  ? "border-violet-400/85"
                  : "border-emerald-400/85"
                : "border-slate-600/80 opacity-85"
            }`}
          >
            <p className="card-mini-history-action text-[8.5px] font-extrabold text-slate-200 line-clamp-2 break-words">
              {upd.actionShort}
            </p>
            <p className="card-mini-history-meta text-[7.5px] font-mono font-bold text-cyan-300/90 truncate">
              {upd.actorTimeShort}
            </p>
          </div>
        ))}
      </div>
    );
  };

  const resolveOdooTagPillClass = (tag: string): string => {
    const norm = tag
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase()
      .trim();
    if (
      /errad|diferente|urgente|aguard|falta|atras|inverter|cuidado|atencao|sem\s+espaco|apenas|!/.test(
        norm
      )
    ) {
      return "odoo-tag-pill odoo-tag-alert bg-amber-500/20 border-amber-400/60 text-amber-100";
    }
    if (
      /sedex|\bpac\b|correio|jadlog|retira|motoboy|transport|coleta|azul\s+cargo|braspress/.test(
        norm
      )
    ) {
      return "odoo-tag-pill odoo-tag-ship bg-indigo-500/20 border-indigo-400/55 text-indigo-100";
    }
    if (/^\d{1,2}\/\d{1,2}(?:\/\d{2,4})?\.?$/.test(norm)) {
      return "odoo-tag-pill odoo-tag-date bg-cyan-950/70 border-cyan-500/45 text-cyan-200 font-mono";
    }
    return "odoo-tag-pill odoo-tag-default bg-slate-800/95 border-slate-600/85 text-slate-100";
  };

  const renderOdooCardRichPreview = (isCompact: boolean) => {
    const hasSnippet = Boolean(summary.odooDescriptionSnippet);
    const hasImages = summary.odooImageAttachments.length > 0;
    const hasDocs = summary.odooDocAttachments.length > 0;
    if (!hasSnippet && !hasImages && !hasDocs) return null;

    return (
      <div
        onClick={() => onOpenModal(order)}
        className="odoo-card-notes-box rounded-lg border border-violet-500/35 bg-violet-950/25 px-2 py-1.5 space-y-1.5 cursor-pointer transition-colors hover:border-violet-400/60"
        title="Informações e anexos sincronizados do card no Odoo (clique para abrir completo)"
      >
        {hasSnippet && (
          <p
            className={`odoo-card-notes-text font-semibold text-slate-100 leading-snug break-words ${
              isCompact ? "text-[10px] line-clamp-2" : "text-[11px] line-clamp-4"
            }`}
          >
            📝 {summary.odooDescriptionSnippet}
          </p>
        )}

        {(hasImages || hasDocs) && (
          <div className="flex items-center gap-1.5 flex-wrap">
            {summary.odooImageAttachments.slice(0, 4).map((img) => (
              <button
                key={img.id || img.url}
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onZoomPhoto(img.url, `Odoo: ${img.fileName}`);
                }}
                className="relative w-11 h-11 rounded-md border border-violet-400/50 bg-slate-950 overflow-hidden shrink-0 cursor-zoom-in hover:ring-2 hover:ring-cyan-400/60 transition-all"
                title={`Ampliar foto do Odoo: ${img.fileName}`}
              >
                <img
                  src={img.url}
                  alt={img.fileName}
                  draggable={false}
                  loading="lazy"
                  className="w-full h-full object-cover"
                />
              </button>
            ))}
            {summary.odooImageAttachments.length > 4 && (
              <span className="px-1.5 py-0.5 rounded bg-violet-500/20 border border-violet-400/45 text-violet-200 text-[9px] font-extrabold">
                +{summary.odooImageAttachments.length - 4} fotos
              </span>
            )}
            {summary.odooDocAttachments.slice(0, 2).map((doc) => (
              <a
                key={doc.id || doc.downloadUrl}
                href={doc.downloadUrl}
                target="_blank"
                rel="noopener noreferrer"
                onClick={(e) => e.stopPropagation()}
                className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-slate-800/90 hover:bg-violet-500/25 border border-slate-600/80 text-slate-200 text-[9px] font-bold truncate max-w-[145px]"
                title={`Baixar anexo do Odoo: ${doc.fileName}`}
              >
                <Download className="w-2.5 h-2.5 shrink-0 text-violet-300" />
                <span className="truncate">{doc.fileName}</span>
              </a>
            ))}
          </div>
        )}
      </div>
    );
  };

  if (compactMode) {
    const cutFiles = summary.cutFilesPreview;
    const sameCustFiles = cutFileSuggestion?.sameCustomerCutFiles || [];
    const compatFiles = cutFileSuggestion?.compatibleHardwareCutFiles || [];
    const topRepeatFile = sameCustFiles[0] || null;
    const hasRepeatCustomerFlag = Boolean(
      cutFileSuggestion?.isRepeatCustomer || sameCustFiles.length > 0
    );
    const hasOdooCompactRow =
      Boolean(summary.odooDescriptionSnippet) ||
      summary.odooImageAttachments.length > 0 ||
      summary.odooDocAttachments.length > 0;
    const hasCompactBottomRow = hasOdooCompactRow || cutFiles.length > 0;
    const ultraShortCabinetLabel = (
      firstItem?.cabinetShortLabel ||
      firstItem?.cabinetName ||
      "Gabinete"
    )
      .replace(/\s*\(Pedestal\)/i, "")
      .replace(/\s*\/\s*Mesa/i, "");
    const compactKitLabel = (firstItem?.kitModeLabel || "Gabinete")
      .replace(/^S[óo]\s+Gabinete(?:\s+CNC)?$/i, "Só Gab.")
      .replace(/^Kit\s+Completo(?:\s+CNC)?$/i, "Kit")
      .replace(/^Gabinete\s+CNC$/i, "Gabinete");
    const compactQueueLabel = queueTimeCompact.split(" ")[0] || queueTimeCompact;
    const compactPrevLabel = forecast
      ? (
          forecast.cardBadgeLabel ||
          forecast.predictedShortLabel.replace(/\s*\(.*\)/, "")
        )
          .replace(/^(seg|ter|qua|qui|sex|s[áa]b|dom)[a-zçáéíóú]*\.?\s+/i, "")
          .slice(0, 8)
      : "";

    return (
      <div
        ref={cardRootRef}
        data-kanban-card-id={order.$id}
        draggable
        onDragStart={(e) => onDragStart(e, order.$id)}
        onDragEnd={onDragEnd}
        onDragOver={handleCardDragOver}
        onDragLeave={handleCardDragLeave}
        onDrop={handleCardDrop}
        onTouchStart={handleCardTouchStart}
        onTouchMove={handleCardTouchMove}
        onTouchEnd={clearLongPressTimer}
        onTouchCancel={clearLongPressTimer}
        onClickCapture={handleCardClickCapture}
        className={`kanban-compact-card relative group min-h-[172px] flex flex-col rounded-xl bg-slate-900/95 border border-l-[3px] transition-[opacity,border-color,box-shadow] duration-150 overflow-hidden cursor-grab active:cursor-grabbing ${
          isDragging ? "touch-none" : "touch-pan-x touch-pan-y"
        } ${
          isFileDropHover
            ? "border-emerald-400 ring-2 ring-emerald-500/35"
            : isDragging
            ? "opacity-40 border-dashed border-cyan-400 ring-2 ring-cyan-400/30 shadow-inner"
            : isCelebrating
            ? "ring-2 ring-emerald-400 border-emerald-400 shadow-lg shadow-emerald-500/25"
            : !order.is_payment_confirmed
            ? "border-orange-500/80 shadow-xs"
            : cardOpStatus.statusDef
            ? cardOpStatus.statusDef.cardBorderCompactClass
            : cardOpStatus.statusNote
            ? "border-cyan-400/80 shadow-xs"
            : isUrgent
            ? "border-rose-500/80 shadow-xs"
            : summary.isMultiUnit
            ? "border-amber-400/75 hover:border-amber-300 shadow-xs"
            : summary.hasAnyAlert
            ? "border-amber-500/60 hover:border-amber-400"
            : "border-slate-800 border-l-slate-700 hover:border-cyan-500/60"
        }`}
      >
        {(isFileDropHover || isUploadingCutFile) && (
          <div className="pointer-events-none absolute inset-0 z-20 rounded-xl bg-emerald-600/25 backdrop-blur-[2px] border-2 border-dashed border-emerald-400 flex items-center justify-center p-2">
            <span className="px-2.5 py-1 rounded-lg bg-slate-950/95 border border-emerald-400 text-emerald-200 text-xs font-black shadow-xl inline-flex items-center gap-1.5">
              {isUploadingCutFile ? (
                <RefreshCw className="w-3.5 h-3.5 animate-spin text-emerald-400" />
              ) : (
                <Upload className="w-3.5 h-3.5 text-emerald-400" />
              )}
              <span>
                {isUploadingCutFile ? "Salvando corte..." : "Solte o corte aqui"}
              </span>
            </span>
          </div>
        )}
        {!order.is_payment_confirmed && (
          <div className="px-2 py-0.5 bg-gradient-to-r from-orange-600 to-amber-500 text-slate-950 font-black text-[9px] uppercase tracking-wider leading-tight flex items-center justify-between gap-1 shrink-0">
            <span className="truncate">📐 ORÇAMENTO — AGUARD. PAGTO</span>
          </div>
        )}

        <div className="px-1.5 py-1.5 flex-1 flex flex-col justify-between gap-1 min-w-0 overflow-hidden">
          <div className="space-y-1 min-w-0">
            {renderHiddenCutFileInput()}

            {/* LINHA A — CABEÇALHO LEGÍVEL: [1x] Cliente (13.5px) | Upload + Coleção CNC + ‹ › + ▾ */}
            <div className="flex items-center justify-between gap-1 pb-0.5 border-b border-slate-800/70 min-w-0">
              <div
                onClick={() => onOpenModal(order)}
                className="flex items-center gap-1 min-w-0 flex-1 overflow-hidden cursor-pointer"
              >
                <span
                  className={`card-qty-pill shrink-0 inline-flex items-center justify-center px-1.5 py-0.5 rounded text-xs text-white font-black leading-none border ${
                    summary.totalUnits > 1
                      ? "bg-emerald-500 border-emerald-200 ring-1 ring-emerald-300/70"
                      : "bg-emerald-600 border-emerald-300/70"
                  }`}
                  title={`Quantidade: ${summary.totalUnits} unidade(s)`}
                >
                  {summary.totalUnits}x
                </span>

                <h4
                  className="text-[13.5px] font-black text-white leading-tight truncate flex-1 min-w-0 group-hover:text-cyan-200 transition-colors"
                  title={formattedCustomerTitle}
                >
                  {formattedCustomerTitle}
                </h4>
              </div>

              <div
                onClick={(e) => e.stopPropagation()}
                className="shrink-0 flex items-center gap-0.5"
              >
                {onUploadCutFiles && (
                  <button
                    type="button"
                    disabled={isUploadingCutFile}
                    onClick={triggerCutFilePicker}
                    className={`card-cutfile-upload-btn ${
                      cutFiles.length > 0 ? "card-cutfile-upload-btn-active" : ""
                    } w-5 h-5 rounded border flex items-center justify-center cursor-pointer active:scale-95 transition-all disabled:opacity-50 ${
                      cutFiles.length > 0
                        ? "bg-emerald-500/20 hover:bg-emerald-500/35 border-emerald-400/60 text-emerald-300"
                        : "bg-slate-800/85 hover:bg-emerald-500/20 border-slate-700 hover:border-emerald-400/60 text-slate-300 hover:text-emerald-200"
                    }`}
                    title="Subir arquivo de corte CNC"
                    aria-label="Subir arquivo de corte CNC"
                  >
                    {isUploadingCutFile ? (
                      <RefreshCw className="w-3 h-3 animate-spin text-emerald-400" />
                    ) : (
                      <Upload className="w-3 h-3" />
                    )}
                  </button>
                )}

                {onOpenCutFileLibrary && (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onOpenCutFileLibrary(
                        order,
                        cutFiles[0]?.libraryItemId || topRepeatFile?.id || null
                      );
                    }}
                    className={`card-cutfile-library-btn h-5 ${
                      hasRepeatCustomerFlag || compatFiles.length > 0 ? "px-1" : "w-5"
                    } rounded border text-[10px] font-black inline-flex items-center justify-center gap-0.5 cursor-pointer active:scale-95 transition-all ${
                      hasRepeatCustomerFlag
                        ? "card-cutfile-library-repeat bg-amber-500/20 hover:bg-amber-500/35 border-amber-400/70 text-amber-200"
                        : compatFiles.length > 0
                        ? "card-cutfile-library-compat bg-cyan-500/15 hover:bg-cyan-500/30 border-cyan-400/60 text-cyan-200"
                        : "bg-slate-800/85 hover:bg-cyan-500/20 border-slate-700 hover:border-cyan-400/60 text-slate-300 hover:text-cyan-200"
                    }`}
                    title={
                      hasRepeatCustomerFlag
                        ? topRepeatFile
                          ? `Cliente já pediu! Abrir Coleção CNC (${topRepeatFile.fileName})`
                          : "Cliente já pediu! Abrir Coleção CNC"
                        : compatFiles.length > 0
                        ? `${compatFiles.length} arquivo(s) compatível(is) na Coleção CNC`
                        : "Abrir Coleção & Mapa Técnico CNC"
                    }
                    aria-label="Abrir Coleção CNC"
                  >
                    <FolderKanban className="w-3 h-3 shrink-0" />
                    {hasRepeatCustomerFlag ? (
                      <span>★</span>
                    ) : compatFiles.length > 0 ? (
                      <span>{compatFiles.length}</span>
                    ) : null}
                  </button>
                )}

                {renderStageMoveIconButtons("w-5 h-5 rounded")}

                {onTouchDragStart && (
                  <button
                    type="button"
                    draggable={false}
                    data-touch-grip="1"
                    onTouchStart={triggerImmediateGripDrag}
                    onPointerDown={triggerImmediateGripPointerDown}
                    onClick={(e) => e.stopPropagation()}
                    className="lg:hidden w-5 h-5 rounded bg-slate-800/90 hover:bg-cyan-600/30 border border-slate-700 text-slate-300 flex items-center justify-center touch-none select-none cursor-grab active:cursor-grabbing active:scale-95 transition-all"
                    title="Arraste por aqui para mover o card"
                    aria-label="Arrastar card entre listas"
                  >
                    <GripVertical className="w-3 h-3 text-cyan-400" />
                  </button>
                )}

                {onToggleCompactCard && (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onToggleCompactCard(order.$id);
                    }}
                    className="w-5 h-5 rounded bg-slate-800/80 hover:bg-slate-700 border border-slate-700 text-slate-300 hover:text-white flex items-center justify-center cursor-pointer active:scale-95 transition-all shrink-0"
                    title="Ver card detalhado"
                    aria-label="Ver card detalhado"
                  >
                    <ChevronDown className="w-3 h-3" />
                  </button>
                )}
              </div>
            </div>

            {/* LINHA B — MINIATURA STUDIO 48x48 + 2 LINHAS DE METADADOS TRAVADAS (48px fixos, zero overflow) */}
            <div className="flex items-center gap-2 min-w-0 overflow-hidden">
              <div className="w-12 shrink-0">
                <div className="relative group/img w-12 h-12">
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      if (onQuickEditSpec) {
                        onQuickEditSpec(order, "cabinet_color");
                      } else {
                        onZoomPhoto(
                          summary.primaryImageUrl,
                          `${firstItem?.cabinetName || "Gabinete"} — ${firstItem?.color.label || ""}`
                        );
                      }
                    }}
                    className="w-12 h-12 rounded-lg bg-white border border-slate-700 hover:border-cyan-400 hover:ring-1 hover:ring-cyan-400/50 overflow-hidden flex items-center justify-center p-0.5 shadow-2xs transition-all cursor-pointer"
                    title="Clique na foto para alterar Gabinete / Cor"
                  >
                    <img
                      src={summary.primaryImageUrl}
                      alt={firstItem?.cabinetName || "Gabinete"}
                      draggable={false}
                      onError={(e) =>
                        handleCabinetImageError(
                          e,
                          firstItem?.cabinetName || order.items?.[0]?.cabinet_name,
                          firstItem?.color?.label || order.items?.[0]?.color_name
                        )
                      }
                      className="w-full h-full object-contain"
                    />
                  </button>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onZoomPhoto(
                        summary.primaryImageUrl,
                        `${firstItem?.cabinetName || "Gabinete"} — ${firstItem?.color.label || ""}`
                      );
                    }}
                    className="absolute bottom-0 right-0 w-4 h-4 rounded-tl bg-slate-900/85 hover:bg-cyan-600 text-white opacity-0 group-hover/img:opacity-100 transition-opacity flex items-center justify-center cursor-zoom-in"
                    title="Ampliar foto do totem"
                    aria-label="Ampliar foto do totem"
                  >
                    <ZoomIn className="w-2.5 h-2.5" />
                  </button>
                </div>
              </div>

              <div
                onClick={() => onOpenModal(order)}
                className="min-w-0 flex-1 space-y-1 cursor-pointer overflow-hidden"
              >
                {/* Sub-linha B1: Gabinete + Kit compacto + Status clicável (sem overflow lateral) */}
                <div className="flex items-center gap-1 min-w-0 flex-nowrap overflow-hidden leading-none">
                  <span
                    className="text-xs font-extrabold text-cyan-300 leading-tight truncate shrink min-w-0 max-w-[78px]"
                    title={firstItem?.cabinetName || "Gabinete CNC"}
                  >
                    {ultraShortCabinetLabel}
                    {summary.itemsSummary.length > 1 ? `+${summary.itemsSummary.length - 1}` : ""}
                  </span>

                  <span
                    className="text-[10.5px] px-1 py-0.5 rounded bg-indigo-500/20 text-indigo-200 border border-indigo-500/40 font-extrabold leading-none shrink-0 truncate max-w-[68px]"
                    title={firstItem?.kitModeLabel || "Gabinete"}
                  >
                    {compactKitLabel}
                  </span>

                  {onQuickEditStatus && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onQuickEditStatus(order);
                      }}
                      className={`inline-flex items-center gap-0.5 text-[10.5px] px-1 py-0.5 rounded border font-extrabold leading-none shrink min-w-0 overflow-hidden cursor-pointer transition-all active:scale-95 ${
                        cardOpStatus.statusDef
                          ? cardOpStatus.statusDef.pillClass
                          : "bg-slate-800/85 hover:bg-emerald-500/20 border-slate-700 hover:border-emerald-400/60 text-slate-300 hover:text-emerald-200"
                      }`}
                      title={
                        cardOpStatus.statusDef
                          ? `Status do Dia: ${cardOpStatus.statusDef.label} (Clique para alterar)`
                          : "Selecionar Status do Dia (ex: Em Produção Hoje) e Observação Rápida"
                      }
                    >
                      {cardOpStatus.statusDef ? (
                        <>
                          <span className="shrink-0">{cardOpStatus.statusDef.emoji}</span>
                          <span className="truncate min-w-0">{cardOpStatus.statusDef.shortLabel}</span>
                        </>
                      ) : (
                        <span className="truncate min-w-0">+ Status</span>
                      )}
                    </button>
                  )}
                </div>

                {/* Sub-linha B2: Linha única sem quebra (flex-nowrap) p/ travar Row B em 48px */}
                <div className="flex items-center gap-1 min-w-0 flex-nowrap overflow-hidden text-[10.5px] leading-none">
                  {summary.odooPriorityStar && (
                    <span
                      className="odoo-priority-star-pill text-[10.5px] px-1 py-[1px] rounded bg-amber-400/20 border border-amber-400/60 text-amber-200 font-black leading-[14px] shrink-0"
                      title="Card marcado com Estrela de Prioridade no Odoo"
                    >
                      ★
                    </span>
                  )}
                  {summary.odooTaskId && (
                    <span
                      className="odoo-id-pill text-[10.5px] px-1 py-[1px] rounded bg-violet-500/15 border border-violet-400/40 text-violet-200 font-mono font-bold leading-[14px] shrink-0"
                      title={`ID do card no Odoo: #${summary.odooTaskId}${
                        summary.odooStageName ? ` (${summary.odooStageName})` : ""
                      }`}
                    >
                      #{summary.odooTaskId}
                    </span>
                  )}
                  <span
                    className="text-[10.5px] font-mono font-bold text-slate-300 leading-[14px] shrink-0"
                    title={`Pedido de ${orderDateShort} • Na fila atual há ${queueTimeCompact}${
                      order.delivery_address?.city
                        ? ` • ${order.delivery_address.city}/${order.delivery_address.state || "SP"}`
                        : ""
                    }`}
                  >
                    {orderDateShort}
                  </span>

                  {timerStats.isRunning || timerStats.activeElapsedMs > 0 ? (
                    <span
                      className={`inline-flex items-center gap-0.5 text-[10.5px] px-1 py-[1px] rounded font-mono font-black leading-[14px] border shrink-0 ${
                        timerStats.isRunning
                          ? "bg-emerald-500/25 text-emerald-200 border-emerald-400/60 animate-pulse"
                          : "bg-slate-800 text-cyan-300 border-slate-700"
                      }`}
                      title={`Cronômetro de execução: ${stopwatchLabel}`}
                    >
                      {timerStats.isRunning ? "▶" : "⏸"} {stopwatchLabel}
                    </span>
                  ) : trace.isProductionFinished &&
                    (trace.activeToCollectionMs !== null ||
                      trace.productionLineToCollectionMs !== null) ? (
                    <span
                      className="inline-flex items-center gap-0.5 text-[10.5px] px-1 py-[1px] rounded bg-emerald-500/20 text-emerald-200 border border-emerald-400/50 font-mono font-black leading-[14px] shrink-0"
                      title={`Concluído p/ Coleta em ${formatOrderTimestampPtBr(
                        trace.productionCompletedAtIso
                      )}`}
                    >
                      ✓{" "}
                      {
                        formatDurationCompact(
                          trace.activeToCollectionMs ?? trace.productionLineToCollectionMs ?? 0
                        ).split(" ")[0]
                      }
                    </span>
                  ) : !trace.isCompleted ? (
                    <span
                      className={`inline-flex items-center gap-0.5 text-[10.5px] px-1 py-[1px] rounded font-mono font-bold leading-[14px] border shrink-0 ${
                        trace.isOverdue
                          ? "bg-rose-500/20 text-rose-200 border-rose-500/40"
                          : "bg-slate-800/80 text-slate-300 border-slate-700/80"
                      }`}
                      title={`Tempo nesta lista: ${queueTimeCompact} • Total produção: ${formatDurationCompact(
                        trace.totalQueueElapsedMs
                      )}`}
                    >
                      🕒 {compactQueueLabel}
                    </span>
                  ) : null}

                  {forecast && forecast.riskLevel !== "concluido" && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        if (onEditForecastDate) onEditForecastDate(order);
                        else onOpenModal(order);
                      }}
                      className={`inline-flex items-center text-[10.5px] px-1 py-[1px] rounded font-bold leading-[14px] border shrink min-w-0 overflow-hidden cursor-pointer active:scale-95 transition-all hover:brightness-110 ${
                        forecast.riskLevel === "atrasado_critico"
                          ? "bg-rose-500/20 text-rose-200 border-rose-500/45"
                          : forecast.isManualOverride
                          ? "bg-violet-500/20 text-violet-100 border-violet-400/65"
                          : forecast.riskLevel === "risco_atraso" ||
                            forecast.riskLevel === "atencao"
                          ? "bg-amber-500/20 text-amber-200 border-amber-500/45"
                          : "bg-cyan-500/15 text-cyan-200 border-cyan-500/40"
                      }`}
                      title={`Previsão: ${forecast.predictedShortLabel}${
                        forecast.manualPredictedNote ? ` ("${forecast.manualPredictedNote}")` : ""
                      } • Clique para alterar data e hora`}
                    >
                      <span className="truncate min-w-0">Prev {compactPrevLabel}</span>
                    </button>
                  )}

                  {assignees.length > 0 && (
                    <span className="inline-flex items-center -space-x-1 shrink-0">
                      {assignees.slice(0, 2).map((m) => (
                        <span
                          key={m.memberId}
                          className="w-3.5 h-3.5 rounded-full text-[8px] font-black text-slate-950 inline-flex items-center justify-center ring-1 ring-slate-900"
                          style={{ backgroundColor: m.accentHex || "#06b6d4" }}
                          title={`${m.name}${m.role ? ` (${m.role})` : ""}`}
                        >
                          {m.shortName || m.name.slice(0, 2).toUpperCase()}
                        </span>
                      ))}
                      {assignees.length > 2 && (
                        <span className="w-3.5 h-3.5 rounded-full bg-slate-700 text-white text-[8px] font-black inline-flex items-center justify-center ring-1 ring-slate-900">
                          +{assignees.length - 2}
                        </span>
                      )}
                    </span>
                  )}
                </div>
              </div>
            </div>

            {cardOpStatus.statusNote && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  if (onQuickEditStatus) onQuickEditStatus(order);
                  else onOpenModal(order);
                }}
                className={`card-status-note-pill w-full text-left px-1.5 py-0.5 rounded border text-[10.5px] font-extrabold leading-tight flex items-center justify-between gap-1 min-w-0 overflow-hidden cursor-pointer transition-all hover:brightness-110 ${
                  cardOpStatus.statusDef
                    ? cardOpStatus.statusDef.noteBoxClass
                    : "bg-cyan-950/55 border-cyan-500/45 text-cyan-100"
                }`}
                title={`Observação: ${cardOpStatus.statusNote} (Clique para editar)`}
              >
                <span className="truncate min-w-0">💬 {cardOpStatus.statusNote}</span>
                <Pencil className="w-2.5 h-2.5 opacity-70 shrink-0" />
              </button>
            )}
          </div>

          <div className="space-y-1 min-w-0">
            {/* LINHA C — LARGURA 100% DO CARD: Monitor + Impressora lado a lado (11.5px) + 100% das Etiquetas Odoo (10.5px) */}
            <div
              onClick={() => onOpenModal(order)}
              className="flex items-center gap-x-1 gap-y-[2px] flex-wrap min-w-0 overflow-hidden cursor-pointer"
            >
              {firstItem && !isStandardVisualColor(firstItem.color.label) && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    if (onQuickEditSpec) onQuickEditSpec(order, "cabinet_color");
                    else onOpenModal(order);
                  }}
                  className="inline-flex items-center gap-1 px-1.5 py-0 rounded bg-slate-800/95 border border-slate-600/80 hover:border-cyan-400 text-[11.5px] font-extrabold text-white leading-[15.5px] max-w-[calc(50%-3px)] min-w-0 overflow-hidden cursor-pointer"
                  title={`Cor especial: ${firstItem.color.label} (Clique para editar)`}
                >
                  <ColorSwatchDot swatch={firstItem.color} size="sm" />
                  <span className="truncate min-w-0">{firstItem.color.label}</span>
                </button>
              )}

              {firstItem && (
                <>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      if (onQuickEditSpec) onQuickEditSpec(order, "monitor");
                      else onOpenModal(order);
                    }}
                    className={`inline-flex items-center gap-1 px-1.5 py-0 rounded border text-[11.5px] font-extrabold leading-[15.5px] max-w-[calc(50%-3px)] min-w-0 overflow-hidden cursor-pointer transition-all hover:ring-1 hover:ring-cyan-400/60 ${
                      firstItem.monitorRemoved
                        ? "bg-rose-500/20 border-rose-500/55 text-rose-200"
                        : firstItem.monitorCustom
                        ? "bg-amber-500/20 border-amber-500/55 text-amber-200"
                        : "bg-cyan-500/15 border-cyan-500/45 text-cyan-200"
                    }`}
                    title={`Monitor / Tela: ${firstItem.monitorLabel} (Clique para editar)`}
                  >
                    <Monitor className="w-3 h-3 shrink-0" />
                    <span className="truncate min-w-0">
                      {firstItem.monitorShortLabel || "Tela a conf."}
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      if (onQuickEditSpec) onQuickEditSpec(order, "printer");
                      else onOpenModal(order);
                    }}
                    className={`inline-flex items-center gap-1 px-1.5 py-0 rounded border text-[11.5px] font-extrabold leading-[15.5px] max-w-[calc(50%-3px)] min-w-0 overflow-hidden cursor-pointer transition-all hover:ring-1 hover:ring-emerald-400/60 ${
                      firstItem.printerRemoved
                        ? "bg-rose-500/20 border-rose-500/55 text-rose-200"
                        : firstItem.printerCustom
                        ? "bg-amber-500/20 border-amber-500/55 text-amber-200"
                        : "bg-emerald-500/15 border-emerald-500/45 text-emerald-200"
                    }`}
                    title={`Impressora: ${firstItem.printerLabel} (Clique para editar)`}
                  >
                    <Printer className="w-3 h-3 shrink-0" />
                    <span className="truncate min-w-0">
                      {firstItem.printerShortLabel || "S/ Impr."}
                    </span>
                  </button>
                </>
              )}

              {summary.hasReader && (
                <span
                  className="inline-flex items-center gap-1 px-1.5 py-0 rounded bg-purple-500/20 border border-purple-400/60 text-purple-200 text-[11.5px] font-extrabold leading-[15.5px] max-w-[calc(50%-3px)] min-w-0 overflow-hidden"
                  title={`Acessório CNC: ${summary.readerBadge}`}
                >
                  <QrCode className="w-3 h-3 shrink-0" />
                  <span className="truncate min-w-0">{summary.readerBadge}</span>
                </span>
              )}

              {summary.hasCamera && (
                <span
                  className="inline-flex items-center gap-1 px-1.5 py-0 rounded bg-fuchsia-500/20 border border-fuchsia-400/60 text-fuchsia-200 text-[11.5px] font-extrabold leading-[15.5px] max-w-[calc(50%-3px)] min-w-0 overflow-hidden"
                  title={`Acessório CNC: ${summary.cameraBadge}`}
                >
                  <Camera className="w-3 h-3 shrink-0" />
                  <span className="truncate min-w-0">{summary.cameraBadge}</span>
                </span>
              )}

              {summary.customTags.map((ctag) => {
                const toneStyle = resolveCustomTagToneStyle(ctag.tone);
                return (
                  <button
                    key={ctag.id}
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      if (onQuickManageCustomTags) onQuickManageCustomTags(order, ctag.id);
                      else onOpenModal(order);
                    }}
                    className={`inline-flex items-center gap-1 px-1.5 py-0 rounded border text-[11.5px] font-extrabold leading-[15.5px] max-w-[calc(50%-3px)] min-w-0 overflow-hidden cursor-pointer transition-all ${toneStyle.pillClass}`}
                    title={`Etiqueta manual: ${ctag.label} (Clique para editar ou remover)`}
                  >
                    <ProductionCustomTagIcon iconKey={ctag.iconKey} className="w-3 h-3 shrink-0" />
                    <span className="truncate min-w-0">{ctag.label}</span>
                  </button>
                );
              })}

              {summary.odooTags.map((tag) => (
                <span
                  key={tag}
                  className={`inline-flex items-center px-1 py-0 rounded border text-[10.5px] font-bold leading-[13.5px] max-w-[calc(50%-3px)] min-w-0 overflow-hidden ${resolveOdooTagPillClass(
                    tag
                  )}`}
                  title={`Etiqueta Odoo: ${tag}`}
                >
                  <span className="truncate min-w-0">{tag}</span>
                </span>
              ))}

              {onQuickManageCustomTags && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onQuickManageCustomTags(order, null);
                  }}
                  className="card-add-tag-btn inline-flex items-center justify-center w-4 h-4 rounded border border-dashed border-slate-600/80 bg-slate-800/60 hover:bg-cyan-500/20 hover:border-cyan-400/70 text-slate-400 hover:text-cyan-200 cursor-pointer active:scale-95 transition-all shrink-0"
                  title="Adicionar nova etiqueta / detalhe neste card"
                  aria-label="Adicionar nova etiqueta"
                >
                  <Plus className="w-2.5 h-2.5 stroke-[2.5]" />
                </button>
              )}
            </div>

            {/* LINHA D OPCIONAL (20px): Nota/Anexos Odoo E/OU Arquivo de Corte CNC anexado */}
            {hasCompactBottomRow && (
              <div className="flex items-center gap-1 min-w-0 overflow-hidden">
                {hasOdooCompactRow && (
                  <div
                    onClick={() => onOpenModal(order)}
                    className="odoo-card-notes-box min-h-[20px] px-1.5 py-0.5 rounded border border-violet-500/35 bg-violet-950/25 hover:border-violet-400/60 flex items-center gap-1 min-w-0 flex-1 overflow-hidden cursor-pointer transition-colors"
                    title={
                      summary.odooDescriptionSnippet
                        ? `Odoo: ${summary.odooDescriptionSnippet}`
                        : "Anexos sincronizados do card no Odoo (clique para abrir completo)"
                    }
                  >
                    <span className="odoo-card-notes-text text-[10.5px] font-semibold text-slate-100 leading-tight truncate flex-1 min-w-0">
                      {summary.odooDescriptionSnippet
                        ? `📝 ${summary.odooDescriptionSnippet}`
                        : `📎 ${
                            summary.odooImageAttachments.length + summary.odooDocAttachments.length
                          } anexo(s)`}
                    </span>

                    {summary.odooImageAttachments.slice(0, 3).map((img) => (
                      <button
                        key={img.id || img.url}
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onZoomPhoto(img.url, `Odoo: ${img.fileName}`);
                        }}
                        className="relative w-4 h-4 rounded border border-violet-400/50 bg-slate-950 overflow-hidden shrink-0 cursor-zoom-in hover:ring-1 hover:ring-cyan-400 transition-all"
                        title={`Ampliar foto do Odoo: ${img.fileName}`}
                      >
                        <img
                          src={img.url}
                          alt={img.fileName}
                          draggable={false}
                          loading="lazy"
                          className="w-full h-full object-cover"
                        />
                      </button>
                    ))}
                    {summary.odooImageAttachments.length > 3 && (
                      <span className="px-1 py-0 rounded bg-violet-500/20 text-violet-200 text-[9px] font-extrabold leading-tight shrink-0">
                        +{summary.odooImageAttachments.length - 3}
                      </span>
                    )}
                    {summary.odooDocAttachments.slice(0, 1).map((doc) => (
                      <a
                        key={doc.id || doc.downloadUrl}
                        href={doc.downloadUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        onClick={(e) => e.stopPropagation()}
                        className="inline-flex items-center justify-center w-4 h-4 rounded bg-slate-800/90 hover:bg-violet-500/25 border border-slate-600/80 text-slate-200 shrink-0"
                        title={`Baixar anexo do Odoo: ${doc.fileName}`}
                        aria-label={`Baixar anexo do Odoo: ${doc.fileName}`}
                      >
                        <Download className="w-2.5 h-2.5 shrink-0 text-violet-300" />
                      </a>
                    ))}
                  </div>
                )}

                {cutFiles.length > 0 &&
                  (() => {
                    const cf = cutFiles[0];
                    const extraCuts = cutFiles.length - 1;
                    const isConfirmingDel = confirmRemoveCutId === cf.id;
                    const isRemovingThis = removingCutId === cf.id;

                    return (
                      <div
                        onClick={(e) => e.stopPropagation()}
                        className={`card-cutfile-ready-bar card-cutfile-download-link min-h-[20px] px-1.5 py-0.5 rounded bg-emerald-950/60 border border-emerald-400/55 flex items-center justify-between gap-1 text-[10px] leading-none overflow-hidden ${
                          hasOdooCompactRow ? "shrink-0 max-w-[112px]" : "min-w-0 flex-1"
                        }`}
                      >
                        <span
                          onClick={() => {
                            if (onOpenCutFileLibrary) {
                              onOpenCutFileLibrary(order, cf.libraryItemId || null);
                            } else {
                              onOpenModal(order);
                            }
                          }}
                          className="inline-flex items-center gap-1 min-w-0 flex-1 overflow-hidden cursor-pointer hover:text-cyan-200"
                          title={`${cf.fileName}${
                            extraCuts > 0 ? ` (+${extraCuts} arquivo(s) no card)` : ""
                          } — Clique para inspecionar`}
                        >
                          <span className="px-1 py-[1px] rounded bg-emerald-500/25 text-emerald-200 font-mono text-[9px] font-black leading-none shrink-0">
                            {cf.extension}
                          </span>
                          {!hasOdooCompactRow && (
                            <span className="text-[10px] font-extrabold text-white truncate min-w-0">
                              {cf.fileName}
                            </span>
                          )}
                          {extraCuts > 0 && (
                            <span className="text-emerald-200 text-[9px] font-black leading-none shrink-0">
                              +{extraCuts}
                            </span>
                          )}
                        </span>

                        <div className="flex items-center gap-0.5 shrink-0">
                          {!isConfirmingDel && (
                            <a
                              href={cf.downloadUrl}
                              download={cf.fileName}
                              onClick={(e) => e.stopPropagation()}
                              className="card-cutfile-dl-btn h-4 px-1 rounded bg-emerald-500 hover:bg-emerald-400 active:scale-95 text-slate-950 text-[9.5px] font-black inline-flex items-center justify-center gap-0.5 shrink-0 cursor-pointer"
                              title={`Baixar arquivo de corte (${cf.extension}): ${cf.fileName}`}
                              aria-label={`Baixar ${cf.fileName}`}
                            >
                              <Download className="w-2.5 h-2.5 shrink-0" />
                              {!hasOdooCompactRow && <span>Baixar</span>}
                            </a>
                          )}
                          {onRemoveCutFile &&
                            (isConfirmingDel ? (
                              <div className="inline-flex items-center gap-0.5">
                                <button
                                  type="button"
                                  disabled={isRemovingThis}
                                  onClick={async () => {
                                    setRemovingCutId(cf.id);
                                    try {
                                      await onRemoveCutFile(order.$id, cf.id);
                                      setConfirmRemoveCutId(null);
                                    } finally {
                                      setRemovingCutId(null);
                                    }
                                  }}
                                  className="h-4 px-1 rounded bg-rose-600 hover:bg-rose-500 text-white text-[9.5px] font-black inline-flex items-center justify-center cursor-pointer"
                                  title="Confirmar exclusão deste arquivo de corte"
                                >
                                  {isRemovingThis ? (
                                    <RefreshCw className="w-2.5 h-2.5 animate-spin" />
                                  ) : (
                                    <span>Sim</span>
                                  )}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setConfirmRemoveCutId(null)}
                                  className="w-4 h-4 rounded bg-slate-800 hover:bg-slate-700 text-slate-300 flex items-center justify-center cursor-pointer"
                                  title="Cancelar exclusão"
                                >
                                  <X className="w-2.5 h-2.5" />
                                </button>
                              </div>
                            ) : (
                              <button
                                type="button"
                                onClick={() => setConfirmRemoveCutId(cf.id)}
                                className="w-4 h-4 rounded bg-slate-900/90 hover:bg-rose-600/30 border border-slate-700/80 hover:border-rose-500/60 text-slate-400 hover:text-rose-200 flex items-center justify-center cursor-pointer active:scale-95 transition-all"
                                title={`Excluir "${cf.fileName}" deste card`}
                                aria-label={`Excluir arquivo de corte ${cf.fileName}`}
                              >
                                <Trash2 className="w-2.5 h-2.5" />
                              </button>
                            ))}
                        </div>
                      </div>
                    );
                  })()}
              </div>
            )}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div
      ref={cardRootRef}
      data-kanban-card-id={order.$id}
      draggable
      onDragStart={(e) => onDragStart(e, order.$id)}
      onDragEnd={onDragEnd}
      onDragOver={handleCardDragOver}
      onDragLeave={handleCardDragLeave}
      onDrop={handleCardDrop}
      onTouchStart={handleCardTouchStart}
      onTouchMove={handleCardTouchMove}
      onTouchEnd={clearLongPressTimer}
      onTouchCancel={clearLongPressTimer}
      onClickCapture={handleCardClickCapture}
      className={`relative group rounded-2xl bg-slate-900/95 border-2 transition-[opacity,border-color,box-shadow] duration-150 overflow-hidden cursor-grab active:cursor-grabbing ${
        isDragging ? "touch-none" : "touch-pan-x touch-pan-y"
      } ${
        isFileDropHover
          ? "border-emerald-400 ring-4 ring-emerald-500/35"
          : isDragging
          ? "opacity-40 border-dashed border-cyan-400 ring-2 ring-cyan-400/30 shadow-inner"
          : isCelebrating
          ? "ring-4 ring-emerald-400 border-emerald-400 shadow-xl shadow-emerald-500/25"
          : !order.is_payment_confirmed
          ? "border-orange-500/75 shadow-lg shadow-orange-950/30"
          : cardOpStatus.statusDef
          ? cardOpStatus.statusDef.cardBorderDetailedClass
          : cardOpStatus.statusNote
          ? "border-cyan-400/85 shadow-lg"
          : isUrgent
          ? "border-rose-500/80 shadow-lg shadow-rose-950/30"
          : summary.isMultiUnit
          ? "border-amber-400/75 hover:border-amber-300 shadow-lg"
          : summary.hasAnyAlert
          ? "border-amber-500/60 hover:border-amber-400"
          : "border-slate-800 hover:border-cyan-500/60 hover:shadow-xl"
      }`}
    >
      {(isFileDropHover || isUploadingCutFile) && (
        <div className="pointer-events-none absolute inset-0 z-20 rounded-2xl bg-emerald-600/25 backdrop-blur-[2px] border-2 border-dashed border-emerald-400 flex items-center justify-center p-3">
          <span className="px-3.5 py-2 rounded-xl bg-slate-950/95 border border-emerald-400 text-emerald-200 text-xs font-black shadow-xl inline-flex items-center gap-2">
            {isUploadingCutFile ? (
              <RefreshCw className="w-4 h-4 animate-spin text-emerald-400" />
            ) : (
              <Upload className="w-4 h-4 text-emerald-400" />
            )}
            <span>
              {isUploadingCutFile
                ? "Salvando arquivo de corte no card..."
                : "Solte aqui para salvar arquivo de corte CNC"}
            </span>
          </span>
        </div>
      )}
      {/* Faixa superior cromática imediata */}
      {!order.is_payment_confirmed ? (
        <div className="px-3 py-1 bg-gradient-to-r from-orange-600 to-amber-500 text-slate-950 font-black text-[10px] uppercase tracking-wider flex items-center justify-between gap-1">
          <span>📐 ORÇAMENTO — NÃO CORTAR ATÉ PAGTO</span>
        </div>
      ) : cardOpStatus.statusDef ? (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            if (onQuickEditStatus) onQuickEditStatus(order);
            else onOpenModal(order);
          }}
          className={`w-full px-3 py-1 font-black text-[11px] uppercase tracking-wide flex items-center justify-between gap-2 cursor-pointer hover:opacity-95 ${cardOpStatus.statusDef.topStripClass}`}
          title="Clique para alterar o Status do Dia ou Observação deste card"
        >
          <span className="truncate flex items-center gap-1.5">
            <span>{cardOpStatus.statusDef.emoji}</span>
            <span className="truncate">{cardOpStatus.statusDef.label}</span>
          </span>
          <Pencil className="w-3 h-3 opacity-85 shrink-0" />
        </button>
      ) : isUrgent ? (
        <div className="h-2 w-full bg-gradient-to-r from-rose-600 via-orange-500 to-rose-600 animate-pulse" />
      ) : summary.isMultiUnit ? (
        <div className="h-1.5 w-full bg-gradient-to-r from-amber-500 via-rose-500 to-amber-400" />
      ) : null}

      <div className={tvMacro ? "p-3.5 space-y-2.5" : "p-3 space-y-2.5"}>
        {renderHiddenCutFileInput()}

        {/* 1. TOPO: QUANTIDADE EM MEGA DESTAQUE + CÓDIGO + DATA + SLA */}
        <div className="flex items-center justify-between gap-1.5 flex-wrap">
          <div className="flex items-center gap-1.5 flex-wrap">
            <span
              className={`rounded-xl font-black tracking-wide border inline-flex items-center gap-1 shadow-sm ${
                tvMacro ? "px-3 py-1 text-sm" : "px-2.5 py-1 text-xs"
              } ${
                summary.isMultiUnit
                  ? "bg-gradient-to-r from-rose-600 to-amber-500 text-white border-amber-300 animate-pulse"
                  : "bg-slate-800 text-white border-slate-700"
              }`}
            >
              {summary.isMultiUnit && <Flame className="w-3.5 h-3.5 shrink-0" />}
              <span>
                {summary.totalUnits} {summary.totalUnits > 1 ? "UNIDADES!" : "UN."}
              </span>
            </span>

            {summary.hasAnyAlert && (
              <span className="px-2 py-0.5 rounded-lg text-[10px] font-black uppercase bg-amber-500/20 text-amber-300 border border-amber-400/50 inline-flex items-center gap-1">
                <AlertTriangle className="w-3 h-3 shrink-0" />
                <span>ATENÇÃO CNC</span>
              </span>
            )}

            {onQuickEditStatus && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onQuickEditStatus(order);
                }}
                className={`px-2 py-0.5 rounded-lg border text-[10px] font-black inline-flex items-center gap-1 cursor-pointer transition-all active:scale-95 ${
                  cardOpStatus.statusDef
                    ? cardOpStatus.statusDef.pillClass
                    : "bg-slate-800 hover:bg-emerald-500/20 border-slate-700 hover:border-emerald-400/60 text-slate-200 hover:text-emerald-200"
                }`}
                title="Selecionar Status do Dia (ex: Em Produção Hoje) e Observação"
              >
                {cardOpStatus.statusDef ? (
                  <>
                    <span>{cardOpStatus.statusDef.emoji}</span>
                    <span>{cardOpStatus.statusDef.shortLabel}</span>
                    <Pencil className="w-2.5 h-2.5 opacity-70" />
                  </>
                ) : (
                  <>
                    <Sparkles className="w-3 h-3 text-emerald-400" />
                    <span>+ Status do Dia</span>
                  </>
                )}
              </button>
            )}
          </div>

          <div className="flex items-center gap-1.5 text-[10px] font-mono text-slate-400">
            {summary.odooPriorityStar && (
              <span
                className="odoo-priority-star-pill px-1.5 py-0.5 rounded bg-amber-400/20 text-amber-200 border border-amber-400/60 font-black text-[9px]"
                title="Card marcado com Estrela de Prioridade no Odoo"
              >
                ★ Prioridade Odoo
              </span>
            )}
            {odooTaskId > 0 && (
              <span
                className="odoo-id-pill px-1.5 py-0.5 rounded bg-violet-500/20 text-violet-200 border border-violet-500/40 font-black text-[9px]"
                title={`Card vinculado ao Odoo #${odooTaskId}${
                  summary.odooStageName ? ` (${summary.odooStageName})` : ""
                }`}
              >
                Odoo #{odooTaskId}
              </span>
            )}
            <span className="font-bold text-slate-300">{shortOrderCode}</span>
            <span>• {orderDateShort}</span>
            {onToggleCompactCard && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onToggleCompactCard(order.$id);
                }}
                className="ml-0.5 p-1.5 md:p-1 rounded-md bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-300 hover:text-white cursor-pointer active:scale-95 transition-all"
                title="Recolher para resumido"
                aria-label="Recolher para resumido"
              >
                <ChevronUp className="w-3 h-3" />
              </button>
            )}
            {onTouchDragStart && (
              <button
                type="button"
                draggable={false}
                data-touch-grip="1"
                onTouchStart={triggerImmediateGripDrag}
                onPointerDown={triggerImmediateGripPointerDown}
                onClick={(e) => e.stopPropagation()}
                className="lg:hidden ml-0.5 w-8 h-8 rounded-lg bg-slate-800/90 hover:bg-cyan-600/30 border border-slate-700 text-cyan-400 flex items-center justify-center touch-none select-none cursor-grab active:scale-95 transition-all"
                title="Arraste por aqui para mover o card"
                aria-label="Arrastar card entre listas"
              >
                <GripVertical className="w-4 h-4" />
              </button>
            )}
          </div>
        </div>

        {/* 2. FOTO REAL DO PRODUTO + CLIENTE + GABINETE */}
        <div className="flex items-start gap-2.5">
          <div className="shrink-0 flex flex-col items-start gap-1.5">
            <div className="relative group/img">
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  if (onQuickEditSpec) {
                    onQuickEditSpec(order, "cabinet_color");
                  } else {
                    onZoomPhoto(
                      summary.primaryImageUrl,
                      `${firstItem?.cabinetName || "Gabinete"} — ${firstItem?.color.label || ""}`
                    );
                  }
                }}
                className={`rounded-xl bg-white border-2 border-slate-700 hover:border-cyan-400 hover:ring-2 hover:ring-cyan-400/40 overflow-hidden flex items-center justify-center p-1 shadow-md transition-all cursor-pointer ${
                  tvMacro ? "w-[82px] h-[82px]" : "w-[70px] h-[70px] sm:w-[76px] sm:h-[76px]"
                }`}
                title="Clique na foto para alterar Gabinete / Cor"
              >
                <img
                  src={summary.primaryImageUrl}
                  alt={firstItem?.cabinetName || "Gabinete"}
                  draggable={false}
                  onError={(e) =>
                    handleCabinetImageError(
                      e,
                      firstItem?.cabinetName || order.items?.[0]?.cabinet_name,
                      firstItem?.color?.label || order.items?.[0]?.color_name
                    )
                  }
                  className="w-full h-full object-contain"
                />
              </button>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onZoomPhoto(
                    summary.primaryImageUrl,
                    `${firstItem?.cabinetName || "Gabinete"} — ${firstItem?.color.label || ""}`
                  );
                }}
                className="absolute bottom-1 right-1 p-1 rounded-md bg-slate-900/80 hover:bg-cyan-600 text-white opacity-0 group-hover/img:opacity-100 transition-opacity cursor-zoom-in shadow"
                title="Ampliar foto"
                aria-label="Ampliar foto"
              >
                <ZoomIn className="w-3 h-3" />
              </button>
              {summary.attachmentCount > 0 && (
                <span className="pointer-events-none absolute top-1 left-1 px-1.5 py-0.2 rounded bg-indigo-600 text-white font-black text-[9px] inline-flex items-center gap-0.5 shadow">
                  <Camera className="w-2.5 h-2.5" />
                  <span>{summary.attachmentCount}</span>
                </span>
              )}
            </div>
            {renderUnderPhotoRecentUpdates(tvMacro ? "w-[82px]" : "w-[76px]")}
          </div>

          <div
            onClick={() => onOpenModal(order)}
            className="min-w-0 flex-1 space-y-1 cursor-pointer"
          >
            <h4
              className={`font-black text-white tracking-tight leading-snug break-words group-hover:text-cyan-200 transition-colors ${
                tvMacro ? "text-[17px] sm:text-lg" : "text-base sm:text-[17px]"
              }`}
              title={formattedCustomerTitle}
            >
              {formattedCustomerTitle}
            </h4>

            <p
              className={`font-extrabold text-cyan-300 leading-tight break-words ${
                tvMacro ? "text-[13px]" : "text-xs"
              }`}
            >
              {firstItem ? firstItem.cabinetName : "Gabinete CNC"}
            </p>

            <div className="flex items-center gap-1.5 flex-wrap text-[10px]">
              <span className="px-2 py-0.5 rounded-md bg-indigo-500/20 text-indigo-200 border border-indigo-500/40 font-extrabold">
                {firstItem?.kitModeLabel || "Gabinete"}
              </span>
              {order.delivery_address?.city && (
                <span className="text-slate-400 font-semibold truncate">
                  📍 {order.delivery_address.city}/{order.delivery_address.state || "SP"}
                </span>
              )}
              {summary.odooDeadlineShort && (
                <span
                  className="odoo-id-pill inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-md bg-violet-500/15 text-violet-200 border border-violet-400/45 font-mono font-bold leading-none"
                  title={`Prazo registrado no Odoo: ${summary.odooDeadlineShort}`}
                >
                  <Calendar className="w-2.5 h-2.5 shrink-0" />
                  <span>Odoo {summary.odooDeadlineShort}</span>
                </span>
              )}
              {summary.attachmentCount > 0 && (
                <span
                  className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-md bg-indigo-500/20 text-indigo-200 border border-indigo-400/45 font-bold leading-none"
                  title={`${summary.attachmentCount} foto(s)/anexo(s) dentro deste card`}
                >
                  <Camera className="w-2.5 h-2.5 shrink-0" />
                  <span>{summary.attachmentCount}</span>
                </span>
              )}
            </div>

            {cardOpStatus.statusNote && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  if (onQuickEditStatus) onQuickEditStatus(order);
                  else onOpenModal(order);
                }}
                className={`card-status-note-pill w-full text-left px-2.5 py-1.5 rounded-xl border text-[11px] font-extrabold leading-snug flex items-start justify-between gap-1.5 cursor-pointer transition-all hover:brightness-110 mt-1 ${
                  cardOpStatus.statusDef
                    ? cardOpStatus.statusDef.noteBoxClass
                    : "bg-cyan-950/55 border-cyan-500/45 text-cyan-100"
                }`}
                title="Clique para editar ou limpar esta observação rápida"
              >
                <span className="break-words">💬 {cardOpStatus.statusNote}</span>
                <Pencil className="w-3 h-3 opacity-65 shrink-0 mt-0.5" />
              </button>
            )}
          </div>
        </div>

        {/* 3. GRADE FIXA DESTACADA DA MARCENARIA (TELA, IMPRESSORA, LEITOR E COR CUSTOMIZADA) */}
        {firstItem && !compactMode && (
          <div
            onClick={() => onOpenModal(order)}
            className={`grid grid-cols-1 gap-1.5 p-2.5 rounded-xl bg-slate-950/90 border border-slate-800 cursor-pointer hover:border-slate-700 transition-colors ${
              tvMacro ? "text-xs" : "text-[11px]"
            }`}
          >
            {/* COR CUSTOMIZADA (Cores Branco / Preto / Black & White já são referência visual da foto) */}
            {!isStandardVisualColor(firstItem.color.label) && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  if (onQuickEditSpec) onQuickEditSpec(order, "cabinet_color");
                  else onOpenModal(order);
                }}
                className="w-full text-left flex items-center justify-between gap-2 p-2 rounded-lg bg-slate-900/95 border border-slate-700/80 hover:border-cyan-400/60 cursor-pointer transition-all"
                title="Clique para editar Cor / Gabinete"
              >
                <span className="text-[10px] font-black uppercase tracking-wide text-slate-300 shrink-0 inline-flex items-center gap-1">
                  🎨 Cor MDF
                  <Pencil className="w-2.5 h-2.5 opacity-60" />
                </span>
                <div className="flex items-center gap-2 min-w-0">
                  <ColorSwatchDot swatch={firstItem.color} size="md" />
                  <span className="text-xs font-black text-white truncate">{firstItem.color.label}</span>
                </div>
              </button>
            )}

            {/* MODELO DA TELA / MONITOR EM DESTAQUE (Clicável) */}
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                if (onQuickEditSpec) onQuickEditSpec(order, "monitor");
                else onOpenModal(order);
              }}
              className={`w-full text-left flex items-start justify-between gap-2 p-2 rounded-lg border cursor-pointer transition-all hover:ring-2 hover:ring-cyan-400/50 ${
                firstItem.monitorRemoved
                  ? "bg-rose-500/15 border-rose-500/55"
                  : firstItem.monitorCustom
                  ? "bg-amber-500/15 border-amber-500/55"
                  : "bg-cyan-500/15 border-cyan-500/45"
              }`}
              title="Clique para selecionar ou alterar o Monitor / Tela"
            >
              <span
                className={`text-[10px] font-black uppercase inline-flex items-center gap-1 shrink-0 pt-0.5 ${
                  firstItem.monitorRemoved
                    ? "text-rose-300"
                    : firstItem.monitorCustom
                    ? "text-amber-300"
                    : "text-cyan-300"
                }`}
              >
                <Monitor className="w-3.5 h-3.5 shrink-0" />
                <span>Monitor</span>
                <Pencil className="w-2.5 h-2.5 opacity-60 shrink-0" />
              </span>
              <span className="text-xs font-black text-white text-right leading-tight break-words min-w-0">
                {firstItem.monitorLabel}
              </span>
            </button>

            {/* MODELO DA IMPRESSORA EM DESTAQUE (Clicável) */}
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                if (onQuickEditSpec) onQuickEditSpec(order, "printer");
                else onOpenModal(order);
              }}
              className={`w-full text-left flex items-start justify-between gap-2 p-2 rounded-lg border cursor-pointer transition-all hover:ring-2 hover:ring-emerald-400/50 ${
                firstItem.printerRemoved
                  ? "bg-rose-500/15 border-rose-500/55"
                  : firstItem.printerCustom
                  ? "bg-amber-500/15 border-amber-500/55"
                  : "bg-emerald-500/15 border-emerald-500/45"
              }`}
              title="Clique para selecionar ou alterar a Impressora"
            >
              <span
                className={`text-[10px] font-black uppercase inline-flex items-center gap-1 shrink-0 pt-0.5 ${
                  firstItem.printerRemoved
                    ? "text-rose-300"
                    : firstItem.printerCustom
                    ? "text-amber-300"
                    : "text-emerald-300"
                }`}
              >
                <Printer className="w-3.5 h-3.5 shrink-0" />
                <span>Impr.</span>
                <Pencil className="w-2.5 h-2.5 opacity-60 shrink-0" />
              </span>
              <span className="text-xs font-black text-white text-right leading-tight break-words min-w-0">
                {firstItem.printerLabel}
              </span>
            </button>

            {/* LEITOR / CÂMERA / PINPAD DESTACADOS */}
            {summary.hasReader ? (
              <div className="w-full flex items-center justify-between gap-2 p-2 rounded-lg border bg-purple-500/15 border-purple-500/50">
                <span className="text-[10px] font-black uppercase text-purple-300 inline-flex items-center gap-1 shrink-0">
                  <QrCode className="w-3.5 h-3.5 shrink-0" />
                  <span>Leitor</span>
                </span>
                <span className="text-xs font-black text-purple-100 text-right leading-tight break-words min-w-0">
                  {summary.readerBadge}
                </span>
              </div>
            ) : (
              <div className="flex items-start justify-between gap-2 px-1 pt-0.5">
                <span className="text-[10px] font-black uppercase text-purple-300 inline-flex items-center gap-1 shrink-0">
                  <QrCode className="w-3 h-3 shrink-0" />
                  <span>Leitor</span>
                </span>
                <span className="font-bold text-slate-200 text-right leading-tight break-words min-w-0">
                  {firstItem.readerOrPinpadLabel}
                </span>
              </div>
            )}

            {summary.hasCamera && (
              <div className="w-full flex items-center justify-between gap-2 p-2 rounded-lg border bg-fuchsia-500/15 border-fuchsia-500/50">
                <span className="text-[10px] font-black uppercase text-fuchsia-300 inline-flex items-center gap-1 shrink-0">
                  <Camera className="w-3.5 h-3.5 shrink-0" />
                  <span>Câmera</span>
                </span>
                <span className="text-xs font-black text-fuchsia-100 text-right leading-tight break-words min-w-0">
                  {summary.cameraBadge}
                </span>
              </div>
            )}
          </div>
        )}

        {/* Etiquetas manuais com ícones + etiquetas do Odoo (Visão detalhada) */}
        {(summary.customTags.length > 0 || summary.odooTags.length > 0 || Boolean(onQuickManageCustomTags)) && !compactMode && (
          <div className="flex items-center gap-1 flex-wrap px-0.5">
            {summary.customTags.map((ctag) => {
              const toneStyle = resolveCustomTagToneStyle(ctag.tone);
              return (
                <button
                  key={ctag.id}
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    if (onQuickManageCustomTags) onQuickManageCustomTags(order, ctag.id);
                    else onOpenModal(order);
                  }}
                  className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md border text-[11px] font-black shadow-xs cursor-pointer transition-all ${toneStyle.pillClass}`}
                  title={`Etiqueta manual: ${ctag.label} (Clique para editar ou remover)`}
                >
                  <ProductionCustomTagIcon iconKey={ctag.iconKey} className="w-3 h-3 shrink-0" />
                  <span className="truncate max-w-[155px]">{ctag.label}</span>
                </button>
              );
            })}
            {summary.odooTags.map((tag) => (
              <span
                key={tag}
                onClick={() => onOpenModal(order)}
                className={`px-2 py-0.5 rounded-md border text-[10px] font-extrabold leading-tight break-words max-w-full cursor-pointer ${resolveOdooTagPillClass(
                  tag
                )}`}
                title={`Etiqueta Odoo: ${tag}`}
              >
                {tag}
              </span>
            ))}
            {onQuickManageCustomTags && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onQuickManageCustomTags(order, null);
                }}
                className="card-add-tag-btn inline-flex items-center justify-center w-5 h-5 rounded-md border border-dashed border-slate-600/80 bg-slate-800/60 hover:bg-cyan-500/20 hover:border-cyan-400/70 text-slate-400 hover:text-cyan-200 cursor-pointer active:scale-95 transition-all shrink-0"
                title="Adicionar nova etiqueta / detalhe neste card"
                aria-label="Adicionar nova etiqueta"
              >
                <Plus className="w-2.5 h-2.5 stroke-[2.5]" />
              </button>
            )}
          </div>
        )}

        {/* Descrição / observações e fotos do Odoo direto na visão detalhada do card */}
        {!compactMode && renderOdooCardRichPreview(false)}

        {/* Itens extras caso o pedido tenha 2+ configurações distintas */}
        {summary.itemsSummary.length > 1 && !compactMode && (
          <div className="p-2 rounded-xl bg-indigo-950/35 border border-indigo-500/35 space-y-1 text-[10px]">
            <span className="font-black uppercase text-indigo-300 block">
              + {summary.itemsSummary.length - 1} outro(s) item(ns) neste pedido:
            </span>
            {summary.itemsSummary.slice(1).map((extra, i) => (
              <div key={i} className="text-slate-200 font-semibold leading-snug">
                • <strong>{extra.quantity}x</strong> {extra.cabinetName}
                {!isStandardVisualColor(extra.color.label) ? ` (${extra.color.label})` : ""} —{" "}
                Tela: {extra.monitorLabel} • Impr.: {extra.printerLabel}
              </div>
            ))}
          </div>
        )}

        {/* Observação crítica de corte/fábrica direto no card */}
        {(summary.customerNotes || firstItem?.itemNote) && !compactMode && (
          <div
            onClick={() => onOpenModal(order)}
            className="p-2 rounded-xl bg-amber-500/15 border border-amber-400/50 text-[11px] text-amber-100 font-bold leading-snug cursor-pointer"
          >
            ⚠️ {summary.customerNotes || firstItem?.itemNote}
          </div>
        )}

        {/* Arquivos de Corte CNC (Arrastar / Subir / Baixar na Router) */}
        {!compactMode && renderCardCutFileBar(false)}

        {/* 4. LOGÍSTICA + PRAZO SLA + CHECKLIST + OPERADOR */}
        <div className="flex items-center justify-between gap-1.5 flex-wrap pt-0.5">
          <div className="flex items-center gap-1 flex-wrap">
            <span
              className={`px-2 py-0.5 rounded-lg text-[10px] font-black border inline-flex items-center gap-1 ${
                summary.deliveryType === "pickup"
                  ? "bg-cyan-500/20 text-cyan-200 border-cyan-400/50"
                  : "bg-purple-500/20 text-purple-200 border-purple-400/45"
              }`}
            >
              {summary.deliveryType === "pickup" ? (
                <Home className="w-3 h-3 shrink-0" />
              ) : (
                <Truck className="w-3 h-3 shrink-0" />
              )}
              <span className="truncate max-w-[140px]">{summary.deliveryLabel}</span>
            </span>

            {dueBadge && (
              <span
                className={`px-2 py-0.5 rounded-lg text-[10px] font-bold border inline-flex items-center gap-1 ${dueBadge.className}`}
              >
                <Calendar className="w-2.5 h-2.5 shrink-0" />
                <span>{dueBadge.label}</span>
              </span>
            )}
          </div>

          <div className="flex items-center gap-1.5 text-[10px] text-slate-300 font-bold flex-wrap">
            {assignees.length > 0 ? (
              <div className="flex items-center gap-1 flex-wrap">
                {assignees.map((m) => (
                  <span
                    key={m.memberId}
                    className="px-1.5 py-0.5 rounded-md bg-slate-800 border border-slate-700 inline-flex items-center gap-1"
                    title={m.role || m.name}
                  >
                    <span
                      className="w-2 h-2 rounded-full shrink-0"
                      style={{ backgroundColor: m.accentHex || "#06b6d4" }}
                    />
                    <span className="truncate max-w-[85px]">{m.name}</span>
                  </span>
                ))}
              </div>
            ) : (
              operator && (
                <span className="px-1.5 py-0.5 rounded bg-slate-800 border border-slate-700 inline-flex items-center gap-1 max-w-[90px] truncate">
                  <User className="w-2.5 h-2.5 text-cyan-400 shrink-0" />
                  <span className="truncate">{operator}</span>
                </span>
              )
            )}
            {commentsCount > 0 && (
              <span className="px-1.5 py-0.5 rounded bg-slate-800 inline-flex items-center gap-0.5">
                <MessageSquare className="w-2.5 h-2.5 text-cyan-400" />
                <span>{commentsCount}</span>
              </span>
            )}
          </div>
        </div>

        {/* Cronômetro direto + Previsão Preditiva no card detalhado */}
        <div className="px-2.5 py-2 rounded-xl bg-slate-950/90 border border-slate-800 flex items-center justify-between gap-2 text-[10px]">
          <div className="flex items-center gap-1.5 min-w-0">
            {onTimerAction && !trace.isCompleted && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onTimerAction(order.$id, timerStats.isRunning ? "pause" : "start", null);
                }}
                className={`px-2 py-1 rounded-lg font-black inline-flex items-center gap-1 cursor-pointer shrink-0 transition-all ${
                  timerStats.isRunning
                    ? "bg-amber-500/25 hover:bg-amber-500/40 text-amber-200 border border-amber-400/50"
                    : "bg-emerald-600/30 hover:bg-emerald-600/50 text-emerald-200 border border-emerald-500/50"
                }`}
                title={timerStats.isRunning ? "Pausar cronômetro" : "Iniciar cronômetro neste card"}
              >
                {timerStats.isRunning ? (
                  <>
                    <Pause className="w-3 h-3" />
                    <span>Pausar</span>
                  </>
                ) : (
                  <>
                    <Play className="w-3 h-3" />
                    <span>Iniciar</span>
                  </>
                )}
              </button>
            )}
            <div className="min-w-0">
              <div
                className={`font-mono font-black ${
                  timerStats.isRunning ? "text-emerald-300 animate-pulse" : "text-slate-200"
                }`}
              >
                ⏱ {stopwatchLabel}
              </div>
              {timerStats.startedAtIso && (
                <div className="text-[9px] text-slate-400 truncate">
                  Início{" "}
                  {new Date(timerStats.startedAtIso).toLocaleDateString("pt-BR", {
                    day: "2-digit",
                    month: "2-digit",
                  })}
                </div>
              )}
            </div>
          </div>

          {forecast && forecast.riskLevel !== "concluido" && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                if (onEditForecastDate) onEditForecastDate(order);
                else onOpenModal(order);
              }}
              className="text-right cursor-pointer min-w-0 px-2 py-1 rounded-lg hover:bg-slate-900 border border-transparent hover:border-cyan-500/40 transition-all active:scale-95"
              title={`${forecast.primaryDriver} • Clique para alterar data e hora prevista`}
            >
              <div
                className={`inline-flex items-center gap-1 font-black ${
                  forecast.isManualOverride ? "text-violet-200" : "text-cyan-300"
                }`}
              >
                <Cpu className="w-3 h-3 shrink-0" />
                <span>Prev {forecast.predictedShortLabel}</span>
                <Pencil className="w-2.5 h-2.5 opacity-75 shrink-0" />
              </div>
              <div className="text-[9px] text-slate-400 font-mono">
                {forecast.isManualOverride
                  ? forecast.manualPredictedNote || "Horário fixado manualmente"
                  : `Janela ${forecast.windowShortLabel} • ${forecast.confidenceScorePct}%`}
              </div>
            </button>
          )}
        </div>

        {/* Rastreabilidade rápida no card detalhado: Lista -> Início Hoje -> Coleta */}
        <div
          onClick={() => onOpenModal(order)}
          className="p-2 rounded-xl bg-slate-950/75 border border-slate-800/90 space-y-1 text-[10px] cursor-pointer hover:border-cyan-500/40"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1 font-bold text-slate-300">
              <Clock className="w-3 h-3 text-cyan-400" />
              <span>
                Fila: <strong className="text-white">{queueTimeCompact}</strong> • Total:{" "}
                <strong className="text-cyan-300">{formatDurationCompact(trace.totalQueueElapsedMs)}</strong>
              </span>
            </span>
            {trace.entryWipSnapshot && (
              <span className="font-mono text-slate-400 truncate">
                Entr: {trace.entryWipSnapshot.preProductionOrders} pré / {trace.entryWipSnapshot.inProductionOrders} CNC
              </span>
            )}
          </div>

          <div className="flex items-center justify-between gap-1.5 flex-wrap text-[9.5px] font-mono pt-0.5 border-t border-slate-800/70">
            <span className="text-slate-300">
              Entr: <strong>{formatOrderTimestampPtBr(trace.enteredProductionLineAtIso || trace.currentStageEnteredAtIso)}</strong>
            </span>
            <span className={trace.activeProductionStartedAtIso ? "text-emerald-300 font-bold" : "text-amber-300 font-bold"}>
              {trace.activeProductionStartedAtIso
                ? `🔥 Início: ${formatShortTimestamp(trace.activeProductionStartedAtIso)}${
                    trace.queueWaitBeforeActiveMs !== null
                      ? ` (+${formatDurationCompact(trace.queueWaitBeforeActiveMs)})`
                      : ""
                  }`
                : "⏳ Não iniciado"}
            </span>
            {trace.productionCompletedAtIso && (
              <span className="text-purple-300 font-black">
                Coleta: {formatShortTimestamp(trace.productionCompletedAtIso)}
                {trace.activeToCollectionMs !== null
                  ? ` (${formatDurationCompact(trace.activeToCollectionMs)})`
                  : ""}
              </span>
            )}
          </div>
        </div>

        {/* Progresso Checklist de Bancada */}
        {totalChk > 0 && (
          <div
            onClick={() => onOpenModal(order)}
            className="space-y-1 cursor-pointer"
          >
            <div className="flex items-center justify-between text-[10px] font-bold">
              <span
                className={`inline-flex items-center gap-1 ${
                  chkPct === 100 ? "text-emerald-400" : "text-slate-300"
                }`}
              >
                <CheckSquare className="w-3 h-3" />
                <span>
                  Bancada: {doneChk}/{totalChk}
                </span>
              </span>
              <span className={chkPct === 100 ? "text-emerald-400" : "text-cyan-300"}>
                {chkPct}%
              </span>
            </div>
            <div className="w-full h-1.5 rounded-full bg-slate-800 overflow-hidden">
              <div
                className={`h-full rounded-full transition-all duration-300 ${
                  chkPct === 100 ? "bg-emerald-500" : "bg-cyan-500"
                }`}
                style={{ width: `${chkPct}%` }}
              />
            </div>
          </div>
        )}

        {/* 5. RODAPÉ ENXUTO EM 1 LINHA: O.P. A4 + FICHA + ORDEM NA FILA + SETAS ‹ / › */}
        <div
          onClick={(e) => e.stopPropagation()}
          className="pt-2 border-t border-slate-800/80 flex items-center justify-between gap-1.5"
        >
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => onOpenPrintOp(order)}
              className="min-h-[32px] px-2.5 py-1 rounded-xl bg-emerald-600 hover:bg-emerald-500 active:scale-95 text-white font-black text-[11px] inline-flex items-center gap-1 cursor-pointer transition-all shadow-sm"
              title="Imprimir Ordem de Produção A4 (Sem Valores)"
            >
              <Printer className="w-3.5 h-3.5" />
              <span>O.P. A4</span>
            </button>

            <button
              type="button"
              onClick={() => onOpenModal(order)}
              className="min-h-[32px] px-2.5 py-1 rounded-xl bg-slate-800 hover:bg-slate-700 active:scale-95 text-slate-100 border border-slate-700 font-extrabold text-[11px] inline-flex items-center gap-1 cursor-pointer transition-all"
              title="Abrir Ficha Técnica Completa, Checklist e Anexos"
            >
              <Wrench className="w-3.5 h-3.5 text-cyan-400" />
              <span>Ficha</span>
            </button>
          </div>

          <div className="flex items-center gap-1">
            {onMoveWithinColumn && (
              <>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onMoveWithinColumn(order.$id, -1);
                  }}
                  title="Subir posição nesta lista (e atualizar sequência no Odoo)"
                  className="w-8 h-8 rounded-xl bg-slate-800 hover:bg-slate-700 active:scale-95 text-slate-300 border border-slate-700 inline-flex items-center justify-center cursor-pointer transition-all"
                >
                  <ChevronUp className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onMoveWithinColumn(order.$id, 1);
                  }}
                  title="Descer posição nesta lista (e atualizar sequência no Odoo)"
                  className="w-8 h-8 rounded-xl bg-slate-800 hover:bg-slate-700 active:scale-95 text-slate-300 border border-slate-700 inline-flex items-center justify-center cursor-pointer transition-all"
                >
                  <ChevronDown className="w-3.5 h-3.5" />
                </button>
              </>
            )}
            {renderStageMoveIconButtons("w-8 h-8 rounded-xl")}
          </div>
        </div>
      </div>
    </div>
  );
}
