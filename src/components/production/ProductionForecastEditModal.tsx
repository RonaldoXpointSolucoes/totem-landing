"use client";

import React, { useMemo, useState } from "react";
import {
  Calendar,
  Check,
  Clock,
  Cpu,
  RefreshCw,
  RotateCcw,
  X,
} from "lucide-react";
import { SanitizedProductionOrder } from "@/lib/production/sanitizeOrderForProduction";
import { OrderForecastResult } from "@/lib/production/productionForecasting";

export interface ProductionForecastEditModalProps {
  order: SanitizedProductionOrder;
  forecast?: OrderForecastResult;
  operatorName: string;
  onClose: () => void;
  onSaveForecast: (
    orderId: string,
    payload: {
      manualPredictedAt: string | null;
      manualPredictedLocal: string | null;
      manualPredictedNote: string;
      deadlineDate?: string;
    }
  ) => Promise<void>;
}

const QUICK_TIMES = [
  "09:00",
  "10:30",
  "12:00",
  "14:00",
  "15:30",
  "17:00",
  "18:00",
];

function toLocalYmdHm(isoOrLocal?: string | null): { ymd: string; hm: string } {
  const raw = String(isoOrLocal || "").trim();
  const localMatch = raw.match(/^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2})/);
  if (localMatch && !raw.endsWith("Z")) {
    return { ymd: localMatch[1], hm: localMatch[2] };
  }
  const d = raw ? new Date(raw) : new Date();
  const valid = Number.isNaN(d.getTime()) ? new Date() : d;
  const yyyy = valid.getFullYear();
  const mm = String(valid.getMonth() + 1).padStart(2, "0");
  const dd = String(valid.getDate()).padStart(2, "0");
  const hh = String(valid.getHours()).padStart(2, "0");
  const mi = String(valid.getMinutes()).padStart(2, "0");
  return { ymd: `${yyyy}-${mm}-${dd}`, hm: `${hh}:${mi}` };
}

function buildQuickDateOption(offsetDays: number, businessOnly = false): {
  label: string;
  ymd: string;
} {
  const d = new Date();
  d.setHours(12, 0, 0, 0);
  if (!businessOnly) {
    d.setDate(d.getDate() + offsetDays);
  } else {
    let added = 0;
    while (added < offsetDays) {
      d.setDate(d.getDate() + 1);
      const wd = d.getDay();
      if (wd !== 0 && wd !== 6) added++;
    }
  }
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  const dd = String(d.getDate()).padStart(2, "0");
  const ymd = `${yyyy}-${mm}-${dd}`;
  const ddmm = `${dd}/${mm}`;

  let label = ddmm;
  if (offsetDays === 0) label = `Hoje (${ddmm})`;
  else if (offsetDays === 1 && !businessOnly) label = `Amanhã (${ddmm})`;
  else if (businessOnly) label = `+${offsetDays}d úteis (${ddmm})`;
  else label = `+${offsetDays} dias (${ddmm})`;

  return { label, ymd };
}

