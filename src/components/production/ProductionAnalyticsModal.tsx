"use client";

import React, { useMemo, useState } from "react";
import {
  Activity,
  AlertTriangle,
  Award,
  BarChart3,
  Calendar,
  CheckCircle2,
  Clock,
  Cpu,
  Download,
  Flame,
  Gauge,
  Search,
  Sparkles,
  TrendingUp,
  Users,
  Wrench,
  X,
} from "lucide-react";
import { ProductionStageColumnDef } from "@/lib/production/productionStages";
import { SanitizedProductionOrder } from "@/lib/production/sanitizeOrderForProduction";
import { ProductionTeamMember } from "@/lib/production/productionTeam";
import {
  DELAY_CAUSE_LABELS,
  buildProductionAnalyticsCsv,
  computeWorkshopAnalytics,
  formatDurationCompact,
  formatOrderTimestampPtBr,
} from "@/lib/production/productionAnalytics";
import { computeWorkshopForecastAndTeamIntel } from "@/lib/production/productionForecasting";

export interface ProductionAnalyticsModalProps {
  orders: SanitizedProductionOrder[];
  columns: ProductionStageColumnDef[];
  teamMembers?: ProductionTeamMember[];
  onClose: () => void;
  onSelectOrder: (order: SanitizedProductionOrder) => void;
  onOpenTeamManager?: () => void;
}

type AnalyticsTabId = "overview" | "forecasts" | "team";
type AnalyticsFilterMode = "all" | "producing" | "finished" | "overdue" | "high_demand" | "technical";

