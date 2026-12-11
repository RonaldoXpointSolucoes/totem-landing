"use client";

import React, { useEffect, useState } from "react";
import {
  ArrowRight,
  FileCode2,
  History,
  Layers,
  RefreshCw,
  Search,
  Users,
  X,
} from "lucide-react";
import { ProductionAuditEntry } from "@/lib/production/productionAudit";

interface ProductionAuditLogModalProps {
  onClose: () => void;
  onSelectOrderId?: (orderId: string) => void;
}

const SCOPE_LABELS: Record<string, { label: string; colorClass: string }> = {
  all: { label: "Todos", colorClass: "bg-slate-800 text-slate-200 border-slate-700" },
  card: { label: "Cards / O.S.", colorClass: "bg-cyan-500/20 text-cyan-200 border-cyan-500/45" },
  cut_file: { label: "Arquivos de Corte", colorClass: "bg-emerald-500/20 text-emerald-200 border-emerald-500/45" },
  board: { label: "Listas", colorClass: "bg-indigo-500/20 text-indigo-200 border-indigo-500/45" },
  team: { label: "Equipe", colorClass: "bg-amber-500/20 text-amber-200 border-amber-500/45" },
  sync: { label: "Sync Odoo", colorClass: "bg-violet-500/20 text-violet-200 border-violet-500/45" },
};