export function ProductionForecastEditModal({
  order,
  forecast,
  operatorName,
  onClose,
  onSaveForecast,
}: ProductionForecastEditModalProps) {
  const exec = order.delivery_address?.executionOrder || {};
  const initialSource =
    exec.manualPredictedLocal ||
    exec.manualPredictedAt ||
    forecast?.predictedAtIso ||
    new Date().toISOString();

  const initialParsed = toLocalYmdHm(initialSource);
  const [dateYmd, setDateYmd] = useState<string>(initialParsed.ymd);
  const [timeHm, setTimeHm] = useState<string>(
    exec.manualPredictedLocal ? initialParsed.hm : "17:00"
  );
  const [note, setNote] = useState<string>(
    String(exec.manualPredictedNote || "").trim()
  );
  const [syncOdooDeadline, setSyncOdooDeadline] = useState<boolean>(true);
  const [isSaving, setIsSaving] = useState(false);

  const quickDates = useMemo(
    () => [
      buildQuickDateOption(0),
      buildQuickDateOption(1),
      buildQuickDateOption(2),
      buildQuickDateOption(3),
      buildQuickDateOption(5, true),
    ],
    []
  );

  const previewLabel = useMemo(() => {
    if (!dateYmd) return "Selecione uma data";
    const d = new Date(`${dateYmd}T${timeHm || "17:00"}:00`);
    if (Number.isNaN(d.getTime())) return `${dateYmd} ${timeHm}`;
    return d.toLocaleString("pt-BR", {
      weekday: "long",
      day: "2-digit",
      month: "2-digit",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });
  }, [dateYmd, timeHm]);

  const handleApply = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!dateYmd) return;
    const cleanHm = /^\d{2}:\d{2}$/.test(timeHm) ? timeHm : "17:00";
    const localStr = `${dateYmd}T${cleanHm}`;
    const parsed = new Date(`${localStr}:00`);
    const isoStr = Number.isNaN(parsed.getTime())
      ? new Date().toISOString()
      : parsed.toISOString();

    setIsSaving(true);
    try {
      await onSaveForecast(order.$id, {
        manualPredictedAt: isoStr,
        manualPredictedLocal: localStr,
        manualPredictedNote: note.trim().slice(0, 140),
        ...(syncOdooDeadline ? { deadlineDate: dateYmd } : {}),
      });
      onClose();
    } finally {
      setIsSaving(false);
    }
  };

  const handleResetAutomatic = async () => {
    setIsSaving(true);
    try {
      await onSaveForecast(order.$id, {
        manualPredictedAt: null,
        manualPredictedLocal: null,
        manualPredictedNote: "",
      });
      onClose();
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[85] bg-black/75 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full sm:max-w-lg bg-slate-900 border-t-2 sm:border-2 border-cyan-500/40 rounded-t-[28px] sm:rounded-3xl shadow-2xl overflow-hidden animate-in slide-in-from-bottom sm:zoom-in-95 duration-200"
      >
        <div className="px-5 py-4 bg-gradient-to-r from-slate-950 via-cyan-950/35 to-slate-950 border-b border-slate-800 flex items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="flex items-center gap-1.5 text-[10px] font-black uppercase tracking-wider text-cyan-300">
              <Calendar className="w-3.5 h-3.5 text-cyan-400" />
              <span>Ajustar Data e Hora Prevista (Prev)</span>
            </div>
            <h3 className="text-sm sm:text-base font-black text-white truncate mt-0.5">
              {order.customer_name}
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-8 h-8 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 flex items-center justify-center cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleApply} className="p-5 space-y-4">
          {forecast && (
            <div className="p-3 rounded-2xl bg-slate-950/90 border border-slate-800 flex items-center justify-between gap-3 text-xs">
              <div className="flex items-center gap-2 min-w-0">
                <Cpu className="w-4 h-4 text-cyan-400 shrink-0" />
                <div className="min-w-0">
                  <p className="text-[10px] font-bold uppercase text-slate-400">
                    Estimativa Automática da Fila
                  </p>
                  <p className="font-black text-cyan-200 truncate">
                    {forecast.autoPredictedShortLabel || forecast.predictedShortLabel} (Janela{" "}
                    {forecast.windowShortLabel})
                  </p>
                </div>
              </div>
              {Boolean(exec.manualPredictedLocal || exec.manualPredictedAt) && (
                <button
                  type="button"
                  disabled={isSaving}
                  onClick={handleResetAutomatic}
                  className="px-2.5 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-amber-300 text-[11px] font-black inline-flex items-center gap-1 shrink-0 cursor-pointer active:scale-95 transition-all"
                  title="Remover horário fixo e voltar para o cálculo automático da fila"
                >
                  <RotateCcw className="w-3 h-3" />
                  <span>Voltar Auto</span>
                </button>
              )}
            </div>
          )}

          {/* Atalhos rápidos de Data */}
          <div className="space-y-1.5">
            <label className="block text-[10.5px] font-black uppercase tracking-wider text-slate-300">
              Atalhos Rápidos de Data
            </label>
            <div className="flex items-center gap-1.5 flex-wrap">
              {quickDates.map((qd) => {
                const active = dateYmd === qd.ymd;
                return (
                  <button
                    key={qd.label}
                    type="button"
                    onClick={() => setDateYmd(qd.ymd)}
                    className={`min-h-[34px] px-2.5 py-1 rounded-xl text-xs font-extrabold border cursor-pointer active:scale-95 transition-all ${
                      active
                        ? "bg-cyan-600 text-white border-cyan-300 shadow"
                        : "bg-slate-950 hover:bg-slate-800 text-slate-300 border-slate-800"
                    }`}
                  >
                    {qd.label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Inputs nativos de Data e Hora */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-[10.5px] font-black uppercase tracking-wider text-slate-300 mb-1">
                <Calendar className="w-3 h-3 inline mr-1 text-cyan-400" />
                Data Prevista
              </label>
              <input
                type="date"
                required
                value={dateYmd}
                onChange={(e) => setDateYmd(e.target.value)}
                className="w-full min-h-[42px] px-3 py-2 rounded-xl bg-slate-950 border border-slate-700 focus:border-cyan-400 focus:outline-none text-sm font-black text-white"
              />
            </div>

            <div>
              <label className="block text-[10.5px] font-black uppercase tracking-wider text-slate-300 mb-1">
                <Clock className="w-3 h-3 inline mr-1 text-emerald-400" />
                Horário Previsto
              </label>
              <input
                type="time"
                required
                value={timeHm}
                onChange={(e) => setTimeHm(e.target.value)}
                className="w-full min-h-[42px] px-3 py-2 rounded-xl bg-slate-950 border border-slate-700 focus:border-emerald-400 focus:outline-none text-sm font-mono font-black text-white"
              />
            </div>
          </div>

          {/* Atalhos rápidos de Horário */}
          <div className="space-y-1.5">
            <label className="block text-[10.5px] font-black uppercase tracking-wider text-slate-300">
              Atalhos de Horário
            </label>
            <div className="flex items-center gap-1.5 flex-wrap">
              {QUICK_TIMES.map((qt) => {
                const active = timeHm === qt;
                return (
                  <button
                    key={qt}
                    type="button"
                    onClick={() => setTimeHm(qt)}
                    className={`min-h-[32px] px-2.5 py-1 rounded-xl text-xs font-mono font-black border cursor-pointer active:scale-95 transition-all ${
                      active
                        ? "bg-emerald-600 text-white border-emerald-300 shadow"
                        : "bg-slate-950 hover:bg-slate-800 text-slate-300 border-slate-800"
                    }`}
                  >
                    {qt}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Observação opcional do agendamento */}
          <div>
            <label className="block text-[10.5px] font-black uppercase tracking-wider text-slate-300 mb-1">
              Motivo / Observação do Horário (Opcional)
            </label>
            <input
              type="text"
              maxLength={140}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="Ex: Transportadora coleta às 15h30 / Cliente retira no local..."
              className="w-full min-h-[40px] px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 focus:border-cyan-400 focus:outline-none text-xs font-semibold text-white placeholder-slate-500"
            />
          </div>

          <label className="flex items-center gap-2 text-xs text-slate-300 font-semibold cursor-pointer select-none">
            <input
              type="checkbox"
              checked={syncOdooDeadline}
              onChange={(e) => setSyncOdooDeadline(e.target.checked)}
              className="w-4 h-4 rounded accent-cyan-500"
            />
            <span>Sincronizar esta data também no prazo do card no Odoo</span>
          </label>

          {/* Prévia final */}
          <div className="p-3 rounded-2xl bg-cyan-950/35 border border-cyan-500/35 flex items-center justify-between gap-2 text-xs">
            <span className="text-slate-300 font-bold">Nova previsão no card:</span>
            <span className="font-black text-cyan-200 capitalize">{previewLabel}</span>
          </div>

          <div className="pt-1 flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={onClose}
              className="min-h-[42px] px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-extrabold cursor-pointer"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={isSaving || !dateYmd}
              className="min-h-[42px] px-5 py-2 rounded-xl bg-gradient-to-r from-cyan-500 to-emerald-500 hover:brightness-110 active:scale-95 disabled:opacity-50 text-slate-950 text-xs font-black inline-flex items-center gap-1.5 cursor-pointer shadow-lg"
            >
              {isSaving ? (
                <RefreshCw className="w-4 h-4 animate-spin" />
              ) : (
                <Check className="w-4 h-4" />
              )}
              <span>Salvar Data e Hora</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
