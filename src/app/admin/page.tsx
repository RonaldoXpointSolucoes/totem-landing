"use client";

import React, { useState, useEffect } from "react";
import {
  formatBRL,
  calculateSafeCardChargeCents,
  simulateMercadoPagoCardBreakdown,
  estimateMercadoPago10xFromCardCharge,
} from "@/modules/pricing/pricingEngine";
import { siteConfig } from "@/config/site";
import {
  resolveKitEquipmentSummary,
  buildOrderDeliveryChecklist,
  resolveCabinetBasePricing,
  buildOrderFinancialBreakdown,
  DeliveryChecklistItem,
  DEFAULT_KIT_SUB_ITEMS,
} from "@/modules/catalog/kitDefaults";
import { KitSubItem } from "@/types/catalog";
import { AdminOrderVisualEditor } from "@/components/admin/AdminOrderVisualEditor";
import { ProductionOrderPrintModal } from "@/components/admin/ProductionOrderPrintModal";
import {
  OrdersTrelloKanbanBoard,
  TrelloCardMetadata,
} from "@/components/admin/OrdersTrelloKanbanBoard";
import {
  extractProductionCardSummary,
  handleCabinetImageError,
} from "@/lib/production/cabinetVisuals";
import { ColorSwatchDot } from "@/components/production/ProductionKanbanCard";
import CorreiosLabelModal from "@/components/admin/CorreiosLabelModal";
import { CorreiosIntegrationManager } from "@/components/admin/CorreiosIntegrationManager";
import { CatalogManager } from "@/components/admin/CatalogManager";
import { MarketingSettingsManager } from "@/components/admin/MarketingSettingsManager";
import { TeamManager } from "@/components/admin/TeamManager";
import { VoucherManager } from "@/components/admin/VoucherManager";
import { CustomersManager } from "@/components/admin/CustomersManager";
import { SystemLogsManager } from "@/components/admin/SystemLogsManager";
import { TelemetryErrorsManager } from "@/components/admin/TelemetryErrorsManager";
import { AnalyticsFunnelManager } from "@/components/admin/AnalyticsFunnelManager";
import { AdsOrdersLeadsPanel } from "@/components/admin/AdsOrdersLeadsPanel";
import {
  CommercialRemarketingPanel,
  RemarketingDashboardData,
} from "@/components/admin/CommercialRemarketingPanel";
import type { AdsLeadCartRecord, AdsLeadStatus } from "@/lib/analytics/adsLeadsCartsStore";
import {
  useUrlParamState,
  readUrlParam,
  writeUrlParams,
} from "@/lib/navigation/useUrlParamState";
import {
  OrderExecutionEditor,
  OrderExecutionViewer,
  OrderExecutionData,
  ExecutionAttachment,
  createDefaultExecutionOrder,
  hasExecutionOrderContent,
} from "@/components/admin/OrderExecutionEditor";
import { GoogleLoginButton } from "@/components/auth/GoogleLoginButton";
import {
  ShieldCheck,
  ShieldAlert,
  Zap,
  Package,
  Layers,
  FileText,
  LogOut,
  RefreshCw,
  Search,
  CheckCircle2,
  Clock,
  Truck,
  Wrench,
  AlertCircle,
  Send,
  Eye,
  Edit2,
  Save,
  Plus,
  ArrowRight,
  Lock,
  ChevronRight,
  ChevronDown,
  ChevronUp,
  List,
  Maximize2,
  Columns3,
  Database,
  ExternalLink,
  BarChart3,
  TrendingUp,
  Users,
  Target,
  Share2,
  Tag,
  MapPin,
  CreditCard,
  QrCode,
  Copy,
  MessageCircle,
  Printer,
  Trash2,
  AlertTriangle,
  Monitor,
  Sparkles,
  X,
  Camera,
  Film,
  ClipboardCheck,
  Upload,
  Sun,
  Moon,
  Smartphone,
  Bell,
  Volume2,
  VolumeX,
  Wifi,
  WifiOff,
  Download,
  Factory,
  KeyRound,
} from "lucide-react";

interface OrderItem {
  $id: string;
  cabinet_name: string;
  color_name: string;
  monitor_name?: string;
  printer_name?: string;
  reader_name?: string;
  unit_price_cents: number;
  quantity: number;
  subtotal_cents: number;
}

interface ShippingMethodInfo {
  id?: string;
  name: string;
  carrier?: string;
  priceCents: number;
  deliveryDaysMin?: number;
  deliveryDaysMax?: number;
}

interface OrderAdditionalCharge {
  id: string;
  type?: "addition" | "discount";
  description: string;
  amountCents: number;
  quantity: number;
}

interface ParsedDeliveryAddress {
  cep?: string;
  street?: string;
  number?: string;
  complement?: string;
  neighborhood?: string;
  city?: string;
  state?: string;
  shippingMethod?: ShippingMethodInfo | null;
  paymentMethod?: "pix" | "credit_card";
  couponCode?: string | null;
  discountCents?: number;
  customerNotes?: string | null;
  executionOrder?: OrderExecutionData | null;
  additionalCharges?: OrderAdditionalCharge[];
  customerPaidConfirmationSentAt?: string | null;
  customerPaidConfirmationInstance?: string | null;
}

interface EditableOrderItem {
  $id?: string;
  cabinet_name: string;
  color_name: string;
  monitor_name: string;
  printer_name: string;
  reader_name: string;
  unit_price_cents: number;
  quantity: number;
  subtotal_cents: number;
  screenCutoutMm: string;
  customizationNotes: string;
  itemAttachments: ExecutionAttachment[];
  is_kit?: boolean;
  kit_items?: KitSubItem[];
  include_assembly?: boolean;
  delivery_checklist?: DeliveryChecklistItem[];
}

interface EditOrderFormState {
  status: string;
  payment_method: "pix" | "credit_card";
  customer_name: string;
  customer_document: string;
  customer_email: string;
  customer_whatsapp: string;
  cep: string;
  street: string;
  number: string;
  complement: string;
  neighborhood: string;
  city: string;
  state: string;
  shipping_name: string;
  shipping_carrier: string;
  shipping_cents: number;
  subtotal_cents: number;
  discount_cents: number;
  coupon_code: string;
  total_cents: number;
  order_notes: string;
  execution_order: OrderExecutionData;
  items: EditableOrderItem[];
  additional_charges: OrderAdditionalCharge[];
}

interface OrderRecord {
  $id: string;
  order_number: string;
  status: string;
  customer_name: string;
  customer_document: string;
  customer_email: string;
  customer_whatsapp: string;
  delivery_address_json: string;
  delivery_address?: ParsedDeliveryAddress | null;
  shipping_method?: ShippingMethodInfo | null;
  manufacturing_sheets?: any[];
  coupon_code?: string | null;
  discount_cents?: number;
  subtotal_cents: number;
  shipping_cents: number;
  total_cents: number;
  manufacturing_sheet_json?: string;
  $createdAt: string;
  items?: OrderItem[];
  payment?: {
    provider: string;
    amount_cents: number;
    status: string;
    pix_code?: string;
    paid_at?: string;
    expires_at?: string | null;
    checkout_url?: string | null;
    payment_method?: "pix" | "credit_card" | string | null;
    gateway_payment_id?: string | null;
    gateway_preference_id?: string | null;
    gateway_status?: string | null;
  };
  customer_payment_url?: string;
  gateway_diagnosis?: {
    code: string;
    label: string;
    description: string;
    customerMessage: string;
    severity: "success" | "info" | "warn" | "error";
    canRetry: boolean;
  };
  payment_history?: Array<{
    at: string;
    action: string;
    gatewayPaymentId?: string;
    gatewayPreferenceId?: string;
    gatewayStatus: string;
    statusDetail: string;
    statusLabel: string;
    statusDescription: string;
    severity: string;
    method: string;
    amountCents: number;
    actor: string;
  }>;
  last_gateway_diag?: any;
}

interface AuditLog {
  id: string;
  timestamp: string;
  action: string;
  target: string;
  details: string;
}

const STATUS_CONFIG: Record<
  string,
  { label: string; color: string; icon: React.ComponentType<{ className?: string }> }
> = {
  awaiting_custom_analysis: { label: "Em Análise CNC", color: "bg-amber-500/15 text-amber-300 border-amber-500/40", icon: AlertTriangle },
  custom_approved: { label: "Orçamento Aprovado", color: "bg-cyan-500/15 text-cyan-300 border-cyan-500/40", icon: CheckCircle2 },
  awaiting_payment: { label: "Aguardando Pagto", color: "bg-amber-500/10 text-amber-400 border-amber-500/30", icon: Clock },
  paid: { label: "Pago / Confirmado", color: "bg-emerald-500/10 text-emerald-400 border-emerald-500/30", icon: CheckCircle2 },
  in_production: { label: "Em Produção CNC", color: "bg-blue-500/10 text-blue-400 border-blue-500/30", icon: Wrench },
  ready: { label: "Pronto para Expedição", color: "bg-purple-500/10 text-purple-400 border-purple-500/30", icon: Package },
  shipped: { label: "Despachado / Enviado", color: "bg-indigo-500/10 text-indigo-400 border-indigo-500/30", icon: Truck },
  delivered: { label: "Entregue ao Cliente", color: "bg-teal-500/10 text-teal-400 border-teal-500/30", icon: CheckCircle2 },
  cancelled: { label: "Cancelado", color: "bg-rose-500/10 text-rose-400 border-rose-500/30", icon: AlertCircle },
};

function getDynamicOrderStatusBadge(order: OrderRecord, payMethod: "pix" | "credit_card") {
  if (order.status === "awaiting_payment") {
    if (order.gateway_diagnosis?.severity === "error") {
      return {
        label: "Pagamento Recusado",
        color: "bg-rose-500/15 text-rose-300 border-rose-500/40",
        icon: AlertCircle,
      };
    }
    if (order.gateway_diagnosis?.code === "expired") {
      return {
        label: payMethod === "credit_card" ? "Link Cartão Expirado" : "Pix Expirado",
        color: "bg-amber-500/20 text-amber-300 border-amber-500/50",
        icon: AlertTriangle,
      };
    }
    return {
      label: payMethod === "credit_card" ? "Aguardando Cartão" : "Aguardando Pix",
      color: "bg-amber-500/10 text-amber-400 border-amber-500/30",
      icon: Clock,
    };
  }
  return STATUS_CONFIG[order.status] || STATUS_CONFIG.awaiting_payment;
}

export default function AdminPage() {
  const [isAuthenticated, setIsAuthenticated] = useState<boolean | null>(null);
  const [currentUser, setCurrentUser] = useState<any>(null);
  const [passwordInput, setPasswordInput] = useState("");
  const [loginError, setLoginError] = useState("");
  const [isLoggingIn, setIsLoggingIn] = useState(false);

  // Tema do Painel (Escuro / Claro)
  const [adminTheme, setAdminTheme] = useState<"dark" | "light">("dark");

  // Estados de Recursos Nativo-PWA (Instalador, Alerta Sonoro, Auto-Sync, WakeLock, Rede)
  const [showPwaHubModal, setShowPwaHubModal] = useState(false);
  const [pwaInstallPrompt, setPwaInstallPrompt] = useState<any>(null);
  const [isPwaStandalone, setIsPwaStandalone] = useState(false);
  const [isOnline, setIsOnline] = useState(true);
  const [pwaAutoSync, setPwaAutoSync] = useState(true);
  const [pwaSoundAlerts, setPwaSoundAlerts] = useState(true);
  const [pwaWakeLockActive, setPwaWakeLockActive] = useState(false);
  const [pwaNotificationPermission, setPwaNotificationPermission] = useState<string>("default");
  const [lastSyncTimeStr, setLastSyncTimeStr] = useState<string>("");
  const wakeLockSentinelRef = React.useRef<any>(null);
  const knownOrderIdsRef = React.useRef<Set<string>>(new Set());

  // Estados do PWA Exclusivo da Marcenaria (/producao) & PIN do Chão de Fábrica
  const [showProductionAccessModal, setShowProductionAccessModal] = useState(false);
  const [prodConfigPin, setProdConfigPin] = useState("");
  const [prodConfigBoardTitle, setProdConfigBoardTitle] = useState("Totem Pro • Linha CNC & Marcenaria");
  const [prodConfigUpdatedAt, setProdConfigUpdatedAt] = useState<string | null>(null);
  const [prodConfigLoading, setProdConfigLoading] = useState(false);
  const [prodConfigSaving, setProdConfigSaving] = useState(false);
  const [prodConfigError, setProdConfigError] = useState("");
  const [prodConfigCopied, setProdConfigCopied] = useState(false);

  const loadProductionWorkshopConfig = async () => {
    setProdConfigLoading(true);
    setProdConfigError("");
    try {
      const res = await fetch("/api/admin/production-config", { cache: "no-store" });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        setProdConfigError(data.error || "Não foi possível carregar o PIN da Marcenaria.");
        return;
      }
      setProdConfigPin(data.config?.pin || "");
      setProdConfigBoardTitle(data.config?.boardTitle || "Totem Pro • Linha CNC & Marcenaria");
      setProdConfigUpdatedAt(data.config?.updatedAt || null);
    } catch {
      setProdConfigError("Erro de rede ao consultar configuração da Marcenaria.");
    } finally {
      setProdConfigLoading(false);
    }
  };

  const handleOpenProductionAccessModal = () => {
    setShowProductionAccessModal(true);
    loadProductionWorkshopConfig();
  };

  const handleSaveProductionWorkshopConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanedPin = prodConfigPin.trim();
    if (cleanedPin.length < 4) {
      setProdConfigError("Informe um PIN com pelo menos 4 caracteres.");
      return;
    }
    setProdConfigSaving(true);
    setProdConfigError("");
    try {
      const res = await fetch("/api/admin/production-config", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          pin: cleanedPin,
          boardTitle: prodConfigBoardTitle.trim() || "Totem Pro • Linha CNC & Marcenaria",
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        setProdConfigError(data.error || "Falha ao atualizar PIN da Marcenaria.");
        return;
      }
      setProdConfigPin(data.config?.pin || cleanedPin);
      setProdConfigBoardTitle(data.config?.boardTitle || prodConfigBoardTitle);
      setProdConfigUpdatedAt(data.config?.updatedAt || new Date().toISOString());
      setSaveSuccessMsg("PIN e título do PWA da Marcenaria atualizados com segurança!");
      setTimeout(() => setSaveSuccessMsg(""), 4000);
    } catch {
      setProdConfigError("Erro ao salvar configuração do PWA da Marcenaria.");
    } finally {
      setProdConfigSaving(false);
    }
  };

  // Estados de Remarketing & Recuperação Comercial (Instância Comercial X-Point)
  const [showRemarketingPanel, setShowRemarketingPanel] = useState(false);
  const [selectedOrderForRemarketing, setSelectedOrderForRemarketing] = useState<string | null>(null);
  const [remarketingData, setRemarketingData] = useState<RemarketingDashboardData | null>(null);
  const [sendingPaidConfirmOrderId, setSendingPaidConfirmOrderId] = useState<string | null>(null);

  const handleSendPaidConfirmationToCustomer = async (order: any, forceResend = false) => {
    if (sendingPaidConfirmOrderId) return;
    setSendingPaidConfirmOrderId(order.$id);
    try {
      const res = await fetch("/api/admin/orders/notify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mode: "send_paid_confirmation",
          orderId: order.$id,
          orderNumber: order.order_number,
          forceResend,
        }),
      });
      const json = await res.json();
      if (json.ok) {
        setSaveSuccessMsg(
          json.skippedDuplicate
            ? `A confirmação de pagamento do pedido #${order.order_number} já havia sido enviada anteriormente via Comercial X-Point.`
            : `Confirmação completa do pedido #${order.order_number} enviada com sucesso para o WhatsApp do cliente (${json.phoneE164 || order.customer_whatsapp}) via Comercial X-Point!`
        );
        setTimeout(() => setSaveSuccessMsg(""), 5000);
        loadOrders(statusFilter === "ads" ? "all" : statusFilter);
      } else {
        alert(json.error || "Não foi possível enviar a confirmação para o cliente.");
      }
    } catch (err: any) {
      alert(err?.message || "Erro de conexão ao disparar confirmação.");
    } finally {
      setSendingPaidConfirmOrderId(null);
    }
  };

  useEffect(() => {
    try {
      const saved = localStorage.getItem("totem_admin_theme");
      if (saved === "light" || saved === "dark") {
        setAdminTheme(saved);
      }
      const savedSync = localStorage.getItem("totem_admin_pwa_autosync");
      if (savedSync !== null) setPwaAutoSync(savedSync === "true");
      const savedSound = localStorage.getItem("totem_admin_pwa_sound");
      if (savedSound !== null) setPwaSoundAlerts(savedSound === "true");
    } catch {}
  }, []);

  // Garante que a barra superior do navegador/PWA no celular sempre mantenha a cor do app (#0f172a)
  useEffect(() => {
    if (typeof document === "undefined") return;
    const targetColor = "#0f172a";
    const existingMetas = document.querySelectorAll('meta[name="theme-color"]');
    if (existingMetas.length > 0) {
      existingMetas.forEach((m) => {
        m.setAttribute("content", targetColor);
        m.removeAttribute("media");
      });
    } else {
      const meta = document.createElement("meta");
      meta.name = "theme-color";
      meta.content = targetColor;
      document.head.appendChild(meta);
    }
    document.title = "Totem Pro Admin — Gestão & Produção CNC";
  }, [adminTheme]);

  // Inicialização de Service Worker, Detector Standalone, Online/Offline e Prompt de Instalação PWA
  useEffect(() => {
    if (typeof window === "undefined") return;

    setIsOnline(navigator.onLine);
    const handleOnline = () => setIsOnline(true);
    const handleOffline = () => setIsOnline(false);
    window.addEventListener("online", handleOnline);
    window.addEventListener("offline", handleOffline);

    const checkStandalone = () => {
      const standalone =
        window.matchMedia("(display-mode: standalone)").matches ||
        window.matchMedia("(display-mode: window-controls-overlay)").matches ||
        Boolean((window.navigator as any).standalone);
      setIsPwaStandalone(standalone);
    };
    checkStandalone();

    if ("Notification" in window) {
      setPwaNotificationPermission(Notification.permission);
    }

    if ("serviceWorker" in navigator) {
      navigator.serviceWorker.register("/sw.js").catch(() => {});
    }

    const handleBeforeInstallPrompt = (e: Event) => {
      e.preventDefault();
      setPwaInstallPrompt(e);
    };
    const handleAppInstalled = () => {
      setPwaInstallPrompt(null);
      setIsPwaStandalone(true);
      setSaveSuccessMsg("App Totem Pro Admin instalado com sucesso na tela inicial!");
      setTimeout(() => setSaveSuccessMsg(""), 4000);
    };

    window.addEventListener("beforeinstallprompt", handleBeforeInstallPrompt);
    window.addEventListener("appinstalled", handleAppInstalled);

    return () => {
      window.removeEventListener("online", handleOnline);
      window.removeEventListener("offline", handleOffline);
      window.removeEventListener("beforeinstallprompt", handleBeforeInstallPrompt);
      window.removeEventListener("appinstalled", handleAppInstalled);
    };
  }, []);

  const playOrderChime = () => {
    try {
      if (typeof window === "undefined") return;
      if (navigator.vibrate) {
        navigator.vibrate([180, 80, 220]);
      }
      const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
      if (!AudioCtx) return;
      const ctx = new AudioCtx();
      const now = ctx.currentTime;

      const osc1 = ctx.createOscillator();
      const gain1 = ctx.createGain();
      osc1.type = "sine";
      osc1.frequency.setValueAtTime(880, now); // A5
      osc1.frequency.setValueAtTime(1174.66, now + 0.14); // D6
      gain1.gain.setValueAtTime(0.001, now);
      gain1.gain.exponentialRampToValueAtTime(0.24, now + 0.02);
      gain1.gain.exponentialRampToValueAtTime(0.001, now + 0.45);
      osc1.connect(gain1);
      gain1.connect(ctx.destination);
      osc1.start(now);
      osc1.stop(now + 0.46);
    } catch {}
  };

  const triggerNativeOrderNotification = async (title: string, body: string) => {
    try {
      if (typeof window === "undefined" || !("Notification" in window)) return;
      if (Notification.permission === "granted") {
        if ("serviceWorker" in navigator) {
          const reg = await navigator.serviceWorker.getRegistration();
          if (reg && reg.showNotification) {
            await reg.showNotification(title, {
              body,
              icon: "/icons/icon-192.png",
              badge: "/icons/icon-192.png",
              tag: `totem-order-${Date.now()}`,
              data: { url: "/admin?tab=orders&status=all&view=simplified" },
            });
            return;
          }
        }
        new Notification(title, { body, icon: "/icons/icon-192.png" });
      }
    } catch {}
  };

  const handleRequestPwaNotificationPermission = async () => {
    try {
      if (typeof window === "undefined" || !("Notification" in window)) {
        alert("Este navegador não suporta notificações nativas.");
        return;
      }
      const perm = await Notification.requestPermission();
      setPwaNotificationPermission(perm);
      if (perm === "granted") {
        setPwaSoundAlerts(true);
        localStorage.setItem("totem_admin_pwa_sound", "true");
        playOrderChime();
        await triggerNativeOrderNotification(
          "🔔 Alertas Ativados — Totem Pro Admin",
          "Você receberá som e notificação nativa a cada novo pedido!"
        );
        setSaveSuccessMsg("Notificações nativas e alerta sonoro ativados no celular!");
        setTimeout(() => setSaveSuccessMsg(""), 4000);
      }
    } catch {}
  };

  const togglePwaWakeLock = async () => {
    try {
      if (pwaWakeLockActive) {
        if (wakeLockSentinelRef.current) {
          await wakeLockSentinelRef.current.release();
          wakeLockSentinelRef.current = null;
        }
        setPwaWakeLockActive(false);
        setSaveSuccessMsg("Modo Tela Sempre Acesa desativado.");
        setTimeout(() => setSaveSuccessMsg(""), 3000);
        return;
      }
      if ("wakeLock" in navigator) {
        const sentinel = await (navigator as any).wakeLock.request("screen");
        wakeLockSentinelRef.current = sentinel;
        setPwaWakeLockActive(true);
        sentinel.addEventListener("release", () => {
          setPwaWakeLockActive(false);
        });
        if (navigator.vibrate) navigator.vibrate(40);
        setSaveSuccessMsg("💡 Modo Fábrica Ativo: A tela do celular permanecerá acesa!");
        setTimeout(() => setSaveSuccessMsg(""), 4000);
      } else {
        alert("Seu navegador não suporta o recurso Wake Lock (Tela Sempre Acesa).");
      }
    } catch {
      alert("Não foi possível ativar o bloqueio de tela neste momento.");
    }
  };

  const handleInstallPwaApp = async () => {
    if (pwaInstallPrompt) {
      try {
        await pwaInstallPrompt.prompt();
        const choice = await pwaInstallPrompt.userChoice;
        if (choice?.outcome === "accepted") {
          setPwaInstallPrompt(null);
        }
      } catch {}
    } else {
      setShowPwaHubModal(true);
    }
  };

  const handleForceUpdatePwaCache = async () => {
    try {
      if ("serviceWorker" in navigator) {
        const regs = await navigator.serviceWorker.getRegistrations();
        for (const r of regs) {
          await r.update();
        }
      }
      if ("caches" in window) {
        const keys = await caches.keys();
        await Promise.all(keys.map((k) => caches.delete(k)));
      }
      if (navigator.vibrate) navigator.vibrate([60, 40, 60]);
      window.location.reload();
    } catch {
      window.location.reload();
    }
  };

  const toggleAdminTheme = () => {
    const next = adminTheme === "dark" ? "light" : "dark";
    setAdminTheme(next);
    try {
      localStorage.setItem("totem_admin_theme", next);
    } catch {}
  };

  // Navegação do painel sincronizada com a URL (?tab=...)
  const [activeTab, setActiveTab] = useUrlParamState<
    "orders" | "correios" | "catalog" | "vouchers" | "customers" | "analytics" | "marketing" | "team" | "logs" | "telemetry"
  >("tab", "orders", {
    validValues: [
      "orders",
      "correios",
      "catalog",
      "vouchers",
      "customers",
      "analytics",
      "marketing",
      "team",
      "logs",
      "telemetry",
    ] as const,
    writeDefaultToUrl: true,
    pushHistory: true,
  });
  const [catalogSubTab, setCatalogSubTab] = useUrlParamState<"models" | "colors" | "peripherals">(
    "catalogTab",
    "models",
    { validValues: ["models", "colors", "peripherals"] as const }
  );

  // Dados e Filtros de Pedidos sincronizados com a URL (?status=... & ?q=... & ?view=...)
  const [orders, setOrders] = useState<OrderRecord[]>([]);
  const [orderStatusCounts, setOrderStatusCounts] = useState<Record<string, number>>({});
  const [totalAllOrdersCount, setTotalAllOrdersCount] = useState<number>(0);
  const [statusFilter, setStatusFilter] = useUrlParamState<string>("status", "all", {
    validValues: [
      "all",
      "ads",
      "awaiting_custom_analysis",
      "custom_approved",
      "awaiting_payment",
      "paid",
      "in_production",
      "ready",
      "shipped",
      "delivered",
      "cancelled",
    ] as const,
    writeDefaultToUrl: true,
  });
  const [searchQuery, setSearchQuery] = useUrlParamState<string>("q", "");
  const [isLoadingOrders, setIsLoadingOrders] = useState(false);

  // Modo de Exibição de Pedidos: "simplified" (lista compacta executiva), "detailed" (visão 3 colunas completa) ou "kanban" (Quadro Trello de Estágios)
  const [ordersViewMode, setOrdersViewMode] = useUrlParamState<"simplified" | "detailed" | "kanban">(
    "view",
    "simplified",
    {
      validValues: ["simplified", "detailed", "kanban"] as const,
      writeDefaultToUrl: true,
    }
  );
  // Conjunto de IDs de pedidos expandidos individualmente na lista simplificada (?expanded=id1,id2)
  const [expandedOrderIds, setExpandedOrderIds] = useState<Set<string>>(() => {
    const raw = readUrlParam("expanded");
    if (raw) {
      return new Set(raw.split(",").filter(Boolean));
    }
    return new Set();
  });

  useEffect(() => {
    const rawExpanded = readUrlParam("expanded");
    if (rawExpanded) {
      setExpandedOrderIds(new Set(rawExpanded.split(",").filter(Boolean)));
    }
    const rawView = readUrlParam("view");
    if (!rawView) {
      try {
        const savedMode = localStorage.getItem("totem_admin_orders_view_mode");
        if (savedMode === "simplified" || savedMode === "detailed" || savedMode === "kanban") {
          setOrdersViewMode(savedMode);
        }
      } catch {}
    }
  }, [setOrdersViewMode]);

  const toggleOrdersViewMode = (mode: "simplified" | "detailed" | "kanban") => {
    setOrdersViewMode(mode);
    if (mode === "kanban" && statusFilter !== "all") {
      setStatusFilter("all");
      loadOrders("all", { silent: true });
    }
    try {
      localStorage.setItem("totem_admin_orders_view_mode", mode);
    } catch {}
  };

  const toggleOrderExpanded = (orderId: string) => {
    setExpandedOrderIds((prev) => {
      const next = new Set(prev);
      if (next.has(orderId)) {
        next.delete(orderId);
      } else {
        next.add(orderId);
      }
      const serialized = Array.from(next).join(",");
      writeUrlParams({ expanded: serialized || null });
      return next;
    });
  };

  // Seção ativa na Visão Detalhada Mobile por pedido ("all" | "address" | "payment" | "items")
  const [mobileDetailSectionByOrder, setMobileDetailSectionByOrder] = useState<
    Record<string, "all" | "address" | "payment" | "items">
  >({});

  const getMobileDetailSection = (orderId: string): "all" | "address" | "payment" | "items" => {
    return mobileDetailSectionByOrder[orderId] || "all";
  };

  const setMobileDetailSection = (
    orderId: string,
    section: "all" | "address" | "payment" | "items"
  ) => {
    setMobileDetailSectionByOrder((prev) => ({
      ...prev,
      [orderId]: section,
    }));
  };

  // Analytics de Funil
  const [funnelData, setFunnelData] = useState<any>(null);
  const [isLoadingAnalytics, setIsLoadingAnalytics] = useState(false);

  // Catálogo
  const [catalogData, setCatalogData] = useState<any>(null);
  const [isLoadingCatalog, setIsLoadingCatalog] = useState(false);
  const [editingItemId, setEditingItemId] = useState<string | null>(null);
  const [editFields, setEditFields] = useState<Record<string, any>>({});
  const [saveSuccessMsg, setSaveSuccessMsg] = useState("");

  // Modal de Detalhes do Pedido / Ficha CNC sincronizado com URL (?modalOrder=...)
  const [selectedOrder, setSelectedOrderState] = useState<OrderRecord | null>(null);
  const [copiedAddressId, setCopiedAddressId] = useState<string | null>(null);

  const setSelectedOrder = (
    next: OrderRecord | null | ((prev: OrderRecord | null) => OrderRecord | null)
  ) => {
    setSelectedOrderState((prev) => {
      const resolved = typeof next === "function" ? next(prev) : next;
      writeUrlParams({ modalOrder: resolved?.$id || null });
      return resolved;
    });
  };

  // Modal de Edição Completa do Pedido e Exclusão de Pedido sincronizado com URL (?editOrder=...)
  const [editingOrder, setEditingOrderState] = useState<OrderRecord | null>(null);
  const setEditingOrder = (order: OrderRecord | null) => {
    setEditingOrderState(order);
    writeUrlParams({ editOrder: order?.$id || null });
  };
  const [editOrderForm, setEditOrderForm] = useState<EditOrderFormState | null>(null);
  const [editModalFocusSection, setEditModalFocusSection] = useState<"all" | "execution" | "payment_proposal">("all");
  const [uploadingItemIdx, setUploadingItemIdx] = useState<number | null>(null);
  const [isSavingOrderEdit, setIsSavingOrderEdit] = useState(false);
  const [deletingOrder, setDeletingOrder] = useState<OrderRecord | null>(null);
  const [isDeletingOrder, setIsDeletingOrder] = useState(false);

  const isOrderConfirmedPaid = (order: OrderRecord): boolean => {
    return (
      ["paid", "in_production", "ready", "shipped", "delivered"].includes(order.status) ||
      order.payment?.status === "paid"
    );
  };

  const getOrderAddress = (order: OrderRecord): ParsedDeliveryAddress | null => {
    if (order.delivery_address) return order.delivery_address;
    try {
      if (order.delivery_address_json) {
        return JSON.parse(order.delivery_address_json);
      }
    } catch {}
    return null;
  };

  const getOrderAdditionalCharges = (
    orderOrAddr: OrderRecord | ParsedDeliveryAddress | null
  ): OrderAdditionalCharge[] => {
    if (!orderOrAddr) return [];
    if ("$id" in orderOrAddr || "order_number" in orderOrAddr) {
      const addr = getOrderAddress(orderOrAddr as OrderRecord);
      return Array.isArray(addr?.additionalCharges) ? addr.additionalCharges : [];
    }
    const addr = orderOrAddr as ParsedDeliveryAddress;
    return Array.isArray(addr?.additionalCharges) ? addr.additionalCharges : [];
  };

  const getOrderShipping = (order: OrderRecord): ShippingMethodInfo => {
    if (order.shipping_method) return order.shipping_method;
    const addr = getOrderAddress(order);
    if (addr?.shippingMethod) return addr.shippingMethod;
    if (order.shipping_cents > 0) {
      return {
        name: "Transportadora / Correios (Frete Contratado)",
        carrier: "Logística Homologada",
        priceCents: order.shipping_cents,
      };
    }
    return {
      name: "Retirada na Fábrica / Frete Isento",
      carrier: "X-Point Engenharia (SP)",
      priceCents: 0,
    };
  };

  const getOrderPaymentMethod = (order: OrderRecord): "pix" | "credit_card" => {
    const addr = getOrderAddress(order);
    const raw = order.payment?.payment_method || addr?.paymentMethod || "pix";
    return raw === "credit_card" ? "credit_card" : "pix";
  };

  const getOrderSheets = (order: OrderRecord): any[] => {
    if (Array.isArray(order.manufacturing_sheets) && order.manufacturing_sheets.length > 0) {
      return order.manufacturing_sheets;
    }
    try {
      if (order.manufacturing_sheet_json) {
        const parsed = JSON.parse(order.manufacturing_sheet_json);
        return Array.isArray(parsed) ? parsed : parsed ? [parsed] : [];
      }
    } catch {}
    return [];
  };

  const getCabinetCategoryLabel = (cabinetName: string): string => {
    const lower = (cabinetName || "").toLowerCase();
    if (lower.includes("balc") || lower.includes("mesa")) return "GABINETE DE BALCÃO / MESA";
    if (lower.includes("parede")) return "GABINETE DE PAREDE";
    return "GABINETE DE CHÃO (PEDESTAL)";
  };

  const getItemCabinetImage = (item: OrderItem, sheet: any): string => {
    // 1. Tenta foto salva no snapshot da ficha de fabricação
    const sheetImages = sheet?.dimensionsMm?.images;
    if (Array.isArray(sheetImages) && sheetImages.length > 0) {
      const validImg = sheetImages.find((u: string) => typeof u === "string" && u.startsWith("http") && !u.endsWith(".svg"));
      if (validImg) return validImg;
    }

    // 2. Tenta buscar no catálogo carregado
    const nameLower = (item.cabinet_name || "").toLowerCase();
    const colorLower = (item.color_name || "").toLowerCase();
    const isBlack = colorLower.includes("preto") || colorLower.includes("black") || colorLower.includes("grafite");

    if (catalogData?.models && Array.isArray(catalogData.models)) {
      const matchedModel = catalogData.models.find((m: any) => {
        const mName = (m.name || "").toLowerCase();
        return (
          mName === nameLower ||
          (nameLower.includes("balc") && (mName.includes("balc") || mName.includes("mesa"))) ||
          (nameLower.includes("parede") && mName.includes("parede")) ||
          (nameLower.includes("chão") && mName.includes("chão"))
        );
      });
      if (matchedModel) {
        try {
          const dims = matchedModel.dimensions_json ? JSON.parse(matchedModel.dimensions_json) : null;
          if (Array.isArray(dims?.images) && dims.images.length > 0) {
            const colorMatched = dims.images.find((u: string) =>
              isBlack ? u.toLowerCase().includes("preto") : u.toLowerCase().includes("branco")
            );
            if (colorMatched) return colorMatched;
            const firstHttp = dims.images.find((u: string) => typeof u === "string" && !u.endsWith(".svg"));
            if (firstHttp) return firstHttp;
          }
        } catch {}
        if (matchedModel.main_image && !matchedModel.main_image.endsWith(".svg")) {
          return matchedModel.main_image;
        }
      }
    }

    // 3. Imagens oficiais em alta definição por tipo e cor do gabinete
    if (nameLower.includes("balc") || nameLower.includes("mesa")) {
      return isBlack
        ? "https://financial.xpointsolucoes.com.br/xpoint/arquivos/gastrofood/TOTENS/MESA/totem%20mesa%20preto%20(1).png"
        : "https://financial.xpointsolucoes.com.br/xpoint/arquivos/gastrofood/TOTENS/MESA/totem%20mesa%20branco%20(1).png";
    }
    if (nameLower.includes("parede")) {
      return isBlack
        ? "https://financial.xpointsolucoes.com.br/xpoint/arquivos/gastrofood/TOTENS/PAREDE/totem%20parede%20preto%20(1).png"
        : "https://financial.xpointsolucoes.com.br/xpoint/arquivos/gastrofood/TOTENS/PAREDE/totem%20parede%20branco%20(10).png";
    }
    return isBlack
      ? "https://financial.xpointsolucoes.com.br/xpoint/arquivos/gastrofood/TOTENS/CHAO/totem%20chao%20preto%20(1).png"
      : "https://financial.xpointsolucoes.com.br/xpoint/arquivos/gastrofood/TOTENS/CHAO/totem%20chao%20branco%20(1).png";
  };

  const getItemAlertInfo = (order: OrderRecord, item: OrderItem, sheet: any, idx: number) => {
    const addr = getOrderAddress(order);
    const monName = item.monitor_name || "";
    const prtName = item.printer_name || "";
    const rdrName = item.reader_name || "";
    const colName = item.color_name || "";
    const cutoutText = sheet?.screenSpecs?.screenCutoutMm || "";

    const isCustomMonitor =
      Boolean(sheet?.isCustomMonitor || sheet?.customDimensions || sheet?.isCustomRequest) ||
      /sob medida|custom|outro|especial/i.test(monName) ||
      cutoutText.includes("Monitor Inteiro:") ||
      cutoutText.includes("Barras");

    const isCustomPrinter = /sob medida|custom|outro|especial/i.test(prtName);
    const isCustomReader = /sob medida|custom|outro|especial/i.test(rdrName);
    const isCustomColor = /sob medida|custom|outro|especial/i.test(colName);

    const itemNote =
      sheet?.customizationNotes ||
      sheet?.customerNotes ||
      sheet?.customNotes ||
      (idx === 0 && addr?.customerNotes ? addr.customerNotes : "") ||
      "";

    const engineeringNote =
      sheet?.engineeringAnalysis?.engineeringParecer &&
      order.order_number?.startsWith("CUST-")
        ? sheet.engineeringAnalysis.engineeringParecer
        : "";

    const itemAttachments: ExecutionAttachment[] = Array.isArray(sheet?.itemAttachments)
      ? sheet.itemAttachments
      : [];

    const hasDeviation =
      isCustomMonitor ||
      isCustomPrinter ||
      isCustomReader ||
      isCustomColor ||
      itemAttachments.length > 0 ||
      Boolean(itemNote && itemNote.trim().length > 0) ||
      Boolean(order.order_number?.startsWith("CUST-"));

    return {
      hasDeviation,
      isCustomMonitor,
      isCustomPrinter,
      isCustomReader,
      isCustomColor,
      cutoutText,
      customDims: sheet?.customDimensions || null,
      itemNote: itemNote.trim(),
      engineeringNote: engineeringNote.trim(),
      itemAttachments,
    };
  };

  const formatFullAddressText = (addr: ParsedDeliveryAddress | null): string => {
    if (!addr || !addr.street) return "Endereço não informado";
    const comp = addr.complement ? ` (${addr.complement})` : "";
    const neigh = addr.neighborhood ? ` - Bairro ${addr.neighborhood}` : "";
    const cityState = addr.city ? ` - ${addr.city}/${addr.state || "SP"}` : "";
    const cep = addr.cep ? ` - CEP: ${addr.cep}` : "";
    return `${addr.street}, nº ${addr.number || "S/N"}${comp}${neigh}${cityState}${cep}`;
  };

  const handleCopyAddress = (orderId: string, addr: ParsedDeliveryAddress | null, customerName?: string) => {
    const text = `${customerName ? `Destinatário: ${customerName}\n` : ""}${formatFullAddressText(addr)}`;
    navigator.clipboard.writeText(text);
    setCopiedAddressId(orderId);
    setTimeout(() => setCopiedAddressId(null), 2500);
  };

  // Auditoria
  const [auditLogs, setAuditLogs] = useState<AuditLog[]>([
    {
      id: "log_init",
      timestamp: new Date().toLocaleTimeString("pt-BR"),
      action: "Acesso Administrativo",
      target: "Painel Totem Pro",
      details: "Sessão iniciada e conectada ao cluster Appwrite Self-Hosted",
    },
  ]);

  const addAuditLog = (action: string, target: string, details: string) => {
    setAuditLogs((prev) => [
      {
        id: `log_${Date.now()}`,
        timestamp: new Date().toLocaleTimeString("pt-BR"),
        action,
        target,
        details,
      },
      ...prev,
    ]);
  };

  const ordersRef = React.useRef<OrderRecord[]>([]);
  useEffect(() => {
    ordersRef.current = orders;
  }, [orders]);
  const lastOrdersSignatureRef = React.useRef<string>("");
  const lastAdsSignatureRef = React.useRef<string>("");

  const computeOrdersSignature = (
    list: OrderRecord[],
    counts?: Record<string, number>,
    totalAll?: number
  ): string => {
    try {
      return JSON.stringify({
        totalAll: totalAll ?? list.length,
        counts: counts || {},
        orders: list.map((o) => ({
          id: o.$id,
          num: o.order_number,
          st: o.status,
          tot: o.total_cents,
          shp: o.shipping_cents,
          cn: o.customer_name,
          cd: o.customer_document,
          cw: o.customer_whatsapp,
          pSt: o.payment?.status,
          pGid: o.payment?.gateway_payment_id,
          pExp: o.payment?.expires_at,
          gDiag: o.gateway_diagnosis?.code,
          addr: o.delivery_address_json,
          mSheet: o.manufacturing_sheet_json,
          items: (o.items || []).map(
            (i) => `${i.$id}:${i.quantity}:${i.cabinet_name}:${i.color_name}:${i.monitor_name}:${i.printer_name}:${i.subtotal_cents}`
          ),
        })),
      });
    } catch {
      return String(Date.now());
    }
  };

  // Hidratação instantânea do cache local para abertura imediata (0ms) + Checagem de Auth
  useEffect(() => {
    try {
      const cachedOrdersRaw = localStorage.getItem("totem_admin_orders_offline_cache");
      const cachedCountsRaw = localStorage.getItem("totem_admin_orders_counts_cache");
      if (cachedOrdersRaw) {
        const parsedOrders = JSON.parse(cachedOrdersRaw);
        if (Array.isArray(parsedOrders) && parsedOrders.length > 0) {
          setOrders(parsedOrders);
          ordersRef.current = parsedOrders;
          parsedOrders.forEach((o: OrderRecord) => {
            if (o.$id) knownOrderIdsRef.current.add(o.$id);
          });
        }
      }
      if (cachedCountsRaw) {
        const parsedCounts = JSON.parse(cachedCountsRaw);
        if (parsedCounts && typeof parsedCounts.statusCounts === "object") {
          setOrderStatusCounts(parsedCounts.statusCounts);
        }
        if (typeof parsedCounts?.totalAll === "number") {
          setTotalAllOrdersCount(parsedCounts.totalAll);
        }
      }
    } catch {}

    fetch("/api/auth/session")
      .then((res) => res.json())
      .then((data) => {
        if (data.ok && data.authenticated) {
          if (data.user?.role === "seller") {
            window.location.href = "/vendedor";
            return;
          }
          if (data.user?.role === "production") {
            window.location.href = "/producao";
            return;
          }
          setIsAuthenticated(true);
          setCurrentUser(data.user);
          return;
        }

        // Fallback para checar legacy admin token
        return fetch("/api/admin/auth")
          .then((res) => res.json())
          .then((legacyData) => {
            if (legacyData.ok && legacyData.authenticated) {
              setIsAuthenticated(true);
              setCurrentUser({ name: "Administrador Root", email: "admin@totempro.com.br", role: "admin" });
            } else {
              setIsAuthenticated(false);
            }
          });
      })
      .catch(() => setIsAuthenticated(false));
  }, []);

  // Carregar Pedidos (com Atualização Silenciosa / Oculta por Diff, Sem Piscar a Tela)
  const loadOrders = async (
    status = statusFilter,
    options?: { silent?: boolean }
  ) => {
    const isSilent = Boolean(options?.silent);
    // Só exibe spinner de tela cheia se ainda não houver nenhum pedido na tela
    if (!isSilent && ordersRef.current.length === 0) {
      setIsLoadingOrders(true);
    }
    try {
      const url =
        status && status !== "all" && status !== "ads"
          ? `/api/admin/orders?status=${status}`
          : `/api/admin/orders`;
      const res = await fetch(url, { cache: "no-store" });
      const json = await res.json();
      if (json.ok) {
        const fetchedOrders: OrderRecord[] = json.data || [];
        const fetchedCounts =
          json.statusCounts && typeof json.statusCounts === "object"
            ? json.statusCounts
            : undefined;
        const fetchedTotalAll =
          typeof json.totalAll === "number"
            ? json.totalAll
            : !status || status === "all" || status === "ads"
            ? fetchedOrders.length
            : undefined;

        // Detecta chegada de novos pedidos em tempo real para tocar sino + notificação nativa
        if (knownOrderIdsRef.current.size > 0 && fetchedOrders.length > 0) {
          const brandNewOrders = fetchedOrders.filter(
            (o) => o.$id && !knownOrderIdsRef.current.has(o.$id)
          );
          if (brandNewOrders.length > 0 && pwaSoundAlerts) {
            playOrderChime();
            const newest = brandNewOrders[0];
            triggerNativeOrderNotification(
              `🎉 Novo Pedido ${newest.order_number}!`,
              `${newest.customer_name || "Cliente"} • ${formatBRL(newest.total_cents)}`
            );
          }
        }
        fetchedOrders.forEach((o) => {
          if (o.$id) knownOrderIdsRef.current.add(o.$id);
        });

        // Verifica de forma oculta se houve qualquer mudança real nos dados antes de mexer na tela
        const nextSignature = `${status || "all"}::${computeOrdersSignature(
          fetchedOrders,
          fetchedCounts,
          fetchedTotalAll
        )}`;
        const hasChanges = nextSignature !== lastOrdersSignatureRef.current;

        if (!isSilent || hasChanges) {
          lastOrdersSignatureRef.current = nextSignature;
          setOrders(fetchedOrders);
          ordersRef.current = fetchedOrders;
          setLastSyncTimeStr(
            new Date().toLocaleTimeString("pt-BR", {
              hour: "2-digit",
              minute: "2-digit",
              second: "2-digit",
            })
          );

          if (fetchedCounts) {
            setOrderStatusCounts(fetchedCounts);
            try {
              const pendingBadgeCount =
                Number(fetchedCounts.awaiting_payment || 0) +
                Number(fetchedCounts.paid || 0) +
                Number(fetchedCounts.awaiting_custom_analysis || 0);
              if ("setAppBadge" in navigator) {
                if (pendingBadgeCount > 0) {
                  (navigator as any).setAppBadge(pendingBadgeCount).catch(() => {});
                } else {
                  (navigator as any).clearAppBadge?.().catch(() => {});
                }
              }
            } catch {}
          }
          if (typeof fetchedTotalAll === "number") {
            setTotalAllOrdersCount(fetchedTotalAll);
          }

          // Salva snapshot local para carregamento instantâneo e modo offline
          try {
            if (!status || status === "all") {
              localStorage.setItem(
                "totem_admin_orders_offline_cache",
                JSON.stringify(fetchedOrders.slice(0, 30))
              );
            }
            if (fetchedCounts) {
              localStorage.setItem(
                "totem_admin_orders_counts_cache",
                JSON.stringify({
                  statusCounts: fetchedCounts,
                  totalAll: fetchedTotalAll ?? fetchedOrders.length,
                })
              );
            }
          } catch {}
        }

        const modalOrderId = readUrlParam("modalOrder");
        if (modalOrderId && !selectedOrder) {
          const found = fetchedOrders.find(
            (o) => o.$id === modalOrderId || o.order_number === modalOrderId
          );
          if (found) setSelectedOrderState(found);
        }
        const editOrderId = readUrlParam("editOrder");
        if (editOrderId && !editingOrder) {
          const foundEdit = fetchedOrders.find(
            (o) => o.$id === editOrderId || o.order_number === editOrderId
          );
          if (foundEdit) handleOpenEditOrder(foundEdit);
        }
      }
    } catch (err) {
      console.error("Erro ao carregar pedidos:", err);
      // Fallback para Cache Local se estiver Offline
      try {
        const cached = localStorage.getItem("totem_admin_orders_offline_cache");
        if (cached && ordersRef.current.length === 0) {
          const parsed = JSON.parse(cached);
          if (Array.isArray(parsed)) {
            setOrders(parsed);
            ordersRef.current = parsed;
          }
        }
      } catch {}
    } finally {
      setIsLoadingOrders(false);
    }
  };

  // Auto-Sync Oculto/Silencioso a cada 45 segundos (só atualiza a tela se houver mudanças reais)
  useEffect(() => {
    if (!isAuthenticated || !pwaAutoSync) return;
    const timer = setInterval(() => {
      if (typeof document !== "undefined" && document.visibilityState === "visible") {
        loadOrders(statusFilter, { silent: true });
        if (statusFilter === "ads") {
          loadAdsLeads(false, true);
        }
      }
    }, 45000);
    return () => clearInterval(timer);
  }, [isAuthenticated, pwaAutoSync, statusFilter, pwaSoundAlerts]);

  // Compartilhamento Nativo do Celular (Web Share API)
  const handleShareOrderNative = async (order: OrderRecord) => {
    const addr = getOrderAddress(order);
    const shipping = getOrderShipping(order);
    const payMethod = getOrderPaymentMethod(order);
    const itemsText = (order.items || [])
      .map((it) => `• ${it.quantity}x ${it.cabinet_name} (${it.color_name})`)
      .join("\n");
    const addrLine = addr?.street
      ? `${addr.street}, nº ${addr.number || "S/N"}${addr.complement ? ` (${addr.complement})` : ""} — ${addr.neighborhood || ""}, ${addr.city}/${addr.state || "SP"} • CEP ${addr.cep || ""}`
      : "Endereço não informado";

    const shareText = [
      `📦 *Pedido ${order.order_number} — Totem Pro*`,
      `👤 Cliente: ${order.customer_name || "—"} (${order.customer_document || "—"})`,
      `📱 WhatsApp: ${order.customer_whatsapp || "—"}`,
      `🛠️ Itens:\n${itemsText}`,
      `🚚 Entrega: ${shipping.name}`,
      `📍 Endereço: ${addrLine}`,
      `💰 Total: ${formatBRL(order.total_cents)} (${payMethod === "credit_card" ? "Cartão" : "PIX"})`,
    ].join("\n");

    try {
      if (navigator.share) {
        await navigator.share({
          title: `Pedido ${order.order_number} — ${order.customer_name}`,
          text: shareText,
          url: `${window.location.origin}/admin?tab=orders&modalOrder=${order.order_number}`,
        });
        return;
      }
    } catch {}

    try {
      await navigator.clipboard.writeText(shareText);
      setSaveSuccessMsg(`Resumo do pedido ${order.order_number} copiado para compartilhar!`);
      setTimeout(() => setSaveSuccessMsg(""), 3500);
    } catch {}
  };

  // Carregar Catálogo
  const loadCatalog = async () => {
    setIsLoadingCatalog(true);
    try {
      const res = await fetch("/api/admin/catalog");
      const json = await res.json();
      if (json.ok) {
        setCatalogData(json.data);
      }
    } catch (err) {
      console.error("Erro ao carregar catálogo:", err);
    } finally {
      setIsLoadingCatalog(false);
    }
  };

  // Estados para Botão ADS (Carrinhos Abandonados, Conversões Google Ads & Leads)
  const [adsRecords, setAdsRecords] = useState<AdsLeadCartRecord[]>([]);
  const [adsSummary, setAdsSummary] = useState<any>(null);
  const [isLoadingAdsLeads, setIsLoadingAdsLeads] = useState(false);

  const loadAdsLeads = async (forceRefresh = false, silent = false) => {
    if (!silent) {
      setIsLoadingAdsLeads(true);
    }
    try {
      const res = await fetch(
        `/api/admin/ads-leads${forceRefresh ? "?refresh=true" : ""}`,
        { cache: "no-store" }
      );
      const json = await res.json();
      if (json.success && Array.isArray(json.records)) {
        const sig = json.records
          .map((r: AdsLeadCartRecord) => `${r.id}:${r.status}:${r.updatedAt || ""}:${r.commercialNotes || ""}`)
          .join("|");
        if (!silent || sig !== lastAdsSignatureRef.current) {
          lastAdsSignatureRef.current = sig;
          setAdsRecords(json.records);
          setAdsSummary(json.summary || null);
        }
      }
    } catch (err) {
      console.error("Erro ao carregar registros ADS:", err);
    } finally {
      if (!silent) {
        setIsLoadingAdsLeads(false);
      }
    }
  };

  const handleUpdateAdsRecord = async (
    id: string,
    patch: {
      status?: AdsLeadStatus;
      commercialNotes?: string;
      customer?: Partial<AdsLeadCartRecord["customer"]>;
    }
  ) => {
    try {
      const res = await fetch("/api/admin/ads-leads", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id, ...patch }),
      });
      const json = await res.json();
      if (json.success && json.record) {
        setAdsRecords((prev) =>
          prev.map((r) => (r.id === id ? json.record : r))
        );
        setSaveSuccessMsg("Registro ADS atualizado e salvo no Appwrite!");
        setTimeout(() => setSaveSuccessMsg(""), 3500);
      }
    } catch (err) {
      console.error("Erro ao atualizar registro ADS:", err);
    }
  };

  const handleDeleteAdsRecord = async (id: string) => {
    try {
      const res = await fetch(`/api/admin/ads-leads?id=${encodeURIComponent(id)}`, {
        method: "DELETE",
      });
      const json = await res.json();
      if (json.success) {
        setAdsRecords((prev) => prev.filter((r) => r.id !== id));
        setSaveSuccessMsg("Registro ADS removido.");
        setTimeout(() => setSaveSuccessMsg(""), 3500);
      }
    } catch (err) {
      console.error("Erro ao excluir registro ADS:", err);
    }
  };

  // Carregar Telemetria de Funil & Abandono
  const loadAnalytics = async () => {
    setIsLoadingAnalytics(true);
    try {
      const res = await fetch("/api/analytics/funnel");
      const json = await res.json();
      if (json.ok) {
        setFunnelData(json);
      }
    } catch (err) {
      console.error("Erro ao carregar telemetria de funil:", err);
    } finally {
      setIsLoadingAnalytics(false);
    }
  };

  useEffect(() => {
    if (isAuthenticated) {
      const initialStatus = readUrlParam("status") || statusFilter;
      // 1. Prioridade Máxima: carrega Pedidos imediatamente
      if (initialStatus !== "ads") {
        loadOrders(initialStatus);
      } else {
        loadOrders("all", { silent: true });
        loadAdsLeads(false, false);
      }
      // 2. Carregamento Escalonado em Segundo Plano (não compete com a abertura dos pedidos)
      const secondaryTimer = setTimeout(() => {
        if (initialStatus !== "ads") {
          loadAdsLeads(false, true);
        }
        loadCatalog();
        loadAnalytics();
      }, 650);
      return () => clearTimeout(secondaryTimer);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isAuthenticated]);

  // Login
  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsLoggingIn(true);
    setLoginError("");

    try {
      const res = await fetch("/api/admin/auth", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ password: passwordInput }),
      });
      const data = await res.json();

      if (data.ok) {
        setIsAuthenticated(true);
        addAuditLog("Login", "Administrador", "Autenticado via chave mestra");
      } else {
        setLoginError(data.error || "Senha inválida.");
      }
    } catch (err: any) {
      setLoginError("Erro na conexão: " + err.message);
    } finally {
      setIsLoggingIn(false);
    }
  };

  // Logout
  const handleLogout = async () => {
    try {
      await fetch("/api/auth/logout", { method: "POST" });
      await fetch("/api/admin/auth", { method: "DELETE" });
    } finally {
      setIsAuthenticated(false);
      setCurrentUser(null);
    }
  };

  // Atualizar Status do Pedido (com atualização otimista imediata em 0ms para fluidez no Quadro Trello)
  const handleUpdateOrderStatus = async (orderId: string, newStatus: string) => {
    const prevOrdersSnapshot = ordersRef.current;
    const targetOrder = prevOrdersSnapshot.find((o) => o.$id === orderId);
    const oldStatus = targetOrder?.status;

    if (targetOrder && oldStatus !== newStatus) {
      const nextOrders = prevOrdersSnapshot.map((o) =>
        o.$id === orderId ? { ...o, status: newStatus } : o
      );
      setOrders(nextOrders);
      ordersRef.current = nextOrders;
      if (oldStatus) {
        setOrderStatusCounts((prev) => ({
          ...prev,
          [oldStatus]: Math.max(0, (Number(prev[oldStatus]) || 1) - 1),
          [newStatus]: (Number(prev[newStatus]) || 0) + 1,
        }));
      }
      if (selectedOrder && selectedOrder.$id === orderId) {
        setSelectedOrder((prev) => (prev ? { ...prev, status: newStatus } : null));
      }
    }

    try {
      const res = await fetch(`/api/admin/orders/${orderId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: newStatus }),
      });
      const json = await res.json();
      if (json.ok) {
        addAuditLog("Atualização de Status", `Pedido #${orderId.substring(0, 8)}`, `Transição para "${newStatus}"`);
        loadOrders(statusFilter, { silent: true });
      } else {
        loadOrders(statusFilter, { silent: true });
      }
    } catch (err) {
      console.error("Erro ao mudar status:", err);
      loadOrders(statusFilter, { silent: true });
    }
  };

  // Salvar Metadados do Card no Quadro Trello (Etiquetas, Checklist, Comentários, Capa, Operador e Prazo SLA)
  const handleSaveTrelloMetadata = async (order: OrderRecord, nextMeta: TrelloCardMetadata) => {
    try {
      const prevAddr = getOrderAddress(order) || ({} as ParsedDeliveryAddress);
      const prevExec = createDefaultExecutionOrder(prevAddr.executionOrder || null);

      const nextExec: OrderExecutionData = {
        ...prevExec,
        technicianName:
          nextMeta.assignedOperator !== undefined ? nextMeta.assignedOperator : prevExec.technicianName,
        priority: nextMeta.priority !== undefined ? nextMeta.priority : prevExec.priority,
        deadlineDate:
          nextMeta.dueDate !== undefined ? nextMeta.dueDate : prevExec.deadlineDate,
        trelloCard: {
          ...(prevExec.trelloCard || {}),
          ...nextMeta,
          updatedAt: new Date().toISOString(),
        },
      };

      const nextDeliveryAddress = {
        ...prevAddr,
        executionOrder: nextExec,
      };
      const serializedAddr = JSON.stringify(nextDeliveryAddress);

      // Atualização otimista imediata na tela (0ms)
      setOrders((prev) => {
        const updated = prev.map((o) =>
          o.$id === order.$id
            ? {
                ...o,
                delivery_address: nextDeliveryAddress,
                delivery_address_json: serializedAddr,
              }
            : o
        );
        ordersRef.current = updated;
        return updated;
      });

      const res = await fetch(`/api/admin/orders/${order.$id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          delivery_address_json: serializedAddr,
        }),
      });
      const json = await res.json();
      if (json.ok) {
        loadOrders(statusFilter, { silent: true });
      }
    } catch (err) {
      console.error("Erro ao salvar metadados Trello do pedido:", err);
    }
  };

  // Ações de Pagamento Mercado Pago (Sincronizar, Regenerar Pix 24h ou Link Cartão 72h)
  const [paymentActionOrderId, setPaymentActionOrderId] = useState<string | null>(null);
  const [copiedPaymentLinkOrderId, setCopiedPaymentLinkOrderId] = useState<string | null>(null);

  const handleOrderPaymentAction = async (
    order: OrderRecord,
    action: "sync" | "regenerate_pix" | "regenerate_card"
  ) => {
    if (paymentActionOrderId) return;
    setPaymentActionOrderId(`${order.$id}:${action}`);
    try {
      const res = await fetch(`/api/admin/orders/${order.$id}/payment`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action }),
      });
      const json = await res.json();
      if (!res.ok || !json.ok) {
        alert(json.error || "Falha ao comunicar com o Mercado Pago.");
        return;
      }
      setSaveSuccessMsg(json.message || "Operação Mercado Pago concluída com sucesso!");
      setTimeout(() => setSaveSuccessMsg(""), 4500);
      if (json.customerPaymentUrl && (action === "regenerate_pix" || action === "regenerate_card")) {
        try {
          await navigator.clipboard.writeText(json.customerPaymentUrl);
          setCopiedPaymentLinkOrderId(order.$id);
          setTimeout(() => setCopiedPaymentLinkOrderId(null), 3500);
        } catch {}
      }
      addAuditLog(
        action === "regenerate_pix"
          ? "Novo Pix MP (24h)"
          : action === "regenerate_card"
          ? "Novo Link Cartão MP (72h)"
          : "Sincronização MP",
        `Pedido #${order.order_number}`,
        json.message || "Operação Mercado Pago concluída"
      );
      await loadOrders();
    } catch (err: any) {
      console.error("Erro na ação Mercado Pago:", err);
      alert("Erro de comunicação com o servidor.");
    } finally {
      setPaymentActionOrderId(null);
    }
  };

  const handleCopyCustomerPaymentLink = async (order: OrderRecord) => {
    const link =
      order.customer_payment_url ||
      order.payment?.checkout_url ||
      `${window.location.origin}/?view=checkout`;
    try {
      await navigator.clipboard.writeText(link);
      setCopiedPaymentLinkOrderId(order.$id);
      setSaveSuccessMsg(`Link de pagamento do pedido ${order.order_number} copiado!`);
      setTimeout(() => {
        setCopiedPaymentLinkOrderId(null);
        setSaveSuccessMsg("");
      }, 3000);
    } catch {}
  };

  const buildCustomerPaymentWhatsAppText = (order: OrderRecord, customPaymentUrl?: string): string => {
    const shipping = getOrderShipping(order);
    const additionalCharges = getOrderAdditionalCharges(order);
    const payUrl =
      customPaymentUrl ||
      order.customer_payment_url ||
      order.payment?.checkout_url ||
      `${typeof window !== "undefined" ? window.location.origin : "https://totem.xpointsolucoes.com.br"}/checkout/retorno?orderId=${order.$id}`;

    const itemsLines = (order.items || [])
      .map((it, i) => {
        const resolved = resolveKitEquipmentSummary({
          monitorName: it.monitor_name,
          printerName: it.printer_name,
          readerName: it.reader_name,
        });
        const lines = [
          `*${i + 1}. ${it.quantity}x ${it.cabinet_name}* (${it.color_name})`,
          `   • Monitor: ${resolved.monitorDisplay}`,
          `   • Impressora: ${resolved.printerDisplay}`,
        ];
        if (!resolved.isKit || resolved.hasReader) {
          lines.push(`   • Leitor: ${resolved.readerDisplay}`);
        } else if (resolved.accessoriesSummary) {
          lines.push(`   • Acessórios do Kit: ${resolved.accessoriesSummary}`);
        }
        lines.push(`   • Subtotal Item: *${formatBRL(it.subtotal_cents)}*`);
        return lines.join("\n");
      })
      .join("\n\n");

    const extrasLines =
      additionalCharges.length > 0
        ? `\n\n🏷️ *DESCONTOS / ACRÉSCIMOS COM MOTIVO:*\n` +
          additionalCharges
            .map((ch) => {
              const isDisc = ch.type === "discount" || Number(ch.amountCents) < 0;
              const absTotal = Math.abs(Number(ch.amountCents) || 0) * Math.max(1, Number(ch.quantity) || 1);
              return `   • ${ch.quantity && ch.quantity > 1 ? `${ch.quantity}x ` : ""}${ch.description}: *${
                isDisc ? "-" : "+"
              } ${formatBRL(absTotal)}*`;
            })
            .join("\n")
        : "";

    const extraAdditionsCents = additionalCharges
      .filter((ch) => ch.type !== "discount" && Number(ch.amountCents) >= 0)
      .reduce((acc, ch) => acc + Math.abs(Number(ch.amountCents) || 0) * Math.max(1, Number(ch.quantity) || 1), 0);

    const extraDiscountsCents = additionalCharges
      .filter((ch) => ch.type === "discount" || Number(ch.amountCents) < 0)
      .reduce((acc, ch) => acc + Math.abs(Number(ch.amountCents) || 0) * Math.max(1, Number(ch.quantity) || 1), 0);

    const isCardMethod = getOrderPaymentMethod(order) === "credit_card";
    const card10xEst = isCardMethod ? estimateMercadoPago10xFromCardCharge(order.total_cents) : null;

    return [
      `Olá *${order.customer_name || "Cliente"}*! Tudo bem?`,
      `Segue o resumo atualizado e a condição de pagamento do seu pedido na *Totem Pro — X-Point Engenharia*:`,
      ``,
      `📦 *Pedido:* #${order.order_number}`,
      ``,
      `🛒 *ITENS CONFIGURADOS:*`,
      itemsLines + extrasLines,
      ``,
      `💰 *RESUMO FINANCEIRO:*`,
      `• Subtotal Gabinetes: ${formatBRL(order.subtotal_cents)}`,
      ...(extraAdditionsCents > 0 ? [`• Acréscimos / Serviços Extras: + ${formatBRL(extraAdditionsCents)}`] : []),
      ...(extraDiscountsCents > 0 ? [`• Descontos Concedidos: - ${formatBRL(extraDiscountsCents)}`] : []),
      `• Frete (${shipping.name}): ${order.shipping_cents > 0 ? formatBRL(order.shipping_cents) : "Grátis / Isento"}`,
      isCardMethod && card10xEst
        ? `*VALOR BASE (Cartão 1x): ${formatBRL(order.total_cents)}*\n_(No Mercado Pago: 1x sem juros adicionais ou até 10x de ~${formatBRL(card10xEst.buyer10xInstallmentCents)} • Total ~${formatBRL(card10xEst.buyer10xTotalCents)} c/ juros da operadora)_`
        : `*VALOR TOTAL (PIX): ${formatBRL(order.total_cents)}*`,
      ``,
      `🔗 *Link Seguro de Pagamento (Pix à Vista ou Cartão 1x a 10x MP):*`,
      payUrl,
    ].join("\n");
  };

  const [sendingWaOrderId, setSendingWaOrderId] = useState<string | null>(null);
  const [correiosLabelOrder, setCorreiosLabelOrder] = useState<OrderRecord | null>(null);
  const [printingProductionOrder, setPrintingProductionOrder] = useState<OrderRecord | null>(null);
  const [showQuickMpCalculator, setShowQuickMpCalculator] = useState<boolean>(false);
  const [quickMpPixInputBRL, setQuickMpPixInputBRL] = useState<string>("1558.00");

  const handleSendPaymentToCustomerWhatsAppApi = async (order: OrderRecord) => {
    if (sendingWaOrderId) return;
    setSendingWaOrderId(order.$id);
    const messageText = buildCustomerPaymentWhatsAppText(order);
    try {
      const res = await fetch("/api/admin/orders/notify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mode: "send_to_customer",
          orderId: order.$id,
          orderNumber: order.order_number,
          customerName: order.customer_name,
          customerWhatsapp: order.customer_whatsapp,
          message: messageText,
        }),
      });
      const json = await res.json();
      if (json.ok) {
        setSaveSuccessMsg(`Cobrança e resumo do pedido ${order.order_number} enviados no WhatsApp de ${order.customer_name}!`);
        setTimeout(() => setSaveSuccessMsg(""), 4500);
        addAuditLog("Cobrança WhatsApp Enviada", `Pedido #${order.order_number}`, `Enviado para ${order.customer_whatsapp}`);
      } else {
        // Fallback: abre o wa.me com o texto completo
        const cleanPhone = (order.customer_whatsapp || "").replace(/\D/g, "");
        if (cleanPhone) {
          window.open(`https://wa.me/55${cleanPhone}?text=${encodeURIComponent(messageText)}`, "_blank");
        } else {
          alert(json.error || "Cliente não possui número de WhatsApp cadastrado.");
        }
      }
    } catch {
      const cleanPhone = (order.customer_whatsapp || "").replace(/\D/g, "");
      if (cleanPhone) {
        window.open(
          `https://wa.me/55${cleanPhone}?text=${encodeURIComponent(messageText)}`,
          "_blank"
        );
      }
    } finally {
      setSendingWaOrderId(null);
    }
  };

  const computeEditFormBreakdown = (form: EditOrderFormState) => {
    return buildOrderFinancialBreakdown({
      items: (form.items || []).map((it) => ({
        cabinet_name: it.cabinet_name,
        color_name: it.color_name,
        quantity: it.quantity || 1,
        unit_price_cents: it.unit_price_cents,
        subtotal_cents: it.subtotal_cents,
        monitor_name: it.monitor_name,
        printer_name: it.printer_name,
        reader_name: it.reader_name,
        kit_items_snapshot: it.is_kit ? it.kit_items : null,
      })),
      sheets: (form.items || []).map((it) => ({
        kitItemsSnapshot: it.is_kit ? it.kit_items : null,
        assemblyService: it.include_assembly ? "Montagem Especializada (+ R$ 999)" : null,
      })),
      additionalCharges: form.additional_charges || [],
      discountCents: Number(form.discount_cents) || 0,
      couponCode: form.coupon_code || null,
      shippingCents: Number(form.shipping_cents) || 0,
      shippingName: form.shipping_name || "Frete",
      paymentMethod: form.payment_method,
    });
  };

  const resolveEditFormPixAndCardTotals = (form: EditOrderFormState) => {
    const fin = computeEditFormBreakdown(form);
    const currentTotal = Math.max(0, Number(form.total_cents) || 0);
    let basePixTotalCents = fin.pixTotalCents;

    if (form.payment_method === "pix") {
      basePixTotalCents = currentTotal > 0 ? currentTotal : fin.pixTotalCents;
    } else {
      if (currentTotal === fin.cardTotalCents || currentTotal === fin.pixTotalCents) {
        basePixTotalCents = fin.pixTotalCents;
      } else if (currentTotal > 0) {
        basePixTotalCents = Math.round(currentTotal * 0.95);
      }
    }

    const safeCardTotalCents = calculateSafeCardChargeCents(basePixTotalCents);
    const sim = simulateMercadoPagoCardBreakdown(basePixTotalCents);

    return {
      fin,
      basePixTotalCents,
      safeCardTotalCents,
      sim,
    };
  };

  const recalculateEditFormTotals = (form: EditOrderFormState): EditOrderFormState => {
    const fin = computeEditFormBreakdown(form);
    const isCard = form.payment_method === "credit_card";
    return {
      ...form,
      subtotal_cents: isCard ? Math.max(0, fin.cardTotalCents - fin.shippingCents) : fin.pixProductsSubtotalCents,
      total_cents: isCard ? fin.cardTotalCents : fin.pixTotalCents,
    };
  };

  // Abrir Modal de Edição Completa do Pedido (com opção de foco na Ordem de Execução ou Proposta/Adicionais)
  const handleOpenEditOrder = (
    order: OrderRecord,
    focusSection: "all" | "execution" | "payment_proposal" = "all"
  ) => {
    const addr = getOrderAddress(order);
    const shipping = getOrderShipping(order);
    const payMethod = getOrderPaymentMethod(order);
    const sheets = getOrderSheets(order);
    const existingCharges: OrderAdditionalCharge[] = Array.isArray(addr?.additionalCharges)
      ? addr!.additionalCharges!.map((c, idx) => ({
          id: c.id || `extra_${idx}_${Date.now()}`,
          type: c.type === "discount" || Number(c.amountCents) < 0 ? "discount" : "addition",
          description: c.description || "",
          amountCents: Math.abs(Number(c.amountCents) || 0),
          quantity: Math.max(1, Number(c.quantity) || 1),
        }))
      : [];

    const editableItems: EditableOrderItem[] = (order.items || []).map((it, idx) => {
      const sheet = sheets[idx] || null;
      const kitSnapshot =
        Array.isArray(sheet?.kitItemsSnapshot) && sheet.kitItemsSnapshot.length > 0
          ? sheet.kitItemsSnapshot
          : Array.isArray((it as any).kit_items_snapshot) && (it as any).kit_items_snapshot.length > 0
          ? (it as any).kit_items_snapshot
          : null;
      const resolved = resolveKitEquipmentSummary({
        kitItemsSnapshot: kitSnapshot,
        monitorName: it.monitor_name,
        printerName: it.printer_name,
        readerName: it.reader_name,
      });
      const initialKitItems =
        kitSnapshot ||
        DEFAULT_KIT_SUB_ITEMS.map((sub) => {
          if (resolved.isKit) {
            if (sub.category === "monitor" && !resolved.hasMonitorInKit) return { ...sub, selected: false };
            if (sub.category === "printer" && !resolved.hasPrinterInKit) return { ...sub, selected: false };
          }
          return { ...sub };
        });
      const includeAssembly =
        Boolean((sheet as any)?.includeAssemblyService) ||
        String(sheet?.assemblyService || "").includes("999");

      return {
        $id: it.$id,
        cabinet_name: it.cabinet_name || "Gabinete de Parede",
        color_name: it.color_name || "Branco TX (MaDeFibra BP)",
        monitor_name: resolved.monitorDisplay || "Nenhum",
        printer_name: resolved.printerDisplay || "Nenhum",
        reader_name: resolved.isKit
          ? resolved.hasReader
            ? resolved.readerDisplay
            : resolved.accessoriesSummary || "Kit Completo (Coolers + Régua + Cabos)"
          : resolved.readerDisplay || "Sem leitor",
        unit_price_cents: it.unit_price_cents || 0,
        quantity: it.quantity || 1,
        subtotal_cents: it.subtotal_cents || 0,
        screenCutoutMm: sheet?.screenSpecs?.screenCutoutMm || "",
        customizationNotes:
          sheet?.customizationNotes ||
          sheet?.customerNotes ||
          sheet?.customNotes ||
          "",
        itemAttachments: Array.isArray(sheet?.itemAttachments) ? sheet.itemAttachments : [],
        is_kit: resolved.isKit,
        kit_items: initialKitItems,
        include_assembly: includeAssembly,
        delivery_checklist: Array.isArray((it as any).delivery_checklist)
          ? (it as any).delivery_checklist
          : Array.isArray((sheet as any)?.deliveryChecklist)
          ? (sheet as any).deliveryChecklist
          : buildOrderDeliveryChecklist({
              cabinetName: it.cabinet_name,
              colorName: it.color_name,
              quantity: it.quantity || 1,
              kitItemsSnapshot: resolved.isKit ? initialKitItems : null,
              monitorName: it.monitor_name,
              printerName: it.printer_name,
              readerName: it.reader_name,
              includeAssemblyService: includeAssembly,
            }),
      };
    });

    setEditModalFocusSection(focusSection);
    setEditingOrder(order);
    setEditOrderForm({
      status: order.status || "awaiting_payment",
      payment_method: payMethod,
      customer_name: order.customer_name || "",
      customer_document: order.customer_document || "",
      customer_email: order.customer_email || "",
      customer_whatsapp: order.customer_whatsapp || "",
      cep: addr?.cep || "",
      street: addr?.street || "",
      number: addr?.number || "",
      complement: addr?.complement || "",
      neighborhood: addr?.neighborhood || "",
      city: addr?.city || "",
      state: addr?.state || "SP",
      shipping_name: shipping.name || "PAC (Correios)",
      shipping_carrier: shipping.carrier || "Correios",
      shipping_cents: order.shipping_cents || 0,
      subtotal_cents: order.subtotal_cents || 0,
      discount_cents: order.discount_cents || addr?.discountCents || 0,
      coupon_code: order.coupon_code || addr?.couponCode || "",
      total_cents: order.total_cents || 0,
      order_notes: addr?.customerNotes || "",
      execution_order: createDefaultExecutionOrder(addr?.executionOrder || null),
      items: editableItems,
      additional_charges: existingCharges,
    });
  };

  // Upload de Foto/Vídeo diretamente em um Item específico do Pedido
  const handleUploadItemMedia = async (itemIdx: number, files: FileList | File[]) => {
    if (!editOrderForm || !editingOrder) return;
    const fileArray = Array.from(files);
    if (fileArray.length === 0) return;

    setUploadingItemIdx(itemIdx);
    const uploaded: ExecutionAttachment[] = [];

    try {
      for (const file of fileArray) {
        const formData = new FormData();
        formData.append("file", file);
        formData.append("orderNumber", `${editingOrder.order_number}_ITEM${itemIdx + 1}`);
        formData.append("caption", file.name);

        const res = await fetch("/api/admin/orders/media", {
          method: "POST",
          body: formData,
        });
        const json = await res.json();
        if (json.ok && json.attachment) {
          uploaded.push(json.attachment);
        } else {
          alert(json.error || `Falha ao enviar arquivo ${file.name}`);
        }
      }

      if (uploaded.length > 0) {
        const nextItems = [...editOrderForm.items];
        nextItems[itemIdx] = {
          ...nextItems[itemIdx],
          itemAttachments: [...(nextItems[itemIdx].itemAttachments || []), ...uploaded],
        };
        setEditOrderForm({
          ...editOrderForm,
          items: nextItems,
        });
      }
    } catch (err: any) {
      alert("Erro ao enviar anexo do item: " + err?.message);
    } finally {
      setUploadingItemIdx(null);
    }
  };

  // Salvar Edição Completa do Pedido (incluindo Ordem de Execução & Anexos Multimídia)
  const handleSaveOrderEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingOrder || !editOrderForm) return;
    setIsSavingOrderEdit(true);

    try {
      const prevAddr = getOrderAddress(editingOrder) || {};
      const prevSheets = getOrderSheets(editingOrder);

      const validAdditionalCharges = (editOrderForm.additional_charges || [])
        .map((c) => ({
          id: c.id || `extra_${Date.now()}`,
          type: (c.type === "discount" ? "discount" : "addition") as "addition" | "discount",
          description: (c.description || "").trim(),
          amountCents: Math.abs(Math.round(Number(c.amountCents) || 0)),
          quantity: Math.max(1, Number(c.quantity) || 1),
        }))
        .filter((c) => c.description.length > 0 && c.amountCents > 0);

      const { basePixTotalCents, safeCardTotalCents } = resolveEditFormPixAndCardTotals(editOrderForm);

      const newDeliveryAddress = {
        ...prevAddr,
        cep: editOrderForm.cep.trim(),
        street: editOrderForm.street.trim(),
        number: editOrderForm.number.trim(),
        complement: editOrderForm.complement.trim(),
        neighborhood: editOrderForm.neighborhood.trim(),
        city: editOrderForm.city.trim(),
        state: editOrderForm.state.trim() || "SP",
        paymentMethod: editOrderForm.payment_method,
        basePixTotalCents,
        safeCardTotalCents,
        couponCode: editOrderForm.coupon_code.trim() || null,
        discountCents: Number(editOrderForm.discount_cents) || 0,
        customerNotes: editOrderForm.order_notes.trim() || null,
        executionOrder: editOrderForm.execution_order,
        additionalCharges: validAdditionalCharges,
        shippingMethod: {
          ...(prevAddr.shippingMethod || {}),
          id: prevAddr.shippingMethod?.id || "custom_shipping",
          name: editOrderForm.shipping_name.trim() || "Transportadora / Correios",
          carrier: editOrderForm.shipping_carrier.trim() || "Logística Homologada",
          priceCents: Number(editOrderForm.shipping_cents) || 0,
          deliveryDaysMin: prevAddr.shippingMethod?.deliveryDaysMin || 5,
          deliveryDaysMax: prevAddr.shippingMethod?.deliveryDaysMax || 9,
        },
      };

      const newSheets = editOrderForm.items.map((it, idx) => {
        const baseSheet = prevSheets[idx] || {
          itemIndex: idx + 1,
          dimensionsMm: { heightMm: 680, widthMm: 420, depthMm: 220 },
          finishType: "Pintura Eletrostática a Pó Microtexturizada (Cura 200°C)",
          ventilationSpecs: "Grelhas de exaustão térmica convectiva superior e inferior (passagem de ar 35 CFM)",
          securityLock: "Fechadura tipo tubular escamoteável com segredo e par de chaves",
          status: "ready_for_cutting",
        };
        const isCustomMon =
          /sob medida|custom|outro|especial/i.test(it.monitor_name) ||
          it.screenCutoutMm.includes("Monitor Inteiro:") ||
          Boolean(baseSheet.isCustomMonitor);

        return {
          ...baseSheet,
          itemIndex: idx + 1,
          cabinetModelName: it.cabinet_name,
          colorName: it.color_name,
          customizationNotes: it.customizationNotes.trim(),
          itemAttachments: it.itemAttachments || [],
          isCustomMonitor: isCustomMon,
          isKit: Boolean(it.is_kit),
          kitItemsSnapshot: it.is_kit && Array.isArray(it.kit_items) ? it.kit_items : undefined,
          includeAssemblyService: Boolean(it.include_assembly),
          deliveryChecklist:
            it.delivery_checklist ||
            buildOrderDeliveryChecklist({
              cabinetName: it.cabinet_name,
              colorName: it.color_name,
              quantity: it.quantity || 1,
              kitItemsSnapshot: it.is_kit ? it.kit_items : null,
              monitorName: it.monitor_name,
              printerName: it.printer_name,
              readerName: it.reader_name,
              includeAssemblyService: Boolean(it.include_assembly),
            }),
          screenSpecs: {
            ...(baseSheet.screenSpecs || {}),
            monitorName: it.monitor_name,
            screenCutoutMm:
              it.screenCutoutMm.trim() ||
              baseSheet.screenSpecs?.screenCutoutMm ||
              `Abertura usinada para ${it.monitor_name}`,
            vesaPattern: baseSheet.screenSpecs?.vesaPattern || "Padrão VESA 75/100 mm com insertos M4",
          },
          printerSpecs: {
            ...(baseSheet.printerSpecs || {}),
            printerName: it.printer_name,
            slotOpeningMm:
              baseSheet.printerSpecs?.slotOpeningMm ||
              "Rasgo de saída 80mm x 6 mm com chanfro ergonômico",
            rollSize: baseSheet.printerSpecs?.rollSize || "Compartimento interno para bobina térmica 80mm",
          },
          scannerSpecs: {
            ...(baseSheet.scannerSpecs || {}),
            hasScanner: it.reader_name !== "Nenhum" && it.reader_name !== "Sem leitor",
            scannerName: it.reader_name,
            windowSpecs:
              baseSheet.scannerSpecs?.windowSpecs ||
              "Janela usinada 65 x 45 mm com visor acrílico cristal 2mm",
          },
        };
      });

      const payload = {
        order_number: editingOrder.order_number,
        status: editOrderForm.status,
        payment_method: editOrderForm.payment_method,
        customer_name: editOrderForm.customer_name.trim(),
        customer_document: editOrderForm.customer_document.trim(),
        customer_email: editOrderForm.customer_email.trim(),
        customer_whatsapp: editOrderForm.customer_whatsapp.trim(),
        subtotal_cents: Number(editOrderForm.subtotal_cents) || 0,
        shipping_cents: Number(editOrderForm.shipping_cents) || 0,
        total_cents: Number(editOrderForm.total_cents) || 0,
        delivery_address_json: JSON.stringify(newDeliveryAddress),
        manufacturing_sheet_json: JSON.stringify(newSheets),
        items: editOrderForm.items.map((it) => ({
          $id: it.$id,
          cabinet_name: it.cabinet_name.trim(),
          color_name: it.color_name.trim(),
          monitor_name: it.monitor_name.trim() || "Nenhum",
          printer_name: it.printer_name.trim() || "Nenhum",
          reader_name: it.reader_name.trim() || "Nenhum",
          unit_price_cents: Number(it.unit_price_cents) || 0,
          quantity: Number(it.quantity) || 1,
          subtotal_cents: Number(it.subtotal_cents) || 0,
        })),
      };

      const res = await fetch(`/api/admin/orders/${editingOrder.$id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const json = await res.json();

      if (json.ok) {
        addAuditLog(
          "Ordem de Execução & Edição",
          editingOrder.order_number,
          `Pedido e Ordem de Execução de ${editOrderForm.customer_name} salvos pelo administrador`
        );
        setSaveSuccessMsg(`Pedido e Ordem de Execução ${editingOrder.order_number} salvos com sucesso!`);
        setTimeout(() => setSaveSuccessMsg(""), 4000);
        setEditingOrder(null);
        setEditOrderForm(null);
        await loadOrders();
        if (selectedOrder && selectedOrder.$id === editingOrder.$id) {
          setSelectedOrder(null);
        }
      } else {
        alert(json.error || "Erro ao salvar alterações do pedido.");
      }
    } catch (err: any) {
      alert("Erro de conexão ao salvar pedido: " + err?.message);
    } finally {
      setIsSavingOrderEdit(false);
    }
  };

  // Salvar Edição + Gerar Nova Condição de Pagamento no Mercado Pago + Enviar ao Cliente
  const handleSaveAndRegenerateOrderPayment = async (
    targetMethod: "pix" | "credit_card",
    sendMode: "none" | "wa_web" | "api" = "none"
  ) => {
    if (!editingOrder || !editOrderForm || isSavingOrderEdit) return;
    setIsSavingOrderEdit(true);

    try {
      const prevAddr = getOrderAddress(editingOrder) || {};
      const prevSheets = getOrderSheets(editingOrder);

      const validAdditionalCharges = (editOrderForm.additional_charges || [])
        .map((c) => ({
          id: c.id || `extra_${Date.now()}`,
          type: (c.type === "discount" ? "discount" : "addition") as "addition" | "discount",
          description: (c.description || "").trim(),
          amountCents: Math.abs(Math.round(Number(c.amountCents) || 0)),
          quantity: Math.max(1, Number(c.quantity) || 1),
        }))
        .filter((c) => c.description.length > 0 && c.amountCents > 0);

      const { basePixTotalCents, safeCardTotalCents } = resolveEditFormPixAndCardTotals(editOrderForm);
      const effectiveTotalCents = targetMethod === "credit_card" ? safeCardTotalCents : basePixTotalCents;
      const effectiveSubtotalCents = Math.max(0, effectiveTotalCents - (Number(editOrderForm.shipping_cents) || 0));

      const newDeliveryAddress = {
        ...prevAddr,
        cep: editOrderForm.cep.trim(),
        street: editOrderForm.street.trim(),
        number: editOrderForm.number.trim(),
        complement: editOrderForm.complement.trim(),
        neighborhood: editOrderForm.neighborhood.trim(),
        city: editOrderForm.city.trim(),
        state: editOrderForm.state.trim() || "SP",
        paymentMethod: targetMethod,
        basePixTotalCents,
        safeCardTotalCents,
        couponCode: editOrderForm.coupon_code.trim() || null,
        discountCents: Number(editOrderForm.discount_cents) || 0,
        customerNotes: editOrderForm.order_notes.trim() || null,
        executionOrder: editOrderForm.execution_order,
        additionalCharges: validAdditionalCharges,
        shippingMethod: {
          ...(prevAddr.shippingMethod || {}),
          id: prevAddr.shippingMethod?.id || "custom_shipping",
          name: editOrderForm.shipping_name.trim() || "Transportadora / Correios",
          carrier: editOrderForm.shipping_carrier.trim() || "Logística Homologada",
          priceCents: Number(editOrderForm.shipping_cents) || 0,
          deliveryDaysMin: prevAddr.shippingMethod?.deliveryDaysMin || 5,
          deliveryDaysMax: prevAddr.shippingMethod?.deliveryDaysMax || 9,
        },
      };

      const newSheets = editOrderForm.items.map((it, idx) => {
        const baseSheet = prevSheets[idx] || {
          itemIndex: idx + 1,
          dimensionsMm: { heightMm: 680, widthMm: 420, depthMm: 220 },
          finishType: "Pintura Eletrostática a Pó Microtexturizada (Cura 200°C)",
          ventilationSpecs: "Grelhas de exaustão térmica convectiva superior e inferior (passagem de ar 35 CFM)",
          securityLock: "Fechadura tipo tubular escamoteável com segredo e par de chaves",
          status: "ready_for_cutting",
        };
        return {
          ...baseSheet,
          itemIndex: idx + 1,
          cabinetModelName: it.cabinet_name,
          colorName: it.color_name,
          customizationNotes: it.customizationNotes.trim(),
          itemAttachments: it.itemAttachments || [],
          isKit: Boolean(it.is_kit),
          kitItemsSnapshot: it.is_kit && Array.isArray(it.kit_items) ? it.kit_items : undefined,
          includeAssemblyService: Boolean(it.include_assembly),
          deliveryChecklist:
            it.delivery_checklist ||
            buildOrderDeliveryChecklist({
              cabinetName: it.cabinet_name,
              colorName: it.color_name,
              quantity: it.quantity || 1,
              kitItemsSnapshot: it.is_kit ? it.kit_items : null,
              monitorName: it.monitor_name,
              printerName: it.printer_name,
              readerName: it.reader_name,
              includeAssemblyService: Boolean(it.include_assembly),
            }),
          screenSpecs: {
            ...(baseSheet.screenSpecs || {}),
            monitorName: it.monitor_name,
            screenCutoutMm:
              it.screenCutoutMm.trim() ||
              baseSheet.screenSpecs?.screenCutoutMm ||
              `Abertura usinada para ${it.monitor_name}`,
          },
          printerSpecs: {
            ...(baseSheet.printerSpecs || {}),
            printerName: it.printer_name,
          },
          scannerSpecs: {
            ...(baseSheet.scannerSpecs || {}),
            hasScanner: it.reader_name !== "Nenhum" && it.reader_name !== "Sem leitor",
            scannerName: it.reader_name,
          },
        };
      });

      const nextStatus =
        editingOrder.status === "cancelled" || editingOrder.status === "awaiting_custom_analysis"
          ? "awaiting_payment"
          : editOrderForm.status;

      const payload = {
        order_number: editingOrder.order_number,
        status: nextStatus,
        payment_method: targetMethod,
        customer_name: editOrderForm.customer_name.trim(),
        customer_document: editOrderForm.customer_document.trim(),
        customer_email: editOrderForm.customer_email.trim(),
        customer_whatsapp: editOrderForm.customer_whatsapp.trim(),
        subtotal_cents: effectiveSubtotalCents,
        shipping_cents: Number(editOrderForm.shipping_cents) || 0,
        total_cents: effectiveTotalCents,
        delivery_address_json: JSON.stringify(newDeliveryAddress),
        manufacturing_sheet_json: JSON.stringify(newSheets),
        items: editOrderForm.items.map((it) => ({
          $id: it.$id,
          cabinet_name: it.cabinet_name.trim(),
          color_name: it.color_name.trim(),
          monitor_name: it.monitor_name.trim() || "Nenhum",
          printer_name: it.printer_name.trim() || "Nenhum",
          reader_name: it.reader_name.trim() || "Nenhum",
          unit_price_cents: Number(it.unit_price_cents) || 0,
          quantity: Number(it.quantity) || 1,
          subtotal_cents: Number(it.subtotal_cents) || 0,
        })),
      };

      // 1. Salva pedido, itens e adicionais
      const saveRes = await fetch(`/api/admin/orders/${editingOrder.$id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const saveJson = await saveRes.json();
      if (!saveRes.ok || !saveJson.ok) {
        alert(saveJson.error || "Erro ao salvar alterações antes de gerar a nova cobrança.");
        return;
      }

      // 2. Gera nova condição de pagamento no Mercado Pago (Pix 24h ou Cartão 72h)
      const action = targetMethod === "credit_card" ? "regenerate_card" : "regenerate_pix";
      const payRes = await fetch(`/api/admin/orders/${editingOrder.$id}/payment`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action }),
      });
      const payJson = await payRes.json();
      if (!payRes.ok || !payJson.ok) {
        alert(payJson.error || "Pedido salvo, mas falha ao gerar nova cobrança no Mercado Pago.");
        await loadOrders();
        return;
      }

      const customerPaymentUrl =
        payJson.customerPaymentUrl ||
        editingOrder.customer_payment_url ||
        `${window.location.origin}/checkout/retorno?orderId=${editingOrder.$id}`;

      try {
        await navigator.clipboard.writeText(customerPaymentUrl);
        setCopiedPaymentLinkOrderId(editingOrder.$id);
        setTimeout(() => setCopiedPaymentLinkOrderId(null), 4000);
      } catch {}

      // 3. Dispara ao cliente se solicitado
      const updatedOrderSnapshot: OrderRecord = {
        ...editingOrder,
        status: nextStatus,
        customer_name: payload.customer_name,
        customer_whatsapp: payload.customer_whatsapp,
        subtotal_cents: payload.subtotal_cents,
        shipping_cents: payload.shipping_cents,
        total_cents: payload.total_cents,
        delivery_address: newDeliveryAddress,
        delivery_address_json: payload.delivery_address_json,
        customer_payment_url: customerPaymentUrl,
        items: payload.items.map((i, idx) => ({
          ...i,
          $id: i.$id || `item_${idx}`,
        })),
      };

      if (sendMode === "api") {
        const waText = buildCustomerPaymentWhatsAppText(updatedOrderSnapshot, customerPaymentUrl);
        try {
          const notifyRes = await fetch("/api/admin/orders/notify", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              mode: "send_to_customer",
              orderId: editingOrder.$id,
              orderNumber: editingOrder.order_number,
              customerName: payload.customer_name,
              customerWhatsapp: payload.customer_whatsapp,
              message: waText,
            }),
          });
          const notifyJson = await notifyRes.json();
          if (!notifyJson.ok) {
            const cleanPhone = (payload.customer_whatsapp || "").replace(/\D/g, "");
            if (cleanPhone) {
              window.open(`https://wa.me/55${cleanPhone}?text=${encodeURIComponent(waText)}`, "_blank");
            }
          }
        } catch {
          const cleanPhone = (payload.customer_whatsapp || "").replace(/\D/g, "");
          if (cleanPhone) {
            window.open(`https://wa.me/55${cleanPhone}?text=${encodeURIComponent(waText)}`, "_blank");
          }
        }
      } else if (sendMode === "wa_web") {
        const cleanPhone = (payload.customer_whatsapp || "").replace(/\D/g, "");
        if (cleanPhone) {
          const waText = buildCustomerPaymentWhatsAppText(updatedOrderSnapshot, customerPaymentUrl);
          window.open(`https://wa.me/55${cleanPhone}?text=${encodeURIComponent(waText)}`, "_blank");
        }
      }

      addAuditLog(
        "Nova Condição de Pagamento Gerada",
        editingOrder.order_number,
        `Total atualizado para ${formatBRL(payload.total_cents)} (${
          validAdditionalCharges.length
        } adicional/is) + ${targetMethod === "credit_card" ? "Novo Link Cartão (72h)" : "Novo Pix (24h)"}`
      );

      setSaveSuccessMsg(
        `Nova condição de pagamento (${formatBRL(payload.total_cents)}) gerada no Mercado Pago e link copiado!`
      );
      setTimeout(() => setSaveSuccessMsg(""), 5500);
      setEditingOrder(null);
      setEditOrderForm(null);
      await loadOrders();
    } catch (err: any) {
      alert("Erro ao gerar nova condição de pagamento: " + err?.message);
    } finally {
      setIsSavingOrderEdit(false);
    }
  };

  // Confirmar Exclusão Definitiva do Pedido
  const handleConfirmDeleteOrder = async () => {
    if (!deletingOrder) return;
    setIsDeletingOrder(true);
    try {
      const res = await fetch(`/api/admin/orders/${deletingOrder.$id}`, {
        method: "DELETE",
      });
      const json = await res.json();
      if (json.ok) {
        addAuditLog(
          "Exclusão de Pedido",
          deletingOrder.order_number,
          `Pedido de ${deletingOrder.customer_name} (${formatBRL(deletingOrder.total_cents)}) excluído permanentemente`
        );
        setOrders((prev) => prev.filter((o) => o.$id !== deletingOrder.$id));
        if (selectedOrder && selectedOrder.$id === deletingOrder.$id) {
          setSelectedOrder(null);
        }
        setSaveSuccessMsg(`Pedido ${deletingOrder.order_number} excluído com sucesso!`);
        setTimeout(() => setSaveSuccessMsg(""), 4000);
        setDeletingOrder(null);
        loadOrders(statusFilter);
      } else {
        alert(json.error || "Erro ao excluir pedido.");
      }
    } catch (err: any) {
      alert("Erro ao excluir pedido: " + err?.message);
    } finally {
      setIsDeletingOrder(false);
    }
  };

  // Salvar Item do Catálogo
  const handleSaveCatalogItem = async (collectionType: string, docId: string) => {
    try {
      const res = await fetch("/api/admin/catalog", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          collectionType,
          documentId: docId,
          updates: editFields,
        }),
      });
      const json = await res.json();
      if (json.ok) {
        addAuditLog(
          "Ajuste Comercial de Catálogo",
          `${collectionType.toUpperCase()} - ${docId}`,
          `Campos atualizados no Appwrite: ${Object.keys(editFields).join(", ")}`
        );
        setSaveSuccessMsg(`Item ${docId} salvo com sucesso no Appwrite!`);
        setTimeout(() => setSaveSuccessMsg(""), 3500);
        setEditingItemId(null);
        setEditFields({});
        loadCatalog();
      }
    } catch (err) {
      console.error("Erro ao salvar catálogo:", err);
    }
  };

  // Filtragem de Pedidos por Busca
  const filteredOrders = orders.filter((o) => {
    if (!searchQuery) return true;
    const q = searchQuery.toLowerCase();
    return (
      o.order_number?.toLowerCase().includes(q) ||
      o.customer_name?.toLowerCase().includes(q) ||
      o.customer_document?.toLowerCase().includes(q) ||
      o.customer_email?.toLowerCase().includes(q)
    );
  });

  // Tela de Carregamento inicial da Auth
  if (isAuthenticated === null) {
    return (
      <div className={`min-h-screen ${adminTheme === "light" ? "admin-light bg-slate-50 text-slate-900" : "bg-slate-950 text-white"} flex items-center justify-center p-4 transition-colors duration-200`}>
        <div className="flex flex-col items-center gap-3">
          <RefreshCw className="w-8 h-8 text-indigo-500 animate-spin" />
          <p className="text-slate-400 text-sm">Validando credenciais do painel...</p>
        </div>
      </div>
    );
  }

  // 1. Tela de Login Administrativo
  if (!isAuthenticated) {
    return (
      <div className={`min-h-screen ${adminTheme === "light" ? "admin-light bg-slate-50 text-slate-900" : "bg-slate-950 text-slate-100"} flex flex-col justify-center items-center px-4 relative overflow-hidden transition-colors duration-200`}>
        {/* Alternador de Tema na tela de login */}
        <div className="absolute top-6 right-6 z-20">
          <button
            onClick={toggleAdminTheme}
            className={`px-3 py-2 rounded-xl text-xs flex items-center gap-2 transition-all border shadow-sm ${
              adminTheme === "light"
                ? "bg-white hover:bg-slate-100 text-slate-700 border-slate-300"
                : "bg-slate-900/90 hover:bg-slate-800 text-slate-300 border-slate-700/60"
            }`}
            title={adminTheme === "light" ? "Alternar para Tema Escuro" : "Alternar para Tema Claro"}
          >
            {adminTheme === "light" ? (
              <>
                <Moon className="w-3.5 h-3.5 text-indigo-600" />
                <span className="font-medium">Tema Escuro</span>
              </>
            ) : (
              <>
                <Sun className="w-3.5 h-3.5 text-amber-400" />
                <span className="font-medium">Tema Claro</span>
              </>
            )}
          </button>
        </div>

        {/* Glow de fundo */}
        <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[500px] h-[500px] bg-indigo-600/15 rounded-full blur-[140px] pointer-events-none" />

        <div className="w-full max-w-md bg-slate-900/90 border border-slate-800 rounded-3xl p-8 backdrop-blur-xl shadow-2xl relative z-10">
          <div className="flex flex-col items-center text-center mb-8">
            <div className="w-16 h-16 rounded-2xl bg-gradient-to-tr from-indigo-600 to-cyan-500 flex items-center justify-center shadow-lg shadow-indigo-500/25 mb-4">
              <Lock className="w-8 h-8 text-white" />
            </div>
            <h1 className="text-2xl font-extrabold text-white tracking-tight">
              Totem Pro <span className="text-indigo-400">Admin</span>
            </h1>
            <p className="text-xs text-slate-400 mt-1.5">
              Gestão de Produção CNC, Preços e Catálogo Appwrite
            </p>
          </div>

          {/* Login Oficial com Google & Whitelist */}
          <div className="space-y-4 mb-5">
            <GoogleLoginButton
              onSuccess={(user) => {
                if (user.role === "seller") {
                  window.location.href = "/vendedor";
                } else if (user.role === "production") {
                  window.location.href = "/producao";
                } else {
                  setIsAuthenticated(true);
                  setCurrentUser(user);
                  addAuditLog("Login Google", user.email, "Autenticado via Google Whitelist");
                }
              }}
              onError={(err) => setLoginError(err)}
              buttonText="Continuar com o Google"
            />

            <div className="relative flex items-center justify-center my-3">
              <div className="border-t border-slate-800 w-full" />
              <span className="bg-slate-900 px-3 text-[11px] text-slate-500 font-semibold uppercase tracking-wider shrink-0">
                ou com chave de acesso
              </span>
              <div className="border-t border-slate-800 w-full" />
            </div>
          </div>

          <form onSubmit={handleLogin} className="space-y-4">
            <div>
              <label htmlFor="admin-password-input" className="block text-xs font-semibold text-slate-300 uppercase tracking-wider mb-2">
                Chave de Acesso Administrativo
              </label>
              <input
                id="admin-password-input"
                name="password"
                type="password"
                autoComplete="current-password"
                value={passwordInput}
                onChange={(e) => setPasswordInput(e.target.value)}
                placeholder="Insira a senha do admin..."
                className="w-full px-4 py-3 bg-slate-950 border border-slate-800 rounded-xl text-white placeholder-slate-500 focus:outline-none focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500 text-sm transition-all"
                autoFocus
              />
            </div>

            {loginError && (
              <div className="p-3 bg-rose-500/10 border border-rose-500/30 rounded-xl text-rose-400 text-xs flex items-center gap-2">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{loginError}</span>
              </div>
            )}

            <button
              type="submit"
              disabled={isLoggingIn || !passwordInput}
              className="w-full py-3.5 bg-gradient-to-r from-indigo-600 to-indigo-500 hover:from-indigo-500 hover:to-indigo-400 text-white font-bold rounded-xl text-sm transition-all shadow-lg shadow-indigo-600/30 flex items-center justify-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {isLoggingIn ? (
                <>
                  <RefreshCw className="w-4 h-4 animate-spin" />
                  Verificando...
                </>
              ) : (
                <>
                  <span>Entrar no Painel</span>
                  <ArrowRight className="w-4 h-4" />
                </>
              )}
            </button>
          </form>

          <div className="mt-6 pt-6 border-t border-slate-800/80 flex items-center justify-between text-[11px] text-slate-500">
            <span>Ambiente seguro Appwrite Database</span>
            <div className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full bg-slate-800/80 border border-slate-700/60 font-mono text-[10px] text-slate-300">
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
              <span>v{siteConfig.version}</span>
            </div>
          </div>
        </div>
      </div>
    );
  }

  // 2. Painel Administrativo Autenticado
  return (
    <div className={`min-h-screen ${adminTheme === "light" ? "admin-light bg-slate-50 text-slate-900" : "bg-slate-950 text-slate-100"} flex flex-col antialiased transition-colors duration-200`}>
      {/* Topo / Header Administrativo Nativo PWA (Acompanha Tema Claro e Tema Escuro com Alto Contraste) */}
      <header
        className={`admin-pwa-header sticky top-0 z-40 backdrop-blur-xl transition-colors duration-200 ${
          adminTheme === "light"
            ? "bg-white/95 border-b border-slate-200 shadow-sm"
            : "bg-gradient-to-r from-[#0f172a] via-[#131c31] to-[#0f172a] border-b border-indigo-500/25 shadow-[0_4px_20px_rgba(0,0,0,0.4)]"
        }`}
      >
        {/* Filete Superior Luminoso da Marca (Fusão com Status Bar do Celular) */}
        <div className="h-[2px] w-full bg-gradient-to-r from-indigo-500 via-cyan-400 to-emerald-400 opacity-90" />

        <div className="max-w-[1600px] mx-auto px-3 sm:px-6 lg:px-8 py-2.5 sm:py-3 flex items-center justify-between gap-2">
          {/* Esquerda: Identidade do App + Status Live / Auto-Sync / Offline */}
          <div className="flex items-center gap-2.5 min-w-0">
            <button
              type="button"
              onClick={() => setShowPwaHubModal(true)}
              className="relative w-8 h-8 sm:w-9 sm:h-9 rounded-xl bg-gradient-to-tr from-indigo-600 to-cyan-500 flex items-center justify-center shadow-md shadow-indigo-500/25 shrink-0 active:scale-95 transition-transform cursor-pointer"
              title="Abrir Central de Recursos do App PWA"
            >
              <ShieldCheck className="w-4 h-4 sm:w-5 sm:h-5 text-white" />
              <span
                className={`absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 rounded-full border-2 ${
                  adminTheme === "light" ? "border-white" : "border-[#0f172a]"
                } ${isOnline ? "bg-emerald-400" : "bg-amber-400 animate-ping"}`}
              />
            </button>
            <div className="min-w-0">
              <div className="flex items-center gap-1.5 sm:gap-2 flex-wrap">
                <span className="font-extrabold text-white text-sm sm:text-base tracking-tight truncate">
                  Totem Pro
                </span>
                <span className="hidden sm:inline-flex text-[10px] px-2 py-0.5 rounded-full font-bold uppercase tracking-wider bg-indigo-500/20 text-indigo-300 border border-indigo-500/35">
                  Admin PWA
                </span>
                <div className="inline-flex items-center gap-1 px-1.5 sm:px-2 py-0.5 rounded-full bg-emerald-500/15 border border-emerald-500/30 text-[9px] sm:text-[10px] font-mono text-emerald-300 font-bold">
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
                  <span>v{siteConfig.version}</span>
                </div>
              </div>
              <div className="flex items-center gap-1.5 text-[10px] sm:text-[11px] text-slate-300 truncate">
                {isOnline ? (
                  <>
                    <span className="inline-block w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse shrink-0" />
                    <span className="truncate text-slate-300">
                      <span className="sm:hidden">
                        {lastSyncTimeStr ? `Sync ${lastSyncTimeStr.slice(0, 5)}` : "Live"}
                      </span>
                      <span className="hidden sm:inline">
                        Appwrite Live {lastSyncTimeStr ? `• Sync ${lastSyncTimeStr}` : ""}
                      </span>
                    </span>
                  </>
                ) : (
                  <span className="inline-flex items-center gap-1 text-amber-300 font-bold truncate">
                    <WifiOff className="w-3 h-3 shrink-0" />
                    <span>Offline (Cache Local)</span>
                  </span>
                )}
                {pwaWakeLockActive && (
                  <span className="px-1.5 py-0.2 rounded bg-amber-500/20 text-amber-300 border border-amber-400/40 text-[9px] font-extrabold shrink-0">
                    💡 Tela Acesa
                  </span>
                )}
              </div>
            </div>
          </div>

          {/* Direita: Recursos Rápidos do PWA + Ações do Topo */}
          <div className="flex items-center gap-1 sm:gap-1.5 shrink-0">
            {/* Botão Central de Recursos PWA / Instalar App */}
            <button
              type="button"
              onClick={() => setShowPwaHubModal(true)}
              className="admin-pwa-hub-btn px-2 sm:px-2.5 py-1.5 sm:py-2 rounded-xl bg-cyan-500/15 hover:bg-cyan-500/25 active:scale-95 text-cyan-200 border border-cyan-400/40 text-xs font-extrabold flex items-center justify-center gap-1.5 transition-all cursor-pointer shadow-sm"
              title="Central de Recursos do App PWA (Instalar Tela Cheia, Alerta Sonoro, Tela Sempre Acesa, Auto-Sync e Cache)"
            >
              {pwaInstallPrompt ? (
                <>
                  <Download className="w-3.5 h-3.5 text-emerald-300 animate-bounce" />
                  <span className="text-[11px] sm:text-xs">Instalar</span>
                </>
              ) : (
                <>
                  <Smartphone className="w-3.5 h-3.5 text-cyan-300" />
                  <span className="text-[11px] sm:text-xs">PWA</span>
                </>
              )}
            </button>

            {/* Botão Direto: App PWA da Marcenaria (/producao) & PIN */}
            <button
              type="button"
              onClick={handleOpenProductionAccessModal}
              className="px-2 sm:px-2.5 py-1.5 sm:py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 active:scale-95 text-white border border-emerald-400/50 text-xs font-extrabold flex items-center justify-center gap-1.5 transition-all cursor-pointer shadow-sm"
              title="Abrir App PWA da Marcenaria (/producao) e Gerenciar PIN do Chão de Fábrica"
            >
              <Factory className="w-3.5 h-3.5 text-white shrink-0" />
              <span className="hidden lg:inline text-[11px] sm:text-xs text-white">Fábrica</span>
            </button>

            {/* Alternador Rápido de Alerta Sonoro de Novo Pedido */}
            <button
              type="button"
              onClick={() => {
                const next = !pwaSoundAlerts;
                setPwaSoundAlerts(next);
                try {
                  localStorage.setItem("totem_admin_pwa_sound", String(next));
                } catch {}
                if (next) {
                  playOrderChime();
                  if (pwaNotificationPermission === "default" && "Notification" in window) {
                    Notification.requestPermission().then((p) => setPwaNotificationPermission(p)).catch(() => {});
                  }
                  setSaveSuccessMsg("🔔 Alerta sonoro de novos pedidos ativado!");
                } else {
                  setSaveSuccessMsg("🔕 Alerta sonoro de novos pedidos silenciado.");
                }
                setTimeout(() => setSaveSuccessMsg(""), 3000);
              }}
              className={`p-2 rounded-xl text-xs flex items-center justify-center gap-1 transition-all active:scale-95 border cursor-pointer ${
                pwaSoundAlerts
                  ? "bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-300 border-emerald-500/35"
                  : "bg-slate-800/90 hover:bg-slate-700 text-slate-400 border-slate-700/60"
              }`}
              title={pwaSoundAlerts ? "Alerta Sonoro de Novo Pedido Ativo (Toque para silenciar)" : "Alerta Sonoro Silenciado (Toque para ativar)"}
            >
              {pwaSoundAlerts ? (
                <Volume2 className="w-3.5 h-3.5 text-emerald-400" />
              ) : (
                <VolumeX className="w-3.5 h-3.5 text-slate-400" />
              )}
            </button>

            {/* Alternador de Tema Claro / Escuro */}
            <button
              type="button"
              onClick={toggleAdminTheme}
              className={`admin-theme-toggle-btn px-2.5 py-2 rounded-xl text-xs font-extrabold flex items-center justify-center gap-1.5 transition-all active:scale-95 border cursor-pointer ${
                adminTheme === "light"
                  ? "bg-indigo-50 hover:bg-indigo-100 text-indigo-950 border-indigo-300 shadow-xs"
                  : "bg-slate-800/90 hover:bg-slate-700 text-amber-200 border-amber-400/40"
              }`}
              title={adminTheme === "light" ? "Alternar para Tema Escuro" : "Alternar para Tema Claro"}
            >
              {adminTheme === "light" ? (
                <>
                  <Moon className="w-3.5 h-3.5 text-indigo-700 shrink-0" />
                  <span className="hidden md:inline font-extrabold text-indigo-950">Escuro</span>
                </>
              ) : (
                <>
                  <Sun className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                  <span className="hidden md:inline font-extrabold text-amber-100">Claro</span>
                </>
              )}
            </button>

            <button
              onClick={() => {
                if (typeof navigator !== "undefined" && navigator.vibrate) {
                  navigator.vibrate(25);
                }
                loadOrders();
                loadAdsLeads(true);
                loadCatalog();
                loadAnalytics();
              }}
              className="p-2 rounded-xl bg-slate-800/90 hover:bg-slate-700 active:scale-95 text-slate-200 text-xs flex items-center justify-center gap-1.5 transition-all border border-slate-700/60 cursor-pointer"
              title="Sincronizar todos os dados (Pedidos, ADS, Appwrite e Catálogo)"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isLoadingOrders || isLoadingAdsLeads || isLoadingCatalog || isLoadingAnalytics ? "animate-spin text-cyan-400" : ""}`} />
              <span className="hidden md:inline">Atualizar</span>
            </button>

            <a
              href="/"
              target="_blank"
              className="p-2 rounded-xl bg-slate-800/90 hover:bg-slate-700 active:scale-95 text-slate-200 text-xs flex items-center justify-center gap-1.5 transition-all border border-slate-700/60"
              title="Abrir loja pública em nova guia"
            >
              <ExternalLink className="w-3.5 h-3.5" />
              <span className="hidden md:inline">Ver Loja</span>
            </a>

            <button
              onClick={handleLogout}
              className="p-2 sm:px-2.5 sm:py-2 rounded-xl bg-rose-500/15 hover:bg-rose-500/25 active:scale-95 text-rose-300 border border-rose-500/35 text-xs font-bold flex items-center justify-center gap-1 transition-all cursor-pointer"
              title="Encerrar sessão administrativa"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Sair</span>
            </button>
          </div>
        </div>
      </header>

      {/* Modal / Bottom Sheet: Central de Recursos Úteis do App PWA */}
      {showPwaHubModal && (
        <div
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4 animate-fade-in"
          onClick={() => setShowPwaHubModal(false)}
        >
          <div
            className="w-full sm:max-w-lg bg-slate-900 border-t sm:border border-indigo-500/30 rounded-t-[28px] sm:rounded-3xl p-4 sm:p-6 space-y-4 shadow-2xl max-h-[90vh] overflow-y-auto"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Alça Mobile (Bottom Sheet Handle) */}
            <div className="sm:hidden w-12 h-1.5 rounded-full bg-slate-700 mx-auto -mt-1 mb-1" />

            <div className="flex items-start justify-between gap-3 border-b border-slate-800 pb-3">
              <div className="flex items-center gap-2.5">
                <div className="w-10 h-10 rounded-2xl bg-gradient-to-tr from-indigo-600 to-cyan-500 flex items-center justify-center shadow-lg shadow-indigo-500/25 shrink-0">
                  <Smartphone className="w-5 h-5 text-white" />
                </div>
                <div>
                  <h3 className="text-sm sm:text-base font-black text-white flex items-center gap-2">
                    <span>Central de Recursos do App PWA</span>
                    <span className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">
                      v{siteConfig.version}
                    </span>
                  </h3>
                  <p className="text-[11px] text-slate-400">
                    Superpoderes mobile para gestão de pedidos, expedição e chão de fábrica
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowPwaHubModal(false)}
                className="p-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* 1. Status de Tela Cheia (Standalone) & Remoção da Barra Branca de URL */}
            <div
              className={`p-3.5 rounded-2xl border space-y-2 ${
                isPwaStandalone
                  ? "bg-emerald-950/30 border-emerald-500/40"
                  : "bg-indigo-950/40 border-indigo-500/45"
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-black text-white flex items-center gap-1.5">
                  <Sparkles className="w-4 h-4 text-cyan-400" />
                  <span>
                    {isPwaStandalone
                      ? "✅ Modo App Nativo Tela Cheia Ativo"
                      : "📲 Como Abrir em Tela Cheia (Sem Barra Superior de URL)"}
                  </span>
                </span>
                <span
                  className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                    isPwaStandalone
                      ? "bg-emerald-500/20 text-emerald-300 border border-emerald-500/30"
                      : "bg-amber-500/20 text-amber-300 border border-amber-500/30"
                  }`}
                >
                  {isPwaStandalone ? "Standalone" : "Atalho / Navegador"}
                </span>
              </div>

              {!isPwaStandalone && (
                <p className="text-[11px] text-slate-300 leading-relaxed">
                  Para ocultar a barra de endereço (<code className="text-cyan-300">totem.xpointsolucoes.com.br</code>) e deixar 100% da tela com as cores escuras do app:
                  {pwaInstallPrompt
                    ? " toque no botão abaixo para instalar o WebAPK oficial."
                    : " toque no menu ⋮ do Chrome no canto superior direito e escolha «Instalar aplicativo» (ou remova o atalho antigo da tela inicial e adicione novamente)."}
                </p>
              )}

              {pwaInstallPrompt && (
                <button
                  type="button"
                  onClick={handleInstallPwaApp}
                  className="w-full py-2.5 px-4 rounded-xl bg-gradient-to-r from-indigo-600 to-cyan-600 hover:from-indigo-500 hover:to-cyan-500 active:scale-95 text-white font-black text-xs flex items-center justify-center gap-2 shadow-lg shadow-indigo-600/25 cursor-pointer"
                >
                  <Download className="w-4 h-4" />
                  <span>Instalar App Totem Admin em Tela Cheia</span>
                </button>
              )}
            </div>

            {/* 2. Grade de Recursos Interativos do PWA */}
            <div className="space-y-2.5">
              {/* Recurso A: Alerta Sonoro + Notificação Nativa de Novos Pedidos */}
              <div className="p-3 rounded-2xl bg-slate-950/80 border border-slate-800 flex items-center justify-between gap-3">
                <div className="space-y-0.5 min-w-0">
                  <div className="flex items-center gap-1.5">
                    <Bell className="w-4 h-4 text-emerald-400 shrink-0" />
                    <span className="text-xs font-bold text-white">Alerta Sonoro & Notificação de Pedido</span>
                  </div>
                  <p className="text-[11px] text-slate-400">
                    Toca sinal sonoro, vibra e exibe notificação quando chega novo pedido.
                  </p>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => {
                      playOrderChime();
                      triggerNativeOrderNotification(
                        "🔔 Teste de Alerta — Totem Pro",
                        "Som e vibração funcionando perfeitamente no seu aparelho!"
                      );
                    }}
                    className="px-2.5 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 active:scale-95 text-cyan-300 border border-slate-700 text-[11px] font-bold cursor-pointer"
                  >
                    Testar Som
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const next = !pwaSoundAlerts;
                      setPwaSoundAlerts(next);
                      try {
                        localStorage.setItem("totem_admin_pwa_sound", String(next));
                      } catch {}
                      if (next && pwaNotificationPermission !== "granted") {
                        handleRequestPwaNotificationPermission();
                      }
                    }}
                    className={`px-3 py-1.5 rounded-xl text-[11px] font-black border cursor-pointer transition-all ${
                      pwaSoundAlerts
                        ? "bg-emerald-600 text-white border-emerald-400"
                        : "bg-slate-800 text-slate-400 border-slate-700"
                    }`}
                  >
                    {pwaSoundAlerts ? "ATIVO" : "OFF"}
                  </button>
                </div>
              </div>

              {/* Recurso B: Modo Fábrica — Tela Sempre Acesa (Wake Lock) */}
              <div className="p-3 rounded-2xl bg-slate-950/80 border border-slate-800 flex items-center justify-between gap-3">
                <div className="space-y-0.5 min-w-0">
                  <div className="flex items-center gap-1.5">
                    <Zap className="w-4 h-4 text-amber-400 shrink-0" />
                    <span className="text-xs font-bold text-white">Modo Fábrica (Tela Sempre Acesa)</span>
                  </div>
                  <p className="text-[11px] text-slate-400">
                    Impede que a tela do celular apague enquanto você confere medidas CNC ou embala.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={togglePwaWakeLock}
                  className={`px-3 py-1.5 rounded-xl text-[11px] font-black border shrink-0 cursor-pointer transition-all active:scale-95 ${
                    pwaWakeLockActive
                      ? "bg-amber-500 text-slate-950 border-amber-300 shadow-md shadow-amber-500/20"
                      : "bg-slate-800 text-slate-300 border-slate-700 hover:bg-slate-700"
                  }`}
                >
                  {pwaWakeLockActive ? "💡 ACESA" : "ATIVAR"}
                </button>
              </div>

              {/* Recurso C: Auto-Sync em Segundo Plano (45s) + Cache Offline */}
              <div className="p-3 rounded-2xl bg-slate-950/80 border border-slate-800 flex items-center justify-between gap-3">
                <div className="space-y-0.5 min-w-0">
                  <div className="flex items-center gap-1.5">
                    <RefreshCw className={`w-4 h-4 text-indigo-400 shrink-0 ${pwaAutoSync ? "animate-spin" : ""}`} style={{ animationDuration: "6s" }} />
                    <span className="text-xs font-bold text-white">Sincronização Automática (45s) + Offline</span>
                  </div>
                  <p className="text-[11px] text-slate-400">
                    Atualiza pedidos sozinho a cada 45s e guarda cópia de emergência sem internet.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    const next = !pwaAutoSync;
                    setPwaAutoSync(next);
                    try {
                      localStorage.setItem("totem_admin_pwa_autosync", String(next));
                    } catch {}
                  }}
                  className={`px-3 py-1.5 rounded-xl text-[11px] font-black border shrink-0 cursor-pointer transition-all active:scale-95 ${
                    pwaAutoSync
                      ? "bg-indigo-600 text-white border-indigo-400"
                      : "bg-slate-800 text-slate-400 border-slate-700"
                  }`}
                >
                  {pwaAutoSync ? "AUTO 45s" : "MANUAL"}
                </button>
              </div>
            </div>

            {/* 3. Atalhos Rápidos de Operação no Celular */}
            <div className="space-y-2 pt-1 border-t border-slate-800">
              <span className="text-[10px] font-black uppercase tracking-wider text-slate-400 block">
                Atalhos Rápidos de Operação Mobile
              </span>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setActiveTab("orders");
                    setStatusFilter("awaiting_payment");
                    loadOrders("awaiting_payment");
                    setShowPwaHubModal(false);
                  }}
                  className="p-2.5 rounded-xl bg-amber-500/15 hover:bg-amber-500/25 active:scale-95 text-amber-300 border border-amber-500/35 text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <Clock className="w-3.5 h-3.5" />
                  <span>Aguardando Pagto ({orderStatusCounts.awaiting_payment || 0})</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setActiveTab("orders");
                    setStatusFilter("paid");
                    loadOrders("paid");
                    setShowPwaHubModal(false);
                  }}
                  className="p-2.5 rounded-xl bg-emerald-500/15 hover:bg-emerald-500/25 active:scale-95 text-emerald-300 border border-emerald-500/35 text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  <span>Pagos / Produção ({orderStatusCounts.paid || 0})</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setActiveTab("orders");
                    setShowQuickMpCalculator(true);
                    setShowPwaHubModal(false);
                  }}
                  className="p-2.5 rounded-xl bg-blue-500/15 hover:bg-blue-500/25 active:scale-95 text-blue-300 border border-blue-500/35 text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <CreditCard className="w-3.5 h-3.5" />
                  <span>Calculadora Cartão MP</span>
                </button>

                <button
                  type="button"
                  onClick={handleForceUpdatePwaCache}
                  className="p-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 active:scale-95 text-slate-200 border border-slate-700 text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <RefreshCw className="w-3.5 h-3.5 text-cyan-400" />
                  <span>Limpar Cache & Atualizar</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Navegação por Abas Principais (Carrossel Deslizante de 1 Linha no Mobile / Wrap no Desktop) */}
      <div className="border-b border-slate-800/80 bg-slate-900/50 backdrop-blur-sm">
        <div className="max-w-[1600px] mx-auto px-3 sm:px-6 lg:px-8 flex items-center flex-nowrap lg:flex-wrap gap-1.5 py-2 overflow-x-auto no-scrollbar snap-x">
          <button
            onClick={() => setActiveTab("orders")}
            className={`px-3.5 py-2 rounded-xl text-xs sm:text-sm font-bold flex items-center gap-1.5 transition-all active:scale-95 shrink-0 snap-start cursor-pointer ${
              activeTab === "orders"
                ? "bg-indigo-600 text-white shadow-lg shadow-indigo-600/25"
                : "bg-slate-900/70 lg:bg-transparent border border-slate-800/80 lg:border-transparent text-slate-300 lg:text-slate-400 hover:text-white hover:bg-slate-800/60"
            }`}
          >
            <Package className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
            <span>Pedidos & Produção CNC</span>
            <span className="ml-0.5 px-1.5 py-0.5 rounded-full text-[10px] bg-black/30 text-white font-extrabold">
              {totalAllOrdersCount || orders.length}
            </span>
          </button>

          <button
            onClick={() => setActiveTab("correios")}
            className={`px-3.5 py-2 rounded-xl text-xs sm:text-sm font-bold flex items-center gap-1.5 transition-all active:scale-95 shrink-0 snap-start cursor-pointer ${
              activeTab === "correios"
                ? "bg-amber-400 text-slate-950 shadow-lg shadow-amber-500/25"
                : "bg-slate-900/70 lg:bg-transparent border border-slate-800/80 lg:border-transparent text-slate-300 lg:text-slate-400 hover:text-white hover:bg-slate-800/60"
            }`}
          >
            <KeyRound className={`w-3.5 h-3.5 sm:w-4 sm:h-4 ${activeTab === "correios" ? "text-slate-950" : "text-amber-400"}`} />
            <span>Correios CWS</span>
          </button>

          <button
            onClick={() => setActiveTab("catalog")}
            className={`px-3.5 py-2 rounded-xl text-xs sm:text-sm font-semibold flex items-center gap-1.5 transition-all active:scale-95 shrink-0 snap-start cursor-pointer ${
              activeTab === "catalog"
                ? "bg-indigo-600 text-white shadow-lg shadow-indigo-600/25"
                : "bg-slate-900/70 lg:bg-transparent border border-slate-800/80 lg:border-transparent text-slate-300 lg:text-slate-400 hover:text-white hover:bg-slate-800/60"
            }`}
          >
            <Layers className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
            <span>Catálogo & Precificação</span>
          </button>

          <button
            onClick={() => setActiveTab("vouchers")}
            className={`px-3.5 py-2 rounded-xl text-xs sm:text-sm font-semibold flex items-center gap-1.5 transition-all active:scale-95 shrink-0 snap-start cursor-pointer ${
              activeTab === "vouchers"
                ? "bg-indigo-600 text-white shadow-lg shadow-indigo-600/25"
                : "bg-slate-900/70 lg:bg-transparent border border-slate-800/80 lg:border-transparent text-slate-300 lg:text-slate-400 hover:text-white hover:bg-slate-800/60"
            }`}
          >
            <Tag className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-emerald-400" />
            <span>Gestão de Vouchers</span>
          </button>

          <button
            onClick={() => setActiveTab("customers")}
            className={`px-3.5 py-2 rounded-xl text-xs sm:text-sm font-semibold flex items-center gap-1.5 transition-all active:scale-95 shrink-0 snap-start cursor-pointer ${
              activeTab === "customers"
                ? "bg-indigo-600 text-white shadow-lg shadow-indigo-600/25"
                : "bg-slate-900/70 lg:bg-transparent border border-slate-800/80 lg:border-transparent text-slate-300 lg:text-slate-400 hover:text-white hover:bg-slate-800/60"
            }`}
          >
            <Users className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-cyan-400" />
            <span>Clientes & Compras</span>
          </button>

          <button
            onClick={() => {
              setActiveTab("analytics");
              loadAnalytics();
            }}
            className={`px-3.5 py-2 rounded-xl text-xs sm:text-sm font-semibold flex items-center gap-1.5 transition-all active:scale-95 shrink-0 snap-start cursor-pointer ${
              activeTab === "analytics"
                ? "bg-indigo-600 text-white shadow-lg shadow-indigo-600/25"
                : "bg-slate-900/70 lg:bg-transparent border border-slate-800/80 lg:border-transparent text-slate-300 lg:text-slate-400 hover:text-white hover:bg-slate-800/60"
            }`}
          >
            <BarChart3 className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-cyan-400" />
            <span>Analytics & Funil</span>
          </button>

          <button
            onClick={() => setActiveTab("marketing")}
            className={`px-3.5 py-2 rounded-xl text-xs sm:text-sm font-semibold flex items-center gap-1.5 transition-all active:scale-95 shrink-0 snap-start cursor-pointer ${
              activeTab === "marketing"
                ? "bg-indigo-600 text-white shadow-lg shadow-indigo-600/25"
                : "bg-slate-900/70 lg:bg-transparent border border-slate-800/80 lg:border-transparent text-slate-300 lg:text-slate-400 hover:text-white hover:bg-slate-800/60"
            }`}
          >
            <Share2 className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-cyan-400" />
            <span>SEO & Tráfego Pago</span>
          </button>

          <button
            onClick={() => setActiveTab("team")}
            className={`px-3.5 py-2 rounded-xl text-xs sm:text-sm font-semibold flex items-center gap-1.5 transition-all active:scale-95 shrink-0 snap-start cursor-pointer ${
              activeTab === "team"
                ? "bg-indigo-600 text-white shadow-lg shadow-indigo-600/25"
                : "bg-slate-900/70 lg:bg-transparent border border-slate-800/80 lg:border-transparent text-slate-300 lg:text-slate-400 hover:text-white hover:bg-slate-800/60"
            }`}
          >
            <Users className={`w-3.5 h-3.5 sm:w-4 sm:h-4 text-emerald-400`} />
            <span>Acessos Google &amp; Equipe</span>
          </button>

          <button
            onClick={() => setActiveTab("logs")}
            className={`px-3.5 py-2 rounded-xl text-xs sm:text-sm font-semibold flex items-center gap-1.5 transition-all active:scale-95 shrink-0 snap-start cursor-pointer ${
              activeTab === "logs"
                ? "bg-indigo-600 text-white shadow-lg shadow-indigo-600/25"
                : "bg-slate-900/70 lg:bg-transparent border border-slate-800/80 lg:border-transparent text-slate-300 lg:text-slate-400 hover:text-white hover:bg-slate-800/60"
            }`}
          >
            <FileText className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
            <span>Auditoria & Logs</span>
            <span className="ml-0.5 px-1.5 py-0.5 rounded-full text-[10px] bg-black/30 text-white font-bold">
              {auditLogs.length}
            </span>
          </button>

          <button
            onClick={() => setActiveTab("telemetry")}
            className={`px-3.5 py-2 rounded-xl text-xs sm:text-sm font-semibold flex items-center gap-1.5 transition-all active:scale-95 shrink-0 snap-start cursor-pointer ${
              activeTab === "telemetry"
                ? "bg-indigo-600 text-white shadow-lg shadow-indigo-600/25"
                : "bg-slate-900/70 lg:bg-transparent border border-slate-800/80 lg:border-transparent text-slate-300 lg:text-slate-400 hover:text-white hover:bg-slate-800/60"
            }`}
          >
            <ShieldAlert className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-rose-400" />
            <span>Erros & Diagnósticos</span>
          </button>
        </div>
      </div>

      {/* Conteúdo Principal */}
      <main className="flex-1 max-w-[1600px] w-full mx-auto p-3 sm:p-6 lg:p-8 space-y-4 sm:space-y-6 overflow-x-hidden">
        {/* Notificação de Sucesso */}
        {saveSuccessMsg && (
          <div className="p-4 bg-emerald-500/10 border border-emerald-500/30 rounded-2xl text-emerald-400 text-sm flex items-center gap-3 animate-fade-in shadow-lg shadow-emerald-500/5">
            <CheckCircle2 className="w-5 h-5 shrink-0" />
            <span className="font-semibold">{saveSuccessMsg}</span>
          </div>
        )}

        {/* ======================================================== */}
        {/* ABA 1: PEDIDOS E PRODUÇÃO CNC */}
        {/* ======================================================== */}
        {activeTab === "orders" && (
          <div className="space-y-3.5 sm:space-y-5">
            {/* Barra de Filtros, Busca, Modo de Visualização & Atalho PWA Marcenaria */}
            <div className="p-3 sm:p-4 rounded-2xl bg-slate-900/80 backdrop-blur-md border border-slate-800/80 shadow-xl space-y-3">
              {/* FAIXA 1: Alternador de Visão + Busca + PWA Marcenaria + Ferramentas Comerciais */}
              <div className="flex flex-col 2xl:flex-row items-stretch 2xl:items-center justify-between gap-2.5">
                {/* Esquerda: Alternador Lista Executiva vs Visão Detalhada vs Quadro Kanban + Sync Oculto */}
                <div className="flex flex-wrap items-center justify-between sm:justify-start gap-2 min-w-0">
                  <div className="inline-flex flex-wrap sm:flex-nowrap items-center p-1 bg-slate-950/90 border border-slate-800 rounded-xl w-full sm:w-auto">
                    <button
                      type="button"
                      onClick={() => toggleOrdersViewMode("simplified")}
                      className={`flex-1 sm:flex-initial px-3 py-1.5 rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 transition-all active:scale-95 cursor-pointer ${
                        ordersViewMode === "simplified"
                          ? "bg-indigo-600 text-white shadow-sm"
                          : "text-slate-400 hover:text-white"
                      }`}
                      title="Visualização executiva compacta com resumo financeiro, logística e hardware"
                    >
                      <List className="w-3.5 h-3.5" />
                      <span>Lista Executiva</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => toggleOrdersViewMode("detailed")}
                      className={`flex-1 sm:flex-initial px-3 py-1.5 rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 transition-all active:scale-95 cursor-pointer ${
                        ordersViewMode === "detailed"
                          ? "bg-indigo-600 text-white shadow-sm"
                          : "text-slate-400 hover:text-white"
                      }`}
                      title="Visualização completa com todas as 3 colunas de produção e auditoria abertas"
                    >
                      <Maximize2 className="w-3.5 h-3.5" />
                      <span>Visão Detalhada</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => toggleOrdersViewMode("kanban")}
                      className={`flex-1 sm:flex-initial px-3 py-1.5 rounded-lg text-xs font-extrabold flex items-center justify-center gap-1.5 transition-all active:scale-95 cursor-pointer ${
                        ordersViewMode === "kanban"
                          ? "bg-gradient-to-r from-indigo-600 to-purple-600 text-white shadow-md shadow-indigo-500/30 border border-indigo-400/50"
                          : "text-indigo-300 hover:text-white hover:bg-indigo-500/10"
                      }`}
                      title="Quadro Kanban (Trello Escritório) com arrastar e soltar, valores, etiquetas, checklists e prazos"
                    >
                      <Columns3 className="w-3.5 h-3.5" />
                      <span>Quadro Kanban</span>
                    </button>
                  </div>

                  {lastSyncTimeStr && (
                    <span
                      className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-slate-950/70 border border-slate-800/80 text-[11px] text-slate-400 font-mono shrink-0 whitespace-nowrap"
                      title="Sincronização oculta ativa: verifica em segundo plano a cada 45s e só atualiza se houver mudança real"
                    >
                      <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 shrink-0" />
                      <span>Sync • {lastSyncTimeStr}</span>
                    </span>
                  )}
                </div>

                {/* Direita: Campo de Busca + PWA Marcenaria + Central Remarketing + Calculadora MP */}
                <div className="flex flex-wrap items-center gap-2 min-w-0 2xl:flex-1 2xl:justify-end">
                  {/* Campo de Busca */}
                  <div className="relative flex-1 min-w-[220px] sm:min-w-[260px] 2xl:max-w-sm">
                    <Search className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      id="admin-order-search"
                      name="orderSearch"
                      aria-label="Buscar pedido, cliente ou CPF/CNPJ"
                      type="text"
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      placeholder="Buscar pedido, cliente, CPF/CNPJ..."
                      className="w-full pl-8 sm:pl-9 pr-3 py-2 bg-slate-950/90 border border-slate-800 rounded-xl text-xs text-white placeholder-slate-500 focus:outline-none focus:border-indigo-500"
                    />
                  </div>

                  {/* Atalho Direto: PWA Exclusivo da Marcenaria (/producao) + PIN */}
                  <button
                    type="button"
                    onClick={handleOpenProductionAccessModal}
                    className="px-2.5 sm:px-3 py-2 rounded-xl text-xs font-extrabold flex items-center justify-center gap-1.5 border bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-300 border-emerald-500/45 transition-all active:scale-95 shrink-0 cursor-pointer"
                    title="Abrir Kanban Exclusivo do Chão de Fábrica / Marcenaria (/producao) e gerenciar PIN"
                  >
                    <Factory className="w-3.5 h-3.5 shrink-0" />
                    <span className="sm:hidden">Marcenaria</span>
                    <span className="hidden sm:inline">PWA Marcenaria</span>
                  </button>

                  {/* Botão Central de Remarketing & Recuperação Comercial (Comercial X-Point) */}
                  <button
                    type="button"
                    onClick={() => setShowRemarketingPanel((prev) => !prev)}
                    className={`px-2.5 sm:px-3 py-2 rounded-xl text-xs font-extrabold flex items-center justify-center gap-1.5 border transition-all active:scale-95 shrink-0 cursor-pointer ${
                      showRemarketingPanel
                        ? "bg-indigo-600 text-white border-indigo-400 shadow-md shadow-indigo-600/25"
                        : "bg-slate-950/90 hover:bg-slate-800 text-indigo-300 border-indigo-500/40"
                    }`}
                    title="Central de Remarketing & Recuperação Comercial via WhatsApp (Instância Comercial X-Point • Anti-Loop)"
                  >
                    <MessageCircle className="w-3.5 h-3.5 shrink-0 text-emerald-400" />
                    <span className="sm:hidden">Remarketing</span>
                    <span className="hidden sm:inline">Comercial & Remarketing</span>
                    {remarketingData?.kpis && (
                      <span className="px-1.5 py-0.5 rounded-full text-[10px] font-black bg-emerald-500/20 text-emerald-300 border border-emerald-500/40 leading-none">
                        {remarketingData.kpis.eligibleAssistedCount}
                      </span>
                    )}
                  </button>

                  {/* Botão Calculadora Rápida de Cartão Mercado Pago (Recebimento 100% PIX) */}
                  <button
                    type="button"
                    onClick={() => setShowQuickMpCalculator((prev) => !prev)}
                    className={`px-2.5 sm:px-3 py-2 rounded-xl text-xs font-extrabold flex items-center justify-center gap-1.5 border transition-all active:scale-95 shrink-0 cursor-pointer ${
                      showQuickMpCalculator
                        ? "bg-emerald-600 text-white border-emerald-400 shadow-md shadow-emerald-600/20"
                        : "bg-slate-950/90 hover:bg-slate-800 text-emerald-400 border-emerald-500/40"
                    }`}
                    title="Simular valor seguro a cobrar no Cartão Parcelado do Mercado Pago para receber 100% do valor do PIX à vista"
                  >
                    <CreditCard className="w-3.5 h-3.5 shrink-0" />
                    <span className="sm:hidden">Calc. MP</span>
                    <span className="hidden sm:inline">Calculadora Cartão MP</span>
                  </button>
                </div>
              </div>

              {/* FAIXA 2: Filtros por Status Agrupados (Geral • Comercial • Fábrica & Logística) */}
              <div className="flex items-center flex-nowrap lg:flex-wrap gap-1.5 sm:gap-2 overflow-x-auto no-scrollbar -mx-1 px-1 pb-0.5 pt-2.5 border-t border-slate-800/70 snap-x">
                <button
                  onClick={() => {
                    setStatusFilter("all");
                    loadOrders("all");
                  }}
                  className={`px-3 py-1.5 rounded-xl text-xs font-bold shrink-0 snap-start transition-all active:scale-95 border inline-flex items-center gap-1.5 cursor-pointer ${
                    statusFilter === "all"
                      ? "bg-indigo-600 text-white border-indigo-500 shadow-sm"
                      : "bg-slate-950/90 text-slate-300 hover:bg-slate-800 border-slate-800"
                  }`}
                >
                  <span>Todos</span>
                  <span
                    className={`px-1.5 py-0.5 rounded-full text-[10px] font-extrabold leading-none ${
                      statusFilter === "all"
                        ? "bg-white/25 text-white"
                        : "bg-slate-800 text-slate-200 border border-slate-700"
                    }`}
                  >
                    {totalAllOrdersCount || orders.length}
                  </span>
                </button>
                <button
                  onClick={() => {
                    setStatusFilter("ads");
                    loadAdsLeads(true);
                  }}
                  title="Carrinhos Abandonados, Conversões Google Ads e Leads do Checkout (Clique para atualizar)"
                  className={`px-3 py-1.5 rounded-xl text-xs font-extrabold shrink-0 snap-start transition-all active:scale-95 border inline-flex items-center gap-1.5 cursor-pointer ${
                    statusFilter === "ads"
                      ? "bg-gradient-to-r from-indigo-600 to-cyan-600 text-white border-cyan-400 shadow-lg shadow-indigo-500/25"
                      : "bg-slate-950/90 text-cyan-400 hover:bg-slate-800 border-cyan-500/40"
                  }`}
                >
                  <Target className={`w-3.5 h-3.5 ${isLoadingAdsLeads && statusFilter === "ads" ? "animate-spin" : ""}`} />
                  <span>ADS</span>
                  <span
                    className={`px-1.5 py-0.5 rounded-full text-[10px] font-extrabold leading-none ${
                      statusFilter === "ads"
                        ? "bg-white/25 text-white"
                        : "bg-cyan-500/20 text-cyan-300 border border-cyan-500/35"
                    }`}
                  >
                    {adsRecords.length || 0}
                  </span>
                </button>

                {([
                  {
                    groupLabel: "Comercial",
                    keys: ["awaiting_payment", "awaiting_custom_analysis", "custom_approved", "cancelled"],
                  },
                  {
                    groupLabel: "Fábrica & Envio",
                    keys: ["paid", "in_production", "ready", "shipped", "delivered"],
                  },
                ] as const).map((group) => (
                  <React.Fragment key={group.groupLabel}>
                    <span className="h-4 w-px bg-slate-800 shrink-0 mx-0.5" aria-hidden="true" />
                    <span className="text-[10px] font-black uppercase tracking-wider text-slate-400 shrink-0 px-1">
                      {group.groupLabel}:
                    </span>
                    {group.keys
                      .filter((k) => Boolean(STATUS_CONFIG[k]))
                      .map((key) => {
                        const config = STATUS_CONFIG[key];
                        const count =
                          typeof orderStatusCounts[key] === "number"
                            ? orderStatusCounts[key]
                            : orders.filter((o) => o.status === key).length;
                        return { key, config, count };
                      })
                      .map(({ key, config, count }) => {
                        const isActive = statusFilter === key;
                        return (
                          <button
                            key={key}
                            onClick={() => {
                              setStatusFilter(key);
                              loadOrders(key);
                              if (key === "awaiting_payment") {
                                setShowRemarketingPanel(true);
                              }
                            }}
                            className={`px-3 py-1.5 rounded-xl text-xs font-semibold shrink-0 snap-start transition-all active:scale-95 border inline-flex items-center gap-1.5 cursor-pointer ${
                              isActive
                                ? "bg-indigo-600 text-white border-indigo-500 shadow-sm"
                                : count > 0
                                ? "bg-slate-950/90 text-slate-200 hover:bg-slate-800 border-indigo-500/35"
                                : "bg-slate-950/60 text-slate-400 hover:bg-slate-800 border-slate-800/80 opacity-80"
                            }`}
                          >
                            <span>{config.label}</span>
                            <span
                              className={`px-1.5 py-0.5 rounded-full text-[10px] font-extrabold leading-none ${
                                isActive
                                  ? "bg-white/25 text-white"
                                  : count > 0
                                  ? "bg-indigo-500/20 text-indigo-300 border border-indigo-500/35"
                                  : "bg-slate-800/80 text-slate-400 border border-slate-700/70"
                              }`}
                            >
                              {count}
                            </span>
                          </button>
                        );
                      })}
                  </React.Fragment>
                ))}
              </div>
            </div>

            {/* Painel Expansível: Simulador Rápido de Cobrança Segura no Cartão Mercado Pago */}
            {showQuickMpCalculator && (() => {
              const rawCents = Math.max(0, Math.round((parseFloat(quickMpPixInputBRL.replace(",", ".")) || 0) * 100));
              const qSim = simulateMercadoPagoCardBreakdown(rawCents);
              return (
                <div className="p-4 rounded-2xl bg-slate-900/95 border-2 border-emerald-500/40 shadow-xl space-y-3 animate-fade-in">
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 pb-2.5">
                    <div className="flex items-center gap-2">
                      <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0" />
                      <h3 className="text-xs sm:text-sm font-black text-white uppercase tracking-wide">
                        Calculadora de Cobrança Segura no Cartão Parcelado (Mercado Pago • Receber 100% do PIX à Vista)
                      </h3>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="text-[10px] font-bold px-2.5 py-0.5 rounded-full bg-emerald-500/15 border border-emerald-500/35 text-emerald-300">
                        Taxa Real MP Vendedor: 4,98% • Divisor Seguro: ÷ 0,95
                      </span>
                      <button
                        type="button"
                        onClick={() => setShowQuickMpCalculator(false)}
                        className="text-xs font-bold text-slate-400 hover:text-white px-2 py-0.5 rounded-lg bg-slate-800 cursor-pointer"
                      >
                        Fechar ✕
                      </button>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 items-stretch text-xs">
                    <div className="p-3 rounded-xl bg-slate-950 border-2 border-emerald-500/50 space-y-1">
                      <label className="block text-[10px] font-black text-emerald-400 uppercase">
                        1. Digite o Valor PIX (Sua Meta Líquida)
                      </label>
                      <div className="flex items-center gap-1.5">
                        <span className="text-xs font-bold text-slate-400">R$</span>
                        <input
                          type="number"
                          step="0.01"
                          value={quickMpPixInputBRL}
                          onChange={(e) => setQuickMpPixInputBRL(e.target.value)}
                          className="w-full px-2.5 py-1.5 bg-slate-900 border border-emerald-500/40 rounded-lg text-emerald-300 font-mono font-black text-sm focus:outline-none focus:border-emerald-400"
                        />
                      </div>
                      <span className="text-[10px] text-slate-400 block">
                        Valor que você quer receber limpo à vista
                      </span>
                    </div>

                    <div className="p-3 rounded-xl bg-blue-950/30 border-2 border-blue-500/50 space-y-1 flex flex-col justify-between">
                      <div>
                        <span className="text-[10px] font-black text-blue-300 uppercase block">
                          2. Cobrar no Link do Cartão (÷ 0,95)
                        </span>
                        <span className="text-lg font-black text-white font-mono block mt-0.5">
                          {formatBRL(qSim.safeCardChargeCents)}
                        </span>
                      </div>
                      <div className="flex items-center justify-between gap-1 pt-1">
                        <span className="text-[10px] text-blue-300 font-bold">
                          + {formatBRL(qSim.cardProtectionAdditionCents)} (+5,26%)
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            navigator.clipboard?.writeText((qSim.safeCardChargeCents / 100).toFixed(2).replace(".", ","));
                            setSaveSuccessMsg(`Valor seguro ${formatBRL(qSim.safeCardChargeCents)} copiado para a área de transferência!`);
                            setTimeout(() => setSaveSuccessMsg(""), 3000);
                          }}
                          className="px-2 py-0.5 rounded bg-blue-600 hover:bg-blue-500 text-white font-bold text-[10px] cursor-pointer"
                        >
                          Copiar Valor
                        </button>
                      </div>
                    </div>

                    <div className="p-3 rounded-xl bg-slate-950 border border-rose-500/30 space-y-1">
                      <span className="text-[10px] font-bold text-rose-300 uppercase block">
                        3. Taxa Vendedor MP (4,98%)
                      </span>
                      <span className="text-base font-black text-rose-400 font-mono block mt-0.5">
                        - {formatBRL(qSim.mpSellerFeeCents)}
                      </span>
                      <span className="text-[10px] text-slate-400 block">
                        Retida pelo MP sobre {formatBRL(qSim.safeCardChargeCents)}
                      </span>
                    </div>

                    <div className="p-3 rounded-xl bg-emerald-950/30 border-2 border-emerald-500/50 space-y-1">
                      <span className="text-[10px] font-black text-emerald-300 uppercase block">
                        4. Você Recebe Líquido à Vista
                      </span>
                      <span className="text-lg font-black text-emerald-400 font-mono block mt-0.5">
                        {formatBRL(qSim.netReceivedCents)} ✅
                      </span>
                      <span className="text-[10px] text-emerald-300 font-bold block">
                        100% do PIX garantido (+{formatBRL(Math.max(0, qSim.safetyBufferCents))} folga)
                      </span>
                    </div>

                    <div className="p-3 rounded-xl bg-slate-950 border border-indigo-500/30 space-y-1">
                      <span className="text-[10px] font-bold text-indigo-300 uppercase block">
                        5. Cliente Parcelando em 10x MP
                      </span>
                      <span className="text-base font-black text-indigo-300 font-mono block mt-0.5">
                        10x de {formatBRL(qSim.buyer10xInstallmentCents)}
                      </span>
                      <span className="text-[10px] text-slate-400 block">
                        Principal cliente (+20,65%): {formatBRL(qSim.buyer10xTotalCents)}
                      </span>
                    </div>
                  </div>
                </div>
              );
            })()}

            {/* Central de Remarketing & Recuperação Comercial (Instância Comercial X-Point) */}
            <CommercialRemarketingPanel
              isOpen={showRemarketingPanel}
              onToggleOpen={() => setShowRemarketingPanel((prev) => !prev)}
              selectedOrderNumberForModal={selectedOrderForRemarketing}
              onClearSelectedOrderForModal={() => setSelectedOrderForRemarketing(null)}
              onDataLoaded={(rmkData) => setRemarketingData(rmkData)}
            />

            {/* Listagem de Pedidos, Quadro Trello (Kanban) ou Painel ADS (Carrinhos Abandonados & Conversões) */}
            {statusFilter === "ads" ? (
              <AdsOrdersLeadsPanel
                records={adsRecords}
                summary={adsSummary}
                loading={isLoadingAdsLeads}
                ordersViewMode={ordersViewMode === "detailed" ? "detailed" : "simplified"}
                searchQuery={searchQuery}
                onRefresh={() => loadAdsLeads(true)}
                onUpdateRecord={handleUpdateAdsRecord}
                onDeleteRecord={handleDeleteAdsRecord}
              />
            ) : isLoadingOrders ? (
              <div className="py-20 flex flex-col items-center justify-center text-slate-400 gap-3">
                <RefreshCw className="w-8 h-8 animate-spin text-indigo-500" />
                <span className="text-sm">Carregando pedidos do Appwrite...</span>
              </div>
            ) : ordersViewMode === "kanban" ? (
              <OrdersTrelloKanbanBoard
                orders={filteredOrders}
                getOrderAddress={getOrderAddress}
                getOrderShipping={getOrderShipping}
                getOrderPaymentMethod={getOrderPaymentMethod}
                isOrderConfirmedPaid={isOrderConfirmedPaid}
                getOrderSheets={getOrderSheets}
                getItemCabinetImage={getItemCabinetImage}
                getItemAlertInfo={getItemAlertInfo}
                onMoveOrderStage={handleUpdateOrderStatus}
                onSaveTrelloMetadata={handleSaveTrelloMetadata}
                onOpenOrderDetailsModal={(order) => setSelectedOrder(order)}
                onOpenEditOrder={(order, section) => handleOpenEditOrder(order, section || "all")}
                onOpenPrintProductionOrder={(order) => setPrintingProductionOrder(order)}
                onOpenCorreiosLabel={(order) => setCorreiosLabelOrder(order)}
                onSendPaidConfirmation={(order, forceResend) =>
                  handleSendPaidConfirmationToCustomer(order, Boolean(forceResend))
                }
                onOpenRemarketingForOrder={(orderNumber) => setSelectedOrderForRemarketing(orderNumber)}
                onDeleteOrder={(order) => setDeletingOrder(order)}
                onRefreshOrders={() => loadOrders(statusFilter, { silent: true })}
              />
            ) : filteredOrders.length === 0 ? (
              <div className="py-16 text-center bg-slate-900/40 border border-slate-800/80 rounded-2xl p-6">
                <Package className="w-12 h-12 text-slate-600 mx-auto mb-3" />
                <h3 className="text-base font-bold text-white">Nenhum pedido encontrado</h3>
                <p className="text-xs text-slate-400 mt-1 max-w-sm mx-auto">
                  Não há pedidos cadastrados com os filtros atuais. Faça uma compra no checkout da loja para visualizar aqui.
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-5">
                {filteredOrders.map((order) => {
                  const addr = getOrderAddress(order);
                  const shipping = getOrderShipping(order);
                  const payMethod = getOrderPaymentMethod(order);
                  const isOrderPaid = isOrderConfirmedPaid(order);
                  const additionalCharges = getOrderAdditionalCharges(order);
                  const additionalChargesTotalCents = additionalCharges.reduce(
                    (acc, ch) => acc + (Number(ch.amountCents) || 0) * Math.max(1, Number(ch.quantity) || 1),
                    0
                  );
                  const statusInfo = getDynamicOrderStatusBadge(order, payMethod);
                  const StatusIcon = statusInfo.icon;
                  const sheets = getOrderSheets(order);
                  const cleanPhone = (order.customer_whatsapp || "").replace(/\D/g, "");
                  const waHref = cleanPhone
                    ? `https://wa.me/55${cleanPhone}?text=${encodeURIComponent(
                        !isOrderPaid
                          ? buildCustomerPaymentWhatsAppText(order)
                          : `Olá ${order.customer_name || ""}, referente ao seu pedido ${order.order_number} na Totem Pro:`
                      )}`
                    : null;

                  const hasExecOrder = hasExecutionOrderContent(addr?.executionOrder);
                  const orderHasAnyDeviation =
                    Boolean(addr?.customerNotes && addr.customerNotes.trim()) ||
                    Boolean(order.order_number?.startsWith("CUST-")) ||
                    Boolean(addr?.executionOrder?.priority === "urgent") ||
                    (order.items || []).some((it, idx) => getItemAlertInfo(order, it, sheets[idx], idx).hasDeviation);

                  const isExpanded = ordersViewMode === "detailed" || expandedOrderIds.has(order.$id);
                  const firstItem = order.items?.[0];
                  const firstSheet = sheets[0] || null;
                  const firstItemThumb = firstItem ? getItemCabinetImage(firstItem, firstSheet) : "";
                  const totalItemsQty = (order.items || []).reduce((acc, curr) => acc + (curr.quantity || 1), 0) || 1;
                  const visualSummary = extractProductionCardSummary(order as any);
                  const firstVisualItem = visualSummary.itemsSummary[0] || null;
                  const rowCabinetThumb = visualSummary.primaryImageUrl || firstItemThumb;
                  const resolvedFirstItem = firstItem
                    ? resolveKitEquipmentSummary({
                        kitItemsSnapshot:
                          (firstItem as any).kit_items_snapshot ||
                          firstSheet?.kitItemsSnapshot ||
                          null,
                        monitorName: firstItem.monitor_name,
                        printerName: firstItem.printer_name,
                        readerName: firstItem.reader_name,
                      })
                    : null;

                  const orderFinancialBreakdown = buildOrderFinancialBreakdown({
                    items: (order.items || []) as any,
                    sheets: sheets as any,
                    additionalCharges,
                    discountCents: order.discount_cents || addr?.discountCents || 0,
                    couponCode: order.coupon_code || addr?.couponCode || null,
                    shippingCents: order.shipping_cents || 0,
                    shippingName: shipping.name,
                    paymentMethod: payMethod,
                    orderTotalCents: order.total_cents,
                  });

                  const isPaymentFailedOrCancelled =
                    !isOrderPaid &&
                    (order.status === "cancelled" || order.gateway_diagnosis?.severity === "error");

                  const rmkTarget = remarketingData?.targets?.find(
                    (t) => t.orderNumber === order.order_number
                  );

                  return (
                    <div
                      key={order.$id}
                      className={`bg-slate-900/90 border transition-all shadow-lg overflow-hidden ${
                        isExpanded ? "rounded-2xl sm:rounded-3xl p-3.5 sm:p-6 space-y-4" : "rounded-2xl p-3 sm:px-5 sm:py-3.5"
                      } ${
                        orderHasAnyDeviation
                          ? "border-amber-400/80 border-l-4 border-l-amber-400 hover:border-amber-400 shadow-amber-500/5"
                          : isPaymentFailedOrCancelled
                          ? "border-rose-500/45 border-l-4 border-l-rose-500 hover:border-rose-500/70"
                          : !isOrderPaid
                          ? "border-amber-500/45 border-l-4 border-l-amber-500 hover:border-amber-500/70"
                          : "border-slate-800 border-l-4 border-l-emerald-500/80 hover:border-indigo-500/50"
                      }`}
                    >
                      {!isExpanded ? (
                        /* ========================================================================= */
                        /* MODO: LISTA SIMPLIFICADA (MOBILE CARD COMPACTO / GRID 12 COLUNAS NO PC)   */
                        /* ========================================================================= */
                        <div className="flex flex-col lg:grid lg:grid-cols-12 lg:items-center gap-2.5 lg:gap-3.5">
                          {/* 1. CLIENTE (NOME COMPLETO SEM TRUNCAMENTO), WHATSAPP & CIDADE/UF (3 colunas no PC) */}
                          <div className="lg:col-span-3 flex items-start lg:items-center justify-between gap-2 min-w-0">
                            <div className="flex items-start sm:items-center gap-2.5 min-w-0 flex-1">
                              <div
                                className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 font-black text-sm border mt-0.5 sm:mt-0 ${
                                  isOrderPaid
                                    ? "bg-emerald-500/15 border-emerald-500/35 text-emerald-300"
                                    : isPaymentFailedOrCancelled
                                    ? "bg-rose-500/15 border-rose-500/35 text-rose-300"
                                    : "bg-amber-500/15 border-amber-500/35 text-amber-300"
                                }`}
                              >
                                {(order.customer_name || "C").trim().charAt(0).toUpperCase()}
                              </div>
                              <div className="min-w-0 flex-1">
                                <div className="flex items-start sm:items-center gap-1.5 flex-wrap">
                                  <p className="font-extrabold text-white text-sm sm:text-[15px] leading-snug break-words">
                                    {order.customer_name || "Cliente não informado"}
                                  </p>
                                  {waHref && (
                                    <a
                                      href={waHref}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      className="p-1 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 active:scale-95 text-emerald-400 border border-emerald-500/30 transition-all shrink-0"
                                      title="Falar com o cliente no WhatsApp"
                                    >
                                      <MessageCircle className="w-3.5 h-3.5" />
                                    </a>
                                  )}
                                </div>
                                <p className="text-[11px] text-slate-400 font-mono leading-tight mt-0.5 break-words">
                                  <span className="text-slate-300 font-semibold">{order.customer_document || "—"}</span>
                                  {addr?.city ? (
                                    <span className="font-sans">
                                      {" "}• {addr.city}/{addr.state || "SP"}
                                    </span>
                                  ) : null}
                                </p>
                              </div>
                            </div>

                            {/* Preço & Método no Topo Direito exclusivamente em Telas Menores (< lg) */}
                            <div className="lg:hidden flex flex-col items-end shrink-0 text-right pl-1">
                              <span
                                className={`text-sm font-black font-mono leading-tight ${
                                  isOrderPaid
                                    ? "text-emerald-400"
                                    : isPaymentFailedOrCancelled
                                    ? "text-rose-400"
                                    : "text-amber-400"
                                }`}
                              >
                                {formatBRL(order.total_cents)}
                              </span>
                              <span
                                className={`text-[9px] font-black uppercase tracking-wider inline-flex items-center gap-1 ${
                                  isOrderPaid
                                    ? "text-emerald-400"
                                    : isPaymentFailedOrCancelled
                                    ? "text-rose-400"
                                    : "text-amber-400"
                                }`}
                              >
                                {isOrderPaid ? (
                                  <>
                                    <CheckCircle2 className="w-2.5 h-2.5" />
                                    <span>Pago ({payMethod === "credit_card" ? "Cartão" : "Pix"})</span>
                                  </>
                                ) : (
                                  <>
                                    <Clock className="w-2.5 h-2.5" />
                                    <span>{payMethod === "credit_card" ? "Cartão" : "Pix"}</span>
                                  </>
                                )}
                              </span>
                            </div>
                          </div>

                          {/* 2. ITEM PRINCIPAL RESUMIDO (FOTO, QTD, GABINETE + COR REAL + HARDWARE) (3 colunas no PC) */}
                          <div className="lg:col-span-3 flex items-center gap-2.5 p-2 lg:p-0 rounded-xl lg:rounded-none bg-slate-950/80 lg:bg-transparent border border-slate-800/70 lg:border-0 lg:border-l lg:border-slate-800/80 lg:pl-3 min-w-0">
                            {rowCabinetThumb && (
                              <div className="relative w-11 h-11 shrink-0">
                                <div className="w-full h-full rounded-xl bg-white border border-slate-700 overflow-hidden flex items-center justify-center p-0.5 shadow-sm">
                                  <img
                                    src={rowCabinetThumb}
                                    alt={firstVisualItem?.cabinetShortLabel || "Gabinete"}
                                    onError={(e) =>
                                      handleCabinetImageError(
                                        e,
                                        firstVisualItem?.cabinetName || firstItem?.cabinet_name,
                                        firstVisualItem?.color?.label || firstItem?.color_name
                                      )
                                    }
                                    className="w-full h-full object-contain"
                                  />
                                </div>
                                <span className="absolute -top-1.5 -right-1.5 z-10 px-1.5 py-0.5 rounded-md bg-indigo-600 text-white text-[9px] font-black leading-none shadow-sm ring-1 ring-white/25">
                                  {visualSummary.totalUnits}x
                                </span>
                              </div>
                            )}
                            <div className="min-w-0 flex-1 space-y-1">
                              <p className="font-extrabold text-slate-100 text-xs leading-snug break-words">
                                {totalItemsQty}x{" "}
                                {order.items?.map((it) => it.cabinet_name).join(", ") || "Gabinete Padrão"}
                              </p>
                              <div className="flex items-center gap-1 flex-wrap text-[10px]">
                                {firstVisualItem ? (
                                  <span className="inline-flex items-center gap-1.5 px-1.5 py-0.5 rounded bg-slate-800 text-slate-200 border border-slate-700 font-semibold">
                                    <ColorSwatchDot swatch={firstVisualItem.color} size="sm" />
                                    <span>{firstVisualItem.color.label}</span>
                                  </span>
                                ) : firstItem?.color_name ? (
                                  <span className="px-1.5 py-0.5 rounded bg-slate-800 text-slate-200 border border-slate-700 font-semibold">
                                    {firstItem.color_name}
                                  </span>
                                ) : null}
                                {firstVisualItem ? (
                                  <>
                                    <span
                                      className={`px-1.5 py-0.5 rounded font-bold border truncate max-w-[155px] ${
                                        firstVisualItem.monitorRemoved
                                          ? "bg-rose-500/15 text-rose-300 border-rose-500/40"
                                          : firstVisualItem.monitorCustom
                                          ? "bg-amber-500/15 text-amber-300 border-amber-500/40"
                                          : "bg-cyan-950/60 text-cyan-300 border-cyan-500/35"
                                      }`}
                                      title={`Tela/Monitor: ${firstVisualItem.monitorLabel}`}
                                    >
                                      🖥 {firstVisualItem.monitorRemoved ? "Sem Tela" : firstVisualItem.monitorLabel}
                                    </span>
                                    <span
                                      className={`px-1.5 py-0.5 rounded font-bold border truncate max-w-[155px] ${
                                        firstVisualItem.printerRemoved
                                          ? "bg-rose-500/15 text-rose-300 border-rose-500/40"
                                          : firstVisualItem.printerCustom
                                          ? "bg-amber-500/15 text-amber-300 border-amber-500/40"
                                          : "bg-slate-800 text-slate-200 border-slate-700"
                                      }`}
                                      title={`Impressora: ${firstVisualItem.printerLabel}`}
                                    >
                                      🖨 {firstVisualItem.printerRemoved ? "Sem Impr." : firstVisualItem.printerLabel}
                                    </span>
                                  </>
                                ) : resolvedFirstItem?.isKit ? (
                                  <span
                                    className={`px-1.5 py-0.5 rounded font-bold border ${
                                      !resolvedFirstItem.hasMonitorInKit || !resolvedFirstItem.hasPrinterInKit
                                        ? "bg-amber-500/15 text-amber-300 border-amber-500/40"
                                        : "bg-cyan-950/60 text-cyan-300 border-cyan-500/35"
                                    }`}
                                    title={`Monitor: ${resolvedFirstItem.monitorDisplay} | Impressora: ${resolvedFirstItem.printerDisplay}`}
                                  >
                                    {!resolvedFirstItem.hasMonitorInKit && !resolvedFirstItem.hasPrinterInKit
                                      ? "Kit s/ Tela & s/ Impr."
                                      : !resolvedFirstItem.hasMonitorInKit
                                      ? "Kit s/ Tela (+ Impr. 80mm)"
                                      : !resolvedFirstItem.hasPrinterInKit
                                      ? 'Kit Touch 23.8" (s/ Impr.)'
                                      : 'Kit Completo (Touch 23.8" + Impr.)'}
                                  </span>
                                ) : resolvedFirstItem?.monitorDisplay ? (
                                  <span
                                    className="px-1.5 py-0.5 rounded bg-cyan-950/60 text-cyan-300 border border-cyan-500/35 font-semibold truncate max-w-[200px]"
                                    title={resolvedFirstItem.monitorDisplay}
                                  >
                                    {resolvedFirstItem.monitorDisplay}
                                  </span>
                                ) : null}
                                {additionalChargesTotalCents > 0 && (
                                  <span className="px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-300 border border-amber-400/50 font-extrabold">
                                    +{formatBRL(additionalChargesTotalCents)} extra
                                  </span>
                                )}
                              </div>
                            </div>
                          </div>

                          {/* 3. NÚMERO DO PEDIDO, STATUS, ALERTA & DATA/FRETE (2 colunas isoladas no PC — sem sobrepor o preço) */}
                          <div className="lg:col-span-2 lg:border-l lg:border-slate-800/80 lg:pl-3 min-w-0 overflow-hidden flex lg:flex-col items-center lg:items-start justify-between gap-1 flex-wrap">
                            <span className="font-extrabold text-white text-xs font-mono tracking-tight">
                              {order.order_number}
                            </span>
                            <div className="flex items-center gap-1 flex-wrap">
                              <span
                                className={`px-2 py-0.5 rounded-full text-[10px] font-bold border inline-flex items-center gap-1 shrink-0 ${statusInfo.color}`}
                              >
                                <StatusIcon className="w-2.5 h-2.5" />
                                <span>{statusInfo.label}</span>
                              </span>
                              {orderHasAnyDeviation && (
                                <span
                                  className="px-1.5 py-0.5 rounded-full text-[9px] font-black bg-amber-500/20 text-amber-300 border border-amber-400 inline-flex items-center gap-0.5 shrink-0"
                                  title="Pedido com personalização no Kit ou observação para a fábrica"
                                >
                                  <AlertTriangle className="w-2.5 h-2.5" />
                                  <span>Atenção</span>
                                </span>
                              )}
                            </div>
                            <p className="text-[11px] text-slate-400 font-mono truncate max-w-full">
                              {new Date(order.$createdAt).toLocaleString("pt-BR", {
                                day: "2-digit",
                                month: "2-digit",
                                year: "2-digit",
                                hour: "2-digit",
                                minute: "2-digit",
                              })}{" "}
                              • <span className="text-cyan-400 font-sans font-semibold">{shipping.name.split(" (")[0]}</span>
                            </p>
                          </div>

                          {/* 4. VALOR TOTAL & MÉTODO DE PAGAMENTO (1 coluna isolada à direita no Desktop LG+) */}
                          <div className="hidden lg:flex lg:col-span-1 lg:border-l lg:border-slate-800/80 lg:pl-2.5 shrink-0 lg:flex-col items-end justify-center gap-1 text-right">
                            <span
                              className={`text-[10px] font-black uppercase tracking-wider inline-flex items-center gap-1 whitespace-nowrap ${
                                isOrderPaid
                                  ? "text-emerald-400"
                                  : isPaymentFailedOrCancelled
                                  ? "text-rose-400"
                                  : "text-amber-400"
                              }`}
                            >
                              {isOrderPaid ? (
                                <>
                                  <CheckCircle2 className="w-3 h-3" />
                                  <span>{payMethod === "credit_card" ? "Cartão" : "Pix"}</span>
                                </>
                              ) : (
                                <>
                                  <Clock className="w-3 h-3" />
                                  <span>{payMethod === "credit_card" ? "Cartão" : "Pix"}</span>
                                </>
                              )}
                            </span>
                            <span
                              className={`text-sm xl:text-[15px] font-black font-mono leading-tight whitespace-nowrap ${
                                isOrderPaid
                                  ? "text-emerald-400"
                                  : isPaymentFailedOrCancelled
                                  ? "text-rose-400"
                                  : "text-amber-400"
                              }`}
                            >
                              {formatBRL(order.total_cents)}
                            </span>
                          </div>

                          {/* 5. AÇÕES RÁPIDAS PROPORCIONAIS (3 colunas no PC) */}
                          <div className="lg:col-span-3 flex items-center justify-between sm:justify-end gap-1 sm:gap-1.5 flex-wrap pt-2 lg:pt-0 border-t lg:border-t-0 border-slate-800/70">
                            <div className="flex items-center gap-1 sm:gap-1.5 flex-wrap">
                              <button
                                type="button"
                                onClick={() => toggleOrderExpanded(order.$id)}
                                className="px-2.5 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 active:scale-95 text-white font-extrabold text-[11px] sm:text-xs inline-flex items-center gap-1 shadow-sm transition-all cursor-pointer shrink-0"
                                title="Clique para abrir todos os detalhes, cobrança Mercado Pago e as 3 colunas do pedido"
                              >
                                <Eye className="w-3.5 h-3.5" />
                                <span>Detalhes</span>
                                <ChevronDown className="w-3 h-3" />
                              </button>

                              <button
                                type="button"
                                onClick={() => setPrintingProductionOrder(order)}
                                className="px-2.5 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 active:scale-95 text-white font-extrabold text-[11px] sm:text-xs inline-flex items-center gap-1 shadow-sm shadow-emerald-600/20 transition-all cursor-pointer shrink-0"
                                title="Imprimir Ordem de Produção para a Fábrica (Sem Valores Monetários + Orientações + Checklist à Caneta)"
                              >
                                <Printer className="w-3.5 h-3.5" />
                                <span>O.P.</span>
                              </button>

                              <button
                                type="button"
                                onClick={() => setCorreiosLabelOrder(order)}
                                className="px-2 py-1.5 rounded-xl bg-amber-400/20 hover:bg-amber-400/30 active:scale-95 text-amber-300 border border-amber-400/50 font-extrabold text-[11px] sm:text-xs inline-flex items-center gap-1 transition-all cursor-pointer shrink-0"
                                title="Lançar Pré-Postagem na API Oficial dos Correios (CWS) e Gerar/Imprimir Etiqueta"
                              >
                                <Truck className="w-3.5 h-3.5" />
                                <span className="hidden 2xl:inline">Etiqueta</span>
                              </button>

                              {isOrderPaid && (
                                <button
                                  type="button"
                                  disabled={sendingPaidConfirmOrderId === order.$id}
                                  onClick={() =>
                                    handleSendPaidConfirmationToCustomer(
                                      order,
                                      Boolean(addr?.customerPaidConfirmationSentAt)
                                    )
                                  }
                                  className={`px-2 py-1.5 rounded-xl font-bold text-[11px] sm:text-xs inline-flex items-center gap-1 transition-all cursor-pointer shrink-0 border ${
                                    addr?.customerPaidConfirmationSentAt
                                      ? "bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-300 border-emerald-500/35"
                                      : "bg-cyan-500/20 hover:bg-cyan-500/30 active:scale-95 text-cyan-300 border-cyan-500/40"
                                  }`}
                                  title={
                                    addr?.customerPaidConfirmationSentAt
                                      ? `Confirmação de pedido pago já enviada via Comercial X-Point em ${new Date(
                                          addr.customerPaidConfirmationSentAt
                                        ).toLocaleString("pt-BR")}. Clique se desejar reenviar.`
                                      : "Enviar mensagem completa de confirmação de pedido recebido + conferência de itens e endereço via Comercial X-Point"
                                  }
                                >
                                  <MessageCircle className="w-3.5 h-3.5 text-emerald-400" />
                                  <span>
                                    {sendingPaidConfirmOrderId === order.$id
                                      ? "Enviando..."
                                      : addr?.customerPaidConfirmationSentAt
                                      ? "Confirmado ✓"
                                      : "Confirmar"}
                                  </span>
                                </button>
                              )}

                              {!isOrderPaid && (
                                <>
                                  <button
                                    type="button"
                                    onClick={() => setSelectedOrderForRemarketing(order.order_number)}
                                    className={`px-2 py-1.5 rounded-xl font-bold text-[11px] sm:text-xs inline-flex items-center gap-1 transition-all cursor-pointer shrink-0 border ${
                                      rmkTarget && !rmkTarget.canSendManual
                                        ? "bg-slate-800/80 hover:bg-slate-700 text-slate-300 border-slate-700"
                                        : "bg-indigo-500/20 hover:bg-indigo-500/30 active:scale-95 text-indigo-300 border-indigo-500/40"
                                    }`}
                                    title={
                                      rmkTarget
                                        ? `${rmkTarget.primaryStatusBadge.label} — ${rmkTarget.primaryStatusBadge.explanation}`
                                        : "Recuperar venda via WhatsApp (Instância Comercial X-Point) com travas anti-loop"
                                    }
                                  >
                                    <MessageCircle className="w-3.5 h-3.5 text-emerald-400" />
                                    <span>
                                      {rmkTarget?.alreadyPaidInOtherOrder
                                        ? `Pago (#${rmkTarget.alreadyPaidInOtherOrder.orderNumber.slice(-4)})`
                                        : rmkTarget?.supersededByNewerOrder
                                        ? "Duplicado"
                                        : "Recuperar"}
                                    </span>
                                  </button>

                                  <button
                                    type="button"
                                    onClick={() => handleOpenEditOrder(order, "payment_proposal")}
                                    className="px-2 py-1.5 rounded-xl bg-amber-500/15 hover:bg-amber-500/25 active:scale-95 text-amber-300 border border-amber-500/35 font-bold text-[11px] sm:text-xs inline-flex items-center gap-1 transition-all cursor-pointer shrink-0"
                                    title="Editar itens, adicionar valores extras e gerar nova condição de pagamento"
                                  >
                                    <Plus className="w-3.5 h-3.5" />
                                    <span>Cobrança</span>
                                  </button>
                                </>
                              )}
                            </div>

                            <div className="flex items-center gap-1 shrink-0">
                              <button
                                type="button"
                                onClick={() => handleShareOrderNative(order)}
                                className="p-1.5 rounded-xl bg-cyan-500/15 hover:bg-cyan-500/25 active:scale-95 text-cyan-300 border border-cyan-500/35 transition-all cursor-pointer"
                                title="Compartilhar resumo do pedido (WhatsApp, E-mail, Impressão)"
                              >
                                <Share2 className="w-3.5 h-3.5" />
                              </button>

                              <button
                                type="button"
                                onClick={() => handleOpenEditOrder(order, "all")}
                                className="p-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 active:scale-95 text-slate-300 border border-slate-700 transition-all cursor-pointer"
                                title="Editar dados deste pedido"
                              >
                                <Edit2 className="w-3.5 h-3.5" />
                              </button>

                              <button
                                type="button"
                                onClick={() => setDeletingOrder(order)}
                                className="p-1.5 rounded-xl bg-rose-500/15 hover:bg-rose-500/25 active:scale-95 text-rose-400 border border-rose-500/30 transition-all cursor-pointer"
                                title="Excluir este pedido permanentemente"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </div>
                        </div>
                      ) : (
                        /* ======================================================== */
                        /* MODO: VISÃO DETALHADA COMPLETA (AO CLICAR EM DETALHES)  */
                        /* ======================================================== */
                        <>
                          {/* Topo do Card: Cliente em Destaque + Valor Total + Botão Recolher Rápido + Ações Simétricas Mobile */}
                          <div className="flex flex-col gap-3 pb-3.5 border-b border-slate-800/80">
                            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-2.5 sm:gap-3">
                              {/* ESQUERDA: Avatar + Nome do Cliente + WhatsApp + Botão Recolher (no Mobile) */}
                              <div className="flex items-start sm:items-center justify-between gap-2 min-w-0">
                                <div className="flex items-center gap-2.5 sm:gap-3 min-w-0 flex-1">
                                  <div className="w-10 h-10 sm:w-11 sm:h-11 rounded-2xl bg-indigo-500/15 border border-indigo-500/30 text-indigo-300 flex items-center justify-center shrink-0 font-black text-sm sm:text-base shadow-inner">
                                    {(order.customer_name || "C").trim().charAt(0).toUpperCase()}
                                  </div>
                                  <div className="min-w-0 flex-1 space-y-0.5">
                                    <div className="flex items-center gap-1.5 sm:gap-2 flex-wrap">
                                      <h3 className="font-black text-white text-base sm:text-2xl tracking-tight leading-tight">
                                        {order.customer_name || "Cliente não informado"}
                                      </h3>
                                      {waHref && (
                                        <a
                                          href={waHref}
                                          target="_blank"
                                          rel="noopener noreferrer"
                                          className="px-2 py-0.5 sm:px-2.5 sm:py-1 rounded-xl bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-300 border border-emerald-500/30 text-[10px] sm:text-[11px] font-bold inline-flex items-center gap-1 transition-colors shrink-0"
                                        >
                                          <MessageCircle className="w-3 h-3 sm:w-3.5 sm:h-3.5" />
                                          <span>WhatsApp</span>
                                        </a>
                                      )}
                                    </div>
                                    <p className="text-[11px] sm:text-sm text-slate-300 font-mono flex items-center flex-wrap gap-1.5">
                                      <span className="font-semibold text-slate-200">{order.customer_document || "—"}</span>
                                      {addr?.city && (
                                        <span className="text-slate-400 font-sans font-medium">
                                          • {addr.city}/{addr.state || "SP"}
                                        </span>
                                      )}
                                    </p>
                                  </div>
                                </div>

                                {/* Botão Recolher Rápido no Topo Direito (Mobile) */}
                                {ordersViewMode === "simplified" && (
                                  <button
                                    type="button"
                                    onClick={() => toggleOrderExpanded(order.$id)}
                                    className="sm:hidden px-2.5 py-1.5 rounded-xl bg-slate-800/90 hover:bg-slate-700 active:scale-95 text-slate-200 border border-slate-700 font-bold text-[10px] flex items-center gap-1 transition-all cursor-pointer shrink-0"
                                    title="Recolher para lista simplificada"
                                  >
                                    <ChevronUp className="w-3.5 h-3.5 text-indigo-400" />
                                    <span>Recolher</span>
                                  </button>
                                )}
                              </div>

                              {/* DIREITA: Resumo Executivo Compacto (Nº Pedido, Status, Valor Total, Data e Frete) */}
                              <div className="flex flex-col lg:items-end gap-1.5 p-2.5 sm:p-0 rounded-xl sm:rounded-none bg-slate-950/75 sm:bg-transparent border border-slate-800/80 sm:border-0">
                                <div className="flex items-center justify-between lg:justify-end gap-2 w-full">
                                  <div className="flex flex-wrap items-center gap-1.5 sm:gap-2 min-w-0">
                                    <span className="font-extrabold text-white text-xs sm:text-lg font-mono tracking-tight">
                                      {order.order_number}
                                    </span>
                                    <span
                                      className={`px-2 py-0.5 sm:px-2.5 sm:py-1 rounded-full text-[10px] sm:text-[11px] font-bold border flex items-center gap-1 ${statusInfo.color}`}
                                    >
                                      <StatusIcon className="w-3 h-3 sm:w-3.5 sm:h-3.5 shrink-0" />
                                      <span>{statusInfo.label}</span>
                                    </span>
                                  </div>

                                  {/* Valor Total Sempre Visível no Topo da Visão Detalhada */}
                                  <div className="text-right shrink-0">
                                    <p
                                      className={`font-black font-mono text-sm sm:text-lg leading-none ${
                                        isOrderPaid
                                          ? "text-emerald-400"
                                          : isPaymentFailedOrCancelled
                                          ? "text-rose-400"
                                          : "text-amber-300"
                                      }`}
                                    >
                                      {formatBRL(order.total_cents)}
                                    </p>
                                    <span className="text-[9px] font-bold uppercase tracking-wider text-slate-400">
                                      {payMethod === "credit_card" ? "Cartão até 10x" : "Pix à Vista"}
                                    </span>
                                  </div>
                                </div>

                                <div className="flex flex-wrap items-center justify-between lg:justify-end gap-x-2 gap-y-1 text-[11px] sm:text-xs text-slate-400 font-mono w-full">
                                  <span>
                                    {new Date(order.$createdAt).toLocaleString("pt-BR", {
                                      day: "2-digit",
                                      month: "2-digit",
                                      year: "numeric",
                                      hour: "2-digit",
                                      minute: "2-digit",
                                    })}
                                  </span>
                                  <span className="hidden sm:inline">•</span>
                                  <span className="text-cyan-400 font-sans font-semibold truncate max-w-[230px] sm:max-w-none">
                                    {shipping.name}{" "}
                                    {order.shipping_cents > 0 ? `(${formatBRL(order.shipping_cents)})` : "(Isento)"}
                                  </span>
                                </div>

                                {(orderHasAnyDeviation || hasExecOrder || !isOrderPaid) && (
                                  <div className="flex flex-wrap items-center lg:justify-end gap-1.5 pt-0.5 w-full">
                                    {!isOrderPaid && (
                                      <span
                                        className={`px-2 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wider border flex items-center gap-1 ${
                                          isPaymentFailedOrCancelled
                                            ? "bg-rose-500/20 text-rose-300 border-rose-500/50"
                                            : "bg-amber-500/20 text-amber-300 border-amber-500/50"
                                        }`}
                                      >
                                        <AlertCircle className="w-3 h-3 shrink-0" />
                                        <span>{isPaymentFailedOrCancelled ? "NÃO PAGO / FALHA" : "AGUARDANDO PAGTO"}</span>
                                      </span>
                                    )}

                                    {hasExecOrder && (
                                      <span className="px-2 py-0.5 rounded-full text-[10px] font-extrabold bg-indigo-500/20 text-indigo-300 border border-indigo-400/50 flex items-center gap-1">
                                        <ClipboardCheck className="w-3 h-3 text-indigo-300 shrink-0" />
                                        <span>
                                          O.S. Técnica ({addr?.executionOrder?.attachments?.length || 0} mídia/s)
                                        </span>
                                      </span>
                                    )}

                                    {orderHasAnyDeviation && (
                                      <span className="px-2.5 py-0.5 rounded-full text-[10px] font-black bg-amber-500/20 text-amber-300 border border-amber-400 flex items-center gap-1 animate-pulse">
                                        <AlertTriangle className="w-3 h-3 text-amber-300 shrink-0" />
                                        <span>ATENÇÃO: FORA DO PADRÃO / OBSERVAÇÃO</span>
                                      </span>
                                    )}
                                  </div>
                                )}
                              </div>
                            </div>

                            {/* Barra de Botões de Ação da Visão Detalhada (Grid 2x2 Simétrico no Mobile + Flex no Desktop) */}
                            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-2 pt-2 border-t border-slate-800/60">
                              <div className="grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-2 w-full lg:w-auto">
                                {ordersViewMode === "simplified" && (
                                  <button
                                    type="button"
                                    onClick={() => toggleOrderExpanded(order.$id)}
                                    className="hidden sm:inline-flex px-3 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 active:scale-95 text-slate-300 hover:text-white border border-slate-700 font-bold text-xs items-center gap-1.5 transition-all cursor-pointer shrink-0"
                                    title="Recolher para lista simplificada em uma linha"
                                  >
                                    <ChevronUp className="w-3.5 h-3.5" />
                                    <span>Recolher Detalhes</span>
                                  </button>
                                )}

                                <button
                                  type="button"
                                  onClick={() => setPrintingProductionOrder(order)}
                                  className="px-2.5 py-2 sm:px-3.5 sm:py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 active:scale-95 text-white font-black text-[11px] sm:text-xs flex items-center justify-center sm:justify-start gap-1.5 shadow-md shadow-emerald-600/25 transition-all shrink-0 cursor-pointer"
                                  title="Imprimir Ordem de Produção sem valor monetário, com opção de escrever orientações e checklist completo para marcar à caneta"
                                >
                                  <Printer className="w-3.5 h-3.5 shrink-0" />
                                  <span className="truncate sm:hidden">Ordem Produção</span>
                                  <span className="hidden sm:inline">Imprimir Ordem de Produção (S/ Preços)</span>
                                </button>

                                <button
                                  type="button"
                                  onClick={() => setCorreiosLabelOrder(order)}
                                  className="px-2.5 py-2 sm:px-3.5 sm:py-2 rounded-xl bg-amber-400 hover:bg-amber-300 active:scale-95 text-slate-950 font-black text-[11px] sm:text-xs flex items-center justify-center sm:justify-start gap-1.5 shadow-md shadow-amber-400/20 transition-all shrink-0 cursor-pointer"
                                  title="Lançar Pré-Postagem na API Oficial dos Correios (CWS) usando seu Contrato 9912722993 e Imprimir Etiqueta"
                                >
                                  <Truck className="w-3.5 h-3.5 shrink-0" />
                                  <span className="truncate sm:hidden">Etiqueta Correios</span>
                                  <span className="hidden sm:inline">Etiqueta Correios (API / Imprimir)</span>
                                </button>

                                <button
                                  type="button"
                                  onClick={() => setSelectedOrder(order)}
                                  className="px-2.5 py-2 sm:px-4 sm:py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 active:scale-95 text-white font-bold text-[11px] sm:text-xs flex items-center justify-center sm:justify-start gap-1.5 shadow-md shadow-indigo-600/25 transition-all shrink-0 cursor-pointer"
                                >
                                  <Eye className="w-3.5 h-3.5 shrink-0" />
                                  <span className="truncate sm:hidden">Ficha CNC / Pedido</span>
                                  <span className="hidden sm:inline">Ver Pedido Completo & Ficha CNC</span>
                                </button>

                                <button
                                  type="button"
                                  onClick={() => handleOpenEditOrder(order, "execution")}
                                  className="px-2.5 py-2 sm:px-3 sm:py-2 rounded-xl bg-emerald-500/15 hover:bg-emerald-500/25 active:scale-95 text-emerald-300 border border-emerald-500/40 font-extrabold text-[11px] sm:text-xs flex items-center justify-center sm:justify-start gap-1.5 transition-all shrink-0 cursor-pointer"
                                  title="Abrir Editor Rico da Ordem de Execução para anexar fotos, vídeos e dados técnicos"
                                >
                                  <Camera className="w-3.5 h-3.5 shrink-0" />
                                  <span className="truncate sm:hidden">Fotos & O.S.</span>
                                  <span className="hidden sm:inline">Ordem de Execução (Fotos & Vídeos)</span>
                                </button>

                                {isOrderPaid && (
                                  <button
                                    type="button"
                                    disabled={sendingPaidConfirmOrderId === order.$id}
                                    onClick={() =>
                                      handleSendPaidConfirmationToCustomer(
                                        order,
                                        Boolean(addr?.customerPaidConfirmationSentAt)
                                      )
                                    }
                                    className={`col-span-2 sm:col-span-1 px-3 py-2 rounded-xl font-black text-[11px] sm:text-xs flex items-center justify-center gap-1.5 transition-all shrink-0 cursor-pointer border ${
                                      addr?.customerPaidConfirmationSentAt
                                        ? "bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-300 border-emerald-500/40"
                                        : "bg-cyan-600 hover:bg-cyan-500 active:scale-95 text-white border-cyan-400 shadow-md shadow-cyan-600/25"
                                    }`}
                                    title={
                                      addr?.customerPaidConfirmationSentAt
                                        ? `Confirmação já enviada via Comercial X-Point em ${new Date(
                                            addr.customerPaidConfirmationSentAt
                                          ).toLocaleString("pt-BR")}. Clique se desejar reenviar.`
                                        : "Disparar confirmação de pedido pago e conferência de dados para o WhatsApp do cliente via Comercial X-Point"
                                    }
                                  >
                                    <MessageCircle className="w-3.5 h-3.5 shrink-0" />
                                    <span>
                                      {sendingPaidConfirmOrderId === order.$id
                                        ? "Enviando Confirmação..."
                                        : addr?.customerPaidConfirmationSentAt
                                        ? "Confirmação WhatsApp Enviada ✓ (Reenviar)"
                                        : "Enviar Confirmação do Pedido (Comercial X-Point)"}
                                    </span>
                                  </button>
                                )}

                                {!isOrderPaid && (
                                  <>
                                    <button
                                      type="button"
                                      onClick={() => setSelectedOrderForRemarketing(order.order_number)}
                                      className={`col-span-2 sm:col-span-1 px-3 py-2 rounded-xl font-black text-[11px] sm:text-xs flex items-center justify-center gap-1.5 transition-all shrink-0 cursor-pointer border ${
                                        rmkTarget && !rmkTarget.canSendManual
                                          ? "bg-slate-800 hover:bg-slate-700 text-slate-300 border-slate-700"
                                          : "bg-indigo-600 hover:bg-indigo-500 active:scale-95 text-white border-indigo-400 shadow-md shadow-indigo-600/25"
                                      }`}
                                      title="Abrir Central de Recuperação Comercial & Auditoria Anti-Loop (Instância Comercial X-Point)"
                                    >
                                      <MessageCircle className="w-3.5 h-3.5 shrink-0 text-emerald-300" />
                                      <span>
                                        {rmkTarget?.alreadyPaidInOtherOrder
                                          ? `🛡️ Já Pago no #${rmkTarget.alreadyPaidInOtherOrder.orderNumber}`
                                          : rmkTarget?.supersededByNewerOrder
                                          ? `🛡️ Duplicado (#${rmkTarget.supersededByNewerOrder.orderNumber})`
                                          : "Recuperar Venda (Comercial X-Point)"}
                                      </span>
                                    </button>

                                    <button
                                      type="button"
                                      onClick={() => handleOpenEditOrder(order, "payment_proposal")}
                                      className="col-span-2 sm:col-span-1 px-3 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 active:scale-95 text-slate-950 font-black text-[11px] sm:text-xs flex items-center justify-center gap-1.5 shadow-md shadow-amber-500/25 transition-all shrink-0 cursor-pointer"
                                      title="Editar itens, adicionar valores extras com descrição específica e gerar nova condição de pagamento para enviar ao cliente"
                                    >
                                      <Plus className="w-3.5 h-3.5 shrink-0" />
                                      <span>Editar Itens / + Valor Adicional & Nova Cobrança</span>
                                    </button>
                                  </>
                                )}
                              </div>

                              {/* Barra de Gestão em 1 Única Linha no Mobile (Status + Compartilhar + Editar + Excluir) */}
                              <div className="flex items-center gap-1.5 sm:gap-2 w-full lg:w-auto">
                                {/* Seletor rápido de Status */}
                                <select
                                  id={`order-status-detailed-${order.$id}`}
                                  name={`orderStatus-${order.$id}`}
                                  aria-label={`Mudar status do pedido ${order.order_number}`}
                                  value={order.status}
                                  onChange={(e) => handleUpdateOrderStatus(order.$id, e.target.value)}
                                  className="flex-1 min-w-0 sm:flex-initial bg-slate-950 border border-slate-800 text-[11px] sm:text-xs rounded-xl px-2.5 py-2 text-slate-200 font-semibold focus:outline-none focus:border-indigo-500 cursor-pointer"
                                >
                                  {Object.entries(STATUS_CONFIG).map(([k, cfg]) => (
                                    <option key={k} value={k}>
                                      Mudar: {cfg.label}
                                    </option>
                                  ))}
                                </select>

                                {/* Botão Compartilhar Resumo Nativo PWA */}
                                <button
                                  type="button"
                                  onClick={() => handleShareOrderNative(order)}
                                  className="px-2.5 py-2 rounded-xl bg-indigo-500/15 hover:bg-indigo-500/25 active:scale-95 text-indigo-300 border border-indigo-500/30 font-bold text-xs flex items-center justify-center gap-1.5 transition-all shrink-0 cursor-pointer"
                                  title="Compartilhar resumo do pedido via WhatsApp / Apps nativos"
                                >
                                  <Share2 className="w-3.5 h-3.5" />
                                  <span className="hidden xl:inline">Compartilhar</span>
                                </button>

                                {/* Botão Editar Pedido */}
                                <button
                                  type="button"
                                  onClick={() => handleOpenEditOrder(order, "all")}
                                  className="px-2.5 py-2 sm:px-3 sm:py-2 rounded-xl bg-amber-500/15 hover:bg-amber-500/25 active:scale-95 text-amber-300 border border-amber-500/30 font-bold text-[11px] sm:text-xs flex items-center justify-center gap-1.5 transition-all shrink-0 cursor-pointer"
                                  title="Editar dados, itens, equipamentos ou observações deste pedido"
                                >
                                  <Edit2 className="w-3.5 h-3.5" />
                                  <span>Editar</span>
                                </button>

                                {/* Botão Excluir Pedido */}
                                <button
                                  type="button"
                                  onClick={() => setDeletingOrder(order)}
                                  className="px-2.5 py-2 sm:px-3 sm:py-2 rounded-xl bg-rose-500/15 hover:bg-rose-500/25 active:scale-95 text-rose-400 border border-rose-500/30 font-bold text-[11px] sm:text-xs flex items-center justify-center gap-1.5 transition-all shrink-0 cursor-pointer"
                                  title="Excluir este pedido permanentemente"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                  <span className="hidden sm:inline">Excluir</span>
                                </button>
                              </div>
                            </div>
                          </div>

                          {/* Faixa de Cobrança, Edição de Adicionais & Recuperação Mercado Pago (Visível nos Detalhes) */}
                          {!isOrderPaid && (
                            <div
                              className={`p-3.5 rounded-2xl border-2 text-xs flex flex-col xl:flex-row xl:items-center justify-between gap-3 transition-all ${
                                isPaymentFailedOrCancelled
                                  ? "bg-rose-950/35 border-rose-500/50 text-rose-100"
                                  : "bg-amber-950/30 border-amber-500/50 text-amber-100"
                              }`}
                            >
                              <div className="space-y-1 min-w-0">
                                <div className="flex items-center gap-2 flex-wrap">
                                  <span
                                    className={`text-[10px] font-black uppercase tracking-wider px-2.5 py-0.5 rounded-md border flex items-center gap-1 ${
                                      isPaymentFailedOrCancelled
                                        ? "bg-rose-500/25 text-rose-200 border-rose-400/50"
                                        : "bg-amber-500/25 text-amber-200 border-amber-400/50"
                                    }`}
                                  >
                                    <Clock className="w-3 h-3" />
                                    <span>
                                      {isPaymentFailedOrCancelled
                                        ? "Cobrança com Falha / Expirada"
                                        : "Pedido Aguardando Pagamento"}
                                    </span>
                                  </span>
                                  <span className="text-[10px] font-black uppercase tracking-wider px-2 py-0.5 rounded-md bg-blue-500/20 text-blue-300 border border-blue-500/30">
                                    Mercado Pago • {payMethod === "credit_card" ? "Cartão até 10x" : "Pix à Vista"}
                                  </span>
                                  <strong className="font-extrabold text-white text-xs sm:text-sm">
                                    {order.gateway_diagnosis?.label || "Aguardando Confirmação de Pagamento"}
                                  </strong>
                                  {order.payment?.gateway_payment_id && (
                                    <span className="text-[10px] font-mono text-slate-300 bg-slate-900/70 px-1.5 py-0.5 rounded border border-slate-700">
                                      ID #{order.payment.gateway_payment_id}
                                    </span>
                                  )}
                                  {order.payment?.expires_at && (
                                    <span className="text-[10px] font-mono text-slate-300">
                                      • Expira: {new Date(order.payment.expires_at).toLocaleString("pt-BR")}
                                    </span>
                                  )}
                                </div>
                                <p className="text-[11px] text-slate-200 leading-snug">
                                  {order.gateway_diagnosis?.description ||
                                    "Você pode editar os itens, incluir valores adicionais com descrição específica, gerar um novo Pix/Link de Cartão e enviar ao cliente."}
                                </p>
                              </div>

                              <div className="grid grid-cols-2 sm:flex sm:items-center gap-1.5 sm:flex-wrap shrink-0">
                                <button
                                  type="button"
                                  onClick={() => handleOpenEditOrder(order, "payment_proposal")}
                                  className="col-span-2 sm:col-span-1 px-3 py-2 sm:py-1.5 rounded-xl bg-amber-500/25 hover:bg-amber-500/35 active:scale-95 text-amber-200 border border-amber-400/60 font-extrabold text-[11px] flex items-center justify-center gap-1.5 cursor-pointer shadow-sm"
                                  title="Editar itens do pedido, adicionar valores extras com descrição específica e gerar nova condição de pagamento"
                                >
                                  <Plus className="w-3.5 h-3.5 shrink-0" />
                                  <span>Editar Itens / + Valor Adicional</span>
                                </button>

                                <button
                                  type="button"
                                  disabled={Boolean(paymentActionOrderId)}
                                  onClick={() => handleOrderPaymentAction(order, "regenerate_pix")}
                                  className="px-2.5 py-2 sm:py-1.5 rounded-xl bg-emerald-500/20 hover:bg-emerald-500/30 text-emerald-300 border border-emerald-500/40 font-bold text-[11px] flex items-center justify-center gap-1 cursor-pointer disabled:opacity-50"
                                  title="Gerar novo QR Code Pix válido por 24h no Mercado Pago"
                                >
                                  <Zap className="w-3 h-3 shrink-0" />
                                  <span>
                                    {paymentActionOrderId === `${order.$id}:regenerate_pix`
                                      ? "Gerando..."
                                      : "Novo Pix (24h)"}
                                  </span>
                                </button>

                                <button
                                  type="button"
                                  disabled={Boolean(paymentActionOrderId)}
                                  onClick={() => handleOrderPaymentAction(order, "regenerate_card")}
                                  className="px-2.5 py-2 sm:py-1.5 rounded-xl bg-blue-500/20 hover:bg-blue-500/30 text-blue-300 border border-blue-500/40 font-bold text-[11px] flex items-center justify-center gap-1 cursor-pointer disabled:opacity-50"
                                  title="Gerar novo Link Checkout Pro de Cartão válido por 72h"
                                >
                                  <CreditCard className="w-3 h-3 shrink-0" />
                                  <span>
                                    {paymentActionOrderId === `${order.$id}:regenerate_card`
                                      ? "Gerando..."
                                      : "Novo Cartão (72h)"}
                                  </span>
                                </button>

                                {waHref && (
                                  <a
                                    href={waHref}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="px-2.5 py-2 sm:py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-extrabold text-[11px] flex items-center justify-center gap-1 cursor-pointer shadow-sm"
                                    title="Abrir WhatsApp do cliente com o resumo completo dos itens, valores adicionais e link de pagamento"
                                  >
                                    <MessageCircle className="w-3.5 h-3.5 shrink-0" />
                                    <span className="truncate">Enviar WhatsApp</span>
                                  </a>
                                )}

                                <button
                                  type="button"
                                  disabled={sendingWaOrderId === order.$id}
                                  onClick={() => handleSendPaymentToCustomerWhatsAppApi(order)}
                                  className="px-2.5 py-2 sm:py-1.5 rounded-xl bg-teal-500/20 hover:bg-teal-500/30 text-teal-200 border border-teal-500/40 font-bold text-[11px] flex items-center justify-center gap-1 cursor-pointer disabled:opacity-50"
                                  title="Disparar cobrança automaticamente pelo WhatsApp da Loja (API FoodNext)"
                                >
                                  <Share2 className="w-3 h-3 shrink-0" />
                                  <span className="truncate">
                                    {sendingWaOrderId === order.$id ? "Enviando..." : "Disparar Zap API"}
                                  </span>
                                </button>

                                <button
                                  type="button"
                                  onClick={() => handleCopyCustomerPaymentLink(order)}
                                  className="px-2.5 py-2 sm:py-1.5 rounded-xl bg-indigo-500/20 hover:bg-indigo-500/30 text-indigo-200 border border-indigo-500/40 font-bold text-[11px] flex items-center justify-center gap-1 cursor-pointer"
                                  title="Copiar link da página de pagamento (Pix + Cartão) para enviar ao cliente"
                                >
                                  <Copy className="w-3 h-3 shrink-0" />
                                  <span className="truncate">
                                    {copiedPaymentLinkOrderId === order.$id ? "Link Copiado!" : "Copiar Link Pagto"}
                                  </span>
                                </button>

                                <button
                                  type="button"
                                  disabled={Boolean(paymentActionOrderId)}
                                  onClick={() => handleOrderPaymentAction(order, "sync")}
                                  className="px-2.5 py-2 sm:py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 font-bold text-[11px] flex items-center justify-center gap-1 cursor-pointer disabled:opacity-50"
                                  title="Consultar status ao vivo na API do Mercado Pago"
                                >
                                  <RefreshCw
                                    className={`w-3 h-3 shrink-0 ${
                                      paymentActionOrderId === `${order.$id}:sync` ? "animate-spin" : ""
                                    }`}
                                  />
                                  <span>Sincronizar MP</span>
                                </button>
                              </div>
                            </div>
                          )}

                          {/* Navegação Rápida de Seções no Mobile (Pular direto para Itens/CNC, Endereço ou Pagto sem rolar) */}
                          <div className="lg:hidden grid grid-cols-4 gap-1 p-1 rounded-xl bg-slate-950/90 border border-slate-800/90">
                            {(
                              [
                                { id: "all", label: "Tudo", icon: Layers },
                                { id: "items", label: `3. Itens (${order.items?.length || 0})`, icon: Package },
                                { id: "address", label: "1. Cliente", icon: MapPin },
                                { id: "payment", label: "2. Pagto", icon: Truck },
                              ] as const
                            ).map((sec) => {
                              const activeSec = getMobileDetailSection(order.$id);
                              const isSecActive = activeSec === sec.id;
                              const SecIcon = sec.icon;
                              return (
                                <button
                                  key={sec.id}
                                  type="button"
                                  onClick={() => setMobileDetailSection(order.$id, sec.id)}
                                  className={`py-1.5 px-1.5 rounded-lg text-[10px] font-extrabold flex items-center justify-center gap-1 transition-all cursor-pointer truncate ${
                                    isSecActive
                                      ? "bg-indigo-600 text-white shadow-sm shadow-indigo-600/30"
                                      : "text-slate-400 hover:text-slate-200 hover:bg-slate-900"
                                  }`}
                                >
                                  <SecIcon className="w-3 h-3 shrink-0" />
                                  <span className="truncate">{sec.label}</span>
                                </button>
                              );
                            })}
                          </div>

                      {/* Painel de Conferência em 3 Colunas: (1) Cliente & Endereço [3 cols], (2) Entrega & Pagamento [3 cols], (3) Detalhes na Escolha & Alertas [6 cols] */}
                      <div className="grid grid-cols-1 lg:grid-cols-12 gap-3.5 text-xs">
                        {/* 1-) CLIENTE & ENDEREÇO DE ENTREGA */}
                        <div
                          className={`lg:col-span-3 bg-slate-950/80 border border-slate-800/80 rounded-2xl p-3.5 space-y-2.5 flex-col justify-between ${
                            getMobileDetailSection(order.$id) === "all" ||
                            getMobileDetailSection(order.$id) === "address"
                              ? "flex"
                              : "hidden lg:flex"
                          }`}
                        >
                          <div className="space-y-2">
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-[10px] font-black uppercase tracking-wider text-indigo-400 flex items-center gap-1.5">
                                <MapPin className="w-3.5 h-3.5 shrink-0" />
                                <span>1. Cliente & Endereço</span>
                              </span>
                              {addr?.street && (
                                <button
                                  type="button"
                                  onClick={() => handleCopyAddress(order.$id, addr, order.customer_name)}
                                  className="text-[10px] font-bold px-2 py-0.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 flex items-center gap-1 transition-colors cursor-pointer shrink-0"
                                  title="Copiar endereço completo para etiqueta de envio"
                                >
                                  <Copy className="w-3 h-3" />
                                  <span>{copiedAddressId === order.$id ? "Copiado!" : "Copiar"}</span>
                                </button>
                              )}
                            </div>

                            <div className="space-y-0.5 text-slate-300 border-b border-slate-800/70 pb-2">
                              <p className="font-bold text-white text-xs sm:text-sm">{order.customer_name}</p>
                              <p className="text-[11px] text-slate-400 font-mono">
                                CPF/CNPJ: <strong className="text-slate-200">{order.customer_document || "—"}</strong>
                              </p>
                              <p className="text-[11px] text-slate-400 truncate">
                                E-mail: <span className="text-slate-300">{order.customer_email || "—"}</span>
                              </p>
                              <div className="flex items-center justify-between gap-2 pt-0.5">
                                <span className="text-[11px] text-slate-400">
                                  WhatsApp: <strong className="text-slate-200">{order.customer_whatsapp || "—"}</strong>
                                </span>
                                {waHref && (
                                  <a
                                    href={waHref}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="text-[10px] font-bold text-emerald-400 hover:text-emerald-300 flex items-center gap-1"
                                  >
                                    <MessageCircle className="w-3 h-3" />
                                    <span>Chamar</span>
                                  </a>
                                )}
                              </div>
                            </div>

                            {/* Endereço de Entrega */}
                            {addr && addr.street ? (
                              <div className="space-y-0.5 text-[11px] text-slate-300">
                                <p className="font-bold text-white">
                                  {addr.street}, nº {addr.number || "S/N"}
                                  {addr.complement ? ` • ${addr.complement}` : ""}
                                </p>
                                <p className="text-slate-400">
                                  Bairro: <strong className="text-slate-200">{addr.neighborhood || "—"}</strong>
                                </p>
                                <p className="text-slate-400">
                                  Cidade/UF:{" "}
                                  <strong className="text-cyan-300">
                                    {addr.city}/{addr.state || "SP"}
                                  </strong>{" "}
                                  • CEP: <strong className="font-mono text-white">{addr.cep}</strong>
                                </p>
                              </div>
                            ) : (
                              <p className="text-[11px] text-slate-500 italic">
                                Endereço não registrado neste pedido.
                              </p>
                            )}
                          </div>
                        </div>

                        {/* 2-) MÉTODO DE ENTREGA & CONFERÊNCIA DE PAGAMENTO */}
                        <div
                          className={`lg:col-span-3 bg-slate-950/80 border border-slate-800/80 rounded-2xl p-3.5 space-y-2.5 flex-col justify-between ${
                            getMobileDetailSection(order.$id) === "all" ||
                            getMobileDetailSection(order.$id) === "payment"
                              ? "flex"
                              : "hidden lg:flex"
                          }`}
                        >
                          <div className="space-y-2">
                            <span className="text-[10px] font-black uppercase tracking-wider text-cyan-400 flex items-center gap-1.5">
                              <Truck className="w-3.5 h-3.5 shrink-0" />
                              <span>2. Entrega & Pagamento</span>
                            </span>

                            {/* Box Método de Envio */}
                            <div className="p-2.5 rounded-xl bg-slate-900/90 border border-slate-800 space-y-2">
                              <div className="space-y-1">
                                <div className="flex items-center justify-between gap-2">
                                  <span className="text-[10px] uppercase font-bold text-slate-400">Modalidade de Frete:</span>
                                  <span className="text-[11px] font-extrabold text-cyan-300">
                                    {order.shipping_cents > 0 ? formatBRL(order.shipping_cents) : "Grátis / Isento"}
                                  </span>
                                </div>
                                <p className="font-bold text-white text-xs">{shipping.name}</p>
                                <p className="text-[10px] text-slate-400">
                                  {shipping.carrier ? `Transportadora: ${shipping.carrier}` : ""}
                                  {shipping.deliveryDaysMin && shipping.deliveryDaysMax
                                    ? ` • Prazo: ${shipping.deliveryDaysMin} a ${shipping.deliveryDaysMax} dias úteis`
                                    : ""}
                                </p>
                              </div>

                              {(addr as any)?.correiosShipment?.mode === "cws_live" &&
                                (addr as any)?.correiosShipment?.volumes?.some((v: any) => v.trackingCode && v.prepostagemId) && (
                                <div className="pt-1.5 border-t border-slate-800 space-y-1">
                                  <div className="flex items-center justify-between text-[10px]">
                                    <span className="font-black uppercase text-emerald-300">
                                      Registrada nos Correios CWS {(addr as any).correiosShipment.contractNumber}:
                                    </span>
                                    <span className="text-emerald-400 font-bold">
                                      {(addr as any).correiosShipment.volumes.length} vol(s)
                                    </span>
                                  </div>
                                  <div className="flex flex-wrap gap-1">
                                    {(addr as any).correiosShipment.volumes
                                      .filter((v: any) => v.trackingCode && v.prepostagemId)
                                      .map((v: any, vi: number) => (
                                        <span
                                          key={vi}
                                          className="px-2 py-0.5 rounded bg-slate-950 border border-emerald-500/40 text-emerald-300 font-mono text-[10px] font-bold"
                                        >
                                          {v.trackingCode}
                                        </span>
                                      ))}
                                  </div>
                                </div>
                              )}

                              {(addr as any)?.correiosShipment &&
                                !((addr as any)?.correiosShipment?.mode === "cws_live" &&
                                  (addr as any)?.correiosShipment?.volumes?.some((v: any) => v.trackingCode && v.prepostagemId)) && (
                                <div className="pt-1.5 border-t border-amber-500/30 text-[10px] font-bold text-amber-300">
                                  ⚠ Etiqueta local simplificada — ainda não lançada no Painel dos Correios (CWS).
                                </div>
                              )}

                              <button
                                type="button"
                                onClick={() => setCorreiosLabelOrder(order)}
                                className="w-full py-2 px-3 rounded-xl bg-amber-400/20 hover:bg-amber-400/30 active:scale-95 text-amber-300 border border-amber-400/50 font-black text-[11px] flex items-center justify-center gap-1.5 transition-all cursor-pointer"
                              >
                                <Printer className="w-3.5 h-3.5" />
                                <span>
                                  {(addr as any)?.correiosShipment?.mode === "cws_live" &&
                                  (addr as any)?.correiosShipment?.volumes?.some((v: any) => v.trackingCode && v.prepostagemId)
                                    ? "Ver Pré-Postagem CWS / Reimprimir"
                                    : (addr as any)?.correiosShipment
                                    ? "Lançar na API Correios (Substituir Rascunho)"
                                    : "Lançar na API Correios & Gerar Etiqueta"}
                                </span>
                              </button>
                            </div>

                            {/* Box Demonstrativo Financeiro em Ordem (01, 02, 03, 04...) */}
                            <div
                              className={`p-3 rounded-xl border space-y-1.5 text-[11px] ${
                                isOrderPaid
                                  ? "bg-emerald-950/25 border-emerald-500/40"
                                  : isPaymentFailedOrCancelled
                                  ? "bg-rose-950/25 border-rose-500/40"
                                  : "bg-amber-950/25 border-amber-500/40"
                              }`}
                            >
                              <div className="flex items-center justify-between border-b border-slate-800/80 pb-1">
                                <span className="text-[10px] font-black uppercase tracking-wider text-amber-300">
                                  🧾 Composição do Valor (Em Ordem):
                                </span>
                                <span className="text-[9px] font-bold px-1.5 py-0.5 rounded bg-slate-900 border border-slate-700 text-slate-300 uppercase">
                                  {payMethod === "credit_card" ? "Tabela Cartão" : "Tabela PIX"}
                                </span>
                              </div>

                              <div className="space-y-1 pt-0.5">
                                {orderFinancialBreakdown.lines
                                  .filter((ln) => !ln.isCardDiff)
                                  .map((ln) => (
                                    <div key={ln.stepNumber} className="flex items-start justify-between gap-2">
                                      <span
                                        className={`leading-snug ${
                                          ln.isDiscount
                                            ? "text-emerald-400 font-semibold"
                                            : ln.isShipping
                                            ? "text-cyan-300 font-semibold"
                                            : "text-slate-200 font-semibold"
                                        }`}
                                      >
                                        <strong className="text-slate-400 font-mono mr-1">{ln.stepNumber}.</strong>
                                        {ln.label}:
                                      </span>
                                      <span
                                        className={`font-mono font-bold shrink-0 ${
                                          ln.isDiscount
                                            ? "text-emerald-400"
                                            : ln.isShipping
                                            ? "text-cyan-300"
                                            : "text-white"
                                        }`}
                                      >
                                        {ln.isDiscount
                                          ? `- ${formatBRL(ln.amountCents)}`
                                          : ln.isAddition || ln.isShipping
                                          ? `+ ${formatBRL(ln.amountCents)}`
                                          : formatBRL(ln.amountCents)}
                                      </span>
                                    </div>
                                  ))}
                              </div>

                              {/* Subtotal / Total na Tabela PIX à Vista */}
                              <div className="pt-1.5 border-t border-slate-800/80 flex items-center justify-between text-emerald-300">
                                <span className="font-extrabold text-[11px]">
                                  ⚡ Total na Tabela PIX à Vista:
                                </span>
                                <span className="font-mono font-black text-xs text-emerald-400">
                                  {formatBRL(orderFinancialBreakdown.pixTotalCents)}
                                </span>
                              </div>

                              {/* Se for Cartão de Crédito, exibe explicitamente o passo 04 (+ R$ 230,00) */}
                              {orderFinancialBreakdown.isCreditCard &&
                                orderFinancialBreakdown.lines
                                  .filter((ln) => ln.isCardDiff)
                                  .map((ln) => (
                                    <div
                                      key={ln.stepNumber}
                                      className="p-2 rounded-lg bg-blue-950/45 border border-blue-500/40 space-y-0.5"
                                    >
                                      <div className="flex items-start justify-between gap-2 text-blue-200">
                                        <span className="font-bold leading-snug text-[10px]">
                                          <strong className="text-blue-400 font-mono mr-1">{ln.stepNumber}.</strong>
                                          {ln.label}:
                                        </span>
                                        <span className="font-mono font-black text-blue-300 shrink-0 text-[11px]">
                                          + {formatBRL(ln.amountCents)}
                                        </span>
                                      </div>
                                      {ln.subLabel && (
                                        <p className="text-[9px] text-blue-300/80 leading-tight">{ln.subLabel}</p>
                                      )}
                                    </div>
                                  ))}

                              <div className="pt-1.5 border-t border-slate-800 flex items-baseline justify-between">
                                <span className="font-bold text-white">
                                  {isOrderPaid
                                    ? `Valor Pago (${payMethod === "credit_card" ? "Cartão" : "PIX"}):`
                                    : `Valor a Receber (${payMethod === "credit_card" ? "Cartão" : "PIX"}):`}
                                </span>
                                <span
                                  className={`text-base font-black font-mono ${
                                    isOrderPaid
                                      ? "text-emerald-400"
                                      : isPaymentFailedOrCancelled
                                      ? "text-rose-400"
                                      : "text-amber-300"
                                  }`}
                                >
                                  {formatBRL(order.total_cents)}
                                </span>
                              </div>
                              {order.payment?.gateway_payment_id && (
                                <p className="text-[10px] text-slate-500 font-mono pt-0.5">
                                  ID Mercado Pago: #{order.payment.gateway_payment_id}
                                  {order.payment.paid_at
                                    ? ` • Pago em ${new Date(order.payment.paid_at).toLocaleString("pt-BR")}`
                                    : ""}
                                </p>
                              )}
                              {order.payment?.gateway_preference_id && (
                                <p className="text-[10px] text-slate-500 font-mono pt-0.5 truncate" title={order.payment.gateway_preference_id}>
                                  Pref. MP: {order.payment.gateway_preference_id}
                                </p>
                              )}
                            </div>

                            {/* Box Diagnóstico & Ações Gateway Mercado Pago */}
                            <div className="p-2.5 rounded-xl bg-slate-900/90 border border-slate-800 space-y-2 text-[11px]">
                              <div className="flex items-center justify-between gap-2">
                                <span className="text-[10px] uppercase font-bold text-blue-400">Gateway Mercado Pago:</span>
                                <span
                                  className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                                    order.gateway_diagnosis?.severity === "success"
                                      ? "bg-emerald-500/20 text-emerald-300"
                                      : order.gateway_diagnosis?.severity === "error"
                                      ? "bg-rose-500/20 text-rose-300"
                                      : order.gateway_diagnosis?.severity === "warn"
                                      ? "bg-amber-500/20 text-amber-300"
                                      : "bg-blue-500/20 text-blue-300"
                                  }`}
                                >
                                  {order.gateway_diagnosis?.label || order.payment?.gateway_status || "Pendente"}
                                </span>
                              </div>
                              {order.gateway_diagnosis?.description && (
                                <p className="text-[10px] text-slate-300 leading-snug">
                                  {order.gateway_diagnosis.description}
                                </p>
                              )}
                              {order.payment?.expires_at && order.status !== "paid" && (
                                <p className="text-[10px] text-slate-400 font-mono">
                                  Expira em: {new Date(order.payment.expires_at).toLocaleString("pt-BR")}
                                </p>
                              )}
                              {!isOrderPaid && (
                                <button
                                  type="button"
                                  onClick={() => handleOpenEditOrder(order, "payment_proposal")}
                                  className="w-full px-2.5 py-2 rounded-lg bg-amber-500/20 hover:bg-amber-500/30 text-amber-300 border border-amber-400/50 font-black text-[10px] flex items-center justify-center gap-1.5 cursor-pointer"
                                >
                                  <Plus className="w-3.5 h-3.5" />
                                  <span>Editar Itens / + Valor Adicional & Nova Cobrança</span>
                                </button>
                              )}
                              <div className="grid grid-cols-2 gap-1.5 pt-1">
                                <button
                                  type="button"
                                  disabled={Boolean(paymentActionOrderId)}
                                  onClick={() => handleOrderPaymentAction(order, "sync")}
                                  className="px-2 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 font-bold text-[10px] flex items-center justify-center gap-1 cursor-pointer disabled:opacity-50"
                                >
                                  <RefreshCw className={`w-3 h-3 ${paymentActionOrderId === `${order.$id}:sync` ? "animate-spin" : ""}`} />
                                  <span>Sincronizar MP</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleCopyCustomerPaymentLink(order)}
                                  className="px-2 py-1.5 rounded-lg bg-indigo-500/20 hover:bg-indigo-500/30 text-indigo-200 border border-indigo-500/40 font-bold text-[10px] flex items-center justify-center gap-1 cursor-pointer"
                                >
                                  <Copy className="w-3 h-3" />
                                  <span>{copiedPaymentLinkOrderId === order.$id ? "Copiado!" : "Copiar Link"}</span>
                                </button>
                                <button
                                  type="button"
                                  disabled={Boolean(paymentActionOrderId)}
                                  onClick={() => handleOrderPaymentAction(order, "regenerate_pix")}
                                  className="px-2 py-1.5 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-300 border border-emerald-500/40 font-bold text-[10px] flex items-center justify-center gap-1 cursor-pointer disabled:opacity-50"
                                >
                                  <Zap className="w-3 h-3" />
                                  <span>Novo Pix (24h)</span>
                                </button>
                                <button
                                  type="button"
                                  disabled={Boolean(paymentActionOrderId)}
                                  onClick={() => handleOrderPaymentAction(order, "regenerate_card")}
                                  className="px-2 py-1.5 rounded-lg bg-blue-500/15 hover:bg-blue-500/25 text-blue-300 border border-blue-500/40 font-bold text-[10px] flex items-center justify-center gap-1 cursor-pointer disabled:opacity-50"
                                >
                                  <CreditCard className="w-3 h-3" />
                                  <span>Novo Cartão (72h)</span>
                                </button>
                              </div>
                              {!isOrderPaid && (
                                <div className="grid grid-cols-2 gap-1.5 pt-1">
                                  {waHref && (
                                    <a
                                      href={waHref}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      className="px-2 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-black text-[10px] flex items-center justify-center gap-1 cursor-pointer"
                                    >
                                      <MessageCircle className="w-3 h-3" />
                                      <span>Enviar no WhatsApp</span>
                                    </a>
                                  )}
                                  <button
                                    type="button"
                                    disabled={sendingWaOrderId === order.$id}
                                    onClick={() => handleSendPaymentToCustomerWhatsAppApi(order)}
                                    className="px-2 py-1.5 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-300 border border-emerald-500/40 font-bold text-[10px] flex items-center justify-center gap-1 cursor-pointer disabled:opacity-50"
                                  >
                                    <Share2 className="w-3 h-3" />
                                    <span>
                                      {sendingWaOrderId === order.$id ? "Enviando..." : "Disparar Zap API"}
                                    </span>
                                  </button>
                                </div>
                              )}
                              {order.payment_history && order.payment_history.length > 0 && (
                                <div className="pt-2 border-t border-slate-800 space-y-1 max-h-36 overflow-y-auto">
                                  <span className="text-[9px] uppercase font-bold text-slate-400 block">
                                    Histórico de Eventos MP ({order.payment_history.length}):
                                  </span>
                                  {order.payment_history.slice(0, 5).map((h, i) => (
                                    <div key={i} className="text-[10px] p-1.5 rounded bg-slate-950 border border-slate-800/80 space-y-0.5">
                                      <div className="flex items-center justify-between gap-1">
                                        <strong className="text-slate-200">{h.statusLabel}</strong>
                                        <span className="text-[9px] text-slate-500 font-mono">
                                          {new Date(h.at).toLocaleString("pt-BR")}
                                        </span>
                                      </div>
                                      <p className="text-[9px] text-slate-400">{h.statusDescription}</p>
                                    </div>
                                  ))}
                                </div>
                              )}
                            </div>
                          </div>
                        </div>

                        {/* 3-) DETALHES NA ESCOLHA (FOTO DO GABINETE, EQUIPAMENTOS EM DESTAQUE & ALERTAS FORA DO PADRÃO) */}
                        <div
                          className={`lg:col-span-6 bg-slate-950/90 border border-slate-800/90 rounded-2xl p-3 sm:p-4 space-y-3 flex-col justify-between ${
                            getMobileDetailSection(order.$id) === "all" ||
                            getMobileDetailSection(order.$id) === "items"
                              ? "flex"
                              : "hidden lg:flex"
                          }`}
                        >
                          <div className="space-y-3">
                            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                              <span className="text-[10px] font-black uppercase tracking-wider text-emerald-400 flex items-center gap-1.5">
                                <Package className="w-3.5 h-3.5 shrink-0" />
                                <span>
                                  3. Detalhes na Escolha, Equipamentos & Alertas ({order.items?.length || 0} item/ns)
                                </span>
                              </span>
                              <div className="grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-1.5 w-full sm:w-auto">
                                <button
                                  type="button"
                                  onClick={() => handleOpenEditOrder(order, "execution")}
                                  className="text-[10px] font-extrabold px-2.5 py-1.5 sm:py-1 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-300 border border-emerald-500/40 flex items-center justify-center gap-1 transition-colors cursor-pointer truncate"
                                >
                                  <Camera className="w-3 h-3 shrink-0" />
                                  <span className="truncate sm:hidden">+ Fotos / O.S.</span>
                                  <span className="hidden sm:inline">+ Anexar Fotos / Vídeos / Ordem de Execução</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleOpenEditOrder(order, "payment_proposal")}
                                  className="text-[10px] font-extrabold px-2.5 py-1.5 sm:py-1 rounded-lg bg-amber-500/15 hover:bg-amber-500/25 text-amber-300 border border-amber-500/40 flex items-center justify-center gap-1 transition-colors cursor-pointer truncate"
                                >
                                  <Plus className="w-3 h-3 shrink-0" />
                                  <span className="truncate sm:hidden">+ Adicional / Itens</span>
                                  <span className="hidden sm:inline">+ Valor Adicional / Editar Itens</span>
                                </button>
                              </div>
                            </div>

                            {/* Visualização da Ordem de Execução & Anexos Multimídia (se preenchido) */}
                            {hasExecOrder && (
                              <OrderExecutionViewer
                                orderNumber={order.order_number}
                                customerName={order.customer_name}
                                executionOrder={addr?.executionOrder}
                                onEditClick={() => handleOpenEditOrder(order, "execution")}
                                compact
                              />
                            )}

                            {/* Alerta Geral de Observação do Pedido (se houver no nível do pedido) */}
                            {addr?.customerNotes && addr.customerNotes.trim().length > 0 && (
                              <div className="p-3 rounded-xl bg-gradient-to-r from-amber-500/25 via-rose-500/20 to-amber-500/25 border-2 border-amber-400 space-y-1 shadow-lg shadow-amber-500/10">
                                <div className="flex items-center gap-1.5 text-amber-300 font-black text-[11px] uppercase tracking-wider">
                                  <AlertTriangle className="w-4 h-4 text-amber-300 shrink-0" />
                                  <span>⚠️ OBSERVAÇÃO GERAL DO PEDIDO / EXPEDIÇÃO</span>
                                </div>
                                <p className="text-xs sm:text-sm font-extrabold text-white bg-black/40 p-2 rounded-lg border border-amber-400/40">
                                  {addr.customerNotes}
                                </p>
                              </div>
                            )}

                            {/* Lista Integral de Itens (Sem corte de scroll max-h-56) */}
                            <div className="space-y-3">
                              {order.items?.map((it, idx) => {
                                const sheet = sheets[idx] || null;
                                const cabinetImg = getItemCabinetImage(it, sheet);
                                const cabinetCategory = getCabinetCategoryLabel(it.cabinet_name);
                                const alertInfo = getItemAlertInfo(order, it, sheet, idx);
                                const isBlackColor = (it.color_name || "").toLowerCase().includes("preto");
                                const kitSnapshot =
                                  (it as any).kit_items_snapshot ||
                                  sheet?.kitItemsSnapshot ||
                                  null;
                                const resolvedEq = resolveKitEquipmentSummary({
                                  kitItemsSnapshot: kitSnapshot,
                                  monitorName: it.monitor_name,
                                  printerName: it.printer_name,
                                  readerName: it.reader_name,
                                });
                                const cabPricing = resolveCabinetBasePricing(it.cabinet_name, it.color_name);
                                const itemQty = Math.max(1, Number(it.quantity) || 1);
                                const rawChecklist: DeliveryChecklistItem[] =
                                  Array.isArray((it as any).delivery_checklist) &&
                                  (it as any).delivery_checklist.length > 0
                                    ? (it as any).delivery_checklist
                                    : Array.isArray(sheet?.deliveryChecklist) &&
                                      sheet.deliveryChecklist.length > 0
                                    ? sheet.deliveryChecklist
                                    : buildOrderDeliveryChecklist({
                                        cabinetName: it.cabinet_name,
                                        colorName: it.color_name,
                                        quantity: itemQty,
                                        kitItemsSnapshot: kitSnapshot,
                                        monitorName: it.monitor_name,
                                        printerName: it.printer_name,
                                        readerName: it.reader_name,
                                        includeAssemblyService: Boolean(
                                          sheet?.assemblyService?.includes("Montagem Especializada") ||
                                            it.monitor_name?.includes("100% Montado")
                                        ),
                                      });
                                const itemChecklist: DeliveryChecklistItem[] = rawChecklist.map((chk) =>
                                  chk.id === "chk-cabinet" && (!chk.priceCents || chk.priceCents <= 0)
                                    ? {
                                        ...chk,
                                        priceCents: cabPricing.pixCabinetWithColorCents * itemQty,
                                        badgeLabel: "OBRIGATÓRIO • ESTRUTURA FÍSICA (BASE PIX)",
                                      }
                                    : chk
                                );
                                const checklistToDeliver = itemChecklist.filter((c) => c.included);
                                const checklistNotToDeliver = itemChecklist.filter((c) => !c.included);

                                return (
                                  <div
                                    key={it.$id || idx}
                                    className={`p-3 rounded-2xl border space-y-2.5 text-[11px] transition-all ${
                                      alertInfo.hasDeviation
                                        ? "bg-amber-950/20 border-2 border-amber-400/80 shadow-lg shadow-amber-500/10"
                                        : "bg-slate-900/95 border-slate-800"
                                    }`}
                                  >
                                    {/* Linha Superior do Item: Foto do Gabinete + Nome + Acabamento + Valor */}
                                    <div className="flex items-start gap-3 pb-2.5 border-b border-slate-800/80">
                                      {/* Miniatura Real do Gabinete Escolhido */}
                                      <div className="relative w-16 h-16 sm:w-20 sm:h-20 rounded-xl bg-white p-1.5 border border-slate-700 shrink-0 flex items-center justify-center overflow-hidden shadow-md">
                                        <img
                                          src={cabinetImg}
                                          alt={it.cabinet_name}
                                          className="w-full h-full object-contain"
                                        />
                                        <span className="absolute top-1 left-1 px-1.5 py-0.5 rounded-md bg-slate-950/90 text-white font-black text-[10px] font-mono shadow">
                                          {it.quantity}x
                                        </span>
                                      </div>

                                      {/* Identificação do Gabinete e Cor */}
                                      <div className="flex-1 min-w-0 space-y-1">
                                        <div className="flex flex-wrap items-center justify-between gap-1.5">
                                          <div className="flex items-center gap-1.5 flex-wrap">
                                            <span className="px-2 py-0.5 rounded-md bg-indigo-500/20 border border-indigo-500/30 text-indigo-300 font-black text-[9px] uppercase tracking-wider">
                                              {cabinetCategory}
                                            </span>
                                            {resolvedEq.isKit && (
                                              <span
                                                className={`px-2 py-0.5 rounded-md font-black text-[9px] uppercase tracking-wider border ${
                                                  resolvedEq.removedSubItems.length > 0
                                                    ? "bg-amber-500/20 border-amber-400/60 text-amber-300"
                                                    : "bg-cyan-500/20 border-cyan-500/40 text-cyan-300"
                                                }`}
                                              >
                                                {resolvedEq.removedSubItems.length > 0
                                                  ? `⚠️ Kit Personalizado (${resolvedEq.selectedCount} de ${resolvedEq.totalCount} itens • ${resolvedEq.removedSubItems.length} removido(s))`
                                                  : `⚡ Kit Completo (${resolvedEq.selectedCount} itens inclusos)`}
                                              </span>
                                            )}
                                          </div>
                                          <div className="flex items-center gap-1.5">
                                            {alertInfo.hasDeviation ? (
                                              <span className="px-2 py-0.5 rounded-full bg-amber-500/25 border border-amber-400 text-amber-300 font-black text-[9px] uppercase flex items-center gap-1">
                                                <AlertTriangle className="w-3 h-3" />
                                                <span>FORA DO PADRÃO / OBS</span>
                                              </span>
                                            ) : (
                                              <span className="px-2 py-0.5 rounded-full bg-emerald-500/15 border border-emerald-500/30 text-emerald-300 font-bold text-[9px] uppercase">
                                                ✓ Padrão Homologado
                                              </span>
                                            )}
                                            <span className="font-black text-indigo-400 font-mono text-xs sm:text-sm">
                                              {formatBRL(it.subtotal_cents)}
                                            </span>
                                          </div>
                                        </div>

                                        <p className="font-extrabold text-white text-xs sm:text-sm leading-tight">
                                          {it.quantity}x {it.cabinet_name}
                                        </p>

                                        {/* Mini-resumo claro de como se forma o subtotal deste item */}
                                        <div className="flex flex-wrap items-center gap-1.5 text-[10px] pt-0.5">
                                          <span className="px-2 py-0.5 rounded bg-slate-950 border border-slate-800 text-slate-300 font-mono">
                                            01. Gabinete (PIX):{" "}
                                            <strong className="text-white">{formatBRL(cabPricing.pixCabinetWithColorCents * itemQty)}</strong>
                                          </span>
                                          {resolvedEq.isKit && (
                                            <span className="px-2 py-0.5 rounded bg-cyan-950/50 border border-cyan-500/35 text-cyan-200 font-mono">
                                              02. Kit ({resolvedEq.selectedCount}/{resolvedEq.totalCount}):{" "}
                                              <strong className="text-cyan-300">+{formatBRL(resolvedEq.kitPriceCents * itemQty)}</strong>
                                            </span>
                                          )}
                                          {payMethod === "credit_card" && cabPricing.cardAdditionCents > 0 && (
                                            <span className="px-2 py-0.5 rounded bg-blue-950/60 border border-blue-500/40 text-blue-200 font-mono">
                                              Acrésc. Cartão:{" "}
                                              <strong className="text-blue-300">+{formatBRL(cabPricing.cardAdditionCents * itemQty)}</strong>
                                            </span>
                                          )}
                                        </div>

                                        <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-300 pt-0.5">
                                          <span className="inline-flex items-center gap-1.5 bg-slate-950 px-2 py-0.5 rounded-lg border border-slate-800">
                                            <span
                                              className="w-2.5 h-2.5 rounded-full border border-white/40 shrink-0"
                                              style={{ backgroundColor: isBlackColor ? "#18181b" : "#f8fafc" }}
                                            />
                                            <span className="text-slate-400">Cor:</span>
                                            <strong className="text-white">{it.color_name}</strong>
                                          </span>

                                          {sheet?.dimensionsMm?.heightMm && (
                                            <span className="text-[10px] font-mono text-slate-400">
                                              Medidas: {sheet.dimensionsMm.heightMm}×{sheet.dimensionsMm.widthMm}×
                                              {sheet.dimensionsMm.depthMm}mm
                                            </span>
                                          )}
                                        </div>
                                      </div>
                                    </div>

                                    {/* DESTAQUE DOS EQUIPAMENTOS ESCOLHIDOS: MONITOR, IMPRESSORA E LEITOR / ACESSÓRIOS DO KIT */}
                                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                                      {/* MONITOR ESCOLHIDO (EM DESTAQUE) */}
                                      <div
                                        className={`p-2.5 rounded-xl border space-y-0.5 ${
                                          resolvedEq.isKit && !resolvedEq.hasMonitorInKit
                                            ? "bg-rose-950/60 border-2 border-rose-500/60"
                                            : alertInfo.isCustomMonitor
                                            ? "bg-amber-500/20 border-2 border-amber-400"
                                            : "bg-cyan-950/55 border-cyan-500/40"
                                        }`}
                                      >
                                        <div className="flex items-center justify-between gap-1">
                                          <span
                                            className={`text-[9px] font-black uppercase tracking-wider flex items-center gap-1 ${
                                              resolvedEq.isKit && !resolvedEq.hasMonitorInKit
                                                ? "text-rose-300"
                                                : "text-cyan-300"
                                            }`}
                                          >
                                            <Monitor className="w-3 h-3 shrink-0" />
                                            <span>{resolvedEq.isKit ? "Monitor / PC do Kit" : "Monitor Escolhido"}</span>
                                          </span>
                                          {resolvedEq.isKit && !resolvedEq.hasMonitorInKit ? (
                                            <span className="text-[8px] font-black px-1.5 py-0.2 rounded bg-rose-500 text-white uppercase">
                                              NÃO ENVIAR TELA
                                            </span>
                                          ) : alertInfo.isCustomMonitor ? (
                                            <span className="text-[8px] font-black px-1.5 py-0.2 rounded bg-amber-400 text-slate-950 uppercase">
                                              SOB MEDIDA
                                            </span>
                                          ) : null}
                                        </div>
                                        <p className="font-extrabold text-white text-xs leading-snug">
                                          {resolvedEq.isKit && !resolvedEq.hasMonitorInKit
                                            ? "❌ REMOVIDO PELO CLIENTE (Não enviar Computador All-in-One Touch)"
                                            : resolvedEq.monitorDisplay || it.monitor_name || "Nenhum"}
                                        </p>
                                      </div>

                                      {/* IMPRESSORA ESCOLHIDA (EM DESTAQUE) */}
                                      <div
                                        className={`p-2.5 rounded-xl border space-y-0.5 ${
                                          resolvedEq.isKit && !resolvedEq.hasPrinterInKit
                                            ? "bg-rose-950/60 border-2 border-rose-500/60"
                                            : alertInfo.isCustomPrinter
                                            ? "bg-amber-500/20 border-2 border-amber-400"
                                            : "bg-indigo-950/55 border-indigo-500/40"
                                        }`}
                                      >
                                        <div className="flex items-center justify-between gap-1">
                                          <span
                                            className={`text-[9px] font-black uppercase tracking-wider flex items-center gap-1 ${
                                              resolvedEq.isKit && !resolvedEq.hasPrinterInKit
                                                ? "text-rose-300"
                                                : "text-indigo-300"
                                            }`}
                                          >
                                            <Printer className="w-3 h-3 shrink-0" />
                                            <span>{resolvedEq.isKit ? "Impressora do Kit" : "Impressora Escolhida"}</span>
                                          </span>
                                          {resolvedEq.isKit && !resolvedEq.hasPrinterInKit ? (
                                            <span className="text-[8px] font-black px-1.5 py-0.2 rounded bg-rose-500 text-white uppercase">
                                              NÃO ENVIAR IMPRESSORA
                                            </span>
                                          ) : alertInfo.isCustomPrinter ? (
                                            <span className="text-[8px] font-black px-1.5 py-0.2 rounded bg-amber-400 text-slate-950 uppercase">
                                              ESPECIAL
                                            </span>
                                          ) : null}
                                        </div>
                                        <p className="font-extrabold text-white text-xs leading-snug">
                                          {resolvedEq.isKit && !resolvedEq.hasPrinterInKit
                                            ? "❌ REMOVIDA PELO CLIENTE (Não enviar Impressora Térmica)"
                                            : resolvedEq.printerDisplay || it.printer_name || "Nenhuma"}
                                        </p>
                                      </div>

                                      {/* LEITOR 2D / QR CODE OU ACESSÓRIOS DO KIT */}
                                      <div
                                        className={`p-2.5 rounded-xl border space-y-0.5 ${
                                          alertInfo.isCustomReader
                                            ? "bg-amber-500/20 border-2 border-amber-400"
                                            : "bg-purple-950/40 border-purple-500/30"
                                        }`}
                                      >
                                        <span className="text-[9px] font-black uppercase tracking-wider text-purple-300 flex items-center gap-1">
                                          <QrCode className="w-3 h-3 shrink-0" />
                                          <span>{resolvedEq.isKit && !resolvedEq.hasReader ? "Acessórios Inclusos no Kit" : "Leitor 2D / QR"}</span>
                                        </span>
                                        <p className="font-bold text-slate-100 text-xs leading-snug">
                                          {resolvedEq.hasReader
                                            ? resolvedEq.readerDisplay
                                            : resolvedEq.isKit
                                            ? resolvedEq.accessoriesSummary || "Kit Completo (Coolers + Régua + Cabos)"
                                            : it.reader_name || "Não incluído"}
                                        </p>
                                      </div>

                                      {/* SERVIÇO DE MONTAGEM DE FÁBRICA (SE CONTRATADO) */}
                                      {Boolean(sheet?.assemblyService?.includes("Montagem Especializada") || it.monitor_name?.includes("100% Montado")) && (
                                        <div className="p-2.5 rounded-xl border bg-amber-500/15 border-amber-400 text-amber-200 space-y-1 sm:col-span-2">
                                          <div className="flex items-center justify-between gap-1">
                                            <span className="text-[10px] font-black uppercase tracking-wider text-amber-300 flex items-center gap-1.5">
                                              <Wrench className="w-3.5 h-3.5 shrink-0" />
                                              <span>Serviço Especializado de Montagem de Fábrica Contratado</span>
                                            </span>
                                            <span className="text-[9px] font-black px-2 py-0.5 rounded bg-amber-400 text-slate-950 uppercase">
                                              + R$ 999,00
                                            </span>
                                          </div>
                                          <p className="font-bold text-white text-xs leading-snug">
                                            ⚙️ ATENÇÃO PRODUÇÃO / BANCADA: O cliente contratou a montagem completa deste totem. Entregar 100% montado de fábrica, com componentes fixados, fiação travada e testado em bancada. Não despachar em caixas desmontadas!
                                          </p>
                                        </div>
                                      )}
                                    </div>

                                    {/* 📦 CHECKLIST EXPLÍCITO DE ENTREGA / EXPEDIÇÃO (O QUE ENTREGAR JUNTO COM O GABINETE) */}
                                    <div className="p-3 rounded-xl bg-slate-950/90 border-2 border-emerald-500/40 space-y-2.5">
                                      <div className="flex flex-wrap items-center justify-between gap-2 pb-1.5 border-b border-slate-800">
                                        <div className="flex items-center gap-1.5">
                                          <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                                          <span className="font-black text-emerald-300 uppercase tracking-wider text-[10px] sm:text-[11px]">
                                            📋 CHECKLIST DE ENTREGA / EXPEDIÇÃO — O QUE ENTREGAR JUNTO COM O GABINETE
                                          </span>
                                        </div>
                                        <span className="px-2 py-0.5 rounded-full bg-emerald-500/15 border border-emerald-500/35 text-emerald-300 font-black text-[9px] uppercase">
                                          {checklistToDeliver.length} {checklistToDeliver.length === 1 ? "item para entregar" : "itens para entregar"}
                                        </span>
                                      </div>

                                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                                        {checklistToDeliver.map((chk) => (
                                          <div
                                            key={chk.id}
                                            className="p-2 rounded-lg bg-emerald-950/35 border border-emerald-500/35 flex items-center justify-between gap-2"
                                          >
                                            <div className="flex items-start gap-2 min-w-0">
                                              <span className="w-4 h-4 rounded bg-emerald-500 text-slate-950 font-black text-[10px] flex items-center justify-center shrink-0 mt-0.5">
                                                ✓
                                              </span>
                                              <div className="min-w-0">
                                                <p className="font-extrabold text-white text-[11px] leading-snug">
                                                  {chk.quantity}x {chk.name}
                                                </p>
                                                <span className="text-[9px] font-bold text-emerald-400 uppercase">
                                                  {chk.badgeLabel}
                                                </span>
                                              </div>
                                            </div>
                                            {chk.priceCents > 0 ? (
                                              <span className="font-black text-emerald-300 font-mono text-[10px] shrink-0">
                                                {chk.id === "chk-cabinet"
                                                  ? formatBRL(chk.priceCents)
                                                  : `+${formatBRL(chk.priceCents)}`}
                                              </span>
                                            ) : (
                                              <span className="font-bold text-emerald-400/75 font-mono text-[9px] shrink-0">
                                                Incluso (R$ 0,00)
                                              </span>
                                            )}
                                          </div>
                                        ))}
                                      </div>

                                      {checklistNotToDeliver.length > 0 && (
                                        <div className="pt-2 border-t border-slate-800/80 space-y-1.5">
                                          <span className="text-[10px] font-black uppercase tracking-wider text-rose-400 flex items-center gap-1">
                                            <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                                            <span>
                                              {resolvedEq.isKit
                                                ? "❌ ITENS REMOVIDOS PELO CLIENTE (NÃO SEPARAR E NÃO ENVIAR):"
                                                : "ℹ️ OBSERVAÇÃO DE EXPEDIÇÃO (APENAS GABINETE FÍSICO):"}
                                            </span>
                                          </span>
                                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                                            {checklistNotToDeliver.map((rem) => (
                                              <div
                                                key={rem.id}
                                                className="p-2 rounded-lg bg-rose-950/35 border border-rose-500/40 flex items-center justify-between gap-2"
                                              >
                                                <div className="flex items-start gap-2 min-w-0">
                                                  <span className="w-4 h-4 rounded bg-rose-500/80 text-white font-black text-[10px] flex items-center justify-center shrink-0 mt-0.5">
                                                    ✕
                                                  </span>
                                                  <div className="min-w-0">
                                                    <p className="font-bold text-rose-200 text-[11px] line-through leading-snug">
                                                      {rem.name}
                                                    </p>
                                                    <span className="text-[9px] font-black text-rose-400 uppercase">
                                                      {rem.badgeLabel}
                                                    </span>
                                                  </div>
                                                </div>
                                                {rem.priceCents > 0 && (
                                                  <span className="text-[10px] font-mono text-rose-400 line-through shrink-0">
                                                    {formatBRL(rem.priceCents)}
                                                  </span>
                                                )}
                                              </div>
                                            ))}
                                          </div>
                                        </div>
                                      )}

                                      {/* 🧾 MEMÓRIA DE CÁLCULO EM ORDEM (PROVA REAL DOS VALORES DO PEDIDO) */}
                                      <div className="pt-2.5 border-t-2 border-slate-800 space-y-2">
                                        <div className="p-3 rounded-xl bg-slate-900/95 border border-amber-500/45 space-y-2">
                                          <div className="flex flex-wrap items-center justify-between gap-2 pb-1.5 border-b border-slate-800">
                                            <span className="font-black text-amber-300 uppercase tracking-wider text-[10px] sm:text-[11px]">
                                              🧾 MEMÓRIA DE CÁLCULO EM ORDEM — COMO CHEGAMOS EM {formatBRL(order.total_cents)}
                                            </span>
                                            <span className="px-2 py-0.5 rounded bg-amber-500/20 border border-amber-400/40 text-amber-200 font-black text-[9px] uppercase">
                                              {payMethod === "credit_card"
                                                ? "Modalidade: Cartão de Crédito (até 10x)"
                                                : "Modalidade: PIX à Vista"}
                                            </span>
                                          </div>

                                          <div className="space-y-1.5 text-[11px]">
                                            {orderFinancialBreakdown.lines
                                              .filter((ln) => !ln.isCardDiff)
                                              .map((ln) => (
                                                <div
                                                  key={ln.stepNumber}
                                                  className="p-2 rounded-lg bg-slate-950/90 border border-slate-800/90 flex items-center justify-between gap-2"
                                                >
                                                  <div className="min-w-0">
                                                    <p className="font-extrabold text-white text-[11px] leading-snug">
                                                      <span className="text-amber-400 font-mono mr-1.5">{ln.stepNumber} -</span>
                                                      {ln.label}
                                                    </p>
                                                    {ln.subLabel && (
                                                      <p className="text-[9px] text-slate-400 leading-tight mt-0.5">
                                                        {ln.subLabel}
                                                      </p>
                                                    )}
                                                  </div>
                                                  <span
                                                    className={`font-black font-mono text-xs shrink-0 ${
                                                      ln.isDiscount
                                                        ? "text-emerald-400"
                                                        : ln.isShipping
                                                        ? "text-cyan-300"
                                                        : "text-emerald-300"
                                                    }`}
                                                  >
                                                    {ln.isDiscount
                                                      ? `- ${formatBRL(ln.amountCents)}`
                                                      : ln.isAddition || ln.isShipping
                                                      ? `+ ${formatBRL(ln.amountCents)}`
                                                      : formatBRL(ln.amountCents)}
                                                  </span>
                                                </div>
                                              ))}

                                            {/* Linha Subtotal / Total na Tabela PIX */}
                                            <div className="p-2 rounded-lg bg-emerald-950/40 border border-emerald-500/40 flex items-center justify-between gap-2">
                                              <span className="font-black text-emerald-300 text-[11px] uppercase">
                                                ⚡ Total se pago no PIX à vista (Soma 01 a{" "}
                                                {String(orderFinancialBreakdown.lines.filter((l) => !l.isCardDiff).length).padStart(2, "0")}):
                                              </span>
                                              <span className="font-black font-mono text-sm text-emerald-400 shrink-0">
                                                {formatBRL(orderFinancialBreakdown.pixTotalCents)}
                                              </span>
                                            </div>

                                            {/* Linha 04 (Quando for Cartão): explica exatamente os + R$ 230,00 */}
                                            {orderFinancialBreakdown.isCreditCard &&
                                              orderFinancialBreakdown.lines
                                                .filter((ln) => ln.isCardDiff)
                                                .map((ln) => (
                                                  <div
                                                    key={ln.stepNumber}
                                                    className="p-2.5 rounded-lg bg-blue-950/55 border-2 border-blue-500/50 flex items-center justify-between gap-2"
                                                  >
                                                    <div className="min-w-0">
                                                      <p className="font-extrabold text-blue-200 text-[11px] leading-snug">
                                                        <span className="text-blue-400 font-mono mr-1.5">{ln.stepNumber} -</span>
                                                        {ln.label}
                                                      </p>
                                                      <p className="text-[10px] text-blue-300/90 leading-tight mt-0.5">
                                                        No Cartão o {it.cabinet_name} custa{" "}
                                                        <strong>{formatBRL(cabPricing.cardCabinetWithColorCents * itemQty)}</strong> (vs{" "}
                                                        <strong>{formatBRL(cabPricing.pixCabinetWithColorCents * itemQty)}</strong> no PIX) ={" "}
                                                        <strong>+{formatBRL(ln.amountCents)}</strong> de diferença da tabela Cartão.
                                                      </p>
                                                    </div>
                                                    <span className="font-black font-mono text-xs sm:text-sm text-blue-300 shrink-0">
                                                      + {formatBRL(ln.amountCents)}
                                                    </span>
                                                  </div>
                                                ))}

                                            {/* Linha Final: Total do Pedido */}
                                            <div className="p-2.5 rounded-lg bg-amber-500/20 border-2 border-amber-400/70 flex items-center justify-between gap-2">
                                              <span className="font-black text-white text-xs uppercase">
                                                {payMethod === "credit_card"
                                                  ? "💳 TOTAL DO PEDIDO NO CARTÃO DE CRÉDITO:"
                                                  : "⚡ TOTAL DO PEDIDO NO PIX À VISTA:"}
                                              </span>
                                              <span className="font-black font-mono text-base sm:text-lg text-amber-300 shrink-0">
                                                {formatBRL(order.total_cents)}
                                              </span>
                                            </div>
                                          </div>
                                        </div>
                                      </div>
                                    </div>

                                    {/* 🚨 CAIXA DE ALTA EVIDÊNCIA: ITEM FORA DO PADRÃO / MEDIDAS ESPECIAIS / OBSERVAÇÃO DO CLIENTE / FOTOS & VÍDEOS DO ITEM */}
                                    {alertInfo.hasDeviation ? (
                                      <div className="p-3 rounded-xl bg-gradient-to-r from-amber-500/25 via-rose-500/20 to-amber-500/25 border-2 border-amber-400 space-y-2 shadow-md">
                                        <div className="flex items-center gap-1.5 text-amber-300 font-black text-[10px] sm:text-[11px] uppercase tracking-wider">
                                          <AlertTriangle className="w-4 h-4 text-amber-300 shrink-0" />
                                          <span>
                                            ⚠️ ATENÇÃO FÁBRICA: ITEM FORA DO PADRÃO / OBSERVAÇÃO OU MÍDIA ANEXADA
                                          </span>
                                        </div>

                                        {alertInfo.isCustomMonitor && alertInfo.cutoutText && (
                                          <div className="p-2 rounded-lg bg-black/50 border border-amber-400/50 text-amber-100 font-mono text-[11px]">
                                            <span className="text-amber-300 font-bold block uppercase text-[10px]">
                                              📐 Medidas de Corte CNC / Monitor Sob Medida:
                                            </span>
                                            {alertInfo.cutoutText}
                                          </div>
                                        )}

                                        {alertInfo.itemNote && (
                                          <div className="p-2.5 rounded-lg bg-black/60 border border-rose-400/60 text-white">
                                            <span className="text-rose-300 font-black block uppercase text-[10px] mb-0.5">
                                              📝 Observação Escrita para este Gabinete:
                                            </span>
                                            <p className="text-xs sm:text-sm font-extrabold text-amber-200 whitespace-pre-wrap">
                                              {alertInfo.itemNote}
                                            </p>
                                          </div>
                                        )}

                                        {alertInfo.itemAttachments && alertInfo.itemAttachments.length > 0 && (
                                          <div className="space-y-1.5 pt-1">
                                            <span className="text-cyan-300 font-black block uppercase text-[10px]">
                                              📎 Fotos & Vídeos Técnicos deste Gabinete ({alertInfo.itemAttachments.length}):
                                            </span>
                                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                                              {alertInfo.itemAttachments.map((att) => (
                                                <div
                                                  key={att.id}
                                                  className="p-2 rounded-lg bg-black/70 border border-slate-700 space-y-1"
                                                >
                                                  {att.type === "video" ? (
                                                    <video
                                                      src={att.url}
                                                      controls
                                                      preload="metadata"
                                                      className="w-full h-32 object-contain rounded bg-black"
                                                    />
                                                  ) : (
                                                    <a href={att.url} target="_blank" rel="noopener noreferrer">
                                                      <img
                                                        src={att.url}
                                                        alt={att.caption}
                                                        className="w-full h-32 object-contain rounded bg-black"
                                                      />
                                                    </a>
                                                  )}
                                                  <p className="text-[10px] font-bold text-slate-200 truncate">
                                                    {att.caption}
                                                  </p>
                                                </div>
                                              ))}
                                            </div>
                                          </div>
                                        )}

                                        {alertInfo.engineeringNote && (
                                          <p className="text-[11px] text-amber-200 font-semibold">
                                            🔧 Parecer Engenharia: {alertInfo.engineeringNote}
                                          </p>
                                        )}
                                      </div>
                                    ) : (
                                      sheet?.screenSpecs?.screenCutoutMm && (
                                        <p className="text-[10px] text-slate-400 pl-2 border-l-2 border-cyan-500/40">
                                          Corte CNC: {sheet.screenSpecs.screenCutoutMm}
                                        </p>
                                      )
                                    )}
                                  </div>
                                );
                              })}

                              {/* Descontos (-) e Acréscimos (+) com Descrição do Motivo (se houver) */}
                              {additionalCharges.length > 0 && (
                                <div className="p-3 rounded-2xl bg-amber-950/25 border-2 border-amber-500/40 space-y-2 text-[11px]">
                                  <div className="flex items-center justify-between gap-2 border-b border-amber-500/30 pb-1.5">
                                    <span className="font-black text-amber-300 uppercase tracking-wider text-[10px] flex items-center gap-1.5">
                                      <Tag className="w-3.5 h-3.5" />
                                      <span>
                                        Descontos (-) & Acréscimos (+) com Motivo ({additionalCharges.length})
                                      </span>
                                    </span>
                                    {(() => {
                                      const netDelta = additionalCharges.reduce((s, c) => {
                                        const isDisc = c.type === "discount" || Number(c.amountCents) < 0;
                                        const absVal = Math.abs(Number(c.amountCents) || 0) * Math.max(1, Number(c.quantity) || 1);
                                        return s + (isDisc ? -absVal : absVal);
                                      }, 0);
                                      return (
                                        <span
                                          className={`font-black font-mono text-xs ${
                                            netDelta < 0 ? "text-emerald-400" : "text-amber-300"
                                          }`}
                                        >
                                          {netDelta < 0 ? `- ${formatBRL(Math.abs(netDelta))}` : `+ ${formatBRL(netDelta)}`}
                                        </span>
                                      );
                                    })()}
                                  </div>
                                  <div className="space-y-1.5">
                                    {additionalCharges.map((chg) => {
                                      const isDisc = chg.type === "discount" || Number(chg.amountCents) < 0;
                                      const absTotal = Math.abs(Number(chg.amountCents) || 0) * Math.max(1, Number(chg.quantity) || 1);
                                      return (
                                        <div
                                          key={chg.id}
                                          className={`flex items-center justify-between gap-2 p-2 rounded-xl bg-slate-950/80 border ${
                                            isDisc ? "border-emerald-500/40" : "border-amber-500/30"
                                          }`}
                                        >
                                          <div className="flex items-center gap-1.5 min-w-0">
                                            <span
                                              className={`px-1.5 py-0.5 rounded text-[9px] font-black uppercase shrink-0 ${
                                                isDisc
                                                  ? "bg-emerald-500/20 text-emerald-300 border border-emerald-500/40"
                                                  : "bg-amber-500/20 text-amber-300 border border-amber-500/40"
                                              }`}
                                            >
                                              {isDisc ? "Desconto (-)" : "Acréscimo (+)"}
                                            </span>
                                            <span className="font-bold text-white truncate">
                                              {chg.quantity > 1 ? `${chg.quantity}x ` : ""}{chg.description}
                                            </span>
                                          </div>
                                          <span
                                            className={`font-black font-mono shrink-0 ${
                                              isDisc ? "text-emerald-400" : "text-amber-300"
                                            }`}
                                          >
                                            {isDisc ? `- ${formatBRL(absTotal)}` : `+ ${formatBRL(absTotal)}`}
                                          </span>
                                        </div>
                                      );
                                    })}
                                  </div>
                                </div>
                              )}
                            </div>
                          </div>
                        </div>
                      </div>
                    </>
                  )}
                </div>
              );
                })}
              </div>
            )}
          </div>
        )}

        {/* ======================================================== */}
        {/* ABA 2: CATÁLOGO E PRECIFICAÇÃO */}
        {/* ======================================================== */}
        {activeTab === "catalog" && (
          <CatalogManager
            catalogData={catalogData}
            isLoading={isLoadingCatalog}
            onReload={loadCatalog}
            addAuditLog={addAuditLog}
            onShowNotification={(msg) => {
              setSaveSuccessMsg(msg);
              setTimeout(() => setSaveSuccessMsg(""), 3500);
            }}
          />
        )}

        {/* ======================================================== */}
        {/* ABA: GESTÃO DE VOUCHERS, RASTREAMENTO & INFLUENCIADORES */}
        {/* ======================================================== */}
        {activeTab === "vouchers" && <VoucherManager />}

        {/* ======================================================== */}
        {/* ABA: ANALYTICS E FUNIL DE CONVERSÃO */}
        {/* ======================================================== */}
        {activeTab === 'analytics' && <AnalyticsFunnelManager initialData={funnelData} />}

        {/* ======================================================== */}
        {/* ABA 3: AUDITORIA E LOGS */}
        {/* ======================================================== */}
        {activeTab === "logs" && <SystemLogsManager />}

        {/* ======================================================== */}
        {/* ABA: TELEMETRIA DE ERROS E DIAGNÓSTICO IA */}
        {/* ======================================================== */}
        {activeTab === "telemetry" && <TelemetryErrorsManager />}

        {/* ======================================================== */}
        {/* ABA 4: CONFIGURAÇÃO DE SEO, MARKETING & TRÁFEGO PAGO */}
        {/* ======================================================== */}
        {activeTab === "marketing" && <MarketingSettingsManager />}

        {/* ======================================================== */}
        {/* ABA 5: EQUIPE, VENDEDORES & WHITELIST GOOGLE */}
        {/* ======================================================== */}
        {activeTab === "team" && <TeamManager />}

        {/* ======================================================== */}
        {/* ABA CORREIOS CWS: TELA EXCLUSIVA DE CHAVE API & VALIDAÇÃO */}
        {/* ======================================================== */}
        {activeTab === "correios" && (
          <CorreiosIntegrationManager onGoToOrders={() => setActiveTab("orders")} />
        )}

        {/* ======================================================== */}
        {/* ABA 6: CLIENTES CADASTRADOS & VOLUME DE COMPRAS */}
        {/* ======================================================== */}
        {activeTab === "customers" && <CustomersManager />}
      </main>

      {/* ======================================================== */}
      {/* MODAL: ESPELHO COMPLETO DO PEDIDO DE COMPRA & FICHA TÉCNICA CNC */}
      {/* ======================================================== */}
      {selectedOrder && (() => {
        const modalAddr = getOrderAddress(selectedOrder);
        const modalShipping = getOrderShipping(selectedOrder);
        const modalPayMethod = getOrderPaymentMethod(selectedOrder);
        const modalSheets = getOrderSheets(selectedOrder);
        const modalStatusInfo = STATUS_CONFIG[selectedOrder.status] || STATUS_CONFIG.awaiting_payment;
        const ModalStatusIcon = modalStatusInfo.icon;
        const cleanModalPhone = (selectedOrder.customer_whatsapp || "").replace(/\D/g, "");
        const modalWaHref = cleanModalPhone
          ? `https://wa.me/55${cleanModalPhone}?text=${encodeURIComponent(
              `Olá ${selectedOrder.customer_name || ""}, referente ao seu pedido ${selectedOrder.order_number} na Totem Pro:`
            )}`
          : null;

        return (
          <div className="fixed inset-0 z-50 bg-black/85 backdrop-blur-md flex items-center justify-center p-2 sm:p-4 overflow-y-auto">
            <div className="bg-slate-900 border border-slate-800 rounded-3xl max-w-4xl w-full max-h-[94dvh] flex flex-col overflow-hidden shadow-2xl relative animate-fade-in">
              {/* Cabeçalho Fixo da Ordem de Compra */}
              <div className="flex flex-wrap items-center justify-between gap-3 px-5 sm:px-7 py-4 border-b border-slate-800 bg-slate-900/95 shrink-0">
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-[11px] font-black text-indigo-400 uppercase tracking-wider">
                      Ordem de Compra Completa & Ficha CNC
                    </span>
                    <span
                      className={`px-2.5 py-0.5 rounded-full text-[11px] font-bold border flex items-center gap-1 ${modalStatusInfo.color}`}
                    >
                      <ModalStatusIcon className="w-3 h-3" />
                      <span>{modalStatusInfo.label}</span>
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-3">
                    <h2 className="text-lg sm:text-2xl font-extrabold text-white font-mono">
                      {selectedOrder.order_number}
                    </h2>
                    <span className="text-xs text-slate-400">
                      Emitido em: {new Date(selectedOrder.$createdAt).toLocaleString("pt-BR")}
                    </span>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => handleOpenEditOrder(selectedOrder, "execution")}
                    className="px-3 py-2 rounded-xl bg-gradient-to-r from-amber-500/25 via-indigo-500/20 to-cyan-500/20 hover:from-amber-500/35 hover:to-cyan-500/30 text-amber-200 text-xs font-extrabold flex items-center gap-1.5 border border-amber-400/50 transition-colors cursor-pointer"
                  >
                    <FileText className="w-3.5 h-3.5 text-amber-400" />
                    <span>Ordem de Execução (Fotos & Vídeos)</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleOpenEditOrder(selectedOrder, "all")}
                    className="px-3 py-2 rounded-xl bg-amber-500/15 hover:bg-amber-500/25 text-amber-300 text-xs font-bold flex items-center gap-1.5 border border-amber-500/30 transition-colors cursor-pointer"
                  >
                    <Edit2 className="w-3.5 h-3.5" />
                    <span>Editar Pedido</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setDeletingOrder(selectedOrder)}
                    className="px-3 py-2 rounded-xl bg-rose-500/15 hover:bg-rose-500/25 text-rose-400 text-xs font-bold flex items-center gap-1.5 border border-rose-500/30 transition-colors cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Excluir</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setPrintingProductionOrder(selectedOrder)}
                    className="px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-black flex items-center gap-1.5 shadow-md shadow-emerald-600/20 transition-colors cursor-pointer"
                    title="Imprimir Ordem de Produção sem valor monetário, com opção de escrever orientações e checklist para marcar à caneta"
                  >
                    <Printer className="w-3.5 h-3.5" />
                    <span>Imprimir Ordem de Produção (S/ Valores)</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => window.print()}
                    className="px-3 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-bold flex items-center gap-1.5 border border-slate-700 transition-colors cursor-pointer"
                    title="Imprimir Ordem de Compra e Ficha CNC"
                  >
                    <Printer className="w-3.5 h-3.5 text-cyan-400" />
                    <span className="hidden sm:inline">Imprimir Pedido</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setSelectedOrder(null)}
                    className="w-9 h-9 rounded-xl bg-slate-800 hover:bg-rose-500/20 hover:text-rose-300 flex items-center justify-center text-slate-400 transition-colors cursor-pointer"
                  >
                    ✕
                  </button>
                </div>
              </div>

              {/* Corpo Rolável do Pedido Completo */}
              <div className="flex-1 overflow-y-auto p-4 sm:p-7 space-y-5">
                {/* ORDEM DE EXECUÇÃO & DADOS TÉCNICOS MULTIMÍDIA (FOTOS, VÍDEOS, TEXTO RICO E CHECKLIST) */}
                {modalAddr?.executionOrder && hasExecutionOrderContent(modalAddr.executionOrder) ? (
                  <OrderExecutionViewer
                    orderNumber={selectedOrder.order_number}
                    customerName={selectedOrder.customer_name}
                    executionOrder={modalAddr.executionOrder}
                    onEditClick={() => handleOpenEditOrder(selectedOrder, "execution")}
                  />
                ) : (
                  <div className="p-4 rounded-2xl bg-slate-950/90 border border-dashed border-amber-500/40 flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-center gap-3">
                      <div className="w-10 h-10 rounded-xl bg-amber-500/15 border border-amber-500/30 flex items-center justify-center text-amber-400 shrink-0">
                        <FileText className="w-5 h-5" />
                      </div>
                      <div>
                        <h4 className="text-xs sm:text-sm font-extrabold text-white">
                          Ordem de Execução & Ficha Técnica Multimídia (O.S. CNC)
                        </h4>
                        <p className="text-[11px] text-slate-400">
                          Anexe fotos enviadas pelo cliente, vídeos de demonstração, medidas técnicas em texto rico e checklist de produção.
                        </p>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleOpenEditOrder(selectedOrder, "execution")}
                      className="px-4 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-black text-xs flex items-center gap-1.5 transition-all cursor-pointer shadow-lg shadow-amber-500/20"
                    >
                      <Plus className="w-4 h-4" />
                      <span>Criar Ordem de Execução (Fotos, Vídeos & Texto)</span>
                    </button>
                  </div>
                )}

                {/* LINHA 1: DADOS DO CLIENTE + ENDEREÇO DE ENTREGA E MÉTODO DE ENVIO */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {/* Card 1: Dados do Comprador */}
                  <div className="bg-slate-950 p-4 sm:p-5 rounded-2xl border border-slate-800/90 space-y-3 text-xs">
                    <div className="flex items-center justify-between border-b border-slate-800 pb-2">
                      <h4 className="font-black text-indigo-400 uppercase text-[11px] tracking-wider flex items-center gap-1.5">
                        <Users className="w-3.5 h-3.5" />
                        <span>Dados do Comprador / Faturamento</span>
                      </h4>
                      {modalWaHref && (
                        <a
                          href={modalWaHref}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="px-2.5 py-1 rounded-lg bg-emerald-600/20 hover:bg-emerald-600/30 text-emerald-300 border border-emerald-500/30 font-bold text-[11px] flex items-center gap-1 transition-colors"
                        >
                          <MessageCircle className="w-3 h-3" />
                          <span>WhatsApp</span>
                        </a>
                      )}
                    </div>
                    <div className="space-y-1.5 text-slate-300">
                      <div className="flex justify-between gap-2">
                        <span className="text-slate-500">Nome / Razão Social:</span>
                        <strong className="text-white text-right">{selectedOrder.customer_name}</strong>
                      </div>
                      <div className="flex justify-between gap-2">
                        <span className="text-slate-500">CPF / CNPJ:</span>
                        <strong className="text-slate-200 font-mono">{selectedOrder.customer_document || "—"}</strong>
                      </div>
                      <div className="flex justify-between gap-2">
                        <span className="text-slate-500">E-mail:</span>
                        <span className="text-slate-200 break-all text-right">{selectedOrder.customer_email || "—"}</span>
                      </div>
                      <div className="flex justify-between gap-2">
                        <span className="text-slate-500">WhatsApp / Telefone:</span>
                        <strong className="text-emerald-400">{selectedOrder.customer_whatsapp || "—"}</strong>
                      </div>
                    </div>
                  </div>

                  {/* Card 2: Endereço de Entrega & Método de Frete */}
                  <div className="bg-slate-950 p-4 sm:p-5 rounded-2xl border border-slate-800/90 space-y-3 text-xs">
                    <div className="flex items-center justify-between border-b border-slate-800 pb-2">
                      <h4 className="font-black text-cyan-400 uppercase text-[11px] tracking-wider flex items-center gap-1.5">
                        <MapPin className="w-3.5 h-3.5" />
                        <span>1. Endereço de Entrega & 2. Método de Envio</span>
                      </h4>
                      {modalAddr?.street && (
                        <button
                          type="button"
                          onClick={() =>
                            handleCopyAddress(`modal_${selectedOrder.$id}`, modalAddr, selectedOrder.customer_name)
                          }
                          className="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 font-bold text-[10px] flex items-center gap-1 transition-colors cursor-pointer"
                        >
                          <Copy className="w-3 h-3" />
                          <span>
                            {copiedAddressId === `modal_${selectedOrder.$id}` ? "Endereço Copiado!" : "Copiar Etiqueta"}
                          </span>
                        </button>
                      )}
                    </div>

                    {modalAddr && modalAddr.street ? (
                      <div className="space-y-1 text-slate-300">
                        <p className="font-extrabold text-white text-sm">
                          {modalAddr.street}, nº {modalAddr.number || "S/N"}
                          {modalAddr.complement ? ` (${modalAddr.complement})` : ""}
                        </p>
                        <p className="text-slate-400">
                          Bairro: <strong className="text-slate-200">{modalAddr.neighborhood || "—"}</strong>
                        </p>
                        <p className="text-slate-400">
                          Cidade / UF:{" "}
                          <strong className="text-cyan-300">
                            {modalAddr.city} / {modalAddr.state || "SP"}
                          </strong>{" "}
                          • CEP: <strong className="font-mono text-white">{modalAddr.cep}</strong>
                        </p>
                      </div>
                    ) : (
                      <p className="text-slate-500 italic">Endereço não cadastrado neste pedido.</p>
                    )}

                    {/* Box do Método de Entrega */}
                    <div className="p-3 rounded-xl bg-cyan-950/25 border border-cyan-500/30 flex items-center justify-between gap-3">
                      <div className="space-y-0.5">
                        <span className="text-[10px] uppercase font-extrabold text-cyan-400 block">
                          Método de Entrega Selecionado:
                        </span>
                        <p className="font-extrabold text-white text-xs sm:text-sm">{modalShipping.name}</p>
                        <p className="text-[11px] text-slate-400">
                          {modalShipping.carrier ? `${modalShipping.carrier}` : ""}
                          {modalShipping.deliveryDaysMin && modalShipping.deliveryDaysMax
                            ? ` • Prazo estimado: ${modalShipping.deliveryDaysMin} a ${modalShipping.deliveryDaysMax} dias úteis`
                            : ""}
                        </p>
                      </div>
                      <div className="text-right shrink-0">
                        <span className="text-[10px] text-slate-400 block">Valor do Frete</span>
                        <span className="text-sm font-black text-cyan-300">
                          {selectedOrder.shipping_cents > 0 ? formatBRL(selectedOrder.shipping_cents) : "Grátis"}
                        </span>
                      </div>
                    </div>
                  </div>
                </div>

                {/* Alerta de Observação Geral do Pedido no Modal */}
                {modalAddr?.customerNotes && modalAddr.customerNotes.trim().length > 0 && (
                  <div className="p-4 rounded-2xl bg-gradient-to-r from-amber-500/25 via-rose-500/20 to-amber-500/25 border-2 border-amber-400 space-y-1.5 shadow-lg shadow-amber-500/10">
                    <div className="flex items-center gap-2 text-amber-300 font-black text-xs uppercase tracking-wider">
                      <AlertTriangle className="w-4 h-4 shrink-0" />
                      <span>⚠️ OBSERVAÇÃO GERAL DO PEDIDO / INSTRUÇÃO DO CLIENTE</span>
                    </div>
                    <p className="text-xs sm:text-sm font-extrabold text-white bg-black/40 p-3 rounded-xl border border-amber-400/50 whitespace-pre-wrap">
                      {modalAddr.customerNotes}
                    </p>
                  </div>
                )}

                {/* LINHA 2: DETALHES NA ESCOLHA (ESPELHO COMERCIAL + FOTOS + EQUIPAMENTOS EM DESTAQUE + FICHA TÉCNICA CNC) */}
                <div className="space-y-3">
                  <div className="flex items-center justify-between">
                    <h4 className="font-black text-emerald-400 text-xs uppercase tracking-wider flex items-center gap-1.5">
                      <Package className="w-4 h-4" />
                      <span>
                        3. Detalhes na Escolha do Cliente & Especificações de Usinagem CNC (
                        {selectedOrder.items?.length || 0} item/ns)
                      </span>
                    </h4>
                  </div>

                  <div className="space-y-3.5">
                    {selectedOrder.items?.map((item, idx) => {
                      const sheet = modalSheets[idx] || null;
                      const cabinetImg = getItemCabinetImage(item, sheet);
                      const cabinetCategory = getCabinetCategoryLabel(item.cabinet_name);
                      const alertInfo = getItemAlertInfo(selectedOrder, item, sheet, idx);
                      const modalKitSnapshot =
                        (item as any).kit_items_snapshot ||
                        sheet?.kitItemsSnapshot ||
                        null;
                      const resolvedEq = resolveKitEquipmentSummary({
                        kitItemsSnapshot: modalKitSnapshot,
                        monitorName: item.monitor_name,
                        printerName: item.printer_name,
                        readerName: item.reader_name,
                      });
                      const modalCabPricing = resolveCabinetBasePricing(item.cabinet_name, item.color_name);
                      const modalItemQty = Math.max(1, Number(item.quantity) || 1);
                      const rawModalChecklist: DeliveryChecklistItem[] =
                        Array.isArray((item as any).delivery_checklist) &&
                        (item as any).delivery_checklist.length > 0
                          ? (item as any).delivery_checklist
                          : Array.isArray(sheet?.deliveryChecklist) &&
                            sheet.deliveryChecklist.length > 0
                          ? sheet.deliveryChecklist
                          : buildOrderDeliveryChecklist({
                              cabinetName: item.cabinet_name,
                              colorName: item.color_name,
                              quantity: modalItemQty,
                              kitItemsSnapshot: modalKitSnapshot,
                              monitorName: item.monitor_name,
                              printerName: item.printer_name,
                              readerName: item.reader_name,
                              includeAssemblyService: Boolean(
                                sheet?.assemblyService?.includes("Montagem Especializada") ||
                                  item.monitor_name?.includes("100% Montado")
                              ),
                            });
                      const modalChecklist: DeliveryChecklistItem[] = rawModalChecklist.map((chk) =>
                        chk.id === "chk-cabinet" && (!chk.priceCents || chk.priceCents <= 0)
                          ? {
                              ...chk,
                              priceCents: modalCabPricing.pixCabinetWithColorCents * modalItemQty,
                              badgeLabel: "OBRIGATÓRIO • ESTRUTURA FÍSICA (BASE PIX)",
                            }
                          : chk
                      );
                      const modalToDeliver = modalChecklist.filter((c) => c.included);
                      const modalNotToDeliver = modalChecklist.filter((c) => !c.included);

                      return (
                        <div
                          key={item.$id || idx}
                          className={`p-4 sm:p-5 rounded-2xl border space-y-3.5 text-xs ${
                            alertInfo.hasDeviation
                              ? "bg-amber-950/20 border-2 border-amber-400"
                              : "bg-slate-950 border-slate-800/90"
                          }`}
                        >
                          {/* Cabeçalho do Item com Foto do Gabinete */}
                          <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-800">
                            <div className="flex items-center gap-3">
                              <div className="relative w-16 h-16 sm:w-20 sm:h-20 rounded-xl bg-white p-1.5 border border-slate-700 shrink-0 flex items-center justify-center overflow-hidden shadow-md">
                                <img
                                  src={cabinetImg}
                                  alt={item.cabinet_name}
                                  className="w-full h-full object-contain"
                                />
                                <span className="absolute top-1 left-1 px-1.5 py-0.5 rounded-md bg-slate-950/90 text-white font-black text-[10px] font-mono">
                                  #{idx + 1}
                                </span>
                              </div>
                              <div className="space-y-1">
                                <div className="flex items-center gap-1.5 flex-wrap">
                                  <span className="px-2 py-0.5 rounded-md bg-indigo-500/20 border border-indigo-500/30 text-indigo-300 font-black text-[9px] uppercase tracking-wider inline-block">
                                    {cabinetCategory}
                                  </span>
                                  {resolvedEq.isKit && (
                                    <span
                                      className={`px-2 py-0.5 rounded-md font-black text-[9px] uppercase tracking-wider inline-block border ${
                                        resolvedEq.removedSubItems.length > 0
                                          ? "bg-amber-500/20 border-amber-400/60 text-amber-300"
                                          : "bg-cyan-500/20 border-cyan-500/40 text-cyan-300"
                                      }`}
                                    >
                                      {resolvedEq.removedSubItems.length > 0
                                        ? `⚠️ Kit Personalizado (${resolvedEq.selectedCount} de ${resolvedEq.totalCount} itens • ${resolvedEq.removedSubItems.length} removido(s))`
                                        : `⚡ Kit Completo (${resolvedEq.selectedCount} itens inclusos)`}
                                    </span>
                                  )}
                                </div>
                                <h5 className="font-extrabold text-sm sm:text-base text-white">
                                  {item.quantity}x {item.cabinet_name}
                                </h5>
                                <p className="text-[11px] text-slate-400">
                                  Valor Unitário: <strong className="text-slate-200">{formatBRL(item.unit_price_cents)}</strong>
                                </p>
                              </div>
                            </div>
                            <div className="text-right space-y-1">
                              {alertInfo.hasDeviation && (
                                <span className="px-2.5 py-0.5 rounded-full bg-amber-500/25 border border-amber-400 text-amber-300 font-black text-[10px] uppercase inline-flex items-center gap-1">
                                  <AlertTriangle className="w-3 h-3" />
                                  <span>ITEM FORA DO PADRÃO / OBS</span>
                                </span>
                              )}
                              <div>
                                <span className="text-[10px] text-slate-500 uppercase font-bold block">Subtotal do Item</span>
                                <span className="text-base font-black text-indigo-400 font-mono">
                                  {formatBRL(item.subtotal_cents)}
                                </span>
                              </div>
                            </div>
                          </div>

                          {/* Escolhas do Cliente em Destaque no Configurador */}
                          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
                            <div className="p-3 rounded-xl bg-slate-900 border border-slate-800/80">
                              <span className="text-[10px] font-bold uppercase text-slate-400 block mb-0.5">
                                Acabamento / Cor
                              </span>
                              <strong className="text-white text-xs sm:text-sm">{item.color_name}</strong>
                            </div>
                            <div
                              className={`p-3 rounded-xl border ${
                                resolvedEq.isKit && !resolvedEq.hasMonitorInKit
                                  ? "bg-rose-950/60 border-2 border-rose-500/60"
                                  : alertInfo.isCustomMonitor
                                  ? "bg-amber-500/20 border-2 border-amber-400"
                                  : "bg-cyan-950/60 border-cyan-500/40"
                              }`}
                            >
                              <span
                                className={`text-[10px] font-black uppercase flex items-center gap-1 mb-0.5 ${
                                  resolvedEq.isKit && !resolvedEq.hasMonitorInKit
                                    ? "text-rose-300"
                                    : "text-cyan-300"
                                }`}
                              >
                                <Monitor className="w-3.5 h-3.5" />
                                <span>{resolvedEq.isKit ? "Monitor / PC do Kit" : "Monitor Escolhido"}</span>
                              </span>
                              <strong className="text-white text-xs sm:text-sm block">
                                {resolvedEq.isKit && !resolvedEq.hasMonitorInKit
                                  ? "❌ REMOVIDO PELO CLIENTE (Não enviar tela)"
                                  : resolvedEq.monitorDisplay || item.monitor_name || "Nenhum"}
                              </strong>
                            </div>
                            <div
                              className={`p-3 rounded-xl border ${
                                resolvedEq.isKit && !resolvedEq.hasPrinterInKit
                                  ? "bg-rose-950/60 border-2 border-rose-500/60"
                                  : alertInfo.isCustomPrinter
                                  ? "bg-amber-500/20 border-2 border-amber-400"
                                  : "bg-indigo-950/60 border-indigo-500/40"
                              }`}
                            >
                              <span
                                className={`text-[10px] font-black uppercase flex items-center gap-1 mb-0.5 ${
                                  resolvedEq.isKit && !resolvedEq.hasPrinterInKit
                                    ? "text-rose-300"
                                    : "text-indigo-300"
                                }`}
                              >
                                <Printer className="w-3.5 h-3.5" />
                                <span>{resolvedEq.isKit ? "Impressora do Kit" : "Impressora Escolhida"}</span>
                              </span>
                              <strong className="text-white text-xs sm:text-sm block">
                                {resolvedEq.isKit && !resolvedEq.hasPrinterInKit
                                  ? "❌ REMOVIDA PELO CLIENTE (Não enviar impressora)"
                                  : resolvedEq.printerDisplay || item.printer_name || "Nenhuma"}
                              </strong>
                            </div>
                            <div className="p-3 rounded-xl bg-purple-950/40 border border-purple-500/30">
                              <span className="text-[10px] font-black uppercase text-purple-300 flex items-center gap-1 mb-0.5">
                                <QrCode className="w-3.5 h-3.5" />
                                <span>{resolvedEq.isKit && !resolvedEq.hasReader ? "Acessórios do Kit" : "Leitor / Scanner 2D"}</span>
                              </span>
                              <strong className="text-white text-xs sm:text-sm block">
                                {resolvedEq.hasReader
                                  ? resolvedEq.readerDisplay
                                  : resolvedEq.isKit
                                  ? resolvedEq.accessoriesSummary || "Kit Completo (Coolers + Régua + Cabos)"
                                  : item.reader_name || "Não incluído"}
                              </strong>
                            </div>
                          </div>

                          {/* 📋 CHECKLIST DE ENTREGA / EXPEDIÇÃO NO MODAL */}
                          <div className="p-3.5 rounded-xl bg-slate-900/95 border-2 border-emerald-500/45 space-y-2.5">
                            <div className="flex flex-wrap items-center justify-between gap-2 pb-1.5 border-b border-slate-800">
                              <div className="flex items-center gap-1.5">
                                <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                                <span className="font-black text-emerald-300 uppercase tracking-wider text-[11px]">
                                  📋 CHECKLIST DE ENTREGA / EXPEDIÇÃO — O QUE ENTREGAR JUNTO COM O GABINETE
                                </span>
                              </div>
                              <span className="px-2 py-0.5 rounded-full bg-emerald-500/15 border border-emerald-500/35 text-emerald-300 font-black text-[10px] uppercase">
                                {modalToDeliver.length} {modalToDeliver.length === 1 ? "item para separar" : "itens para separar"}
                              </span>
                            </div>

                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                              {modalToDeliver.map((chk) => (
                                <div
                                  key={chk.id}
                                  className="p-2 rounded-lg bg-emerald-950/40 border border-emerald-500/40 flex items-center justify-between gap-2"
                                >
                                  <div className="flex items-start gap-2 min-w-0">
                                    <span className="w-4 h-4 rounded bg-emerald-500 text-slate-950 font-black text-[10px] flex items-center justify-center shrink-0 mt-0.5">
                                      ✓
                                    </span>
                                    <div className="min-w-0">
                                      <p className="font-extrabold text-white text-xs leading-snug">
                                        {chk.quantity}x {chk.name}
                                      </p>
                                      <span className="text-[9px] font-bold text-emerald-400 uppercase">
                                        {chk.badgeLabel}
                                      </span>
                                    </div>
                                  </div>
                                  {chk.priceCents > 0 ? (
                                    <span className="font-black text-emerald-300 font-mono text-[10px] shrink-0">
                                      {chk.id === "chk-cabinet"
                                        ? formatBRL(chk.priceCents)
                                        : `+${formatBRL(chk.priceCents)}`}
                                    </span>
                                  ) : (
                                    <span className="font-bold text-emerald-400/75 font-mono text-[9px] shrink-0">
                                      Incluso (R$ 0,00)
                                    </span>
                                  )}
                                </div>
                              ))}
                            </div>

                            {modalNotToDeliver.length > 0 && (
                              <div className="pt-2 border-t border-slate-800 space-y-1.5">
                                <span className="text-[10px] font-black uppercase tracking-wider text-rose-400 flex items-center gap-1">
                                  <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                                  <span>
                                    {resolvedEq.isKit
                                      ? "❌ ITENS REMOVIDOS PELO CLIENTE (NÃO SEPARAR E NÃO ENVIAR):"
                                      : "ℹ️ OBSERVAÇÃO DE EXPEDIÇÃO (APENAS GABINETE FÍSICO):"}
                                  </span>
                                </span>
                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                                  {modalNotToDeliver.map((rem) => (
                                    <div
                                      key={rem.id}
                                      className="p-2 rounded-lg bg-rose-950/40 border border-rose-500/45 flex items-center justify-between gap-2"
                                    >
                                      <div className="flex items-start gap-2 min-w-0">
                                        <span className="w-4 h-4 rounded bg-rose-500 text-white font-black text-[10px] flex items-center justify-center shrink-0 mt-0.5">
                                          ✕
                                        </span>
                                        <div className="min-w-0">
                                          <p className="font-bold text-rose-200 text-xs line-through leading-snug">
                                            {rem.name}
                                          </p>
                                          <span className="text-[9px] font-black text-rose-400 uppercase">
                                            {rem.badgeLabel}
                                          </span>
                                        </div>
                                      </div>
                                      {rem.priceCents > 0 && (
                                        <span className="text-[10px] font-mono text-rose-400 line-through shrink-0">
                                          {formatBRL(rem.priceCents)}
                                        </span>
                                      )}
                                    </div>
                                  ))}
                                </div>
                              </div>
                            )}
                          </div>

                          {/* Alerta de Evidência de Item Fora do Padrão / Observação no Modal */}
                          {alertInfo.hasDeviation && (
                            <div className="p-3.5 rounded-xl bg-gradient-to-r from-amber-500/25 via-rose-500/20 to-amber-500/25 border-2 border-amber-400 space-y-2">
                              <div className="flex items-center gap-1.5 text-amber-300 font-black text-xs uppercase tracking-wider">
                                <AlertTriangle className="w-4 h-4 shrink-0" />
                                <span>⚠️ ATENÇÃO PRODUÇÃO: ESPECIFICAÇÃO ESPECIAL / OBSERVAÇÃO</span>
                              </div>
                              {alertInfo.isCustomMonitor && alertInfo.cutoutText && (
                                <div className="p-2.5 rounded-lg bg-black/50 border border-amber-400/50 text-amber-100 font-mono text-xs">
                                  <strong className="text-amber-300 block uppercase text-[10px]">
                                    Medidas do Monitor Sob Medida:
                                  </strong>
                                  {alertInfo.cutoutText}
                                </div>
                              )}
                              {alertInfo.itemNote && (
                                <div className="p-2.5 rounded-lg bg-black/60 border border-rose-400/60 text-white">
                                  <strong className="text-rose-300 block uppercase text-[10px] mb-0.5">
                                    Observação Escrita para este Item:
                                  </strong>
                                  <p className="text-xs sm:text-sm font-extrabold text-amber-200 whitespace-pre-wrap">
                                    {alertInfo.itemNote}
                                  </p>
                                </div>
                              )}
                              {alertInfo.itemAttachments && alertInfo.itemAttachments.length > 0 && (
                                <div className="pt-1 space-y-2">
                                  <strong className="text-cyan-300 block uppercase text-[10px]">
                                    Anexos Técnicos deste Item ({alertInfo.itemAttachments.length}):
                                  </strong>
                                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                                    {alertInfo.itemAttachments.map((att) => (
                                      <div
                                        key={att.id}
                                        className="rounded-xl overflow-hidden bg-slate-950 border border-slate-700"
                                      >
                                        {att.type === "video" ? (
                                          <video
                                            src={att.url}
                                            controls
                                            preload="metadata"
                                            className="w-full h-36 object-cover bg-black"
                                          />
                                        ) : (
                                          <a href={att.url} target="_blank" rel="noopener noreferrer">
                                            <img
                                              src={att.url}
                                              alt={att.caption || att.fileName}
                                              className="w-full h-36 object-cover bg-black hover:opacity-90 transition-opacity"
                                            />
                                          </a>
                                        )}
                                        <div className="p-2 text-[10px] font-bold text-slate-200 truncate">
                                          {att.caption || att.fileName}
                                        </div>
                                      </div>
                                    ))}
                                  </div>
                                </div>
                              )}
                            </div>
                          )}

                          {/* Detalhamento Técnico de Corte Router CNC (se disponível na ficha) */}
                          {sheet && (
                            <div className="p-3 rounded-xl bg-indigo-950/20 border border-indigo-500/25 space-y-2 text-[11px]">
                              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-indigo-500/20 pb-1.5">
                                <span className="font-black text-indigo-300 uppercase text-[10px] tracking-wider">
                                  Gabarito de Usinagem Router CNC — Item #{idx + 1}
                                </span>
                                {sheet.dimensionsMm && (
                                  <span className="font-mono text-slate-300 text-[10px]">
                                    Dimensões Gabinete: {sheet.dimensionsMm.heightMm}×{sheet.dimensionsMm.widthMm}×
                                    {sheet.dimensionsMm.depthMm} mm
                                    {sheet.dimensionsMm.weightKg ? ` • ${sheet.dimensionsMm.weightKg}kg` : ""}
                                  </span>
                                )}
                              </div>

                              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-slate-300">
                                <div>
                                  <span className="text-slate-500 font-semibold block text-[10px]">
                                    Corte de Tela e VESA:
                                  </span>
                                  <p className="text-slate-200">{sheet.screenSpecs?.screenCutoutMm || "—"}</p>
                                  <p className="text-indigo-300 text-[10px]">{sheet.screenSpecs?.vesaPattern || ""}</p>
                                </div>
                                <div>
                                  <span className="text-slate-500 font-semibold block text-[10px]">
                                    Rasgo e Berço de Impressora:
                                  </span>
                                  <p className="text-slate-200">{sheet.printerSpecs?.slotOpeningMm || "—"}</p>
                                  <p className="text-slate-400 text-[10px]">{sheet.printerSpecs?.rollSize || ""}</p>
                                </div>
                                <div>
                                  <span className="text-slate-500 font-semibold block text-[10px]">
                                    Janela de Scanner & Segurança:
                                  </span>
                                  <p className="text-slate-200">{sheet.scannerSpecs?.windowSpecs || "—"}</p>
                                  <p className="text-slate-400 text-[10px]">{sheet.securityLock || ""}</p>
                                </div>
                              </div>
                            </div>
                          )}
                        </div>
                      );
                    })}

                    {/* Valores Adicionais no Modal (se houver) */}
                    {getOrderAdditionalCharges(selectedOrder).length > 0 && (
                      <div className="p-4 rounded-2xl bg-amber-950/25 border-2 border-amber-500/40 space-y-2 text-xs">
                        <div className="flex items-center justify-between border-b border-amber-500/30 pb-2">
                          <span className="font-black text-amber-300 uppercase tracking-wider text-[11px] flex items-center gap-1.5">
                            <Plus className="w-4 h-4" />
                            <span>Valores Adicionais / Serviços Extras ({getOrderAdditionalCharges(selectedOrder).length})</span>
                          </span>
                          <span className="font-black text-amber-300 font-mono text-sm">
                            +{" "}
                            {formatBRL(
                              getOrderAdditionalCharges(selectedOrder).reduce(
                                (s, c) => s + c.amountCents * Math.max(1, c.quantity || 1),
                                0
                              )
                            )}
                          </span>
                        </div>
                        <div className="space-y-1.5">
                          {getOrderAdditionalCharges(selectedOrder).map((chg) => (
                            <div
                              key={chg.id}
                              className="flex items-center justify-between gap-2 p-2.5 rounded-xl bg-slate-950/90 border border-amber-500/30"
                            >
                              <span className="font-bold text-white">
                                {chg.quantity && chg.quantity > 1 ? `${chg.quantity}x ` : ""}{chg.description}
                              </span>
                              <span className="font-black text-amber-300 font-mono">
                                + {formatBRL(chg.amountCents * Math.max(1, chg.quantity || 1))}
                              </span>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                </div>

                {/* LINHA 3: DEMONSTRATIVO FINANCEIRO COMPLETO (O QUE O CLIENTE PAGOU OU FALTA PAGAR) */}
                <div className="p-4 sm:p-5 bg-slate-950 rounded-2xl border border-slate-800 space-y-3 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 pb-2.5">
                    <div>
                      <span className="text-[10px] font-black uppercase tracking-wider text-emerald-400 block">
                        4. Conferência Financeira & Método de Pagamento
                      </span>
                      <div className="flex flex-wrap items-center gap-2 mt-1">
                        <span className="font-extrabold text-white text-sm">
                          {modalPayMethod === "credit_card"
                            ? "Pagamento via Cartão de Crédito (Mercado Pago)"
                            : "Pagamento via PIX à Vista (Mercado Pago)"}
                        </span>
                        <span
                          className={`px-2 py-0.5 rounded-full text-[10px] font-extrabold border ${
                            isOrderConfirmedPaid(selectedOrder)
                              ? "bg-emerald-500/15 text-emerald-300 border-emerald-500/30"
                              : "bg-amber-500/15 text-amber-300 border-amber-500/30"
                          }`}
                        >
                          {isOrderConfirmedPaid(selectedOrder)
                            ? "PAGAMENTO CONFIRMADO / LIQUIDADO"
                            : "AGUARDANDO PAGAMENTO"}
                        </span>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      {!isOrderConfirmedPaid(selectedOrder) && (
                        <button
                          type="button"
                          onClick={() => {
                            const ord = selectedOrder;
                            setSelectedOrder(null);
                            handleOpenEditOrder(ord, "payment_proposal");
                          }}
                          className="px-3 py-1.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-black text-[11px] flex items-center gap-1.5 cursor-pointer"
                        >
                          <Plus className="w-3.5 h-3.5" />
                          <span>Editar Itens / + Valor Adicional & Nova Cobrança</span>
                        </button>
                      )}
                      {selectedOrder.payment?.gateway_payment_id && (
                        <div className="text-left sm:text-right font-mono text-[11px] text-slate-400">
                          <div>Transação MP: #{selectedOrder.payment.gateway_payment_id}</div>
                          {selectedOrder.payment.paid_at && (
                            <div className="text-emerald-400">
                              Pago em: {new Date(selectedOrder.payment.paid_at).toLocaleString("pt-BR")}
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  </div>

                  {(() => {
                    const modalFin = buildOrderFinancialBreakdown({
                      items: (selectedOrder.items || []) as any,
                      sheets: modalSheets as any,
                      additionalCharges: getOrderAdditionalCharges(selectedOrder),
                      discountCents: selectedOrder.discount_cents || modalAddr?.discountCents || 0,
                      couponCode: selectedOrder.coupon_code || modalAddr?.couponCode || null,
                      shippingCents: selectedOrder.shipping_cents || 0,
                      shippingName: modalShipping.name,
                      paymentMethod: modalPayMethod,
                      orderTotalCents: selectedOrder.total_cents,
                    });

                    return (
                      <div className="p-3.5 rounded-xl bg-slate-900/95 border border-amber-500/40 space-y-2 text-xs">
                        <div className="flex flex-wrap items-center justify-between gap-2 pb-1.5 border-b border-slate-800">
                          <span className="font-black text-amber-300 uppercase tracking-wider text-[11px]">
                            🧾 Composição Detalhada do Pedido (Em Ordem):
                          </span>
                          <span className="text-[10px] font-bold text-slate-300">
                            Soma passo a passo dos itens e encargos
                          </span>
                        </div>

                        <div className="space-y-1.5">
                          {modalFin.lines
                            .filter((ln) => !ln.isCardDiff)
                            .map((ln) => (
                              <div
                                key={ln.stepNumber}
                                className="p-2 rounded-lg bg-slate-950 border border-slate-800 flex items-center justify-between gap-2"
                              >
                                <div className="min-w-0">
                                  <p className="font-extrabold text-white text-xs">
                                    <span className="text-amber-400 font-mono mr-1.5">{ln.stepNumber} -</span>
                                    {ln.label}
                                  </p>
                                  {ln.subLabel && (
                                    <p className="text-[10px] text-slate-400 leading-tight mt-0.5">{ln.subLabel}</p>
                                  )}
                                </div>
                                <span
                                  className={`font-black font-mono text-xs shrink-0 ${
                                    ln.isDiscount
                                      ? "text-emerald-400"
                                      : ln.isShipping
                                      ? "text-cyan-300"
                                      : "text-emerald-300"
                                  }`}
                                >
                                  {ln.isDiscount
                                    ? `- ${formatBRL(ln.amountCents)}`
                                    : ln.isAddition || ln.isShipping
                                    ? `+ ${formatBRL(ln.amountCents)}`
                                    : formatBRL(ln.amountCents)}
                                </span>
                              </div>
                            ))}

                          <div className="p-2 rounded-lg bg-emerald-950/35 border border-emerald-500/35 flex items-center justify-between gap-2">
                            <span className="font-black text-emerald-300 text-xs uppercase">
                              ⚡ Total na Tabela PIX à Vista:
                            </span>
                            <span className="font-black font-mono text-sm text-emerald-400 shrink-0">
                              {formatBRL(modalFin.pixTotalCents)}
                            </span>
                          </div>

                          {modalFin.isCreditCard &&
                            modalFin.lines
                              .filter((ln) => ln.isCardDiff)
                              .map((ln) => (
                                <div
                                  key={ln.stepNumber}
                                  className="p-2.5 rounded-lg bg-blue-950/50 border border-blue-500/45 flex items-center justify-between gap-2"
                                >
                                  <div className="min-w-0">
                                    <p className="font-extrabold text-blue-200 text-xs">
                                      <span className="text-blue-400 font-mono mr-1.5">{ln.stepNumber} -</span>
                                      {ln.label}
                                    </p>
                                    {ln.subLabel && (
                                      <p className="text-[10px] text-blue-300/85 leading-tight mt-0.5">{ln.subLabel}</p>
                                    )}
                                  </div>
                                  <span className="font-black font-mono text-sm text-blue-300 shrink-0">
                                    + {formatBRL(ln.amountCents)}
                                  </span>
                                </div>
                              ))}
                        </div>
                      </div>
                    );
                  })()}

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-1">
                    <div className="p-3 rounded-xl bg-slate-900 border border-slate-800">
                      <span className="text-slate-400 text-[11px] block">Subtotal dos Produtos (+ Adicionais)</span>
                      <span className="text-base font-extrabold text-white font-mono">
                        {formatBRL(selectedOrder.subtotal_cents)}
                      </span>
                    </div>
                    <div className="p-3 rounded-xl bg-slate-900 border border-slate-800">
                      <span className="text-slate-400 text-[11px] block">
                        Frete ({modalShipping.name})
                      </span>
                      <span className="text-base font-extrabold text-cyan-300 font-mono">
                        {selectedOrder.shipping_cents > 0 ? `+ ${formatBRL(selectedOrder.shipping_cents)}` : "R$ 0,00"}
                      </span>
                    </div>
                    <div
                      className={`p-3 rounded-xl border ${
                        isOrderConfirmedPaid(selectedOrder)
                          ? "bg-emerald-950/30 border-emerald-500/30"
                          : "bg-amber-950/30 border-amber-500/40"
                      }`}
                    >
                      <span
                        className={`text-[11px] font-bold block ${
                          isOrderConfirmedPaid(selectedOrder) ? "text-emerald-300" : "text-amber-300"
                        }`}
                      >
                        {isOrderConfirmedPaid(selectedOrder)
                          ? "Valor Total Pago pelo Cliente"
                          : "Valor Total a Receber (Aguardando Pagto)"}
                      </span>
                      <span
                        className={`text-xl font-black font-mono ${
                          isOrderConfirmedPaid(selectedOrder) ? "text-emerald-400" : "text-amber-400"
                        }`}
                      >
                        {formatBRL(selectedOrder.total_cents)}
                      </span>
                    </div>
                  </div>
                </div>

                {/* Avaliação e Precificação de Personalização Especial (Engenharia CNC) */}
                {selectedOrder.status === "awaiting_custom_analysis" ||
                selectedOrder.status === "custom_approved" ||
                selectedOrder.order_number.startsWith("CUST-") ? (
                  <div className="p-5 rounded-2xl bg-indigo-950/30 border border-indigo-500/30 space-y-4">
                    <div className="flex items-center gap-2">
                      <Wrench className="w-5 h-5 text-indigo-400" />
                      <h4 className="font-extrabold text-white text-sm">
                        Painel do Engenheiro CNC — Avaliação de Gabarito & Corte
                      </h4>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                      <div>
                        <label className="block text-slate-400 font-semibold mb-1">
                          Acréscimo de Usinagem CNC (R$)
                        </label>
                        <input
                          type="number"
                          placeholder="Ex: 280.00"
                          defaultValue={(selectedOrder.total_cents - selectedOrder.subtotal_cents) / 100 || 0}
                          id="custom_adj_input"
                          className="w-full px-3 py-2 bg-slate-950 border border-slate-700 rounded-xl text-white font-bold"
                        />
                      </div>
                      <div>
                        <label className="block text-slate-400 font-semibold mb-1">
                          Parecer Técnico de Engenharia
                        </label>
                        <input
                          type="text"
                          placeholder="Ex: Viável corte sob medida com folga +1.5mm"
                          defaultValue="Viável usinagem e fixação com gabarito especial."
                          id="custom_notes_input"
                          className="w-full px-3 py-2 bg-slate-950 border border-slate-700 rounded-xl text-white text-xs"
                        />
                      </div>
                    </div>

                    <div className="flex flex-col sm:flex-row gap-2 pt-2">
                      <button
                        onClick={async () => {
                          const adjInput = document.getElementById("custom_adj_input") as HTMLInputElement;
                          const notesInput = document.getElementById("custom_notes_input") as HTMLInputElement;
                          const adjVal = Math.round(parseFloat(adjInput?.value || "0") * 100);
                          const notesVal = notesInput?.value || "";

                          const res = await fetch(`/api/customizations/${selectedOrder.$id}`, {
                            method: "PATCH",
                            headers: { "Content-Type": "application/json" },
                            body: JSON.stringify({
                              feasibility: "approved",
                              customAdjustmentCents: adjVal,
                              engineeringNotes: notesVal,
                            }),
                          });
                          const json = await res.json();
                          if (json.ok) {
                            addAuditLog(
                              "Aprovação de Orçamento Especial",
                              selectedOrder.order_number,
                              `Aprovado com acréscimo de ${formatBRL(adjVal)}`
                            );
                            loadOrders();
                            setSelectedOrder(null);
                          }
                        }}
                        className="flex-1 py-2.5 bg-emerald-600 hover:bg-emerald-500 text-white font-bold rounded-xl text-xs flex items-center justify-center gap-1.5 transition-all shadow-md shadow-emerald-600/20"
                      >
                        <CheckCircle2 className="w-4 h-4" />
                        <span>Aprovar Orçamento e Liberar ao Cliente</span>
                      </button>

                      <button
                        onClick={async () => {
                          const res = await fetch(`/api/customizations/${selectedOrder.$id}`, {
                            method: "PATCH",
                            headers: { "Content-Type": "application/json" },
                            body: JSON.stringify({
                              feasibility: "rejected",
                              customAdjustmentCents: 0,
                              engineeringNotes: "Inviável dimensionalmente para este padrão de gabinete.",
                            }),
                          });
                          const json = await res.json();
                          if (json.ok) {
                            addAuditLog("Recusa de Orçamento Especial", selectedOrder.order_number, "Inviável");
                            loadOrders();
                            setSelectedOrder(null);
                          }
                        }}
                        className="px-4 py-2.5 bg-rose-600/20 hover:bg-rose-600/30 text-rose-400 border border-rose-500/30 font-bold rounded-xl text-xs transition-all"
                      >
                        Recusar Inviável
                      </button>
                    </div>
                  </div>
                ) : null}
              </div>

              {/* Rodapé Fixo do Modal */}
              <div className="px-5 sm:px-7 py-3.5 border-t border-slate-800 bg-slate-900/95 flex items-center justify-between gap-3 shrink-0">
                <div className="text-xs text-slate-400">
                  Alterar status do pedido:{" "}
                  <select
                    value={selectedOrder.status}
                    onChange={(e) => handleUpdateOrderStatus(selectedOrder.$id, e.target.value)}
                    className="ml-1.5 bg-slate-950 border border-slate-700 text-xs rounded-lg px-2.5 py-1.5 text-white font-bold focus:outline-none focus:border-indigo-500 cursor-pointer"
                  >
                    {Object.entries(STATUS_CONFIG).map(([k, cfg]) => (
                      <option key={k} value={k}>
                        {cfg.label}
                      </option>
                    ))}
                  </select>
                </div>

                <button
                  onClick={() => setSelectedOrder(null)}
                  className="px-6 py-2.5 bg-slate-800 hover:bg-slate-700 text-white font-bold rounded-xl text-xs transition-all cursor-pointer"
                >
                  Fechar Pedido
                </button>
              </div>
            </div>
          </div>
        );
      })()}

      {/* ======================================================== */}
      {/* MODAL: EDIÇÃO COMPLETA DO PEDIDO + ORDEM DE EXECUÇÃO MULTIMÍDIA */}
      {/* ======================================================== */}
      {editingOrder && editOrderForm && (
        <div className="fixed inset-0 z-50 bg-black/85 backdrop-blur-md flex items-center justify-center p-2 sm:p-4 overflow-y-auto">
          <form
            onSubmit={handleSaveOrderEdit}
            className="bg-slate-900 border border-slate-800 rounded-3xl max-w-5xl w-full max-h-[95dvh] flex flex-col overflow-hidden shadow-2xl relative animate-fade-in"
          >
            {/* Header Fixo */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-5 sm:px-7 py-4 border-b border-slate-800 bg-slate-900/95 shrink-0">
              <div>
                <span className="text-[11px] font-black text-amber-400 uppercase tracking-wider flex items-center gap-1.5">
                  <Edit2 className="w-3.5 h-3.5" />
                  <span>Edição Administrativa & Ordem de Execução Técnica (O.S.)</span>
                </span>
                <h2 className="text-lg sm:text-xl font-extrabold text-white font-mono mt-0.5">
                  {editingOrder.order_number} — {editOrderForm.customer_name}
                </h2>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {/* Seletor rápido de modo no modal */}
                <div className="flex flex-wrap items-center bg-slate-950 p-1 rounded-xl border border-slate-800 gap-1">
                  <button
                    type="button"
                    onClick={() => setEditModalFocusSection("payment_proposal")}
                    className={`px-3 py-1.5 rounded-lg text-[11px] font-extrabold flex items-center gap-1.5 transition-all cursor-pointer ${
                      editModalFocusSection === "payment_proposal"
                        ? "bg-amber-500 text-slate-950 shadow-md"
                        : "text-slate-300 hover:text-white"
                    }`}
                  >
                    <CreditCard className="w-3.5 h-3.5" />
                    <span>Itens, Desconto/Acréscimo & Nova Cobrança</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setEditModalFocusSection("execution")}
                    className={`px-3 py-1.5 rounded-lg text-[11px] font-extrabold flex items-center gap-1.5 transition-all cursor-pointer ${
                      editModalFocusSection === "execution"
                        ? "bg-emerald-500 text-slate-950 shadow-md"
                        : "text-slate-300 hover:text-white"
                    }`}
                  >
                    <FileText className="w-3.5 h-3.5" />
                    <span>Ordem de Execução (Fotos & Vídeos)</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setEditModalFocusSection("all")}
                    className={`px-3 py-1.5 rounded-lg text-[11px] font-extrabold flex items-center gap-1.5 transition-all cursor-pointer ${
                      editModalFocusSection === "all"
                        ? "bg-indigo-600 text-white shadow-md"
                        : "text-slate-300 hover:text-white"
                    }`}
                  >
                    <Edit2 className="w-3.5 h-3.5" />
                    <span>Pedido Completo (Tudo)</span>
                  </button>
                </div>

                <button
                  type="button"
                  onClick={() =>
                    setPrintingProductionOrder({
                      ...editingOrder,
                      customer_name: editOrderForm.customer_name,
                      customer_document: editOrderForm.customer_document,
                      customer_email: editOrderForm.customer_email,
                      customer_whatsapp: editOrderForm.customer_whatsapp,
                      delivery_address_json: JSON.stringify({
                        ...(getOrderAddress(editingOrder) || {}),
                        cep: editOrderForm.cep,
                        street: editOrderForm.street,
                        number: editOrderForm.number,
                        complement: editOrderForm.complement,
                        neighborhood: editOrderForm.neighborhood,
                        city: editOrderForm.city,
                        state: editOrderForm.state,
                        customerNotes: editOrderForm.order_notes,
                        executionOrder: editOrderForm.execution_order,
                        shippingMethod: {
                          name: editOrderForm.shipping_name,
                          carrier: editOrderForm.shipping_carrier,
                          priceCents: editOrderForm.shipping_cents,
                        },
                      }),
                      items: editOrderForm.items as any,
                    })
                  }
                  className="px-3 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-black text-[11px] flex items-center gap-1.5 shadow-md shadow-emerald-600/20 transition-all cursor-pointer"
                  title="Imprimir Ordem de Produção sem valor monetário, com opção de escrever orientações e checklist de todos os detalhes para marcar à caneta"
                >
                  <Printer className="w-3.5 h-3.5" />
                  <span>Imprimir Ordem de Produção (S/ Preços)</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setEditingOrder(null);
                    setEditOrderForm(null);
                  }}
                  className="w-9 h-9 rounded-xl bg-slate-800 hover:bg-rose-500/20 hover:text-rose-300 flex items-center justify-center text-slate-400 transition-colors cursor-pointer"
                >
                  ✕
                </button>
              </div>
            </div>

            {/* Corpo Rolável do Formulário */}
            <div className="flex-1 overflow-y-auto p-4 sm:p-7 space-y-6 text-xs">
              {/* ===================================================================== */}
              {/* BLOCO PRINCIPAL: EDITOR POTENTE DE ORDEM DE EXECUÇÃO (TEXTO, FOTOS E VÍDEOS) */}
              {/* ===================================================================== */}
              {editModalFocusSection !== "payment_proposal" && (
                <OrderExecutionEditor
                  orderNumber={editingOrder.order_number}
                  value={editOrderForm.execution_order}
                  onChange={(nextExecutionOrder) =>
                    setEditOrderForm({
                      ...editOrderForm,
                      execution_order: nextExecutionOrder,
                    })
                  }
                />
              )}

              {editModalFocusSection === "execution" && (
                <div className="p-3.5 rounded-2xl bg-slate-950 border border-slate-800 flex flex-wrap items-center justify-between gap-3">
                  <p className="text-slate-400 text-xs">
                    Deseja editar itens, adicionar valores extras com descrição específica ou gerar uma nova condição de pagamento?
                  </p>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setEditModalFocusSection("payment_proposal")}
                      className="px-3.5 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-black text-xs flex items-center gap-1.5 transition-colors cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>Editar Itens / + Valores Adicionais & Nova Cobrança</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setEditModalFocusSection("all")}
                      className="px-3.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-indigo-300 font-bold text-xs flex items-center gap-1.5 transition-colors cursor-pointer"
                    >
                      <Edit2 className="w-3.5 h-3.5" />
                      <span>Mostrar Todos os Campos</span>
                    </button>
                  </div>
                </div>
              )}

              {editModalFocusSection === "all" && (
                <>
                  {/* 1. Status, Pagamento e Observação Geral de Alerta */}
                  <div className="p-4 rounded-2xl bg-slate-950 border border-slate-800 space-y-3">
                    <h4 className="font-black text-indigo-400 uppercase text-[11px] tracking-wider">
                      Status, Pagamento & Alerta Geral de Produção
                    </h4>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className="block text-slate-400 font-semibold mb-1">Status do Pedido</label>
                        <select
                          value={editOrderForm.status}
                          onChange={(e) => setEditOrderForm({ ...editOrderForm, status: e.target.value })}
                          className="w-full px-3 py-2 bg-slate-900 border border-slate-800 rounded-xl text-white font-bold focus:outline-none focus:border-indigo-500"
                        >
                          {Object.entries(STATUS_CONFIG).map(([k, cfg]) => (
                            <option key={k} value={k}>
                              {cfg.label}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label className="block text-slate-400 font-semibold mb-1">Método de Pagamento</label>
                        <select
                          value={editOrderForm.payment_method}
                          onChange={(e) => {
                            const nextMethod = e.target.value as "pix" | "credit_card";
                            const { basePixTotalCents, safeCardTotalCents } = resolveEditFormPixAndCardTotals(editOrderForm);
                            setEditOrderForm({
                              ...editOrderForm,
                              payment_method: nextMethod,
                              total_cents: nextMethod === "credit_card" ? safeCardTotalCents : basePixTotalCents,
                              subtotal_cents: Math.max(
                                0,
                                (nextMethod === "credit_card" ? safeCardTotalCents : basePixTotalCents) -
                                  (Number(editOrderForm.shipping_cents) || 0)
                              ),
                            });
                          }}
                          className="w-full px-3 py-2 bg-slate-900 border border-slate-800 rounded-xl text-white font-bold focus:outline-none focus:border-indigo-500"
                        >
                          <option value="pix">PIX à Vista</option>
                          <option value="credit_card">Cartão de Crédito</option>
                        </select>
                      </div>
                    </div>

                    <div className="p-3 rounded-xl bg-amber-950/20 border border-amber-500/40 space-y-1.5">
                      <label className="block text-amber-300 font-extrabold uppercase text-[10px] tracking-wider flex items-center gap-1.5">
                        <AlertTriangle className="w-3.5 h-3.5" />
                        <span>⚠️ Observação Geral do Pedido / Instrução em Destaque para Fábrica ou Expedição:</span>
                      </label>
                      <textarea
                        rows={2}
                        value={editOrderForm.order_notes}
                        onChange={(e) => setEditOrderForm({ ...editOrderForm, order_notes: e.target.value })}
                        placeholder="Se preenchido, ficará em evidência máxima (alerta amarelo/vermelho) no card do pedido para evitar qualquer erro na entrega..."
                        className="w-full px-3 py-2 bg-slate-950 border border-amber-500/40 rounded-xl text-white placeholder-slate-500 focus:outline-none focus:border-amber-400"
                      />
                    </div>
                  </div>

                  {/* 2. Dados do Cliente & Endereço de Entrega */}
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div className="p-4 rounded-2xl bg-slate-950 border border-slate-800 space-y-3">
                      <h4 className="font-black text-indigo-400 uppercase text-[11px] tracking-wider">
                        1. Dados do Cliente
                      </h4>
                      <div className="space-y-2.5">
                        <div>
                          <label className="block text-slate-400 font-semibold mb-1">Nome / Razão Social</label>
                          <input
                            type="text"
                            value={editOrderForm.customer_name}
                            onChange={(e) => setEditOrderForm({ ...editOrderForm, customer_name: e.target.value })}
                            className="w-full px-3 py-2 bg-slate-900 border border-slate-800 rounded-xl text-white"
                            required
                          />
                        </div>
                        <div>
                          <label className="block text-slate-400 font-semibold mb-1">CPF / CNPJ</label>
                          <input
                            type="text"
                            value={editOrderForm.customer_document}
                            onChange={(e) => setEditOrderForm({ ...editOrderForm, customer_document: e.target.value })}
                            className="w-full px-3 py-2 bg-slate-900 border border-slate-800 rounded-xl text-white font-mono"
                          />
                        </div>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                          <div>
                            <label className="block text-slate-400 font-semibold mb-1">WhatsApp</label>
                            <input
                              type="text"
                              value={editOrderForm.customer_whatsapp}
                              onChange={(e) => setEditOrderForm({ ...editOrderForm, customer_whatsapp: e.target.value })}
                              className="w-full px-3 py-2 bg-slate-900 border border-slate-800 rounded-xl text-white"
                            />
                          </div>
                          <div>
                            <label className="block text-slate-400 font-semibold mb-1">E-mail</label>
                            <input
                              type="email"
                              value={editOrderForm.customer_email}
                              onChange={(e) => setEditOrderForm({ ...editOrderForm, customer_email: e.target.value })}
                              className="w-full px-3 py-2 bg-slate-900 border border-slate-800 rounded-xl text-white"
                            />
                          </div>
                        </div>
                      </div>
                    </div>

                    <div className="p-4 rounded-2xl bg-slate-950 border border-slate-800 space-y-3">
                      <h4 className="font-black text-cyan-400 uppercase text-[11px] tracking-wider">
                        Endereço de Entrega
                      </h4>
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                        <div>
                          <label className="block text-slate-400 font-semibold mb-1">CEP</label>
                          <input
                            type="text"
                            value={editOrderForm.cep}
                            onChange={(e) => setEditOrderForm({ ...editOrderForm, cep: e.target.value })}
                            className="w-full px-3 py-2 bg-slate-900 border border-slate-800 rounded-xl text-white font-mono"
                          />
                        </div>
                        <div className="sm:col-span-2">
                          <label className="block text-slate-400 font-semibold mb-1">Rua / Logradouro</label>
                          <input
                            type="text"
                            value={editOrderForm.street}
                            onChange={(e) => setEditOrderForm({ ...editOrderForm, street: e.target.value })}
                            className="w-full px-3 py-2 bg-slate-900 border border-slate-800 rounded-xl text-white"
                          />
                        </div>
                      </div>
                      <div className="grid grid-cols-3 gap-2">
                        <div>
                          <label className="block text-slate-400 font-semibold mb-1">Número</label>
                          <input
                            type="text"
                            value={editOrderForm.number}
                            onChange={(e) => setEditOrderForm({ ...editOrderForm, number: e.target.value })}
                            className="w-full px-3 py-2 bg-slate-900 border border-slate-800 rounded-xl text-white"
                          />
                        </div>
                        <div className="col-span-2">
                          <label className="block text-slate-400 font-semibold mb-1">Complemento</label>
                          <input
                            type="text"
                            value={editOrderForm.complement}
                            onChange={(e) => setEditOrderForm({ ...editOrderForm, complement: e.target.value })}
                            className="w-full px-3 py-2 bg-slate-900 border border-slate-800 rounded-xl text-white"
                          />
                        </div>
                      </div>
                      <div className="grid grid-cols-5 gap-2">
                        <div className="col-span-2">
                          <label className="block text-slate-400 font-semibold mb-1">Bairro</label>
                          <input
                            type="text"
                            value={editOrderForm.neighborhood}
                            onChange={(e) => setEditOrderForm({ ...editOrderForm, neighborhood: e.target.value })}
                            className="w-full px-3 py-2 bg-slate-900 border border-slate-800 rounded-xl text-white"
                          />
                        </div>
                        <div className="col-span-2">
                          <label className="block text-slate-400 font-semibold mb-1">Cidade</label>
                          <input
                            type="text"
                            value={editOrderForm.city}
                            onChange={(e) => setEditOrderForm({ ...editOrderForm, city: e.target.value })}
                            className="w-full px-3 py-2 bg-slate-900 border border-slate-800 rounded-xl text-white"
                          />
                        </div>
                        <div>
                          <label className="block text-slate-400 font-semibold mb-1">UF</label>
                          <input
                            type="text"
                            maxLength={2}
                            value={editOrderForm.state}
                            onChange={(e) => setEditOrderForm({ ...editOrderForm, state: e.target.value.toUpperCase() })}
                            className="w-full px-3 py-2 bg-slate-900 border border-slate-800 rounded-xl text-white uppercase font-mono"
                          />
                        </div>
                      </div>
                    </div>
                  </div>
                </>
              )}

              {(editModalFocusSection === "payment_proposal" || editModalFocusSection === "all") && (() => {
                const { basePixTotalCents, safeCardTotalCents, sim } = resolveEditFormPixAndCardTotals(editOrderForm);
                return (
                <>
                  {/* 3. Método de Entrega & Valores Financeiros + Proteção de Taxa Cartão MP */}
                  <div className="p-4 rounded-2xl bg-slate-950 border border-slate-800 space-y-3.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h4 className="font-black text-cyan-400 uppercase text-[11px] tracking-wider">
                        Modalidade de Frete & Totais do Pedido (PIX vs Cartão Seguro MP)
                      </h4>
                      <button
                        type="button"
                        onClick={() => setEditOrderForm(recalculateEditFormTotals(editOrderForm))}
                        className="px-2.5 py-1 rounded-lg bg-indigo-500/20 hover:bg-indigo-500/30 text-indigo-300 border border-indigo-500/30 font-bold text-[10px] cursor-pointer"
                      >
                        🔄 Recalcular Total (Itens + Valores Adicionais + Frete)
                      </button>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
                      <div className="lg:col-span-2">
                        <label className="block text-slate-400 font-semibold mb-1">Modalidade de Frete (PAC, SEDEX, etc.)</label>
                        <input
                          type="text"
                          value={editOrderForm.shipping_name}
                          onChange={(e) => setEditOrderForm({ ...editOrderForm, shipping_name: e.target.value })}
                          placeholder="Ex: PAC (Correios) ou SEDEX (Correios)"
                          className="w-full px-3 py-2 bg-slate-900 border border-slate-800 rounded-xl text-white font-bold"
                        />
                      </div>
                      <div>
                        <label className="block text-slate-400 font-semibold mb-1">Valor do Frete (R$)</label>
                        <input
                          type="number"
                          step="0.01"
                          value={(editOrderForm.shipping_cents / 100).toFixed(2)}
                          onChange={(e) => {
                            const nextShip = Math.round((parseFloat(e.target.value) || 0) * 100);
                            setEditOrderForm(
                              recalculateEditFormTotals({
                                ...editOrderForm,
                                shipping_cents: nextShip,
                              })
                            );
                          }}
                          className="w-full px-3 py-2 bg-slate-900 border border-slate-800 rounded-xl text-cyan-300 font-mono font-bold"
                        />
                      </div>
                      <div>
                        <label className="block text-emerald-400 font-bold mb-1">
                          Valor PIX / Líquido a Receber (R$)
                        </label>
                        <input
                          type="number"
                          step="0.01"
                          value={(basePixTotalCents / 100).toFixed(2)}
                          onChange={(e) => {
                            const nextPixCents = Math.max(0, Math.round((parseFloat(e.target.value) || 0) * 100));
                            const nextCardCents = calculateSafeCardChargeCents(nextPixCents);
                            const isCard = editOrderForm.payment_method === "credit_card";
                            const nextTotal = isCard ? nextCardCents : nextPixCents;
                            setEditOrderForm({
                              ...editOrderForm,
                              total_cents: nextTotal,
                              subtotal_cents: Math.max(0, nextTotal - (Number(editOrderForm.shipping_cents) || 0)),
                            });
                          }}
                          className="w-full px-3 py-2 bg-emerald-950/30 border border-emerald-500/40 rounded-xl text-emerald-300 font-mono font-black"
                        />
                      </div>
                      <div>
                        <label className="block text-amber-300 font-bold mb-1">
                          Total no Cartão Seguro ÷ 0,95 (R$)
                        </label>
                        <input
                          type="number"
                          step="0.01"
                          value={(safeCardTotalCents / 100).toFixed(2)}
                          onChange={(e) => {
                            const nextCardCents = Math.max(0, Math.round((parseFloat(e.target.value) || 0) * 100));
                            setEditOrderForm({
                              ...editOrderForm,
                              payment_method: "credit_card",
                              total_cents: nextCardCents,
                              subtotal_cents: Math.max(0, nextCardCents - (Number(editOrderForm.shipping_cents) || 0)),
                            });
                          }}
                          className="w-full px-3 py-2 bg-amber-950/40 border border-amber-500/40 rounded-xl text-amber-300 font-mono font-black"
                        />
                      </div>
                    </div>

                    {/* PAINEL DE PROTEÇÃO DE TAXA DO CARTÃO MERCADO PAGO (4,98% VENDEDOR + 20,65% PARCELADO CLIENTE) */}
                    <div className="p-3.5 rounded-xl bg-gradient-to-r from-blue-950/50 via-slate-900 to-emerald-950/40 border border-blue-500/40 space-y-2.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-[11px] font-black text-blue-300 uppercase tracking-wider flex items-center gap-1.5">
                          <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0" />
                          <span>
                            Auditoria de Cobrança Segura no Cartão Parcelado (Mercado Pago • Recebimento 100% do PIX à Vista)
                          </span>
                        </span>
                        <span className="px-2 py-0.5 rounded-md bg-emerald-500/20 border border-emerald-500/40 text-emerald-300 font-black text-[10px]">
                          Fórmula Ativa: Valor PIX ÷ 0,95 (Cobre 4,98% MP + Folga)
                        </span>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2 text-[11px]">
                        <div className="p-2.5 rounded-xl bg-slate-950/90 border border-emerald-500/30">
                          <span className="text-[10px] font-bold text-slate-400 uppercase block">
                            1. Sua Meta (Valor PIX)
                          </span>
                          <span className="text-sm font-black text-emerald-400 font-mono">
                            {formatBRL(sim.pixTargetCents)}
                          </span>
                          <span className="text-[10px] text-slate-400 block mt-0.5">
                            Valor base à vista desejado
                          </span>
                        </div>

                        <div className="p-2.5 rounded-xl bg-slate-950/90 border border-blue-500/40">
                          <span className="text-[10px] font-bold text-blue-300 uppercase block">
                            2. Cobrar no Link Cartão
                          </span>
                          <span className="text-sm font-black text-white font-mono">
                            {formatBRL(sim.safeCardChargeCents)}
                          </span>
                          <span className="text-[10px] text-blue-300 font-bold block mt-0.5">
                            + {formatBRL(sim.cardProtectionAdditionCents)} (+5,26% proteção)
                          </span>
                        </div>

                        <div className="p-2.5 rounded-xl bg-slate-950/90 border border-rose-500/30">
                          <span className="text-[10px] font-bold text-rose-300 uppercase block">
                            3. Taxa Vendedor MP (4,98%)
                          </span>
                          <span className="text-sm font-black text-rose-400 font-mono">
                            - {formatBRL(sim.mpSellerFeeCents)}
                          </span>
                          <span className="text-[10px] text-slate-400 block mt-0.5">
                            Desconto à vista do MP
                          </span>
                        </div>

                        <div className="p-2.5 rounded-xl bg-emerald-950/40 border-2 border-emerald-500/50">
                          <span className="text-[10px] font-black text-emerald-300 uppercase block">
                            4. Você Recebe Líquido
                          </span>
                          <span className="text-sm font-black text-emerald-300 font-mono">
                            {formatBRL(sim.netReceivedCents)} ✅
                          </span>
                          <span className="text-[10px] text-emerald-400 font-bold block mt-0.5">
                            100% do PIX garantido na hora
                          </span>
                        </div>

                        <div className="p-2.5 rounded-xl bg-slate-950/90 border border-indigo-500/30">
                          <span className="text-[10px] font-bold text-indigo-300 uppercase block">
                            5. Cliente em 10x no MP
                          </span>
                          <span className="text-sm font-black text-indigo-300 font-mono">
                            10x {formatBRL(sim.buyer10xInstallmentCents)}
                          </span>
                          <span className="text-[10px] text-slate-400 block mt-0.5">
                            Total cliente: {formatBRL(sim.buyer10xTotalCents)}
                          </span>
                        </div>
                      </div>

                      <p className="text-[11px] text-slate-300 leading-relaxed">
                        💡 <strong>Por que cobrar {formatBRL(sim.safeCardChargeCents)} no Cartão?</strong> Se você cobrasse{" "}
                        <strong className="text-amber-300">{formatBRL(sim.pixTargetCents)}</strong> direto no link de cartão, o Mercado Pago descontaria{" "}
                        <strong className="text-rose-400">- {formatBRL(sim.ifChargedWithoutProtectionFeeCents)} (4,98%)</strong> e você receberia apenas{" "}
                        <strong className="text-rose-300">{formatBRL(sim.ifChargedWithoutProtectionNetCents)}</strong>. Com o cálculo protegido ({" "}
                        <strong className="text-white">{formatBRL(sim.safeCardChargeCents)}</strong>), você recebe na hora{" "}
                        <strong className="text-emerald-400">{formatBRL(sim.netReceivedCents)}</strong>!
                      </p>
                    </div>
                  </div>

                  {/* ===================================================================== */}
                  {/* 3.B DESCONTOS (-) E ACRÉSCIMOS (+) COM DESCRIÇÃO DO MOTIVO (TOPO DO MODAL) */}
                  {/* ===================================================================== */}
                  <div className="p-4 sm:p-5 rounded-2xl bg-gradient-to-r from-emerald-950/30 via-slate-950 to-amber-950/25 border-2 border-amber-500/45 space-y-3.5 shadow-lg">
                    <div className="flex flex-wrap items-center justify-between gap-2.5">
                      <div>
                        <h4 className="font-black text-amber-300 uppercase text-xs tracking-wider flex items-center gap-1.5">
                          <Tag className="w-4 h-4 text-emerald-400" />
                          <span>
                            🏷️ Descontos (-) & Acréscimos (+) com Descrição do Motivo (
                            {editOrderForm.additional_charges.length + (editOrderForm.discount_cents > 0 ? 1 : 0)})
                          </span>
                        </h4>
                        <p className="text-[11px] text-slate-300 mt-0.5">
                          Adicione ou remova <strong>Desconto (-)</strong> ou <strong>Acréscimo (+)</strong> informando a descrição do motivo. O valor PIX e o Cartão Seguro recalculam na hora.
                        </p>
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            const nextCharges: OrderAdditionalCharge[] = [
                              ...editOrderForm.additional_charges,
                              {
                                id: `disc_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
                                type: "discount",
                                description: "Desconto comercial autorizado",
                                amountCents: 10000,
                                quantity: 1,
                              },
                            ];
                            setEditOrderForm(
                              recalculateEditFormTotals({
                                ...editOrderForm,
                                additional_charges: nextCharges,
                              })
                            );
                          }}
                          className="px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-black text-xs flex items-center gap-1.5 shadow-md shadow-emerald-600/20 cursor-pointer"
                        >
                          <span>➖ + Adicionar Desconto (-) com Motivo</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => {
                            const nextCharges: OrderAdditionalCharge[] = [
                              ...editOrderForm.additional_charges,
                              {
                                id: `chg_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
                                type: "addition",
                                description: "",
                                amountCents: 0,
                                quantity: 1,
                              },
                            ];
                            setEditOrderForm(
                              recalculateEditFormTotals({
                                ...editOrderForm,
                                additional_charges: nextCharges,
                              })
                            );
                          }}
                          className="px-3.5 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-black text-xs flex items-center gap-1.5 shadow-md shadow-amber-500/20 cursor-pointer"
                        >
                          <Plus className="w-4 h-4" />
                          <span>➕ + Adicionar Acréscimo (+) com Motivo</span>
                        </button>
                      </div>
                    </div>

                    {/* Atalhos Rápidos de Descontos (-) e Acréscimos (+) */}
                    <div className="flex flex-wrap items-center gap-1.5 pt-1">
                      <span className="text-[10px] font-bold uppercase text-emerald-400 mr-1">Descontos Rápidos (-):</span>
                      {[
                        {
                          label: "- Desconto Negociação WhatsApp (R$ 100,00)",
                          desc: "Desconto especial negociação WhatsApp",
                          cents: 10000,
                        },
                        {
                          label: "- Desconto Pagamento Imediato (R$ 150,00)",
                          desc: "Desconto comercial para fechamento imediato",
                          cents: 15000,
                        },
                        ...(editOrderForm.shipping_cents > 0
                          ? [
                              {
                                label: `- Isenção / Abatimento do Frete (${formatBRL(editOrderForm.shipping_cents)})`,
                                desc: `Desconto de isenção de frete (${editOrderForm.shipping_name})`,
                                cents: editOrderForm.shipping_cents,
                              },
                            ]
                          : []),
                      ].map((preset) => (
                        <button
                          key={preset.label}
                          type="button"
                          onClick={() => {
                            const nextCharges: OrderAdditionalCharge[] = [
                              ...editOrderForm.additional_charges,
                              {
                                id: `disc_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
                                type: "discount",
                                description: preset.desc,
                                amountCents: preset.cents,
                                quantity: 1,
                              },
                            ];
                            setEditOrderForm(
                              recalculateEditFormTotals({
                                ...editOrderForm,
                                additional_charges: nextCharges,
                              })
                            );
                          }}
                          className="px-2.5 py-1 rounded-lg bg-emerald-950/60 hover:bg-emerald-500/25 text-emerald-300 border border-emerald-500/40 font-bold text-[10px] transition-colors cursor-pointer"
                        >
                          {preset.label}
                        </button>
                      ))}

                      <span className="text-[10px] font-bold uppercase text-amber-300 ml-2 mr-1">Acréscimos Rápidos (+):</span>
                      {[
                        {
                          label: "+ Montagem Especializada (R$ 999,00)",
                          desc: "Serviço Especializado de Montagem de Fábrica 100% Pronto",
                          cents: 99900,
                        },
                        {
                          label: "+ Leitor QR Code 2D (R$ 349,00)",
                          desc: "Leitor de Código de Barras / QR Code 2D Homologado",
                          cents: 34900,
                        },
                        {
                          label: "+ Suporte Pinpad Universal (R$ 149,00)",
                          desc: "Suporte Universal para Máquina de Cartão / Pinpad",
                          cents: 14900,
                        },
                      ].map((preset) => (
                        <button
                          key={preset.label}
                          type="button"
                          onClick={() => {
                            const nextCharges: OrderAdditionalCharge[] = [
                              ...editOrderForm.additional_charges,
                              {
                                id: `chg_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
                                type: "addition",
                                description: preset.desc,
                                amountCents: preset.cents,
                                quantity: 1,
                              },
                            ];
                            setEditOrderForm(
                              recalculateEditFormTotals({
                                ...editOrderForm,
                                additional_charges: nextCharges,
                              })
                            );
                          }}
                          className="px-2.5 py-1 rounded-lg bg-slate-900 hover:bg-amber-500/20 text-amber-200 border border-amber-500/30 font-bold text-[10px] transition-colors cursor-pointer"
                        >
                          {preset.label}
                        </button>
                      ))}
                    </div>

                    {/* Cupom / Desconto de Checkout (se houver, permite editar ou remover) */}
                    {(editOrderForm.discount_cents > 0 || editOrderForm.coupon_code) && (
                      <div className="p-3 rounded-xl bg-emerald-950/30 border border-emerald-500/40 grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-end">
                        <div className="sm:col-span-7">
                          <label className="block text-emerald-300 font-bold text-[10px] uppercase mb-1">
                            Cupom / Motivo do Desconto de Checkout
                          </label>
                          <input
                            type="text"
                            value={editOrderForm.coupon_code}
                            onChange={(e) =>
                              setEditOrderForm({
                                ...editOrderForm,
                                coupon_code: e.target.value,
                              })
                            }
                            placeholder="Ex: CUPOM10 ou Desconto Checkout..."
                            className="w-full px-3 py-2 bg-slate-900 border border-emerald-500/40 rounded-xl text-white font-bold"
                          />
                        </div>
                        <div className="sm:col-span-4">
                          <label className="block text-emerald-300 font-bold text-[10px] uppercase mb-1">
                            Valor do Desconto (-) em R$
                          </label>
                          <input
                            type="number"
                            step="0.01"
                            min={0}
                            value={(editOrderForm.discount_cents / 100).toFixed(2)}
                            onChange={(e) => {
                              const nextDisc = Math.max(0, Math.round((parseFloat(e.target.value) || 0) * 100));
                              setEditOrderForm(
                                recalculateEditFormTotals({
                                  ...editOrderForm,
                                  discount_cents: nextDisc,
                                })
                              );
                            }}
                            className="w-full px-3 py-2 bg-slate-900 border border-emerald-500/40 rounded-xl text-emerald-400 font-mono font-black"
                          />
                        </div>
                        <div className="sm:col-span-1 flex justify-end">
                          <button
                            type="button"
                            onClick={() =>
                              setEditOrderForm(
                                recalculateEditFormTotals({
                                  ...editOrderForm,
                                  discount_cents: 0,
                                  coupon_code: "",
                                })
                              )
                            }
                            className="w-full sm:w-9 h-9 rounded-xl bg-rose-500/15 hover:bg-rose-500/30 text-rose-400 border border-rose-500/30 flex items-center justify-center cursor-pointer"
                            title="Remover desconto de cupom"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </div>
                    )}

                    {/* Lista de Descontos (-) e Acréscimos (+) com Motivo */}
                    {editOrderForm.additional_charges.length === 0 ? (
                      <div className="p-3 rounded-xl bg-slate-950/70 border border-slate-800 text-slate-400 text-[11px] italic">
                        Nenhum desconto ou acréscimo extra lançado neste pedido. Use os botões acima para adicionar um{" "}
                        <strong className="text-emerald-400">Desconto (-)</strong> ou{" "}
                        <strong className="text-amber-300">Acréscimo (+)</strong> com descrição do motivo.
                      </div>
                    ) : (
                      <div className="space-y-2.5">
                        {editOrderForm.additional_charges.map((chg, cIdx) => {
                          const isDiscount = chg.type === "discount" || Number(chg.amountCents) < 0;
                          return (
                            <div
                              key={chg.id || cIdx}
                              className={`p-3 rounded-xl bg-slate-950 border-2 grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-end ${
                                isDiscount ? "border-emerald-500/50" : "border-amber-500/45"
                              }`}
                            >
                              <div className="sm:col-span-3">
                                <label
                                  className={`block font-black text-[10px] uppercase mb-1 ${
                                    isDiscount ? "text-emerald-400" : "text-amber-300"
                                  }`}
                                >
                                  Tipo de Ajuste #{cIdx + 1}
                                </label>
                                <select
                                  value={isDiscount ? "discount" : "addition"}
                                  onChange={(e) => {
                                    const nextType = e.target.value as "addition" | "discount";
                                    const nextCharges = [...editOrderForm.additional_charges];
                                    nextCharges[cIdx] = {
                                      ...nextCharges[cIdx],
                                      type: nextType,
                                      amountCents: Math.abs(Number(nextCharges[cIdx].amountCents) || 0),
                                    };
                                    setEditOrderForm(
                                      recalculateEditFormTotals({
                                        ...editOrderForm,
                                        additional_charges: nextCharges,
                                      })
                                    );
                                  }}
                                  className={`w-full px-3 py-2 rounded-xl font-black text-xs border cursor-pointer ${
                                    isDiscount
                                      ? "bg-emerald-950/50 border-emerald-500/50 text-emerald-300"
                                      : "bg-amber-950/50 border-amber-500/50 text-amber-300"
                                  }`}
                                >
                                  <option value="discount">➖ Desconto (-)</option>
                                  <option value="addition">➕ Acréscimo (+)</option>
                                </select>
                              </div>

                              <div className="sm:col-span-5">
                                <label
                                  className={`block font-bold text-[10px] uppercase mb-1 ${
                                    isDiscount ? "text-emerald-300" : "text-amber-300"
                                  }`}
                                >
                                  Descrição do Motivo ({isDiscount ? "Por que teve desconto?" : "Por que teve acréscimo?"})
                                </label>
                                <input
                                  type="text"
                                  value={chg.description}
                                  onChange={(e) => {
                                    const nextCharges = [...editOrderForm.additional_charges];
                                    nextCharges[cIdx] = { ...nextCharges[cIdx], description: e.target.value };
                                    setEditOrderForm({
                                      ...editOrderForm,
                                      additional_charges: nextCharges,
                                    });
                                  }}
                                  placeholder={
                                    isDiscount
                                      ? "Ex: Desconto negociação WhatsApp, Abatimento de frete..."
                                      : "Ex: Serviço de Montagem, Leitor 2D, Diferença de Monitor..."
                                  }
                                  className="w-full px-3 py-2 bg-slate-900 border border-slate-700 rounded-xl text-white font-bold"
                                />
                              </div>

                              <div className="sm:col-span-1">
                                <label className="block text-slate-400 font-semibold text-[10px] uppercase mb-1">
                                  Qtd
                                </label>
                                <input
                                  type="number"
                                  min={1}
                                  value={chg.quantity}
                                  onChange={(e) => {
                                    const q = Math.max(1, parseInt(e.target.value, 10) || 1);
                                    const nextCharges = [...editOrderForm.additional_charges];
                                    nextCharges[cIdx] = { ...nextCharges[cIdx], quantity: q };
                                    setEditOrderForm(
                                      recalculateEditFormTotals({
                                        ...editOrderForm,
                                        additional_charges: nextCharges,
                                      })
                                    );
                                  }}
                                  className="w-full px-2 py-2 bg-slate-900 border border-slate-700 rounded-xl text-white font-mono text-center"
                                />
                              </div>

                              <div className="sm:col-span-2">
                                <label
                                  className={`block font-bold text-[10px] uppercase mb-1 ${
                                    isDiscount ? "text-emerald-400" : "text-amber-300"
                                  }`}
                                >
                                  {isDiscount ? "Desconto (-) R$" : "Acréscimo (+) R$"}
                                </label>
                                <input
                                  type="number"
                                  step="0.01"
                                  min={0}
                                  value={(Math.abs(chg.amountCents) / 100).toFixed(2)}
                                  onChange={(e) => {
                                    const cents = Math.abs(Math.round((parseFloat(e.target.value) || 0) * 100));
                                    const nextCharges = [...editOrderForm.additional_charges];
                                    nextCharges[cIdx] = { ...nextCharges[cIdx], amountCents: cents };
                                    setEditOrderForm(
                                      recalculateEditFormTotals({
                                        ...editOrderForm,
                                        additional_charges: nextCharges,
                                      })
                                    );
                                  }}
                                  placeholder="0.00"
                                  className={`w-full px-3 py-2 bg-slate-900 rounded-xl font-mono font-black border ${
                                    isDiscount
                                      ? "border-emerald-500/50 text-emerald-400"
                                      : "border-amber-500/50 text-amber-300"
                                  }`}
                                />
                              </div>

                              <div className="sm:col-span-1 flex justify-end">
                                <button
                                  type="button"
                                  onClick={() => {
                                    const nextCharges = editOrderForm.additional_charges.filter((_, i) => i !== cIdx);
                                    setEditOrderForm(
                                      recalculateEditFormTotals({
                                        ...editOrderForm,
                                        additional_charges: nextCharges,
                                      })
                                    );
                                  }}
                                  className="w-full sm:w-9 h-9 rounded-xl bg-rose-500/15 hover:bg-rose-500/30 text-rose-400 border border-rose-500/30 flex items-center justify-center cursor-pointer"
                                  title="Remover este desconto / acréscimo"
                                >
                                  <Trash2 className="w-4 h-4" />
                                </button>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>

                  {/* 4. Configurador Visual Interativo (Etapas 1 a 6 + Kit de Montagem Igual ao Pedido Original) */}
                  <div className="space-y-4">
                    <AdminOrderVisualEditor
                      items={editOrderForm.items.map((it) => ({
                        $id: it.$id,
                        cabinet_name: it.cabinet_name,
                        color_name: it.color_name,
                        monitor_name: it.monitor_name,
                        printer_name: it.printer_name,
                        reader_name: it.reader_name,
                        unit_price_cents: it.unit_price_cents,
                        quantity: it.quantity,
                        subtotal_cents: it.subtotal_cents,
                        technical_notes: it.customizationNotes,
                        screen_cutout: it.screenCutoutMm,
                        execution_media: it.itemAttachments,
                        is_kit: it.is_kit,
                        kit_items: it.kit_items,
                        include_assembly: it.include_assembly,
                        delivery_checklist: it.delivery_checklist,
                      }))}
                      paymentMethod={editOrderForm.payment_method}
                      onChangePaymentMethod={(method) => {
                        setEditOrderForm((prev) => {
                          if (!prev) return prev;
                          const { basePixTotalCents: bPix, safeCardTotalCents: sCard } = resolveEditFormPixAndCardTotals(prev);
                          const nextTotal = method === "credit_card" ? sCard : bPix;
                          return {
                            ...prev,
                            payment_method: method,
                            total_cents: nextTotal,
                            subtotal_cents: Math.max(0, nextTotal - (Number(prev.shipping_cents) || 0)),
                          };
                        });
                      }}
                      onUpdateItems={(nextVisualItems) => {
                        const mapped: EditableOrderItem[] = nextVisualItems.map((vi) => ({
                          $id: vi.$id,
                          cabinet_name: vi.cabinet_name,
                          color_name: vi.color_name,
                          monitor_name: vi.monitor_name,
                          printer_name: vi.printer_name,
                          reader_name: vi.reader_name,
                          unit_price_cents: vi.unit_price_cents,
                          quantity: vi.quantity,
                          subtotal_cents: vi.subtotal_cents,
                          screenCutoutMm: vi.screen_cutout,
                          customizationNotes: vi.technical_notes,
                          itemAttachments: vi.execution_media || [],
                          is_kit: vi.is_kit,
                          kit_items: vi.kit_items,
                          include_assembly: vi.include_assembly,
                          delivery_checklist: vi.delivery_checklist,
                        }));
                        setEditOrderForm((prev) =>
                          prev ? recalculateEditFormTotals({ ...prev, items: mapped }) : prev
                        );
                      }}
                      onAddNewItem={() => {
                        const defaultKit = DEFAULT_KIT_SUB_ITEMS.map((s) => ({ ...s, selected: true }));
                        const nextItems: EditableOrderItem[] = [
                          ...editOrderForm.items,
                          {
                            cabinet_name: "Gabinete de Balcão",
                            color_name: "Branco TX (MaDeFibra BP)",
                            monitor_name: 'Kit de Montagem — Computador All-in-One Touch 23.8" Core i5',
                            printer_name: "IMPRESSORA PDV - VT-8360 80mm (Inclusa no Kit)",
                            reader_name: "Kit Completo (Coolers + Régua + Cabos)",
                            unit_price_cents: editOrderForm.payment_method === "credit_card" ? 494200 : 471200,
                            quantity: 1,
                            subtotal_cents: editOrderForm.payment_method === "credit_card" ? 494200 : 471200,
                            screenCutoutMm: 'Abertura usinada para tela 23.8" (tolerância de precisão CNC +1.5mm)',
                            customizationNotes: "",
                            itemAttachments: [],
                            is_kit: true,
                            kit_items: defaultKit,
                            include_assembly: false,
                          },
                        ];
                        setEditOrderForm(recalculateEditFormTotals({ ...editOrderForm, items: nextItems }));
                      }}
                      onRemoveItem={(removeIdx) => {
                        const next = editOrderForm.items.filter((_, i) => i !== removeIdx);
                        setEditOrderForm(recalculateEditFormTotals({ ...editOrderForm, items: next }));
                      }}
                    />

                    <div className="space-y-3">
                      {editOrderForm.items.map((it, idx) => (
                        <div
                          key={it.$id || idx}
                          className="p-3 rounded-2xl bg-slate-950 border border-slate-800 space-y-2.5"
                        >
                          <div className="flex items-center justify-between">
                            <span className="font-black text-white text-xs">
                              Anexos Multimídia — Item #{idx + 1} ({it.cabinet_name})
                            </span>
                          </div>

                          {/* ANEXOS TÉCNICOS DESTE ITEM (FOTOS E VÍDEOS ESPECÍFICOS DO GABINETE) */}
                          <div className="p-3 rounded-xl bg-slate-900/90 border border-slate-800 space-y-2.5">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <span className="text-[11px] font-black text-cyan-300 uppercase tracking-wider flex items-center gap-1.5">
                                <Upload className="w-3.5 h-3.5" />
                                <span>
                                  Fotos & Vídeos Técnicos deste Item ({it.itemAttachments?.length || 0})
                                </span>
                              </span>
                              <label className="px-3 py-1.5 rounded-xl bg-cyan-600/20 hover:bg-cyan-600/30 text-cyan-300 border border-cyan-500/40 font-bold text-[11px] flex items-center gap-1.5 cursor-pointer transition-colors">
                                {uploadingItemIdx === idx ? (
                                  <>
                                    <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                                    <span>Enviando mídia...</span>
                                  </>
                                ) : (
                                  <>
                                    <Upload className="w-3.5 h-3.5" />
                                    <span>Anexar Foto ou Vídeo neste Item</span>
                                  </>
                                )}
                                <input
                                  type="file"
                                  multiple
                                  accept="image/*,video/*"
                                  className="hidden"
                                  onChange={(e) => {
                                    if (e.target.files) {
                                      handleUploadItemMedia(idx, e.target.files);
                                    }
                                    e.target.value = "";
                                  }}
                                />
                              </label>
                            </div>

                            {it.itemAttachments && it.itemAttachments.length > 0 && (
                              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5 pt-1">
                                {it.itemAttachments.map((att, attIdx) => (
                                  <div
                                    key={att.id}
                                    className="rounded-xl overflow-hidden bg-slate-950 border border-slate-800 flex flex-col"
                                  >
                                    <div className="relative h-28 bg-black flex items-center justify-center">
                                      {att.type === "video" ? (
                                        <video
                                          src={att.url}
                                          controls
                                          preload="metadata"
                                          className="w-full h-full object-cover"
                                        />
                                      ) : (
                                        <img
                                          src={att.url}
                                          alt={att.caption || att.fileName}
                                          className="w-full h-full object-cover"
                                        />
                                      )}
                                      <button
                                        type="button"
                                        onClick={() => {
                                          const next = [...editOrderForm.items];
                                          next[idx] = {
                                            ...next[idx],
                                            itemAttachments: (next[idx].itemAttachments || []).filter(
                                              (a) => a.id !== att.id
                                            ),
                                          };
                                          setEditOrderForm({ ...editOrderForm, items: next });
                                        }}
                                        className="absolute top-1.5 right-1.5 w-6 h-6 rounded-lg bg-rose-600/90 hover:bg-rose-500 text-white flex items-center justify-center text-xs cursor-pointer"
                                        title="Remover anexo"
                                      >
                                        ✕
                                      </button>
                                    </div>
                                    <div className="p-2">
                                      <input
                                        type="text"
                                        value={att.caption || ""}
                                        onChange={(e) => {
                                          const next = [...editOrderForm.items];
                                          const nextAtts = [...(next[idx].itemAttachments || [])];
                                          nextAtts[attIdx] = { ...nextAtts[attIdx], caption: e.target.value };
                                          next[idx] = { ...next[idx], itemAttachments: nextAtts };
                                          setEditOrderForm({ ...editOrderForm, items: next });
                                        }}
                                        placeholder="Legenda técnica (ex: Foto traseira do monitor)..."
                                        className="w-full px-2 py-1 bg-slate-900 border border-slate-800 rounded-lg text-[10px] text-white"
                                      />
                                    </div>
                                  </div>
                                ))}
                              </div>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>

                  {/* ===================================================================== */}
                  {/* 6. GERAR NOVA CONDIÇÃO DE PAGAMENTO (MERCADO PAGO) & ENVIAR AO CLIENTE */}
                  {/* ===================================================================== */}
                  <div className="p-4 sm:p-5 rounded-2xl bg-gradient-to-r from-indigo-950/60 via-slate-950 to-emerald-950/50 border-2 border-indigo-500/50 space-y-4 shadow-xl">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-800 pb-3">
                      <div>
                        <span className="text-[10px] font-black uppercase tracking-wider text-emerald-400 flex items-center gap-1.5">
                          <Zap className="w-3.5 h-3.5" />
                          <span>Geração de Nova Condição de Pagamento & Disparo ao Cliente</span>
                        </span>
                        <h4 className="text-sm sm:text-base font-black text-white mt-0.5">
                          Salvar Alterações + Gerar Nova Cobrança no Mercado Pago + Enviar para{" "}
                          <span className="text-amber-300">{editOrderForm.customer_name}</span>
                        </h4>
                      </div>
                      <div className="flex flex-wrap items-center gap-2 shrink-0">
                        <div className="text-left sm:text-right bg-slate-950/90 px-3.5 py-2 rounded-xl border border-emerald-500/40">
                          <span className="text-[9px] font-black uppercase text-emerald-400 block">
                            Valor no PIX (Líquido)
                          </span>
                          <span className="text-base sm:text-lg font-black text-emerald-400 font-mono">
                            {formatBRL(basePixTotalCents)}
                          </span>
                        </div>
                        <div className="text-left sm:text-right bg-slate-950/90 px-3.5 py-2 rounded-xl border border-blue-500/40">
                          <span className="text-[9px] font-black uppercase text-blue-300 block">
                            Link Cartão Seguro (÷ 0,95)
                          </span>
                          <span className="text-base sm:text-lg font-black text-white font-mono">
                            {formatBRL(safeCardTotalCents)}
                          </span>
                        </div>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      <button
                        type="button"
                        disabled={isSavingOrderEdit}
                        onClick={() => handleSaveAndRegenerateOrderPayment("pix", "wa_web")}
                        className="px-4 py-3 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white font-black text-xs flex items-center justify-center gap-2 shadow-lg shadow-emerald-600/25 transition-all cursor-pointer"
                      >
                        <Zap className="w-4 h-4 shrink-0" />
                        <span>
                          Salvar + Gerar PIX ({formatBRL(basePixTotalCents)}) + Abrir WhatsApp
                        </span>
                      </button>

                      <button
                        type="button"
                        disabled={isSavingOrderEdit}
                        onClick={() => handleSaveAndRegenerateOrderPayment("credit_card", "wa_web")}
                        className="px-4 py-3 rounded-xl bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-white font-black text-xs flex items-center justify-center gap-2 shadow-lg shadow-blue-600/25 transition-all cursor-pointer"
                      >
                        <CreditCard className="w-4 h-4 shrink-0" />
                        <span>
                          Salvar + Gerar Cartão Seguro ({formatBRL(safeCardTotalCents)} → Recebe {formatBRL(sim.netReceivedCents)}) + WhatsApp
                        </span>
                      </button>

                      <button
                        type="button"
                        disabled={isSavingOrderEdit}
                        onClick={() => handleSaveAndRegenerateOrderPayment("pix", "api")}
                        className="px-4 py-2.5 rounded-xl bg-emerald-500/15 hover:bg-emerald-500/25 disabled:opacity-50 text-emerald-300 border border-emerald-500/40 font-extrabold text-xs flex items-center justify-center gap-2 transition-all cursor-pointer"
                      >
                        <Share2 className="w-3.5 h-3.5 shrink-0" />
                        <span>
                          Salvar + Gerar PIX ({formatBRL(basePixTotalCents)}) + Disparar via API WhatsApp
                        </span>
                      </button>

                      <button
                        type="button"
                        disabled={isSavingOrderEdit}
                        onClick={() => handleSaveAndRegenerateOrderPayment("credit_card", "api")}
                        className="px-4 py-2.5 rounded-xl bg-blue-500/15 hover:bg-blue-500/25 disabled:opacity-50 text-blue-300 border border-blue-500/40 font-extrabold text-xs flex items-center justify-center gap-2 transition-all cursor-pointer"
                      >
                        <Share2 className="w-3.5 h-3.5 shrink-0" />
                        <span>
                          Salvar + Gerar Cartão ({formatBRL(safeCardTotalCents)}) + Disparar via API WhatsApp
                        </span>
                      </button>
                    </div>
                  </div>
                </>
                );
              })()}
            </div>

            {/* Rodapé Fixo de Ações */}
            <div className="px-5 sm:px-7 py-4 border-t border-slate-800 bg-slate-900/95 flex flex-wrap items-center justify-between gap-3 shrink-0">
              <button
                type="button"
                onClick={() =>
                  setPrintingProductionOrder({
                    ...editingOrder,
                    customer_name: editOrderForm.customer_name,
                    customer_document: editOrderForm.customer_document,
                    customer_email: editOrderForm.customer_email,
                    customer_whatsapp: editOrderForm.customer_whatsapp,
                    delivery_address_json: JSON.stringify({
                      ...(getOrderAddress(editingOrder) || {}),
                      cep: editOrderForm.cep,
                      street: editOrderForm.street,
                      number: editOrderForm.number,
                      complement: editOrderForm.complement,
                      neighborhood: editOrderForm.neighborhood,
                      city: editOrderForm.city,
                      state: editOrderForm.state,
                      customerNotes: editOrderForm.order_notes,
                      executionOrder: editOrderForm.execution_order,
                      shippingMethod: {
                        name: editOrderForm.shipping_name,
                        carrier: editOrderForm.shipping_carrier,
                        priceCents: editOrderForm.shipping_cents,
                      },
                    }),
                    items: editOrderForm.items as any,
                  })
                }
                className="px-4 py-2.5 rounded-xl bg-indigo-600/20 hover:bg-indigo-600/30 text-indigo-300 border border-indigo-500/40 font-black text-xs flex items-center gap-2 transition-colors cursor-pointer"
              >
                <Printer className="w-4 h-4 text-emerald-400" />
                <span>🖨️ Imprimir Ordem de Produção (Sem Valor Monetário + Checklist à Caneta)</span>
              </button>

              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={() => {
                    setEditingOrder(null);
                    setEditOrderForm(null);
                  }}
                  className="px-5 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 font-bold text-xs transition-colors cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={isSavingOrderEdit}
                  className="px-6 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white font-extrabold text-xs flex items-center gap-2 shadow-lg shadow-emerald-600/25 transition-all cursor-pointer"
                >
                  {isSavingOrderEdit ? (
                    <>
                      <RefreshCw className="w-4 h-4 animate-spin" />
                      <span>Salvando Ordem de Execução & Pedido...</span>
                    </>
                  ) : (
                    <>
                      <Save className="w-4 h-4" />
                      <span>Salvar Ordem de Execução & Pedido</span>
                    </>
                  )}
                </button>
              </div>
            </div>
          </form>
        </div>
      )}

      {/* ======================================================== */}
      {/* MODAL: CONFIRMAÇÃO DE EXCLUSÃO DE PEDIDO */}
      {/* ======================================================== */}
      {deletingOrder && (
        <div className="fixed inset-0 z-50 bg-black/85 backdrop-blur-md flex items-center justify-center p-4">
          <div className="bg-slate-900 border-2 border-rose-500/40 rounded-3xl max-w-md w-full p-6 space-y-5 shadow-2xl animate-fade-in">
            <div className="flex items-start gap-3.5">
              <div className="w-12 h-12 rounded-2xl bg-rose-500/20 border border-rose-500/40 text-rose-400 flex items-center justify-center shrink-0">
                <Trash2 className="w-6 h-6" />
              </div>
              <div className="space-y-1">
                <h3 className="text-base font-extrabold text-white">
                  Excluir Pedido Permanentemente?
                </h3>
                <p className="text-xs text-slate-400 leading-relaxed">
                  Você está prestes a remover o pedido{" "}
                  <strong className="text-white font-mono">{deletingOrder.order_number}</strong> do cliente{" "}
                  <strong className="text-white">{deletingOrder.customer_name}</strong> no valor de{" "}
                  <strong className="text-emerald-400">{formatBRL(deletingOrder.total_cents)}</strong>.
                </p>
              </div>
            </div>

            <div className="p-3 rounded-xl bg-rose-950/30 border border-rose-500/30 text-[11px] text-rose-300 flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              <span>
                Esta ação removerá o pedido e seus itens do banco de dados Appwrite e do painel administrativo.
              </span>
            </div>

            <div className="flex items-center justify-end gap-2.5 pt-1">
              <button
                type="button"
                disabled={isDeletingOrder}
                onClick={() => setDeletingOrder(null)}
                className="px-4 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 font-bold text-xs transition-colors cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={isDeletingOrder}
                onClick={handleConfirmDeleteOrder}
                className="px-5 py-2.5 rounded-xl bg-rose-600 hover:bg-rose-500 disabled:opacity-50 text-white font-extrabold text-xs flex items-center gap-1.5 shadow-lg shadow-rose-600/25 transition-all cursor-pointer"
              >
                {isDeletingOrder ? (
                  <>
                    <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                    <span>Excluindo...</span>
                  </>
                ) : (
                  <>
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Sim, Excluir Pedido</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      )}
      {/* ======================================================== */}
      {/* MODAL: IMPRESSÃO DE ORDEM DE PRODUÇÃO (SEM PREÇOS + CHECKLIST À CANETA) */}
      {/* ======================================================== */}
      {printingProductionOrder && (
        <ProductionOrderPrintModal
          order={{
            ...printingProductionOrder,
            address: getOrderAddress(printingProductionOrder),
            shipping: getOrderShipping(printingProductionOrder),
            sheets: getOrderSheets(printingProductionOrder),
          }}
          onClose={() => setPrintingProductionOrder(null)}
          onSaveOrientations={async (payload) => {
            const prevAddr = getOrderAddress(printingProductionOrder) || {};
            const prevExec = createDefaultExecutionOrder(prevAddr.executionOrder || null);
            const nextExec: OrderExecutionData & { printOverrides?: any } = {
              ...prevExec,
              priority: payload.priority,
              technicianName: payload.operator,
              deadlineDate: payload.targetDate,
              printOverrides: payload.printOverrides || (prevExec as any).printOverrides || null,
              updatedAt: new Date().toISOString(),
            };
            const nextAddr = {
              ...prevAddr,
              customerNotes: payload.orientations.trim() || null,
              executionOrder: nextExec,
            };

            const res = await fetch(`/api/admin/orders/${printingProductionOrder.$id}`, {
              method: "PATCH",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                delivery_address_json: JSON.stringify(nextAddr),
              }),
            });
            const json = await res.json();
            if (json.ok) {
              if (editOrderForm && editingOrder && editingOrder.$id === printingProductionOrder.$id) {
                setEditOrderForm({
                  ...editOrderForm,
                  order_notes: payload.orientations,
                  execution_order: nextExec,
                });
              }
              await loadOrders();
              setSaveSuccessMsg(
                `Orientações da Ordem de Produção ${printingProductionOrder.order_number} salvas com sucesso!`
              );
              setTimeout(() => setSaveSuccessMsg(""), 4000);
            }
          }}
        />
      )}

      {/* ======================================================== */}
      {/* MODAL: PRÉ-POSTAGEM & IMPRESSÃO DE ETIQUETA CORREIOS API */}
      {/* ======================================================== */}
      {correiosLabelOrder && (
        <CorreiosLabelModal
          orderId={correiosLabelOrder.$id}
          orderNumber={correiosLabelOrder.order_number}
          onClose={() => setCorreiosLabelOrder(null)}
          onOpenCorreiosConfig={() => {
            setCorreiosLabelOrder(null);
            setActiveTab("correios");
          }}
          onLabelSaved={() => {
            loadOrders();
          }}
        />
      )}

      {/* ======================================================== */}
      {/* MODAL: ACESSO PWA DA MARCENARIA (/producao) & PIN DE FÁBRICA */}
      {/* ======================================================== */}
      {showProductionAccessModal && (
        <div className="fixed inset-0 z-[80] flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm animate-fade-in">
          <div className="w-full max-w-lg rounded-3xl bg-slate-900 border border-emerald-500/40 shadow-2xl overflow-hidden">
            <div className="p-5 sm:p-6 border-b border-slate-800 flex items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className="w-11 h-11 rounded-2xl bg-emerald-500/20 border border-emerald-500/40 flex items-center justify-center shrink-0">
                  <Factory className="w-5 h-5 text-emerald-300" />
                </div>
                <div>
                  <h3 className="text-base font-black text-white">
                    PWA Exclusivo da Marcenaria
                  </h3>
                  <p className="text-xs text-slate-400">
                    Kanban isolado de produção CNC (sem preços, pagamentos ou dados fiscais)
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowProductionAccessModal(false)}
                className="p-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 transition-colors cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 sm:p-6 space-y-5">
              {/* Atalhos Diretos da Fábrica */}
              <div className="p-4 rounded-2xl bg-slate-950/90 border border-slate-800 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-black uppercase tracking-wider text-emerald-400">
                    Rota do Chão de Fábrica
                  </span>
                  <span className="text-[10px] font-mono text-slate-400">
                    /producao • PWA Independente
                  </span>
                </div>

                <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
                  <a
                    href="/producao"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex-1 min-h-[44px] px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 active:scale-95 text-white font-extrabold text-xs flex items-center justify-center gap-2 shadow-lg shadow-emerald-600/20 transition-all"
                  >
                    <ExternalLink className="w-4 h-4" />
                    <span>Abrir Quadro da Marcenaria</span>
                  </a>

                  <button
                    type="button"
                    onClick={() => {
                      const prodUrl =
                        typeof window !== "undefined"
                          ? `${window.location.origin}/producao`
                          : "https://totem.xpointsolucoes.com.br/producao";
                      navigator.clipboard
                        ?.writeText(`${prodUrl}\nPIN de Produção: ${prodConfigPin || "(consulte o admin)"}`)
                        .then(() => {
                          setProdConfigCopied(true);
                          setTimeout(() => setProdConfigCopied(false), 3000);
                        })
                        .catch(() => {});
                    }}
                    className="min-h-[44px] px-4 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 active:scale-95 text-slate-200 border border-slate-700 font-bold text-xs flex items-center justify-center gap-2 transition-all cursor-pointer"
                  >
                    <Copy className="w-3.5 h-3.5" />
                    <span>{prodConfigCopied ? "Link + PIN Copiados!" : "Copiar Link + PIN"}</span>
                  </button>
                </div>

                <p className="text-[11px] text-slate-400 leading-relaxed">
                  No tablet ou computador da marcenaria, acesse <strong className="text-slate-200 font-mono">/producao</strong> e clique em <strong className="text-slate-200">&ldquo;Instalar App da Fábrica&rdquo;</strong> para abrir em tela cheia sem acesso ao painel financeiro.
                </p>
              </div>

              {/* Formulário Persistente de PIN da Marcenaria */}
              <form onSubmit={handleSaveProductionWorkshopConfig} className="space-y-4">
                <div className="space-y-1.5">
                  <label className="text-xs font-bold text-slate-300 flex items-center gap-1.5">
                    <KeyRound className="w-3.5 h-3.5 text-amber-400" />
                    <span>PIN / Senha Fixa do Chão de Fábrica (mín. 4 dígitos)</span>
                  </label>
                  <input
                    type="text"
                    value={prodConfigLoading ? "Carregando..." : prodConfigPin}
                    disabled={prodConfigLoading || prodConfigSaving}
                    onChange={(e) => setProdConfigPin(e.target.value)}
                    placeholder="Ex: cnc2026"
                    className="w-full px-3.5 py-2.5 rounded-xl bg-slate-950 border border-slate-700 text-sm font-mono font-bold text-white focus:outline-none focus:border-emerald-500"
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-bold text-slate-300">
                    Título Exibido no Cabeçalho da Fábrica
                  </label>
                  <input
                    type="text"
                    value={prodConfigBoardTitle}
                    disabled={prodConfigLoading || prodConfigSaving}
                    onChange={(e) => setProdConfigBoardTitle(e.target.value)}
                    placeholder="Totem Pro • Linha CNC & Marcenaria"
                    className="w-full px-3.5 py-2.5 rounded-xl bg-slate-950 border border-slate-700 text-xs font-semibold text-white focus:outline-none focus:border-emerald-500"
                  />
                </div>

                {prodConfigError && (
                  <div className="p-3 rounded-xl bg-rose-500/15 border border-rose-500/40 text-xs text-rose-300 font-semibold flex items-center gap-2">
                    <AlertCircle className="w-4 h-4 shrink-0" />
                    <span>{prodConfigError}</span>
                  </div>
                )}

                {prodConfigUpdatedAt && (() => {
                  const dt = new Date(prodConfigUpdatedAt);
                  if (Number.isNaN(dt.getTime()) || dt.getFullYear() <= 1971) {
                    return (
                      <p className="text-[11px] text-slate-400">
                        Usando configuração padrão do servidor (salve uma vez para persistir no Appwrite).
                      </p>
                    );
                  }
                  return (
                    <p className="text-[11px] text-slate-400 font-mono">
                      Última atualização salva no Appwrite: {dt.toLocaleString("pt-BR")}
                    </p>
                  );
                })()}

                <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-800">
                  <button
                    type="button"
                    onClick={() => setShowProductionAccessModal(false)}
                    className="px-4 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 font-bold text-xs cursor-pointer"
                  >
                    Fechar
                  </button>
                  <button
                    type="submit"
                    disabled={prodConfigLoading || prodConfigSaving}
                    className="px-5 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white font-extrabold text-xs flex items-center gap-1.5 shadow-lg shadow-indigo-600/25 transition-all cursor-pointer"
                  >
                    {prodConfigSaving ? (
                      <>
                        <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                        <span>Salvando...</span>
                      </>
                    ) : (
                      <>
                        <Save className="w-3.5 h-3.5" />
                        <span>Salvar PIN da Marcenaria</span>
                      </>
                    )}
                  </button>
                </div>
              </form>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
