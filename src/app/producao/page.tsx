"use client";

import React, { useEffect, useRef, useState } from "react";
import {
  AlertCircle,
  ArrowRight,
  Bell,
  Check,
  Download,
  ExternalLink,
  EyeOff,
  Factory,
  Link2,
  Lock,
  LogOut,
  Maximize,
  Minimize,
  Moon,
  RefreshCw,
  ShieldCheck,
  SlidersHorizontal,
  Smartphone,
  Sun,
  User,
  UserCheck,
  Volume2,
  VolumeX,
  WifiOff,
  Wrench,
  X,
  Zap,
} from "lucide-react";
import { siteConfig } from "@/config/site";
import { GoogleLoginButton } from "@/components/auth/GoogleLoginButton";
import {
  SanitizedProductionOrder,
  scrubFactorySensitiveText,
} from "@/lib/production/sanitizeOrderForProduction";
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
  computeMemberInitials,
} from "@/lib/production/productionTeam";
import { ProductionWorkshopUserPublic } from "@/lib/production/productionUsers";
import { ProductionKanbanBoard } from "@/components/production/ProductionKanbanBoard";
import { ProductionUsersModal } from "@/components/production/ProductionUsersModal";
import type { ManualProductionCardPayload } from "@/components/production/ProductionCreateCardModal";
import { extractProductionCardSummary } from "@/lib/production/cabinetVisuals";
import type { CutFileLibraryItem } from "@/lib/production/cutFileLibraryTypes";

const OFFLINE_CACHE_KEY = "totem_production_orders_offline_cache_v1";
const OPERATOR_STORAGE_KEY = "totem_production_operator_name";
const LOGIN_USERNAME_STORAGE_KEY = "totem_production_login_username_v1";
const THEME_STORAGE_KEY = "totem_production_theme";
const CLEAN_TOP_STORAGE_KEY = "totem_production_clean_top_v1";

