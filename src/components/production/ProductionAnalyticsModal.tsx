"use client";

import React, { useMemo, useState } from "react";
import {
  Activity,
  AlertTriangle,
  BarChart3,
  CheckCircle2,
  Clock,
  Download,
  Flame,
  Search,
  Wrench,
  X,
} from "lucide-react";
import { ProductionStageColumnDef } from "@/lib/production/productionStages";
import { SanitizedProductionOrder } from "@/lib/production/sanitizeOrderForProduction";
import {
  DELAY_CAUSE_LABELS,
  buildProductionAnalyticsCsv,
  computeWorkshopAnalytics,
  formatDurationCompact,
} from "@/lib/production/productionAnalytics";

export interface ProductionAnalyticsModalProps {
  orders: SanitizedProductionOrder[];
  columns: ProductionStageColumnDef[];
  onClose: () => void;
  onSelectOrder: (order: SanitizedProductionOrder) => void;
}

type AnalyticsFilterMode = "all" | "overdue" | "high_demand" | "technical";

export function ProductionAnalyticsModal({
  orders,
  columns,
  onClose,
  onSelectOrder,
}: ProductionAnalyticsModalProps) {
  const [filterMode, setFilterMode] = useState<AnalyticsFilterMode>("all");
  const [query, setQuery] = useState("");

  const summary = useMemo(
    () => computeWorkshopAnalytics(orders, columns),
    [orders, columns]
  );

  const filteredAnalyses = useMemo(() => {
    const q = query.trim().toLowerCase();
    return summary.orderAnalyses
      .filter((a) => {
        if (filterMode === "overdue" && !a.isOverdue) return false;
        if (
          filterMode === "high_demand" &&
          a.diagnosisCode !== "high_demand" &&
          a.manualCause !== "high_demand"
        ) {
          return false;
        }
        if (
          filterMode === "technical" &&
          a.diagnosisCode !== "technical_or_bottleneck" &&
          a.diagnosisCode !== "technical_hold" &&
          a.manualCause !== "technical_failure" &&
          a.manualCause !== "material_shortage" &&
          a.manualCause !== "waiting_customer"
        ) {
          return false;
        }
        if (q) {
          const hay = `${a.orderNumber} ${a.customerName} ${a.currentStageTitle} ${a.diagnosisLabel}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      })
      .sort((a, b) => b.totalQueueElapsedMs - a.totalQueueElapsedMs);
  }, [summary.orderAnalyses, filterMode, query]);

  const maxStageAvgMs = useMemo(
    () => Math.max(1, ...summary.columnStats.map((c) => c.avgDurationMs)),
    [summary.columnStats]
  );

  const handleDownloadCsv = () => {
    const csv = buildProductionAnalyticsCsv(filteredAnalyses, columns);
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `rastreabilidade-producao-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div
      className="fixed inset-0 z-[80] bg-black/80 backdrop-blur-md flex items-end sm:items-center justify-center p-0 sm:p-4 overflow-y-auto"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full sm:max-w-6xl bg-slate-900 border-t-2 sm:border-2 border-indigo-500/40 rounded-t-[28px] sm:rounded-3xl max-h-[94dvh] flex flex-col overflow-hidden shadow-2xl"
      >
        {/* Header */}
        <div className="px-4 sm:px-6 py-4 border-b border-slate-800 bg-slate-950 flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-indigo-500/20 border border-indigo-400/45 flex items-center justify-center text-indigo-300 shrink-0">
              <BarChart3 className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h2 className="text-base sm:text-lg font-black text-white truncate">
                Gestão MES — Rastreabilidade de Filas, Gargalos & Causa de Atrasos
              </h2>
              <p className="text-[11px] text-slate-400 truncate">
                Tempo em cada fila, carga de pedidos na entrada e diagnóstico Alta Demanda vs. Falha Técnica
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleDownloadCsv}
              className="min-h-[38px] px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-black text-xs inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Exportar CSV</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              className="w-10 h-10 rounded-xl bg-slate-800 hover:bg-rose-500/20 text-slate-300 hover:text-rose-300 flex items-center justify-center cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-5 text-xs">
          {/* 1. KPIs Executivos */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="p-3.5 rounded-2xl bg-slate-950 border border-slate-800 space-y-1">
              <span className="text-[10px] font-black uppercase text-slate-400 flex items-center gap-1">
                <Clock className="w-3.5 h-3.5 text-cyan-400" />
                <span>Lead Time Médio na Linha</span>
              </span>
              <div className="text-xl sm:text-2xl font-black text-white font-mono">
                {formatDurationCompact(summary.avgLeadTimeMs)}
              </div>
              <p className="text-[10px] text-slate-400">
                Meta industrial: 5 dias úteis • {summary.totalActiveOrders} pedidos ({summary.totalActiveUnits} un.)
              </p>
            </div>

            <div className="p-3.5 rounded-2xl bg-slate-950 border border-slate-800 space-y-1">
              <span className="text-[10px] font-black uppercase text-slate-400 flex items-center gap-1">
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
                <span>Pontualidade (SLA)</span>
              </span>
              <div className="text-xl sm:text-2xl font-black text-emerald-300 font-mono">
                {summary.onTimeRatePct}%
              </div>
              <p className="text-[10px] text-slate-400">
                {summary.overdueOrdersCount} pedido(s) acima do prazo previsto
              </p>
            </div>

            <div className="p-3.5 rounded-2xl bg-slate-950 border border-slate-800 space-y-1">
              <span className="text-[10px] font-black uppercase text-slate-400 flex items-center gap-1">
                <Activity className="w-3.5 h-3.5 text-indigo-400" />
                <span>Carga Atual da Fábrica (WIP)</span>
              </span>
              <div className="text-xl sm:text-2xl font-black text-indigo-300 font-mono">
                {summary.currentWipLoadPct}%
              </div>
              <p className="text-[10px] text-slate-400">
                Demanda atual:{" "}
                <strong className="uppercase text-white">{summary.currentDemandLevel}</strong>
              </p>
            </div>

            <div className="p-3.5 rounded-2xl bg-slate-950 border border-slate-800 space-y-1">
              <span className="text-[10px] font-black uppercase text-slate-400 flex items-center gap-1">
                <Flame className="w-3.5 h-3.5 text-amber-400" />
                <span>Diagnóstico dos Atrasos</span>
              </span>
              <div className="flex items-center gap-2 pt-0.5 flex-wrap">
                <span className="px-2 py-0.5 rounded-lg bg-amber-500/20 text-amber-200 border border-amber-500/40 font-black text-[11px]">
                  📈 Alta Demanda: {summary.highDemandDelayedCount}
                </span>
                <span className="px-2 py-0.5 rounded-lg bg-rose-500/20 text-rose-200 border border-rose-500/40 font-black text-[11px]">
                  🔧 Técnico / Gargalo: {summary.technicalDelayedCount + summary.waitingCustomerDelayedCount + summary.materialShortageDelayedCount}
                </span>
              </div>
              <p className="text-[10px] text-slate-400 pt-0.5">
                {summary.bottleneckStage
                  ? `Maior gargalo: ${summary.bottleneckStage.shortTitle}`
                  : "Sem gargalo crítico ativo"}
              </p>
            </div>
          </div>

          {/* 2. Tempo Médio e Ocupação por Lista */}
          <div className="p-4 rounded-2xl bg-slate-950 border border-slate-800 space-y-3">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <h3 className="font-black uppercase text-xs text-cyan-300 flex items-center gap-1.5">
                <BarChart3 className="w-4 h-4" />
                <span>Tempo Médio & Ocupação por Lista (Análise de Gargalos)</span>
              </h3>
              {summary.bottleneckStage && (
                <span className="px-2.5 py-1 rounded-xl bg-amber-500/20 text-amber-200 border border-amber-400/50 text-[11px] font-black">
                  ⚠️ Gargalo Atual: {summary.bottleneckStage.title} (Média{" "}
                  {formatDurationCompact(summary.bottleneckStage.avgDurationMs)})
                </span>
              )}
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2.5">
              {summary.columnStats.map((st) => {
                const barWidthPct = Math.max(
                  6,
                  Math.round((st.avgDurationMs / maxStageAvgMs) * 100)
                );
                return (
                  <div
                    key={st.key}
                    className={`p-3 rounded-xl border space-y-2 ${
                      st.isBottleneck
                        ? "bg-amber-950/25 border-amber-500/60"
                        : "bg-slate-900/90 border-slate-800"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <span
                          className="w-2.5 h-2.5 rounded-full shrink-0"
                          style={{ backgroundColor: st.accentHex }}
                        />
                        <span className="font-black text-white truncate">
                          {st.shortTitle}
                        </span>
                      </div>
                      <span className="font-mono font-black text-cyan-300 shrink-0">
                        Média {st.avgDurationMs > 0 ? formatDurationCompact(st.avgDurationMs) : "0m"}
                      </span>
                    </div>

                    <div className="w-full h-2 rounded-full bg-slate-800 overflow-hidden">
                      <div
                        className="h-full rounded-full transition-all"
                        style={{
                          width: `${st.avgDurationMs > 0 ? barWidthPct : 0}%`,
                          backgroundColor: st.accentHex,
                        }}
                      />
                    </div>

                    <div className="flex items-center justify-between text-[10px] text-slate-400 font-semibold">
                      <span>
                        Fila agora: <strong className="text-white">{st.currentOrders}</strong>/{st.wipLimit} ({st.currentUnits} un.)
                      </span>
                      <span>
                        Máx: <strong className="text-slate-200">{st.maxDurationMs > 0 ? formatDurationCompact(st.maxDurationMs) : "0m"}</strong>
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* 3. Tabela Rastreável de Todos os Pedidos */}
          <div className="p-4 rounded-2xl bg-slate-950 border border-slate-800 space-y-3">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
              <div className="flex items-center gap-1.5 flex-wrap">
                {(
                  [
                    { id: "all", label: `Todos (${summary.orderAnalyses.length})` },
                    {
                      id: "overdue",
                      label: `Em Atraso (${summary.orderAnalyses.filter((a) => a.isOverdue).length})`,
                    },
                    { id: "high_demand", label: "Alta Demanda" },
                    { id: "technical", label: "Falha Técnica / Medidas" },
                  ] as const
                ).map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setFilterMode(tab.id)}
                    className={`min-h-[34px] px-3 py-1 rounded-xl border text-[11px] font-extrabold cursor-pointer ${
                      filterMode === tab.id
                        ? "bg-indigo-600 text-white border-indigo-400"
                        : "bg-slate-900 text-slate-300 border-slate-700 hover:text-white"
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>

              <div className="relative min-w-[200px] sm:w-64">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Filtrar pedido ou cliente..."
                  className="w-full min-h-[34px] pl-8 pr-2.5 py-1 rounded-xl bg-slate-900 border border-slate-700 text-white text-xs"
                />
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-800 text-[10px] font-black uppercase text-slate-400">
                    <th className="py-2 pr-3">Data</th>
                    <th className="py-2 pr-3">Pedido / Cliente</th>
                    <th className="py-2 pr-3">Lista Atual</th>
                    <th className="py-2 pr-3">Nesta Fila</th>
                    <th className="py-2 pr-3">Tempo Total</th>
                    <th className="py-2 pr-3">Carga na Entrada (Pré / CNC)</th>
                    <th className="py-2 pr-3">Diagnóstico & Causa</th>
                    <th className="py-2 text-right">Ação</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/70">
                  {filteredAnalyses.map((a) => {
                    const matchedOrder = orders.find((o) => o.$id === a.orderId);
                    return (
                      <tr
                        key={a.orderId}
                        className="hover:bg-slate-900/60 transition-colors"
                      >
                        <td className="py-2.5 pr-3 font-mono font-bold text-slate-300 whitespace-nowrap">
                          {a.dayMonthLabel}
                        </td>
                        <td className="py-2.5 pr-3 min-w-[180px]">
                          <div className="font-black text-white truncate max-w-[240px]">
                            {a.customerName}
                          </div>
                          <div className="text-[10px] font-mono text-slate-400">
                            {a.orderNumber} • {a.totalUnits} un.
                          </div>
                        </td>
                        <td className="py-2.5 pr-3 whitespace-nowrap font-bold text-cyan-300">
                          {a.currentStageTitle}
                        </td>
                        <td className="py-2.5 pr-3 font-mono font-bold whitespace-nowrap text-slate-200">
                          {formatDurationCompact(a.currentStageElapsedMs)}
                        </td>
                        <td className="py-2.5 pr-3 font-mono font-bold whitespace-nowrap">
                          <span
                            className={
                              a.isOverdue ? "text-rose-400" : "text-emerald-300"
                            }
                          >
                            {formatDurationCompact(a.totalQueueElapsedMs)}
                          </span>
                        </td>
                        <td className="py-2.5 pr-3 whitespace-nowrap">
                          {a.entryWipSnapshot ? (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-slate-900 border border-slate-700 text-[10px] font-mono text-slate-200">
                              Pré: <strong>{a.entryWipSnapshot.preProductionOrders}</strong> •
                              CNC: <strong>{a.entryWipSnapshot.inProductionOrders}</strong> (
                              {a.entryWipSnapshot.capacityRatioPct}%)
                            </span>
                          ) : (
                            <span className="text-slate-500 text-[10px]">Sem snapshot</span>
                          )}
                        </td>
                        <td className="py-2.5 pr-3 min-w-[180px]">
                          <span
                            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-lg text-[10px] font-black border ${
                              a.diagnosisCode === "high_demand"
                                ? "bg-amber-500/20 text-amber-200 border-amber-500/45"
                                : a.diagnosisCode === "technical_or_bottleneck"
                                ? "bg-rose-500/20 text-rose-200 border-rose-500/45"
                                : a.diagnosisCode === "technical_hold"
                                ? "bg-orange-500/20 text-orange-200 border-orange-500/45"
                                : a.diagnosisCode === "completed"
                                ? "bg-emerald-500/20 text-emerald-200 border-emerald-500/45"
                                : "bg-slate-800 text-slate-200 border-slate-700"
                            }`}
                          >
                            {a.diagnosisCode === "technical_or_bottleneck" && (
                              <Wrench className="w-3 h-3 shrink-0" />
                            )}
                            {a.diagnosisCode === "high_demand" && (
                              <AlertTriangle className="w-3 h-3 shrink-0" />
                            )}
                            <span>{a.diagnosisLabel}</span>
                          </span>
                          {a.manualCause !== "none" && (
                            <div className="text-[10px] text-slate-400 mt-0.5">
                              Apontado: {DELAY_CAUSE_LABELS[a.manualCause]}
                            </div>
                          )}
                        </td>
                        <td className="py-2.5 text-right whitespace-nowrap">
                          {matchedOrder && (
                            <button
                              type="button"
                              onClick={() => onSelectOrder(matchedOrder)}
                              className="px-2.5 py-1 rounded-lg bg-cyan-600/25 hover:bg-cyan-600/45 border border-cyan-400/45 text-cyan-200 font-bold text-[11px] cursor-pointer"
                            >
                              Ficha / Causa
                            </button>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
