"use client";

import React, { useEffect, useRef, useState } from "react";
import { X, Zap } from "lucide-react";
import { formatBRL } from "@/modules/pricing/pricingEngine";
import { siteConfig } from "@/config/site";
import {
  ConfiguratorWhatsAppSummary,
  buildConfiguratorWhatsAppUrl,
  handleConfiguratorWhatsAppClick,
  refreshConfiguratorWhatsAppHref,
} from "./configuratorWhatsApp";

const WHATSAPP_PATH =
  "M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 01-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 01-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.825 9.825 0 012.893 6.994c-.003 5.45-4.437 9.884-9.888 9.884m8.413-18.297A11.815 11.815 0 0012.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L.057 24l6.305-1.654a11.882 11.882 0 005.683 1.448h.005c6.554 0 11.89-5.335 11.893-11.893a11.821 11.821 0 00-3.48-8.413Z";

export const WhatsAppGlyph: React.FC<{ className?: string }> = ({ className = "w-4 h-4" }) => (
  <svg className={`${className} fill-current`} viewBox="0 0 24 24" aria-hidden="true">
    <path d={WHATSAPP_PATH} />
  </svg>
);

interface ConfiguratorWhatsAppLinkProps {
  summary: ConfiguratorWhatsAppSummary;
  source: string;
  buttonId: string;
  variant: "pill" | "strip";
  onClicked?: () => void;
}

/**
 * Atalho "Tirar dúvidas no WhatsApp" do configurador (o botão flutuante global
 * fica oculto em /monte-seu-totem). Envia o resumo da montagem atual na mensagem.
 */
export const ConfiguratorWhatsAppLink: React.FC<ConfiguratorWhatsAppLinkProps> = ({
  summary,
  source,
  buttonId,
  variant,
  onClicked,
}) => {
  const href = buildConfiguratorWhatsAppUrl(summary);
  const commonProps = {
    id: buttonId,
    href,
    target: "_blank",
    rel: "noopener noreferrer",
    "data-whatsapp-source": source,
    "data-whatsapp-phone": siteConfig.links.whatsappRaw,
    onPointerDown: (e: React.PointerEvent<HTMLAnchorElement>) =>
      refreshConfiguratorWhatsAppHref(e.currentTarget, summary),
    onFocus: (e: React.FocusEvent<HTMLAnchorElement>) =>
      refreshConfiguratorWhatsAppHref(e.currentTarget, summary),
    onClick: (e: React.MouseEvent<HTMLAnchorElement>) => {
      handleConfiguratorWhatsAppClick(e, summary, source, buttonId);
      onClicked?.();
    },
  };

  if (variant === "pill") {
    return (
      <a
        {...commonProps}
        aria-label="Tirar dúvidas no WhatsApp"
        className="px-2.5 py-0.5 rounded-full bg-emerald-50 dark:bg-emerald-950/40 hover:bg-emerald-100 dark:hover:bg-emerald-900/50 border border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300 text-[11px] font-bold flex items-center gap-1 active:scale-95 transition-all shadow-sm cursor-pointer whitespace-nowrap"
      >
        <WhatsAppGlyph className="w-3 h-3" />
        <span className="sm:hidden">Dúvidas?</span>
        <span className="hidden sm:inline">Tirar dúvidas no WhatsApp</span>
      </a>
    );
  }

  return (
    <a
      {...commonProps}
      className="mt-4 w-full flex items-center gap-3 p-3 rounded-2xl border border-emerald-500/25 dark:border-emerald-800/70 bg-gradient-to-r from-emerald-50/90 via-white/80 to-white/60 dark:from-emerald-950/40 dark:via-slate-900/70 dark:to-slate-900/40 backdrop-blur-md shadow-xs hover:border-emerald-500/50 active:scale-[0.99] transition-all cursor-pointer select-none"
    >
      <span className="w-9 h-9 rounded-xl bg-emerald-600 text-white flex items-center justify-center shrink-0 shadow-md shadow-emerald-600/25">
        <WhatsAppGlyph className="w-4.5 h-4.5" />
      </span>
      <span className="flex-1 min-w-0">
        <span className="block text-xs sm:text-sm font-extrabold text-[#1d1d1f] dark:text-white leading-tight">
          Tirar dúvidas no WhatsApp
        </span>
        <span className="block text-[11px] text-slate-600 dark:text-slate-400 leading-snug">
          Um consultor de engenharia responde com sua montagem atual já anexada.
        </span>
      </span>
      <span className="text-[11px] font-black text-emerald-700 dark:text-emerald-300 shrink-0 whitespace-nowrap">
        Falar agora →
      </span>
    </a>
  );
};

type NudgeReason = "exit_intent" | "idle_mobile";

const EXIT_KEY = "totem_cfg_exit_nudge_v1";
const IDLE_KEY = "totem_cfg_idle_nudge_v1";
const IDLE_MS = 45000;

function wasShown(key: string): boolean {
  try {
    return window.sessionStorage.getItem(key) === "1";
  } catch {
    return false;
  }
}

function markShown(key: string): void {
  try {
    window.sessionStorage.setItem(key, "1");
  } catch {}
}

interface ConfiguratorAbandonNudgeProps {
  /** Passo lógico atual do configurador (1..6). */
  step: number;
  summary: ConfiguratorWhatsAppSummary;
  /** Ação "Ver preço completo / continuar" (ex.: rolar até o preço ou avançar). */
  onContinue: () => void;
  /** Desativa a recuperação (ex.: modais abertos). */
  disabled?: boolean;
}

/**
 * Recuperação leve de abandono, sem bloquear a tela:
 * - Desktop: aviso de saída (exit-intent) uma única vez por sessão.
 * - Mobile: após ~45s sem interação nas etapas 1-3, um aviso discreto (uma vez por sessão).
 */
