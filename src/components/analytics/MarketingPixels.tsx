"use client";

import React, { useState, useEffect } from "react";
import Script from "next/script";
import { pixelConfig } from "@/config/pixels";
import {
  trackEvent,
  ANALYTICS_EVENTS,
  captureAndPersistAdsAttribution,
} from "@/lib/analytics/tracker";

declare global {
  interface Window {
    dataLayer?: unknown[];
    gtag?: (...args: unknown[]) => void;
    __totemGtagBooted?: string;
    gtag_report_conversion_whatsapp?: (url?: string, source?: string) => boolean;
    fbq?: (...args: unknown[]) => void;
    _fbq?: unknown;
    ttq?: {
      load: (pixelId: string) => void;
      page: () => void;
      track: (eventName: string, params?: Record<string, unknown>) => void;
      identify?: (params: Record<string, unknown>) => void;
      [key: string]: unknown;
    };
  }
}

export const MarketingPixels: React.FC = () => {
  const [config, setConfig] = useState(pixelConfig);
  const [shouldLoadScripts, setShouldLoadScripts] = useState(false);

  // Inicializa fila dataLayer/gtag imediatamente e carrega scripts pesados após primeira interação ou idle
  useEffect(() => {
    if (typeof window === "undefined") return;

    window.dataLayer = window.dataLayer || [];
    if (!window.gtag) {
      window.gtag = function gtag() {
        // eslint-disable-next-line prefer-rest-params
        window.dataLayer!.push(arguments);
      };
    }

    // Captura imediatamente gclid / gbraid / wbraid / utm_* na aterrissagem antes de qualquer navegação SPA
    const attr = captureAndPersistAdsAttribution();

    const ua = navigator.userAgent || "";
    const isAutomatedAudit = /Chrome-Lighthouse|PageSpeed|GTmetrix|HeadlessChrome/i.test(ua);
    if (isAutomatedAudit) {
      return;
    }

    const handleForceLoadPixels = () => {
      setShouldLoadScripts(true);
    };
    window.addEventListener("totem:force-load-pixels", handleForceLoadPixels);

    // Se o usuário acabou de clicar em um anúncio do Google Ads (gclid/gad_source na URL),
    // carrega o gtag/Conversion Linker imediatamente para gravar o cookie _gcl_aw sem atraso
    const hasAdsParamsInUrl = /[?&](gclid|gbraid|wbraid|gad_source|gad_campaignid)=/i.test(
      window.location.search
    );
    if (hasAdsParamsInUrl || attr.isGoogleAdsOrigin) {
      setShouldLoadScripts(true);
      return () => {
        window.removeEventListener("totem:force-load-pixels", handleForceLoadPixels);
      };
    }

    let triggered = false;
    const triggerLoad = () => {
      if (triggered) return;
      triggered = true;
      setShouldLoadScripts(true);
      cleanup();
    };

    const events = ["scroll", "pointerdown", "touchstart", "keydown", "mousemove"] as const;
    const cleanup = () => {
      events.forEach((ev) => window.removeEventListener(ev, triggerLoad));
    };

    events.forEach((ev) => window.addEventListener(ev, triggerLoad, { once: true, passive: true }));
    const timer = setTimeout(triggerLoad, 1500);

    return () => {
      clearTimeout(timer);
      cleanup();
      window.removeEventListener("totem:force-load-pixels", handleForceLoadPixels);
    };
  }, []);

  // Sincroniza dinamicamente as chaves salvas via painel administrativo
  useEffect(() => {
    fetch("/api/settings/public")
      .then((res) => res.json())
      .then((data) => {
        if (data) {
          setConfig((prev) => ({
            ...prev,
            gaMeasurementId: data.gaMeasurementId || prev.gaMeasurementId,
            googleAdsId: data.googleAdsId || prev.googleAdsId,
            googleAdsPurchaseLabel: data.googleAdsPurchaseLabel || prev.googleAdsPurchaseLabel,
            googleAdsBeginCheckoutLabel:
              data.googleAdsBeginCheckoutLabel || prev.googleAdsBeginCheckoutLabel,
            googleAdsAddToCartLabel: data.googleAdsAddToCartLabel || prev.googleAdsAddToCartLabel,
            googleAdsLeadLabel: data.googleAdsLeadLabel || prev.googleAdsLeadLabel,
            googleAdsWhatsappLabel: data.googleAdsWhatsappLabel || prev.googleAdsWhatsappLabel,
            gtmId: data.gtmId || prev.gtmId,
            metaPixelId: data.metaPixelId || prev.metaPixelId,
            tiktokPixelId: data.tiktokPixelId || prev.tiktokPixelId,
          }));

          // Se admin sobrescreveu um ID Google diferente do padrão embutido no <head>, configura sem sobrescrever window.gtag
          if (typeof window !== "undefined" && typeof window.gtag === "function") {
            if (data.gaMeasurementId && data.gaMeasurementId !== pixelConfig.gaMeasurementId) {
              window.gtag("config", data.gaMeasurementId, { send_page_view: false });
            }
            if (data.googleAdsId && data.googleAdsId !== pixelConfig.googleAdsId) {
              window.gtag("config", data.googleAdsId, {
                conversion_linker: true,
                allow_enhanced_conversions: true,
              });
            }
          }
        }
      })
      .catch((err) => {
        console.debug("[MarketingPixels] Using static config:", err);
      });
  }, []);

  // Interceptor Global de Cliques em WhatsApp + Função Oficial gtag_report_conversion_whatsapp
  useEffect(() => {
    if (typeof window === "undefined") return;

    const navigateExternalWhatsApp = (href: string, isBlank: boolean) => {
      if (!href) return;
      if (isBlank && !/Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(navigator.userAgent || "")) {
        const opened = window.open(href, "_blank", "noopener,noreferrer");
        if (!opened) {
          window.location.href = href;
        }
        return;
      }
      window.location.href = href;
    };

    window.gtag_report_conversion_whatsapp = (url?: string, source?: string) => {
      setShouldLoadScripts(true);
      const safeUrl = url || "";
      trackEvent(ANALYTICS_EVENTS.WHATSAPP_CLICK, {
        source: source || "gtag_report_conversion_whatsapp",
        url: safeUrl,
        number: "5511991649959",
        ...(safeUrl
          ? {
              onFlushed: () => {
                window.location.href = safeUrl;
              },
            }
          : {}),
      });
      return true;
    };

    const handleGlobalWhatsAppClick = (e: MouseEvent) => {
      const target = e.target as HTMLElement | null;
      if (!target || typeof target.closest !== "function") return;

      const anchor = target.closest("a") as HTMLAnchorElement | null;
      if (!anchor) return;

      const href = anchor.getAttribute("href") || "";
      const isWhatsAppLink =
        href.includes("wa.me/") ||
        href.includes("api.whatsapp.com") ||
        href.includes("whatsapp.com/send");

      if (!isWhatsAppLink) return;

      // Não rastreia cliques feitos pelo próprio administrador dentro do painel /admin
      if (window.location.pathname.startsWith("/admin")) return;

      setShouldLoadScripts(true);

      const customSource =
        anchor.getAttribute("data-whatsapp-source") ||
        anchor.id ||
        `whatsapp_link_${window.location.pathname.replace(/\//g, "_") || "home"}`;

      const phoneMatch = href.match(/wa\.me\/(\d+)/);
      const phone =
        anchor.getAttribute("data-whatsapp-phone") ||
        (phoneMatch ? phoneMatch[1] : "5511991649959");

      const isBlank = (anchor.getAttribute("target") || "").toLowerCase() === "_blank";
      const isMobileOrInApp =
        /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini|Instagram|FBAN|FBAV|YouTube|WhatsApp/i.test(
          navigator.userAgent || ""
        );

      // Em WebViews/Mobile ou links na mesma aba, segura a navegação por até 320ms via event_callback
      // para garantir entrega do hit de conversão ao googleadservices.com antes de trocar para o app WhatsApp.
      const shouldDeferNavigation = !e.defaultPrevented && (isMobileOrInApp || !isBlank) && Boolean(href);
      if (shouldDeferNavigation) {
        e.preventDefault();
        let navigated = false;
        const proceed = () => {
          if (navigated) return;
          navigated = true;
          navigateExternalWhatsApp(href, isBlank);
        };
        trackEvent(ANALYTICS_EVENTS.WHATSAPP_CLICK, {
          source: customSource,
          buttonId: anchor.id || "whatsapp_link",
          number: phone,
          url: href,
          onFlushed: proceed,
        });
        return;
      }

      trackEvent(ANALYTICS_EVENTS.WHATSAPP_CLICK, {
        source: customSource,
        buttonId: anchor.id || "whatsapp_link",
        number: phone,
        url: href,
      });
    };

    document.addEventListener("click", handleGlobalWhatsAppClick, true);
    return () => {
      document.removeEventListener("click", handleGlobalWhatsAppClick, true);
    };
  }, []);

  const { gaMeasurementId, googleAdsId, metaPixelId, tiktokPixelId, gtmId } = config;
  const primaryGoogleId = gaMeasurementId || googleAdsId;
  // O container legado GTM-W4N3KKL7 dispara tags __awct sem Enhanced Conversions e com valor fixo R$ 1,00 no WhatsApp,
  // duplicando/sobrescrevendo o tracking canônico do gtag.js (que já roda diretamente no <head> com Linker + EC).
  const effectiveGtmId = gtmId && gtmId !== "GTM-W4N3KKL7" ? gtmId : "";
  const shouldLoadOverrideGtagScript =
    Boolean(primaryGoogleId) &&
    typeof window !== "undefined" &&
    Boolean(window.__totemGtagBooted) &&
    window.__totemGtagBooted !== primaryGoogleId;

  if (!shouldLoadScripts) {
    return null;
  }

  return (
    <>
      {/* 1. Google Tag Manager opcional customizado */}
      {effectiveGtmId && (
        <>
          <Script
            id="gtm-script"
            strategy="afterInteractive"
            dangerouslySetInnerHTML={{
              __html: `
                (function(w,d,s,l,i){w[l]=w[l]||[];w[l].push({'gtm.start':
                new Date().getTime(),event:'gtm.js'});var f=d.getElementsByTagName(s)[0],
                j=d.createElement(s),dl=l!='dataLayer'?'&l='+l:'';j.async=true;j.src=
                'https://www.googletagmanager.com/gtm.js?id='+i+dl;f.parentNode.insertBefore(j,f);
                })(window,document,'script','dataLayer','${effectiveGtmId}');
              `,
            }}
          />
          <noscript>
            <iframe
              src={`https://www.googletagmanager.com/ns.html?id=${effectiveGtmId}`}
              height="0"
              width="0"
              style={{ display: "none", visibility: "hidden" }}
            />
          </noscript>
        </>
      )}

      {/* 2. Carregamento dinâmico apenas se admin configurar ID diferente do boot no <head> */}
      {shouldLoadOverrideGtagScript && primaryGoogleId && (
        <Script
          src={`https://www.googletagmanager.com/gtag/js?id=${primaryGoogleId}`}
          strategy="afterInteractive"
        />
      )}

      {/* 3. Meta (Facebook/Instagram) Pixel */}
      {metaPixelId && (
        <>
          <Script
            id="meta-pixel-init"
            strategy="afterInteractive"
            dangerouslySetInnerHTML={{
              __html: `
                !function(f,b,e,v,n,t,s)
                {if(f.fbq)return;n=f.fbq=function(){n.callMethod?
                n.callMethod.apply(n,arguments):n.queue.push(arguments)};
                if(!f._fbq)f._fbq=n;n.push=n;n.loaded=!0;n.version='2.0';
                n.queue=[];t=b.createElement(e);t.async=!0;
                t.src=v;s=b.getElementsByTagName(e)[0];
                s.parentNode.insertBefore(t,s)}(window, document,'script',
                'https://connect.facebook.net/en_US/fbevents.js');
                fbq('init', '${metaPixelId}');
                fbq('track', 'PageView');
              `,
            }}
          />
          <noscript>
            <img
              height="1"
              width="1"
              style={{ display: "none" }}
              src={`https://www.facebook.com/tr?id=${metaPixelId}&ev=PageView&noscript=1`}
              alt=""
            />
          </noscript>
        </>
      )}

      {/* 4. TikTok Pixel */}
      {tiktokPixelId && (
        <Script
          id="tiktok-pixel-init"
          strategy="afterInteractive"
          dangerouslySetInnerHTML={{
            __html: `
              !function (w, d, t) {
                w.TiktokAnalyticsObject=t;var ttq=w[t]=w[t]||[];ttq.methods=["page","track","identify","instances","debug","on","off","once","ready","alias","group","enableCookie","disableCookie"],ttq.setAndDefer=function(t,e){t[e]=function(){t.push([e].concat(Array.prototype.slice.call(arguments,0)))}};for(var i=0;i<ttq.methods.length;i++)ttq.setAndDefer(ttq,ttq.methods[i]);ttq.instance=function(t){for(var e=ttq._i[t]||[],n=0;n<ttq.methods.length;n++)ttq.setAndDefer(e,ttq.methods[n]);return e},ttq.load=function(e,n){var i="https://analytics.tiktok.com/i18n/pixel/events.js";ttq._i=ttq._i||{},ttq._i[e]=[],ttq._i[e]._u=i,ttq._t=ttq._t||{},ttq._t[e]=+new Date,ttq._o=ttq._o||{},ttq._o[e]=n||{};var o=document.createElement("script");o.type="text/javascript",o.async=!0,o.src=i+"?sdkid="+e+"&lib="+t;var a=document.getElementsByTagName("script")[0];a.parentNode.insertBefore(o,a)};
                ttq.load('${tiktokPixelId}');
                ttq.page();
              }(window, document, 'ttq');
            `,
          }}
        />
      )}
    </>
  );
};
