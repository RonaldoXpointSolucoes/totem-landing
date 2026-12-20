"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowUpDown,
  BarChart3,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Clock,
  Eye,
  EyeOff,
  Flame,
  FolderKanban,
  GripVertical,
  History,
  LayoutGrid,
  LayoutList,
  Maximize,
  Menu,
  Minimize,
  Monitor,
  MonitorOff,
  Moon,
  Palette,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  Settings2,
  SlidersHorizontal,
  Sparkles,
  Sun,
  Tv,
  User,
  Users,
  Wrench,
  X,
} from "lucide-react";
import {
  PRODUCTION_STAGE_COLUMNS,
  ProductionStageColumnDef,
  ProductionStageKey,
  filterFactoryVisibleColumns,
  isFactoryHiddenStage,
} from "@/lib/production/productionStages";
import {
  ProductionCardAssignee,
  ProductionTeamMember,
  sanitizeCardAssignees,
} from "@/lib/production/productionTeam";
import {
  SanitizedProductionOrder,
  scrubFactorySensitiveText,
} from "@/lib/production/sanitizeOrderForProduction";
import { resolveOrderEntryDateIso } from "@/lib/production/productionAnalytics";
import { computeWorkshopForecastAndTeamIntel } from "@/lib/production/productionForecasting";
import {
  extractProductionCardSummary,
  handleCabinetImageError,
} from "@/lib/production/cabinetVisuals";
import { ProductionKanbanCard } from "./ProductionKanbanCard";
import { ProductionOrderModal } from "./ProductionOrderModal";
import { ProductionListManagerModal } from "./ProductionListManagerModal";
import { ProductionAnalyticsModal } from "./ProductionAnalyticsModal";
import { ProductionTeamManagerModal } from "./ProductionTeamManagerModal";
import { ProductionAuditLogModal } from "./ProductionAuditLogModal";
import {
  ManualProductionCardPayload,
  ProductionCreateCardModal,
} from "./ProductionCreateCardModal";
import {
  ProductionQuickSpecModal,
  ProductionQuickSpecPatch,
  QuickSpecTab,
} from "./ProductionQuickSpecModal";
import { ProductionCardStatusModal } from "./ProductionCardStatusModal";
import { ProductionForecastEditModal } from "./ProductionForecastEditModal";
import { ProductionCutFileLibraryModal } from "./ProductionCutFileLibraryModal";
import { ProductionCustomTagsModal } from "./ProductionCustomTagsModal";
import {
  CardCutFileSmartSuggestion,
  CutFileLibraryItem,
  computeCardCutFileSmartSuggestion,
} from "@/lib/production/cutFileLibraryTypes";
import {
  PRODUCTION_CARD_STATUS_LIST,
  ProductionCardOperationalStatusId,
  extractOrderCardOperationalStatus,
} from "@/lib/production/cardStatus";
import {
  ProductionOrderPrintModal,
  PrintableOrderData,
} from "@/components/admin/ProductionOrderPrintModal";

export interface ProductionKanbanBoardProps {
  orders: SanitizedProductionOrder[];
  columns?: ProductionStageColumnDef[];
  teamMembers?: ProductionTeamMember[];
  operatorDefaultName: string;
  userKey?: string;
  userCollapsedColumns?: Record<string, boolean>;
  onOpenUsersModal?: () => void;
  boardTitle?: string;
  lastSyncTimeStr?: string;
  isOnline?: boolean;
  isRefreshing?: boolean;
  onRefresh?: () => void;
  cleanTopMode?: boolean;
  onToggleCleanTopMode?: () => void;
  isNativeFullscreen?: boolean;
  onToggleNativeFullscreen?: () => void;
  onEnterNativeFullscreen?: () => Promise<void>;
  onExitNativeFullscreen?: () => Promise<void>;
  canNativeFullscreen?: boolean;
  theme?: "dark" | "light";
  onToggleTheme?: () => void;
  includeDelivered: boolean;
  deliveredCount: number;
  onToggleIncludeDelivered: (next: boolean) => void;
  onMoveStage: (
    orderId: string,
    targetStage: ProductionStageKey,
    targetSortOrder?: number
  ) => Promise<void>;
  onSaveMetadata: (
    orderId: string,
    payload: {
      trelloCard?: Record<string, any>;
      executionOrderPatch?: Record<string, any>;
      cardFieldsPatch?: Record<string, any>;
      itemsPatch?: any[];
      itemSpecPatch?: Record<string, any>;
    }
  ) => Promise<void>;
  onQuickEditItemSpecs?: (
    orderId: string,
    patch: ProductionQuickSpecPatch
  ) => Promise<void>;
  onUploadCutFiles?: (orderId: string, files: FileList | File[]) => Promise<void>;
  onRemoveCutFile?: (orderId: string, cutFileId: string) => Promise<void>;
  cutFileLibrary?: CutFileLibraryItem[];
  onUploadCutFilesToLibrary?: (
    files: FileList | File[],
    targetOrderId?: string | null
  ) => Promise<void>;
  onAttachLibraryCutFile?: (
    orderId: string,
    libraryItem: CutFileLibraryItem
  ) => Promise<void>;
  onUpdateCutFileLibraryItem?: (
    id: string,
    patch: Partial<CutFileLibraryItem>
  ) => Promise<void>;
  onDeleteCutFileLibraryItem?: (id: string) => Promise<void>;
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
  onSaveTeamMembers?: (nextMembers: ProductionTeamMember[]) => Promise<void>;
  onColumnsChange?: (
    nextColumns: ProductionStageColumnDef[],
    nextBoardTitle?: string
  ) => Promise<void>;
  onDeleteColumn?: (key: string, moveToStageKey?: string) => Promise<void>;
  onToggleColumnCollapsed?: (
    key: string,
    collapsed: boolean,
    fullCollapsedMap?: Record<string, boolean>
  ) => Promise<void>;
  isSyncingOdoo?: boolean;
  onSyncOdoo?: () => Promise<void>;
  onReorderColumn?: (
    stageKey: ProductionStageKey,
    orderedOrderIds: string[]
  ) => Promise<void>;
  onCreateCard?: (payload: ManualProductionCardPayload) => Promise<void>;
}

const TV_HIDE_EMPTY_KEY = "totem_production_tv_hide_empty_v1";
const TV_MACRO_KEY = "totem_production_tv_macro_v1";
const COLLAPSED_COLS_STORAGE_PREFIX = "totem_production_collapsed_cols_v2_";

function resolveOrderEffectiveSortRank(
  ord: SanitizedProductionOrder,
  fallbackIndex = 0
): number {
  const exec = ord.delivery_address?.executionOrder;
  if (typeof exec?.sortOrder === "number" && Number.isFinite(exec.sortOrder)) {
    return exec.sortOrder;
  }
  if (typeof exec?.odooSequence === "number" && Number.isFinite(exec.odooSequence)) {
    return exec.odooSequence;
  }
  return fallbackIndex;
}

function compareOrdersByQueueRank(
  a: SanitizedProductionOrder,
  b: SanitizedProductionOrder
): number {
  const aSort = resolveOrderEffectiveSortRank(a, 0);
  const bSort = resolveOrderEffectiveSortRank(b, 0);
  if (aSort !== bSort) return aSort - bSort;
  const aPrio =
    a.delivery_address?.executionOrder?.odooPriority === "1" ||
    a.delivery_address?.executionOrder?.priority === "urgent"
      ? 1
      : 0;
  const bPrio =
    b.delivery_address?.executionOrder?.odooPriority === "1" ||
    b.delivery_address?.executionOrder?.priority === "urgent"
      ? 1
      : 0;
  if (bPrio !== aPrio) return bPrio - aPrio;
  const aTime = new Date(resolveOrderEntryDateIso(a)).getTime();
  const bTime = new Date(resolveOrderEntryDateIso(b)).getTime();
  return bTime - aTime;
}

function getOrderedStageOrderIds(
  allOrders: SanitizedProductionOrder[],
  stageKey: ProductionStageKey,
  excludeOrderId?: string
): { ids: string[]; nextBottomSortOrder: number } {
  const stageOrders = allOrders
    .filter((o) => o.production_stage === stageKey && o.$id !== excludeOrderId)
    .sort(compareOrdersByQueueRank);

  let maxSort = stageOrders.length;
  stageOrders.forEach((o, idx) => {
    const rank = resolveOrderEffectiveSortRank(o, idx);
    if (rank > maxSort) maxSort = rank;
  });

  return {
    ids: stageOrders.map((o) => o.$id),
    nextBottomSortOrder: maxSort + 10,
  };
}

function isPointInsideRect(
  rect: DOMRect,
  clientX: number,
  clientY: number,
  marginPx = 2
): boolean {
  return (
    clientX > rect.left + marginPx &&
    clientX < rect.right - marginPx &&
    clientY > rect.top + marginPx &&
    clientY < rect.bottom - marginPx
  );
}

function resolveDropInsertIndexFromPointer(
  scrollEl: HTMLElement,
  clientX: number,
  clientY: number,
  colOrdersLen: number,
  prevSlot: { stageKey: ProductionStageKey; insertIndex: number } | null,
  stageKey: ProductionStageKey
): number {
  const cardEls = Array.from(
    scrollEl.querySelectorAll<HTMLElement>("[data-kanban-card-id]")
  );
  if (cardEls.length === 0) return 0;

  const rects = cardEls.map((el) => el.getBoundingClientRect());
  const isMultiColumnGrid =
    rects.length >= 2 && Math.abs(rects[0].top - rects[1].top) < 24;

  const prevIdx =
    prevSlot && prevSlot.stageKey === stageKey ? prevSlot.insertIndex : null;
  const HYSTERESIS_PX = 10;

  if (!isMultiColumnGrid) {
    for (let i = 0; i < rects.length; i++) {
      const r = rects[i];
      const midY = r.top + r.height / 2;
      const threshold =
        prevIdx === i
          ? midY + HYSTERESIS_PX
          : prevIdx === i + 1
          ? midY - HYSTERESIS_PX
          : midY;
      if (clientY < threshold) {
        return i;
      }
    }
    return colOrdersLen;
  }

  for (let i = 0; i < rects.length; i++) {
    const r = rects[i];
    if (clientY < r.top - 6) return i;
    if (clientY <= r.bottom + 6) {
      const midX = r.left + r.width / 2;
      if (clientX < midX) return i;
      if (clientX <= r.right + 12) return i + 1;
    }
  }
  return colOrdersLen;
}

function toPrintableData(order: SanitizedProductionOrder): PrintableOrderData {
  const addr = order.delivery_address || {};
  const exec = addr.executionOrder || {};
  return {
    $id: order.$id,
    order_number: order.order_number,
    status: order.status,
    customer_name: scrubFactorySensitiveText(order.customer_name) || "Cliente",
    $createdAt: order.$createdAt,
    items: order.items as any,
    address: {
      cep: addr.cep,
      street: addr.street,
      number: addr.number,
      complement: addr.complement ? scrubFactorySensitiveText(addr.complement) : undefined,
      neighborhood: addr.neighborhood,
      city: addr.city,
      state: addr.state,
      customerNotes: addr.customerNotes ? scrubFactorySensitiveText(addr.customerNotes) : null,
      executionOrder: exec as any,
    },
    shipping: order.shipping_method,
    sheets: order.manufacturing_sheets,
  };
}

