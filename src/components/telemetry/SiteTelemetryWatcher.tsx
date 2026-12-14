"use client";

import React, { useEffect, Suspense } from "react";
import { usePathname, useSearchParams } from "next/navigation";
import {
  initClientTelemetry,
  recordClientBreadcrumb,
} from "@/lib/telemetry/clientTelemetry";
import {
  captureAndPersistAdsAttribution,
  trackSpaPageView,
} from "@/lib/analytics/tracker";
import {
  clearPendingPurchaseCheck,
  getPendingPurchaseCheck,
  markAndTrackConfirmedPurchase,
} from "@/lib/analytics/purchaseRecovery";

/**
 * Monitor interno de rotas e parâmetros
 */
const RouteWatcherInner: React.FC = () => {
  const pathname = usePathname();
  const searchParams = useSearchParams();

  useEffect(() => {
    if (!pathname) return;
    captureAndPersistAdsAttribution();
    const query = searchParams?.toString() ? `?${searchParams.toString()}` : "";
    const fullRoute = `${pathname}${query}`;
    recordClientBreadcrumb("navigation", `Rota ativa: ${fullRoute}`);
    trackSpaPageView(pathname, fullRoute);
  }, [pathname, searchParams]);

  return null;
};

/**
 * Componente sentinela global para observabilidade e telemetria de navegação
 */
export const SiteTelemetryWatcher: React.FC = () => {
  // Inicializa a escuta de runtime, promises e interceptação de APIs no cliente
  useEffect(() => {
    initClientTelemetry();

    // Recuperação cross-tab/revisit para pagamentos Pix ou Cartão concluídos fora da aba do checkout
    const pending = getPendingPurchaseCheck();
    if (!pending) return;

    fetch(
      `/api/checkout/status?orderId=${encodeURIComponent(pending.orderId)}&token=${encodeURIComponent(pending.statusToken)}&forceSync=1`,
      { cache: "no-store" }
    )
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!data?.ok) return;
        if (data.isPaid) {
          markAndTrackConfirmedPurchase(
            {
              orderId: pending.orderId,
              orderNumber: data.orderNumber || pending.orderNumber,
              totalCents: data.totalCents || pending.totalCents,
              shippingCents: data.shippingCents ?? pending.shippingCents,
              paymentMethod: data.method || pending.method,
              name: data.customerName || pending.customer?.name,
              email: data.customerEmail || pending.customer?.email,
              whatsapp: data.customerWhatsapp || pending.customer?.whatsapp,
              cep: data.customerAddress?.cep || pending.deliveryAddress?.cep,
              street: data.customerAddress?.street || pending.deliveryAddress?.street,
              number: data.customerAddress?.number || pending.deliveryAddress?.number,
              city: data.customerAddress?.city || pending.deliveryAddress?.city,
              state: data.customerAddress?.state || pending.deliveryAddress?.state,
              items: Array.isArray(data.items) && data.items.length > 0 ? data.items : pending.items,
            },
            "cross_session_recovery"
          );
          try {
            localStorage.removeItem("totem_pro_cart_items_v1");
          } catch {}
        } else if (["failed", "cancelled", "refunded", "charged_back"].includes(data.paymentStatus)) {
          clearPendingPurchaseCheck();
        }
      })
      .catch(() => {});
  }, []);

  // Monitora cliques em botões de ação e links para histórico de navegação
  useEffect(() => {
    const handleDocumentClick = (e: MouseEvent) => {
      try {
        const target = e.target as HTMLElement | null;
        if (!target) return;

        const buttonOrLink = target.closest("button, a, [role='button']");
        if (buttonOrLink) {
          const text = (
            buttonOrLink.getAttribute("aria-label") ||
            buttonOrLink.getAttribute("title") ||
            buttonOrLink.textContent ||
            ""
          )
            .trim()
            .substring(0, 40);

          const tag = buttonOrLink.tagName.toLowerCase();
          const href = buttonOrLink.getAttribute("href");
          const label = text || (href ? `link:${href}` : tag);

          recordClientBreadcrumb("interaction", `Clique em <${tag}>: "${label}"`);
        }
      } catch {}
    };

    document.addEventListener("click", handleDocumentClick, { passive: true, capture: true });
    return () => {
      document.removeEventListener("click", handleDocumentClick, { capture: true });
    };
  }, []);

  return (
    <Suspense fallback={null}>
      <RouteWatcherInner />
    </Suspense>
  );
};
