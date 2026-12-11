"use client";

import React, { useMemo, useState } from "react";
import { CabinetModel, ColorOption, MonitorOption, PrinterOption, BarcodeReaderOption, KitSubItem } from "@/types/catalog";
import { formatBRL, PriceBreakdown, simulateMercadoPagoCardBreakdown } from "@/modules/pricing/pricingEngine";
import { Card, Button, Badge } from "@/components/ui";
import { Edit3, ShoppingCart, ShieldCheck, Boxes, Check, PackageCheck, AlertCircle, Tag, Loader2, Zap, CreditCard, Wrench, Package, Sparkles, XCircle, Monitor, Printer, PlusCircle, SlidersHorizontal } from "lucide-react";
import { isItemKit, getEffectiveKitItems, calculateKitTotalCents, resolveEquipmentUpsellSummary, EquipmentUpsellPreset } from "@/modules/catalog/kitDefaults";
import { CustomUpsellModal } from "./CustomUpsellModal";
import {
  computeEffectiveCabinetSpecs,
  formatMonitorStructuralDeltaLabel,
  resolveMonitorCabinetImpact,
} from "@/modules/catalog/monitorCabinetImpact";
import { useCart } from "@/modules/cart/CartContext";

interface StepReviewProps {
  model: CabinetModel;
  color: ColorOption;
  monitor: MonitorOption | null;
  printer: PrinterOption | null;
  reader: BarcodeReaderOption | null;
  useReader: boolean;
  pricing: PriceBreakdown;
  includeAssemblyService?: boolean;
  onToggleAssemblyService?: (include: boolean) => void;
  customizationNotes?: string;
  onChangeNotes?: (notes: string) => void;
  availableKits?: MonitorOption[];
  availableMonitors?: MonitorOption[];
  catalogPrinters?: PrinterOption[];
  catalogReaders?: BarcodeReaderOption[];
  onApplyEquipmentUpsell?: (kitOption: MonitorOption, preset: Exclude<EquipmentUpsellPreset, "custom">) => void;
  onApplyCustomUpsell?: (
    kitOption: MonitorOption,
    selectedItemIds: string[],
    availableCustomItems: KitSubItem[]
  ) => void;
  onEditStep: (stepNumber: number) => void;
  onEditCutoutMonitor?: () => void;
  onRemoveKit?: () => void;
  onAddToCart: () => void;
}