export function ProductionKanbanBoard({
  orders: rawOrders,
  columns,
  teamMembers = [],
  operatorDefaultName,
  userKey = "default",
  userCollapsedColumns,
  onOpenUsersModal,
  boardTitle = "Linha de Produção — Marcenaria CNC",
  lastSyncTimeStr = "",
  isOnline = true,
  isRefreshing = false,
  onRefresh,
  cleanTopMode = false,
  onToggleCleanTopMode,
  isNativeFullscreen = false,
  onToggleNativeFullscreen,
  onEnterNativeFullscreen,
  onExitNativeFullscreen,
  canNativeFullscreen = true,
  theme = "dark",
  onToggleTheme,
  includeDelivered,
  deliveredCount,
  onToggleIncludeDelivered,
  onMoveStage,
  onSaveMetadata,
  onQuickEditItemSpecs,
  onUploadCutFiles,
  onRemoveCutFile,
  cutFileLibrary = [],
  onUploadCutFilesToLibrary,
  onAttachLibraryCutFile,
  onUpdateCutFileLibraryItem,
  onDeleteCutFileLibraryItem,
  onTimerAction,
  onUpdateAssignees,
  onSaveTeamMembers,
  onColumnsChange,
  onDeleteColumn,
  onToggleColumnCollapsed,
  isSyncingOdoo = false,
  onSyncOdoo,
  onReorderColumn,
  onCreateCard,
}: ProductionKanbanBoardProps) {
  const activeColumns = useMemo<ProductionStageColumnDef[]>(
    () => filterFactoryVisibleColumns(columns),
    [columns]
  );

  const orders = useMemo<SanitizedProductionOrder[]>(
    () =>
      rawOrders.filter(
        (o) =>
          !isFactoryHiddenStage(o.production_stage) &&
          !isFactoryHiddenStage(o.delivery_address?.executionOrder?.productionStage)
      ),
    [rawOrders]
  );

  const [searchQuery, setSearchQuery] = useState("");
  const [onlyMultiUnit, setOnlyMultiUnit] = useState(false);
  const [onlyAlerts, setOnlyAlerts] = useState(false);
  const [onlyTodayFocus, setOnlyTodayFocus] = useState(false);
  const [cardStatusFilter, setCardStatusFilter] = useState<string>("all");
  const [colorFilter, setColorFilter] = useState("all");
  const [memberFilter, setMemberFilter] = useState("all");
  const [mobileToolsOpen, setMobileToolsOpen] = useState(false);
  const [statusModalOrderId, setStatusModalOrderId] = useState<string | null>(null);

  const activeFiltersCount =
    (colorFilter !== "all" ? 1 : 0) +
    (memberFilter !== "all" ? 1 : 0) +
    (cardStatusFilter !== "all" ? 1 : 0) +
    (onlyTodayFocus ? 1 : 0) +
    (onlyMultiUnit ? 1 : 0) +
    (onlyAlerts ? 1 : 0) +
    (includeDelivered ? 1 : 0);
  const [compactMode, setCompactMode] = useState(true);
  const [columnCompactOverrides, setColumnCompactOverrides] = useState<Record<string, boolean>>({});
  const [cardCompactOverrides, setCardCompactOverrides] = useState<Record<string, boolean>>({});
  const [tvMode, setTvMode] = useState(true);
  const [tvHideEmpty, setTvHideEmpty] = useState(false);
  const [tvMacro, setTvMacro] = useState(true);
  const [tvMenuOpen, setTvMenuOpen] = useState(false);
  const [tvExpandedOverrides, setTvExpandedOverrides] = useState<Record<string, boolean>>({});
  const [clockStr, setClockStr] = useState("");
  const tvMenuRef = useRef<HTMLDivElement | null>(null);
  const tvEnteredFullscreenRef = useRef(false);
  const userCollapsedStorageKey = `${COLLAPSED_COLS_STORAGE_PREFIX}${userKey || "default"}`;

  const [collapsedColumns, setCollapsedColumns] = useState<Record<string, boolean>>(() => {
    const initial: Record<string, boolean> = { ...(userCollapsedColumns || {}) };
    if (Object.keys(initial).length === 0 && typeof window !== "undefined") {
      try {
        const raw = localStorage.getItem(userCollapsedStorageKey);
        if (raw) {
          const parsed = JSON.parse(raw);
          if (parsed && typeof parsed === "object") {
            Object.assign(initial, parsed);
          }
        }
      } catch {}
    }
    return initial;
  });
  const collapsedColumnsRef = useRef<Record<string, boolean>>(collapsedColumns);
  collapsedColumnsRef.current = collapsedColumns;
  const lastLocalCollapseAtRef = useRef<number>(0);
  const lastHydratedUserKeyRef = useRef<string>(userKey);
  const [mobileActiveStage, setMobileActiveStage] = useState<ProductionStageKey>("pre_production");
  const [columnSortBy, setColumnSortBy] = useState<
    Record<string, "odoo_order" | "today_first" | "fifo" | "newest" | "urgent_first">
  >({});

  const [draggedOrderId, setDraggedOrderId] = useState<string | null>(null);
  const draggedOrderIdRef = useRef<string | null>(null);
  const [dragOverStage, setDragOverStage] = useState<ProductionStageKey | null>(null);
  const dragOverStageRef = useRef<ProductionStageKey | null>(null);
  const [dropSlot, setDropSlot] = useState<{
    stageKey: ProductionStageKey;
    insertIndex: number;
  } | null>(null);
  const dropSlotRef = useRef<{
    stageKey: ProductionStageKey;
    insertIndex: number;
  } | null>(null);
  const [draggingColumnKey, setDraggingColumnKey] = useState<string | null>(null);
  const draggingColumnKeyRef = useRef<string | null>(null);
  const [columnDropSide, setColumnDropSide] = useState<{
    targetKey: string;
    side: "before" | "after";
  } | null>(null);
  const boardViewportRef = useRef<HTMLDivElement | null>(null);
  const columnWrapperRefs = useRef<Record<string, HTMLDivElement | null>>({});
  const stageTabRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const syncTabsRafRef = useRef<number | null>(null);
  const didInitialMobileAlignRef = useRef(false);

  type TouchDragSession = {
    order: SanitizedProductionOrder;
    clientX: number;
    clientY: number;
    offsetX: number;
    offsetY: number;
    ghostWidth: number;
    cabinetTitle: string;
    customerName: string;
    units: number;
    thumbnailUrl: string;
  };
  const [touchDragOrder, setTouchDragOrder] = useState<SanitizedProductionOrder | null>(null);
  const touchDragRef = useRef<TouchDragSession | null>(null);
  const ghostOverlayRef = useRef<HTMLDivElement | null>(null);
  const [quickDropHoverStage, setQuickDropHoverStage] = useState<ProductionStageKey | null>(null);
  const quickDropHoverStageRef = useRef<ProductionStageKey | null>(null);
  const [touchMoveNotice, setTouchMoveNotice] = useState<string | null>(null);

  const [celebratingId, setCelebratingId] = useState<string | null>(null);

  const [activeModalOrderId, setActiveModalOrderId] = useState<string | null>(null);
  const [quickEditState, setQuickEditState] = useState<{
    orderId: string;
    tab: QuickSpecTab;
  } | null>(null);
  const [printingOrderId, setPrintingOrderId] = useState<string | null>(null);
  const [zoomPhoto, setZoomPhoto] = useState<{ url: string; title: string } | null>(null);
  const [showAnalyticsModal, setShowAnalyticsModal] = useState(false);
  const [showLogsModal, setShowLogsModal] = useState(false);
  const [showTeamManager, setShowTeamManager] = useState(false);
  const [showListManager, setShowListManager] = useState(false);
  const [listManagerFocusKey, setListManagerFocusKey] = useState<string | null>(null);
  const [createCardInitialStage, setCreateCardInitialStage] =
    useState<ProductionStageKey | null>(null);
  const [forecastEditOrderId, setForecastEditOrderId] = useState<string | null>(null);
  const [customTagsModalState, setCustomTagsModalState] = useState<{
    orderId: string;
    focusTagId?: string | null;
  } | null>(null);
  const [cutLibraryModalState, setCutLibraryModalState] = useState<{
    open: boolean;
    targetOrderId: string | null;
    inspectFileId: string | null;
  }>({ open: false, targetOrderId: null, inspectFileId: null });

  const isFileTransfer = (e: React.DragEvent) =>
    Array.from(e.dataTransfer?.types || []).includes("Files");

  const setDragTargetSynced = (
    nextStage: ProductionStageKey | null,
    nextInsertIdx: number | null
  ) => {
    if (dragOverStageRef.current !== nextStage) {
      dragOverStageRef.current = nextStage;
      setDragOverStage(nextStage);
    }
    if (nextStage === null || nextInsertIdx === null) {
      if (dropSlotRef.current !== null) {
        dropSlotRef.current = null;
        setDropSlot(null);
      }
      return;
    }
    const prev = dropSlotRef.current;
    if (!prev || prev.stageKey !== nextStage || prev.insertIndex !== nextInsertIdx) {
      const next = { stageKey: nextStage, insertIndex: nextInsertIdx };
      dropSlotRef.current = next;
      setDropSlot(next);
    }
  };

  const clearAllDragStates = () => {
    draggedOrderIdRef.current = null;
    draggingColumnKeyRef.current = null;
    dragOverStageRef.current = null;
    dropSlotRef.current = null;
    touchDragRef.current = null;
    quickDropHoverStageRef.current = null;
    setDraggedOrderId(null);
    setDragOverStage(null);
    setDropSlot(null);
    setDraggingColumnKey(null);
    setColumnDropSide(null);
    setTouchDragOrder(null);
    setQuickDropHoverStage(null);
  };

  const workshopIntel = useMemo(
    () => computeWorkshopForecastAndTeamIntel(orders, activeColumns, teamMembers),
    [orders, activeColumns, teamMembers]
  );

  const cutFileSuggestionsByOrderId = useMemo<Record<string, CardCutFileSmartSuggestion>>(() => {
    const map: Record<string, CardCutFileSmartSuggestion> = {};
    for (const ord of orders) {
      map[ord.$id] = computeCardCutFileSmartSuggestion(ord, orders, cutFileLibrary);
    }
    return map;
  }, [orders, cutFileLibrary]);

  useEffect(() => {
    try {
      const savedHide = localStorage.getItem(TV_HIDE_EMPTY_KEY);
      if (savedHide === "0" || savedHide === "1") setTvHideEmpty(savedHide === "1");
      const savedMacro = localStorage.getItem(TV_MACRO_KEY);
      if (savedMacro === "0" || savedMacro === "1") setTvMacro(savedMacro === "1");
    } catch {}
  }, []);

  // Sincroniza exclusivamente as dobras salvas para o login atual (`userKey`), sem nunca reverter clique local recente
  useEffect(() => {
    const userSwitched = lastHydratedUserKeyRef.current !== userKey;
    if (userSwitched) {
      lastHydratedUserKeyRef.current = userKey;
      lastLocalCollapseAtRef.current = 0;
    } else if (Date.now() - lastLocalCollapseAtRef.current < 20_000) {
      // Protege ação local recente contra qualquer atualização tardia de props
      return;
    }

    let resolved: Record<string, boolean> = {};
    if (userCollapsedColumns && Object.keys(userCollapsedColumns).length > 0) {
      resolved = { ...userCollapsedColumns };
    } else if (typeof window !== "undefined") {
      try {
        const raw = localStorage.getItem(userCollapsedStorageKey);
        if (raw) {
          const parsed = JSON.parse(raw);
          if (parsed && typeof parsed === "object") resolved = parsed;
        }
      } catch {}
    }

    const prevMap = collapsedColumnsRef.current;
    const allKeys = new Set([...Object.keys(prevMap), ...Object.keys(resolved)]);
    let changed = false;
    for (const k of allKeys) {
      if (Boolean(prevMap[k]) !== Boolean(resolved[k])) {
        changed = true;
        break;
      }
    }
    if (!changed && !userSwitched) return;

    collapsedColumnsRef.current = resolved;
    setCollapsedColumns(resolved);
    try {
      localStorage.setItem(userCollapsedStorageKey, JSON.stringify(resolved));
    } catch {}
  }, [userKey, userCollapsedColumns, userCollapsedStorageKey]);

  const setColumnCollapsedPersisted = (colKey: string, nextCollapsed: boolean) => {
    lastLocalCollapseAtRef.current = Date.now();
    const nextMap = { ...collapsedColumnsRef.current, [colKey]: nextCollapsed };
    collapsedColumnsRef.current = nextMap;
    setCollapsedColumns(nextMap);
    try {
      localStorage.setItem(userCollapsedStorageKey, JSON.stringify(nextMap));
    } catch {}
    if (onToggleColumnCollapsed) {
      void onToggleColumnCollapsed(colKey, nextCollapsed, nextMap);
    }
  };

  useEffect(() => {
    if (!tvMode && !cleanTopMode) return;
    const updateClock = () => {
      setClockStr(
        new Date().toLocaleTimeString("pt-BR", {
          hour: "2-digit",
          minute: "2-digit",
        })
      );
    };
    updateClock();
    const t = setInterval(updateClock, 15000);
    return () => clearInterval(t);
  }, [tvMode, cleanTopMode]);

  const enterTvMode = async () => {
    setTvMode(true);
    setTvMenuOpen(false);
    if (canNativeFullscreen && typeof document !== "undefined" && !document.fullscreenElement) {
      try {
        if (onEnterNativeFullscreen) {
          await onEnterNativeFullscreen();
        } else if (document.documentElement?.requestFullscreen) {
          await document.documentElement.requestFullscreen();
        }
        if (document.fullscreenElement) {
          tvEnteredFullscreenRef.current = true;
        }
      } catch {}
    }
  };

  const exitTvMode = async () => {
    tvEnteredFullscreenRef.current = false;
    setTvMode(false);
    setTvMenuOpen(false);
    if (typeof document !== "undefined" && document.fullscreenElement) {
      try {
        if (onExitNativeFullscreen) {
          await onExitNativeFullscreen();
        } else {
          await document.exitFullscreen();
        }
      } catch {}
    }
  };

  useEffect(() => {
    if (!tvMenuOpen) return;
    const handleOutsideClick = (e: MouseEvent) => {
      if (tvMenuRef.current && !tvMenuRef.current.contains(e.target as Node)) {
        setTvMenuOpen(false);
      }
    };
    document.addEventListener("mousedown", handleOutsideClick);
    return () => document.removeEventListener("mousedown", handleOutsideClick);
  }, [tvMenuOpen]);

  useEffect(() => {
    if (!tvMode) {
      tvEnteredFullscreenRef.current = false;
      return;
    }
    const handleFsChange = () => {
      if (!document.fullscreenElement && tvEnteredFullscreenRef.current) {
        tvEnteredFullscreenRef.current = false;
        setTvMode(false);
        setTvMenuOpen(false);
      }
    };
    document.addEventListener("fullscreenchange", handleFsChange);
    return () => document.removeEventListener("fullscreenchange", handleFsChange);
  }, [tvMode]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const targetTag = (e.target as HTMLElement | null)?.tagName?.toLowerCase();
      const isTyping = targetTag === "input" || targetTag === "textarea" || targetTag === "select";

      if (e.key === "F11" && !isTyping) {
        if (
          zoomPhoto ||
          activeModalOrderId ||
          printingOrderId ||
          quickEditState ||
          statusModalOrderId ||
          forecastEditOrderId ||
          customTagsModalState ||
          cutLibraryModalState.open
        ) {
          return;
        }
        e.preventDefault();
        if (tvMode) void exitTvMode();
        else void enterTvMode();
        return;
      }

      if (!tvMode || e.key !== "Escape") return;
      if (tvMenuOpen) {
        setTvMenuOpen(false);
        return;
      }
      if (zoomPhoto || activeModalOrderId || printingOrderId || quickEditState) return;
      void exitTvMode();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  });

  const toggleTvHideEmpty = () => {
    setTvHideEmpty((prev) => {
      const next = !prev;
      setTvExpandedOverrides({});
      try {
        localStorage.setItem(TV_HIDE_EMPTY_KEY, next ? "1" : "0");
      } catch {}
      return next;
    });
  };

  const toggleTvMacro = () => {
    setTvMacro((prev) => {
      const next = !prev;
      try {
        localStorage.setItem(TV_MACRO_KEY, next ? "1" : "0");
      } catch {}
      return next;
    });
  };

  const availableColors = useMemo(() => {
    const set = new Set<string>();
    orders.forEach((o) => {
      const sum = extractProductionCardSummary(o);
      sum.itemsSummary.forEach((it) => {
        if (it.color.label) set.add(it.color.label);
      });
    });
    return Array.from(set);
  }, [orders]);

  const filteredOrders = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return orders.filter((ord) => {
      const sum = extractProductionCardSummary(ord);
      const opSt = extractOrderCardOperationalStatus(ord);
      if (onlyTodayFocus && !opSt.statusDef?.isTodayFocus) return false;
      if (cardStatusFilter !== "all") {
        if (cardStatusFilter === "any_status") {
          if (!opSt.statusDef && !opSt.statusNote) return false;
        } else if (cardStatusFilter === "no_status") {
          if (opSt.statusDef || opSt.statusNote) return false;
        } else if (opSt.statusId !== cardStatusFilter) {
          return false;
        }
      }
      if (onlyMultiUnit && !sum.isMultiUnit) return false;
      if (onlyAlerts && !sum.hasAnyAlert) return false;
      if (colorFilter !== "all") {
        if (!sum.itemsSummary.some((it) => it.color.label === colorFilter)) return false;
      }
      if (memberFilter !== "all") {
        const assignees = sanitizeCardAssignees(ord.delivery_address?.executionOrder?.assignedMembers);
        if (memberFilter === "unassigned") {
          if (assignees.length > 0) return false;
        } else if (!assignees.some((a) => a.memberId === memberFilter)) {
          return false;
        }
      }
      if (q) {
        const haystack = [
          ord.order_number,
          ord.customer_name,
          ord.delivery_address?.city,
          ord.shipping_method?.name,
          opSt.statusDef?.label,
          opSt.statusNote,
          ...sum.itemsSummary.flatMap((it) => [
            it.cabinetName,
            it.color.label,
            it.monitorLabel,
            it.printerLabel,
            it.itemNote,
          ]),
          ...sum.customTags.map((t) => t.label),
          ...sum.odooTags,
          sum.odooTaskId ? `#${sum.odooTaskId} ${sum.odooTaskId}` : "",
          sum.odooDescriptionSnippet,
          sum.customerNotes,
        ]
          .filter(Boolean)
          .join(" ")
          .toLowerCase();
        if (!haystack.includes(q)) return false;
      }
      return true;
    });
  }, [
    orders,
    searchQuery,
    onlyTodayFocus,
    cardStatusFilter,
    onlyMultiUnit,
    onlyAlerts,
    colorFilter,
    memberFilter,
  ]);

  const kpis = useMemo(() => {
    let totalUnits = 0;
    let cuttingUnits = 0;
    let pickupReadyCount = 0;
    let alertCount = 0;
    for (const o of filteredOrders) {
      const s = extractProductionCardSummary(o);
      totalUnits += s.totalUnits;
      if (o.production_stage === "in_production" || o.production_stage === "pre_production") {
        cuttingUnits += s.totalUnits;
      }
      if (o.production_stage === "ready_pickup" || o.production_stage === "ready_collection") {
        pickupReadyCount += 1;
      }
      if (s.hasAnyAlert) alertCount += 1;
    }

    let todayFocusCount = 0;
    let todayFocusUnits = 0;
    for (const o of orders) {
      const opSt = extractOrderCardOperationalStatus(o);
      if (opSt.statusDef?.isTodayFocus) {
        todayFocusCount += 1;
        todayFocusUnits += extractProductionCardSummary(o).totalUnits;
      }
    }

    return {
      totalCards: filteredOrders.length,
      totalUnits,
      cuttingUnits,
      pickupReadyCount,
      alertCount,
      todayFocusCount,
      todayFocusUnits,
    };
  }, [filteredOrders, orders]);

  const handleMove = async (orderId: string, targetStage: ProductionStageKey) => {
    const target = orders.find((o) => o.$id === orderId);
    clearAllDragStates();
    if (!target || target.production_stage === targetStage) return;

    if (["ready_collection", "ready_pickup", "dispatched"].includes(targetStage)) {
      setCelebratingId(orderId);
      setTimeout(() => setCelebratingId(null), 1600);
    }

    // Sempre que entra em qualquer lista, entra obrigatoriamente como o ÚLTIMO da lista (preservando o topo) em chamada atômica única (~250ms)
    const { nextBottomSortOrder } = getOrderedStageOrderIds(
      orders,
      targetStage,
      orderId
    );

    setColumnSortBy((prev) => {
      const cur = prev[targetStage];
      if (!cur || cur === "today_first" || cur === "odoo_order") return prev;
      return { ...prev, [targetStage]: "today_first" };
    });
    await onMoveStage(orderId, targetStage, nextBottomSortOrder);
  };

  const activeModalOrder = useMemo(
    () => orders.find((o) => o.$id === activeModalOrderId) || null,
    [orders, activeModalOrderId]
  );

  const printingOrder = useMemo(
    () => orders.find((o) => o.$id === printingOrderId) || null,
    [orders, printingOrderId]
  );

  const quickEditOrder = useMemo(
    () => (quickEditState ? orders.find((o) => o.$id === quickEditState.orderId) || null : null),
    [orders, quickEditState]
  );

  const effectiveMobileStage = useMemo(() => {
    if (activeColumns.some((c) => c.key === mobileActiveStage)) return mobileActiveStage;
    return activeColumns[0]?.key || "pre_production";
  }, [activeColumns, mobileActiveStage]);

  const effectiveMobileStageRef = useRef<ProductionStageKey>(effectiveMobileStage);
  effectiveMobileStageRef.current = effectiveMobileStage;

  const stageCountsMap = useMemo(() => {
    const map: Record<string, number> = {};
    activeColumns.forEach((col) => {
      map[col.key] = 0;
    });
    orders.forEach((o) => {
      map[o.production_stage] = (map[o.production_stage] || 0) + 1;
    });
    return map;
  }, [orders, activeColumns]);

  const handleQuickMoveColumn = async (colKey: string, delta: -1 | 1) => {
    if (!onColumnsChange) return;
    const idx = activeColumns.findIndex((c) => c.key === colKey);
    const nextIdx = idx + delta;
    if (idx < 0 || nextIdx < 0 || nextIdx >= activeColumns.length) return;
    const cloned = [...activeColumns];
    const [moved] = cloned.splice(idx, 1);
    cloned.splice(nextIdx, 0, moved);
    await onColumnsChange(cloned, boardTitle);
  };

  const handleReorderColumnToTarget = async (
    sourceKey: string,
    targetKey: string,
    side: "before" | "after" = "before"
  ) => {
    if (!onColumnsChange || !sourceKey || sourceKey === targetKey) return;
    const fromIdx = activeColumns.findIndex((c) => c.key === sourceKey);
    const rawToIdx = activeColumns.findIndex((c) => c.key === targetKey);
    if (fromIdx < 0 || rawToIdx < 0) return;
    const insertAt = side === "after" ? rawToIdx + 1 : rawToIdx;
    const cloned = [...activeColumns];
    const [moved] = cloned.splice(fromIdx, 1);
    const adj = fromIdx < insertAt ? insertAt - 1 : insertAt;
    const nextIdx = Math.max(0, Math.min(cloned.length, adj));
    if (nextIdx === fromIdx) return;
    cloned.splice(nextIdx, 0, moved);
    await onColumnsChange(cloned, boardTitle);
  };

  const columnsWithData = useMemo(() => {
    return activeColumns.map((stageCol) => {
      const sortMode = columnSortBy[stageCol.key] || "today_first";

      const colOrders = filteredOrders
        .filter((o) => o.production_stage === stageCol.key)
        .sort((a, b) => {
          const aTime = new Date(resolveOrderEntryDateIso(a)).getTime();
          const bTime = new Date(resolveOrderEntryDateIso(b)).getTime();
          if (sortMode === "odoo_order") {
            return compareOrdersByQueueRank(a, b);
          }
          if (sortMode === "today_first") {
            const aOp = extractOrderCardOperationalStatus(a);
            const bOp = extractOrderCardOperationalStatus(b);
            const aRank = aOp.statusDef ? aOp.statusDef.sortRank : 50;
            const bRank = bOp.statusDef ? bOp.statusDef.sortRank : 50;
            if (aRank !== bRank) return aRank - bRank;
            return compareOrdersByQueueRank(a, b);
          }
          if (sortMode === "fifo") {
            return aTime - bTime;
          }
          if (sortMode === "urgent_first") {
            const aUrg = extractProductionCardSummary(a).hasAnyAlert ? 1 : 0;
            const bUrg = extractProductionCardSummary(b).hasAnyAlert ? 1 : 0;
            if (bUrg !== aUrg) return bUrg - aUrg;
          }
          return bTime - aTime;
        });

      const totalColUnits = colOrders.reduce(
        (acc, o) => acc + extractProductionCardSummary(o).totalUnits,
        0
      );
      return { stageCol, sortMode, colOrders, totalColUnits };
    });
  }, [activeColumns, filteredOrders, columnSortBy]);

  const columnsWithDataRef = useRef(columnsWithData);
  columnsWithDataRef.current = columnsWithData;

  useEffect(() => {
    if (didInitialMobileAlignRef.current || typeof window === "undefined") return;
    if (window.innerWidth >= 768) {
      didInitialMobileAlignRef.current = true;
      return;
    }
    const vp = boardViewportRef.current;
    const colEl = columnWrapperRefs.current[effectiveMobileStage];
    if (vp && colEl) {
      didInitialMobileAlignRef.current = true;
      vp.scrollLeft = Math.max(0, colEl.offsetLeft - 8);
      stageTabRefs.current[effectiveMobileStage]?.scrollIntoView({
        inline: "center",
        block: "nearest",
      });
    }
  }, [effectiveMobileStage, columnsWithData.length]);

  const commitOrderDropToStage = async (
    sourceOrderId: string,
    stageKey: ProductionStageKey,
    resolvedInsertIdx: number
  ) => {
    if (!sourceOrderId) return;
    const sourceOrder = orders.find((o) => o.$id === sourceOrderId);
    if (!sourceOrder) return;

    // Regra estrita: sempre que mover para OUTRA lista, entra obrigatoriamente como o último (embaixo), sem mexer no topo
    if (sourceOrder.production_stage !== stageKey) {
      await handleMove(sourceOrderId, stageKey);
      return;
    }

    // Dentro da MESMA lista, permite reposicionar livremente (inclusive colocar prioridade no topo)
    const colData = columnsWithDataRef.current.find((c) => c.stageCol.key === stageKey);
    const colOrders = colData?.colOrders || [];
    const currentIds = colOrders.map((o) => o.$id);
    const sourceIdxInCol = currentIds.indexOf(sourceOrderId);
    const withoutSource = currentIds.filter((id) => id !== sourceOrderId);
    const adjustedIndex =
      sourceIdxInCol >= 0 && sourceIdxInCol < resolvedInsertIdx
        ? resolvedInsertIdx - 1
        : resolvedInsertIdx;
    const targetIdx = Math.max(0, Math.min(withoutSource.length, adjustedIndex));
    if (sourceIdxInCol === targetIdx) {
      return;
    }
    withoutSource.splice(targetIdx, 0, sourceOrderId);

    const visibleSet = new Set(withoutSource);
    const hiddenSameStageIds = getOrderedStageOrderIds(orders, stageKey).ids.filter(
      (id) => !visibleSet.has(id)
    );
    const fullOrderedIds = [...withoutSource, ...hiddenSameStageIds];

    // Se o usuário arrastou manualmente acima/abaixo de um card com faixa de status diferente, muda para ordem manual da fila ("odoo_order")
    const movedOpRank = extractOrderCardOperationalStatus(sourceOrder).statusDef?.sortRank ?? 50;
    const neighborBefore = targetIdx > 0 ? colOrders.find((o) => o.$id === withoutSource[targetIdx - 1]) : null;
    const neighborAfter =
      targetIdx < withoutSource.length - 1
        ? colOrders.find((o) => o.$id === withoutSource[targetIdx + 1])
        : null;
    const beforeRank = neighborBefore
      ? extractOrderCardOperationalStatus(neighborBefore).statusDef?.sortRank ?? 50
      : null;
    const afterRank = neighborAfter
      ? extractOrderCardOperationalStatus(neighborAfter).statusDef?.sortRank ?? 50
      : null;
    const crossesStatusRank =
      (beforeRank !== null && movedOpRank < beforeRank) ||
      (afterRank !== null && movedOpRank > afterRank);

    setColumnSortBy((prev) => {
      const cur = prev[stageKey];
      if (crossesStatusRank && (!cur || cur === "today_first")) {
        return { ...prev, [stageKey]: "odoo_order" };
      }
      if (!cur || cur === "today_first" || cur === "odoo_order") return prev;
      return { ...prev, [stageKey]: "odoo_order" };
    });

    if (onReorderColumn) {
      await onReorderColumn(stageKey, fullOrderedIds);
    }
  };

  const commitOrderDropRef = useRef(commitOrderDropToStage);
  commitOrderDropRef.current = commitOrderDropToStage;
  const handleMoveRef = useRef(handleMove);
  handleMoveRef.current = handleMove;

  const handleCardTouchDragStart = (
    order: SanitizedProductionOrder,
    clientX: number,
    clientY: number,
    cardEl: HTMLDivElement | null,
    mode: "grip" | "longpress"
  ) => {
    if (draggingColumnKeyRef.current || touchDragRef.current) return;
    const rect = cardEl?.getBoundingClientRect();
    const ghostWidth = Math.min(rect?.width || 276, 286);
    const offsetX = rect
      ? Math.max(20, Math.min(ghostWidth - 20, clientX - rect.left))
      : Math.round(ghostWidth / 2);
    const offsetY = rect ? Math.max(16, Math.min(58, clientY - rect.top)) : 26;
    const summary = extractProductionCardSummary(order);
    const firstIt = summary.itemsSummary[0];

    touchDragRef.current = {
      order,
      clientX,
      clientY,
      offsetX,
      offsetY,
      ghostWidth,
      cabinetTitle: firstIt?.cabinetName || "Gabinete CNC",
      customerName: order.customer_name || "Cliente",
      units: summary.totalUnits,
      thumbnailUrl: summary.primaryImageUrl,
    };

    draggedOrderIdRef.current = order.$id;
    setDraggedOrderId(order.$id);
    setTouchDragOrder(order);

    try {
      if (typeof navigator !== "undefined" && typeof navigator.vibrate === "function") {
        navigator.vibrate(mode === "grip" ? 14 : 20);
      }
    } catch {}
  };

  useEffect(() => {
    if (!touchDragOrder) return;

    const applyGhostTransform = (session: TouchDragSession) => {
      const ghost = ghostOverlayRef.current;
      if (!ghost) return;
      const x = session.clientX - session.offsetX;
      const y = session.clientY - session.offsetY;
      ghost.style.transform = `translate3d(${x}px, ${y}px, 0) scale(1.02) rotate(0.7deg)`;
    };

    const updateTargetFromPointer = (clientX: number, clientY: number) => {
      // 1. Verifica barra rápida fixa no rodapé ("Soltar na lista")
      const quickPills = document.querySelectorAll<HTMLElement>("[data-quick-drop-stage]");
      let hoveredQuickStage: ProductionStageKey | null = null;
      quickPills.forEach((pill) => {
        if (hoveredQuickStage) return;
        const r = pill.getBoundingClientRect();
        if (
          clientX >= r.left - 3 &&
          clientX <= r.right + 3 &&
          clientY >= r.top - 6 &&
          clientY <= r.bottom + 6
        ) {
          hoveredQuickStage = pill.getAttribute("data-quick-drop-stage") as ProductionStageKey;
        }
      });

      if (hoveredQuickStage) {
        if (quickDropHoverStageRef.current !== hoveredQuickStage) {
          quickDropHoverStageRef.current = hoveredQuickStage;
          setQuickDropHoverStage(hoveredQuickStage);
        }
        const qLen =
          columnsWithDataRef.current.find((c) => c.stageCol.key === hoveredQuickStage)?.colOrders
            .length || 0;
        setDragTargetSynced(hoveredQuickStage, qLen);
        return;
      }

      if (quickDropHoverStageRef.current !== null) {
        quickDropHoverStageRef.current = null;
        setQuickDropHoverStage(null);
      }

      // 2. Verifica coluna expandida visível no viewport
      const cols = document.querySelectorAll<HTMLElement>("[data-kanban-col-stage]");
      let matchedStage: ProductionStageKey | null = null;
      let matchedScrollEl: HTMLElement | null = null;

      cols.forEach((colEl) => {
        if (matchedStage) return;
        const r = colEl.getBoundingClientRect();
        if (
          clientX >= r.left - 6 &&
          clientX <= r.right + 6 &&
          clientY >= r.top - 12 &&
          clientY <= r.bottom + 20
        ) {
          const sk = colEl.getAttribute("data-kanban-col-stage") as ProductionStageKey;
          matchedStage = sk;
          matchedScrollEl = colEl.querySelector<HTMLElement>("[data-kanban-stage-scroll]");
        }
      });

      if (matchedStage) {
        const colData = columnsWithDataRef.current.find(
          (c) => c.stageCol.key === matchedStage
        );
        const colLen = colData?.colOrders.length || 0;
        const isSameStageTouchDrag =
          touchDragRef.current?.order.production_stage === matchedStage;
        const nextIdx =
          isSameStageTouchDrag && matchedScrollEl
            ? resolveDropInsertIndexFromPointer(
                matchedScrollEl,
                clientX,
                clientY,
                colLen,
                dropSlotRef.current,
                matchedStage
              )
            : colLen;
        setDragTargetSynced(matchedStage, nextIdx);
        return;
      }

      // 3. Verifica coluna dobrada (slim rail)
      const slimEls = document.querySelectorAll<HTMLElement>("[data-kanban-slim-stage]");
      let matchedSlim: ProductionStageKey | null = null;
      slimEls.forEach((el) => {
        if (matchedSlim) return;
        const r = el.getBoundingClientRect();
        if (
          clientX >= r.left - 6 &&
          clientX <= r.right + 6 &&
          clientY >= r.top &&
          clientY <= r.bottom
        ) {
          matchedSlim = el.getAttribute("data-kanban-slim-stage") as ProductionStageKey;
        }
      });
      if (matchedSlim) {
        const slimLen =
          columnsWithDataRef.current.find((c) => c.stageCol.key === matchedSlim)?.colOrders
            .length || 0;
        setDragTargetSynced(matchedSlim, slimLen);
      } else {
        setDragTargetSynced(null, null);
      }
    };

    if (touchDragRef.current) {
      applyGhostTransform(touchDragRef.current);
      updateTargetFromPointer(touchDragRef.current.clientX, touchDragRef.current.clientY);
    }

    let rafId = 0;
    const tickAutoScroll = () => {
      const session = touchDragRef.current;
      if (!session) return;

      const vp = boardViewportRef.current;
      let scrolledAny = false;

      if (vp && !quickDropHoverStageRef.current) {
        const vpRect = vp.getBoundingClientRect();
        const edgeMargin = 58;
        const minX = Math.max(vpRect.left, 0);
        const maxX = Math.min(vpRect.right, window.innerWidth);

        if (session.clientX < minX + edgeMargin && vp.scrollLeft > 0) {
          const ratio = Math.min(1, (minX + edgeMargin - session.clientX) / edgeMargin);
          vp.scrollLeft -= Math.max(4, Math.round(ratio * 18));
          scrolledAny = true;
        } else if (
          session.clientX > maxX - edgeMargin &&
          vp.scrollLeft + vp.clientWidth < vp.scrollWidth - 1
        ) {
          const ratio = Math.min(1, (session.clientX - (maxX - edgeMargin)) / edgeMargin);
          vp.scrollLeft += Math.max(4, Math.round(ratio * 18));
          scrolledAny = true;
        }

        const activeStage = dragOverStageRef.current;
        if (activeStage) {
          const activeScrollEl = document.querySelector<HTMLElement>(
            `[data-kanban-stage-scroll="${activeStage}"]`
          );
          if (activeScrollEl) {
            const sr = activeScrollEl.getBoundingClientRect();
            if (session.clientY < sr.top + 48 && activeScrollEl.scrollTop > 0) {
              activeScrollEl.scrollTop -= 9;
              scrolledAny = true;
            } else if (
              session.clientY > sr.bottom - 54 &&
              activeScrollEl.scrollTop + activeScrollEl.clientHeight <
                activeScrollEl.scrollHeight - 1
            ) {
              activeScrollEl.scrollTop += 9;
              scrolledAny = true;
            }
          }
        }
      }

      if (scrolledAny) {
        updateTargetFromPointer(session.clientX, session.clientY);
      }

      rafId = window.requestAnimationFrame(tickAutoScroll);
    };
    rafId = window.requestAnimationFrame(tickAutoScroll);

    const updatePointerPosition = (clientX: number, clientY: number) => {
      const session = touchDragRef.current;
      if (!session) return;
      session.clientX = clientX;
      session.clientY = clientY;
      applyGhostTransform(session);
      updateTargetFromPointer(clientX, clientY);
    };

    const onWindowTouchMove = (ev: TouchEvent) => {
      if (!touchDragRef.current) return;
      if (ev.cancelable) ev.preventDefault();
      const t = ev.touches?.[0];
      if (!t) return;
      updatePointerPosition(t.clientX, t.clientY);
    };

    const onWindowPointerMove = (ev: PointerEvent) => {
      if (!touchDragRef.current) return;
      if (ev.cancelable) ev.preventDefault();
      updatePointerPosition(ev.clientX, ev.clientY);
    };

    const finalizeMobileDrag = async (shouldCommit: boolean) => {
      if (rafId) window.cancelAnimationFrame(rafId);
      const session = touchDragRef.current;
      const quickStage = quickDropHoverStageRef.current;
      const targetSlot = dropSlotRef.current;
      clearAllDragStates();

      if (!shouldCommit || !session) return;

      if (quickStage) {
        const destTitle =
          columnsWithDataRef.current.find((c) => c.stageCol.key === quickStage)?.stageCol
            .shortTitle || quickStage;
        if (session.order.production_stage !== quickStage) {
          setTouchMoveNotice(`Movido para "${destTitle}"`);
          setTimeout(() => setTouchMoveNotice(null), 2300);
        }
        await handleMoveRef.current(session.order.$id, quickStage);
        return;
      }

      if (targetSlot) {
        const destTitle =
          columnsWithDataRef.current.find((c) => c.stageCol.key === targetSlot.stageKey)?.stageCol
            .shortTitle || targetSlot.stageKey;
        if (session.order.production_stage !== targetSlot.stageKey) {
          setTouchMoveNotice(`Movido para "${destTitle}"`);
          setTimeout(() => setTouchMoveNotice(null), 2300);
        }
        await commitOrderDropRef.current(
          session.order.$id,
          targetSlot.stageKey,
          targetSlot.insertIndex
        );
      }
    };

    const onWindowTouchEnd = (ev: TouchEvent) => finalizeMobileDrag(ev.type === "touchend");
    const onWindowPointerEnd = (ev: PointerEvent) => finalizeMobileDrag(ev.type === "pointerup");

    window.addEventListener("touchmove", onWindowTouchMove, { passive: false });
    window.addEventListener("touchend", onWindowTouchEnd);
    window.addEventListener("touchcancel", onWindowTouchEnd);
    window.addEventListener("pointermove", onWindowPointerMove, { passive: false });
    window.addEventListener("pointerup", onWindowPointerEnd);
    window.addEventListener("pointercancel", onWindowPointerEnd);

    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
      window.removeEventListener("touchmove", onWindowTouchMove);
      window.removeEventListener("touchend", onWindowTouchEnd);
      window.removeEventListener("touchcancel", onWindowTouchEnd);
      window.removeEventListener("pointermove", onWindowPointerMove);
      window.removeEventListener("pointerup", onWindowPointerEnd);
      window.removeEventListener("pointercancel", onWindowPointerEnd);
    };
  }, [touchDragOrder]);

  const handleMoveWithinColumn = async (
    stageKey: ProductionStageKey,
    colOrders: SanitizedProductionOrder[],
    orderId: string,
    delta: -1 | 1
  ) => {
    if (!onReorderColumn) return;
    const ids = colOrders.map((o) => o.$id);
    const idx = ids.indexOf(orderId);
    const nextIdx = idx + delta;
    if (idx < 0 || nextIdx < 0 || nextIdx >= ids.length) return;
    const nextIds = [...ids];
    const [item] = nextIds.splice(idx, 1);
    nextIds.splice(nextIdx, 0, item);
    const movedOrd = colOrders[idx];
    const swappedNeighbor = colOrders[nextIdx];
    const movedOpRank = movedOrd
      ? extractOrderCardOperationalStatus(movedOrd).statusDef?.sortRank ?? 50
      : 50;
    const neighborOpRank = swappedNeighbor
      ? extractOrderCardOperationalStatus(swappedNeighbor).statusDef?.sortRank ?? 50
      : 50;
    const crossesStatusRank = movedOpRank !== neighborOpRank;

    setColumnSortBy((prev) => {
      const cur = prev[stageKey];
      if (crossesStatusRank && (!cur || cur === "today_first")) {
        return { ...prev, [stageKey]: "odoo_order" };
      }
      if (!cur || cur === "today_first" || cur === "odoo_order") return prev;
      return { ...prev, [stageKey]: "odoo_order" };
    });
    await onReorderColumn(stageKey, nextIds);
  };

  const handleDropAtSlot = async (
    e: React.DragEvent<HTMLDivElement>,
    stageKey: ProductionStageKey,
    colOrders: SanitizedProductionOrder[],
    explicitInsertIndex?: number
  ) => {
    if (isFileTransfer(e)) return;
    const droppedColKey =
      e.dataTransfer.getData("application/x-production-column") ||
      draggingColumnKeyRef.current ||
      draggingColumnKey;
    if (droppedColKey) return;

    e.preventDefault();
    e.stopPropagation();

    const sourceOrderId =
      e.dataTransfer.getData("application/x-production-order") ||
      e.dataTransfer.getData("text/plain") ||
      draggedOrderIdRef.current ||
      draggedOrderId;

    const resolvedInsertIdx =
      typeof explicitInsertIndex === "number"
        ? explicitInsertIndex
        : dropSlot?.stageKey === stageKey
        ? dropSlot.insertIndex
        : colOrders.length;

    clearAllDragStates();
    if (!sourceOrderId) return;

    await commitOrderDropToStage(sourceOrderId, stageKey, resolvedInsertIdx);
  };

  const expandedColumnsCount = useMemo(() => {
    return columnsWithData.filter(({ stageCol, colOrders }) => {
      const isManuallyCollapsed = Boolean(collapsedColumns[stageCol.key]);
      const isTvEmptyRail =
        tvMode && tvHideEmpty && colOrders.length === 0 && !tvExpandedOverrides[stageCol.key];
      return !isManuallyCollapsed && !isTvEmptyRail;
    }).length;
  }, [columnsWithData, collapsedColumns, tvMode, tvHideEmpty, tvExpandedOverrides]);

  const setGlobalDisplayMode = (nextCompact: boolean) => {
    setCompactMode(nextCompact);
    setColumnCompactOverrides({});
    setCardCompactOverrides({});
  };

  const renderDisplayModeToggle = (size: "sm" | "md" = "md") => (
    <div
      role="group"
      aria-label="Modo de exibição dos cards"
      className="inline-flex items-center p-0.5 rounded-xl bg-slate-950 border border-slate-800 shrink-0"
    >
      <button
        type="button"
        onClick={() => setGlobalDisplayMode(true)}
        className={`${
          size === "sm" ? "min-h-[28px] px-2 text-[11px]" : "min-h-[30px] px-2.5 text-xs"
        } rounded-lg font-extrabold inline-flex items-center gap-1 cursor-pointer transition-all ${
          compactMode
            ? "bg-cyan-600 text-white shadow-xs"
            : "text-slate-300 hover:text-white"
        }`}
        title="Exibir cards resumidos (cabem muito mais cards na lista)"
      >
        <LayoutList className="w-3.5 h-3.5 shrink-0" />
        <span>Resumido</span>
      </button>
      <button
        type="button"
        onClick={() => setGlobalDisplayMode(false)}
        className={`${
          size === "sm" ? "min-h-[28px] px-2 text-[11px]" : "min-h-[30px] px-2.5 text-xs"
        } rounded-lg font-extrabold inline-flex items-center gap-1 cursor-pointer transition-all ${
          !compactMode
            ? "bg-indigo-600 text-white shadow-xs"
            : "text-slate-300 hover:text-white"
        }`}
        title="Exibir cards detalhados (especificações CNC, logística e botões)"
      >
        <LayoutGrid className="w-3.5 h-3.5 shrink-0" />
        <span>Detalhado</span>
      </button>
    </div>
  );

  const scrollToMobileStage = (stageKey: ProductionStageKey) => {
    setMobileActiveStage(stageKey);
    const vp = boardViewportRef.current;
    const colEl = columnWrapperRefs.current[stageKey];
    if (vp && colEl) {
      vp.scrollTo({
        left: Math.max(0, colEl.offsetLeft - 8),
        behavior: "smooth",
      });
    }
  };

  const handleBoardViewportScroll = () => {
    if (typeof window === "undefined" || window.innerWidth >= 768) return;
    if (touchDragRef.current) return;
    if (syncTabsRafRef.current !== null) return;
    syncTabsRafRef.current = window.requestAnimationFrame(() => {
      syncTabsRafRef.current = null;
      const vp = boardViewportRef.current;
      if (!vp) return;
      const vpRect = vp.getBoundingClientRect();
      const vpCenterX = vpRect.left + vpRect.width / 2;
      let bestKey: ProductionStageKey | null = null;
      let bestDist = Infinity;
      for (const { stageCol } of columnsWithDataRef.current) {
        const el = columnWrapperRefs.current[stageCol.key];
        if (!el) continue;
        const r = el.getBoundingClientRect();
        const center = r.left + r.width / 2;
        const dist = Math.abs(center - vpCenterX);
        if (dist < bestDist) {
          bestDist = dist;
          bestKey = stageCol.key;
        }
      }
      if (bestKey && bestKey !== effectiveMobileStageRef.current) {
        setMobileActiveStage(bestKey);
        const tabEl = stageTabRefs.current[bestKey];
        tabEl?.scrollIntoView({ behavior: "smooth", inline: "center", block: "nearest" });
      }
    });
  };

  const renderMobileStageTabs = () => (
    <div className="flex md:hidden items-center gap-1.5 overflow-x-auto no-scrollbar scroll-px-2 pr-2 pt-1.5 mt-1 border-t border-slate-800/70">
      {columnsWithData.map(({ stageCol, colOrders }) => {
        const active = effectiveMobileStage === stageCol.key;
        return (
          <button
            key={stageCol.key}
            ref={(el) => {
              stageTabRefs.current[stageCol.key] = el;
            }}
            type="button"
            onClick={() => scrollToMobileStage(stageCol.key)}
            className={`min-h-[38px] px-3 py-1 rounded-xl text-xs font-extrabold shrink-0 whitespace-nowrap border inline-flex items-center gap-1.5 transition-all cursor-pointer active:scale-95 ${
              active
                ? "bg-cyan-600 text-white border-cyan-400 shadow"
                : "bg-slate-950 text-slate-300 border-slate-800"
            }`}
          >
            <span>{stageCol.shortTitle}</span>
            <span className="px-1.5 py-0.5 rounded-full text-[10px] font-black bg-black/30">
              {colOrders.length}
            </span>
          </button>
        );
      })}
    </div>
  );

  const rootContainerClass = tvMode
    ? `kanban-tv-root fixed inset-0 z-50 h-[100dvh] w-screen overflow-hidden flex flex-col ${
        theme === "light" ? "admin-light bg-slate-100 text-slate-900" : "bg-[#060a12] text-slate-100"
      }`
    : "flex-1 flex flex-col min-h-0 space-y-2";

  const snapBehaviorClass = touchDragOrder ? "snap-none" : "snap-x snap-mandatory md:snap-none";

  const boardColumnsViewportClass = tvMode
    ? `flex-1 min-h-0 flex items-stretch gap-2 px-2 sm:px-2.5 pb-0.5 pt-1 overflow-x-auto overflow-y-hidden ${snapBehaviorClass} kanban-x-scrollbar select-none`
    : `flex-1 min-h-0 flex items-stretch gap-2.5 sm:gap-3 overflow-x-auto overflow-y-hidden ${snapBehaviorClass} scroll-px-2 kanban-x-scrollbar pb-1.5 select-none`;

  return (
    <div className={rootContainerClass}>
      {/* BARRA SUPERIOR: MODO TV | MODO SEM TOPO | MODO NORMAL */}
      {tvMode ? (
        <div
          className={`admin-pwa-header shrink-0 px-2.5 sm:px-3 py-0.5 transition-colors relative z-40 ${
            theme === "light"
              ? "bg-white/95 border-b border-slate-200 shadow-sm"
              : "bg-gradient-to-r from-[#090d16] via-[#0d1e2b] to-[#090d16] border-b border-cyan-500/35 shadow-lg"
          }`}
        >
          <div className="flex items-center justify-between gap-2 flex-wrap lg:flex-nowrap">
            {/* Esquerda TV: Status Ao Vivo + Relógio + KPIs interativos */}
            <div className="flex items-center gap-1.5 min-w-0 flex-wrap lg:flex-nowrap">
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-500/20 border border-emerald-400/45 text-[10px] font-black text-emerald-300 shrink-0">
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
                <span>{isOnline ? "AO VIVO" : "OFFLINE"}</span>
              </span>

              <span className="font-black text-white text-xs sm:text-sm truncate max-w-[155px] xl:max-w-[230px]">
                {boardTitle}
              </span>

              {clockStr && (
                <span className="hidden sm:inline-flex items-center gap-1 px-1.5 py-0.5 rounded-lg bg-slate-900/90 border border-slate-700 text-[11px] font-mono font-black text-cyan-300 shrink-0">
                  <Clock className="w-3 h-3" />
                  <span>{clockStr}</span>
                </span>
              )}

              {lastSyncTimeStr && (
                <span className="hidden 2xl:inline text-[10px] font-mono text-slate-300 shrink-0">
                  Sync {lastSyncTimeStr}
                </span>
              )}

              <div className="hidden md:flex items-center gap-1 text-[10px] shrink-0">
                <span className="px-1.5 py-0.5 rounded-lg bg-slate-900/90 border border-slate-700 font-bold text-slate-200">
                  📦 <strong>{kpis.totalCards}</strong> ({kpis.totalUnits} un.)
                </span>
                <span className="px-1.5 py-0.5 rounded-lg bg-blue-950/70 border border-blue-500/40 font-bold text-blue-200">
                  ⚙️ <strong>{kpis.cuttingUnits}</strong>
                </span>
                <button
                  type="button"
                  onClick={() => setOnlyTodayFocus((p) => !p)}
                  className={`px-1.5 py-0.5 rounded-lg border font-black inline-flex items-center gap-1 cursor-pointer transition-all ${
                    onlyTodayFocus
                      ? "bg-emerald-500 text-slate-950 border-emerald-200 shadow"
                      : "bg-emerald-500/20 hover:bg-emerald-500/30 border-emerald-400/50 text-emerald-300"
                  }`}
                  title="Filtrar apenas cards Em Produção Hoje / Cortando"
                >
                  🔥 <strong>{kpis.todayFocusCount}</strong>
                </button>
                {kpis.alertCount > 0 && (
                  <button
                    type="button"
                    onClick={() => setOnlyAlerts((p) => !p)}
                    className={`px-1.5 py-0.5 rounded-lg border font-black cursor-pointer transition-all ${
                      onlyAlerts
                        ? "bg-amber-500 text-slate-950 border-amber-300"
                        : "bg-amber-500/20 border-amber-400/50 text-amber-300"
                    }`}
                    title="Filtrar cards com atenção pendente"
                  >
                    ⚠️ <strong>{kpis.alertCount}</strong>
                  </button>
                )}
              </div>
            </div>

            {/* Direita TV: Barra enxuta em 1 linha com Submenu organizado + Tela Cheia (F11) + Sair TV */}
            <div className="flex items-center gap-1.5 shrink-0 ml-auto">
              {renderDisplayModeToggle("sm")}

              <div className="relative" ref={tvMenuRef}>
                <button
                  type="button"
                  onClick={() => setTvMenuOpen((p) => !p)}
                  className={`min-h-[30px] px-2.5 py-1 rounded-xl text-[11px] font-black border inline-flex items-center gap-1.5 cursor-pointer transition-all ${
                    tvMenuOpen
                      ? "bg-cyan-600 text-white border-cyan-400 shadow"
                      : "bg-slate-900 text-slate-100 border-slate-700 hover:border-cyan-400/60"
                  }`}
                  title="Abrir submenu de exibição da TV, filtros e ferramentas"
                >
                  <Menu className="w-3.5 h-3.5 text-cyan-400" />
                  <span>Menu TV</span>
                  <ChevronDown
                    className={`w-3 h-3 transition-transform ${tvMenuOpen ? "rotate-180" : ""}`}
                  />
                </button>

                {tvMenuOpen && (
                  <div className="absolute right-0 top-full mt-1.5 w-[290px] sm:w-[320px] max-w-[calc(100vw-16px)] rounded-2xl bg-slate-900/95 backdrop-blur-xl border border-cyan-500/45 shadow-2xl p-3 space-y-3 z-[80]">
                    <div className="space-y-1.5">
                      <div className="text-[9px] font-black uppercase tracking-wider text-slate-400 px-1">
                        Exibição &amp; Painel TV
                      </div>
                      <div className="grid grid-cols-2 gap-1.5">
                        <button
                          type="button"
                          onClick={toggleTvHideEmpty}
                          className={`min-h-[34px] px-2.5 py-1.5 rounded-xl text-[11px] font-extrabold border inline-flex items-center gap-1.5 cursor-pointer transition-all ${
                            tvHideEmpty
                              ? "bg-cyan-600 text-white border-cyan-400"
                              : "bg-slate-950 text-slate-300 border-slate-800 hover:text-white"
                          }`}
                        >
                          <LayoutGrid className="w-3.5 h-3.5 shrink-0" />
                          <span className="truncate">
                            {tvHideEmpty ? "Vazias Ocultas" : "Todas Abertas"}
                          </span>
                        </button>

                        <button
                          type="button"
                          onClick={toggleTvMacro}
                          className={`min-h-[34px] px-2.5 py-1.5 rounded-xl text-[11px] font-extrabold border inline-flex items-center gap-1.5 cursor-pointer transition-all ${
                            tvMacro
                              ? "bg-indigo-600 text-white border-indigo-400"
                              : "bg-slate-950 text-slate-300 border-slate-800 hover:text-white"
                          }`}
                        >
                          <Tv className="w-3.5 h-3.5 shrink-0" />
                          <span className="truncate">
                            {tvMacro ? "TV Grande" : "TV Normal"}
                          </span>
                        </button>

                        {onToggleTheme && (
                          <button
                            type="button"
                            onClick={() => {
                              onToggleTheme();
                              setTvMenuOpen(false);
                            }}
                            className="min-h-[34px] px-2.5 py-1.5 rounded-xl bg-slate-950 hover:bg-slate-800 border border-slate-800 text-slate-200 text-[11px] font-extrabold inline-flex items-center gap-1.5 cursor-pointer"
                          >
                            {theme === "light" ? (
                              <>
                                <Moon className="w-3.5 h-3.5 text-indigo-400 shrink-0" />
                                <span>Tema Escuro</span>
                              </>
                            ) : (
                              <>
                                <Sun className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                                <span>Tema Claro</span>
                              </>
                            )}
                          </button>
                        )}

                        {canNativeFullscreen && onToggleNativeFullscreen && (
                          <button
                            type="button"
                            onClick={() => {
                              void onToggleNativeFullscreen();
                              setTvMenuOpen(false);
                            }}
                            className={`min-h-[34px] px-2.5 py-1.5 rounded-xl text-[11px] font-extrabold border inline-flex items-center gap-1.5 cursor-pointer ${
                              isNativeFullscreen
                                ? "bg-amber-500 text-slate-950 border-amber-300"
                                : "bg-slate-950 text-slate-200 border-slate-800 hover:text-white"
                            }`}
                          >
                            {isNativeFullscreen ? (
                              <Minimize className="w-3.5 h-3.5 shrink-0" />
                            ) : (
                              <Maximize className="w-3.5 h-3.5 shrink-0" />
                            )}
                            <span>{isNativeFullscreen ? "Sair F11" : "Tela Cheia F11"}</span>
                          </button>
                        )}
                      </div>
                    </div>

                    <div className="space-y-1.5 pt-2 border-t border-slate-800">
                      <div className="text-[9px] font-black uppercase tracking-wider text-slate-400 px-1">
                        Operação, Relatórios &amp; Cadastros
                      </div>
                      <div className="grid grid-cols-2 gap-1.5">
                        {onCreateCard && (
                          <button
                            type="button"
                            onClick={() => {
                              setCreateCardInitialStage(activeColumns[0]?.key || "design");
                              setTvMenuOpen(false);
                            }}
                            className="min-h-[34px] px-2.5 py-1.5 rounded-xl text-[11px] font-black border bg-emerald-600/20 hover:bg-emerald-600/35 text-emerald-200 border-emerald-400/50 inline-flex items-center gap-1.5 cursor-pointer"
                          >
                            <Plus className="w-3.5 h-3.5 shrink-0" />
                            <span>+ Novo Card</span>
                          </button>
                        )}

                        <button
                          type="button"
                          onClick={() => {
                            setShowAnalyticsModal(true);
                            setTvMenuOpen(false);
                          }}
                          className="min-h-[34px] px-2.5 py-1.5 rounded-xl text-[11px] font-extrabold border bg-slate-950 text-cyan-300 border-cyan-500/40 hover:bg-slate-800 inline-flex items-center gap-1.5 cursor-pointer"
                        >
                          <BarChart3 className="w-3.5 h-3.5 shrink-0" />
                          <span>Analytics</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => {
                            setCutLibraryModalState({
                              open: true,
                              targetOrderId: null,
                              inspectFileId: null,
                            });
                            setTvMenuOpen(false);
                          }}
                          className="min-h-[34px] px-2.5 py-1.5 rounded-xl text-[11px] font-extrabold border bg-slate-950 text-emerald-300 border-emerald-500/40 hover:bg-slate-800 inline-flex items-center gap-1.5 cursor-pointer"
                        >
                          <FolderKanban className="w-3.5 h-3.5 shrink-0" />
                          <span>Cortes ({cutFileLibrary.length})</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => {
                            setShowLogsModal(true);
                            setTvMenuOpen(false);
                          }}
                          className="min-h-[34px] px-2.5 py-1.5 rounded-xl text-[11px] font-extrabold border bg-slate-950 text-amber-300 border-amber-500/40 hover:bg-slate-800 inline-flex items-center gap-1.5 cursor-pointer"
                        >
                          <History className="w-3.5 h-3.5 shrink-0" />
                          <span>Logs</span>
                        </button>

                        {onSaveTeamMembers && (
                          <button
                            type="button"
                            onClick={() => {
                              setShowTeamManager(true);
                              setTvMenuOpen(false);
                            }}
                            className="min-h-[34px] px-2.5 py-1.5 rounded-xl text-[11px] font-extrabold border bg-slate-950 text-emerald-300 border-emerald-500/40 hover:bg-slate-800 inline-flex items-center gap-1.5 cursor-pointer"
                          >
                            <Users className="w-3.5 h-3.5 shrink-0" />
                            <span>
                              Time ({teamMembers.filter((m) => m.active !== false).length})
                            </span>
                          </button>
                        )}

                        {onColumnsChange && (
                          <button
                            type="button"
                            onClick={() => {
                              setListManagerFocusKey(null);
                              setShowListManager(true);
                              setTvMenuOpen(false);
                            }}
                            className="min-h-[34px] px-2.5 py-1.5 rounded-xl text-[11px] font-extrabold border bg-slate-950 text-indigo-300 border-indigo-500/40 hover:bg-slate-800 inline-flex items-center gap-1.5 cursor-pointer"
                          >
                            <Settings2 className="w-3.5 h-3.5 shrink-0" />
                            <span>Listas</span>
                          </button>
                        )}

                        {onSyncOdoo && (
                          <button
                            type="button"
                            disabled={isSyncingOdoo}
                            onClick={() => {
                              onSyncOdoo();
                              setTvMenuOpen(false);
                            }}
                            className="min-h-[34px] px-2.5 py-1.5 rounded-xl text-[11px] font-extrabold border bg-violet-600/20 hover:bg-violet-600/35 text-violet-200 border-violet-500/45 inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60 col-span-2 justify-center"
                          >
                            <RefreshCw
                              className={`w-3.5 h-3.5 ${isSyncingOdoo ? "animate-spin" : ""}`}
                            />
                            <span>{isSyncingOdoo ? "Sincronizando Odoo..." : "Sync Odoo"}</span>
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                )}
              </div>

              {onRefresh && (
                <button
                  type="button"
                  onClick={onRefresh}
                  className="min-h-[30px] px-2 py-1 rounded-xl bg-slate-900 hover:bg-slate-800 border border-slate-700 text-slate-200 inline-flex items-center justify-center cursor-pointer"
                  title="Atualizar agora"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${isRefreshing ? "animate-spin text-cyan-400" : ""}`} />
                </button>
              )}

              {canNativeFullscreen && onToggleNativeFullscreen && (
                <button
                  type="button"
                  onClick={onToggleNativeFullscreen}
                  className={`min-h-[30px] px-2 py-1 rounded-xl text-[11px] font-black border inline-flex items-center gap-1 cursor-pointer transition-all ${
                    isNativeFullscreen
                      ? "bg-amber-500 text-slate-950 border-amber-300"
                      : "bg-slate-900 text-slate-200 border-slate-700 hover:text-white"
                  }`}
                  title={
                    isNativeFullscreen
                      ? "Alternar para janela normal (F11)"
                      : "Expandir para Tela Cheia real (F11)"
                  }
                >
                  {isNativeFullscreen ? (
                    <Minimize className="w-3.5 h-3.5" />
                  ) : (
                    <Maximize className="w-3.5 h-3.5" />
                  )}
                  <span className="hidden sm:inline">F11</span>
                </button>
              )}

              <button
                type="button"
                onClick={() => void exitTvMode()}
                className="min-h-[30px] px-2.5 py-1 rounded-xl bg-rose-600 hover:bg-rose-500 active:scale-95 text-white border border-rose-400 text-[11px] font-black inline-flex items-center gap-1 cursor-pointer shadow"
                title="Sair do Modo TV e da Tela Cheia (ESC / F11)"
              >
                <MonitorOff className="w-3.5 h-3.5" />
                <span>Sair TV</span>
              </button>
            </div>
          </div>

          {renderMobileStageTabs()}
        </div>
      ) : cleanTopMode ? (
        <div className="px-2.5 py-1.5 rounded-2xl bg-slate-900/90 backdrop-blur-md border border-cyan-500/30 shadow-lg space-y-1.5">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <div className="flex items-center gap-1.5 flex-wrap text-[11px]">
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-500/15 border border-emerald-500/35 text-emerald-300 font-black">
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
                <span>{lastSyncTimeStr ? `Sync ${lastSyncTimeStr}` : "Ao Vivo"}</span>
              </span>
              <span className="px-2 py-0.5 rounded-lg bg-slate-950 border border-slate-800 font-bold text-slate-200">
                📦 <strong>{kpis.totalCards}</strong> ({kpis.totalUnits} un.)
              </span>
              {kpis.alertCount > 0 && (
                <button
                  type="button"
                  onClick={() => setOnlyAlerts((p) => !p)}
                  className={`px-2 py-0.5 rounded-lg border font-black inline-flex items-center gap-1 cursor-pointer ${
                    onlyAlerts
                      ? "bg-amber-500 text-slate-950 border-amber-300"
                      : "bg-amber-500/15 text-amber-300 border-amber-400/40"
                  }`}
                >
                  ⚠️ {kpis.alertCount} Atenção
                </button>
              )}
              {clockStr && (
                <span className="hidden sm:inline font-mono font-bold text-slate-400 px-1">
                  {clockStr}
                </span>
              )}
            </div>

            <div className="flex items-center gap-1.5 flex-wrap">
              {renderDisplayModeToggle("sm")}

              <button
                type="button"
                onClick={() => setMobileToolsOpen((p) => !p)}
                className="md:hidden min-h-[32px] px-2.5 py-1 rounded-xl bg-slate-950 border border-slate-700 text-cyan-300 text-[11px] font-black inline-flex items-center gap-1 cursor-pointer"
              >
                <SlidersHorizontal className="w-3.5 h-3.5" />
                <span>Menu</span>
              </button>

              {onToggleCleanTopMode && (
                <button
                  type="button"
                  onClick={onToggleCleanTopMode}
                  className="md:hidden min-h-[32px] px-2.5 py-1 rounded-xl bg-cyan-600 hover:bg-cyan-500 text-white border border-cyan-400 text-[11px] font-black inline-flex items-center gap-1 cursor-pointer shadow-sm"
                >
                  <Eye className="w-3.5 h-3.5" />
                  <span>Topo</span>
                </button>
              )}

              <div
                className={`${
                  mobileToolsOpen
                    ? "flex w-full pt-1.5 border-t border-slate-800/70"
                    : "hidden md:flex"
                } items-center gap-1.5 flex-wrap`}
              >
              <button
                type="button"
                onClick={() => setShowAnalyticsModal(true)}
                className="min-h-[32px] px-2.5 py-1 rounded-xl bg-cyan-600/20 hover:bg-cyan-600/35 text-cyan-300 border border-cyan-500/45 text-[11px] font-black inline-flex items-center gap-1 cursor-pointer"
                title="Abrir Gestão de Filas, Previsões e Produtividade do Time"
              >
                <BarChart3 className="w-3.5 h-3.5" />
                <span>Analytics</span>
              </button>

              <button
                type="button"
                onClick={() =>
                  setCutLibraryModalState({
                    open: true,
                    targetOrderId: null,
                    inspectFileId: null,
                  })
                }
                className="min-h-[32px] px-2.5 py-1 rounded-xl bg-emerald-500/15 hover:bg-emerald-500/30 text-emerald-300 border border-emerald-500/45 text-[11px] font-black inline-flex items-center gap-1 cursor-pointer"
                title="Abrir Coleção & Base Inteligente de Arquivos de Corte CNC"
              >
                <FolderKanban className="w-3.5 h-3.5" />
                <span>Cortes ({cutFileLibrary.length})</span>
              </button>

              <button
                type="button"
                onClick={() => setShowLogsModal(true)}
                className="min-h-[32px] px-2.5 py-1 rounded-xl bg-amber-500/15 hover:bg-amber-500/30 text-amber-300 border border-amber-500/45 text-[11px] font-black inline-flex items-center gap-1 cursor-pointer"
                title="Ver Histórico Completo de Logs e Alterações"
              >
                <History className="w-3.5 h-3.5" />
                <span>Logs</span>
              </button>

              {onSaveTeamMembers && (
                <button
                  type="button"
                  onClick={() => setShowTeamManager(true)}
                  className="min-h-[32px] px-2.5 py-1 rounded-xl bg-emerald-600/20 hover:bg-emerald-600/35 text-emerald-300 border border-emerald-500/45 text-[11px] font-black inline-flex items-center gap-1 cursor-pointer"
                  title="Cadastrar e gerenciar membros do time"
                >
                  <Users className="w-3.5 h-3.5" />
                  <span>Time ({teamMembers.filter((m) => m.active !== false).length})</span>
                </button>
              )}

              {onColumnsChange && (
                <button
                  type="button"
                  onClick={() => {
                    setListManagerFocusKey(null);
                    setShowListManager(true);
                  }}
                  className="min-h-[32px] px-2.5 py-1 rounded-xl bg-indigo-600/20 hover:bg-indigo-600/35 text-indigo-300 border border-indigo-500/45 text-[11px] font-black inline-flex items-center gap-1 cursor-pointer"
                  title="Editar nomes, cores, ordem e criar novas listas"
                >
                  <Settings2 className="w-3.5 h-3.5" />
                  <span>Listas</span>
                </button>
              )}

              <button
                type="button"
                onClick={() => void enterTvMode()}
                className="min-h-[32px] px-2.5 py-1 rounded-xl bg-emerald-600/25 hover:bg-emerald-600/40 text-emerald-300 border border-emerald-500/45 text-[11px] font-black inline-flex items-center gap-1 cursor-pointer"
                title="Abrir Painel Panorâmico Modo TV + Tela Cheia (F11)"
              >
                <Monitor className="w-3.5 h-3.5" />
                <span>Modo TV</span>
              </button>

              {canNativeFullscreen && onToggleNativeFullscreen && (
                <button
                  type="button"
                  onClick={onToggleNativeFullscreen}
                  className={`min-h-[32px] px-2.5 py-1 rounded-xl text-[11px] font-black border inline-flex items-center gap-1 cursor-pointer ${
                    isNativeFullscreen
                      ? "bg-amber-500 text-slate-950 border-amber-300"
                      : "bg-slate-950 text-slate-200 border-slate-700 hover:text-white"
                  }`}
                  title={isNativeFullscreen ? "Sair da Tela Cheia do navegador" : "Tela Cheia do navegador"}
                >
                  {isNativeFullscreen ? <Minimize className="w-3.5 h-3.5" /> : <Maximize className="w-3.5 h-3.5" />}
                  <span className="hidden sm:inline">{isNativeFullscreen ? "Janela" : "Tela Cheia"}</span>
                </button>
              )}

              {onToggleTheme && (
                <button
                  type="button"
                  onClick={onToggleTheme}
                  className="min-h-[32px] px-2.5 py-1 rounded-xl bg-slate-950 hover:bg-slate-800 border border-slate-700 text-slate-200 text-[11px] font-black inline-flex items-center gap-1.5 cursor-pointer transition-all"
                  title={theme === "light" ? "Mudar para Tema Escuro" : "Mudar para Tema Claro"}
                >
                  {theme === "light" ? (
                    <>
                      <Moon className="w-3.5 h-3.5 text-indigo-500 shrink-0" />
                      <span>Tema Escuro</span>
                    </>
                  ) : (
                    <>
                      <Sun className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                      <span>Tema Claro</span>
                    </>
                  )}
                </button>
              )}

              {onRefresh && (
                <button
                  type="button"
                  onClick={onRefresh}
                  className="min-h-[32px] px-2 py-1 rounded-xl bg-slate-950 border border-slate-800 text-slate-300 hover:text-white inline-flex items-center cursor-pointer"
                  title="Atualizar pedidos"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${isRefreshing ? "animate-spin text-cyan-400" : ""}`} />
                </button>
              )}

              {onCreateCard && (
                <button
                  type="button"
                  onClick={() =>
                    setCreateCardInitialStage(activeColumns[0]?.key || "design")
                  }
                  className="min-h-[32px] px-2.5 py-1 rounded-xl text-xs font-black border bg-emerald-600/25 hover:bg-emerald-600/40 text-emerald-200 border-emerald-400/55 inline-flex items-center gap-1 cursor-pointer transition-all"
                  title="Criar um novo card manualmente em qualquer lista e sincronizar no Odoo"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Card</span>
                </button>
              )}

              {onSyncOdoo && (
                <button
                  type="button"
                  disabled={isSyncingOdoo}
                  onClick={onSyncOdoo}
                  className="min-h-[32px] px-2.5 py-1 rounded-xl text-[11px] font-black border bg-violet-600/25 hover:bg-violet-600/40 text-violet-200 border-violet-500/45 inline-flex items-center gap-1 cursor-pointer transition-all disabled:opacity-60"
                  title="Sincronizar posições e novos cards com o Odoo mantendo nossos dados locais protegidos"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${isSyncingOdoo ? "animate-spin" : ""}`} />
                  <span>{isSyncingOdoo ? "Sync Odoo..." : "Sync Odoo"}</span>
                </button>
              )}

              {onToggleCleanTopMode && (
                <button
                  type="button"
                  onClick={onToggleCleanTopMode}
                  className="hidden md:inline-flex min-h-[32px] px-2.5 py-1 rounded-xl bg-cyan-600 hover:bg-cyan-500 text-white border border-cyan-400 text-[11px] font-black items-center gap-1 cursor-pointer shadow-sm"
                  title="Restaurar cabeçalho e barra completa de busca/filtros"
                >
                  <Eye className="w-3.5 h-3.5" />
                  <span>Mostrar Topo</span>
                </button>
              )}
              </div>
            </div>
          </div>

          {renderMobileStageTabs()}
        </div>
      ) : (
        /* MODO NORMAL ENXUTO: Distribuído em 2 linhas no Desktop + Gaveta Retrátil no Mobile */
        <div className="p-2.5 sm:px-3 sm:py-2 rounded-2xl bg-slate-900/90 backdrop-blur-md border border-cyan-500/25 shadow-xl space-y-2">
          <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-2">
            {/* Linha 1 Mobile / Direita Desktop: Busca + Ações Principais (eliminando 3ª linha sobrando no topo) */}
            <div className="order-1 lg:order-2 flex items-center gap-1.5 w-full lg:w-auto lg:flex-1 lg:justify-end min-w-0 flex-wrap lg:flex-nowrap">
              <div className="relative flex-1 min-w-0 lg:max-w-[215px]">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  id="production-kanban-search"
                  name="production_kanban_filter"
                  type="search"
                  autoComplete="off"
                  autoCorrect="off"
                  autoCapitalize="off"
                  spellCheck={false}
                  data-lpignore="true"
                  data-1p-ignore="true"
                  data-form-type="other"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Buscar cliente, tela, cor..."
                  className="w-full min-h-[38px] md:min-h-[32px] pl-8 pr-8 py-1 bg-slate-950 border border-slate-800 rounded-xl text-xs text-white placeholder-slate-500 focus:outline-none focus:border-cyan-500"
                />
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => setSearchQuery("")}
                    aria-label="Limpar busca"
                    className="absolute right-2 top-1/2 -translate-y-1/2 w-5 h-5 rounded-full bg-slate-800 hover:bg-slate-700 text-slate-300 flex items-center justify-center cursor-pointer"
                  >
                    <X className="w-3 h-3" />
                  </button>
                )}
              </div>

              <div className="hidden md:flex items-center gap-1.5 shrink-0">
                {renderDisplayModeToggle("sm")}

                {onCreateCard && (
                  <button
                    type="button"
                    onClick={() =>
                      setCreateCardInitialStage(activeColumns[0]?.key || "design")
                    }
                    className="min-h-[32px] px-2.5 py-1 rounded-xl text-xs font-black border bg-emerald-600/25 hover:bg-emerald-600/40 text-emerald-200 border-emerald-400/55 inline-flex items-center gap-1 cursor-pointer transition-all"
                    title="Criar um novo card manualmente em qualquer lista e sincronizar no Odoo"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Card</span>
                  </button>
                )}

                {onSyncOdoo && (
                  <button
                    type="button"
                    disabled={isSyncingOdoo}
                    onClick={onSyncOdoo}
                    className="min-h-[32px] px-2.5 py-1 rounded-xl text-xs font-black border bg-violet-600/25 hover:bg-violet-600/40 text-violet-200 border-violet-500/45 inline-flex items-center gap-1 cursor-pointer transition-all disabled:opacity-60"
                    title="Sincronizar posições, novos cards e despachos com o Odoo (Projeto 62)"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${isSyncingOdoo ? "animate-spin" : ""}`} />
                    <span>{isSyncingOdoo ? "Sync Odoo..." : "Sync Odoo"}</span>
                  </button>
                )}

                {onToggleTheme && (
                  <button
                    type="button"
                    onClick={onToggleTheme}
                    className="min-h-[32px] px-2.5 py-1 rounded-xl text-xs font-black border bg-slate-950 hover:bg-slate-800 text-slate-200 border-slate-700 inline-flex items-center gap-1.5 cursor-pointer transition-all"
                    title={theme === "light" ? "Mudar para Tema Escuro" : "Mudar para Tema Claro"}
                  >
                    {theme === "light" ? (
                      <>
                        <Moon className="w-3.5 h-3.5 text-indigo-500 shrink-0" />
                        <span>Escuro</span>
                      </>
                    ) : (
                      <>
                        <Sun className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                        <span>Claro</span>
                      </>
                    )}
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => void enterTvMode()}
                  className="min-h-[32px] px-2.5 py-1 rounded-xl text-xs font-black border bg-emerald-600/20 hover:bg-emerald-600/35 text-emerald-300 border-emerald-500/45 inline-flex items-center gap-1 cursor-pointer transition-all"
                  title="Abrir Painel Panorâmico Modo TV + Tela Cheia (F11)"
                >
                  <Monitor className="w-3.5 h-3.5" />
                  <span>Modo TV</span>
                </button>
              </div>

              <button
                type="button"
                onClick={() => setMobileToolsOpen((p) => !p)}
                className={`md:hidden min-h-[38px] px-2.5 py-1.5 rounded-xl text-xs font-extrabold border inline-flex items-center gap-1.5 shrink-0 cursor-pointer transition-all active:scale-95 ${
                  mobileToolsOpen || activeFiltersCount > 0
                    ? "bg-cyan-600/25 border-cyan-400 text-cyan-200"
                    : "bg-slate-950 border-slate-800 text-slate-200"
                }`}
              >
                <SlidersHorizontal className="w-3.5 h-3.5 shrink-0" />
                <span>Filtros</span>
                {activeFiltersCount > 0 && (
                  <span className="px-1.5 py-0.2 rounded-full bg-cyan-500 text-slate-950 text-[10px] font-black">
                    {activeFiltersCount}
                  </span>
                )}
              </button>

              {onCreateCard && (
                <button
                  type="button"
                  onClick={() =>
                    setCreateCardInitialStage(effectiveMobileStage || activeColumns[0]?.key || "design")
                  }
                  className="md:hidden min-h-[38px] px-2.5 py-1.5 rounded-xl text-xs font-black border bg-emerald-600/25 hover:bg-emerald-600/40 text-emerald-200 border-emerald-400/55 inline-flex items-center gap-1 shrink-0 cursor-pointer transition-all active:scale-95"
                  title="Criar novo card na lista"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Card</span>
                </button>
              )}
            </div>

            {/* Linha 2 Mobile / Esquerda Desktop: KPIs + Resumido/Detalhado no Mobile */}
            <div className="order-2 lg:order-1 flex items-center justify-between lg:justify-start gap-1.5 flex-wrap shrink-0">
              <div className="flex flex-wrap items-center gap-1">
                <span className="px-2 py-1 rounded-xl bg-slate-950 border border-slate-800 text-[11px] font-bold text-slate-200">
                  📦 <strong>{kpis.totalCards}</strong> ({kpis.totalUnits} un.)
                </span>
                <span className="px-2 py-1 rounded-xl bg-blue-950/60 border border-blue-500/35 text-[11px] font-bold text-blue-300">
                  ⚙️ CNC: <strong>{kpis.cuttingUnits}</strong>
                </span>
                <button
                  type="button"
                  onClick={() => setOnlyTodayFocus((p) => !p)}
                  className={`px-2 py-1 rounded-xl border text-[11px] font-black cursor-pointer transition-all ${
                    onlyTodayFocus
                      ? "bg-emerald-500 text-slate-950 border-emerald-200 shadow"
                      : "bg-emerald-500/20 hover:bg-emerald-500/30 border-emerald-400/50 text-emerald-300"
                  }`}
                  title="Filtrar somente os cards marcados como Em Produção Hoje / Cortando / Saindo Hoje"
                >
                  🔥 Hoje: <strong>{kpis.todayFocusCount}</strong>
                </button>
                <span className="hidden 2xl:inline-flex px-2 py-1 rounded-xl bg-purple-950/60 border border-purple-500/35 text-[11px] font-bold text-purple-300">
                  🚚 Coleta: <strong>{kpis.pickupReadyCount}</strong>
                </span>
                {kpis.alertCount > 0 && (
                  <button
                    type="button"
                    onClick={() => setOnlyAlerts((p) => !p)}
                    className={`px-2 py-1 rounded-xl border text-[11px] font-black cursor-pointer transition-all ${
                      onlyAlerts
                        ? "bg-amber-500 text-slate-950 border-amber-300"
                        : "bg-amber-500/20 border-amber-400/50 text-amber-300"
                    }`}
                  >
                    ⚠️ <strong>{kpis.alertCount}</strong>
                  </button>
                )}
              </div>

              <div className="md:hidden">
                {renderDisplayModeToggle("sm")}
              </div>
            </div>
          </div>

          {/* LINHA 2 DESKTOP (FILTROS À ESQUERDA + FERRAMENTAS À DIREITA) / GAVETA MOBILE */}
          <div
            className={`${
              mobileToolsOpen ? "flex pt-2 border-t border-slate-800/70" : "hidden md:flex"
            } flex-wrap items-center justify-between gap-1.5`}
          >
            <div className="flex flex-wrap items-center gap-1.5">
              <div className="flex items-center gap-1 px-2 min-h-[32px] bg-slate-950 border border-slate-800 rounded-xl">
                <Sparkles className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                <select
                  value={cardStatusFilter}
                  onChange={(e) => setCardStatusFilter(e.target.value)}
                  className="bg-transparent text-xs font-bold text-slate-200 focus:outline-none cursor-pointer"
                  title="Filtrar cards por Status do Dia"
                >
                  <option value="all" className="bg-slate-900">
                    Status do Dia
                  </option>
                  <option value="any_status" className="bg-slate-900">
                    ✨ Com qualquer status
                  </option>
                  {PRODUCTION_CARD_STATUS_LIST.map((st) => (
                    <option key={st.id} value={st.id} className="bg-slate-900">
                      {st.emoji} {st.label}
                    </option>
                  ))}
                  <option value="no_status" className="bg-slate-900">
                    Sem status especial
                  </option>
                </select>
              </div>

              {availableColors.length > 0 && (
                <div className="flex items-center gap-1 px-2 min-h-[32px] bg-slate-950 border border-slate-800 rounded-xl">
                  <Palette className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
                  <select
                    value={colorFilter}
                    onChange={(e) => setColorFilter(e.target.value)}
                    className="bg-transparent text-xs font-bold text-slate-200 focus:outline-none cursor-pointer"
                  >
                    <option value="all" className="bg-slate-900">
                      Cores
                    </option>
                    {availableColors.map((c) => (
                      <option key={c} value={c} className="bg-slate-900">
                        {c}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {teamMembers.length > 0 && (
                <div className="flex items-center gap-1 px-2 min-h-[32px] bg-slate-950 border border-slate-800 rounded-xl">
                  <Users className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                  <select
                    value={memberFilter}
                    onChange={(e) => setMemberFilter(e.target.value)}
                    className="bg-transparent text-xs font-bold text-slate-200 focus:outline-none cursor-pointer"
                  >
                    <option value="all" className="bg-slate-900">
                      Equipe
                    </option>
                    <option value="unassigned" className="bg-slate-900">
                      Sem operador
                    </option>
                    {teamMembers
                      .filter((m) => m.active !== false)
                      .map((tm) => (
                        <option key={tm.id} value={tm.id} className="bg-slate-900">
                          {tm.name}
                        </option>
                      ))}
                  </select>
                </div>
              )}

              <button
                type="button"
                onClick={() => setOnlyMultiUnit((p) => !p)}
                className={`min-h-[32px] px-2 py-1 rounded-xl text-xs font-black border inline-flex items-center gap-1 cursor-pointer transition-all ${
                  onlyMultiUnit
                    ? "bg-rose-600 text-white border-rose-400 shadow"
                    : "bg-slate-950 text-rose-300 border-slate-800 hover:border-rose-500/40"
                }`}
              >
                <Flame className="w-3.5 h-3.5" />
                <span>2+</span>
              </button>

              <button
                type="button"
                onClick={() => setOnlyAlerts((p) => !p)}
                className={`min-h-[32px] px-2 py-1 rounded-xl text-xs font-black border inline-flex items-center gap-1 cursor-pointer transition-all ${
                  onlyAlerts
                    ? "bg-amber-500 text-slate-950 border-amber-300 shadow"
                    : "bg-slate-950 text-amber-300 border-slate-800 hover:border-amber-500/40"
                }`}
              >
                <Wrench className="w-3.5 h-3.5" />
                <span>Atenção</span>
              </button>

              <button
                type="button"
                onClick={() => onToggleIncludeDelivered(!includeDelivered)}
                className={`min-h-[32px] px-2 py-1 rounded-xl text-xs font-bold border inline-flex items-center gap-1 cursor-pointer transition-all ${
                  includeDelivered
                    ? "bg-indigo-600 text-white border-indigo-400"
                    : "bg-slate-950 text-slate-300 border-slate-800 hover:text-white"
                }`}
              >
                <span>Entregues ({deliveredCount})</span>
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => setShowAnalyticsModal(true)}
                className="min-h-[32px] px-2.5 py-1 rounded-xl text-xs font-black border bg-cyan-600/20 hover:bg-cyan-600/35 text-cyan-300 border-cyan-500/45 inline-flex items-center gap-1 cursor-pointer transition-all"
                title="Rastreabilidade, Previsões Monte Carlo & Produtividade do Time"
              >
                <BarChart3 className="w-3.5 h-3.5" />
                <span>Analytics</span>
              </button>

              <button
                type="button"
                onClick={() =>
                  setCutLibraryModalState({
                    open: true,
                    targetOrderId: null,
                    inspectFileId: null,
                  })
                }
                className="min-h-[32px] px-2.5 py-1 rounded-xl text-xs font-black border bg-emerald-500/15 hover:bg-emerald-500/30 text-emerald-300 border border-emerald-500/45 inline-flex items-center gap-1 cursor-pointer transition-all"
                title="Abrir Coleção & Base Inteligente de Arquivos de Corte CNC"
              >
                <FolderKanban className="w-3.5 h-3.5" />
                <span>Cortes ({cutFileLibrary.length})</span>
              </button>

              <button
                type="button"
                onClick={() => setShowLogsModal(true)}
                className="min-h-[32px] px-2.5 py-1 rounded-xl text-xs font-black border bg-amber-500/15 hover:bg-amber-500/30 text-amber-300 border-amber-500/45 inline-flex items-center gap-1 cursor-pointer transition-all"
                title="Ver Histórico Completo de Logs e Alterações"
              >
                <History className="w-3.5 h-3.5" />
                <span>Logs</span>
              </button>

              {onSaveTeamMembers && (
                <button
                  type="button"
                  onClick={() => setShowTeamManager(true)}
                  className="min-h-[32px] px-2.5 py-1 rounded-xl text-xs font-black border bg-emerald-600/20 hover:bg-emerald-600/35 text-emerald-300 border-emerald-500/45 inline-flex items-center gap-1 cursor-pointer transition-all"
                  title="Cadastrar e gerenciar membros do time"
                >
                  <Users className="w-3.5 h-3.5" />
                  <span>Time ({teamMembers.filter((m) => m.active !== false).length})</span>
                </button>
              )}

              {onOpenUsersModal && cleanTopMode && (
                <button
                  type="button"
                  onClick={onOpenUsersModal}
                  className="min-h-[32px] px-2.5 py-1 rounded-xl text-xs font-black border bg-indigo-500/20 hover:bg-indigo-500/35 text-indigo-200 border-indigo-400/50 inline-flex items-center gap-1 cursor-pointer transition-all"
                  title={`Logado como ${operatorDefaultName} — Trocar Login`}
                >
                  <User className="w-3.5 h-3.5" />
                  <span className="max-w-[90px] truncate">{operatorDefaultName.split(" ")[0]}</span>
                </button>
              )}

              {onColumnsChange && (
                <button
                  type="button"
                  onClick={() => {
                    setListManagerFocusKey(null);
                    setShowListManager(true);
                  }}
                  className="min-h-[32px] px-2.5 py-1 rounded-xl text-xs font-black border bg-indigo-600/20 hover:bg-indigo-600/35 text-indigo-300 border-indigo-500/45 inline-flex items-center gap-1 cursor-pointer transition-all"
                  title="Gerenciar Listas: renomear, mudar posição, criar e remover"
                >
                  <Settings2 className="w-3.5 h-3.5" />
                  <span>Listas</span>
                </button>
              )}

              {onToggleCleanTopMode && (
                <button
                  type="button"
                  onClick={onToggleCleanTopMode}
                  className="xl:hidden min-h-[32px] px-2.5 py-1 rounded-xl text-xs font-black border bg-slate-950 hover:bg-slate-800 text-cyan-300 border-cyan-500/40 inline-flex items-center gap-1 cursor-pointer transition-all"
                  title="Ocultar barras superiores e expandir o Kanban (com ou sem tela cheia)"
                >
                  <EyeOff className="w-3.5 h-3.5" />
                  <span>Sem Topo</span>
                </button>
              )}

              {onSyncOdoo && (
                <button
                  type="button"
                  disabled={isSyncingOdoo}
                  onClick={onSyncOdoo}
                  className="md:hidden min-h-[32px] px-2.5 py-1 rounded-xl text-xs font-black border bg-violet-600/25 hover:bg-violet-600/40 text-violet-200 border-violet-500/45 inline-flex items-center gap-1 cursor-pointer transition-all disabled:opacity-60"
                  title="Sincronizar com Odoo"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${isSyncingOdoo ? "animate-spin" : ""}`} />
                  <span>{isSyncingOdoo ? "Sync..." : "Sync Odoo"}</span>
                </button>
              )}

              {onToggleTheme && (
                <button
                  type="button"
                  onClick={onToggleTheme}
                  className="md:hidden min-h-[32px] px-2.5 py-1 rounded-xl text-xs font-black border bg-slate-950 hover:bg-slate-800 text-slate-200 border-slate-700 inline-flex items-center gap-1.5 cursor-pointer transition-all"
                >
                  {theme === "light" ? (
                    <>
                      <Moon className="w-3.5 h-3.5 text-indigo-500 shrink-0" />
                      <span>Escuro</span>
                    </>
                  ) : (
                    <>
                      <Sun className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                      <span>Claro</span>
                    </>
                  )}
                </button>
              )}

              <button
                type="button"
                onClick={() => void enterTvMode()}
                className="md:hidden min-h-[32px] px-2.5 py-1 rounded-xl text-xs font-black border bg-emerald-600/20 hover:bg-emerald-600/35 text-emerald-300 border-emerald-500/45 inline-flex items-center gap-1 cursor-pointer transition-all"
                title="Abrir Painel Panorâmico Modo TV + Tela Cheia (F11)"
              >
                <Monitor className="w-3.5 h-3.5" />
                <span>Modo TV</span>
              </button>
            </div>
          </div>

          {renderMobileStageTabs()}
        </div>
      )}

      {/* QUADRO DE COLUNAS KANBAN */}
      <div
        ref={boardViewportRef}
        onScroll={handleBoardViewportScroll}
        onDragOver={(e) => {
          if (isFileTransfer(e)) return;
          const vp = boardViewportRef.current;
          if (!vp || (!draggedOrderIdRef.current && !draggingColumnKeyRef.current)) return;
          const rect = vp.getBoundingClientRect();
          if (e.clientX < rect.left + 64) vp.scrollLeft -= 18;
          else if (e.clientX > rect.right - 64) vp.scrollLeft += 18;
        }}
        className={boardColumnsViewportClass}
      >
        {columnsWithData.map(({ stageCol, sortMode, colOrders, totalColUnits }, colIdx) => {
          const isManuallyCollapsed = Boolean(collapsedColumns[stageCol.key]);
          const isTvEmptyRail =
            tvMode && tvHideEmpty && colOrders.length === 0 && !tvExpandedOverrides[stageCol.key];
          const isSlimRail = isManuallyCollapsed || isTvEmptyRail;

          const isDropTarget = dragOverStage === stageCol.key;
          const colDropIndicatorSide =
            columnDropSide?.targetKey === stageCol.key ? columnDropSide.side : null;
          const prevStage = colIdx > 0 ? activeColumns[colIdx - 1] : null;
          const nextStage =
            colIdx < activeColumns.length - 1
              ? activeColumns[colIdx + 1]
              : null;

          // Largura responsiva fluida:
          // - Mobile (< md): carrossel horizontal 84vw + peek lateral
          // - Tablet / Desktop (md+): colunas abertas expandem com flex-1 para ocupar toda a largura útil da página
          //   (especialmente quando apenas 1, 2, 3 ou 4 listas estão abertas e as demais dobradas)
          const desktopColumnWidthClass =
            expandedColumnsCount === 1
              ? tvMode
                ? "md:flex-1 md:shrink md:w-auto md:min-w-[340px] md:max-w-none"
                : "md:flex-1 md:shrink md:w-auto md:min-w-[340px] md:max-w-[780px]"
              : expandedColumnsCount === 2
              ? "md:flex-1 md:shrink md:w-auto md:min-w-[340px] md:max-w-none"
              : expandedColumnsCount === 3
              ? "md:flex-1 md:shrink md:w-auto md:min-w-[320px] md:max-w-none"
              : expandedColumnsCount === 4
              ? "md:flex-1 md:shrink md:w-auto md:min-w-[305px] md:max-w-none"
              : tvMode
              ? "md:flex-1 md:shrink md:w-auto md:min-w-[272px] md:max-w-none"
              : "md:flex-1 md:shrink md:w-auto md:min-w-[310px] xl:min-w-[328px] md:max-w-none";

          const visibilityClass = `flex w-[84vw] max-w-[336px] sm:w-[316px] sm:max-w-[336px] ${desktopColumnWidthClass}`;

          const isColumnCompact =
            columnCompactOverrides[stageCol.key] !== undefined
              ? columnCompactOverrides[stageCol.key]
              : compactMode;

          // No Modo TV com 1 ou 2 colunas ativas, exibe múltiplos cards lado a lado em grid!
          // Nota: auto-rows-max + items-start evita esmagamento vertical de cards overflow-hidden em CSS Grid
          const tvCardsGridClass =
            tvMode && colOrders.length > 1 && expandedColumnsCount === 1
              ? "grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4 auto-rows-max items-start gap-2"
              : tvMode && colOrders.length > 1 && expandedColumnsCount === 2
              ? "grid grid-cols-1 xl:grid-cols-2 auto-rows-max items-start gap-2"
              : isColumnCompact
              ? tvMode
                ? "space-y-1"
                : "space-y-1.5"
              : "space-y-2.5";

          if (isSlimRail) {
            return (
              <div
                key={stageCol.key}
                ref={(el) => {
                  columnWrapperRefs.current[stageCol.key] = el;
                }}
                data-kanban-slim-stage={stageCol.key}
                onDragOver={(e) => {
                  if (isFileTransfer(e)) return;
                  e.preventDefault();
                  if (e.dataTransfer) e.dataTransfer.dropEffect = "move";
                  setDragTargetSynced(stageCol.key, colOrders.length);
                }}
                onDragLeave={(e) => {
                  if (e.clientX === 0 && e.clientY === 0) return;
                  const rel = e.relatedTarget as Node | null;
                  if (rel && e.currentTarget.contains(rel)) return;
                  if (isPointInsideRect(e.currentTarget.getBoundingClientRect(), e.clientX, e.clientY)) return;
                  if (dragOverStageRef.current === stageCol.key) {
                    setDragTargetSynced(null, null);
                  }
                }}
                onDrop={async (e) => {
                  if (isFileTransfer(e)) return;
                  e.preventDefault();
                  const orderId =
                    e.dataTransfer.getData("application/x-production-order") ||
                    e.dataTransfer.getData("text/plain") ||
                    draggedOrderIdRef.current ||
                    draggedOrderId;
                  clearAllDragStates();
                  if (orderId) await handleMove(orderId, stageCol.key);
                }}
                onClick={() => {
                  if (isManuallyCollapsed) {
                    setColumnCollapsedPersisted(stageCol.key, false);
                  } else {
                    setTvExpandedOverrides((prev) => ({ ...prev, [stageCol.key]: true }));
                  }
                }}
                title={`Expandir coluna: ${stageCol.title} (ou arraste um pedido para cá)`}
                className={`flex w-14 md:w-12 shrink-0 snap-start md:snap-align-none overflow-hidden rounded-2xl bg-slate-900/95 border-2 border-t-4 ${
                  stageCol.borderTopClass
                } ${
                  isDropTarget ? "border-cyan-400 ring-2 ring-cyan-400/35" : "border-slate-800"
                } py-3 px-1.5 flex-col items-center justify-between gap-3 cursor-pointer h-full min-h-[380px] transition-[border-color,background-color,box-shadow] duration-150 hover:border-cyan-500/60 hover:bg-slate-800/70`}
              >
                <span className={`px-1.5 py-0.5 rounded-full text-[11px] font-black border shrink-0 ${stageCol.badgeClass}`}>
                  {colOrders.length}
                </span>
                <div className="flex-1 w-full flex items-center justify-center overflow-hidden py-1.5">
                  <span
                    style={{ writingMode: "vertical-rl", textOrientation: "mixed" }}
                    className="writing-mode-vertical [writing-mode:vertical-rl] rotate-180 text-[11px] font-black text-slate-200 uppercase whitespace-nowrap tracking-[0.12em] select-none leading-none"
                  >
                    {stageCol.shortTitle}
                  </span>
                </div>
                <span
                  className="p-1 rounded-lg bg-slate-800 border border-slate-700 text-cyan-300 inline-flex items-center justify-center"
                  title="Clique para abrir lista dobrada"
                >
                  <ChevronRight className="w-3.5 h-3.5" />
                </span>
              </div>
            );
          }

          return (
            <div
              key={stageCol.key}
              ref={(el) => {
                columnWrapperRefs.current[stageCol.key] = el;
              }}
              data-kanban-col-stage={stageCol.key}
              onDragOver={(e) => {
                if (isFileTransfer(e)) return;
                e.preventDefault();
                if (e.dataTransfer) e.dataTransfer.dropEffect = "move";

                const activeColDrag = draggingColumnKeyRef.current || draggingColumnKey;
                if (activeColDrag && activeColDrag !== stageCol.key) {
                  const colRect = e.currentTarget.getBoundingClientRect();
                  const side = e.clientX < colRect.left + colRect.width / 2 ? "before" : "after";
                  if (
                    !columnDropSide ||
                    columnDropSide.targetKey !== stageCol.key ||
                    columnDropSide.side !== side
                  ) {
                    setColumnDropSide({ targetKey: stageCol.key, side });
                  }
                  return;
                }

                if (dragOverStageRef.current !== stageCol.key) {
                  setDragTargetSynced(stageCol.key, colOrders.length);
                }
              }}
              onDragLeave={(e) => {
                if (e.clientX === 0 && e.clientY === 0) return;
                const rel = e.relatedTarget as Node | null;
                if (rel && e.currentTarget.contains(rel)) return;
                if (isPointInsideRect(e.currentTarget.getBoundingClientRect(), e.clientX, e.clientY)) {
                  return;
                }
                if (dragOverStageRef.current === stageCol.key) {
                  setDragTargetSynced(null, null);
                }
                if (columnDropSide?.targetKey === stageCol.key) setColumnDropSide(null);
              }}
              onDrop={async (e) => {
                if (isFileTransfer(e)) return;
                e.preventDefault();
                const droppedColKey =
                  e.dataTransfer.getData("application/x-production-column") ||
                  draggingColumnKeyRef.current ||
                  draggingColumnKey;
                if (droppedColKey) {
                  const side =
                    columnDropSide?.targetKey === stageCol.key ? columnDropSide.side : "before";
                  clearAllDragStates();
                  await handleReorderColumnToTarget(droppedColKey, stageCol.key, side);
                  return;
                }
                const insertIdx =
                  dropSlotRef.current?.stageKey === stageCol.key
                    ? dropSlotRef.current.insertIndex
                    : colOrders.length;
                await handleDropAtSlot(e, stageCol.key, colOrders, insertIdx);
              }}
              className={`${visibilityClass} shrink-0 snap-start md:snap-align-none rounded-2xl bg-slate-950/90 border-2 border-t-4 ${
                stageCol.borderTopClass
              } flex flex-col h-full transition-[border-color,box-shadow,opacity] duration-150 shadow-xl ${
                colDropIndicatorSide === "before"
                  ? "border-l-4 border-l-cyan-400 ring-2 ring-cyan-500/25"
                  : colDropIndicatorSide === "after"
                  ? "border-r-4 border-r-cyan-400 ring-2 ring-cyan-500/25"
                  : isDropTarget
                  ? "border-cyan-400/90 ring-2 ring-cyan-500/25"
                  : "border-slate-800/90"
              } ${draggingColumnKey === stageCol.key ? "opacity-50" : ""}`}
            >
              {/* Cabeçalho da Coluna em 2 linhas nítidas (nunca trunca título) */}
              <div
                draggable={!tvMode && Boolean(onColumnsChange)}
                onDragStart={(e) => {
                  if (tvMode || !onColumnsChange) return;
                  draggingColumnKeyRef.current = stageCol.key;
                  setDraggingColumnKey(stageCol.key);
                  e.dataTransfer.setData("application/x-production-column", stageCol.key);
                  e.dataTransfer.effectAllowed = "move";
                }}
                onDragEnd={clearAllDragStates}
                title={!tvMode && onColumnsChange ? "Arraste o topo da lista para reordenar" : undefined}
                className={`${
                  tvMode ? "py-1 px-2 space-y-0.5" : "p-2 sm:px-2.5 sm:py-2 space-y-1"
                } rounded-t-xl bg-gradient-to-b ${stageCol.headerGradientClass} border-b border-slate-800 shrink-0 ${
                  !tvMode && onColumnsChange ? "cursor-grab active:cursor-grabbing" : ""
                }`}
              >
                <div className="flex items-center justify-between gap-1.5">
                  <div className="flex items-center gap-1.5 min-w-0 flex-1">
                    <h3
                      className={`font-black text-white tracking-tight leading-tight ${
                        tvMode && isColumnCompact
                          ? "text-xs truncate"
                          : tvMode && tvMacro && !isColumnCompact
                          ? "text-sm sm:text-base line-clamp-2 break-words"
                          : "text-xs sm:text-[13px] line-clamp-2 break-words"
                      }`}
                      title={stageCol.title}
                    >
                      {stageCol.title}
                    </h3>
                    <span
                      className={`px-1.5 py-0 rounded-full text-[10.5px] font-black border shrink-0 leading-[16px] ${
                        stageCol.wipLimit && colOrders.length > stageCol.wipLimit
                          ? "bg-rose-500/25 text-rose-300 border-rose-400"
                          : stageCol.badgeClass
                      }`}
                      title={
                        stageCol.wipLimit
                          ? `Meta máxima recomendada: ${stageCol.wipLimit} pedidos`
                          : undefined
                      }
                    >
                      {colOrders.length}
                      {stageCol.wipLimit && colOrders.length > stageCol.wipLimit
                        ? `/${stageCol.wipLimit}`
                        : ""}
                    </span>
                  </div>

                  <div className="flex items-center gap-1 shrink-0">
                    <span className="text-[10px] font-black text-slate-300 mr-0.5">
                      {totalColUnits} un.
                    </span>
                    {onCreateCard && !tvMode && (
                      <button
                        type="button"
                        onClick={() => setCreateCardInitialStage(stageCol.key)}
                        className="inline-flex p-1 rounded-lg bg-emerald-600/25 hover:bg-emerald-500/45 border border-emerald-400/45 text-emerald-200 hover:text-white cursor-pointer transition-colors"
                        title={`Criar novo card direto em "${stageCol.title}" (com sync Odoo)`}
                        aria-label={`Adicionar card em ${stageCol.title}`}
                      >
                        <Plus className="w-3.5 h-3.5" />
                      </button>
                    )}
                    {!tvMode && onColumnsChange && (
                      <>
                        {colIdx > 0 && (
                          <button
                            type="button"
                            onClick={() => handleQuickMoveColumn(stageCol.key, -1)}
                            className="hidden md:inline-flex p-1 rounded-lg bg-slate-900 hover:bg-slate-800 text-slate-400 hover:text-white cursor-pointer"
                            title="Mover lista para a esquerda"
                          >
                            <ChevronLeft className="w-3 h-3" />
                          </button>
                        )}
                        {colIdx < activeColumns.length - 1 && (
                          <button
                            type="button"
                            onClick={() => handleQuickMoveColumn(stageCol.key, 1)}
                            className="hidden md:inline-flex p-1 rounded-lg bg-slate-900 hover:bg-slate-800 text-slate-400 hover:text-white cursor-pointer"
                            title="Mover lista para a direita"
                          >
                            <ChevronRight className="w-3 h-3" />
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => {
                            setListManagerFocusKey(stageCol.key);
                            setShowListManager(true);
                          }}
                          className="p-1 rounded-lg bg-slate-900 hover:bg-indigo-600/30 text-slate-400 hover:text-indigo-200 cursor-pointer"
                          title={`Editar lista "${stageCol.title}"`}
                        >
                          <Pencil className="w-3 h-3" />
                        </button>
                      </>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        if (tvMode && isTvEmptyRail === false && colOrders.length === 0 && tvHideEmpty && tvExpandedOverrides[stageCol.key]) {
                          setTvExpandedOverrides((prev) => ({ ...prev, [stageCol.key]: false }));
                        } else {
                          setColumnCollapsedPersisted(stageCol.key, true);
                        }
                      }}
                      className="hidden md:inline-flex p-0.5 rounded-md bg-slate-900 hover:bg-slate-800 text-slate-400 hover:text-white cursor-pointer"
                      title="Dobrar / minimizar esta lista (mantém salva ao recarregar)"
                    >
                      <ChevronLeft className="w-3 h-3" />
                    </button>
                  </div>
                </div>

                <div className="flex items-center justify-between gap-1.5">
                  <span className="text-[9.5px] text-slate-400 truncate min-w-0 leading-tight">
                    {stageCol.subtitle}
                  </span>

                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => {
                        const nextColCompact = !isColumnCompact;
                        setColumnCompactOverrides((prev) => ({
                          ...prev,
                          [stageCol.key]: nextColCompact,
                        }));
                        setCardCompactOverrides((prev) => {
                          const updated = { ...prev };
                          colOrders.forEach((o) => {
                            delete updated[o.$id];
                          });
                          return updated;
                        });
                      }}
                      className={`px-1.5 py-0 min-h-[18px] rounded-md border text-[9.5px] font-extrabold inline-flex items-center gap-1 cursor-pointer transition-all ${
                        !isColumnCompact
                          ? "bg-indigo-600 text-white border-indigo-400"
                          : "bg-slate-900 hover:bg-slate-800 text-slate-300 border-slate-700"
                      }`}
                      title={
                        isColumnCompact
                          ? "Expandir todos os cards desta lista (Detalhado)"
                          : "Recolher cards desta lista (Resumido)"
                      }
                    >
                      {isColumnCompact ? (
                        <>
                          <LayoutGrid className="w-2.5 h-2.5 shrink-0" />
                          <span>Detalhado</span>
                        </>
                      ) : (
                        <>
                          <LayoutList className="w-2.5 h-2.5 shrink-0" />
                          <span>Resumido</span>
                        </>
                      )}
                    </button>

                    <div className="relative flex items-center">
                      <ArrowUpDown className="w-2.5 h-2.5 text-slate-400 pointer-events-none absolute left-1.5" />
                      <select
                        value={sortMode}
                        onChange={(e) =>
                          setColumnSortBy((prev) => ({
                            ...prev,
                            [stageCol.key]: e.target.value as any,
                          }))
                        }
                        className="pl-4 pr-1 py-0 min-h-[18px] rounded-md bg-slate-900 border border-slate-700 text-[9.5px] font-bold text-slate-300 focus:outline-none cursor-pointer"
                      >
                        <option value="today_first">🔥 Em Produção Hoje 1º</option>
                        <option value="odoo_order">Posição Odoo</option>
                        <option value="fifo">Fila Antigos 1º</option>
                        <option value="newest">Mais Recentes</option>
                        <option value="urgent_first">Atenção CNC 1º</option>
                      </select>
                    </div>
                  </div>
                </div>
              </div>

              {/* Lista de Cards com Scroll Interno Isolado + Indicador Geométrico Zero-Flicker */}
              <div
                data-kanban-stage-scroll={stageCol.key}
                onDragOver={(e) => {
                  if (isFileTransfer(e)) return;
                  const activeColDrag = draggingColumnKeyRef.current || draggingColumnKey;
                  if (activeColDrag) return;
                  e.preventDefault();
                  e.stopPropagation();
                  if (e.dataTransfer) e.dataTransfer.dropEffect = "move";

                  const contRect = e.currentTarget.getBoundingClientRect();
                  if (e.clientY < contRect.top + 56) e.currentTarget.scrollTop -= 12;
                  else if (e.clientY > contRect.bottom - 56) e.currentTarget.scrollTop += 12;

                  const activeId = draggedOrderIdRef.current || draggedOrderId;
                  const isSameColDrag = Boolean(
                    activeId && colOrders.some((o) => o.$id === activeId)
                  );
                  const nextIdx = isSameColDrag
                    ? resolveDropInsertIndexFromPointer(
                        e.currentTarget,
                        e.clientX,
                        e.clientY,
                        colOrders.length,
                        dropSlotRef.current,
                        stageCol.key
                      )
                    : colOrders.length;
                  setDragTargetSynced(stageCol.key, nextIdx);
                }}
                onDrop={async (e) => {
                  if (isFileTransfer(e)) return;
                  const activeColDrag = draggingColumnKeyRef.current || draggingColumnKey;
                  if (activeColDrag) return;
                  e.preventDefault();
                  e.stopPropagation();
                  const activeId =
                    e.dataTransfer.getData("application/x-production-order") ||
                    e.dataTransfer.getData("text/plain") ||
                    draggedOrderIdRef.current ||
                    draggedOrderId;
                  const isSameColDrag = Boolean(
                    activeId && colOrders.some((o) => o.$id === activeId)
                  );
                  const targetInsert = !isSameColDrag
                    ? colOrders.length
                    : dropSlotRef.current?.stageKey === stageCol.key
                    ? dropSlotRef.current.insertIndex
                    : resolveDropInsertIndexFromPointer(
                        e.currentTarget,
                        e.clientX,
                        e.clientY,
                        colOrders.length,
                        dropSlotRef.current,
                        stageCol.key
                      );
                  await handleDropAtSlot(e, stageCol.key, colOrders, targetInsert);
                }}
                className={`${
                  isColumnCompact
                    ? tvMode
                      ? "px-1.5 pt-1 pb-2"
                      : "px-2 pt-1.5 pb-3"
                    : "px-2.5 pt-3 pb-6"
                } overflow-y-auto overscroll-y-contain flex-1 min-h-0`}
              >
                {colOrders.length === 0 ? (
                  <div
                    onDragOver={(e) => {
                      if (isFileTransfer(e)) return;
                      e.preventDefault();
                      setDragTargetSynced(stageCol.key, 0);
                    }}
                    className={`py-10 px-4 rounded-xl border-2 border-dashed text-center transition-colors duration-150 ${
                      isDropTarget
                        ? "border-cyan-400 bg-cyan-500/15 text-cyan-200 ring-2 ring-cyan-400/30"
                        : "border-slate-800 text-slate-500"
                    }`}
                  >
                    <p className="text-xs font-bold">
                      {isDropTarget
                        ? `📥 Soltar aqui • 1ª posição de "${stageCol.shortTitle}"`
                        : "Nenhum pedido nesta etapa"}
                    </p>
                  </div>
                ) : (
                  <div className={tvCardsGridClass}>
                    {colOrders.map((ord, idx) => {
                      const effectiveCardCompact =
                        cardCompactOverrides[ord.$id] !== undefined
                          ? cardCompactOverrides[ord.$id]
                          : isColumnCompact;

                      const activeDragged = draggedOrderId || draggedOrderIdRef.current;
                      const sourceIdxInThisCol = activeDragged
                        ? colOrders.findIndex((o) => o.$id === activeDragged)
                        : -1;
                      const isRedundantSlot =
                        sourceIdxInThisCol >= 0 &&
                        dropSlot?.stageKey === stageCol.key &&
                        (dropSlot.insertIndex === sourceIdxInThisCol ||
                          dropSlot.insertIndex === sourceIdxInThisCol + 1);
                      const showSlotBefore =
                        Boolean(activeDragged) &&
                        !draggingColumnKey &&
                        dropSlot?.stageKey === stageCol.key &&
                        dropSlot.insertIndex === idx &&
                        !isRedundantSlot;
                      const showSlotAtEnd =
                        idx === colOrders.length - 1 &&
                        Boolean(activeDragged) &&
                        !draggingColumnKey &&
                        dropSlot?.stageKey === stageCol.key &&
                        dropSlot.insertIndex >= colOrders.length &&
                        !isRedundantSlot;

                      const previewPosBefore =
                        sourceIdxInThisCol >= 0 && sourceIdxInThisCol < idx ? idx : idx + 1;
                      const previewPosEnd =
                        sourceIdxInThisCol >= 0 ? colOrders.length : colOrders.length + 1;

                      return (
                        <React.Fragment key={ord.$id}>
                          {showSlotBefore && (
                            <div className="relative h-0 pointer-events-none z-30 select-none">
                              <div className="absolute -top-[6px] inset-x-0 flex items-center">
                                <span className="w-2.5 h-2.5 rounded-full bg-cyan-400 shadow-[0_0_10px_rgba(34,211,238,0.95)] shrink-0 -ml-1" />
                                <div className="h-[3px] flex-1 bg-gradient-to-r from-cyan-400 via-emerald-400 to-cyan-400 rounded-full shadow-[0_0_14px_rgba(34,211,238,0.9)]" />
                                <span className="w-2.5 h-2.5 rounded-full bg-emerald-400 shadow-[0_0_10px_rgba(16,185,129,0.95)] shrink-0 -mr-1" />
                              </div>
                              <div className="absolute -top-[17px] left-1/2 -translate-x-1/2 px-2.5 py-0.5 rounded-full bg-gradient-to-r from-cyan-400 to-emerald-400 text-slate-950 font-black text-[10px] leading-tight shadow-lg whitespace-nowrap border border-white/60">
                                {idx === 0
                                  ? `↑ Topo • 1º lugar em "${stageCol.shortTitle}"`
                                  : `↔ Soltar aqui • ${previewPosBefore}º lugar`}
                              </div>
                            </div>
                          )}

                          <ProductionKanbanCard
                            order={ord}
                            allColumns={activeColumns}
                            prevStage={prevStage}
                            nextStage={nextStage}
                            forecast={workshopIntel.forecastByOrderId[ord.$id]}
                            compactMode={effectiveCardCompact}
                            onToggleCompactCard={(id) =>
                              setCardCompactOverrides((prev) => {
                                const curr =
                                  prev[id] !== undefined ? prev[id] : isColumnCompact;
                                return { ...prev, [id]: !curr };
                              })
                            }
                            tvMacro={tvMode && tvMacro}
                            isDragging={draggedOrderId === ord.$id}
                            isCelebrating={celebratingId === ord.$id}
                            onDragStart={(e, orderId) => {
                              draggedOrderIdRef.current = orderId;
                              e.dataTransfer.setData("text/plain", orderId);
                              e.dataTransfer.setData("application/x-production-order", orderId);
                              e.dataTransfer.effectAllowed = "move";
                              requestAnimationFrame(() => {
                                if (draggedOrderIdRef.current === orderId) {
                                  setDraggedOrderId(orderId);
                                }
                              });
                            }}
                            onDragEnd={clearAllDragStates}
                            onTouchDragStart={handleCardTouchDragStart}
                            onOpenModal={(o) => setActiveModalOrderId(o.$id)}
                            onOpenPrintOp={(o) => setPrintingOrderId(o.$id)}
                            onMoveStage={handleMove}
                            onZoomPhoto={(url, title) => setZoomPhoto({ url, title })}
                            onQuickEditSpec={
                              onQuickEditItemSpecs
                                ? (o, tab) => setQuickEditState({ orderId: o.$id, tab })
                                : undefined
                            }
                            onQuickEditStatus={(o) => setStatusModalOrderId(o.$id)}
                            onQuickManageCustomTags={(o, focusTagId) =>
                              setCustomTagsModalState({ orderId: o.$id, focusTagId: focusTagId || null })
                            }
                            onEditForecastDate={(o) => setForecastEditOrderId(o.$id)}
                            onUploadCutFiles={onUploadCutFiles}
                            onRemoveCutFile={onRemoveCutFile}
                            onOpenCutFileLibrary={(o, inspectId) =>
                              setCutLibraryModalState({
                                open: true,
                                targetOrderId: o.$id,
                                inspectFileId: inspectId || null,
                              })
                            }
                            onQuickAttachLibraryFile={onAttachLibraryCutFile}
                            cutFileSuggestion={cutFileSuggestionsByOrderId[ord.$id] || null}
                            cutFileLibraryCount={cutFileLibrary.length}
                            onMoveWithinColumn={
                              onReorderColumn
                                ? (orderId, delta) =>
                                    handleMoveWithinColumn(stageCol.key, colOrders, orderId, delta)
                                : undefined
                            }
                            onTimerAction={
                              onTimerAction
                                ? (orderId, action, member) =>
                                    onTimerAction(orderId, action, {
                                      memberId: member?.id,
                                      memberName: member?.name || operatorDefaultName,
                                    })
                                : undefined
                            }
                          />

                          {showSlotAtEnd && (
                            <div className="relative h-0 pointer-events-none z-30 select-none">
                              <div className="absolute top-[5px] inset-x-0 flex items-center">
                                <span className="w-2.5 h-2.5 rounded-full bg-cyan-400 shadow-[0_0_10px_rgba(34,211,238,0.95)] shrink-0 -ml-1" />
                                <div className="h-[3px] flex-1 bg-gradient-to-r from-cyan-400 via-emerald-400 to-cyan-400 rounded-full shadow-[0_0_14px_rgba(34,211,238,0.9)]" />
                                <span className="w-2.5 h-2.5 rounded-full bg-emerald-400 shadow-[0_0_10px_rgba(16,185,129,0.95)] shrink-0 -mr-1" />
                              </div>
                              <div className="absolute -top-[6px] left-1/2 -translate-x-1/2 px-2.5 py-0.5 rounded-full bg-gradient-to-r from-cyan-400 to-emerald-400 text-slate-950 font-black text-[10px] leading-tight shadow-lg whitespace-nowrap border border-white/60">
                                ↓ Final • {previewPosEnd}º lugar em "{stageCol.shortTitle}"
                              </div>
                            </div>
                          )}
                        </React.Fragment>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {/* Modal Técnico do Card (Sem Preços) */}
      {activeModalOrder && (
        <ProductionOrderModal
          order={activeModalOrder}
          columns={activeColumns}
          teamMembers={teamMembers}
          forecast={workshopIntel.forecastByOrderId[activeModalOrder.$id]}
          operatorDefaultName={operatorDefaultName}
          onClose={() => setActiveModalOrderId(null)}
          onOpenPrintOp={(o) => {
            setActiveModalOrderId(null);
            setPrintingOrderId(o.$id);
          }}
          onMoveStage={handleMove}
          onSaveMetadata={onSaveMetadata}
          onTimerAction={onTimerAction}
          onUpdateAssignees={onUpdateAssignees}
          onOpenTeamManager={
            onSaveTeamMembers
              ? () => {
                  setActiveModalOrderId(null);
                  setShowTeamManager(true);
                }
              : undefined
          }
          onZoomPhoto={(url, title) => setZoomPhoto({ url, title })}
        />
      )}

      {/* Modal MES — Analytics, Previsões Monte Carlo & Potencial do Time */}
      {showAnalyticsModal && (
        <ProductionAnalyticsModal
          orders={orders}
          columns={activeColumns}
          teamMembers={teamMembers}
          onClose={() => setShowAnalyticsModal(false)}
          onSelectOrder={(ord) => {
            setShowAnalyticsModal(false);
            setActiveModalOrderId(ord.$id);
          }}
          onOpenTeamManager={
            onSaveTeamMembers
              ? () => {
                  setShowAnalyticsModal(false);
                  setShowTeamManager(true);
                }
              : undefined
          }
        />
      )}

      {/* Modal de Cadastro e Capacidade da Equipe */}
      {showTeamManager && onSaveTeamMembers && (
        <ProductionTeamManagerModal
          teamMembers={teamMembers}
          memberStats={workshopIntel.memberStats}
          columns={activeColumns}
          orders={orders}
          onClose={() => setShowTeamManager(false)}
          onSaveTeamMembers={onSaveTeamMembers}
        />
      )}

      {/* Modal de Gerenciamento de Listas / Colunas */}
      {showListManager && onColumnsChange && (
        <ProductionListManagerModal
          columns={activeColumns}
          boardTitle={boardTitle}
          stageCounts={stageCountsMap}
          initialFocusStageKey={listManagerFocusKey}
          onClose={() => setShowListManager(false)}
          onSaveAll={onColumnsChange}
          onDeleteColumn={async (key, moveToStageKey) => {
            if (onDeleteColumn) {
              await onDeleteColumn(key, moveToStageKey);
            }
          }}
        />
      )}

      {/* Modal de Impressão A4 Sem Valores */}
      {printingOrder && (
        <ProductionOrderPrintModal
          order={toPrintableData(printingOrder)}
          onClose={() => setPrintingOrderId(null)}
          onSaveOrientations={async (data) => {
            await onSaveMetadata(printingOrder.$id, {
              executionOrderPatch: {
                priority: data.priority,
                technicianName: data.operator,
                deadlineDate: data.targetDate,
                plainSummary: data.orientations,
                printOverrides: data.printOverrides,
              },
            });
          }}
        />
      )}

      {/* Modal Rápido de Status Operacional & Observação no Card */}
      {statusModalOrderId && (
        (() => {
          const targetOrd = orders.find((o) => o.$id === statusModalOrderId);
          if (!targetOrd) return null;
          return (
            <ProductionCardStatusModal
              order={targetOrd}
              onClose={() => setStatusModalOrderId(null)}
              onSaveStatus={async (
                oid,
                payload: {
                  cardStatus: ProductionCardOperationalStatusId;
                  cardStatusNote: string;
                }
              ) => {
                await onSaveMetadata(oid, {
                  executionOrderPatch: {
                    cardStatus: payload.cardStatus,
                    cardStatusNote: payload.cardStatusNote,
                    cardStatusUpdatedAt: new Date().toISOString(),
                    cardStatusUpdatedBy: operatorDefaultName || "Marcenaria CNC",
                  },
                });
              }}
            />
          );
        })()
      )}

      {/* Modal Rápido de Edição da Data e Hora Prevista (Prev) */}
      {forecastEditOrderId &&
        (() => {
          const targetOrd = orders.find((o) => o.$id === forecastEditOrderId);
          if (!targetOrd) return null;
          return (
            <ProductionForecastEditModal
              order={targetOrd}
              forecast={workshopIntel.forecastByOrderId[targetOrd.$id]}
              operatorName={operatorDefaultName || "Marcenaria CNC"}
              onClose={() => setForecastEditOrderId(null)}
              onSaveForecast={async (oid, payload) => {
                await onSaveMetadata(oid, {
                  executionOrderPatch: {
                    manualPredictedAt: payload.manualPredictedAt,
                    manualPredictedLocal: payload.manualPredictedLocal,
                    manualPredictedNote: payload.manualPredictedNote,
                    manualPredictedBy: operatorDefaultName || "Marcenaria CNC",
                    manualPredictedUpdatedAt: new Date().toISOString(),
                    ...(payload.deadlineDate ? { deadlineDate: payload.deadlineDate } : {}),
                  },
                });
              }}
            />
          );
        })()}

      {/* Modal Rápido de Etiquetas Manuais do Card */}
      {customTagsModalState &&
        (() => {
          const targetOrd = orders.find((o) => o.$id === customTagsModalState.orderId);
          if (!targetOrd) return null;
          return (
            <ProductionCustomTagsModal
              order={targetOrd}
              focusTagId={customTagsModalState.focusTagId || null}
              onClose={() => setCustomTagsModalState(null)}
              onSaveCustomTags={async (oid, customTags) => {
                await onSaveMetadata(oid, {
                  executionOrderPatch: {
                    customTags,
                  },
                });
              }}
            />
          );
        })()}

      {/* Modal da Coleção & Base Inteligente de Arquivos de Corte CNC */}
      {cutLibraryModalState.open && (
        <ProductionCutFileLibraryModal
          libraryItems={cutFileLibrary}
          allOrders={orders}
          targetOrder={
            cutLibraryModalState.targetOrderId
              ? orders.find((o) => o.$id === cutLibraryModalState.targetOrderId) || null
              : null
          }
          initialInspectFileId={cutLibraryModalState.inspectFileId}
          onClose={() =>
            setCutLibraryModalState({
              open: false,
              targetOrderId: null,
              inspectFileId: null,
            })
          }
          onAttachLibraryItemToOrder={onAttachLibraryCutFile}
          onUploadNewCutFiles={
            onUploadCutFilesToLibrary ||
            (onUploadCutFiles
              ? async (files, targetOid) => {
                  if (targetOid) {
                    await onUploadCutFiles(targetOid, files);
                  }
                }
              : undefined)
          }
          onUpdateLibraryItem={onUpdateCutFileLibraryItem}
          onDeleteLibraryItem={onDeleteCutFileLibraryItem}
        />
      )}

      {/* Modal Rápido de Edição (Foto / Gabinete / Cor / Tela / Impressora) */}
      {quickEditOrder && quickEditState && onQuickEditItemSpecs && (
        <ProductionQuickSpecModal
          order={quickEditOrder}
          initialTab={quickEditState.tab}
          onClose={() => setQuickEditState(null)}
          onSaveItemSpecs={onQuickEditItemSpecs}
          onZoomPhoto={(url, title) => setZoomPhoto({ url, title })}
          onOpenFullOrder={(o) => setActiveModalOrderId(o.$id)}
        />
      )}

      {/* Modal de Histórico Geral de Logs (Auditoria Completa) */}
      {showLogsModal && (
        <ProductionAuditLogModal
          onClose={() => setShowLogsModal(false)}
          onSelectOrderId={(oid) => setActiveModalOrderId(oid)}
        />
      )}

      {/* Modal de Criação Manual de Card + Sincronização Odoo */}
      {createCardInitialStage && onCreateCard && (
        <ProductionCreateCardModal
          columns={activeColumns}
          initialStageKey={createCardInitialStage}
          teamMembers={teamMembers}
          onClose={() => setCreateCardInitialStage(null)}
          onCreateCard={onCreateCard}
        />
      )}

      {/* Lightbox Rápido da Foto na Bancada */}
      {zoomPhoto && (
        <div
          className="fixed inset-0 z-[90] bg-black/90 backdrop-blur-md flex items-center justify-center p-4"
          onClick={() => setZoomPhoto(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="max-w-2xl w-full bg-slate-900 border border-slate-700 rounded-3xl p-4 space-y-3 shadow-2xl"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="font-black text-white text-sm truncate">{zoomPhoto.title}</span>
              <button
                type="button"
                onClick={() => setZoomPhoto(null)}
                className="w-9 h-9 rounded-xl bg-slate-800 text-slate-300 hover:text-white flex items-center justify-center cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="rounded-2xl bg-white p-3 flex items-center justify-center max-h-[75vh] overflow-hidden">
              <img
                src={zoomPhoto.url}
                alt={zoomPhoto.title}
                onError={(e) => handleCabinetImageError(e, zoomPhoto.title, zoomPhoto.title)}
                className="max-h-[70vh] w-auto object-contain"
              />
            </div>
          </div>
        </div>
      )}

      {/* PREVIEW FLUTUANTE GPU 60FPS + BARRA RÁPIDA DE DESTINO NO TOQUE MOBILE */}
      {touchDragOrder && (
        <>
          <div
            ref={ghostOverlayRef}
            style={{
              width: touchDragRef.current?.ghostWidth || 276,
              transform: `translate3d(${
                (touchDragRef.current?.clientX || 0) - (touchDragRef.current?.offsetX || 130)
              }px, ${
                (touchDragRef.current?.clientY || 0) - (touchDragRef.current?.offsetY || 26)
              }px, 0) scale(1.02) rotate(0.7deg)`,
            }}
            className={`fixed top-0 left-0 z-[95] pointer-events-none will-change-transform rounded-2xl border-2 p-2.5 shadow-2xl backdrop-blur-md transition-opacity ${
              theme === "light"
                ? "bg-white/95 border-cyan-500 text-slate-900 shadow-cyan-900/20"
                : "bg-slate-900/95 border-cyan-400 text-white shadow-black/70"
            }`}
          >
            <div className="flex items-center gap-2.5">
              <div className="w-11 h-11 rounded-xl bg-white border border-slate-300 p-0.5 shrink-0 overflow-hidden flex items-center justify-center">
                <img
                  src={touchDragRef.current?.thumbnailUrl || ""}
                  alt=""
                  className="w-full h-full object-contain"
                />
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5">
                  <span className="px-1.5 py-0.5 rounded-md bg-emerald-600 text-white text-[10px] font-black leading-none shrink-0">
                    {touchDragRef.current?.units || 1}x
                  </span>
                  <span className="font-black text-xs truncate">
                    {touchDragRef.current?.customerName || touchDragOrder.customer_name}
                  </span>
                </div>
                <p
                  className={`text-[11px] font-bold truncate mt-0.5 ${
                    theme === "light" ? "text-cyan-700" : "text-cyan-300"
                  }`}
                >
                  {touchDragRef.current?.cabinetTitle || "Gabinete CNC"}
                </p>
                <div className="flex items-center gap-1 mt-0.5 text-[10px] font-extrabold opacity-80">
                  <GripVertical className="w-3 h-3 text-cyan-500 shrink-0" />
                  <span>Solte em outra lista ou nas opções abaixo</span>
                </div>
              </div>
            </div>
          </div>

          <div
            className={`fixed inset-x-2 bottom-2.5 z-[92] lg:hidden rounded-2xl border-2 p-2 shadow-2xl backdrop-blur-md ${
              theme === "light"
                ? "bg-white/95 border-cyan-500/80 text-slate-900"
                : "bg-slate-950/95 border-cyan-500/70 text-white"
            }`}
          >
            <div className="flex items-center justify-between gap-2 px-1 pb-1.5">
              <span className="text-[10px] font-black uppercase tracking-wider text-cyan-500">
                📥 Arraste aqui para enviar direto para outra lista:
              </span>
            </div>
            <div className="grid grid-cols-3 sm:grid-cols-4 gap-1.5">
              {columnsWithData.map(({ stageCol }) => {
                const isSource = touchDragOrder.production_stage === stageCol.key;
                const isHover = quickDropHoverStage === stageCol.key;
                return (
                  <div
                    key={stageCol.key}
                    data-quick-drop-stage={stageCol.key}
                    className={`min-h-[38px] px-2 py-1.5 rounded-xl border text-[11px] font-black text-center flex items-center justify-center leading-tight transition-transform ${
                      isHover
                        ? "bg-gradient-to-r from-cyan-500 to-emerald-500 text-slate-950 border-white scale-105 shadow-lg"
                        : isSource
                        ? theme === "light"
                          ? "bg-slate-100 border-slate-300 text-slate-400"
                          : "bg-slate-900 border-slate-800 text-slate-500"
                        : theme === "light"
                        ? "bg-slate-50 border-slate-300 text-slate-800"
                        : "bg-slate-900 border-slate-700 text-slate-100"
                    }`}
                  >
                    <span className="truncate">{stageCol.shortTitle}</span>
                  </div>
                );
              })}
            </div>
          </div>
        </>
      )}

      {touchMoveNotice && (
        <div className="fixed bottom-4 left-1/2 -translate-x-1/2 z-[96] px-4 py-2 rounded-full bg-emerald-600 text-white text-xs font-black shadow-2xl border border-emerald-300/70 pointer-events-none whitespace-nowrap">
          ✅ {touchMoveNotice}
        </div>
      )}
    </div>
  );
}
