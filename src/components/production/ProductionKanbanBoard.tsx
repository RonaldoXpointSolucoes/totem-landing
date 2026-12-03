"use client";

import React, { useMemo, useState } from "react";
import {
  ArrowUpDown,
  ChevronLeft,
  ChevronRight,
  Columns3,
  Filter,
  Flame,
  Maximize2,
  Minimize2,
  Palette,
  Search,
  Wrench,
  X,
} from "lucide-react";
import {
  PRODUCTION_STAGE_COLUMNS,
  ProductionStageKey,
} from "@/lib/production/productionStages";
import { SanitizedProductionOrder } from "@/lib/production/sanitizeOrderForProduction";
import {
  extractProductionCardSummary,
  handleCabinetImageError,
} from "@/lib/production/cabinetVisuals";
import { ProductionKanbanCard } from "./ProductionKanbanCard";
import { ProductionOrderModal } from "./ProductionOrderModal";
import {
  ProductionOrderPrintModal,
  PrintableOrderData,
} from "@/components/admin/ProductionOrderPrintModal";

export interface ProductionKanbanBoardProps {
  orders: SanitizedProductionOrder[];
  operatorDefaultName: string;
  includeDelivered: boolean;
  deliveredCount: number;
  onToggleIncludeDelivered: (next: boolean) => void;
  onMoveStage: (orderId: string, targetStage: ProductionStageKey) => Promise<void>;
  onSaveMetadata: (
    orderId: string,
    payload: {
      trelloCard?: Record<string, any>;
      executionOrderPatch?: Record<string, any>;
    }
  ) => Promise<void>;
}

function toPrintableData(order: SanitizedProductionOrder): PrintableOrderData {
  const addr = order.delivery_address || {};
  const exec = addr.executionOrder || {};
  return {
    $id: order.$id,
    order_number: order.order_number,
    status: order.status,
    customer_name: order.customer_name,
    $createdAt: order.$createdAt,
    items: order.items as any,
    address: {
      cep: addr.cep,
      street: addr.street,
      number: addr.number,
      complement: addr.complement,
      neighborhood: addr.neighborhood,
      city: addr.city,
      state: addr.state,
      customerNotes: addr.customerNotes,
      executionOrder: exec as any,
    },
    shipping: order.shipping_method,
    sheets: order.manufacturing_sheets,
  };
}