export default function ProductionPwaPage() {
  const [isAuthenticated, setIsAuthenticated] = useState<boolean | null>(null);
  const [role, setRole] = useState<"production" | "admin">("production");
  const [canOpenAdmin, setCanOpenAdmin] = useState(false);
  const [canEnterAsAdmin, setCanEnterAsAdmin] = useState(false);
  const [canEnterWithGoogle, setCanEnterWithGoogle] = useState(false);
  const [googleRole, setGoogleRole] = useState<"admin" | "production" | null>(null);
  const [adminDisplayName, setAdminDisplayName] = useState<string | null>(null);
  const [copiedPageLink, setCopiedPageLink] = useState(false);
  const [userKey, setUserKey] = useState<string>("user:u_bancada");
  const [currentUsername, setCurrentUsername] = useState<string>("bancada");
  const [workshopUsers, setWorkshopUsers] = useState<ProductionWorkshopUserPublic[]>([]);
  const [userCollapsedColumns, setUserCollapsedColumns] = useState<Record<string, boolean>>({});
  const userCollapsedColumnsRef = useRef<Record<string, boolean>>({});
  userCollapsedColumnsRef.current = userCollapsedColumns;
  const hasHydratedPrefsOnceRef = useRef<boolean>(false);
  const prefsMutationSeqRef = useRef<number>(0);
  const prefsInFlightCountRef = useRef<number>(0);
  const lastLocalPrefsMutatedAtMsRef = useRef<number>(0);
  const lastFocusSyncAtMsRef = useRef<number>(0);
  const [showUsersModal, setShowUsersModal] = useState(false);

  const [boardTitle, setBoardTitle] = useState("Linha de Produção — Marcenaria CNC");
  const [columns, setColumns] = useState<ProductionStageColumnDef[]>(() =>
    filterFactoryVisibleColumns(PRODUCTION_STAGE_COLUMNS)
  );
  const [teamMembers, setTeamMembers] = useState<ProductionTeamMember[]>([]);
  const [cutFileLibrary, setCutFileLibrary] = useState<CutFileLibraryItem[]>([]);

  const [loginUsername, setLoginUsername] = useState("ronaldo");
  const [pinInput, setPinInput] = useState("");
  const [operatorName, setOperatorName] = useState("Marcenaria CNC");
  const [loginError, setLoginError] = useState("");
  const [isLoggingIn, setIsLoggingIn] = useState(false);

  const [orders, setOrders] = useState<SanitizedProductionOrder[]>([]);
  const [deliveredCount, setDeliveredCount] = useState(0);
  const [includeDelivered, setIncludeDelivered] = useState(false);
  const [isLoadingOrders, setIsLoadingOrders] = useState(false);
  const [isSyncingOdoo, setIsSyncingOdoo] = useState(false);
  const [feedbackMsg, setFeedbackMsg] = useState<{ type: "ok" | "error"; text: string } | null>(null);
  const [lastSyncTimeStr, setLastSyncTimeStr] = useState("");

  // PWA features
  const [theme, setTheme] = useState<"dark" | "light">("dark");
  const [isOnline, setIsOnline] = useState(true);
  const [isStandalone, setIsStandalone] = useState(false);
  const [installPrompt, setInstallPrompt] = useState<any>(null);
  const [showPwaModal, setShowPwaModal] = useState(false);
  const [soundEnabled, setSoundEnabled] = useState(true);
  const [wakeLockActive, setWakeLockActive] = useState(false);
  const [cleanTopMode, setCleanTopMode] = useState(false);
  const [isNativeFullscreen, setIsNativeFullscreen] = useState(false);
  const [canNativeFullscreen, setCanNativeFullscreen] = useState(false);

  const wakeLockRef = useRef<any>(null);
  const knownIdsRef = useRef<Set<string>>(new Set());
  const signatureRef = useRef<string>("");
  const mutationEpochRef = useRef<number>(0);
  const inFlightMutationsRef = useRef<number>(0);
  const pendingOrderLocksRef = useRef<
    Map<
      string,
      {
        productionStage?: ProductionStageKey;
        sortOrder?: number;
        inFlight: boolean;
        lockedUntilMs: number;
      }
    >
  >(new Map());
  const userKeyRef = useRef<string>(userKey);
  userKeyRef.current = userKey;

  const [odooAutoSyncEnabled, setOdooAutoSyncEnabled] = useState<boolean>(true);
  const [lastOdooAutoSyncStr, setLastOdooAutoSyncStr] = useState<string>("");

  const PENDING_STAGE_MOVES_STORAGE_KEY = "totem_pro_pending_stage_moves_v1";

  const persistPendingMoveToStorage = (
    orderId: string,
    targetStage: ProductionStageKey,
    targetSortOrder?: number
  ) => {
    try {
      const raw = localStorage.getItem(PENDING_STAGE_MOVES_STORAGE_KEY);
      const map: Record<string, { targetStage: ProductionStageKey; sortOrder?: number; at: number }> =
        raw ? JSON.parse(raw) : {};
      map[orderId] = { targetStage, sortOrder: targetSortOrder, at: Date.now() };
      localStorage.setItem(PENDING_STAGE_MOVES_STORAGE_KEY, JSON.stringify(map));
    } catch {}
  };

  const removePendingMoveFromStorage = (orderId: string) => {
    try {
      const raw = localStorage.getItem(PENDING_STAGE_MOVES_STORAGE_KEY);
      if (!raw) return;
      const map = JSON.parse(raw);
      if (map && typeof map === "object" && orderId in map) {
        delete map[orderId];
        localStorage.setItem(PENDING_STAGE_MOVES_STORAGE_KEY, JSON.stringify(map));
      }
    } catch {}
  };

  const applyPendingLocksToOrders = (
    incoming: SanitizedProductionOrder[]
  ): SanitizedProductionOrder[] => {
    const locks = pendingOrderLocksRef.current;
    if (locks.size === 0) return incoming;
    const now = Date.now();

    return incoming.map((ord) => {
      const lock = locks.get(ord.$id);
      if (!lock) return ord;

      const serverMatchesStage =
        !lock.productionStage || ord.production_stage === lock.productionStage;
      const serverSort = ord.delivery_address?.executionOrder?.sortOrder;
      const serverMatchesSort =
        lock.sortOrder === undefined || Number(serverSort) === Number(lock.sortOrder);

      if (!lock.inFlight && (now > lock.lockedUntilMs || (serverMatchesStage && serverMatchesSort))) {
        locks.delete(ord.$id);
        return ord;
      }

      const nextStage = lock.productionStage || ord.production_stage;
      const nextSort = lock.sortOrder;
      return {
        ...ord,
        production_stage: nextStage,
        delivery_address: {
          ...(ord.delivery_address || {}),
          executionOrder: {
            ...(ord.delivery_address?.executionOrder || {}),
            productionStage: nextStage,
            ...(typeof nextSort === "number"
              ? { sortOrder: nextSort, odooSequence: nextSort }
              : {}),
          },
        },
      };
    });
  };

  const [isRealtimeConnected, setIsRealtimeConnected] = useState(false);
  const [liveTerminalsCount, setLiveTerminalsCount] = useState<number>(1);
  const [realtimeToast, setRealtimeToast] = useState<string | null>(null);
  const realtimeToastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const playWorkshopChime = () => {
    try {
      const Ctx = (window as any).AudioContext || (window as any).webkitAudioContext;
      if (!Ctx) return;
      const ctx = new Ctx();
      [587.33, 880, 1174.66].forEach((freq, idx) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = "triangle";
        osc.frequency.value = freq;
        const start = ctx.currentTime + idx * 0.1;
        gain.gain.setValueAtTime(0.001, start);
        gain.gain.exponentialRampToValueAtTime(0.18, start + 0.02);
        gain.gain.exponentialRampToValueAtTime(0.001, start + 0.28);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(start);
        osc.stop(start + 0.3);
      });
    } catch {}
  };

  const toggleWakeLock = async () => {
    try {
      if (wakeLockActive && wakeLockRef.current) {
        await wakeLockRef.current.release();
        wakeLockRef.current = null;
        setWakeLockActive(false);
        return;
      }
      if ("wakeLock" in navigator) {
        wakeLockRef.current = await (navigator as any).wakeLock.request("screen");
        wakeLockRef.current.addEventListener("release", () => setWakeLockActive(false));
        setWakeLockActive(true);
      }
    } catch {
      setWakeLockActive(false);
    }
  };

  const computeSignature = (
    list: SanitizedProductionOrder[],
    delivCount: number,
    incDel: boolean,
    cols?: ProductionStageColumnDef[],
    title?: string,
    team?: ProductionTeamMember[],
    lib?: CutFileLibraryItem[]
  ) => {
    try {
      return JSON.stringify({
        incDel,
        delivCount,
        title,
        libLen: (lib || []).length,
        libUp: (lib || [])[0]?.updatedAt || "",
        cols: (cols || []).map(
          (c, i) =>
            `${i}:${c.key}:${c.title}:${c.shortTitle || ""}:${c.subtitle || ""}:${c.colorPreset || ""}:${c.wipLimit ?? ""}:${c.collapsed ? "1" : "0"}`
        ),
        team: (team || []).map((t) => `${t.id}:${t.name}:${t.active}:${t.dailyHours}:${t.efficiencyFactor}`),
        rows: list.map((o) => ({
          id: o.$id,
          cn: o.customer_name,
          st: o.status,
          ps: o.production_stage,
          so: o.delivery_address?.executionOrder?.sortOrder,
          cs: o.delivery_address?.executionOrder?.cardStatus,
          csn: o.delivery_address?.executionOrder?.cardStatusNote,
          mpl: o.delivery_address?.executionOrder?.manualPredictedLocal,
          mpa: o.delivery_address?.executionOrder?.manualPredictedAt,
          paid: o.is_payment_confirmed,
          up: o.delivery_address?.executionOrder?.updatedAt,
          sh: o.delivery_address?.executionOrder?.stageHistory?.length,
          aud: o.delivery_address?.executionOrder?.auditLog?.[0]?.id,
          audLen: o.delivery_address?.executionOrder?.auditLog?.length,
          cuts: o.delivery_address?.executionOrder?.cutFiles?.length,
          tags: JSON.stringify(o.delivery_address?.executionOrder?.odooTagNames || []),
          oprio: o.delivery_address?.executionOrder?.odooPriority || "",
          oddl:
            o.delivery_address?.executionOrder?.odooDateDeadline ||
            o.delivery_address?.executionOrder?.deadlineDate ||
            "",
          ohtml: (o.delivery_address?.executionOrder?.odooDescriptionHtml || "").length,
          oatt: (o.delivery_address?.executionOrder?.odooAttachments || []).length,
          ctags: JSON.stringify(o.delivery_address?.executionOrder?.customTags || []),
          it: (o.items || []).map(
            (it) =>
              `${it.quantity}:${it.cabinet_name}:${it.color_name}:${it.monitor_name || ""}:${it.printer_name || ""}:${it.reader_name || ""}`
          ),
          dc: o.delivery_address?.executionOrder?.delayCause,
          di: o.delivery_address?.executionOrder?.delayIncidents?.length,
          tmRun: o.delivery_address?.executionOrder?.workTimer?.runningSince,
          tmAcc: o.delivery_address?.executionOrder?.workTimer?.accumulatedActiveMs,
          mem: (o.delivery_address?.executionOrder?.assignedMembers || []).map((m: any) => m.memberId),
          chk: o.delivery_address?.executionOrder?.trelloCard?.checklist?.length,
          cmt: o.delivery_address?.executionOrder?.trelloCard?.comments?.length,
        })),
      });
    } catch {
      return String(Date.now());
    }
  };

  const loadProductionOrders = async (options?: {
    silent?: boolean;
    incDeliv?: boolean;
    forceApply?: boolean;
  }) => {
    const isSilent = Boolean(options?.silent);
    const forceApply = Boolean(options?.forceApply);
    const incDeliv = options?.incDeliv ?? includeDelivered;
    const reqEpoch = mutationEpochRef.current;
    if (!isSilent && orders.length === 0) setIsLoadingOrders(true);

    try {
      const res = await fetch(
        `/api/production/orders${incDeliv ? "?includeDelivered=1" : ""}`,
        { cache: "no-store" }
      );
      if (res.status === 401) {
        setIsAuthenticated(false);
        return;
      }
      const json = await res.json();
      if (!json.ok) return;

      // Descarta resposta silenciosa iniciada antes de uma alteração local ou enquanto há mutação em voo sem trava aplicada
      if (isSilent && !forceApply && reqEpoch !== mutationEpochRef.current) {
        return;
      }

      const rawList: SanitizedProductionOrder[] = json.orders || [];
      const filteredRawList = rawList.filter(
        (o) =>
          !isFactoryHiddenStage(o.production_stage) &&
          !isFactoryHiddenStage(o.delivery_address?.executionOrder?.productionStage)
      );
      const list = applyPendingLocksToOrders(filteredRawList);
      if (json.odooAutoSync) {
        setOdooAutoSyncEnabled(Boolean(json.odooAutoSync.enabled));
        if (json.odooAutoSync.lastSyncedAt) {
          const dt = new Date(json.odooAutoSync.lastSyncedAt);
          if (!Number.isNaN(dt.getTime())) {
            setLastOdooAutoSyncStr(
              dt.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })
            );
          }
        }
      }
      setCanOpenAdmin((prev) => (prev === Boolean(json.canOpenAdmin) ? prev : Boolean(json.canOpenAdmin)));
      if (json.userKey && String(json.userKey) !== userKeyRef.current) {
        setUserKey(String(json.userKey));
      }
      if (json.username) {
        const nextUname = String(json.username);
        setCurrentUsername((prev) => (prev === nextUname ? prev : nextUname));
      }
      if (json.operatorLabel) {
        const nextOpLabel = String(json.operatorLabel);
        setOperatorName((prev) => (prev === nextOpLabel ? prev : nextOpLabel));
      }
      if (Array.isArray(json.workshopUsers)) {
        const incomingUsers: ProductionWorkshopUserPublic[] = json.workshopUsers;
        setWorkshopUsers((prev) =>
          JSON.stringify(prev) === JSON.stringify(incomingUsers) ? prev : incomingUsers
        );
      }
      // Hidrata dobras do usuário APENAS no carregamento inicial (ou troca de login), NUNCA sobrescrevendo a tela em polls silenciosos
      if (
        json.userPreferences?.collapsedColumns &&
        !hasHydratedPrefsOnceRef.current &&
        prefsInFlightCountRef.current === 0 &&
        Date.now() - lastLocalPrefsMutatedAtMsRef.current > 15_000
      ) {
        hasHydratedPrefsOnceRef.current = true;
        const incomingCollapsed = json.userPreferences.collapsedColumns;
        userCollapsedColumnsRef.current = incomingCollapsed;
        setUserCollapsedColumns(incomingCollapsed);
      }
      const nextBoardTitle = json.boardTitle || boardTitle;
      if (json.boardTitle && json.boardTitle !== boardTitle) {
        setBoardTitle(json.boardTitle);
      }
      const nextCols =
        Array.isArray(json.columns) && json.columns.length > 0
          ? filterFactoryVisibleColumns(json.columns)
          : columns;
      if (
        Array.isArray(json.columns) &&
        json.columns.length > 0 &&
        inFlightMutationsRef.current === 0
      ) {
        setColumns((prev) =>
          JSON.stringify(prev) === JSON.stringify(nextCols) ? prev : nextCols
        );
      }
      const nextTeam = Array.isArray(json.teamMembers) ? json.teamMembers : teamMembers;
      if (Array.isArray(json.teamMembers)) {
        setTeamMembers((prev) =>
          JSON.stringify(prev) === JSON.stringify(nextTeam) ? prev : nextTeam
        );
      }
      const nextLibrary: CutFileLibraryItem[] = Array.isArray(json.cutFileLibrary)
        ? json.cutFileLibrary
        : cutFileLibrary;
      if (Array.isArray(json.cutFileLibrary)) {
        setCutFileLibrary((prev) =>
          prev.length === nextLibrary.length &&
          (prev[0]?.updatedAt || "") === (nextLibrary[0]?.updatedAt || "")
            ? prev
            : nextLibrary
        );
      }
      if (typeof json.deliveredCount === "number") {
        const nextDeliv = json.deliveredCount;
        setDeliveredCount((prev) => (prev === nextDeliv ? prev : nextDeliv));
      }

      if (knownIdsRef.current.size > 0 && list.length > 0 && soundEnabled) {
        const brandNew = list.filter((o) => o.$id && !knownIdsRef.current.has(o.$id));
        if (brandNew.length > 0) {
          playWorkshopChime();
          setFeedbackMsg({
            type: "ok",
            text: `🔔 Novo pedido entrou na Marcenaria: ${brandNew[0].customer_name} (${brandNew[0].order_number})!`,
          });
          setTimeout(() => setFeedbackMsg(null), 6000);
        }
      }
      list.forEach((o) => {
        if (o.$id) knownIdsRef.current.add(o.$id);
      });

      const nextSig = computeSignature(
        list,
        json.deliveredCount || 0,
        incDeliv,
        nextCols,
        nextBoardTitle,
        nextTeam,
        nextLibrary
      );
      if ((!isSilent || forceApply || nextSig !== signatureRef.current) && nextSig !== signatureRef.current) {
        signatureRef.current = nextSig;
        setOrders(list);
        setLastSyncTimeStr(
          new Date().toLocaleTimeString("pt-BR", {
            hour: "2-digit",
            minute: "2-digit",
            second: "2-digit",
          })
        );
        try {
          localStorage.setItem(OFFLINE_CACHE_KEY, JSON.stringify(list));
        } catch {}
        try {
          const queueCount = list.filter(
            (o) =>
              o.production_stage === "pre_production" ||
              o.production_stage === "pre_production_paulo"
          ).length;
          if ("setAppBadge" in navigator) {
            if (queueCount > 0) (navigator as any).setAppBadge(queueCount).catch(() => {});
            else (navigator as any).clearAppBadge?.().catch(() => {});
          }
        } catch {}
      }
    } catch {
      // Mantém cache offline em falha de rede
    } finally {
      setIsLoadingOrders(false);
    }
  };

  useEffect(() => {
    try {
      const savedTheme = localStorage.getItem(THEME_STORAGE_KEY);
      if (savedTheme === "light" || savedTheme === "dark") setTheme(savedTheme);
      const savedOp = localStorage.getItem(OPERATOR_STORAGE_KEY);
      if (savedOp) setOperatorName(savedOp);
      const savedLoginUser = localStorage.getItem(LOGIN_USERNAME_STORAGE_KEY);
      if (savedLoginUser) setLoginUsername(savedLoginUser);
      const savedCleanTop = localStorage.getItem(CLEAN_TOP_STORAGE_KEY);
      if (savedCleanTop === "1") setCleanTopMode(true);
      const cached = localStorage.getItem(OFFLINE_CACHE_KEY);
      if (cached) {
        const parsed = JSON.parse(cached);
        if (Array.isArray(parsed)) {
          const cleanedCached = parsed
            .filter(
              (o: SanitizedProductionOrder) =>
                o &&
                !isFactoryHiddenStage(o.production_stage) &&
                !isFactoryHiddenStage(o.delivery_address?.executionOrder?.productionStage)
            )
            .map((o: SanitizedProductionOrder) => ({
              ...o,
              customer_name:
                scrubFactorySensitiveText(o.customer_name) || "Cliente não informado",
              delivery_address: o.delivery_address
                ? {
                    ...o.delivery_address,
                    customerNotes: o.delivery_address.customerNotes
                      ? scrubFactorySensitiveText(o.delivery_address.customerNotes) || null
                      : null,
                  }
                : null,
            }));
          setOrders(cleanedCached);
          cleanedCached.forEach((o: SanitizedProductionOrder) => {
            if (o.$id) knownIdsRef.current.add(o.$id);
          });
        }
      }
    } catch {}

    setIsOnline(typeof navigator !== "undefined" ? navigator.onLine : true);
    const onOnline = () => setIsOnline(true);
    const onOffline = () => setIsOnline(false);
    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);

    setCanNativeFullscreen(
      typeof document !== "undefined" && Boolean(document.fullscreenEnabled)
    );
    const onFullscreenChange = () => {
      setIsNativeFullscreen(Boolean(document.fullscreenElement));
    };
    document.addEventListener("fullscreenchange", onFullscreenChange);

    const standaloneCheck =
      window.matchMedia?.("(display-mode: standalone)").matches ||
      (window.navigator as any)?.standalone === true;
    setIsStandalone(Boolean(standaloneCheck));

    const handleBeforeInstall = (e: any) => {
      e.preventDefault();
      setInstallPrompt(e);
    };
    window.addEventListener("beforeinstallprompt", handleBeforeInstall);

    if ("serviceWorker" in navigator) {
      navigator.serviceWorker.register("/sw.js", { scope: "/" }).catch(() => {});
    }

    fetch("/api/production/auth")
      .then((r) => r.json())
      .then((data) => {
        if (Array.isArray(data.profiles)) {
          setWorkshopUsers(data.profiles);
        }
        setCanEnterAsAdmin(Boolean(data.canEnterAsAdmin));
        setCanEnterWithGoogle(Boolean(data.canEnterWithGoogle ?? data.canEnterAsAdmin));
        setGoogleRole(data.googleRole || (data.canEnterAsAdmin ? "admin" : null));
        setAdminDisplayName(data.adminDisplayName || null);
        if (data.ok && data.authenticated) {
          setIsAuthenticated(true);
          setRole(data.role || "production");
          setCanOpenAdmin(data.role === "admin");
          if (data.userKey) setUserKey(String(data.userKey));
          if (data.username) setCurrentUsername(String(data.username));
          if (data.operatorLabel) setOperatorName(String(data.operatorLabel));
          if (data.userPreferences?.collapsedColumns) {
            hasHydratedPrefsOnceRef.current = true;
            userCollapsedColumnsRef.current = data.userPreferences.collapsedColumns;
            setUserCollapsedColumns(data.userPreferences.collapsedColumns);
          }
          if (data.boardTitle) setBoardTitle(data.boardTitle);
          loadProductionOrders();
        } else {
          setIsAuthenticated(false);
        }
      })
      .catch(() => setIsAuthenticated(false));

    return () => {
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
      document.removeEventListener("fullscreenchange", onFullscreenChange);
      window.removeEventListener("beforeinstallprompt", handleBeforeInstall);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!isAuthenticated) {
      setIsRealtimeConnected(false);
      return;
    }

    let disposed = false;
    let es: EventSource | null = null;
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
    let refreshDebounce: ReturnType<typeof setTimeout> | null = null;

    const triggerRealtimeReload = () => {
      if (disposed) return;
      if (refreshDebounce) clearTimeout(refreshDebounce);
      refreshDebounce = setTimeout(() => {
        if (!disposed && navigator.onLine) {
          void loadProductionOrders({ silent: true, forceApply: true });
        }
      }, 90);
    };

    const connectSse = () => {
      if (disposed || typeof EventSource === "undefined") return;
      try {
        es = new EventSource("/api/production/stream");

        es.addEventListener("connected", (evt: MessageEvent) => {
          if (disposed) return;
          setIsRealtimeConnected(true);
          try {
            const payload = JSON.parse(evt.data);
            if (typeof payload?.connectedClients === "number") {
              setLiveTerminalsCount(Math.max(1, payload.connectedClients));
            }
          } catch {}
        });

        es.addEventListener("presence", (evt: MessageEvent) => {
          if (disposed) return;
          try {
            const payload = JSON.parse(evt.data);
            if (typeof payload?.connectedClients === "number") {
              setLiveTerminalsCount(Math.max(1, payload.connectedClients));
            }
          } catch {}
        });

        es.addEventListener("production_update", (evt: MessageEvent) => {
          if (disposed) return;
          setIsRealtimeConnected(true);
          try {
            const payload = JSON.parse(evt.data);
            if (typeof payload?.connectedClients === "number") {
              setLiveTerminalsCount(Math.max(1, payload.connectedClients));
            }
            const isFromOtherTerminal =
              !payload?.actorUserKey ||
              payload.actorUserKey !== userKeyRef.current ||
              payload.type === "odoo_synced";
            if (payload?.summary && isFromOtherTerminal) {
              const timeStr = new Date(payload.at || Date.now()).toLocaleTimeString("pt-BR", {
                hour: "2-digit",
                minute: "2-digit",
              });
              setRealtimeToast(`${payload.summary} • ${timeStr}`);
              if (realtimeToastTimerRef.current) clearTimeout(realtimeToastTimerRef.current);
              realtimeToastTimerRef.current = setTimeout(() => setRealtimeToast(null), 4500);
            }
            if (!isFromOtherTerminal && inFlightMutationsRef.current > 0) {
              return;
            }
          } catch {}
          triggerRealtimeReload();
        });

        es.onerror = () => {
          setIsRealtimeConnected(false);
          try {
            es?.close();
          } catch {}
          es = null;
          if (!disposed) {
            reconnectTimer = setTimeout(connectSse, 3000);
          }
        };
      } catch {
        setIsRealtimeConnected(false);
      }
    };

    connectSse();

    const onVisibilityOrFocus = () => {
      const now = Date.now();
      if (
        document.visibilityState === "visible" &&
        navigator.onLine &&
        inFlightMutationsRef.current === 0 &&
        prefsInFlightCountRef.current === 0 &&
        now - lastFocusSyncAtMsRef.current > 12_000
      ) {
        lastFocusSyncAtMsRef.current = now;
        void loadProductionOrders({ silent: true });
      }
    };
    window.addEventListener("focus", onVisibilityOrFocus);
    document.addEventListener("visibilitychange", onVisibilityOrFocus);

    const timer = setInterval(() => {
      if (
        document.visibilityState === "visible" &&
        navigator.onLine &&
        inFlightMutationsRef.current === 0 &&
        prefsInFlightCountRef.current === 0
      ) {
        void loadProductionOrders({ silent: true });
      }
    }, 20000);

    // Heartbeat de sincronismo automático com o Odoo a cada 10 minutos (coalescido no servidor)
    const odooAutoTimer = setInterval(() => {
      if (!navigator.onLine || inFlightMutationsRef.current > 0) return;
      void fetch("/api/production/odoo/sync", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          auto: true,
          syncColumnsLayout: false,
          createMissingFromOdoo: true,
          moveMissingActiveToDispatched: true,
        }),
      })
        .then((r) => r.json())
        .then((json) => {
          if (json?.ok && !json?.skipped) {
            void loadProductionOrders({ silent: true });
          }
          if (json?.autoSync?.lastSyncedAt) {
            const dt = new Date(json.autoSync.lastSyncedAt);
            if (!Number.isNaN(dt.getTime())) {
              setLastOdooAutoSyncStr(
                dt.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })
              );
            }
          }
        })
        .catch(() => {});
    }, 10 * 60 * 1000);

    const flushStoredPendingMoves = () => {
      if (!navigator.onLine || inFlightMutationsRef.current > 0) return;
      try {
        const raw = localStorage.getItem(PENDING_STAGE_MOVES_STORAGE_KEY);
        if (!raw) return;
        const parsed = JSON.parse(raw);
        if (!parsed || typeof parsed !== "object") return;
        const entries = Object.entries(parsed) as Array<
          [string, { targetStage: ProductionStageKey; sortOrder?: number; at: number }]
        >;
        const now = Date.now();
        for (const [oid, item] of entries) {
          if (!item?.targetStage || now - (item.at || 0) > 12 * 60 * 60 * 1000) {
            removePendingMoveFromStorage(oid);
            continue;
          }
          void handleMoveStage(oid, item.targetStage, item.sortOrder);
        }
      } catch {}
    };

    window.addEventListener("online", flushStoredPendingMoves);
    const replayBootTimer = setTimeout(flushStoredPendingMoves, 1800);

    return () => {
      disposed = true;
      clearInterval(timer);
      clearInterval(odooAutoTimer);
      clearTimeout(replayBootTimer);
      if (reconnectTimer) clearTimeout(reconnectTimer);
      if (refreshDebounce) clearTimeout(refreshDebounce);
      window.removeEventListener("focus", onVisibilityOrFocus);
      window.removeEventListener("online", flushStoredPendingMoves);
      document.removeEventListener("visibilitychange", onVisibilityOrFocus);
      try {
        es?.close();
      } catch {}
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isAuthenticated, includeDelivered, soundEnabled]);

  const applyAuthenticatedAuthResponse = async (json: any) => {
    setIsAuthenticated(true);
    setRole(json.role || "production");
    setCanOpenAdmin(json.role === "admin");
    if (typeof json.canEnterAsAdmin === "boolean") setCanEnterAsAdmin(json.canEnterAsAdmin);
    if (typeof json.canEnterWithGoogle === "boolean") setCanEnterWithGoogle(json.canEnterWithGoogle);
    if (json.googleRole) setGoogleRole(json.googleRole);
    if (json.adminDisplayName !== undefined) setAdminDisplayName(json.adminDisplayName);
    if (json.userKey) setUserKey(String(json.userKey));
    if (json.username) setCurrentUsername(String(json.username));
    const displayOp = String(json.operatorLabel || operatorName || "Marcenaria CNC");
    setOperatorName(displayOp);
    const nextPrefs = json.userPreferences?.collapsedColumns || {};
    hasHydratedPrefsOnceRef.current = true;
    userCollapsedColumnsRef.current = nextPrefs;
    setUserCollapsedColumns(nextPrefs);
    if (Array.isArray(json.profiles)) setWorkshopUsers(json.profiles);
    try {
      localStorage.setItem(OPERATOR_STORAGE_KEY, displayOp);
      if (json.username) localStorage.setItem(LOGIN_USERNAME_STORAGE_KEY, String(json.username));
    } catch {}
    await loadProductionOrders();
  };

  const handleLoginSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoginError("");
    setIsLoggingIn(true);
    try {
      const selectedProfile = workshopUsers.find((u) => u.username === loginUsername);
      const cleanOp =
        selectedProfile?.displayName || operatorName.trim() || "Marcenaria CNC";

      const res = await fetch("/api/production/auth", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          username: loginUsername.trim(),
          pin: pinInput,
          operatorLabel: cleanOp,
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.ok) {
        setLoginError(json.error || "PIN incorreto.");
        return;
      }
      setPinInput("");
      await applyAuthenticatedAuthResponse(json);
    } catch (err: any) {
      setLoginError(err?.message || "Erro de conexão.");
    } finally {
      setIsLoggingIn(false);
    }
  };

  const handleSwitchWorkshopUser = async (params: { username: string; pin: string }) => {
    const profile = workshopUsers.find((u) => u.username === params.username);
    const res = await fetch("/api/production/auth", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        username: params.username,
        pin: params.pin,
        operatorLabel: profile?.displayName || params.username,
      }),
    });
    const json = await res.json();
    if (!res.ok || !json.ok) {
      throw new Error(json.error || "Credenciais incorretas.");
    }
    await applyAuthenticatedAuthResponse(json);
    setFeedbackMsg({
      type: "ok",
      text: `👤 Login alternado para ${json.operatorLabel} — dobras pessoais carregadas!`,
    });
    setTimeout(() => setFeedbackMsg(null), 3500);
  };

  const handleSwitchToAdmin = async () => {
    const res = await fetch("/api/production/auth", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ mode: canEnterWithGoogle ? "google" : "admin" }),
    });
    const json = await res.json();
    if (res.ok && json.ok) {
      await applyAuthenticatedAuthResponse(json);
      setFeedbackMsg({
        type: "ok",
        text: `🛡️ Alternado para ${json.operatorLabel} (${json.role === "admin" ? "Admin Google" : "Conta Google Marcenaria"})!`,
      });
      setTimeout(() => setFeedbackMsg(null), 3500);
    }
  };

  const handleGoogleLoginSuccess = async () => {
    setLoginError("");
    setIsLoggingIn(true);
    try {
      const res = await fetch("/api/production/auth", { cache: "no-store" });
      const json = await res.json();
      if (res.ok && json.ok && json.authenticated) {
        await applyAuthenticatedAuthResponse(json);
        return;
      }
      setLoginError(
        "Esta Conta Google não está autorizada para a Marcenaria CNC (peça ao Admin para cadastrar em Acessos Google)."
      );
    } catch {
      setLoginError("Falha ao validar sua Conta Google na Marcenaria.");
    } finally {
      setIsLoggingIn(false);
    }
  };

  const handleCopyMarcenariaLink = async () => {
    try {
      const origin =
        typeof window !== "undefined" && window.location?.origin
          ? window.location.origin.replace(/\/$/, "")
          : "https://totem.xpointsolucoes.com.br";
      const link = `${origin}/producao`;
      await navigator.clipboard.writeText(link);
      setCopiedPageLink(true);
      setFeedbackMsg({
        type: "ok",
        text: `🔗 Link da Marcenaria copiado: ${link}`,
      });
      setTimeout(() => setCopiedPageLink(false), 2600);
      setTimeout(() => setFeedbackMsg(null), 3500);
    } catch {}
  };

  const handleRefreshWorkshopUsers = async () => {
    try {
      const res = await fetch("/api/production/users", { cache: "no-store" });
      const json = await res.json();
      if (res.ok && json.ok && Array.isArray(json.users)) {
        setWorkshopUsers(json.users);
      }
    } catch {}
  };

  const handleMoveStage = async (
    orderId: string,
    targetStage: ProductionStageKey,
    targetSortOrder?: number
  ) => {
    mutationEpochRef.current += 1;
    inFlightMutationsRef.current += 1;

    // Trava inquebrável: garante que nenhum polling ou SSE puxe o card de volta para a lista antiga após soltar
    pendingOrderLocksRef.current.set(orderId, {
      productionStage: targetStage,
      ...(typeof targetSortOrder === "number" ? { sortOrder: targetSortOrder } : {}),
      inFlight: true,
      lockedUntilMs: Date.now() + 30_000,
    });
    persistPendingMoveToStorage(orderId, targetStage, targetSortOrder);

    let previousStageBeforeMove: ProductionStageKey | null = null;
    setOrders((curr) => {
      const nextList = curr.map((o) => {
        if (o.$id !== orderId) return o;
        previousStageBeforeMove = o.production_stage;
        return {
          ...o,
          production_stage: targetStage,
          delivery_address: {
            ...(o.delivery_address || {}),
            executionOrder: {
              ...(o.delivery_address?.executionOrder || {}),
              productionStage: targetStage,
              localStageMovedAt: new Date().toISOString(),
              ...(typeof targetSortOrder === "number"
                ? {
                    sortOrder: targetSortOrder,
                    odooSequence: targetSortOrder,
                  }
                : {}),
            },
          },
        };
      });
      signatureRef.current = computeSignature(
        nextList,
        deliveredCount,
        includeDelivered,
        columns,
        boardTitle,
        teamMembers,
        cutFileLibrary
      );
      try {
        localStorage.setItem(OFFLINE_CACHE_KEY, JSON.stringify(nextList));
      } catch {}
      return nextList;
    });

    const retryDelaysMs = [0, 700, 1800, 3500];
    let lastBusinessError: { status: number; message: string } | null = null;
    let succeededOrder: SanitizedProductionOrder | null = null;

    try {
      for (let attempt = 0; attempt < retryDelaysMs.length; attempt++) {
        if (retryDelaysMs[attempt] > 0) {
          await new Promise((r) => setTimeout(r, retryDelaysMs[attempt]));
        }
        try {
          const res = await fetch(`/api/production/orders/${orderId}`, {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              productionStage: targetStage,
              ...(typeof targetSortOrder === "number" ? { sortOrder: targetSortOrder } : {}),
              operatorName,
            }),
          });
          const json = await res.json().catch(() => ({}));
          if (res.ok && json.ok) {
            succeededOrder = json.order || null;
            lastBusinessError = null;
            break;
          }
          // APENAS bloqueio explícito de regra comercial (403/409: orçamento ainda não pago) reverte o movimento; 404/408/429/5xx retentam sem perder a ação
          if (res.status === 403 || res.status === 409) {
            lastBusinessError = {
              status: res.status,
              message: json.error || "Não foi possível mover este card.",
            };
            break;
          }
        } catch {
          // Tentará novamente no próximo ciclo de retry
        }
      }

      if (lastBusinessError) {
        pendingOrderLocksRef.current.delete(orderId);
        removePendingMoveFromStorage(orderId);
        if (previousStageBeforeMove) {
          const rollbackStage = previousStageBeforeMove;
          setOrders((curr) => {
            const rolledBack = curr.map((o) =>
              o.$id === orderId ? { ...o, production_stage: rollbackStage } : o
            );
            signatureRef.current = computeSignature(
              rolledBack,
              deliveredCount,
              includeDelivered,
              columns,
              boardTitle,
              teamMembers,
              cutFileLibrary
            );
            return rolledBack;
          });
        }
        setFeedbackMsg({
          type: "error",
          text: lastBusinessError.message,
        });
        setTimeout(() => setFeedbackMsg(null), 5000);
        return;
      }

      if (succeededOrder) {
        removePendingMoveFromStorage(orderId);
        // Mantém escudo pós-commit por 15s contra respostas GET antigas fora de ordem
        pendingOrderLocksRef.current.set(orderId, {
          productionStage: targetStage,
          ...(typeof targetSortOrder === "number" ? { sortOrder: targetSortOrder } : {}),
          inFlight: false,
          lockedUntilMs: Date.now() + 15_000,
        });

        const confirmedOrder = succeededOrder;
        setOrders((curr) => {
          const nextList = curr.map((o) => {
            if (o.$id !== orderId) return o;
            return {
              ...confirmedOrder,
              production_stage: targetStage,
              delivery_address: {
                ...(confirmedOrder.delivery_address || {}),
                executionOrder: {
                  ...(confirmedOrder.delivery_address?.executionOrder || {}),
                  productionStage: targetStage,
                  ...(typeof targetSortOrder === "number"
                    ? {
                        sortOrder: targetSortOrder,
                        odooSequence: targetSortOrder,
                      }
                    : {}),
                },
              },
            };
          });
          signatureRef.current = computeSignature(
            nextList,
            deliveredCount,
            includeDelivered,
            columns,
            boardTitle,
            teamMembers,
            cutFileLibrary
          );
          try {
            localStorage.setItem(OFFLINE_CACHE_KEY, JSON.stringify(nextList));
          } catch {}
          return nextList;
        });
        return;
      }

      // Se a rede oscilou nas 3 tentativas, NÃO desfaz o movimento do operador: mantém na nova lista e reenvia assim que estabilizar
      pendingOrderLocksRef.current.set(orderId, {
        productionStage: targetStage,
        ...(typeof targetSortOrder === "number" ? { sortOrder: targetSortOrder } : {}),
        inFlight: false,
        lockedUntilMs: Date.now() + 120_000,
      });
      setFeedbackMsg({
        type: "ok",
        text: "⚡ Card mantido na nova lista — sincronizando confirmação em segundo plano...",
      });
      setTimeout(() => setFeedbackMsg(null), 4000);
    } finally {
      inFlightMutationsRef.current = Math.max(0, inFlightMutationsRef.current - 1);
    }
  };

  const handleSaveMetadata = async (
    orderId: string,
    payload: {
      trelloCard?: Record<string, any>;
      executionOrderPatch?: Record<string, any>;
      cardFieldsPatch?: Record<string, any>;
      itemsPatch?: any[];
      itemSpecPatch?: Record<string, any>;
    }
  ) => {
    mutationEpochRef.current += 1;
    const prevSnapshot = orders;
    if (payload.executionOrderPatch) {
      setOrders((curr) =>
        curr.map((o) =>
          o.$id === orderId
            ? {
                ...o,
                delivery_address: {
                  ...(o.delivery_address || {}),
                  executionOrder: {
                    ...(o.delivery_address?.executionOrder || {}),
                    ...payload.executionOrderPatch,
                  },
                },
              }
            : o
        )
      );
    }

    const res = await fetch(`/api/production/orders/${orderId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        ...payload,
        operatorName,
      }),
    });
    const json = await res.json();
    if (!res.ok || !json.ok) {
      setOrders(prevSnapshot);
      const msg = json?.error || "Não foi possível salvar os dados do card.";
      setFeedbackMsg({ type: "error", text: msg });
      setTimeout(() => setFeedbackMsg(null), 4500);
      throw new Error(msg);
    }
    if (json.order) {
      setOrders((curr) => curr.map((o) => (o.$id === orderId ? json.order : o)));
    }
  };

  const handleQuickEditItemSpecs = async (
    orderId: string,
    patch: {
      itemIndex?: number;
      cabinetName?: string;
      colorName?: string;
      monitorName?: string;
      printerName?: string;
      readerName?: string;
    }
  ) => {
    mutationEpochRef.current += 1;
    const res = await fetch(`/api/production/orders/${orderId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        itemSpecPatch: patch,
        operatorName,
      }),
    });
    const json = await res.json();
    if (!res.ok || !json.ok || !json.order) {
      throw new Error(json?.error || "Não foi possível salvar especificação do card.");
    }
    setOrders((curr) => curr.map((o) => (o.$id === orderId ? json.order : o)));
    setFeedbackMsg({
      type: "ok",
      text: `✅ Especificações do card #${json.order.order_number} atualizadas e protegidas!`,
    });
    setTimeout(() => setFeedbackMsg(null), 3200);
  };

  const handleUploadCutFiles = async (orderId: string, files: FileList | File[]) => {
    const targetOrder = orders.find((o) => o.$id === orderId);
    const fileArr = Array.from(files || []);
    if (!targetOrder || fileArr.length === 0) return;

    const cardSum = extractProductionCardSummary(targetOrder);
    const firstIt = cardSum.itemsSummary[0];

    const uploaded: any[] = [];
    for (const file of fileArr) {
      const fd = new FormData();
      fd.append("file", file);
      fd.append("fileCategory", "cut_file");
      fd.append("orderId", targetOrder.$id || "");
      fd.append("orderNumber", targetOrder.order_number || "OP");
      fd.append("customerName", targetOrder.customer_name || "");
      fd.append("cabinetName", firstIt?.cabinetName || "");
      fd.append("colorName", firstIt?.color.label || "");
      fd.append("monitorName", firstIt?.monitorShortLabel || "");
      fd.append("printerName", firstIt?.printerShortLabel || "");
      fd.append("operatorName", operatorName || "Marcenaria CNC");
      fd.append("caption", file.name);
      const res = await fetch("/api/production/media", { method: "POST", body: fd });
      const json = await res.json();
      if (json.ok && json.attachment) {
        uploaded.push(json.attachment);
      }
    }

    if (uploaded.length === 0) {
      setFeedbackMsg({
        type: "error",
        text: "Não foi possível enviar o arquivo de corte. Tente novamente.",
      });
      setTimeout(() => setFeedbackMsg(null), 4000);
      return;
    }

    const prevCutFiles = Array.isArray(targetOrder.delivery_address?.executionOrder?.cutFiles)
      ? targetOrder.delivery_address!.executionOrder!.cutFiles
      : [];
    const nextCutFiles = [...uploaded, ...prevCutFiles];

    mutationEpochRef.current += 1;
    const resPatch = await fetch(`/api/production/orders/${orderId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        executionOrderPatch: { cutFiles: nextCutFiles },
        operatorName,
      }),
    });
    const jsonPatch = await resPatch.json();
    if (jsonPatch.ok && jsonPatch.order) {
      setOrders((curr) => curr.map((o) => (o.$id === orderId ? jsonPatch.order : o)));
      if (Array.isArray(jsonPatch.cutFileLibrary)) {
        setCutFileLibrary(jsonPatch.cutFileLibrary);
      }
      setFeedbackMsg({
        type: "ok",
        text: `📐 ${uploaded.length} arquivo(s) salvo(s) no card e indexado(s) na Coleção CNC!`,
      });
      setTimeout(() => setFeedbackMsg(null), 3500);
    }
  };

  const handleUploadCutFilesToLibrary = async (
    files: FileList | File[],
    targetOrderId?: string | null
  ) => {
    if (targetOrderId) {
      await handleUploadCutFiles(targetOrderId, files);
      return;
    }
    const fileArr = Array.from(files || []);
    if (fileArr.length === 0) return;
    let addedCount = 0;
    for (const file of fileArr) {
      const fd = new FormData();
      fd.append("file", file);
      fd.append("fileCategory", "cut_file");
      fd.append("orderNumber", "COLECAO");
      fd.append("operatorName", operatorName || "Marcenaria CNC");
      fd.append("caption", file.name);
      const res = await fetch("/api/production/media", { method: "POST", body: fd });
      const json = await res.json();
      if (json.ok && json.attachment) {
        addedCount++;
      }
    }
    if (addedCount > 0) {
      const libRes = await fetch("/api/production/cut-files/library", { cache: "no-store" });
      const libJson = await libRes.json();
      if (libJson.ok && Array.isArray(libJson.items)) {
        setCutFileLibrary(libJson.items);
      }
      setFeedbackMsg({
        type: "ok",
        text: `📚 ${addedCount} arquivo(s) analisado(s) e adicionado(s) à Coleção CNC!`,
      });
      setTimeout(() => setFeedbackMsg(null), 3500);
    }
  };

  const handleRemoveCutFile = async (orderId: string, cutFileId: string) => {
    const targetOrder = orders.find((o) => o.$id === orderId);
    if (!targetOrder) return;

    const prevSnapshot = orders;
    const rawExec = targetOrder.delivery_address?.executionOrder || {};
    const prevCuts: any[] = Array.isArray(rawExec.cutFiles) ? rawExec.cutFiles : [];
    const prevAtts: any[] = Array.isArray(rawExec.attachments) ? rawExec.attachments : [];

    const matchesTarget = (cf: any) => {
      if (!cf) return false;
      const candidateId = String(
        cf.id || `${cf.fileName || cf.caption || "arquivo-corte.dxf"}_${cf.createdAt || ""}`
      );
      return (
        candidateId === cutFileId ||
        String(cf.storageFileId || "") === cutFileId ||
        String(cf.fileName || "") === cutFileId
      );
    };

    const nextCuts = prevCuts.filter((cf) => !matchesTarget(cf));
    const nextAtts = prevAtts.filter(
      (att) =>
        !(
          (att?.category === "cut_file" || att?.type === "cut_file") &&
          matchesTarget(att)
        )
    );
    const attsChanged = nextAtts.length !== prevAtts.length;

    mutationEpochRef.current += 1;
    setOrders((curr) =>
      curr.map((o) =>
        o.$id === orderId
          ? {
              ...o,
              delivery_address: {
                ...(o.delivery_address || {}),
                executionOrder: {
                  ...(o.delivery_address?.executionOrder || {}),
                  cutFiles: nextCuts,
                  ...(attsChanged ? { attachments: nextAtts } : {}),
                },
              },
            }
          : o
      )
    );

    try {
      const res = await fetch(`/api/production/orders/${orderId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          executionOrderPatch: {
            cutFiles: nextCuts,
            ...(attsChanged ? { attachments: nextAtts } : {}),
          },
          operatorName,
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.ok) {
        setOrders(prevSnapshot);
        setFeedbackMsg({
          type: "error",
          text: json.error || "Não foi possível remover o arquivo de corte.",
        });
        setTimeout(() => setFeedbackMsg(null), 4000);
        return;
      }
      if (json.order) {
        setOrders((curr) => curr.map((o) => (o.$id === orderId ? json.order : o)));
      }
      setFeedbackMsg({
        type: "ok",
        text: "🗑️ Arquivo de corte removido deste card!",
      });
      setTimeout(() => setFeedbackMsg(null), 3200);
    } catch {
      setOrders(prevSnapshot);
      setFeedbackMsg({
        type: "error",
        text: "Falha de conexão ao remover arquivo de corte.",
      });
      setTimeout(() => setFeedbackMsg(null), 4000);
    }
  };

  const handleAttachLibraryCutFile = async (
    orderId: string,
    libraryItem: CutFileLibraryItem
  ) => {
    mutationEpochRef.current += 1;
    const res = await fetch("/api/production/cut-files/library", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "attach_to_order",
        orderId,
        libraryItemId: libraryItem.id,
      }),
    });
    const json = await res.json();
    if (!res.ok || !json.ok) {
      const msg = json.error || "Não foi possível vincular o arquivo ao card.";
      setFeedbackMsg({ type: "error", text: msg });
      setTimeout(() => setFeedbackMsg(null), 4500);
      throw new Error(msg);
    }
    if (json.order) {
      setOrders((curr) => curr.map((o) => (o.$id === orderId ? json.order : o)));
    }
    if (Array.isArray(json.cutFileLibrary)) {
      setCutFileLibrary(json.cutFileLibrary);
    }
    setFeedbackMsg({
      type: "ok",
      text: `📐 Arquivo "${libraryItem.fileName}" vinculado ao card!`,
    });
    setTimeout(() => setFeedbackMsg(null), 3500);
  };

  const handleUpdateCutFileLibraryItem = async (
    id: string,
    patch: Partial<CutFileLibraryItem>
  ) => {
    const res = await fetch("/api/production/cut-files/library", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id, patch }),
    });
    const json = await res.json();
    if (!res.ok || !json.ok) {
      const msg = json.error || "Falha ao salvar alterações na coleção.";
      setFeedbackMsg({ type: "error", text: msg });
      setTimeout(() => setFeedbackMsg(null), 4500);
      throw new Error(msg);
    }
    if (Array.isArray(json.items)) {
      setCutFileLibrary(json.items);
    }
    setFeedbackMsg({
      type: "ok",
      text: "✅ Ficha técnica do arquivo atualizada na Coleção CNC!",
    });
    setTimeout(() => setFeedbackMsg(null), 3000);
  };

  const handleDeleteCutFileLibraryItem = async (id: string) => {
    const res = await fetch(
      `/api/production/cut-files/library?id=${encodeURIComponent(id)}`,
      { method: "DELETE" }
    );
    const json = await res.json();
    if (!res.ok || !json.ok) {
      const msg = json.error || "Falha ao remover arquivo da coleção.";
      setFeedbackMsg({ type: "error", text: msg });
      setTimeout(() => setFeedbackMsg(null), 4500);
      throw new Error(msg);
    }
    if (Array.isArray(json.items)) {
      setCutFileLibrary(json.items);
    }
    setFeedbackMsg({
      type: "ok",
      text: "🗑️ Arquivo removido da Coleção CNC.",
    });
    setTimeout(() => setFeedbackMsg(null), 3000);
  };

  const handleSaveColumns = async (
    nextColumns: ProductionStageColumnDef[],
    nextBoardTitle?: string
  ) => {
    mutationEpochRef.current += 1;
    inFlightMutationsRef.current += 1;
    const prevColumnsSnapshot = columns;
    const prevTitleSnapshot = boardTitle;
    setColumns(nextColumns);
    if (typeof nextBoardTitle === "string" && nextBoardTitle.trim()) {
      setBoardTitle(nextBoardTitle.trim());
    }
    try {
      const res = await fetch("/api/production/columns", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          columns: nextColumns,
          ...(typeof nextBoardTitle === "string" && nextBoardTitle.trim()
            ? { boardTitle: nextBoardTitle.trim() }
            : {}),
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.ok) {
        setColumns(prevColumnsSnapshot);
        setBoardTitle(prevTitleSnapshot);
        const msg = json.error || "Não foi possível salvar a configuração das listas.";
        setFeedbackMsg({ type: "error", text: msg });
        setTimeout(() => setFeedbackMsg(null), 5000);
        throw new Error(msg);
      }
      mutationEpochRef.current += 1;
      const appliedCols =
        Array.isArray(json.columns) && json.columns.length > 0
          ? filterFactoryVisibleColumns(json.columns)
          : nextColumns;
      setColumns(appliedCols);
      const appliedTitle = json.boardTitle || nextBoardTitle || boardTitle;
      if (json.boardTitle) setBoardTitle(json.boardTitle);
      signatureRef.current = computeSignature(
        orders,
        deliveredCount,
        includeDelivered,
        appliedCols,
        appliedTitle,
        teamMembers,
        cutFileLibrary
      );
      setFeedbackMsg({
        type: "ok",
        text: `✅ Estrutura atualizada (${appliedCols.length} listas salvas).`,
      });
      setTimeout(() => setFeedbackMsg(null), 3500);
    } finally {
      inFlightMutationsRef.current = Math.max(0, inFlightMutationsRef.current - 1);
    }
  };

  const handleToggleColumnCollapsed = async (
    colKey: string,
    collapsed: boolean,
    fullCollapsedMap?: Record<string, boolean>
  ) => {
    // Salva exclusivamente nas preferências do login atual com mapa completo autoritativo (zero risco de reversão após 5-7s)
    const nextMap: Record<string, boolean> = fullCollapsedMap
      ? { ...fullCollapsedMap }
      : { ...userCollapsedColumnsRef.current, [colKey]: collapsed };
    userCollapsedColumnsRef.current = nextMap;
    hasHydratedPrefsOnceRef.current = true;
    lastLocalPrefsMutatedAtMsRef.current = Date.now();
    setUserCollapsedColumns(nextMap);

    const reqSeq = ++prefsMutationSeqRef.current;
    prefsInFlightCountRef.current += 1;
    try {
      for (const waitMs of [0, 700, 1800]) {
        if (waitMs > 0) await new Promise((r) => setTimeout(r, waitMs));
        if (reqSeq !== prefsMutationSeqRef.current) return;
        try {
          const res = await fetch("/api/production/preferences", {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              collapsedColumns: userCollapsedColumnsRef.current,
              replaceCollapsedColumns: true,
            }),
          });
          const json = await res.json().catch(() => ({}));
          if (res.ok && json.ok) {
            return;
          }
          if (res.status === 401) return;
        } catch {
          // Retenta no próximo ciclo
        }
      }
    } finally {
      prefsInFlightCountRef.current = Math.max(0, prefsInFlightCountRef.current - 1);
    }
  };

  const handleDeleteColumn = async (key: string, moveToStageKey?: string) => {
    const res = await fetch("/api/production/columns", {
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ key, moveToStageKey }),
    });
    const json = await res.json();
    if (!res.ok || !json.ok) {
      const msg = json.error || "Não foi possível excluir a lista.";
      setFeedbackMsg({ type: "error", text: msg });
      setTimeout(() => setFeedbackMsg(null), 5000);
      throw new Error(msg);
    }
    if (Array.isArray(json.columns) && json.columns.length > 0) {
      setColumns(json.columns);
    }
    await loadProductionOrders({ silent: false });
    setFeedbackMsg({
      type: "ok",
      text:
        json.migratedOrders > 0
          ? `✅ Lista removida e ${json.migratedOrders} pedido(s) transferido(s) sem perdas.`
          : "✅ Lista removida com sucesso.",
    });
    setTimeout(() => setFeedbackMsg(null), 4000);
  };

  const handleTimerAction = async (
    orderId: string,
    action: "start" | "pause" | "finish" | "set_start" | "reset",
    opts?: {
      memberId?: string | null;
      memberName?: string | null;
      customStartedAt?: string | null;
      note?: string;
    }
  ) => {
    try {
      const res = await fetch(`/api/production/orders/${orderId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          timerAction: {
            action,
            memberId: opts?.memberId,
            memberName: opts?.memberName || operatorName,
            customStartedAt: opts?.customStartedAt,
            note: opts?.note,
          },
          operatorName,
        }),
      });
      const json = await res.json();
      if (json.ok && json.order) {
        setOrders((curr) => curr.map((o) => (o.$id === orderId ? json.order : o)));
      }
    } catch {}
  };

  const handleUpdateAssignees = async (
    orderId: string,
    assignees: ProductionCardAssignee[]
  ) => {
    try {
      const res = await fetch(`/api/production/orders/${orderId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          assignedMembers: assignees,
          operatorName,
        }),
      });
      const json = await res.json();
      if (json.ok && json.order) {
        setOrders((curr) => curr.map((o) => (o.$id === orderId ? json.order : o)));
      }
    } catch {}
  };

  const handleSaveTeamMembers = async (nextMembers: ProductionTeamMember[]) => {
    const res = await fetch("/api/production/team", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ teamMembers: nextMembers }),
    });
    const json = await res.json();
    if (!res.ok || !json.ok) {
      const msg = json.error || "Não foi possível salvar os membros do time.";
      setFeedbackMsg({ type: "error", text: msg });
      setTimeout(() => setFeedbackMsg(null), 5000);
      throw new Error(msg);
    }
    if (Array.isArray(json.teamMembers)) {
      setTeamMembers(json.teamMembers);
    }
    setFeedbackMsg({
      type: "ok",
      text: `✅ Equipe atualizada (${json.teamMembers?.length || nextMembers.length} membro(s)).`,
    });
    setTimeout(() => setFeedbackMsg(null), 3500);
  };

  const handleSyncOdoo = async () => {
    if (isSyncingOdoo) return;
    setIsSyncingOdoo(true);
    try {
      const res = await fetch("/api/production/odoo/sync", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          syncColumnsLayout: false,
          createMissingFromOdoo: true,
          moveMissingActiveToDispatched: true,
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.ok) {
        setFeedbackMsg({
          type: "error",
          text: json.error || "Não foi possível sincronizar com o Odoo.",
        });
        setTimeout(() => setFeedbackMsg(null), 5000);
        return;
      }
      await loadProductionOrders({ silent: false });
      setFeedbackMsg({
        type: "ok",
        text: `🔄 ${json.message || "Odoo sincronizado com sucesso!"}`,
      });
      setTimeout(() => setFeedbackMsg(null), 5500);
    } catch (err: any) {
      setFeedbackMsg({
        type: "error",
        text: err?.message || "Erro de conexão ao sincronizar com o Odoo.",
      });
      setTimeout(() => setFeedbackMsg(null), 5000);
    } finally {
      setIsSyncingOdoo(false);
    }
  };

  const handleReorderColumn = async (
    stageKey: ProductionStageKey,
    orderedOrderIds: string[]
  ) => {
    mutationEpochRef.current += 1;
    inFlightMutationsRef.current += 1;
    const rankById = new Map(orderedOrderIds.map((id, idx) => [id, idx]));
    const lockUntil = Date.now() + 15_000;
    orderedOrderIds.forEach((oid, idx) => {
      pendingOrderLocksRef.current.set(oid, {
        productionStage: stageKey,
        sortOrder: idx,
        inFlight: true,
        lockedUntilMs: lockUntil,
      });
    });

    setOrders((curr) => {
      const nextList = curr.map((o) => {
        const nextRank = rankById.get(o.$id);
        if (nextRank === undefined) return o;
        return {
          ...o,
          production_stage: stageKey,
          delivery_address: {
            ...(o.delivery_address || {}),
            executionOrder: {
              ...(o.delivery_address?.executionOrder || {}),
              sortOrder: nextRank,
              odooSequence: nextRank,
              productionStage: stageKey,
            },
          },
        };
      });
      signatureRef.current = computeSignature(
        nextList,
        deliveredCount,
        includeDelivered,
        columns,
        boardTitle,
        teamMembers,
        cutFileLibrary
      );
      return nextList;
    });

    try {
      for (const waitMs of [0, 900]) {
        if (waitMs > 0) await new Promise((r) => setTimeout(r, waitMs));
        try {
          const res = await fetch("/api/production/orders/reorder", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ stageKey, orderedOrderIds }),
          });
          const json = await res.json().catch(() => ({}));
          if (res.ok && json.ok) break;
          if (res.status >= 400 && res.status < 500) {
            setFeedbackMsg({
              type: "error",
              text: json.error || "Falha ao salvar nova ordem na coluna.",
            });
            setTimeout(() => setFeedbackMsg(null), 4000);
            break;
          }
        } catch {}
      }
    } finally {
      const grace = Date.now() + 12_000;
      orderedOrderIds.forEach((oid, idx) => {
        const cur = pendingOrderLocksRef.current.get(oid);
        if (cur) {
          pendingOrderLocksRef.current.set(oid, {
            ...cur,
            sortOrder: idx,
            inFlight: false,
            lockedUntilMs: grace,
          });
        }
      });
      inFlightMutationsRef.current = Math.max(0, inFlightMutationsRef.current - 1);
    }
  };

  const handleCreateCard = async (payload: ManualProductionCardPayload) => {
    const res = await fetch("/api/production/orders", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    const json = await res.json();
    if (!res.ok || !json.ok || !json.order) {
      throw new Error(json?.error || "Não foi possível criar o card.");
    }
    setOrders((curr) => {
      const filtered = curr.filter((o) => o.$id !== json.order.$id);
      return payload.insertPosition === "top"
        ? [json.order, ...filtered]
        : [...filtered, json.order];
    });
    if (json.order.$id) knownIdsRef.current.add(json.order.$id);
    setFeedbackMsg({
      type: json.odooWarning ? "error" : "ok",
      text: json.odooWarning
        ? `✅ Card "${json.order.customer_name}" salvo na lista, porém com aviso Odoo: ${json.odooWarning}`
        : `✅ ${json.message || `Card "${json.order.customer_name}" criado e sincronizado com o Odoo!`}`,
    });
    setTimeout(() => setFeedbackMsg(null), 5000);
  };

  const handleLogout = async () => {
    await fetch("/api/production/auth", { method: "DELETE" });
    setIsAuthenticated(false);
    setOrders([]);
  };

  const toggleTheme = () => {
    const next = theme === "dark" ? "light" : "dark";
    setTheme(next);
    try {
      localStorage.setItem(THEME_STORAGE_KEY, next);
    } catch {}
  };

  const toggleCleanTopMode = () => {
    setCleanTopMode((prev) => {
      const next = !prev;
      try {
        localStorage.setItem(CLEAN_TOP_STORAGE_KEY, next ? "1" : "0");
      } catch {}
      return next;
    });
  };

  const enterNativeFullscreen = async () => {
    try {
      if (!document.fullscreenElement && document.documentElement?.requestFullscreen) {
        await document.documentElement.requestFullscreen();
        setIsNativeFullscreen(true);
      }
    } catch {}
  };

  const exitNativeFullscreen = async () => {
    try {
      if (document.fullscreenElement) {
        await document.exitFullscreen();
        setIsNativeFullscreen(false);
      }
    } catch {}
  };

  const toggleNativeFullscreen = async () => {
    if (document.fullscreenElement) {
      await exitNativeFullscreen();
    } else {
      await enterNativeFullscreen();
    }
  };

  if (isAuthenticated === null) {
    return (
      <div className="min-h-screen bg-[#090d16] flex items-center justify-center text-slate-300 gap-3">
        <RefreshCw className="w-6 h-6 animate-spin text-cyan-400" />
        <span className="text-sm font-bold">Carregando PWA da Marcenaria CNC...</span>
      </div>
    );
  }

  // TELA DE ACESSO DA MARCENARIA (APENAS PIN DO CHÃO DE FÁBRICA)
  if (!isAuthenticated) {
    return (
      <div
        className={`min-h-screen ${
          theme === "light" ? "admin-light bg-slate-50 text-slate-900" : "bg-[#090d16] text-slate-100"
        } flex flex-col justify-center items-center px-4 relative overflow-hidden`}
      >
        <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[460px] h-[460px] bg-cyan-500/15 rounded-full blur-[130px] pointer-events-none" />

        <div className="w-full max-w-md bg-slate-900/95 border border-cyan-500/30 rounded-3xl p-7 sm:p-8 backdrop-blur-xl shadow-2xl relative z-10 space-y-6">
          <div className="flex flex-col items-center text-center">
            <div className="w-16 h-16 rounded-2xl bg-gradient-to-tr from-cyan-500 to-emerald-500 flex items-center justify-center shadow-lg shadow-cyan-500/30 mb-4">
              <Factory className="w-8 h-8 text-slate-950" />
            </div>
            <span className="px-3 py-1 rounded-full bg-cyan-500/15 border border-cyan-500/35 text-cyan-300 text-[11px] font-black uppercase tracking-wider mb-2">
              PWA Chão de Fábrica
            </span>
            <h1 className="text-2xl font-black text-white tracking-tight">
              Totem Pro <span className="text-cyan-400">Marcenaria</span>
            </h1>
            <p className="text-xs text-slate-400 mt-1.5 max-w-xs">
              Linha de corte Router CNC, montagem e expedição. Entre com sua Conta Google em 1 clique ou com seu usuário e PIN.
            </p>
          </div>

          {/* Acesso Rápido em 1 Clique com Conta Google */}
          <div className="space-y-3">
            <GoogleLoginButton
              buttonText="Entrar com Conta Google"
              targetRole="production"
              returnTo="/producao"
              onSuccess={handleGoogleLoginSuccess}
              onError={(err) => setLoginError(err)}
            />

            {canEnterWithGoogle && adminDisplayName && (
              <button
                type="button"
                onClick={handleSwitchToAdmin}
                className="w-full min-h-[42px] py-2 bg-indigo-600/25 hover:bg-indigo-600/40 border border-indigo-400/50 text-indigo-200 font-black rounded-xl text-xs flex items-center justify-center gap-2 cursor-pointer"
              >
                <ShieldCheck className="w-4 h-4" />
                <span>
                  Entrar direto como {adminDisplayName} ({googleRole === "admin" ? "Admin" : "Google Marcenaria"})
                </span>
              </button>
            )}

            <div className="relative flex items-center justify-center pt-1">
              <div className="border-t border-slate-800 w-full" />
              <span className="px-3 text-[10px] text-slate-400 font-bold uppercase tracking-wider shrink-0 bg-slate-900 rounded-full">
                ou usuário e PIN da oficina
              </span>
              <div className="border-t border-slate-800 w-full" />
            </div>
          </div>

          <form onSubmit={handleLoginSubmit} className="space-y-4">
            {workshopUsers.length > 0 && (
              <div className="space-y-1.5">
                <span className="block text-[11px] font-bold uppercase text-slate-300">
                  <UserCheck className="w-3.5 h-3.5 inline mr-1 text-cyan-400" />
                  Selecione seu Login (suas dobras ficam salvas só no seu acesso)
                </span>
                <div className="grid grid-cols-2 gap-1.5 max-h-44 overflow-y-auto pr-0.5">
                  {workshopUsers
                    .filter((u) => u.active !== false)
                    .map((u) => {
                      const active = loginUsername.toLowerCase() === u.username.toLowerCase();
                      return (
                        <button
                          key={u.id}
                          type="button"
                          onClick={() => {
                            setLoginUsername(u.username);
                            setOperatorName(u.displayName);
                            setLoginError("");
                          }}
                          className={`min-h-[48px] px-2.5 py-2 rounded-xl border text-left flex items-center gap-2 cursor-pointer transition-all active:scale-95 ${
                            active
                              ? "bg-cyan-500/20 border-cyan-400 text-white ring-2 ring-cyan-400/35"
                              : "bg-slate-950/90 border-slate-800 text-slate-300 hover:border-slate-700"
                          }`}
                        >
                          <span
                            className="w-7 h-7 rounded-lg flex items-center justify-center text-[11px] font-black text-slate-950 shrink-0"
                            style={{ backgroundColor: u.accentHex || "#06b6d4" }}
                          >
                            {computeMemberInitials(u.displayName)}
                          </span>
                          <div className="min-w-0">
                            <p className="text-[11px] font-black leading-tight truncate">
                              {u.displayName.split(" ")[0]}
                            </p>
                            <p className="text-[9px] text-slate-400 truncate">
                              {u.hasCustomPin ? "🔒 Senha próp." : "🔑 PIN oficina"}
                            </p>
                          </div>
                        </button>
                      );
                    })}
                </div>
              </div>
            )}

            <div>
              <label
                htmlFor="production-operator-name"
                className="block text-[11px] font-bold uppercase text-slate-300 mb-1.5"
              >
                <User className="w-3.5 h-3.5 inline mr-1 text-cyan-400" />
                Usuário (Login)
              </label>
              <input
                id="production-operator-name"
                name="username"
                type="text"
                autoComplete="username"
                value={loginUsername}
                onChange={(e) => setLoginUsername(e.target.value)}
                placeholder="Ex: ronaldo, paulo, ivan, bancada"
                className="w-full min-h-[46px] px-4 py-2.5 bg-slate-950 border border-slate-800 rounded-xl text-white font-mono text-sm font-semibold focus:outline-none focus:border-cyan-500"
              />
            </div>

            <div>
              <label
                htmlFor="production-workshop-pin"
                className="block text-[11px] font-bold uppercase text-slate-300 mb-1.5"
              >
                <Lock className="w-3.5 h-3.5 inline mr-1 text-emerald-400" />
                {workshopUsers.find((u) => u.username === loginUsername)?.hasCustomPin
                  ? `Senha / PIN Individual (${workshopUsers.find((u) => u.username === loginUsername)?.displayName})`
                  : "PIN / Senha da Marcenaria"}
              </label>
              <input
                id="production-workshop-pin"
                name="pin"
                type="password"
                autoComplete="current-password"
                required
                value={pinInput}
                onChange={(e) => setPinInput(e.target.value)}
                placeholder="Digite seu PIN ou senha..."
                className="w-full min-h-[48px] px-4 py-3 bg-slate-950 border border-slate-800 rounded-xl text-white font-mono text-base tracking-widest focus:outline-none focus:border-cyan-500"
              />
            </div>

            {loginError && (
              <div className="p-3 rounded-xl bg-rose-500/15 border border-rose-500/40 text-rose-300 text-xs font-bold flex items-center gap-2">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{loginError}</span>
              </div>
            )}

            <button
              type="submit"
              disabled={isLoggingIn || !pinInput.trim()}
              className="w-full min-h-[48px] py-3 bg-gradient-to-r from-cyan-500 to-emerald-500 hover:from-cyan-400 hover:to-emerald-400 text-slate-950 font-black rounded-xl text-sm shadow-lg shadow-cyan-500/25 flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50 active:scale-95 transition-transform"
            >
              {isLoggingIn ? (
                <>
                  <RefreshCw className="w-4 h-4 animate-spin" />
                  <span>Liberando Tela Pessoal...</span>
                </>
              ) : (
                <>
                  <span>Entrar com Meu Login</span>
                  <ArrowRight className="w-4 h-4" />
                </>
              )}
            </button>

            {canEnterWithGoogle && adminDisplayName && (
              <p className="text-[11px] text-center text-cyan-300/90">
                Logins Google individuais preservam as dobras das colunas só para a sua conta.
              </p>
            )}
          </form>

          {installPrompt && (
            <button
              type="button"
              onClick={async () => {
                await installPrompt.prompt();
                setInstallPrompt(null);
              }}
              className="w-full min-h-[44px] py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-cyan-300 border border-cyan-500/35 font-bold text-xs flex items-center justify-center gap-2 cursor-pointer"
            >
              <Download className="w-4 h-4" />
              <span>Instalar App Marcenaria no Aparelho</span>
            </button>
          )}

          <div className="pt-4 border-t border-slate-800 flex items-center justify-between text-[11px] text-slate-500">
            <span>Ambiente Isolado Chão de Fábrica</span>
            <span className="font-mono font-bold text-cyan-400">v{siteConfig.version}</span>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div
      className={`h-[100dvh] overflow-hidden ${
        theme === "light" ? "admin-light bg-slate-50 text-slate-900" : "bg-[#090d16] text-slate-100"
      } flex flex-col antialiased transition-colors duration-200`}
    >
      {/* HEADER DO PWA MARCENARIA (OCULTADO NO MODO SEM TOPO) */}
      {!cleanTopMode && (
        <header
          className={`admin-pwa-header shrink-0 z-40 backdrop-blur-xl transition-colors duration-200 ${
            theme === "light"
              ? "bg-white/95 border-b border-slate-200 shadow-sm"
              : "bg-gradient-to-r from-[#090d16] via-[#0d1e2b] to-[#090d16] border-b border-cyan-500/30 shadow-xl"
          }`}
        >
          <div className="h-[2px] w-full bg-gradient-to-r from-cyan-400 via-emerald-400 to-indigo-500" />
          <div className="max-w-[2400px] mx-auto px-3 sm:px-5 py-2 flex items-center justify-between gap-3 overflow-hidden">
            {/* Esquerda: Marca e título amplo sem compressão pelos botões utilitários */}
            <div className="flex items-center gap-2.5 sm:gap-3 min-w-0 flex-1">
              <button
                type="button"
                onClick={() => setShowPwaModal(true)}
                className="w-9 h-9 rounded-xl bg-gradient-to-tr from-cyan-500 to-emerald-500 flex items-center justify-center shadow-md shadow-cyan-500/20 shrink-0 cursor-pointer active:scale-95"
                title="Recursos do App da Marcenaria (Tema, Tela Sempre Acesa, Som, Link e Instalar)"
              >
                <Wrench className="w-4 h-4 text-slate-950" />
              </button>
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2 min-w-0">
                  <span
                    className="font-black text-white text-sm sm:text-base lg:text-[17px] tracking-tight truncate"
                    title={boardTitle}
                  >
                    <span className="sm:hidden">Marcenaria CNC</span>
                    <span className="hidden sm:inline">{boardTitle}</span>
                  </span>
                  <span className="hidden 2xl:inline-flex px-2 py-0.5 rounded-full bg-cyan-500/20 border border-cyan-400/40 text-cyan-300 font-black text-[10px] uppercase shrink-0">
                    Marcenaria PWA
                  </span>
                  <span className="hidden sm:inline-flex px-2 py-0.5 rounded-full bg-emerald-500/15 border border-emerald-500/30 text-[10px] font-mono font-bold text-emerald-300 shrink-0">
                    v{siteConfig.version}
                  </span>
                </div>
                <div className="flex items-center gap-1.5 text-[10px] sm:text-[11px] text-slate-300 truncate">
                  {isOnline ? (
                    <span className="inline-flex items-center gap-1 truncate">
                      <span
                        className={`w-1.5 h-1.5 rounded-full animate-pulse shrink-0 ${
                          isRealtimeConnected ? "bg-emerald-400" : "bg-cyan-400"
                        }`}
                      />
                      <span className="sm:hidden">
                        {isRealtimeConnected ? "Tempo Real" : "Ao Vivo"}
                      </span>
                      <span className="hidden sm:inline">
                        {isRealtimeConnected
                          ? `⚡ Tempo Real (${liveTerminalsCount} tela${
                              liveTerminalsCount > 1 ? "s" : ""
                            })${lastSyncTimeStr ? ` • Sync ${lastSyncTimeStr}` : ""}${
                              odooAutoSyncEnabled
                                ? ` • Odoo Auto 10m${lastOdooAutoSyncStr ? ` (${lastOdooAutoSyncStr})` : ""}`
                                : ""
                            }`
                          : lastSyncTimeStr
                          ? `Ao Vivo • Sync ${lastSyncTimeStr}${
                              odooAutoSyncEnabled ? " • Odoo Auto 10m" : ""
                            }`
                          : "Conectado"}
                      </span>
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 text-amber-300 font-bold truncate">
                      <WifiOff className="w-3 h-3 shrink-0" />
                      <span>Offline (Cache Local)</span>
                    </span>
                  )}
                  {wakeLockActive && (
                    <span className="px-1.5 py-0.2 rounded bg-amber-500/20 text-amber-300 border border-amber-400/40 font-black text-[9px] shrink-0">
                      💡 Acesa
                    </span>
                  )}
                </div>
              </div>
            </div>

            {/* Direita: Controles enxutos que nunca espremem o título do quadro */}
            <div className="flex items-center gap-1 sm:gap-1.5 shrink-0">
              <button
                type="button"
                onClick={toggleCleanTopMode}
                className="hidden lg:inline-flex p-2 2xl:px-2.5 2xl:py-1.5 rounded-xl bg-slate-800/90 hover:bg-slate-700 text-cyan-300 border border-cyan-500/40 text-xs font-extrabold items-center gap-1.5 cursor-pointer"
                title="Ocultar cabeçalho e barra de filtros para focar no Kanban (Modo Sem Topo)"
              >
                <EyeOff className="w-3.5 h-3.5" />
                <span className="hidden 2xl:inline">Sem Topo</span>
              </button>

              {canNativeFullscreen && (
                <button
                  type="button"
                  onClick={toggleNativeFullscreen}
                  className={`hidden lg:inline-flex p-2 rounded-xl border text-xs font-bold cursor-pointer ${
                    isNativeFullscreen
                      ? "bg-amber-500 text-slate-950 border-amber-300"
                      : "bg-slate-800/90 text-slate-200 border-slate-700 hover:text-white"
                  }`}
                  title={isNativeFullscreen ? "Sair da Tela Cheia" : "Tela Cheia (F11)"}
                >
                  {isNativeFullscreen ? <Minimize className="w-3.5 h-3.5" /> : <Maximize className="w-3.5 h-3.5" />}
                </button>
              )}

              <button
                type="button"
                onClick={() => setShowPwaModal(true)}
                className="min-h-[38px] min-w-[38px] sm:min-h-0 sm:min-w-0 p-2 2xl:px-2.5 2xl:py-1.5 rounded-xl bg-cyan-600/25 hover:bg-cyan-600/40 text-cyan-200 border border-cyan-400/40 text-xs font-extrabold flex items-center justify-center gap-1.5 cursor-pointer"
                title="Menu Mobile, Tema, Tela Acesa, Som e App PWA"
              >
                <SlidersHorizontal className="w-3.5 h-3.5 lg:hidden shrink-0" />
                {installPrompt ? (
                  <Download className="w-3.5 h-3.5 text-emerald-300 hidden lg:block shrink-0" />
                ) : (
                  <Smartphone className="w-3.5 h-3.5 hidden lg:block shrink-0" />
                )}
                <span className="hidden 2xl:inline">{installPrompt ? "Instalar App" : "PWA"}</span>
              </button>

              <button
                type="button"
                onClick={toggleWakeLock}
                className={`hidden lg:inline-flex p-2 rounded-xl border text-xs font-bold cursor-pointer ${
                  wakeLockActive
                    ? "bg-amber-500 text-slate-950 border-amber-300"
                    : "bg-slate-800/90 text-slate-300 border-slate-700"
                }`}
                title="Manter tela do tablet/celular sempre acesa na bancada"
              >
                <Zap className="w-3.5 h-3.5" />
              </button>

              <button
                type="button"
                onClick={() => setSoundEnabled((p) => !p)}
                className={`hidden lg:inline-flex p-2 rounded-xl border text-xs cursor-pointer ${
                  soundEnabled
                    ? "bg-emerald-500/20 text-emerald-300 border-emerald-500/40"
                    : "bg-slate-800/90 text-slate-400 border-slate-700"
                }`}
                title={soundEnabled ? "Alerta sonoro ativo" : "Alerta sonoro mudo"}
              >
                {soundEnabled ? <Volume2 className="w-3.5 h-3.5" /> : <VolumeX className="w-3.5 h-3.5" />}
              </button>

              <button
                type="button"
                onClick={toggleTheme}
                className={`admin-theme-toggle-btn hidden lg:inline-flex p-2 2xl:px-2.5 2xl:py-1.5 rounded-xl border text-xs font-extrabold items-center gap-1.5 cursor-pointer transition-all ${
                  theme === "light"
                    ? "bg-indigo-50 hover:bg-indigo-100 border-indigo-300 text-indigo-950"
                    : "bg-slate-800/90 hover:bg-slate-700 border-slate-700 text-slate-200"
                }`}
                title={theme === "light" ? "Mudar para Tema Escuro" : "Mudar para Tema Claro"}
              >
                {theme === "light" ? (
                  <>
                    <Moon className="w-3.5 h-3.5 text-indigo-700" />
                    <span className="hidden 2xl:inline text-indigo-950">Escuro</span>
                  </>
                ) : (
                  <>
                    <Sun className="w-3.5 h-3.5 text-amber-400" />
                    <span className="hidden 2xl:inline">Claro</span>
                  </>
                )}
              </button>

              <button
                type="button"
                onClick={() => loadProductionOrders()}
                className="hidden sm:inline-flex p-2 rounded-xl bg-slate-800/90 hover:bg-slate-700 border border-slate-700 text-slate-200 cursor-pointer"
                title="Atualizar fila de produção agora"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${isLoadingOrders ? "animate-spin text-cyan-400" : ""}`} />
              </button>

              <button
                type="button"
                onClick={handleCopyMarcenariaLink}
                className={`min-h-[38px] min-w-[38px] sm:min-h-0 sm:min-w-0 p-2 2xl:px-2.5 2xl:py-1.5 rounded-xl border text-xs font-extrabold inline-flex items-center justify-center gap-1.5 cursor-pointer transition-all ${
                  copiedPageLink
                    ? "bg-emerald-500/25 border-emerald-400 text-emerald-200"
                    : "bg-cyan-500/15 hover:bg-cyan-500/25 border-cyan-400/40 text-cyan-200"
                }`}
                title="Copiar link direto desta página da Marcenaria (/producao)"
              >
                {copiedPageLink ? <Check className="w-3.5 h-3.5" /> : <Link2 className="w-3.5 h-3.5" />}
                <span className="hidden 2xl:inline">{copiedPageLink ? "Copiado!" : "Link"}</span>
              </button>

              <button
                type="button"
                onClick={() => setShowUsersModal(true)}
                className="min-h-[38px] sm:min-h-0 px-2.5 py-1.5 rounded-xl bg-indigo-500/20 hover:bg-indigo-500/35 border border-indigo-400/50 text-indigo-200 text-xs font-black inline-flex items-center gap-1.5 cursor-pointer transition-all"
                title={`Logado como ${operatorName} (${currentUsername}) — Clique para trocar login ou gerenciar acessos`}
              >
                <UserCheck className="w-3.5 h-3.5 shrink-0" />
                <span className="max-w-[84px] sm:max-w-[110px] truncate capitalize">
                  {operatorName.split(/[\s@.]/)[0]}
                </span>
              </button>

              {canOpenAdmin && (
                <>
                  <a
                    href="/admin/acessos"
                    target="_blank"
                    className="hidden lg:inline-flex p-2 2xl:px-2.5 2xl:py-1.5 rounded-xl bg-emerald-600/25 hover:bg-emerald-600/40 border border-emerald-400/50 text-emerald-200 text-xs font-extrabold items-center gap-1"
                    title="Abrir tela dedicada para criar Logins de Acesso com Google (/admin/acessos)"
                  >
                    <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
                    <span className="hidden 2xl:inline">Acessos</span>
                  </a>
                  <a
                    href="/admin?tab=orders"
                    className="hidden lg:inline-flex p-2 2xl:px-2.5 2xl:py-1.5 rounded-xl bg-indigo-600/35 hover:bg-indigo-600/50 border border-indigo-400/50 text-white text-xs font-extrabold items-center gap-1"
                    title="Voltar para o Painel do Escritório (/admin)"
                  >
                    <ExternalLink className="w-3.5 h-3.5 pwa-keep-white" />
                    <span className="pwa-keep-white hidden 2xl:inline">Escritório</span>
                  </a>
                </>
              )}

              <button
                type="button"
                onClick={handleLogout}
                className="min-h-[38px] min-w-[38px] sm:min-h-0 sm:min-w-0 p-2 sm:px-2.5 rounded-xl bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/35 text-rose-300 text-xs font-bold inline-flex items-center justify-center gap-1 cursor-pointer"
                title="Sair / Trocar usuário de login"
              >
                <LogOut className="w-3.5 h-3.5" />
                <span className="hidden xl:inline">Sair</span>
              </button>
            </div>
          </div>
        </header>
      )}

      {/* FEEDBACK */}
      {feedbackMsg && (
        <div className="shrink-0 max-w-[2400px] w-full mx-auto px-3 sm:px-5 pt-1.5">
          <div
            className={`p-2.5 rounded-2xl border text-xs font-bold flex items-center justify-between gap-2 shadow-lg ${
              feedbackMsg.type === "error"
                ? "bg-rose-500/20 border-rose-500/50 text-rose-200"
                : "bg-emerald-500/20 border-emerald-500/45 text-emerald-200"
            }`}
          >
            <span>{feedbackMsg.text}</span>
            <button type="button" onClick={() => setFeedbackMsg(null)} className="p-1 cursor-pointer">
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {/* TOAST DISCRETO DE ATUALIZAÇÃO EM TEMPO REAL DE OUTRO COMPUTADOR / ODOO */}
      {realtimeToast && (
        <div className="fixed bottom-4 right-4 z-[85] max-w-sm px-3.5 py-2 rounded-2xl bg-slate-900/95 border border-cyan-400/60 text-cyan-100 text-xs font-extrabold shadow-2xl backdrop-blur-md flex items-center gap-2 pointer-events-none">
          <span className="w-2 h-2 rounded-full bg-emerald-400 animate-ping shrink-0" />
          <span className="truncate">⚡ {realtimeToast}</span>
        </div>
      )}

      {/* CORPO KANBAN */}
      <main
        className={`flex-1 max-w-[2400px] w-full mx-auto flex flex-col min-h-0 overflow-hidden ${
          cleanTopMode ? "p-1.5 sm:p-2" : "px-2.5 sm:px-4 pt-2 pb-1.5"
        }`}
      >
        {isLoadingOrders && orders.length === 0 ? (
          <div className="py-24 flex flex-col items-center justify-center text-slate-400 gap-3">
            <RefreshCw className="w-8 h-8 animate-spin text-cyan-400" />
            <span className="text-sm font-bold">Sincronizando ordens de produção...</span>
          </div>
        ) : (
          <ProductionKanbanBoard
            orders={orders}
            columns={columns}
            teamMembers={teamMembers}
            operatorDefaultName={operatorName}
            userKey={userKey}
            userCollapsedColumns={userCollapsedColumns}
            onOpenUsersModal={() => setShowUsersModal(true)}
            boardTitle={boardTitle}
            lastSyncTimeStr={lastSyncTimeStr}
            isOnline={isOnline}
            isRefreshing={isLoadingOrders}
            onRefresh={() => loadProductionOrders()}
            isSyncingOdoo={isSyncingOdoo}
            onSyncOdoo={handleSyncOdoo}
            onReorderColumn={handleReorderColumn}
            cleanTopMode={cleanTopMode}
            onToggleCleanTopMode={toggleCleanTopMode}
            isNativeFullscreen={isNativeFullscreen}
            onToggleNativeFullscreen={toggleNativeFullscreen}
            onEnterNativeFullscreen={enterNativeFullscreen}
            onExitNativeFullscreen={exitNativeFullscreen}
            canNativeFullscreen={canNativeFullscreen}
            theme={theme}
            onToggleTheme={toggleTheme}
            includeDelivered={includeDelivered}
            deliveredCount={deliveredCount}
            onToggleIncludeDelivered={(next) => {
              setIncludeDelivered(next);
              loadProductionOrders({ incDeliv: next });
            }}
            onMoveStage={handleMoveStage}
            onSaveMetadata={handleSaveMetadata}
            onQuickEditItemSpecs={handleQuickEditItemSpecs}
            onUploadCutFiles={handleUploadCutFiles}
            onRemoveCutFile={handleRemoveCutFile}
            cutFileLibrary={cutFileLibrary}
            onUploadCutFilesToLibrary={handleUploadCutFilesToLibrary}
            onAttachLibraryCutFile={handleAttachLibraryCutFile}
            onUpdateCutFileLibraryItem={handleUpdateCutFileLibraryItem}
            onDeleteCutFileLibraryItem={handleDeleteCutFileLibraryItem}
            onTimerAction={handleTimerAction}
            onUpdateAssignees={handleUpdateAssignees}
            onSaveTeamMembers={handleSaveTeamMembers}
            onColumnsChange={handleSaveColumns}
            onDeleteColumn={handleDeleteColumn}
            onToggleColumnCollapsed={handleToggleColumnCollapsed}
            onCreateCard={handleCreateCard}
          />
        )}
      </main>

      {/* MODAL DE RECURSOS PWA MARCENARIA */}
      {showPwaModal && (
        <div
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={() => setShowPwaModal(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full sm:max-w-md bg-slate-900 border-t sm:border border-cyan-500/35 rounded-t-[28px] sm:rounded-3xl p-5 space-y-4 shadow-2xl"
          >
            <div className="flex items-center justify-between border-b border-slate-800 pb-3">
              <div className="flex items-center gap-2.5">
                <div className="w-10 h-10 rounded-xl bg-gradient-to-tr from-cyan-500 to-emerald-500 flex items-center justify-center text-slate-950">
                  <Smartphone className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-sm font-black text-white">App Marcenaria (Chão de Fábrica)</h3>
                  <p className="text-[11px] text-slate-400">
                    {isStandalone ? "✅ Rodando instalado em Tela Cheia" : "Instale como aplicativo independente"}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowPwaModal(false)}
                className="p-1.5 rounded-xl bg-slate-800 text-slate-300 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {!isStandalone && (
              <div className="p-3.5 rounded-2xl bg-cyan-950/35 border border-cyan-500/40 text-xs text-slate-200 space-y-2">
                <p>
                  No Chrome (tablet ou celular da marcenaria), toque no menu <strong>⋮ ➔ Instalar aplicativo</strong> para criar o ícone exclusivo da <strong>Marcenaria CNC</strong> separado do painel do escritório.
                </p>
                {installPrompt && (
                  <button
                    type="button"
                    onClick={async () => {
                      await installPrompt.prompt();
                      setInstallPrompt(null);
                    }}
                    className="w-full py-2.5 rounded-xl bg-gradient-to-r from-cyan-500 to-emerald-500 text-slate-950 font-black flex items-center justify-center gap-2 cursor-pointer"
                  >
                    <Download className="w-4 h-4" />
                    <span>Instalar Agora</span>
                  </button>
                )}
              </div>
            )}

            <div className="space-y-2 text-xs">
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => {
                    loadProductionOrders();
                    setShowPwaModal(false);
                  }}
                  className="min-h-[44px] px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 hover:border-cyan-500/40 text-white font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <RefreshCw className={`w-4 h-4 text-cyan-400 ${isLoadingOrders ? "animate-spin" : ""}`} />
                  <span>Atualizar Fila</span>
                </button>

                <button
                  type="button"
                  onClick={toggleTheme}
                  className="min-h-[44px] px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 hover:border-indigo-500/40 text-white font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  {theme === "light" ? (
                    <>
                      <Moon className="w-4 h-4 text-indigo-400" />
                      <span>Tema Escuro</span>
                    </>
                  ) : (
                    <>
                      <Sun className="w-4 h-4 text-amber-400" />
                      <span>Tema Claro</span>
                    </>
                  )}
                </button>

                <button
                  type="button"
                  onClick={() => {
                    toggleCleanTopMode();
                    setShowPwaModal(false);
                  }}
                  className="min-h-[44px] px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 hover:border-cyan-500/40 text-cyan-200 font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <EyeOff className="w-4 h-4" />
                  <span>{cleanTopMode ? "Mostrar Topo" : "Modo Sem Topo"}</span>
                </button>

                {canNativeFullscreen && (
                  <button
                    type="button"
                    onClick={() => {
                      toggleNativeFullscreen();
                      setShowPwaModal(false);
                    }}
                    className="min-h-[44px] px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 hover:border-amber-400/40 text-white font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    {isNativeFullscreen ? <Minimize className="w-4 h-4 text-amber-400" /> : <Maximize className="w-4 h-4 text-amber-400" />}
                    <span>{isNativeFullscreen ? "Sair Tela Cheia" : "Tela Cheia"}</span>
                  </button>
                )}
              </div>

              <div className="p-3 rounded-xl bg-slate-950 border border-slate-800 flex items-center justify-between">
                <span className="font-bold text-white inline-flex items-center gap-2">
                  <Zap className="w-4 h-4 text-amber-400" />
                  <span>Tela Sempre Acesa na Bancada</span>
                </span>
                <button
                  type="button"
                  onClick={toggleWakeLock}
                  className={`px-3 py-1 rounded-lg font-black cursor-pointer ${
                    wakeLockActive ? "bg-amber-500 text-slate-950" : "bg-slate-800 text-slate-300"
                  }`}
                >
                  {wakeLockActive ? "ACESA" : "ATIVAR"}
                </button>
              </div>

              <div className="p-3 rounded-xl bg-slate-950 border border-slate-800 flex items-center justify-between">
                <span className="font-bold text-white inline-flex items-center gap-2">
                  <Bell className="w-4 h-4 text-emerald-400" />
                  <span>Alerta Sonoro de Novo Pedido</span>
                </span>
                <button
                  type="button"
                  onClick={() => {
                    const next = !soundEnabled;
                    setSoundEnabled(next);
                    if (next) playWorkshopChime();
                  }}
                  className={`px-3 py-1 rounded-lg font-black cursor-pointer ${
                    soundEnabled ? "bg-emerald-600 text-white" : "bg-slate-800 text-slate-400"
                  }`}
                >
                  {soundEnabled ? "ATIVO" : "OFF"}
                </button>
              </div>

              {canOpenAdmin && (
                <div className="grid grid-cols-2 gap-2 pt-1">
                  <a
                    href="/admin/acessos"
                    target="_blank"
                    className="min-h-[42px] px-3 py-2 rounded-xl bg-emerald-600/20 border border-emerald-400/45 text-emerald-200 font-extrabold inline-flex items-center justify-center gap-1.5"
                  >
                    <ShieldCheck className="w-4 h-4" />
                    <span>Acessos Google</span>
                  </a>
                  <a
                    href="/admin?tab=orders"
                    className="min-h-[42px] px-3 py-2 rounded-xl bg-indigo-600/25 border border-indigo-400/45 text-indigo-200 font-extrabold inline-flex items-center justify-center gap-1.5"
                  >
                    <ExternalLink className="w-4 h-4" />
                    <span>Painel Escritório</span>
                  </a>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {showUsersModal && (
        <ProductionUsersModal
          currentUserKey={userKey}
          currentUsername={currentUsername}
          currentDisplayName={operatorName}
          currentRole={role}
          canEnterAsAdmin={canEnterAsAdmin}
          canEnterWithGoogle={canEnterWithGoogle}
          googleRole={googleRole}
          adminDisplayName={adminDisplayName}
          users={workshopUsers}
          onClose={() => setShowUsersModal(false)}
          onSwitchToUser={handleSwitchWorkshopUser}
          onSwitchToAdmin={handleSwitchToAdmin}
          onGoogleSuccess={async () => {
            await handleGoogleLoginSuccess();
            setShowUsersModal(false);
          }}
          onRefreshUsers={handleRefreshWorkshopUsers}
        />
      )}
    </div>
  );
}