export function ProductionAuditLogModal({
  onClose,
  onSelectOrderId,
}: ProductionAuditLogModalProps) {
  const [logs, setLogs] = useState<ProductionAuditEntry[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [scopeFilter, setScopeFilter] = useState<string>("all");
  const [search, setSearch] = useState("");

  const fetchLogs = async (currentScope = scopeFilter, currentSearch = search) => {
    setIsLoading(true);
    setErrorMsg(null);
    try {
      const qs = new URLSearchParams();
      if (currentScope && currentScope !== "all") qs.set("scope", currentScope);
      if (currentSearch.trim()) qs.set("search", currentSearch.trim());
      qs.set("limit", "200");
      const res = await fetch(`/api/production/logs?${qs.toString()}`, {
        cache: "no-store",
      });
      const json = await res.json();
      if (!res.ok || !json.ok) {
        throw new Error(json?.error || "Não foi possível carregar o histórico.");
      }
      setLogs(Array.isArray(json.logs) ? json.logs : []);
    } catch (err: any) {
      setErrorMsg(err?.message || "Erro ao consultar logs de produção.");
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    fetchLogs(scopeFilter, "");
  }, [scopeFilter]);

  return (
    <div
      className="fixed inset-0 z-[80] bg-black/80 backdrop-blur-md flex items-center justify-center p-3 sm:p-4"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-4xl bg-slate-900 border border-slate-700 rounded-3xl shadow-2xl overflow-hidden flex flex-col max-h-[90vh]"
      >
        {/* Cabeçalho */}
        <div className="px-4 py-3.5 sm:px-6 border-b border-slate-800 bg-slate-950 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-cyan-500/20 border border-cyan-500/40 flex items-center justify-center text-cyan-300 shrink-0">
              <History className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h3 className="font-black text-white text-sm sm:text-base truncate">
                Histórico Geral de Alterações (Logs de Auditoria)
              </h3>
              <p className="text-[11px] text-slate-400 truncate">
                Rastreamento completo de movimentações, especificações, arquivos de corte, listas, equipe e Odoo
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => fetchLogs(scopeFilter, search)}
              className="w-9 h-9 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 flex items-center justify-center cursor-pointer"
              title="Atualizar histórico"
            >
              <RefreshCw className={`w-4 h-4 ${isLoading ? "animate-spin text-cyan-400" : ""}`} />
            </button>
            <button
              type="button"
              onClick={onClose}
              className="w-9 h-9 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white flex items-center justify-center cursor-pointer"
              aria-label="Fechar histórico de logs"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Filtros e Busca */}
        <div className="px-4 py-3 sm:px-6 border-b border-slate-800 space-y-2.5 bg-slate-950/60">
          <div className="flex items-center gap-2 flex-wrap">
            {Object.entries(SCOPE_LABELS).map(([key, cfg]) => {
              const active = scopeFilter === key;
              return (
                <button
                  key={key}
                  type="button"
                  onClick={() => setScopeFilter(key)}
                  className={`min-h-[34px] px-3 py-1 rounded-xl border text-xs font-black cursor-pointer transition-all inline-flex items-center gap-1.5 ${
                    active
                      ? "bg-cyan-600 text-white border-cyan-400 shadow"
                      : "bg-slate-900 text-slate-300 border-slate-800 hover:border-slate-600"
                  }`}
                >
                  {key === "cut_file" && <FileCode2 className="w-3.5 h-3.5" />}
                  {key === "board" && <Layers className="w-3.5 h-3.5" />}
                  {key === "team" && <Users className="w-3.5 h-3.5" />}
                  <span>{cfg.label}</span>
                </button>
              );
            })}
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              fetchLogs(scopeFilter, search);
            }}
            className="flex items-center gap-2"
          >
            <div className="relative flex-1">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Buscar por cliente, número do pedido, operador, arquivo .dxf, lista..."
                className="w-full min-h-[38px] pl-9 pr-3 py-1.5 bg-slate-950 border border-slate-800 rounded-xl text-xs font-semibold text-white placeholder-slate-500 focus:outline-none focus:border-cyan-500"
              />
            </div>
            <button
              type="submit"
              className="min-h-[38px] px-4 py-1.5 rounded-xl bg-cyan-600 hover:bg-cyan-500 text-white text-xs font-black cursor-pointer"
            >
              Filtrar
            </button>
          </form>
        </div>

        {/* Lista Cronológica */}
        <div className="p-4 sm:p-6 overflow-y-auto flex-1 space-y-2.5">
          {errorMsg && (
            <div className="p-3 rounded-xl bg-rose-500/20 border border-rose-500/45 text-rose-200 text-xs font-bold">
              {errorMsg}
            </div>
          )}

          {isLoading ? (
            <div className="py-16 flex flex-col items-center justify-center gap-2 text-slate-400 text-xs font-bold">
              <RefreshCw className="w-6 h-6 animate-spin text-cyan-400" />
              <span>Carregando logs de alterações...</span>
            </div>
          ) : logs.length === 0 ? (
            <div className="py-14 text-center rounded-2xl border border-dashed border-slate-800 text-slate-500 text-xs font-bold">
              Nenhum registro encontrado para esse filtro ainda.
            </div>
          ) : (
            logs.map((entry) => {
              const scopeMeta = SCOPE_LABELS[entry.scope] || SCOPE_LABELS.card;
              return (
                <div
                  key={entry.id}
                  className="p-3 rounded-2xl bg-slate-950/90 border border-slate-800 hover:border-slate-700 space-y-1.5 transition-colors"
                >
                  <div className="flex items-start justify-between gap-2 flex-wrap">
                    <div className="flex items-center gap-2 flex-wrap min-w-0">
                      <span
                        className={`px-2 py-0.5 rounded-md border text-[10px] font-black uppercase shrink-0 ${scopeMeta.colorClass}`}
                      >
                        {scopeMeta.label}
                      </span>
                      <span className="font-black text-white text-xs sm:text-sm">
                        {entry.action}
                      </span>
                      {(entry.customerName || entry.orderNumber) && (
                        <button
                          type="button"
                          disabled={!entry.orderId || !onSelectOrderId}
                          onClick={() => {
                            if (entry.orderId && onSelectOrderId) {
                              onClose();
                              onSelectOrderId(entry.orderId);
                            }
                          }}
                          className={`px-2 py-0.5 rounded-md border text-[10px] font-bold truncate max-w-[260px] ${
                            entry.orderId && onSelectOrderId
                              ? "bg-slate-900 hover:bg-cyan-600/25 border-slate-700 hover:border-cyan-400 text-cyan-300 cursor-pointer"
                              : "bg-slate-900 border-slate-800 text-slate-300"
                          }`}
                          title={entry.orderId ? "Abrir card" : undefined}
                        >
                          {entry.orderNumber ? `#${entry.orderNumber}` : ""}{" "}
                          {entry.customerName || ""}
                        </button>
                      )}
                    </div>

                    <div className="flex items-center gap-2 text-[10px] font-mono text-slate-400 shrink-0">
                      <span className="font-bold text-slate-300">{entry.actor}</span>
                      <span>•</span>
                      <span>
                        {new Date(entry.at).toLocaleString("pt-BR", {
                          day: "2-digit",
                          month: "2-digit",
                          hour: "2-digit",
                          minute: "2-digit",
                          second: "2-digit",
                        })}
                      </span>
                    </div>
                  </div>

                  {entry.details && (
                    <p className="text-xs text-slate-300 leading-relaxed">{entry.details}</p>
                  )}

                  {Array.isArray(entry.changes) && entry.changes.length > 0 && (
                    <div className="flex flex-wrap gap-1.5 pt-0.5">
                      {entry.changes.map((chg, idx) => (
                        <span
                          key={`${entry.id}_chg_${idx}`}
                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-slate-900 border border-slate-800 text-[10px] font-bold text-slate-300"
                        >
                          <span className="text-slate-400">{chg.label}:</span>
                          {chg.from && (
                            <span className="text-rose-300 line-through max-w-[140px] truncate">
                              {chg.from}
                            </span>
                          )}
                          <ArrowRight className="w-2.5 h-2.5 text-cyan-400 shrink-0" />
                          <span className="text-emerald-300 max-w-[160px] truncate">
                            {chg.to || "—"}
                          </span>
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}