export function ProductionAnalyticsModal({
  orders,
  columns,
  teamMembers = [],
  onClose,
  onSelectOrder,
  onOpenTeamManager,
}: ProductionAnalyticsModalProps) {
  const [activeTab, setActiveTab] = useState<AnalyticsTabId>("overview");
  const [filterMode, setFilterMode] = useState<AnalyticsFilterMode>("all");
  const [query, setQuery] = useState("");

  // Simulador Preditivo "What-If" na aba de Previsões
  const [whatIfExtraMembers, setWhatIfExtraMembers] = useState(0);
  const [whatIfBoostPct, setWhatIfBoostPct] = useState(0);

  const summary = useMemo(
    () => computeWorkshopAnalytics(orders, columns),
    [orders, columns]
  );

  const baselineIntel = useMemo(
    () => computeWorkshopForecastAndTeamIntel(orders, columns, teamMembers),
    [orders, columns, teamMembers]
  );

  const simulatedIntel = useMemo(() => {
    if (whatIfExtraMembers === 0 && whatIfBoostPct === 0) return baselineIntel;
    return computeWorkshopForecastAndTeamIntel(orders, columns, teamMembers, {
      whatIfExtraMembers,
      whatIfEfficiencyBoostPct: whatIfBoostPct,
    });
  }, [orders, columns, teamMembers, whatIfExtraMembers, whatIfBoostPct, baselineIntel]);

  const filteredAnalyses = useMemo(() => {
    const q = query.trim().toLowerCase();
    return summary.orderAnalyses
      .filter((a) => {
        if (filterMode === "producing" && (a.isProductionFinished || !a.activeProductionStartedAtIso)) {
          return false;
        }
        if (filterMode === "finished" && !a.isProductionFinished) {
          return false;
        }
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
        <div className="px-4 sm:px-6 py-4 border-b border-slate-800 bg-slate-950 flex flex-col gap-3 shrink-0">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-10 h-10 rounded-xl bg-indigo-500/20 border border-indigo-400/45 flex items-center justify-center text-indigo-300 shrink-0">
                <BarChart3 className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <h2 className="text-base sm:text-lg font-black text-white truncate">
                  Inteligência MES — Previsão Preditiva, Filas & Potencial do Time
                </h2>
                <p className="text-[11px] text-slate-400 truncate">
                  Simulação Monte Carlo P20–P80, Lei de Little, calibração EWMA e OEE da equipe
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              {onOpenTeamManager && (
                <button
                  type="button"
                  onClick={onOpenTeamManager}
                  className="min-h-[38px] px-3 py-1.5 rounded-xl bg-cyan-600/25 hover:bg-cyan-600/40 text-cyan-200 border border-cyan-500/40 font-black text-xs inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Users className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">Gerenciar Time ({teamMembers.filter((m) => m.active).length})</span>
                </button>
              )}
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

          {/* Navegação por Abas */}
          <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
            <button
              type="button"
              onClick={() => setActiveTab("overview")}
              className={`min-h-[36px] px-3.5 py-1.5 rounded-xl text-xs font-black border inline-flex items-center gap-1.5 cursor-pointer shrink-0 transition-all ${
                activeTab === "overview"
                  ? "bg-indigo-600 text-white border-indigo-400 shadow"
                  : "bg-slate-900 text-slate-300 border-slate-800 hover:text-white"
              }`}
            >
              <BarChart3 className="w-3.5 h-3.5" />
              <span>Visão Geral & Rastreabilidade</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveTab("forecasts")}
              className={`min-h-[36px] px-3.5 py-1.5 rounded-xl text-xs font-black border inline-flex items-center gap-1.5 cursor-pointer shrink-0 transition-all ${
                activeTab === "forecasts"
                  ? "bg-cyan-600 text-white border-cyan-400 shadow"
                  : "bg-slate-900 text-slate-300 border-slate-800 hover:text-white"
              }`}
            >
              <Cpu className="w-3.5 h-3.5" />
              <span>Previsão Preditiva & Simulador (Monte Carlo)</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveTab("team")}
              className={`min-h-[36px] px-3.5 py-1.5 rounded-xl text-xs font-black border inline-flex items-center gap-1.5 cursor-pointer shrink-0 transition-all ${
                activeTab === "team"
                  ? "bg-emerald-600 text-white border-emerald-400 shadow"
                  : "bg-slate-900 text-slate-300 border-slate-800 hover:text-white"
              }`}
            >
              <Award className="w-3.5 h-3.5" />
              <span>Potencial & Produtividade do Time (OEE {baselineIntel.oeeScorePct}%)</span>
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-5 text-xs">
          {activeTab === "overview" && (
            <>
          {/* 1. KPIs Executivos */}
          <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
            <div className="p-3.5 rounded-2xl bg-slate-950 border border-slate-800 space-y-1">
              <span className="text-[10px] font-black uppercase text-slate-400 flex items-center gap-1">
                <Clock className="w-3.5 h-3.5 text-cyan-400" />
                <span>Lead Time Médio na Linha</span>
              </span>
              <div className="text-xl sm:text-2xl font-black text-white font-mono">
                {formatDurationCompact(summary.avgLeadTimeMs)}
              </div>
              <p className="text-[10px] text-slate-400">
                Meta: 5 dias úteis • {summary.totalActiveOrders} ativos ({summary.totalActiveUnits} un.)
              </p>
            </div>

            <div className="p-3.5 rounded-2xl bg-slate-950 border border-emerald-500/35 space-y-1">
              <span className="text-[10px] font-black uppercase text-emerald-300 flex items-center gap-1">
                <Flame className="w-3.5 h-3.5 text-emerald-400" />
                <span>Ciclo Ativo ➔ Coleta</span>
              </span>
              <div className="text-xl sm:text-2xl font-black text-emerald-300 font-mono">
                {summary.avgActiveToCollectionMs > 0
                  ? formatDurationCompact(summary.avgActiveToCollectionMs)
                  : "Em medição"}
              </div>
              <p className="text-[10px] text-slate-400">
                Espera antes de pegar: <strong className="text-amber-300">{summary.avgQueueWaitBeforeStartMs > 0 ? formatDurationCompact(summary.avgQueueWaitBeforeStartMs) : "0m"}</strong> •{" "}
                <strong className="text-white">{summary.activelyProducingNowCount}</strong> em exec. / <strong className="text-emerald-300">{summary.completedToCollectionCount}</strong> prontos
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
                      id: "producing",
                      label: `🔥 Em Produção Hoje (${summary.activelyProducingNowCount})`,
                    },
                    {
                      id: "finished",
                      label: `📦 Coleta / Prontos (${summary.completedToCollectionCount})`,
                    },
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
                    <th className="py-2 pr-3">Entr. Paulo / CNC</th>
                    <th className="py-2 pr-3">Início &quot;Em Prod. Hoje&quot;</th>
                    <th className="py-2 pr-3">Produção ➔ Coleta</th>
                    <th className="py-2 pr-3">Nesta Fila / Total</th>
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
                        <td className="py-2.5 pr-3 font-mono text-[10px] whitespace-nowrap">
                          {a.enteredPauloAtIso || a.enteredCncAtIso ? (
                            <div className="space-y-0.5">
                              {a.enteredPauloAtIso && (
                                <div className="text-teal-300">
                                  Paulo: <strong>{formatOrderTimestampPtBr(a.enteredPauloAtIso)}</strong>
                                </div>
                              )}
                              {a.enteredCncAtIso && (
                                <div className="text-blue-300">
                                  CNC: <strong>{formatOrderTimestampPtBr(a.enteredCncAtIso)}</strong>
                                </div>
                              )}
                            </div>
                          ) : (
                            <span className="text-slate-500">
                              Lista: {formatOrderTimestampPtBr(a.currentStageEnteredAtIso)}
                            </span>
                          )}
                        </td>
                        <td className="py-2.5 pr-3 font-mono text-[10px] whitespace-nowrap">
                          {a.activeProductionStartedAtIso ? (
                            <div className="space-y-0.5">
                              <div className="text-emerald-300 font-black">
                                🔥 {formatOrderTimestampPtBr(a.activeProductionStartedAtIso)}
                              </div>
                              <div className="text-slate-400">
                                {a.activeProductionStartedBy ? `${a.activeProductionStartedBy} • ` : ""}
                                Espera:{" "}
                                <strong className="text-amber-300">
                                  {a.queueWaitBeforeActiveMs !== null
                                    ? formatDurationCompact(a.queueWaitBeforeActiveMs)
                                    : "0m"}
                                </strong>
                              </div>
                            </div>
                          ) : (
                            <span className="px-2 py-0.5 rounded bg-slate-900 border border-slate-800 text-amber-300/90 font-bold">
                              ⏳ Não iniciado
                              {a.queueWaitBeforeActiveMs !== null
                                ? ` (${formatDurationCompact(a.queueWaitBeforeActiveMs)} fila)`
                                : ""}
                            </span>
                          )}
                        </td>
                        <td className="py-2.5 pr-3 font-mono text-[10px] whitespace-nowrap">
                          <div className="space-y-0.5">
                            {a.productionCompletedAtIso ? (
                              <div className="text-purple-300 font-black">
                                📦 Coleta: {formatOrderTimestampPtBr(a.productionCompletedAtIso)}
                              </div>
                            ) : (
                              <div className="text-slate-400">
                                {a.isTimerRunning ? "▶ Produzindo agora" : "Em andamento"}
                              </div>
                            )}
                            <div className="text-emerald-300 font-bold">
                              {a.activeToCollectionMs !== null
                                ? `Corrido: ${formatDurationCompact(a.activeToCollectionMs)}`
                                : a.productionLineToCollectionMs !== null
                                ? `Linha: ${formatDurationCompact(a.productionLineToCollectionMs)}`
                                : "—"}
                              {a.workActiveElapsedMs > 0
                                ? ` • Timer: ${formatDurationCompact(a.workActiveElapsedMs)}`
                                : ""}
                            </div>
                          </div>
                        </td>
                        <td className="py-2.5 pr-3 font-mono font-bold whitespace-nowrap">
                          <div className="text-slate-200">{formatDurationCompact(a.currentStageElapsedMs)}</div>
                          <div className={a.isOverdue ? "text-rose-400 text-[10px]" : "text-emerald-300 text-[10px]"}>
                            Total: {formatDurationCompact(a.totalQueueElapsedMs)}
                          </div>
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
            </>
          )}

          {activeTab === "forecasts" && (
            <div className="space-y-5">
              {/* KPIs de Capacidade e Fluxo (Lei de Little) */}
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                <div className="p-3.5 rounded-2xl bg-slate-950 border border-slate-800 space-y-1">
                  <span className="text-[10px] font-black uppercase text-slate-400 flex items-center gap-1">
                    <TrendingUp className="w-3.5 h-3.5 text-emerald-400" />
                    <span>Vazão Projetada (Throughput)</span>
                  </span>
                  <div className="text-xl font-black text-emerald-300 font-mono">
                    {simulatedIntel.throughputUnitsPerWeek} un/sem
                  </div>
                  <p className="text-[10px] text-slate-400">
                    ~{simulatedIntel.throughputUnitsPerDay} un./dia útil ({simulatedIntel.effectiveDailyCapacityHours}h/dia equipe)
                  </p>
                </div>

                <div className="p-3.5 rounded-2xl bg-slate-950 border border-slate-800 space-y-1">
                  <span className="text-[10px] font-black uppercase text-slate-400 flex items-center gap-1">
                    <Clock className="w-3.5 h-3.5 text-cyan-400" />
                    <span>Lead Time Lei de Little (W=L/λ)</span>
                  </span>
                  <div className="text-xl font-black text-cyan-300 font-mono">
                    {simulatedIntel.littlesLawLeadDays} dias úteis
                  </div>
                  <p className="text-[10px] text-slate-400">
                    {simulatedIntel.totalActiveUnits} un. ativas no fluxo agora
                  </p>
                </div>

                <div className="p-3.5 rounded-2xl bg-slate-950 border border-slate-800 space-y-1">
                  <span className="text-[10px] font-black uppercase text-slate-400 flex items-center gap-1">
                    <Gauge className="w-3.5 h-3.5 text-amber-400" />
                    <span>Fator de Saturação Gargalo (ρ)</span>
                  </span>
                  <div
                    className={`text-xl font-black font-mono ${
                      simulatedIntel.bottleneckUtilizationRho >= 1
                        ? "text-rose-400"
                        : simulatedIntel.bottleneckUtilizationRho >= 0.8
                        ? "text-amber-300"
                        : "text-emerald-300"
                    }`}
                  >
                    {Math.round(simulatedIntel.bottleneckUtilizationRho * 100)}%
                  </div>
                  <p className="text-[10px] text-slate-400 truncate">
                    {simulatedIntel.bottleneckStageTitle || "Linha balanceada"}
                  </p>
                </div>

                <div className="p-3.5 rounded-2xl bg-slate-950 border border-slate-800 space-y-1">
                  <span className="text-[10px] font-black uppercase text-slate-400 flex items-center gap-1">
                    <Calendar className="w-3.5 h-3.5 text-indigo-400" />
                    <span>Restante Médio P50 (Fila + Corte)</span>
                  </span>
                  <div className="text-xl font-black text-white font-mono">
                    {simulatedIntel.avgPredictedHours}h úteis
                  </div>
                  <p className="text-[10px] text-slate-400">
                    Base: {baselineIntel.avgPredictedHours}h úteis sem alterações
                  </p>
                </div>
              </div>

              {/* Simulador Interativo What-If */}
              <div className="p-4 rounded-2xl bg-gradient-to-r from-cyan-950/35 via-slate-950 to-indigo-950/35 border border-cyan-500/35 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="font-black text-xs uppercase text-cyan-300 flex items-center gap-1.5">
                      <Sparkles className="w-4 h-4" />
                      <span>Simulador Preditivo “What-If” (Capacidade x Prazo Real)</span>
                    </h3>
                    <p className="text-[11px] text-slate-400">
                      Simule adicionar operadores na bancada ou acelerar o setup CNC e veja instantaneamente o ganho no prazo P50 de todos os pedidos:
                    </p>
                  </div>
                  {(whatIfExtraMembers > 0 || whatIfBoostPct !== 0) && (
                    <button
                      type="button"
                      onClick={() => {
                        setWhatIfExtraMembers(0);
                        setWhatIfBoostPct(0);
                      }}
                      className="px-3 py-1 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 font-bold text-[11px] cursor-pointer"
                    >
                      Resetar Cenário Real
                    </button>
                  )}
                </div>

                <div className="grid grid-cols-1 md:grid-cols-3 gap-3 items-center">
                  <div className="p-3 rounded-xl bg-slate-900/90 border border-slate-800 space-y-1.5">
                    <div className="flex justify-between font-bold text-[11px]">
                      <span className="text-slate-300">+ Operadores Adicionais</span>
                      <span className="text-cyan-300 font-mono">+{whatIfExtraMembers}</span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={4}
                      step={1}
                      value={whatIfExtraMembers}
                      onChange={(e) => setWhatIfExtraMembers(Number(e.target.value))}
                      className="w-full accent-cyan-400 cursor-pointer"
                    />
                  </div>

                  <div className="p-3 rounded-xl bg-slate-900/90 border border-slate-800 space-y-1.5">
                    <div className="flex justify-between font-bold text-[11px]">
                      <span className="text-slate-300">Ganho de Setup / Ritmo (%)</span>
                      <span className="text-emerald-300 font-mono">
                        {whatIfBoostPct >= 0 ? `+${whatIfBoostPct}%` : `${whatIfBoostPct}%`}
                      </span>
                    </div>
                    <input
                      type="range"
                      min={-15}
                      max={40}
                      step={5}
                      value={whatIfBoostPct}
                      onChange={(e) => setWhatIfBoostPct(Number(e.target.value))}
                      className="w-full accent-emerald-400 cursor-pointer"
                    />
                  </div>

                  <div className="p-3 rounded-xl bg-slate-900/90 border border-indigo-500/40 space-y-0.5">
                    <div className="text-[10px] font-black uppercase text-indigo-300">
                      Impacto Simulado no Backlog
                    </div>
                    <div className="text-sm font-black text-white">
                      {baselineIntel.littlesLawLeadDays - simulatedIntel.littlesLawLeadDays > 0
                        ? `🚀 Reduz Lead Time em ${(
                            baselineIntel.littlesLawLeadDays - simulatedIntel.littlesLawLeadDays
                          ).toFixed(1)} dia(s) útil(eis)`
                        : baselineIntel.littlesLawLeadDays - simulatedIntel.littlesLawLeadDays < 0
                        ? `⚠️ Aumenta Lead Time em ${(
                            simulatedIntel.littlesLawLeadDays - baselineIntel.littlesLawLeadDays
                          ).toFixed(1)} dia(s)`
                        : "Ajuste os controles para simular ganho"}
                    </div>
                    <div className="text-[10px] text-slate-400">
                      Vazão: {baselineIntel.throughputUnitsPerWeek} →{" "}
                      <strong className="text-emerald-300">
                        {simulatedIntel.throughputUnitsPerWeek} un./sem
                      </strong>
                    </div>
                  </div>
                </div>
              </div>

              {/* Calibração EWMA por Etapa */}
              <div className="p-4 rounded-2xl bg-slate-950 border border-slate-800 space-y-3">
                <h3 className="font-black uppercase text-xs text-slate-200 flex items-center gap-1.5">
                  <Activity className="w-4 h-4 text-cyan-400" />
                  <span>Modelo EWMA & Capacidade Calibrada por Lista</span>
                </h3>
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="border-b border-slate-800 text-[10px] font-black uppercase text-slate-400">
                        <th className="py-2 pr-3">Lista</th>
                        <th className="py-2 pr-3">Fila Atual</th>
                        <th className="py-2 pr-3">Horas/Un. (Modelo EWMA)</th>
                        <th className="py-2 pr-3">Amostras Cronômetro/Hist.</th>
                        <th className="py-2 pr-3">Variância (CV)</th>
                        <th className="py-2 text-right">Saturação (ρ)</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-800/70">
                      {simulatedIntel.stageCalibrations.map((sc) => (
                        <tr key={sc.stageKey} className="hover:bg-slate-900/50">
                          <td className="py-2 pr-3 font-bold text-white">{sc.stageTitle}</td>
                          <td className="py-2 pr-3 font-mono text-slate-300">
                            {sc.queueOrdersCount} ped. ({sc.queueUnitsCount} un.)
                          </td>
                          <td className="py-2 pr-3 font-mono font-black text-cyan-300">
                            {sc.blendedHours}h/un.
                          </td>
                          <td className="py-2 pr-3 text-slate-400">
                            {sc.sampleCount > 0 ? `${sc.sampleCount} amostras reais` : "Prior industrial"}
                          </td>
                          <td className="py-2 pr-3 font-mono text-slate-300">
                            ±{Math.round(sc.cv * 100)}%
                          </td>
                          <td className="py-2 text-right font-mono font-black">
                            <span
                              className={`px-2 py-0.5 rounded-md ${
                                sc.utilizationRho >= 1
                                  ? "bg-rose-500/20 text-rose-300"
                                  : sc.utilizationRho >= 0.75
                                  ? "bg-amber-500/20 text-amber-300"
                                  : "bg-emerald-500/20 text-emerald-300"
                              }`}
                            >
                              {Math.round(sc.utilizationRho * 100)}%
                            </span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* Previsão Detalhada de Entrega Pedido a Pedido */}
              <div className="p-4 rounded-2xl bg-slate-950 border border-slate-800 space-y-3">
                <h3 className="font-black uppercase text-xs text-cyan-300 flex items-center gap-1.5">
                  <Calendar className="w-4 h-4" />
                  <span>
                    Previsão de Entrega por Pedido — Simulação de Fila (
                    {simulatedIntel.forecasts.filter((f) => f.riskLevel !== "concluido").length} ativos)
                  </span>
                </h3>
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="border-b border-slate-800 text-[10px] font-black uppercase text-slate-400">
                        <th className="py-2 pr-3">Pos.</th>
                        <th className="py-2 pr-3">Cliente / Pedido</th>
                        <th className="py-2 pr-3">Espera + Execução</th>
                        <th className="py-2 pr-3">Previsão P50</th>
                        <th className="py-2 pr-3">Janela (P20–P80)</th>
                        <th className="py-2 pr-3">Confiança</th>
                        <th className="py-2 pr-3">Risco & Gargalo</th>
                        <th className="py-2 text-right">Abrir</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-800/70">
                      {simulatedIntel.forecasts
                        .filter((f) => f.riskLevel !== "concluido")
                        .map((f) => {
                          const matched = orders.find((o) => o.$id === f.orderId);
                          return (
                            <tr key={f.orderId} className="hover:bg-slate-900/60">
                              <td className="py-2.5 pr-3 font-mono font-bold text-slate-400">
                                #{f.queuePositionInStage}
                              </td>
                              <td className="py-2.5 pr-3 min-w-[170px]">
                                <div className="font-black text-white truncate max-w-[210px]">
                                  {f.customerName}
                                </div>
                                <div className="text-[10px] font-mono text-slate-400 flex items-center gap-1.5">
                                  <span>{f.orderNumber}</span>
                                  {f.hasActiveTimer && (
                                    <span className="px-1.5 py-0.2 rounded bg-emerald-500/20 text-emerald-300 font-bold">
                                      ▶ Timer
                                    </span>
                                  )}
                                  {f.assignedMemberNames.length > 0 && (
                                    <span className="text-cyan-300 truncate max-w-[100px]">
                                      • {f.assignedMemberNames.join(", ")}
                                    </span>
                                  )}
                                </div>
                              </td>
                              <td className="py-2.5 pr-3 font-mono text-slate-300 whitespace-nowrap">
                                <span className="text-amber-300">{f.queueWaitHours}h fila</span> +{" "}
                                <span className="text-cyan-300">{f.remainingWorkHours}h prod</span>
                              </td>
                              <td className="py-2.5 pr-3 font-black text-white whitespace-nowrap">
                                {f.predictedShortLabel}
                              </td>
                              <td className="py-2.5 pr-3 font-mono text-slate-300 whitespace-nowrap">
                                {f.windowShortLabel}
                              </td>
                              <td className="py-2.5 pr-3 font-mono font-bold text-cyan-300">
                                {f.confidenceScorePct}%
                              </td>
                              <td className="py-2.5 pr-3 min-w-[200px]">
                                <span
                                  className={`inline-block px-2 py-0.5 rounded-md text-[10px] font-black border ${
                                    f.riskLevel === "atrasado_critico"
                                      ? "bg-rose-500/20 text-rose-200 border-rose-500/45"
                                      : f.riskLevel === "risco_atraso"
                                      ? "bg-orange-500/20 text-orange-200 border-orange-500/45"
                                      : f.riskLevel === "atencao"
                                      ? "bg-amber-500/20 text-amber-200 border-amber-500/45"
                                      : "bg-emerald-500/20 text-emerald-200 border-emerald-500/45"
                                  }`}
                                >
                                  {f.riskLabel}
                                </span>
                                <div className="text-[10px] text-slate-400 mt-0.5">
                                  {f.primaryDriver}
                                </div>
                              </td>
                              <td className="py-2.5 text-right whitespace-nowrap">
                                {matched && (
                                  <button
                                    type="button"
                                    onClick={() => onSelectOrder(matched)}
                                    className="px-2.5 py-1 rounded-lg bg-cyan-600/25 hover:bg-cyan-600/45 border border-cyan-400/45 text-cyan-200 font-bold text-[11px] cursor-pointer"
                                  >
                                    Ficha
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
          )}

          {activeTab === "team" && (
            <div className="space-y-5">
              {/* OEE Industrial da Oficina */}
              <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
                <div className="p-3.5 rounded-2xl bg-gradient-to-br from-emerald-950/60 to-slate-950 border border-emerald-500/40 space-y-1">
                  <span className="text-[10px] font-black uppercase text-emerald-300">
                    OEE Geral da Marcenaria
                  </span>
                  <div className="text-2xl font-black text-white font-mono">
                    {baselineIntel.oeeScorePct}%
                  </div>
                  <p className="text-[10px] text-emerald-300 font-bold">
                    +{baselineIntel.unleashedPotentialPct}% potencial desbloqueável
                  </p>
                </div>

                <div className="p-3.5 rounded-2xl bg-slate-950 border border-slate-800 space-y-1">
                  <span className="text-[10px] font-black uppercase text-slate-400">
                    Disponibilidade & Rastreio
                  </span>
                  <div className="text-xl font-black text-cyan-300 font-mono">
                    {baselineIntel.oeeAvailabilityPct}%
                  </div>
                  <p className="text-[10px] text-slate-400">
                    Cards destravados e rastreados
                  </p>
                </div>

                <div className="p-3.5 rounded-2xl bg-slate-950 border border-slate-800 space-y-1">
                  <span className="text-[10px] font-black uppercase text-slate-400">
                    Performance de Fluxo
                  </span>
                  <div className="text-xl font-black text-indigo-300 font-mono">
                    {baselineIntel.oeePerformancePct}%
                  </div>
                  <p className="text-[10px] text-slate-400">
                    Equilíbrio vs saturação do gargalo
                  </p>
                </div>

                <div className="p-3.5 rounded-2xl bg-slate-950 border border-slate-800 space-y-1">
                  <span className="text-[10px] font-black uppercase text-slate-400">
                    Qualidade / Pontualidade
                  </span>
                  <div className="text-xl font-black text-amber-300 font-mono">
                    {baselineIntel.oeeQualityPct}%
                  </div>
                  <p className="text-[10px] text-slate-400">
                    Taxa sem atrasos ou retrabalhos
                  </p>
                </div>

                <div className="p-3.5 rounded-2xl bg-slate-950 border border-slate-800 space-y-1">
                  <span className="text-[10px] font-black uppercase text-slate-400">
                    Time Ativo & Capacidade
                  </span>
                  <div className="text-xl font-black text-white font-mono">
                    {baselineIntel.teamActiveCount} op.
                  </div>
                  <p className="text-[10px] text-slate-400">
                    {baselineIntel.effectiveDailyCapacityHours}h/dia útil
                  </p>
                </div>
              </div>

              {/* Recomendações Quantificadas de Melhoria */}
              {baselineIntel.prescriptions.length > 0 && (
                <div className="p-4 rounded-2xl bg-slate-950 border border-indigo-500/35 space-y-2.5">
                  <h3 className="font-black uppercase text-xs text-indigo-300 flex items-center gap-1.5">
                    <Sparkles className="w-4 h-4" />
                    <span>Diagnóstico & Ações para Destravar Produtividade</span>
                  </h3>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                    {baselineIntel.prescriptions.map((rx) => (
                      <div
                        key={rx.id}
                        className={`p-3 rounded-xl border space-y-1 ${
                          rx.severity === "alta"
                            ? "bg-amber-950/25 border-amber-500/45"
                            : "bg-slate-900 border-slate-800"
                        }`}
                      >
                        <div className="font-black text-white text-xs">{rx.title}</div>
                        <p className="text-[11px] text-slate-300">{rx.detail}</p>
                        <div className="text-[10px] font-black text-emerald-300 pt-0.5">
                          💡 Impacto: {rx.impactSummary}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Scorecard por Membro do Time */}
              <div className="p-4 rounded-2xl bg-slate-950 border border-slate-800 space-y-3">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <h3 className="font-black uppercase text-xs text-cyan-300 flex items-center gap-1.5">
                    <Users className="w-4 h-4" />
                    <span>Scorecard Individual de Produtividade & Carga WIP</span>
                  </h3>
                  {onOpenTeamManager && (
                    <button
                      type="button"
                      onClick={onOpenTeamManager}
                      className="px-3 py-1.5 rounded-xl bg-cyan-600 hover:bg-cyan-500 text-white font-black text-[11px] cursor-pointer"
                    >
                      + Cadastrar / Editar Membros
                    </button>
                  )}
                </div>

                {baselineIntel.memberStats.length === 0 ? (
                  <div className="p-6 rounded-xl border-2 border-dashed border-slate-800 text-center text-slate-400 space-y-2">
                    <p className="font-bold text-slate-200">
                      Nenhum operador cadastrado ainda para medir produtividade individual.
                    </p>
                    <p className="text-[11px]">
                      Clique em &quot;+ Cadastrar / Editar Membros&quot; acima para registrar sua equipe e acompanhar tempo focado, carga de cartões e eficiência por unidade.
                    </p>
                  </div>
                ) : (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    {baselineIntel.memberStats.map((st) => (
                      <div
                        key={st.member.id}
                        className="p-3.5 rounded-xl bg-slate-900 border border-slate-800 space-y-2.5"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-2.5 min-w-0">
                            <span
                              className="w-9 h-9 rounded-xl font-black text-xs text-slate-950 flex items-center justify-center shrink-0"
                              style={{ backgroundColor: st.member.accentHex }}
                            >
                              {st.member.shortName}
                            </span>
                            <div className="min-w-0">
                              <div className="font-black text-white text-sm truncate">
                                {st.member.name}
                              </div>
                              <div className="text-[10px] text-slate-400 truncate">
                                {st.member.role} • {st.member.dailyHours}h/dia
                              </div>
                            </div>
                          </div>

                          <span
                            className={`px-2 py-0.5 rounded-lg text-[10px] font-black uppercase border ${
                              st.statusTag === "sobrecarregado"
                                ? "bg-rose-500/20 text-rose-300 border-rose-500/40"
                                : st.statusTag === "disponivel"
                                ? "bg-cyan-500/20 text-cyan-300 border-cyan-500/40"
                                : st.statusTag === "sem_apontamento"
                                ? "bg-amber-500/20 text-amber-300 border-amber-500/40"
                                : "bg-emerald-500/20 text-emerald-300 border-emerald-500/40"
                            }`}
                          >
                            {st.statusTag.replace("_", " ")}
                          </span>
                        </div>

                        <div className="grid grid-cols-4 gap-1.5 text-center">
                          <div className="p-1.5 rounded-lg bg-slate-950 border border-slate-800">
                            <div className="text-[9px] text-slate-400 font-bold">CARDS</div>
                            <div className="text-xs font-black text-white">
                              {st.activeOrdersCount} ({st.activeUnitsCount}u)
                            </div>
                          </div>
                          <div className="p-1.5 rounded-lg bg-slate-950 border border-slate-800">
                            <div className="text-[9px] text-slate-400 font-bold">TIMER</div>
                            <div className="text-xs font-black text-cyan-300 font-mono">
                              {st.loggedHoursTotal}h
                            </div>
                          </div>
                          <div className="p-1.5 rounded-lg bg-slate-950 border border-slate-800">
                            <div className="text-[9px] text-slate-400 font-bold">SESSÕES</div>
                            <div className="text-xs font-black text-white font-mono">
                              {st.sessionsCount}
                            </div>
                          </div>
                          <div className="p-1.5 rounded-lg bg-slate-950 border border-slate-800">
                            <div className="text-[9px] text-slate-400 font-bold">RITMO</div>
                            <div className="text-xs font-black text-emerald-300 font-mono">
                              {st.efficiencyIndexPct}%
                            </div>
                          </div>
                        </div>

                        <div className="space-y-1">
                          <div className="flex justify-between text-[10px]">
                            <span className="text-slate-400">Carga WIP simultânea (ideal até 4)</span>
                            <span className="font-mono font-bold text-slate-200">
                              {st.wipUtilizationPct}%
                            </span>
                          </div>
                          <div className="h-1.5 w-full rounded-full bg-slate-800 overflow-hidden">
                            <div
                              className={`h-full rounded-full ${
                                st.wipUtilizationPct > 100
                                  ? "bg-rose-500"
                                  : st.wipUtilizationPct >= 50
                                  ? "bg-emerald-500"
                                  : "bg-cyan-500"
                              }`}
                              style={{ width: `${Math.min(100, st.wipUtilizationPct)}%` }}
                            />
                          </div>
                        </div>

                        <p className="text-[10px] text-slate-300 bg-slate-950/70 px-2.5 py-1.5 rounded-lg border border-slate-800/80">
                          {st.potentialGainHint}
                        </p>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
