"use client";

import React, { useMemo, useState } from "react";
import { Check, Clock, MessageSquarePlus, Pause, Play, RotateCcw, Sparkles, X } from "lucide-react";
import { SanitizedProductionOrder } from "@/lib/production/sanitizeOrderForProduction";
import {
  CARD_STATUS_QUICK_NOTES,
  PRODUCTION_CARD_STATUS_LIST,
  ProductionCardOperationalStatusId,
  extractOrderCardOperationalStatus,
} from "@/lib/production/cardStatus";
import {
  analyzeOrderTraceability,
  formatDurationCompact,
  formatOrderTimestampPtBr,
} from "@/lib/production/productionAnalytics";

export interface ProductionCardStatusModalProps {
  order: SanitizedProductionOrder;
  onClose: () => void;
  onSaveStatus: (
    orderId: string,
    payload: {
      cardStatus: ProductionCardOperationalStatusId;
      cardStatusNote: string;
    }
  ) => Promise<void>;
}

export function ProductionCardStatusModal({
  order,
  onClose,
  onSaveStatus,
}: ProductionCardStatusModalProps) {
  const current = extractOrderCardOperationalStatus(order);
  const trace = useMemo(() => analyzeOrderTraceability(order), [order]);
  const [selectedStatus, setSelectedStatus] = useState<ProductionCardOperationalStatusId>(
    current.statusId
  );
  const [noteText, setNoteText] = useState<string>(current.statusNote);
  const [isSaving, setIsSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState("");

  const handleApply = async (
    overrideStatus?: ProductionCardOperationalStatusId,
    overrideNote?: string
  ) => {
    const targetStatus = overrideStatus !== undefined ? overrideStatus : selectedStatus;
    const targetNote = (overrideNote !== undefined ? overrideNote : noteText).trim().slice(0, 140);

    setIsSaving(true);
    setErrorMsg("");
    try {
      await onSaveStatus(order.$id, {
        cardStatus: targetStatus,
        cardStatusNote: targetNote,
      });
      onClose();
    } catch (e: any) {
      setErrorMsg(e?.message || "Não foi possível salvar o status do card.");
    } finally {
      setIsSaving(false);
    }
  };

  const handleClear = async () => {
    await handleApply("none", "");
  };

  return (
    <div
      className="fixed inset-0 z-[88] bg-black/80 backdrop-blur-md flex items-end sm:items-center justify-center p-0 sm:p-4"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full sm:max-w-xl bg-slate-900 border-t-2 sm:border-2 border-cyan-500/45 rounded-t-[26px] sm:rounded-3xl max-h-[92dvh] flex flex-col overflow-hidden shadow-2xl"
      >
        {/* Cabeçalho */}
        <div className="px-4 sm:px-5 py-3.5 border-b border-slate-800 bg-slate-950 flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-emerald-500/20 border border-emerald-400/45 flex items-center justify-center text-emerald-300 shrink-0">
              <Sparkles className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h3 className="text-sm sm:text-base font-black text-white truncate">
                Status do Dia &amp; Destaque no Card
              </h3>
              <p className="text-[11px] text-cyan-300 font-bold truncate">
                {order.customer_name}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="w-9 h-9 rounded-xl bg-slate-800 hover:bg-rose-500/20 text-slate-300 hover:text-rose-300 flex items-center justify-center cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Corpo */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-4 text-xs">
          {/* Resumo Rastreável de Início & Cronômetro Conectado */}
          <div className="p-2.5 rounded-xl bg-slate-950/90 border border-slate-800 flex flex-wrap items-center justify-between gap-2 text-[11px]">
            <div className="flex items-center gap-2 min-w-0">
              <Clock className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
              <div className="min-w-0">
                <span className="text-slate-400">Lista atual: </span>
                <strong className="text-white">{trace.currentStageTitle}</strong>
                <span className="text-slate-400"> (entrada {formatOrderTimestampPtBr(trace.currentStageEnteredAtIso)})</span>
              </div>
            </div>
            {trace.activeProductionStartedAtIso ? (
              <span className="px-2 py-0.5 rounded-md bg-emerald-500/20 border border-emerald-500/45 text-emerald-200 font-black text-[10px]">
                🔥 Início: {formatOrderTimestampPtBr(trace.activeProductionStartedAtIso)}
                {trace.activeProductionStartedBy ? ` • ${trace.activeProductionStartedBy}` : ""}
                {trace.queueWaitBeforeActiveMs !== null
                  ? ` (fila ${formatDurationCompact(trace.queueWaitBeforeActiveMs)})`
                  : ""}
              </span>
            ) : (
              <span className="px-2 py-0.5 rounded-md bg-amber-500/15 border border-amber-500/40 text-amber-200 font-bold text-[10px]">
                ⏱ Ainda não iniciado — status ativo dispara o cronômetro
              </span>
            )}
          </div>

          {errorMsg && (
            <div className="p-2.5 rounded-xl bg-rose-500/20 border border-rose-500/50 text-rose-200 font-bold">
              ⚠️ {errorMsg}
            </div>
          )}

          {/* 1. Seleção de Cor e Status Operacional */}
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <label className="text-[11px] font-black uppercase tracking-wide text-slate-300">
                1. Escolha o Status e a Cor de Destaque
              </label>
              {(selectedStatus !== "none" || noteText.trim().length > 0) && (
                <button
                  type="button"
                  disabled={isSaving}
                  onClick={handleClear}
                  className="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-rose-500/25 border border-slate-700 hover:border-rose-400/50 text-[11px] font-bold text-slate-300 hover:text-rose-200 inline-flex items-center gap-1 cursor-pointer transition-colors"
                >
                  <RotateCcw className="w-3 h-3" />
                  <span>Limpar Status</span>
                </button>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {PRODUCTION_CARD_STATUS_LIST.map((st) => {
                const active = selectedStatus === st.id;
                return (
                  <button
                    key={st.id}
                    type="button"
                    onClick={() => setSelectedStatus(active ? "none" : st.id)}
                    onDoubleClick={() => void handleApply(st.id)}
                    className={`p-2.5 rounded-2xl border-2 text-left transition-all cursor-pointer flex items-start gap-2.5 active:scale-[0.99] ${
                      active
                        ? st.selectorActiveClass
                        : "bg-slate-950/90 hover:bg-slate-800/80 border-slate-800 text-slate-200"
                    }`}
                  >
                    <span
                      className="w-7 h-7 rounded-xl flex items-center justify-center text-base shrink-0 border border-white/15 shadow-sm"
                      style={{ backgroundColor: `${st.accentHex}26` }}
                    >
                      {st.emoji}
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-1">
                        <span className="font-black text-xs truncate">{st.label}</span>
                        {active && (
                          <span
                            className="w-4 h-4 rounded-full flex items-center justify-center text-slate-950 shrink-0"
                            style={{ backgroundColor: st.accentHex }}
                          >
                            <Check className="w-3 h-3 stroke-[3]" />
                          </span>
                        )}
                      </div>
                      <p className="text-[10px] text-slate-400 leading-snug line-clamp-2 mt-0.5">
                        {st.description}
                      </p>
                      <div className="mt-1">
                        {st.executionPhase === "active_production" ? (
                          <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-emerald-500/15 border border-emerald-500/35 text-emerald-300 text-[9px] font-black">
                            <Play className="w-2.5 h-2.5 shrink-0" />
                            <span>Inicia / mantém cronômetro</span>
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-amber-500/15 border border-amber-500/35 text-amber-200 text-[9px] font-black">
                            <Pause className="w-2.5 h-2.5 shrink-0" />
                            <span>Pausa cronômetro automaticamente</span>
                          </span>
                        )}
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* 2. Observações Rápidas Selecionáveis + Texto Livre */}
          <div className="space-y-2 pt-1 border-t border-slate-800/80">
            <label className="text-[11px] font-black uppercase tracking-wide text-slate-300 flex items-center gap-1.5">
              <MessageSquarePlus className="w-3.5 h-3.5 text-cyan-400" />
              <span>2. Observação Rápida Visível na Capa do Card (Opcional)</span>
            </label>

            <input
              type="text"
              value={noteText}
              maxLength={140}
              onChange={(e) => setNoteText(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  void handleApply();
                }
              }}
              placeholder="Digite uma observação rápida ou toque em uma opção abaixo..."
              className="w-full min-h-[40px] px-3 py-2 rounded-xl bg-slate-950 border border-slate-700 focus:border-cyan-400 focus:outline-none text-white font-bold text-xs"
            />

            <div className="flex flex-wrap gap-1.5 pt-0.5">
              {CARD_STATUS_QUICK_NOTES.map((presetNote) => {
                const isNoteSelected = noteText.trim().toLowerCase() === presetNote.toLowerCase();
                return (
                  <button
                    key={presetNote}
                    type="button"
                    onClick={() =>
                      setNoteText((prev) =>
                        prev.trim().toLowerCase() === presetNote.toLowerCase() ? "" : presetNote
                      )
                    }
                    className={`px-2.5 py-1 rounded-xl border text-[11px] font-bold cursor-pointer transition-all active:scale-95 ${
                      isNoteSelected
                        ? "bg-cyan-600 text-white border-cyan-400 shadow"
                        : "bg-slate-950 hover:bg-slate-800 text-slate-300 border-slate-800"
                    }`}
                  >
                    {presetNote}
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* Rodapé */}
        <div className="px-4 sm:px-5 py-3 border-t border-slate-800 bg-slate-950 flex items-center justify-between gap-2 shrink-0">
          <span className="text-[10px] text-slate-400 hidden sm:inline">
            Sincroniza cronômetro, logs de horário e telas da fábrica ao vivo
          </span>
          <div className="flex items-center gap-2 ml-auto">
            <button
              type="button"
              onClick={onClose}
              className="min-h-[38px] px-3.5 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 font-bold text-xs cursor-pointer"
            >
              Cancelar
            </button>
            <button
              type="button"
              disabled={isSaving}
              onClick={() => void handleApply()}
              className="min-h-[38px] px-4 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white font-black text-xs inline-flex items-center gap-1.5 cursor-pointer shadow-lg border border-emerald-700"
            >
              <Check className="w-4 h-4" />
              <span>{isSaving ? "Salvando..." : "Aplicar no Card"}</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
