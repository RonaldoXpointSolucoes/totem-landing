"use client";

import React from "react";
import { formatBRL, simulateMercadoPagoCardBreakdown } from "@/modules/pricing/pricingEngine";
import { Button } from "@/components/ui";
import { ArrowRight, ShoppingCart, ChevronLeft } from "lucide-react";

interface StickyBottomBarProps {
  currentStep: number;
  totalSteps: number;
  totalPriceCents: number;
  cardTotalPriceCents?: number;
  onNext: () => void;
  onBack: () => void;
  isLastStep?: boolean;
  nextButtonLabel?: string;
  isNextDisabled?: boolean;
  /** Rótulo do preço (padrão: "Total Atual"). Ex.: "Sua montagem" nas etapas iniciais. */
  priceLabel?: string;
  /** Destaque temporário do preço (ex.: após o aviso "Ver meu preço"). */
  highlightPrice?: boolean;
}

export const StickyBottomBar: React.FC<StickyBottomBarProps> = ({
  currentStep,
  totalSteps,
  totalPriceCents,
  cardTotalPriceCents,
  onNext,
  onBack,
  isLastStep = false,
  nextButtonLabel,
  isNextDisabled = false,
  priceLabel = "Total Atual",
  highlightPrice = false,
}) => {
  return (
    <div className="fixed bottom-0 left-0 right-0 z-40 bg-white/95 dark:bg-slate-950/95 border-t border-black/10 dark:border-slate-800/90 backdrop-blur-2xl px-3 sm:px-4 py-2 sm:py-2.5 pb-[max(0.6rem,env(safe-area-inset-bottom))] shadow-[0_-8px_30px_rgba(0,0,0,0.08)] dark:shadow-[0_-10px_30px_rgba(0,0,0,0.6)] transition-colors duration-300">
      <div className="max-w-6xl mx-auto flex items-center justify-between gap-2 sm:gap-3">
        {/* Lado Esquerdo: Botão Voltar + Preço Total */}
        <div className="flex items-center gap-2 sm:gap-3 flex-1 min-w-0">
          {currentStep > 1 && (
            <button
              onClick={onBack}
              className="w-9 h-9 sm:w-11 sm:h-11 shrink-0 rounded-xl border border-black/10 dark:border-slate-700/80 bg-[#f5f5f7] dark:bg-slate-900/90 text-slate-700 dark:text-slate-300 hover:text-black dark:hover:text-white hover:border-black/20 dark:hover:border-slate-600 active:scale-90 flex items-center justify-center transition-all cursor-pointer shadow-sm"
              aria-label="Voltar etapa"
            >
              <ChevronLeft className="w-5 h-5" />
            </button>
          )}

          <div
            className={`flex flex-col min-w-0 rounded-xl transition-all duration-300 ${
              highlightPrice
                ? "ring-2 ring-emerald-500/60 bg-emerald-50/80 dark:bg-emerald-950/40 px-2 py-0.5 -mx-1 scale-[1.03]"
                : ""
            }`}
            aria-live="polite"
          >
            <div className="flex items-center gap-1.5 flex-wrap">
              <span className="text-[10px] text-slate-500 dark:text-slate-400 font-bold uppercase tracking-wider whitespace-nowrap">
                {priceLabel}
              </span>
              <span className="text-[9px] font-black px-1.5 py-0.5 rounded-full bg-emerald-100 dark:bg-emerald-950/80 text-emerald-700 dark:text-emerald-400 uppercase tracking-wide whitespace-nowrap shrink-0">
                no PIX
              </span>
            </div>
            <div className="flex items-baseline gap-2">
              <span className="text-base sm:text-xl font-black text-[#0071e3] dark:text-cyan-400 tracking-tight leading-tight whitespace-nowrap">
                {formatBRL(totalPriceCents)}
              </span>
            </div>
            {cardTotalPriceCents && cardTotalPriceCents > totalPriceCents && (() => {
              const cardSim = simulateMercadoPagoCardBreakdown(totalPriceCents);
              return (
                <span className="text-[10px] text-slate-500 dark:text-slate-400 font-medium leading-tight flex flex-wrap items-baseline gap-x-1">
                  <span className="whitespace-nowrap">
                    Cartão: 1x {formatBRL(cardSim.safeCardChargeCents)}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span className="whitespace-nowrap">
                    10x ~{formatBRL(cardSim.buyer10xInstallmentCents)} (MP)
                  </span>
                </span>
              );
            })()}
          </div>
        </div>

        {/* Lado Direito: Indicador de Etapa + Botão Principal */}
        <div className="flex items-center gap-2 sm:gap-3 shrink-0">
          <span className="hidden md:inline-block text-xs text-slate-500 dark:text-slate-400 font-medium whitespace-nowrap">
            Etapa <strong className="text-[#1d1d1f] dark:text-white font-bold">{currentStep}</strong> de {totalSteps}
          </span>

          <Button
            variant="primary"
            size="md"
            onClick={onNext}
            disabled={isNextDisabled}
            className={`min-h-[42px] sm:min-h-[44px] px-3.5 sm:px-7 font-bold shadow-md shadow-blue-500/25 active:scale-95 text-xs sm:text-sm group transition-all whitespace-nowrap shrink-0 ${
              isNextDisabled
                ? "opacity-50 cursor-not-allowed pointer-events-none saturate-50 shadow-none"
                : ""
            }`}
          >
            {isLastStep ? (
              <>
                <ShoppingCart className="w-4 h-4 mr-1.5 shrink-0" />
                <span className="sm:hidden">Ao Carrinho</span>
                <span className="hidden sm:inline">Adicionar ao Carrinho</span>
              </>
            ) : (
              <>
                <span>{nextButtonLabel || "Continuar"}</span>
                <ArrowRight className="w-4 h-4 ml-1.5 shrink-0 transition-transform group-hover:translate-x-1" />
              </>
            )}
          </Button>
        </div>
      </div>
    </div>
  );
};