export const ConfiguratorAbandonNudge: React.FC<ConfiguratorAbandonNudgeProps> = ({
  step,
  summary,
  onContinue,
  disabled = false,
}) => {
  const [reason, setReason] = useState<NudgeReason | null>(null);
  const idleTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const isEarlyStep = step >= 1 && step <= 3;

  // Desktop: exit-intent (cursor saindo pelo topo da janela)
  useEffect(() => {
    if (typeof window === "undefined" || disabled || step >= 6) return;
    const isDesktop =
      window.matchMedia?.("(min-width: 1024px) and (pointer: fine)").matches ?? false;
    if (!isDesktop || wasShown(EXIT_KEY)) return;

    const onMouseOut = (e: MouseEvent) => {
      if (e.relatedTarget || e.clientY > 8) return;
      if (wasShown(EXIT_KEY)) return;
      markShown(EXIT_KEY);
      setReason("exit_intent");
    };
    document.addEventListener("mouseout", onMouseOut);
    return () => document.removeEventListener("mouseout", onMouseOut);
  }, [disabled, step]);

  // Mobile: inatividade de ~45s nas etapas 1-3
  useEffect(() => {
    if (typeof window === "undefined" || disabled || !isEarlyStep) return;
    const isMobile = window.matchMedia?.("(max-width: 1023px)").matches ?? false;
    if (!isMobile || wasShown(IDLE_KEY)) return;

    const arm = () => {
      if (idleTimerRef.current) clearTimeout(idleTimerRef.current);
      idleTimerRef.current = setTimeout(() => {
        if (document.visibilityState !== "visible" || wasShown(IDLE_KEY)) return;
        markShown(IDLE_KEY);
        setReason("idle_mobile");
      }, IDLE_MS);
    };
    const activityEvents: (keyof WindowEventMap)[] = ["touchstart", "scroll", "click", "keydown"];
    activityEvents.forEach((ev) => window.addEventListener(ev, arm, { passive: true }));
    arm();
    return () => {
      activityEvents.forEach((ev) => window.removeEventListener(ev, arm));
      if (idleTimerRef.current) clearTimeout(idleTimerRef.current);
    };
  }, [disabled, isEarlyStep, step]);

  // Some sozinho ao avançar além da etapa de interesse
  useEffect(() => {
    if (reason === "idle_mobile" && !isEarlyStep) setReason(null);
    if (step >= 6) setReason(null);
  }, [reason, isEarlyStep, step]);

  if (!reason || disabled) return null;

  const source = reason === "exit_intent" ? "configurator_exit_intent" : "configurator_idle_nudge";

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed z-50 left-3 right-3 bottom-[calc(5.5rem+env(safe-area-inset-bottom))] sm:left-auto sm:right-5 sm:w-[360px] lg:bottom-24 pointer-events-none"
    >
      <div className="pointer-events-auto relative rounded-2xl border border-black/10 dark:border-slate-700/80 bg-white/90 dark:bg-slate-900/90 backdrop-blur-2xl shadow-[0_12px_40px_rgba(0,0,0,0.16)] p-3.5 pr-9">
        <button
          type="button"
          onClick={() => setReason(null)}
          aria-label="Fechar aviso"
          className="absolute top-2 right-2 w-7 h-7 rounded-full flex items-center justify-center text-slate-500 hover:text-slate-800 dark:hover:text-white hover:bg-black/5 dark:hover:bg-white/10 transition-colors cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>

        <p className="text-[11px] font-black uppercase tracking-wide text-emerald-700 dark:text-emerald-400 flex items-center gap-1">
          <Zap className="w-3 h-3 fill-current" />
          {reason === "exit_intent" ? "Antes de sair" : "Precisa de ajuda?"}
        </p>
        <p className="mt-1 text-sm font-bold text-[#1d1d1f] dark:text-white leading-snug">
          Seu {summary.modelName} está saindo por{" "}
          <span className="text-emerald-600 dark:text-emerald-400 whitespace-nowrap">
            {formatBRL(summary.estimatedPixCents)} no PIX
          </span>
        </p>
        <p className="mt-0.5 text-[11px] text-slate-600 dark:text-slate-400 leading-snug">
          Furação CNC grátis para seus equipamentos. Ficou com dúvida? Um consultor responde agora.
        </p>

        <div className="mt-2.5 flex items-center gap-2">
          <a
            id={`btn-${source}`}
            href={buildConfiguratorWhatsAppUrl(summary)}
            target="_blank"
            rel="noopener noreferrer"
            data-whatsapp-source={source}
            data-whatsapp-phone={siteConfig.links.whatsappRaw}
            onPointerDown={(e) => refreshConfiguratorWhatsAppHref(e.currentTarget, summary)}
            onFocus={(e) => refreshConfiguratorWhatsAppHref(e.currentTarget, summary)}
            onClick={(e) => {
              handleConfiguratorWhatsAppClick(e, summary, source, `btn-${source}`);
              setReason(null);
            }}
            className="flex-1 min-h-[40px] inline-flex items-center justify-center gap-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-extrabold shadow-md shadow-emerald-600/25 active:scale-95 transition-all cursor-pointer"
          >
            <WhatsAppGlyph className="w-4 h-4" />
            Tirar dúvidas
          </a>
          <button
            type="button"
            onClick={() => {
              setReason(null);
              onContinue();
            }}
            className="flex-1 min-h-[40px] rounded-xl border border-[#0071e3]/30 bg-blue-50/80 dark:bg-slate-800 text-[#0071e3] dark:text-cyan-300 text-xs font-extrabold active:scale-95 transition-all cursor-pointer"
          >
            Ver meu preço
          </button>
        </div>
      </div>
    </div>
  );
};