export const StepReview: React.FC<StepReviewProps> = ({
  model,
  color,
  monitor,
  printer,
  reader,
  useReader,
  pricing,
  includeAssemblyService = false,
  onToggleAssemblyService,
  customizationNotes = "",
  onChangeNotes,
  availableKits = [],
  availableMonitors = [],
  catalogPrinters = [],
  catalogReaders = [],
  onApplyEquipmentUpsell,
  onApplyCustomUpsell,
  onEditStep,
  onEditCutoutMonitor,
  onRemoveKit,
  onAddToCart,
}) => {
  const { appliedCoupon, applyCoupon, removeCoupon, isApplyingCoupon, couponError } = useCart();
  const [couponInput, setCouponInput] = useState("");
  const [showInput, setShowInput] = useState(false);
  const [isCustomUpsellModalOpen, setIsCustomUpsellModalOpen] = useState(false);

  const isKit = isItemKit(monitor);
  const isCustomUpsell = Boolean(
    isKit && typeof monitor?.notes === "string" && monitor.notes.includes('"customUpsell":true')
  );
  const kitItems = isKit ? (monitor?.kitItems || getEffectiveKitItems(monitor)) : [];
  const activeKitItems = kitItems.filter((i) => i.selected !== false && !i.paused);
  const kitTotalCents = calculateKitTotalCents(kitItems);
  const displayedKitItems = isCustomUpsell
    ? activeKitItems.filter((s) => (s.priceCents || 0) > 0)
    : kitItems;

  const upsellSummary = useMemo(
    () =>
      resolveEquipmentUpsellSummary(
        availableMonitors.length > 0 ? availableMonitors : availableKits,
        {
          monitors: availableMonitors,
          printers: catalogPrinters,
          barcodeReaders: catalogReaders,
        }
      ),
    [availableMonitors, availableKits, catalogPrinters, catalogReaders]
  );

  const itemDiscountCents = appliedCoupon
    ? Math.round(model.basePriceCents * (appliedCoupon.discountPercent / 100))
    : 0;
  const reviewPixTotal = Math.max(0, pricing.pixTotalPriceCents - itemDiscountCents);
  const reviewCardSim = simulateMercadoPagoCardBreakdown(reviewPixTotal);

  const monitorSubItem = kitItems.find(
    (i) =>
      (i.category === "monitor" ||
        i.id === "kit-monitor-touch" ||
        i.id.startsWith("kit-monitor")) &&
      !i.paused &&
      i.selected !== false
  );
  const printerSubItem = kitItems.find(
    (i) => (i.category === "printer" || i.id === "KIT-IMP-001") && !i.paused && i.selected !== false
  );
  const readerSubItem = kitItems.find(
    (i) => i.category === "reader" && !i.paused && i.selected !== false
  );
  const customTargetMonitor = isKit ? monitor?.cutoutMonitor : monitor;

  return (
    <div className="space-y-3 sm:space-y-4 pb-8">
      {appliedCoupon ? (
        <div className="p-3 rounded-2xl bg-emerald-500/10 border border-emerald-500/20 text-emerald-700 dark:text-emerald-400 text-xs flex items-center justify-between shadow-xs">
          <div className="flex items-center gap-2">
            <Tag className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
            <span className="font-semibold">
              Cupom de parceiro ativo: <strong className="font-mono text-emerald-800 dark:text-emerald-300">{appliedCoupon.code}</strong>
            </span>
            <span className="text-[11px] font-bold bg-emerald-500/20 px-2 py-0.5 rounded-full">
              {appliedCoupon.discountPercent}% OFF no Gabinete
            </span>
          </div>
          <button
            type="button"
            onClick={removeCoupon}
            className="text-[11px] text-rose-500 hover:text-rose-600 font-semibold cursor-pointer ml-2"
          >
            Remover
          </button>
        </div>
      ) : (
        <div className="p-3 rounded-2xl bg-slate-50 dark:bg-slate-900 border border-black/10 dark:border-slate-800 text-xs shadow-xs">
          {!showInput ? (
            <button
              type="button"
              onClick={() => setShowInput(true)}
              className="text-[#0071e3] hover:underline font-semibold flex items-center gap-1.5 cursor-pointer"
            >
              <Tag className="w-3.5 h-3.5" />
              <span>Possui cupom de desconto de vendedor ou influenciador? Clique aqui</span>
            </button>
          ) : (
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <label
                  htmlFor="configurator-review-coupon"
                  className="font-bold text-slate-800 dark:text-slate-200 flex items-center gap-1.5"
                >
                  <Tag className="w-3.5 h-3.5 text-[#0071e3]" />
                  Cupom de Desconto de Parceiro
                </label>
                <button
                  type="button"
                  onClick={() => setShowInput(false)}
                  className="text-slate-400 hover:text-slate-600 text-xs"
                >
                  Cancelar
                </button>
              </div>
              <div className="flex gap-2">
                <input
                  id="configurator-review-coupon"
                  name="couponCode"
                  type="text"
                  placeholder="Código do cupom (ex: CARLOS10)..."
                  value={couponInput}
                  onChange={(e) => setCouponInput(e.target.value.toUpperCase())}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      applyCoupon(couponInput);
                    }
                  }}
                  className="flex-1 px-3 py-1.5 bg-white dark:bg-slate-950 border border-black/15 dark:border-slate-800 rounded-xl text-xs font-mono uppercase placeholder-slate-400 text-slate-900 dark:text-white focus:outline-none focus:border-[#0071e3]"
                />
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => applyCoupon(couponInput)}
                  disabled={isApplyingCoupon || !couponInput.trim()}
                  className="h-auto py-1 px-3 text-xs font-bold shrink-0"
                >
                  {isApplyingCoupon ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : "Aplicar"}
                </Button>
              </div>
              {couponError && (
                <p className="text-[11px] text-rose-500 font-semibold">{couponError}</p>
              )}
            </div>
          )}
        </div>
      )}

      <div className="text-center sm:text-left space-y-1">
        <h2 className="text-lg sm:text-2xl font-black text-[#1d1d1f] dark:text-white tracking-tight">
          Confira as especificações do seu Gabinete
        </h2>
        <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-400">
          Esta será a ficha técnica exata de cortes e encaixes utilizada na Router CNC.
        </p>
      </div>

      {/* Ficha Técnica de Produção Otimizada em 2 Colunas */}
      <Card className="p-4 sm:p-5 rounded-2xl space-y-3.5">
        <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-black/10 dark:border-slate-800">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-sm sm:text-base font-black text-[#1d1d1f] dark:text-white">
              Ficha Técnica de Engenharia
            </h3>
            <span className="text-[10px] font-bold text-emerald-700 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-500/10 px-2 py-0.5 rounded-full border border-emerald-200 dark:border-emerald-500/20 whitespace-nowrap">
              100% Homologado CNC
            </span>
          </div>
          <span className="text-xs font-semibold text-slate-500 whitespace-nowrap">
            {model.dimensions ? `${model.dimensions.heightMm}×${model.dimensions.widthMm}×${model.dimensions.depthMm} mm` : ""}
          </span>
        </div>

        {/* DETALHAMENTO DO MONITOR SOB MEDIDA (QUANDO CONFIGURADO) */}
        {customTargetMonitor?.isCustom && customTargetMonitor?.customDimensions && (
          <div className="p-3 sm:p-4 rounded-xl bg-gradient-to-r from-indigo-50/80 to-blue-50/70 dark:from-indigo-950/40 dark:to-slate-900 border border-indigo-200 dark:border-indigo-800/80 space-y-2.5">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <div>
                <h4 className="text-xs sm:text-sm font-black text-[#1d1d1f] dark:text-white">
                  Gabarito CNC — Monitor Sob Medida ({customTargetMonitor.displayName})
                </h4>
                <p className="text-[10px] text-slate-500 dark:text-slate-400">
                  {customTargetMonitor.sizeInches}&quot; • VESA {customTargetMonitor.vesaPattern}
                  {customTargetMonitor.customDimensions.productUrl ? ` • Link informado` : ""}
                </p>
              </div>
              <button
                onClick={() => (isKit && onEditCutoutMonitor ? onEditCutoutMonitor() : onEditStep(3))}
                className="px-2.5 py-1 rounded-lg bg-white dark:bg-slate-800 hover:bg-indigo-50 dark:hover:bg-slate-700 border border-black/10 dark:border-slate-700 text-indigo-600 dark:text-indigo-300 text-[11px] font-bold flex items-center gap-1 transition-all cursor-pointer shadow-xs"
              >
                <Edit3 className="w-3 h-3" />
                <span>Editar Medidas</span>
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 pt-1.5 border-t border-indigo-100 dark:border-indigo-900/60 text-[11px]">
              <div className="p-2 rounded-lg bg-white/90 dark:bg-slate-900/90 border border-indigo-200/70 dark:border-indigo-900">
                <span className="text-[10px] font-extrabold uppercase text-indigo-600 dark:text-indigo-400 block">
                  1. Monitor Inteiro (Carcaça)
                </span>
                <strong className="text-slate-900 dark:text-white font-mono">
                  {customTargetMonitor.customDimensions.outerWidthCm} × {customTargetMonitor.customDimensions.outerHeightCm} cm
                </strong>
                {customTargetMonitor.customDimensions.depthCm ? (
                  <span className="text-[10px] text-slate-500 block">
                    Espessura: {customTargetMonitor.customDimensions.depthCm} cm
                  </span>
                ) : null}
              </div>

              <div className="p-2 rounded-lg bg-white/90 dark:bg-slate-900/90 border border-cyan-200/70 dark:border-cyan-900">
                <span className="text-[10px] font-extrabold uppercase text-cyan-600 dark:text-cyan-400 block">
                  2. Medida da Tela (Área de Corte)
                </span>
                <strong className="text-slate-900 dark:text-white font-mono">
                  {customTargetMonitor.customDimensions.screenWidthCm} × {customTargetMonitor.customDimensions.screenHeightCm} cm
                </strong>
                <span className="text-[10px] text-slate-500 block">
                  Janela visual na porta frontal
                </span>
              </div>

              <div className="p-2 rounded-lg bg-white/90 dark:bg-slate-900/90 border border-amber-200/70 dark:border-amber-900">
                <span className="text-[10px] font-extrabold uppercase text-amber-600 dark:text-amber-400 block">
                  3. Altura das 4 Barras (Moldura)
                </span>
                <strong className="text-slate-900 dark:text-white font-mono block">
                  Cima: {customTargetMonitor.customDimensions.bezelTopCm}cm • Baixo: {customTargetMonitor.customDimensions.bezelBottomCm}cm
                </strong>
                <span className="text-[10px] text-slate-500 font-mono block">
                  Esq: {customTargetMonitor.customDimensions.bezelLeftCm}cm • Dir: {customTargetMonitor.customDimensions.bezelRightCm}cm
                </span>
              </div>
            </div>
          </div>
        )}

        {/* DETALHAMENTO DO KIT DE MONTAGEM SELECIONADO */}
        {isKit && (
          <div className="p-3 sm:p-4 rounded-xl bg-gradient-to-r from-blue-50/70 to-indigo-50/60 dark:from-indigo-950/40 dark:to-slate-900 border border-blue-200 dark:border-indigo-800/80 space-y-3">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <div className="flex items-center gap-2">
                <div className="w-7 h-7 rounded-lg bg-[#0071e3] text-white flex items-center justify-center shrink-0">
                  <Boxes className="w-4 h-4" />
                </div>
                <div>
                  <h4 className="text-xs sm:text-sm font-black text-[#1d1d1f] dark:text-white">
                    {isCustomUpsell
                      ? "Itens adicionais personalizados selecionados"
                      : "Você adicionou o Kit de Montagem junto com o Gabinete"}
                  </h4>
                  <p className="text-[10px] text-slate-600 dark:text-slate-400">
                    {isCustomUpsell
                      ? `Gabinete (${formatBRL(model.pixPriceCents || model.basePriceCents)} no PIX) + ${displayedKitItems.length} ${displayedKitItems.length === 1 ? "item pago adicionado" : "itens pagos adicionados"} (+ ${formatBRL(kitTotalCents)})`
                      : `Gabinete (${formatBRL(model.pixPriceCents || model.basePriceCents)} no PIX) + ${activeKitItems.length} de ${kitItems.length} peças do Kit (+ ${formatBRL(kitTotalCents)})`}
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-xs sm:text-sm font-black text-[#0071e3] dark:text-cyan-400 mr-1">
                  + {formatBRL(kitTotalCents)}
                </span>
                <button
                  type="button"
                  onClick={() =>
                    isCustomUpsell && onApplyCustomUpsell && upsellSummary
                      ? setIsCustomUpsellModalOpen(true)
                      : onEditStep(3)
                  }
                  className="px-2.5 py-1 rounded-lg bg-white dark:bg-slate-800 hover:bg-blue-50 dark:hover:bg-slate-700 border border-black/10 dark:border-slate-700 text-[#0071e3] dark:text-cyan-300 text-[11px] font-bold flex items-center gap-1 transition-all cursor-pointer shadow-xs"
                  title={isCustomUpsell ? "Alterar itens avulsos selecionados" : "Personalizar componentes do Kit"}
                >
                  <Edit3 className="w-3 h-3" />
                  <span>{isCustomUpsell ? "Personalizar Itens" : "Editar Peças do Kit"}</span>
                </button>
                {onRemoveKit && (
                  <button
                    type="button"
                    onClick={onRemoveKit}
                    className="px-2.5 py-1 rounded-lg bg-rose-50 dark:bg-rose-950/50 hover:bg-rose-100 border border-rose-200 dark:border-rose-800 text-rose-600 dark:text-rose-300 text-[11px] font-bold flex items-center gap-1 transition-all cursor-pointer shadow-xs"
                    title="Remover o Kit e comprar somente o Gabinete"
                  >
                    <XCircle className="w-3 h-3" />
                    <span>Remover Kit (Só Gabinete)</span>
                  </button>
                )}
              </div>
            </div>

            {/* Sub-itens listados com fotos e valores individuais */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1 border-t border-blue-100 dark:border-indigo-900/60">
              {displayedKitItems.map((sub) => {
                const isSubPaused = Boolean(sub.paused);
                const isSubActive = !isSubPaused && sub.selected !== false;
                return (
                  <div
                    key={sub.id}
                    className={`p-2 rounded-lg border flex items-center justify-between gap-2 text-xs transition-all ${
                      isSubPaused
                        ? "bg-amber-50/70 dark:bg-amber-950/25 border-amber-300/70 opacity-75"
                        : isSubActive
                        ? "bg-white/90 dark:bg-slate-900/90 border-blue-200/80 dark:border-indigo-900 shadow-2xs"
                        : "bg-slate-50 dark:bg-slate-950/40 border-black/5 opacity-50"
                    }`}
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      {sub.image && sub.image !== ".webp" && (
                        <div className="w-8 h-8 rounded-md border border-black/10 bg-white p-0.5 shrink-0 flex items-center justify-center overflow-hidden">
                          <img
                            src={sub.image}
                            alt={sub.name}
                            className={`w-full h-full object-contain ${isSubPaused ? "grayscale opacity-60" : ""}`}
                          />
                        </div>
                      )}
                      <div className="min-w-0">
                        <p className="font-bold text-[#1d1d1f] dark:text-white truncate text-[11px]">
                          {sub.name}
                        </p>
                        <span
                          className={`text-[10px] block ${
                            isSubPaused ? "text-amber-800 dark:text-amber-300 font-semibold" : "text-slate-500"
                          }`}
                        >
                          {isSubPaused
                            ? `⏸ Pausado (${sub.pausedReason || "Sem estoque"})`
                            : isSubActive
                            ? `+ ${formatBRL(sub.priceCents)} (Incluso)`
                            : "Não incluso (Desmarcado)"}
                        </span>
                        {isSubActive && (sub.osNotice || sub.warrantyInfo) && (
                          <span className="text-[9px] font-bold text-amber-700 dark:text-amber-300 block truncate">
                            {[sub.osNotice ? "Windows 10 Pro Trial" : null, sub.warrantyInfo ? `Garantia ${sub.warrantyInfo}` : null]
                              .filter(Boolean)
                              .join(" • ")}
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="shrink-0">
                      {isSubPaused ? (
                        <span className="px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-800 dark:text-amber-300 text-[9px] font-black">
                          PAUSADO
                        </span>
                      ) : isSubActive ? (
                        <span className="w-4 h-4 rounded-full bg-emerald-500 text-white flex items-center justify-center text-[10px]">
                          ✓
                        </span>
                      ) : (
                        <span className="text-[10px] text-slate-400 font-semibold">—</span>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Equipamentos do Cliente (Furação/Recorte CNC quando Monitor ou Impressora do Kit foram desmarcados) */}
            {(!monitorSubItem?.selected || !printerSubItem?.selected) && (
              <div className="p-3 rounded-xl bg-amber-50/90 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-700 space-y-2 text-xs">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <span className="font-black text-amber-900 dark:text-amber-200 uppercase text-[10px] tracking-wider">
                    🔧 Seus Equipamentos para Furação / Recorte CNC no Gabinete (+ R$ 0,00)
                  </span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {!monitorSubItem?.selected && (
                    <div className="p-2 rounded-lg bg-white dark:bg-slate-900 border border-amber-200 dark:border-amber-800 flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <span className="text-[10px] text-slate-500 block font-semibold">
                          Seu Monitor (Furação no Gabinete):
                        </span>
                        <strong className="text-[#1d1d1f] dark:text-white text-[11px] truncate block">
                          {monitor?.cutoutMonitor?.displayName || "Pendente — informe seu monitor"}
                        </strong>
                      </div>
                      <button
                        type="button"
                        onClick={() => (onEditCutoutMonitor ? onEditCutoutMonitor() : onEditStep(3))}
                        className="px-2 py-1 rounded-md bg-amber-100 dark:bg-amber-900/60 hover:bg-amber-200 text-amber-800 dark:text-amber-200 text-[10px] font-bold shrink-0 cursor-pointer"
                      >
                        Alterar Monitor
                      </button>
                    </div>
                  )}
                  {!printerSubItem?.selected && (
                    <div className="p-2 rounded-lg bg-white dark:bg-slate-900 border border-amber-200 dark:border-amber-800 flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <span className="text-[10px] text-slate-500 block font-semibold">
                          Sua Impressora (Recorte no Gabinete):
                        </span>
                        <strong className="text-[#1d1d1f] dark:text-white text-[11px] truncate block">
                          {printer?.displayName || "Pendente — informe sua impressora"}
                        </strong>
                      </div>
                      <button
                        type="button"
                        onClick={() => onEditStep(4)}
                        className="px-2 py-1 rounded-md bg-amber-100 dark:bg-amber-900/60 hover:bg-amber-200 text-amber-800 dark:text-amber-200 text-[10px] font-bold shrink-0 cursor-pointer"
                      >
                        Alterar Impressora
                      </button>
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>
        )}

        {/* Grid de 2 Colunas com as Especificações de Montagem */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-2 text-xs">
          {/* Modelo */}
          <div className="py-1.5 flex items-center justify-between gap-2 border-b border-black/5 dark:border-slate-800/60">
            <span className="text-slate-500 font-medium">Modelo:</span>
            <div className="flex items-center gap-1.5 min-w-0">
              <strong className="text-[#1d1d1f] dark:text-white truncate">{model.name}</strong>
              <button
                onClick={() => onEditStep(1)}
                className="p-1 rounded-lg hover:bg-black/5 text-[#0071e3] transition-colors"
                title="Alterar Modelo"
              >
                <Edit3 className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          {/* Acabamento */}
          <div className="py-1.5 flex items-center justify-between gap-2 border-b border-black/5 dark:border-slate-800/60">
            <span className="text-slate-500 font-medium">Acabamento:</span>
            <div className="flex items-center gap-1.5 min-w-0">
              <span
                className="w-3.5 h-3.5 rounded-full border border-black/20 dark:border-white/30 shrink-0 shadow-xs ring-1 ring-black/10"
                style={{
                  background: color.hexReference,
                  boxShadow:
                    color.slug === "white"
                      ? "inset 0 0 0 1px rgba(0,0,0,0.15), 0 1px 2px rgba(0,0,0,0.12)"
                      : undefined,
                }}
              />
              <strong className="text-[#1d1d1f] dark:text-white truncate">{color.name} (15mm BP)</strong>
              <button
                onClick={() => onEditStep(2)}
                className="p-1 rounded-lg hover:bg-black/5 text-[#0071e3] transition-colors"
                title="Alterar Cor"
              >
                <Edit3 className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          {/* Monitor / Kit */}
          <div className="py-1.5 flex items-center justify-between gap-2 border-b border-black/5 dark:border-slate-800/60">
            <span className="text-slate-500 font-medium">
              {isKit
                ? monitorSubItem?.selected
                  ? "Monitor / PC Incluso:"
                  : "Seu Monitor (Só Furação):"
                : "Seu Monitor (Só Corte):"}
            </span>
            <div className="flex items-center gap-1.5 min-w-0">
              <strong
                className="text-[#1d1d1f] dark:text-white truncate max-w-[190px]"
                title={
                  isKit
                    ? monitorSubItem?.selected
                      ? monitorSubItem.name
                      : monitor?.cutoutMonitor
                      ? `${monitor.cutoutMonitor.displayName} (Apenas Furação CNC — Monitor NÃO incluso)`
                      : "Não incluso (Removido pelo cliente)"
                    : monitor?.displayName
                    ? `${monitor.displayName} (Equipamento do cliente — NÃO incluso)`
                    : "—"
                }
              >
                {isKit
                  ? monitorSubItem?.selected
                    ? monitorSubItem.name
                    : monitor?.cutoutMonitor
                    ? `${monitor.cutoutMonitor.displayName} (Só Furação • NÃO incluso)`
                    : "Não incluso"
                  : monitor?.displayName
                  ? `${monitor.displayName} (NÃO incluso)`
                  : "—"}
              </strong>
              {!isKit && (() => {
                const monRes = resolveMonitorCabinetImpact(monitor);
                const extraCents =
                  monRes.cabinetStructureAdjustmentCents + monRes.equipmentMonitorPriceCents;
                if (extraCents > 0) {
                  return (
                    <span className="text-[10px] font-extrabold text-amber-700 dark:text-amber-300 shrink-0">
                      ({monRes.equipmentMonitorPriceCents > 0 ? "Monitor" : "Chassi Ampliado"} +{" "}
                      {formatBRL(extraCents)})
                    </span>
                  );
                }
                return (
                  <span className="text-[10px] font-bold text-emerald-600 dark:text-emerald-400 shrink-0">
                    (Furação Grátis)
                  </span>
                );
              })()}
              <button
                onClick={() =>
                  isKit && !monitorSubItem?.selected && onEditCutoutMonitor
                    ? onEditCutoutMonitor()
                    : onEditStep(3)
                }
                className="p-1 rounded-lg hover:bg-black/5 text-[#0071e3] transition-colors"
                title={
                  isKit && !monitorSubItem?.selected
                    ? "Alterar Seu Monitor para Furação CNC"
                    : "Alterar Monitor ou Kit"
                }
              >
                <Edit3 className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          {/* Impressora */}
          <div className="py-1.5 flex items-center justify-between gap-2 border-b border-black/5 dark:border-slate-800/60">
            <span className="text-slate-500 font-medium">
              {isKit
                ? printerSubItem?.selected
                  ? "Impressora Inclusa:"
                  : "Sua Impressora (Só Recorte):"
                : "Sua Impressora (Só Berço):"}
            </span>
            <div className="flex items-center gap-1.5 min-w-0">
              <strong
                className="text-[#1d1d1f] dark:text-white truncate max-w-[190px]"
                title={
                  isKit
                    ? printerSubItem?.selected
                      ? printerSubItem.name
                      : printer
                      ? `${printer.displayName} (Apenas Suporte/Recorte CNC — Impressora NÃO inclusa)`
                      : "Não inclusa"
                    : printer?.displayName
                    ? `${printer.displayName} (Impressora do cliente — NÃO inclusa)`
                    : "—"
                }
              >
                {isKit
                  ? printerSubItem?.selected
                    ? printerSubItem.name
                    : printer
                    ? `${printer.displayName} (Só Recorte • NÃO inclusa)`
                    : "Não inclusa"
                  : printer?.displayName
                  ? `${printer.displayName} (NÃO inclusa)`
                  : "—"}
              </strong>
              {!isKit && (
                <span className="text-[10px] font-bold text-emerald-600 dark:text-emerald-400 shrink-0">
                  (Berço Grátis)
                </span>
              )}
              <button
                onClick={() => onEditStep(isKit && printerSubItem?.selected ? 3 : 4)}
                className="p-1 rounded-lg hover:bg-black/5 text-[#0071e3] transition-colors"
                title={
                  isKit && printerSubItem?.selected
                    ? "Personalizar no Kit"
                    : "Alterar Sua Impressora para Recorte CNC"
                }
              >
                <Edit3 className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          {/* Leitor (exibido quando houver leitor comprado OU quando o cliente informou leitor próprio p/ janela CNC) */}
          {(!isKit || Boolean(readerSubItem?.selected) || (useReader && Boolean(reader))) && (
            <div className="py-1.5 flex items-center justify-between gap-2 border-b border-black/5 dark:border-slate-800/60">
              <span className="text-slate-500 font-medium">
                {isKit && readerSubItem?.selected ? "Leitor Incluso:" : "Sua Janela de Leitor 2D:"}
              </span>
              <div className="flex items-center gap-1.5 min-w-0">
                <strong className="text-[#1d1d1f] dark:text-white truncate max-w-[180px]">
                  {isKit && readerSubItem?.selected
                    ? readerSubItem.name
                    : useReader
                    ? `${reader?.displayName || "Leitor"} (NÃO incluso)`
                    : "Sem leitor"}
                </strong>
                {(!isKit || !readerSubItem?.selected) && useReader && (
                  <span className="text-[10px] font-bold text-emerald-600 dark:text-emerald-400 shrink-0">
                    (Recorte Grátis)
                  </span>
                )}
                <button
                  onClick={() => onEditStep(isKit && readerSubItem?.selected ? 3 : 5)}
                  className="p-1 rounded-lg hover:bg-black/5 text-[#0071e3] transition-colors"
                  title={isKit && readerSubItem?.selected ? "Personalizar no Kit" : "Alterar Seu Leitor"}
                >
                  <Edit3 className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          )}

          {/* Encaixes e Furações */}
          <div className="py-1.5 flex items-center justify-between gap-2 border-b border-black/5 dark:border-slate-800/60">
            <span className="text-slate-500 font-medium">Furação e Berço:</span>
            <div className="flex items-center gap-1.5 text-emerald-600 dark:text-emerald-400 font-semibold">
              <ShieldCheck className="w-3.5 h-3.5" />
              <span>Garantido de Fábrica</span>
            </div>
          </div>

          {(() => {
            const effCab = computeEffectiveCabinetSpecs(model, monitor);
            const deltaText = formatMonitorStructuralDeltaLabel(effCab.impact);
            if (!effCab.hasStructuralDelta && pricing.cabinetStructureAdjustmentCents <= 0) {
              return null;
            }
            return (
              <div className="py-1.5 flex items-center justify-between gap-2 border-b border-black/5 dark:border-slate-800/60 sm:col-span-2 bg-amber-500/5 px-2 rounded-lg">
                <span className="text-amber-700 dark:text-amber-300 font-bold">
                  Gabinete Ampliado p/ Tela Grande:
                </span>
                <div className="text-right font-semibold text-amber-800 dark:text-amber-200 text-[11px]">
                  <span>
                    {Math.round(effCab.heightMm / 10)}×{Math.round(effCab.widthMm / 10)}×
                    {Math.round(effCab.depthMm / 10)}cm • {effCab.weightKg}kg
                  </span>
                  {deltaText && (
                    <span className="ml-1.5 text-[10px] text-slate-600 dark:text-slate-400">
                      ({deltaText})
                    </span>
                  )}
                  {pricing.cabinetStructureAdjustmentCents > 0 && (
                    <strong className="ml-1.5 text-amber-700 dark:text-amber-300">
                      + {formatBRL(pricing.cabinetStructureAdjustmentCents)}
                    </strong>
                  )}
                </div>
              </div>
            );
          })()}

          {/* Opção de Montagem (Apenas se Kit) */}
          {isKit && (
            <div className="py-1.5 flex items-center justify-between gap-2 border-b border-black/5 dark:border-slate-800/60 sm:col-span-2">
              <span className="text-slate-500 font-medium">Serviço de Montagem:</span>
              <div className="flex items-center gap-1.5 min-w-0">
                {includeAssemblyService ? (
                  <span className="font-extrabold text-amber-600 dark:text-amber-400 flex items-center gap-1 truncate text-[11px] sm:text-xs">
                    <Wrench className="w-3.5 h-3.5 shrink-0" />
                    <span className="truncate">Totem 100% Montado de Fábrica (+ R$ 999,00)</span>
                  </span>
                ) : (
                  <span className="text-slate-600 dark:text-slate-400 font-semibold truncate text-[11px] sm:text-xs">
                    Montagem própria (Gabinete + Kit em peças avulsas)
                  </span>
                )}
                <button
                  type="button"
                  onClick={() => onToggleAssemblyService?.(!includeAssemblyService)}
                  className="px-2 py-0.5 rounded-lg bg-blue-50 dark:bg-indigo-950/60 hover:bg-blue-100 text-[#0071e3] dark:text-cyan-300 text-[10px] font-bold inline-flex items-center gap-1 transition-colors shrink-0 cursor-pointer"
                  title="Alternar entre peças avulsas e Totem 100% Montado de Fábrica"
                >
                  <Edit3 className="w-3 h-3" />
                  <span>{includeAssemblyService ? "Trocar p/ Peças" : "Montar de Fábrica (+ R$ 999)"}</span>
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Campo Opcional de Observações do Cliente para a Produção CNC */}
        {onChangeNotes && (
          <div className="pt-2 space-y-1.5">
            <label
              htmlFor="configurator-review-notes"
              className="block text-[11px] font-bold text-slate-600 dark:text-slate-300 uppercase tracking-wider"
            >
              Observações ou Detalhes Especiais para a Fábrica (Opcional):
            </label>
            <textarea
              id="configurator-review-notes"
              name="customizationNotes"
              rows={2}
              value={customizationNotes}
              onChange={(e) => onChangeNotes(e.target.value)}
              placeholder="Ex: Posição de passagem de cabos, detalhe específico do seu equipamento ou instrução para a produção..."
              className="w-full px-3 py-2 rounded-xl border border-black/15 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/70 text-xs text-[#1d1d1f] dark:text-white placeholder:text-slate-400 focus:outline-none focus:border-[#0071e3] dark:focus:border-indigo-500 transition-colors"
            />
          </div>
        )}

        {/* UPSELL DE EQUIPAMENTOS NO FINAL DA ROTA "APENAS GABINETE" */}
        {!isKit && (onApplyEquipmentUpsell || onApplyCustomUpsell) && upsellSummary && (() => {
          const upsell = upsellSummary;
          const hasCustomItems = upsell.customSelectableItems.some(
            (item) => !item.paused && (item.priceCents || 0) > 0
          );

          return (
            <div className="p-3.5 sm:p-4 rounded-2xl border border-[#0071e3]/25 bg-gradient-to-br from-blue-50/80 via-indigo-50/50 to-emerald-50/40 dark:from-indigo-950/40 dark:via-slate-900 dark:to-emerald-950/20 space-y-3">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="flex items-start gap-2.5">
                  <div className="w-9 h-9 rounded-xl bg-gradient-to-tr from-[#0071e3] to-indigo-600 text-white flex items-center justify-center shrink-0 shadow-sm">
                    <Sparkles className="w-4 h-4" />
                  </div>
                  <div className="space-y-0.5">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className="text-[10px] font-black uppercase tracking-wider px-2 py-0.5 rounded-full bg-[#0071e3]/10 text-[#0071e3] dark:text-cyan-300 border border-[#0071e3]/20">
                        Oferta Opcional • Upsell
                      </span>
                      <span className="text-[10px] font-bold text-slate-500 dark:text-slate-400">
                        Você escolheu apenas o gabinete
                      </span>
                    </div>
                    <h4 className="text-xs sm:text-sm font-black text-[#1d1d1f] dark:text-white leading-snug">
                      Deseja aproveitar e incluir equipamentos ou acessórios junto com seu {model.name}?
                    </h4>
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
                {/* Opção 1: Kit Completo */}
                {onApplyEquipmentUpsell && (
                  <button
                    type="button"
                    onClick={() => onApplyEquipmentUpsell(upsell.kitOption, "full")}
                    className="text-left p-3 rounded-xl bg-white/95 dark:bg-slate-900 border border-[#0071e3]/35 hover:border-[#0071e3] shadow-xs hover:shadow-md transition-all active:scale-[0.98] flex flex-col justify-between gap-2 cursor-pointer"
                  >
                    <div className="space-y-1">
                      <div className="flex items-center justify-between gap-1">
                        <span className="text-[10px] font-black uppercase text-[#0071e3] dark:text-cyan-400 flex items-center gap-1">
                          <Boxes className="w-3.5 h-3.5" />
                          Kit Completo
                        </span>
                        <span className="text-[9px] font-bold px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-700 dark:text-emerald-300">
                          Mais Vendido
                        </span>
                      </div>
                      <p className="text-xs font-extrabold text-[#1d1d1f] dark:text-white leading-tight">
                        {upsell.pcItem ? upsell.pcItem.name : "PC All-in-One Touch"} + Impressora 80mm + {upsell.electricalItemsCount} itens elétricos
                      </p>
                      <p className="text-[10px] text-slate-500 dark:text-slate-400 leading-snug">
                        Pronto para montar (ou peça montado de fábrica). Windows 10 Pro Trial • Garantia 3 meses.
                      </p>
                    </div>
                    <div className="pt-2 border-t border-black/5 dark:border-slate-800 flex items-center justify-between gap-2">
                      <span className="text-xs font-black text-emerald-600 dark:text-emerald-400">
                        + {formatBRL(upsell.fullKitTotalCents)}
                      </span>
                      <span className="inline-flex items-center gap-1 text-[11px] font-extrabold text-[#0071e3] dark:text-cyan-300">
                        <PlusCircle className="w-3.5 h-3.5" />
                        Incluir Kit
                      </span>
                    </div>
                  </button>
                )}

                {/* Opção 2: Somente PC All-in-One Touch */}
                {onApplyEquipmentUpsell && upsell.pcItem && upsell.pcOnlyTotalCents > 0 && (
                  <button
                    type="button"
                    onClick={() => onApplyEquipmentUpsell(upsell.kitOption, "pc_only")}
                    className="text-left p-3 rounded-xl bg-white/95 dark:bg-slate-900 border border-black/10 dark:border-slate-800 hover:border-[#0071e3] shadow-xs hover:shadow-md transition-all active:scale-[0.98] flex flex-col justify-between gap-2 cursor-pointer"
                  >
                    <div className="space-y-1">
                      <span className="text-[10px] font-black uppercase text-indigo-600 dark:text-indigo-400 flex items-center gap-1">
                        <Monitor className="w-3.5 h-3.5" />
                        Só o PC Touch
                      </span>
                      <p className="text-xs font-extrabold text-[#1d1d1f] dark:text-white leading-tight">
                        {upsell.pcItem.name}
                      </p>
                      <p className="text-[10px] text-slate-500 dark:text-slate-400 leading-snug">
                        {[upsell.pcItem.osNotice ? "Windows 10 Pro Trial" : null, upsell.pcItem.warrantyInfo ? `Garantia ${upsell.pcItem.warrantyInfo}` : null]
                          .filter(Boolean)
                          .join(" • ") || "Tela Touch Core i7 pronta p/ totem"}. Mantém sua impressora.
                      </p>
                    </div>
                    <div className="pt-2 border-t border-black/5 dark:border-slate-800 flex items-center justify-between gap-2">
                      <span className="text-xs font-black text-emerald-600 dark:text-emerald-400">
                        + {formatBRL(upsell.pcOnlyTotalCents)}
                      </span>
                      <span className="inline-flex items-center gap-1 text-[11px] font-extrabold text-[#0071e3] dark:text-cyan-300">
                        <PlusCircle className="w-3.5 h-3.5" />
                        Adicionar
                      </span>
                    </div>
                  </button>
                )}

                {/* Opção 3: Somente Impressora Térmica 80mm */}
                {onApplyEquipmentUpsell && upsell.printerItem && upsell.printerOnlyTotalCents > 0 && (
                  <button
                    type="button"
                    onClick={() => onApplyEquipmentUpsell(upsell.kitOption, "printer_only")}
                    className="text-left p-3 rounded-xl bg-white/95 dark:bg-slate-900 border border-black/10 dark:border-slate-800 hover:border-[#0071e3] shadow-xs hover:shadow-md transition-all active:scale-[0.98] flex flex-col justify-between gap-2 cursor-pointer"
                  >
                    <div className="space-y-1">
                      <span className="text-[10px] font-black uppercase text-amber-600 dark:text-amber-400 flex items-center gap-1">
                        <Printer className="w-3.5 h-3.5" />
                        Só a Impressora
                      </span>
                      <p className="text-xs font-extrabold text-[#1d1d1f] dark:text-white leading-tight">
                        {upsell.printerItem.name}
                      </p>
                      <p className="text-[10px] text-slate-500 dark:text-slate-400 leading-snug">
                        Impressora térmica 80mm compatível + berço exato. Mantém a furação do seu monitor.
                      </p>
                    </div>
                    <div className="pt-2 border-t border-black/5 dark:border-slate-800 flex items-center justify-between gap-2">
                      <span className="text-xs font-black text-emerald-600 dark:text-emerald-400">
                        + {formatBRL(upsell.printerOnlyTotalCents)}
                      </span>
                      <span className="inline-flex items-center gap-1 text-[11px] font-extrabold text-[#0071e3] dark:text-cyan-300">
                        <PlusCircle className="w-3.5 h-3.5" />
                        Adicionar
                      </span>
                    </div>
                  </button>
                )}

                {/* Opção 4: Personalizado (Itens do Kit, Monitores avulsos & Acessórios pagos > R$ 0) */}
                {onApplyCustomUpsell && hasCustomItems && (
                  <button
                    type="button"
                    onClick={() => setIsCustomUpsellModalOpen(true)}
                    className="text-left p-3 rounded-xl bg-white/95 dark:bg-slate-900 border border-violet-400/50 dark:border-violet-500/40 hover:border-violet-600 shadow-xs hover:shadow-md transition-all active:scale-[0.98] flex flex-col justify-between gap-2 cursor-pointer"
                  >
                    <div className="space-y-1">
                      <div className="flex items-center justify-between gap-1">
                        <span className="text-[10px] font-black uppercase text-violet-600 dark:text-violet-400 flex items-center gap-1">
                          <SlidersHorizontal className="w-3.5 h-3.5" />
                          Personalizado
                        </span>
                        <span className="text-[9px] font-bold px-1.5 py-0.5 rounded bg-violet-500/15 text-violet-700 dark:text-violet-300">
                          Escolha Itens
                        </span>
                      </div>
                      <p className="text-xs font-extrabold text-[#1d1d1f] dark:text-white leading-tight">
                        Acessórios do Kit, Monitores ou Peças Avulsas
                      </p>
                      <p className="text-[10px] text-slate-500 dark:text-slate-400 leading-snug">
                        Monte item a item e receba junto c/ o gabinete (apenas itens com valor real cobrado).
                      </p>
                    </div>
                    <div className="pt-2 border-t border-black/5 dark:border-slate-800 flex items-center justify-between gap-2">
                      <span className="text-xs font-black text-emerald-600 dark:text-emerald-400">
                        {upsell.minCustomItemPriceCents > 0
                          ? `A partir de + ${formatBRL(upsell.minCustomItemPriceCents)}`
                          : "Sob seleção"}
                      </span>
                      <span className="inline-flex items-center gap-1 text-[11px] font-extrabold text-violet-600 dark:text-violet-300">
                        <SlidersHorizontal className="w-3.5 h-3.5" />
                        Personalizar
                      </span>
                    </div>
                  </button>
                )}
              </div>
            </div>
          );
        })()}

        {/* Linha Financeira e Ações Rápidas */}
        <div className="pt-3 border-t border-black/10 dark:border-slate-800 flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
          <div className="space-y-1">
            <div className="flex items-baseline gap-2 flex-wrap">
              <span className="text-xs text-slate-500 font-bold uppercase tracking-wider">
                Total:
              </span>
              <span className="text-2xl font-black text-emerald-600 dark:text-emerald-400">
                {formatBRL(reviewPixTotal)}
              </span>
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 text-[10px] font-extrabold border border-emerald-500/30 whitespace-nowrap">
                <Zap className="w-3 h-3 fill-emerald-500 shrink-0" />
                <span>no PIX à vista</span>
              </span>
            </div>

            <div className="text-xs text-slate-600 dark:text-slate-300 font-medium flex items-start gap-1.5">
              <CreditCard className="w-3.5 h-3.5 text-indigo-500 shrink-0 mt-0.5" />
              <div className="space-y-0.5">
                <div>
                  No cartão em{" "}
                  <strong className="text-slate-800 dark:text-white font-bold">
                    1x de {formatBRL(reviewCardSim.safeCardChargeCents)}
                  </strong>{" "}
                  <span className="text-slate-500 dark:text-slate-400">(sem juros de parcelamento)</span>
                </div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400">
                  Ou parcelado no Mercado Pago: até{" "}
                  <strong className="text-slate-700 dark:text-slate-200 font-bold">
                    10x de ~{formatBRL(reviewCardSim.buyer10xInstallmentCents)}
                  </strong>{" "}
                  (Total ~{formatBRL(reviewCardSim.buyer10xTotalCents)} c/ juros da operadora)
                </div>
              </div>
            </div>

            {isKit && includeAssemblyService && (
              <div className="text-[11px] font-bold text-amber-600 dark:text-amber-400 flex items-center gap-1">
                <Wrench className="w-3 h-3 shrink-0" />
                <span>Serviço de Montagem de Fábrica Incluso: + R$ 999,00 (Totem 100% montado e testado)</span>
              </div>
            )}

            {itemDiscountCents > 0 && (
              <div className="text-[11px] font-bold text-emerald-600 dark:text-emerald-400">
                Cupom ativo: -{formatBRL(itemDiscountCents)} de desconto exclusivo no chassi
              </div>
            )}
          </div>

          <div className="flex items-center gap-2 w-full sm:w-auto pt-1 sm:pt-0">
            <Button
              variant="outline"
              size="md"
              onClick={() => onEditStep(1)}
              className="text-xs font-semibold flex-1 sm:flex-none whitespace-nowrap"
            >
              <Edit3 className="w-3.5 h-3.5 mr-1 shrink-0" />
              Editar
            </Button>
            <Button
              variant="primary"
              size="md"
              onClick={onAddToCart}
              className="text-xs sm:text-sm font-bold shadow-lg shadow-blue-500/25 flex-1 sm:flex-none whitespace-nowrap"
            >
              <ShoppingCart className="w-4 h-4 mr-1.5 shrink-0" />
              Adicionar ao Carrinho
            </Button>
          </div>
        </div>
      </Card>

      {upsellSummary && onApplyCustomUpsell && (
        <CustomUpsellModal
          isOpen={isCustomUpsellModalOpen}
          onClose={() => setIsCustomUpsellModalOpen(false)}
          cabinetName={model.name}
          cabinetBasePixCents={pricing.pixBasePriceCents + pricing.colorAdjustmentCents}
          availableItems={upsellSummary.customSelectableItems}
          initialSelectedIds={
            isCustomUpsell
              ? activeKitItems.filter((i) => (i.priceCents || 0) > 0).map((i) => i.id)
              : []
          }
          cutoutMonitorName={
            isKit ? monitor?.cutoutMonitor?.displayName || null : monitor?.displayName || null
          }
          cutoutPrinterName={printer?.displayName || null}
          cutoutReaderName={useReader && reader ? reader.displayName : null}
          onConfirm={(selectedIds) => {
            onApplyCustomUpsell(
              upsellSummary.kitOption,
              selectedIds,
              upsellSummary.customSelectableItems
            );
          }}
        />
      )}
    </div>
  );
};
