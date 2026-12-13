import { ANALYTICS_EVENTS, trackEvent } from "./tracker";
import type { OrderDetails } from "@/types/order";

const SESSION_PENDING_KEY = "totem_pending_payment";
const LOCAL_PENDING_KEY = "totem_pending_payment_v1";
const CONFIRMED_PREFIX = "purchase_confirmed_";
const PENDING_TTL_MS = 72 * 60 * 60 * 1000;

export interface PendingPurchaseRecord {
  orderId: string;
  statusToken: string;
  orderNumber: string;
  totalCents: number;
  shippingCents?: number;
  method?: "pix" | "credit_card";
  customer?: {
    name?: string;
    email?: string;
    whatsapp?: string;
  };
  deliveryAddress?: {
    cep?: string;
    street?: string;
    number?: string;
    city?: string;
    state?: string;
  };
  items?: unknown[];
  savedAt: number;
}

export function savePendingPurchaseCheck(order: OrderDetails): void {
  if (typeof window === "undefined" || !order?.id || !order.payment?.statusToken) return;
  try {
    sessionStorage.setItem(SESSION_PENDING_KEY, JSON.stringify(order));
  } catch {}
  try {
    const record: PendingPurchaseRecord = {
      orderId: order.id,
      statusToken: order.payment.statusToken,
      orderNumber: order.orderNumber,
      totalCents: order.totalCents,
      shippingCents: order.shippingCents,
      method: order.payment.method,
      customer: {
        name: order.customer?.name,
        email: order.customer?.email,
        whatsapp: order.customer?.whatsapp,
      },
      deliveryAddress: {
        cep: order.deliveryAddress?.cep,
        street: order.deliveryAddress?.street,
        number: order.deliveryAddress?.number,
        city: order.deliveryAddress?.city,
        state: order.deliveryAddress?.state,
      },
      items: Array.isArray(order.items)
        ? order.items.map((it: any) => ({
            id: it.id,
            modelId: it.configuration?.model?.id || it.modelId,
            cabinetName: it.configuration?.model?.name || it.cabinetName,
            colorName: it.configuration?.color?.name || it.colorName,
            isKitSelected: Boolean(it.configuration?.monitor?.isKit || it.isKitSelected),
            unitPriceCents: it.unitPriceCents,
            quantity: it.quantity || 1,
          }))
        : [],
      savedAt: Date.now(),
    };
    localStorage.setItem(LOCAL_PENDING_KEY, JSON.stringify(record));
  } catch {}
}

export function getPendingPurchaseCheck(): PendingPurchaseRecord | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = localStorage.getItem(LOCAL_PENDING_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as PendingPurchaseRecord;
    if (!parsed?.orderId || !parsed?.statusToken) {
      localStorage.removeItem(LOCAL_PENDING_KEY);
      return null;
    }
    if (typeof parsed.savedAt === "number" && Date.now() - parsed.savedAt > PENDING_TTL_MS) {
      localStorage.removeItem(LOCAL_PENDING_KEY);
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function clearPendingPurchaseCheck(): void {
  if (typeof window === "undefined") return;
  try {
    sessionStorage.removeItem(SESSION_PENDING_KEY);
  } catch {}
  try {
    localStorage.removeItem(LOCAL_PENDING_KEY);
  } catch {}
}

export function isPurchaseAlreadyTracked(orderId?: string): boolean {
  if (typeof window === "undefined" || !orderId) return false;
  const key = `${CONFIRMED_PREFIX}${orderId}`;
  try {
    if (localStorage.getItem(key) === "1") return true;
  } catch {}
  try {
    if (sessionStorage.getItem(key) === "1") return true;
  } catch {}
  return false;
}

export function markAndTrackConfirmedPurchase(
  payload: {
    orderId: string;
    orderNumber?: string;
    paidAt?: string | null;
    totalCents?: number;
    shippingCents?: number;
    paymentMethod?: string;
    name?: string;
    email?: string;
    whatsapp?: string;
    cep?: string;
    street?: string;
    number?: string;
    city?: string;
    state?: string;
    items?: unknown[];
  },
  source: string
): boolean {
  if (typeof window === "undefined" || !payload?.orderId) return false;
  if (isPurchaseAlreadyTracked(payload.orderId)) {
    clearPendingPurchaseCheck();
    return false;
  }

  // Evita re-disparar conversão de compra quando um cliente antigo reabre o link de rastreio dias/semanas após o pagamento
  if (payload.paidAt) {
    const paidTs = Date.parse(payload.paidAt);
    const pending = getPendingPurchaseCheck();
    const isCurrentBrowserPendingOrder = pending?.orderId === payload.orderId;
    if (
      !Number.isNaN(paidTs) &&
      Date.now() - paidTs > 24 * 60 * 60 * 1000 &&
      !isCurrentBrowserPendingOrder
    ) {
      const key = `${CONFIRMED_PREFIX}${payload.orderId}`;
      try {
        localStorage.setItem(key, "1");
      } catch {}
      try {
        sessionStorage.setItem(key, "1");
      } catch {}
      return false;
    }
  }

  const key = `${CONFIRMED_PREFIX}${payload.orderId}`;
  try {
    localStorage.setItem(key, "1");
  } catch {}
  try {
    sessionStorage.setItem(key, "1");
  } catch {}

  clearPendingPurchaseCheck();

  try {
    window.dispatchEvent(new Event("totem:force-load-pixels"));
  } catch {}

  trackEvent(ANALYTICS_EVENTS.PURCHASE, {
    orderId: payload.orderId,
    orderNumber: payload.orderNumber,
    totalPriceCents: payload.totalCents,
    totalCents: payload.totalCents,
    shippingCents: payload.shippingCents,
    paymentMethod: payload.paymentMethod,
    itemCount: Array.isArray(payload.items) && payload.items.length > 0 ? payload.items.length : 1,
    name: payload.name,
    customerName: payload.name,
    email: payload.email,
    customerEmail: payload.email,
    whatsapp: payload.whatsapp,
    customerWhatsapp: payload.whatsapp,
    cep: payload.cep,
    street: payload.street,
    number: payload.number,
    city: payload.city,
    state: payload.state,
    items: payload.items,
    source,
  });

  return true;
}