export function ProductionKanbanBoard({
  orders,
  operatorDefaultName,
  includeDelivered,
  deliveredCount,
  onToggleIncludeDelivered,
  onMoveStage,
  onSaveMetadata,
}: ProductionKanbanBoardProps) {
  const [searchQuery, setSearchQuery] = useState("");
  const [onlyMultiUnit, setOnlyMultiUnit] = useState(false);
  const [onlyAlerts, setOnlyAlerts] = useState(false);
  const [colorFilter, setColorFilter] = useState("all");
  const [compactMode, setCompactMode] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [collapsedColumns, setCollapsedColumns] = useState<Record<string, boolean>>({});
  const [mobileActiveStage, setMobileActiveStage] = useState<ProductionStageKey>("pre_production");
  const [columnSortBy, setColumnSortBy] = useState<
    Record<string, "fifo" | "newest" | "urgent_first">
  >({});

  const [draggedOrderId, setDraggedOrderId] = useState<string | null>(null);
  const [dragOverStage, setDragOverStage] = useState<ProductionStageKey | null>(null);
  const [celebratingId, setCelebratingId] = useState<string | null>(null);

  const [activeModalOrderId, setActiveModalOrderId] = useState<string | null>(null);
  const [printingOrderId, setPrintingOrderId] = useState<string | null>(null);
  const [zoomPhoto, setZoomPhoto] = useState<{ url: string; title: string } | null>(null);

  const availableColors = useMemo(() => {
    const set = new Set<string>();
    orders.forEach((o) => {
      const sum = extractProductionCardSummary(o);
      sum.itemsSummary.forEach((it) => {
        if (it.color.label) set.add(it.color.label);
      });
    });
    return Array.from(set);
  }, [orders]);

  const filteredOrders = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return orders.filter((ord) => {
      const sum = extractProductionCardSummary(ord);
      if (onlyMultiUnit && !sum.isMultiUnit) return false;
      if (onlyAlerts && !sum.hasAnyAlert) return false;
      if (colorFilter !== "all") {
        if (!sum.itemsSummary.some((it) => it.color.label === colorFilter)) return false;
      }
      if (q) {
        const haystack = [
          ord.order_number,
          ord.customer_name,
          ord.delivery_address?.city,
          ord.shipping_method?.name,
          ...sum.itemsSummary.flatMap((it) => [
            it.cabinetName,
            it.color.label,
            it.monitorLabel,
            it.printerLabel,
            it.itemNote,
          ]),
          sum.customerNotes,
        ]
          .filter(Boolean)
          .join(" ")
          .toLowerCase();
        if (!haystack.includes(q)) return false;
      }
      return true;
    });
  }, [orders, searchQuery, onlyMultiUnit, onlyAlerts, colorFilter]);

  const kpis = useMemo(() => {
    let totalUnits = 0;
    let cuttingUnits = 0;
    let pickupReadyCount = 0;
    let alertCount = 0;
    for (const o of filteredOrders) {
      const s = extractProductionCardSummary(o);
      totalUnits += s.totalUnits;
      if (o.production_stage === "in_production" || o.production_stage === "pre_production") {
        cuttingUnits += s.totalUnits;
      }
      if (o.production_stage === "ready_pickup" || o.production_stage === "ready_collection") {
        pickupReadyCount += 1;
      }
      if (s.hasAnyAlert) alertCount += 1;
    }
    return {
      totalCards: filteredOrders.length,
      totalUnits,
      cuttingUnits,
      pickupReadyCount,
      alertCount,
    };
  }, [filteredOrders]);

  const handleMove = async (orderId: string, targetStage: ProductionStageKey) => {
    const target = orders.find((o) => o.$id === orderId);
    setDraggedOrderId(null);
    setDragOverStage(null);
    if (!target || target.production_stage === targetStage) return;

    if (["ready_collection", "ready_pickup", "dispatched"].includes(targetStage)) {
      setCelebratingId(orderId);
      setTimeout(() => setCelebratingId(null), 1600);
    }

    await onMoveStage(orderId, targetStage);
  };

  const activeModalOrder = useMemo(
    () => orders.find((o) => o.$id === activeModalOrderId) || null,
    [orders, activeModalOrderId]
  );

  const printingOrder = useMemo(
    () => orders.find((o) => o.$id === printingOrderId) || null,
    [orders, printingOrderId]
  );

  return (
    <div
      className={
        isFullscreen
          ? "fixed inset-0 z-50 bg-slate-950 p-3 sm:p-5 flex flex-col overflow-y-auto"
          : "space-y-3.5"
      }
    >
      {/* SUPER BARRA INDUSTRIAL (SEM PREÇOS) */}
      <div className="p-3 sm:p-4 rounded-2xl bg-slate-900/90 backdrop-blur-md border border-cyan-500/25 shadow-xl space-y-3">
        <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-3">
          {/* Esquerda: KPIs de Chão de Fábrica */}
          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-xl bg-cyan-500/15 border border-cyan-500/35">
              <Columns3 className="w-4 h-4 text-cyan-400" />
              <span className="text-xs sm:text-sm font-black text-white">
                Linha de Produção • Marcenaria CNC
              </span>
            </div>

            <span className="px-2.5 py-1 rounded-xl bg-slate-950 border border-slate-800 text-[11px] font-bold text-slate-200">
              📦 <strong>{kpis.totalCards}</strong> pedidos ({kpis.totalUnits} gabinetes)
            </span>
            <span className="px-2.5 py-1 rounded-xl bg-blue-950/60 border border-blue-500/35 text-[11px] font-bold text-blue-300">
              ⚙️ Fila + CNC: <strong>{kpis.cuttingUnits}</strong> un.
            </span>
            <span className="px-2.5 py-1 rounded-xl bg-purple-950/60 border border-purple-500/35 text-[11px] font-bold text-purple-300">
              🚚 Coleta / Retirada: <strong>{kpis.pickupReadyCount}</strong>
            </span>
            {kpis.alertCount > 0 && (
              <span className="px-2.5 py-1 rounded-xl bg-amber-500/20 border border-amber-400/50 text-[11px] font-black text-amber-300">
                ⚠️ Atenção CNC: <strong>{kpis.alertCount}</strong>
              </span>
            )}
          </div>

          {/* Direita: Busca + Filtros Rápidos + Modo TV */}
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative flex-1 min-w-[190px] sm:max-w-xs">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Buscar cliente, tela, impressora, cor..."
                className="w-full min-h-[38px] pl-8 pr-3 py-1.5 bg-slate-950 border border-slate-800 rounded-xl text-xs text-white placeholder-slate-500 focus:outline-none focus:border-cyan-500"
              />
            </div>

            {availableColors.length > 0 && (
              <div className="flex items-center gap-1 px-2.5 min-h-[38px] bg-slate-950 border border-slate-800 rounded-xl">
                <Palette className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
                <select
                  value={colorFilter}
                  onChange={(e) => setColorFilter(e.target.value)}
                  className="bg-transparent text-xs font-bold text-slate-200 focus:outline-none cursor-pointer"
                >
                  <option value="all" className="bg-slate-900">
                    Todas as Cores
                  </option>
                  {availableColors.map((c) => (
                    <option key={c} value={c} className="bg-slate-900">
                      {c}
                    </option>
                  ))}
                </select>
              </div>
            )}

            <button
              type="button"
              onClick={() => setOnlyMultiUnit((p) => !p)}
              className={`min-h-[38px] px-2.5 py-1.5 rounded-xl text-xs font-black border inline-flex items-center gap-1 cursor-pointer transition-all ${
                onlyMultiUnit
                  ? "bg-rose-600 text-white border-rose-400 shadow"
                  : "bg-slate-950 text-rose-300 border-slate-800 hover:border-rose-500/40"
              }`}
            >
              <Flame className="w-3.5 h-3.5" />
              <span>2+ Unid.</span>
            </button>

            <button
              type="button"
              onClick={() => setOnlyAlerts((p) => !p)}
              className={`min-h-[38px] px-2.5 py-1.5 rounded-xl text-xs font-black border inline-flex items-center gap-1 cursor-pointer transition-all ${
                onlyAlerts
                  ? "bg-amber-500 text-slate-950 border-amber-300 shadow"
                  : "bg-slate-950 text-amber-300 border-slate-800 hover:border-amber-500/40"
              }`}
            >
              <Wrench className="w-3.5 h-3.5" />
              <span>Atenção CNC</span>
            </button>

            <button
              type="button"
              onClick={() => onToggleIncludeDelivered(!includeDelivered)}
              className={`min-h-[38px] px-2.5 py-1.5 rounded-xl text-xs font-bold border inline-flex items-center gap-1 cursor-pointer transition-all ${
                includeDelivered
                  ? "bg-indigo-600 text-white border-indigo-400"
                  : "bg-slate-950 text-slate-300 border-slate-800 hover:text-white"
              }`}
            >
              <span>Entregues ({deliveredCount})</span>
            </button>

            <button
              type="button"
              onClick={() => setCompactMode((p) => !p)}
              className={`hidden md:inline-flex min-h-[38px] px-2.5 py-1.5 rounded-xl text-xs font-bold border items-center gap-1 cursor-pointer ${
                compactMode
                  ? "bg-cyan-600 text-white border-cyan-400"
                  : "bg-slate-950 text-slate-300 border-slate-800"
              }`}
            >
              <Filter className="w-3.5 h-3.5" />
              <span>{compactMode ? "Compacto" : "Detalhado"}</span>
            </button>

            <button
              type="button"
              onClick={() => setIsFullscreen((p) => !p)}
              className={`hidden md:inline-flex min-h-[38px] px-2.5 py-1.5 rounded-xl text-xs font-black border items-center gap-1 cursor-pointer ${
                isFullscreen
                  ? "bg-emerald-600 text-white border-emerald-400"
                  : "bg-slate-950 text-emerald-400 border-emerald-500/40"
              }`}
            >
              {isFullscreen ? (
                <>
                  <Minimize2 className="w-3.5 h-3.5" />
                  <span>Sair TV</span>
                </>
              ) : (
                <>
                  <Maximize2 className="w-3.5 h-3.5" />
                  <span>Modo TV</span>
                </>
              )}
            </button>
          </div>
        </div>

        {/* ABAS DE NAVEGAÇÃO EM 1 MÃO PARA CELULAR (< md) */}
        <div className="flex md:hidden items-center gap-1.5 overflow-x-auto no-scrollbar pt-1 border-t border-slate-800/70">
          {PRODUCTION_STAGE_COLUMNS.map((col) => {
            const colCount = filteredOrders.filter((o) => o.production_stage === col.key).length;
            const active = mobileActiveStage === col.key;
            return (
              <button
                key={col.key}
                type="button"
                onClick={() => setMobileActiveStage(col.key)}
                className={`min-h-[42px] px-3 py-1.5 rounded-xl text-xs font-extrabold shrink-0 border inline-flex items-center gap-1.5 transition-all cursor-pointer ${
                  active
                    ? "bg-cyan-600 text-white border-cyan-400 shadow"
                    : "bg-slate-950 text-slate-300 border-slate-800"
                }`}
              >
                <span>{col.shortTitle}</span>
                <span className="px-1.5 py-0.5 rounded-full text-[10px] font-black bg-black/30">
                  {colCount}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* QUADRO DE COLUNAS KANBAN (COLUNA ÚNICA FOCADA NO MOBILE / QUADRO HORIZONTAL EM TABLET & DESKTOP) */}
      <div
        className={`flex items-start gap-3.5 md:overflow-x-auto pb-4 select-none ${
          isFullscreen ? "flex-1" : "md:min-h-[70vh]"
        }`}
      >
        {PRODUCTION_STAGE_COLUMNS.map((stageCol, colIdx) => {
          const isCollapsed = Boolean(collapsedColumns[stageCol.key]);
          const sortMode = columnSortBy[stageCol.key] || (stageCol.key === "pre_production" ? "fifo" : "newest");

          const colOrders = filteredOrders
            .filter((o) => o.production_stage === stageCol.key)
            .sort((a, b) => {
              if (sortMode === "fifo") {
                return new Date(a.$createdAt).getTime() - new Date(b.$createdAt).getTime();
              }
              if (sortMode === "urgent_first") {
                const aUrg = extractProductionCardSummary(a).hasAnyAlert ? 1 : 0;
                const bUrg = extractProductionCardSummary(b).hasAnyAlert ? 1 : 0;
                if (bUrg !== aUrg) return bUrg - aUrg;
              }
              return new Date(b.$createdAt).getTime() - new Date(a.$createdAt).getTime();
            });

          const totalColUnits = colOrders.reduce(
            (acc, o) => acc + extractProductionCardSummary(o).totalUnits,
            0
          );
          const isDropTarget = dragOverStage === stageCol.key;
          const prevStage = colIdx > 0 ? PRODUCTION_STAGE_COLUMNS[colIdx - 1] : null;
          const nextStage =
            colIdx < PRODUCTION_STAGE_COLUMNS.length - 1
              ? PRODUCTION_STAGE_COLUMNS[colIdx + 1]
              : null;

          // No celular (< md), mostra somente a coluna selecionada na barra superior
          const visibilityClass =
            mobileActiveStage === stageCol.key ? "w-full md:w-[345px]" : "hidden md:flex md:w-[345px]";

          if (isCollapsed) {
            return (
              <div
                key={stageCol.key}
                onDragOver={(e) => {
                  e.preventDefault();
                  if (dragOverStage !== stageCol.key) setDragOverStage(stageCol.key);
                }}
                onDragLeave={() => setDragOverStage(null)}
                onDrop={(e) => {
                  e.preventDefault();
                  const orderId = e.dataTransfer.getData("text/plain") || draggedOrderId;
                  if (orderId) handleMove(orderId, stageCol.key);
                }}
                onClick={() => setCollapsedColumns((prev) => ({ ...prev, [stageCol.key]: false }))}
                className={`hidden md:flex w-12 shrink-0 rounded-2xl bg-slate-900/90 border-2 border-t-4 ${
                  stageCol.borderTopClass
                } ${
                  isDropTarget ? "border-cyan-400 scale-105" : "border-slate-800"
                } py-4 px-2 flex-col items-center justify-between gap-4 cursor-pointer min-h-[440px]`}
              >
                <span className={`px-2 py-0.5 rounded-full text-xs font-black border ${stageCol.badgeClass}`}>
                  {colOrders.length}
                </span>
                <div className="transform -rotate-180 [writing-mode:vertical-rl] text-xs font-black text-slate-200 uppercase whitespace-nowrap">
                  {stageCol.title}
                </div>
                <ChevronRight className="w-4 h-4 text-slate-400" />
              </div>
            );
          }

          return (
            <div
              key={stageCol.key}
              onDragOver={(e) => {
                e.preventDefault();
                if (dragOverStage !== stageCol.key) setDragOverStage(stageCol.key);
              }}
              onDragLeave={(e) => {
                if (!e.currentTarget.contains(e.relatedTarget as Node)) {
                  setDragOverStage(null);
                }
              }}
              onDrop={(e) => {
                e.preventDefault();
                const orderId = e.dataTransfer.getData("text/plain") || draggedOrderId;
                if (orderId) handleMove(orderId, stageCol.key);
              }}
              className={`${visibilityClass} shrink-0 rounded-2xl bg-slate-950/90 border-2 border-t-4 ${
                stageCol.borderTopClass
              } flex flex-col transition-all duration-200 shadow-xl ${
                isDropTarget
                  ? "border-cyan-400 ring-4 ring-cyan-500/25 scale-[1.01]"
                  : "border-slate-800/90"
              }`}
            >
              {/* Cabeçalho da Coluna */}
              <div
                className={`p-3 rounded-t-xl bg-gradient-to-b ${stageCol.headerGradientClass} border-b border-slate-800 space-y-1`}
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <h3 className="font-black text-white text-xs sm:text-sm tracking-tight truncate">
                      {stageCol.title}
                    </h3>
                    <span
                      className={`px-2 py-0.5 rounded-full text-[11px] font-black border shrink-0 ${stageCol.badgeClass}`}
                    >
                      {colOrders.length}
                    </span>
                  </div>

                  <div className="flex items-center gap-1 shrink-0">
                    <div className="relative flex items-center">
                      <ArrowUpDown className="w-3 h-3 text-slate-400 pointer-events-none absolute left-1.5" />
                      <select
                        value={sortMode}
                        onChange={(e) =>
                          setColumnSortBy((prev) => ({
                            ...prev,
                            [stageCol.key]: e.target.value as any,
                          }))
                        }
                        className="pl-5 pr-1 py-0.5 rounded-lg bg-slate-900 border border-slate-700 text-[10px] font-bold text-slate-300 focus:outline-none cursor-pointer"
                      >
                        <option value="fifo">Fila Antigos 1º</option>
                        <option value="newest">Mais Recentes</option>
                        <option value="urgent_first">Atenção CNC 1º</option>
                      </select>
                    </div>

                    <button
                      type="button"
                      onClick={() =>
                        setCollapsedColumns((prev) => ({ ...prev, [stageCol.key]: true }))
                      }
                      className="hidden md:inline-flex p-1 rounded-lg bg-slate-900 hover:bg-slate-800 text-slate-400 hover:text-white cursor-pointer"
                      title="Minimizar coluna"
                    >
                      <ChevronLeft className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                <div className="flex items-center justify-between text-[10px] text-slate-400">
                  <span className="truncate">{stageCol.subtitle}</span>
                  <span className="font-black text-slate-200 shrink-0">
                    {totalColUnits} un.
                  </span>
                </div>
              </div>

              {/* Lista de Cards */}
              <div className="p-2.5 space-y-2.5 overflow-y-auto md:max-h-[72vh] flex-1">
                {colOrders.length === 0 ? (
                  <div
                    className={`py-10 px-4 rounded-xl border-2 border-dashed text-center ${
                      isDropTarget
                        ? "border-cyan-400 bg-cyan-500/15 text-cyan-200"
                        : "border-slate-800 text-slate-500"
                    }`}
                  >
                    <p className="text-xs font-bold">
                      {isDropTarget
                        ? `📥 Solte para mover para ${stageCol.shortTitle}`
                        : "Nenhum pedido nesta etapa"}
                    </p>
                  </div>
                ) : (
                  colOrders.map((ord) => (
                    <ProductionKanbanCard
                      key={ord.$id}
                      order={ord}
                      prevStage={prevStage}
                      nextStage={nextStage}
                      compactMode={compactMode}
                      isDragging={draggedOrderId === ord.$id}
                      isCelebrating={celebratingId === ord.$id}
                      onDragStart={(e, orderId) => {
                        setDraggedOrderId(orderId);
                        e.dataTransfer.setData("text/plain", orderId);
                        e.dataTransfer.effectAllowed = "move";
                      }}
                      onDragEnd={() => {
                        setDraggedOrderId(null);
                        setDragOverStage(null);
                      }}
                      onOpenModal={(o) => setActiveModalOrderId(o.$id)}
                      onOpenPrintOp={(o) => setPrintingOrderId(o.$id)}
                      onMoveStage={handleMove}
                      onZoomPhoto={(url, title) => setZoomPhoto({ url, title })}
                    />
                  ))
                )}
              </div>
            </div>
          );
        })}
      </div>

      {/* Modal Técnico do Card (Sem Preços) */}
      {activeModalOrder && (
        <ProductionOrderModal
          order={activeModalOrder}
          operatorDefaultName={operatorDefaultName}
          onClose={() => setActiveModalOrderId(null)}
          onOpenPrintOp={(o) => {
            setActiveModalOrderId(null);
            setPrintingOrderId(o.$id);
          }}
          onMoveStage={handleMove}
          onSaveMetadata={onSaveMetadata}
          onZoomPhoto={(url, title) => setZoomPhoto({ url, title })}
        />
      )}

      {/* Modal de Impressão A4 Sem Valores */}
      {printingOrder && (
        <ProductionOrderPrintModal
          order={toPrintableData(printingOrder)}
          onClose={() => setPrintingOrderId(null)}
          onSaveOrientations={async (data) => {
            await onSaveMetadata(printingOrder.$id, {
              executionOrderPatch: {
                priority: data.priority,
                technicianName: data.operator,
                deadlineDate: data.targetDate,
                plainSummary: data.orientations,
                printOverrides: data.printOverrides,
              },
            });
          }}
        />
      )}

      {/* Lightbox Rápido da Foto na Bancada */}
      {zoomPhoto && (
        <div
          className="fixed inset-0 z-[90] bg-black/90 backdrop-blur-md flex items-center justify-center p-4"
          onClick={() => setZoomPhoto(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="max-w-2xl w-full bg-slate-900 border border-slate-700 rounded-3xl p-4 space-y-3 shadow-2xl"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="font-black text-white text-sm truncate">{zoomPhoto.title}</span>
              <button
                type="button"
                onClick={() => setZoomPhoto(null)}
                className="w-9 h-9 rounded-xl bg-slate-800 text-slate-300 hover:text-white flex items-center justify-center cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="rounded-2xl bg-white p-3 flex items-center justify-center max-h-[75vh] overflow-hidden">
              <img
                src={zoomPhoto.url}
                alt={zoomPhoto.title}
                onError={(e) => handleCabinetImageError(e, zoomPhoto.title, zoomPhoto.title)}
                className="max-h-[70vh] w-auto object-contain"
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
