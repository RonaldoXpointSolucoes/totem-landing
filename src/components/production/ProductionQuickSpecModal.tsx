"use client";

import React, { useEffect, useMemo, useState } from "react";
import {
  Camera,
  Check,
  Monitor,
  Palette,
  Printer,
  RefreshCw,
  Search,
  Sparkles,
  Wrench,
  X,
  ZoomIn,
} from "lucide-react";
import {
  CABINET_MODELS,
  COLOR_OPTIONS,
  HOMOLOGATED_MONITORS,
  HOMOLOGATED_PRINTERS,
} from "@/modules/catalog/catalogData";
import { SanitizedProductionOrder } from "@/lib/production/sanitizeOrderForProduction";
import {
  cleanDisplayLabel,
  extractProductionCardSummary,
  handleCabinetImageError,
  resolveLocalCabinetFallbackImageUrl,
} from "@/lib/production/cabinetVisuals";

export type QuickSpecTab = "cabinet_color" | "monitor" | "printer";

export interface ProductionQuickSpecPatch {
  itemIndex?: number;
  cabinetName?: string;
  colorName?: string;
  monitorName?: string;
  printerName?: string;
}

interface ProductionQuickSpecModalProps {
  order: SanitizedProductionOrder;
  initialTab: QuickSpecTab;
  onClose: () => void;
  onSaveItemSpecs: (orderId: string, patch: ProductionQuickSpecPatch) => Promise<void>;
  onZoomPhoto: (photoUrl: string, title: string) => void;
  onOpenFullOrder: (order: SanitizedProductionOrder) => void;
}

const CABINET_PRESETS = [
  {
    id: "wall",
    label: "Gabinete de Parede",
    shortLabel: "Parede",
    subtitle: "Fixação vertical suspensa",
  },
  {
    id: "countertop",
    label: "Gabinete de Balcão",
    shortLabel: "Balcão",
    subtitle: "Compacto p/ mesa ou balcão",
  },
  {
    id: "floor",
    label: "Gabinete de Piso",
    shortLabel: "Piso",
    subtitle: "Totem com pedestal vertical",
  },
];

const COLOR_PRESETS = [
  {
    id: "white",
    label: "Branco TX",
    matchTokens: ["branco", "white"],
    swatchClass: "bg-slate-50 border-slate-400",
    dual: false,
  },
  {
    id: "black",
    label: "Preto Fosco",
    matchTokens: ["preto", "black"],
    swatchClass: "bg-zinc-900 border-zinc-500",
    dual: false,
  },
  {
    id: "bw",
    label: "Black & White (Bicolor)",
    matchTokens: ["bicolor", "black & white", "blockwhite", "black white"],
    swatchClass: "",
    dual: true,
  },
];

const FACTORY_MONITOR_PRESETS = [
  'Dell P2422H 24"',
  'Aitek 24"',
  'Aitek Sigma 23.8"',
  'Aytek 27"',
  'Grasep Maximus 21,5" Touch',
  'K-Mex 21,5"',
  'Philips 24"',
  'LG MP410 21,5"',
  'Playtix Open Frame 23,6"',
  'TV 32" + Moldura Xintai',
  'UPERFECT 24,5"',
  "Tela a Confirmar",
  "Sem Tela (Gabinete Liso)",
];

const FACTORY_PRINTER_PRESETS = [
  "Epson TM-T20X",
  "Epson TM-T20",
  "Elgin i9",
  "Impressora Laranja (VT-8360)",
  "Tomate MDK-082",
  "Bematech MP-4200",
  "Tectoy Q4",
  "Control iD Print iD",
  "Sem Impressora (Gabinete Liso)",
];

function normalizeCompare(v?: string | null): string {
  return String(v || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();
}

function guessInitialCabinetName(raw?: string | null): string {
  const low = normalizeCompare(raw);
  if (low.includes("balc") || low.includes("mesa")) return "Gabinete de Balcão";
  if (low.includes("parede")) return "Gabinete de Parede";
  if (low.includes("piso") || low.includes("pedestal")) return "Gabinete de Piso";
  return cleanDisplayLabel(raw) || "Gabinete de Piso";
}

function guessInitialColorName(raw?: string | null): string {
  const clean = cleanDisplayLabel(raw);
  const low = normalizeCompare(clean);
  if (!low || low === "cor padrao" || low === "a confirmar") return "Branco TX";
  if (
    low.includes("bicolor") ||
    low.includes("black & white") ||
    low.includes("blackwhite") ||
    low.includes("blockwhite") ||
    (low.includes("preto") && low.includes("branco"))
  ) {
    return "Black & White (Bicolor)";
  }
  if (low.includes("preto") || low.includes("black")) return "Preto Fosco";
  if (low.includes("branco") || low.includes("white")) return "Branco TX";
  return clean;
}

function mergeUniqueLabels(lists: string[][]): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const list of lists) {
    for (const raw of list) {
      const cleaned = cleanDisplayLabel(raw);
      if (!cleaned) continue;
      const key = normalizeCompare(cleaned);
      if (seen.has(key)) continue;
      seen.add(key);
      result.push(cleaned);
    }
  }
  return result;
}

export function ProductionQuickSpecModal({
  order,
  initialTab,
  onClose,
  onSaveItemSpecs,
  onZoomPhoto,
  onOpenFullOrder,
}: ProductionQuickSpecModalProps) {
  const visualSummary = useMemo(() => extractProductionCardSummary(order), [order]);
  const rawItem = order.items?.[0];
  const firstVisual = visualSummary.itemsSummary[0];

  const [activeTab, setActiveTab] = useState<QuickSpecTab>(initialTab);
  const [cabinetName, setCabinetName] = useState<string>(() =>
    guessInitialCabinetName(rawItem?.cabinet_name || firstVisual?.cabinetName)
  );
  const [colorName, setColorName] = useState<string>(() =>
    guessInitialColorName(rawItem?.color_name || firstVisual?.color?.label)
  );
  const [monitorName, setMonitorName] = useState<string>(() => {
    const label = cleanDisplayLabel(firstVisual?.monitorShortLabel || firstVisual?.monitorLabel || rawItem?.monitor_name);
    if (!label || label.toLowerCase() === "não informado") return "Tela a Confirmar";
    return label;
  });
  const [printerName, setPrinterName] = useState<string>(() => {
    const label = cleanDisplayLabel(firstVisual?.printerLabel || rawItem?.printer_name);
    if (!label || label.toLowerCase() === "não informado") return "Sem Impressora (Gabinete Liso)";
    return label;
  });

  const [catalogMonitors, setCatalogMonitors] = useState<string[]>(() =>
    HOMOLOGATED_MONITORS.filter((m) => !m.isKit)
      .map((m) => m.displayName || m.model)
      .filter(Boolean)
  );
  const [catalogPrinters, setCatalogPrinters] = useState<string[]>(() =>
    HOMOLOGATED_PRINTERS.map((p) => p.displayName || p.model).filter(Boolean)
  );
  const [searchTerm, setSearchTerm] = useState("");
  const [isSaving, setIsSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    setActiveTab(initialTab);
    setSearchTerm("");
  }, [initialTab, order.$id]);

  useEffect(() => {
    let cancelled = false;
    fetch("/api/catalog", { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : null))
      .then((json) => {
        if (cancelled || !json?.ok || !json?.data) return;
        const mons = Array.isArray(json.data.monitors)
          ? json.data.monitors
              .filter((m: any) => !m?.isKit && !m?.is_kit)
              .map((m: any) =>
                String(m.displayName || m.display_name || m.name || m.model || "")
              )
              .filter(Boolean)
          : [];
        const prts = Array.isArray(json.data.printers)
          ? json.data.printers
              .map((p: any) =>
                String(p.displayName || p.display_name || p.name || p.model || "")
              )
              .filter(Boolean)
          : [];
        if (mons.length > 0) setCatalogMonitors(mons);
        if (prts.length > 0) setCatalogPrinters(prts);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  const allMonitors = useMemo(
    () =>
      mergeUniqueLabels([
        FACTORY_MONITOR_PRESETS,
        catalogMonitors,
        HOMOLOGATED_MONITORS.filter((m) => !m.isKit).map(
          (m) => m.displayName || m.model
        ),
      ]),
    [catalogMonitors]
  );

  const allPrinters = useMemo(
    () =>
      mergeUniqueLabels([
        FACTORY_PRINTER_PRESETS,
        catalogPrinters,
        HOMOLOGATED_PRINTERS.map((p) => p.displayName || p.model),
      ]),
    [catalogPrinters]
  );

  const filteredMonitors = useMemo(() => {
    const q = normalizeCompare(searchTerm);
    if (!q) return allMonitors;
    return allMonitors.filter((m) => normalizeCompare(m).includes(q));
  }, [allMonitors, searchTerm]);

  const filteredPrinters = useMemo(() => {
    const q = normalizeCompare(searchTerm);
    if (!q) return allPrinters;
    return allPrinters.filter((p) => normalizeCompare(p).includes(q));
  }, [allPrinters, searchTerm]);

  const livePhotoUrl = useMemo(
    () => resolveLocalCabinetFallbackImageUrl(cabinetName, colorName),
    [cabinetName, colorName]
  );

  const handleConfirmSave = async () => {
    setIsSaving(true);
    setErrorMsg(null);
    try {
      await onSaveItemSpecs(order.$id, {
        itemIndex: 0,
        cabinetName: cabinetName.trim() || "Gabinete Padrão",
        colorName: colorName.trim() || "Branco TX",
        monitorName: monitorName.trim() || "Tela a Confirmar",
        printerName: printerName.trim() || "Sem Impressora",
      });
      onClose();
    } catch (err: any) {
      setErrorMsg(err?.message || "Erro ao salvar especificação no card.");
    } finally {
      setIsSaving(false);
    }
  };

  const tabButtonClass = (tab: QuickSpecTab) =>
    `flex-1 min-h-[38px] px-3 py-2 rounded-xl text-xs font-black border inline-flex items-center justify-center gap-1.5 cursor-pointer transition-all ${
      activeTab === tab
        ? "bg-cyan-600 text-white border-cyan-400 shadow-md"
        : "bg-slate-950 text-slate-300 border-slate-800 hover:border-slate-600 hover:text-white"
    }`;

  return (
    <div
      className="fixed inset-0 z-[85] bg-black/80 backdrop-blur-md flex items-center justify-center p-3 sm:p-4"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-xl bg-slate-900 border border-slate-700 rounded-3xl shadow-2xl overflow-hidden flex flex-col max-h-[92vh]"
      >
        {/* Cabeçalho */}
        <div className="px-4 py-3.5 sm:px-5 border-b border-slate-800 flex items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="px-2 py-0.5 rounded-md bg-cyan-500/20 border border-cyan-500/40 text-cyan-300 text-[10px] font-black uppercase tracking-wider">
                Edição Rápida CNC
              </span>
              <span className="text-[11px] font-mono text-slate-400">
                #{order.order_number}
              </span>
            </div>
            <h3 className="font-black text-white text-sm sm:text-base truncate mt-0.5">
              {order.customer_name}
            </h3>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="w-9 h-9 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white flex items-center justify-center cursor-pointer shrink-0"
            aria-label="Fechar edição rápida"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Navegação de Abas */}
        <div className="px-4 pt-3 pb-2 border-b border-slate-800/80 grid grid-cols-3 gap-1.5">
          <button
            type="button"
            onClick={() => {
              setActiveTab("cabinet_color");
              setSearchTerm("");
            }}
            className={tabButtonClass("cabinet_color")}
          >
            <Camera className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate">Foto / Cor</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setActiveTab("monitor");
              setSearchTerm("");
            }}
            className={tabButtonClass("monitor")}
          >
            <Monitor className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate">Tela / Monitor</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setActiveTab("printer");
              setSearchTerm("");
            }}
            className={tabButtonClass("printer")}
          >
            <Printer className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate">Impressora</span>
          </button>
        </div>

        {/* Corpo com Scroll */}
        <div className="p-4 sm:p-5 overflow-y-auto space-y-4 flex-1">
          {errorMsg && (
            <div className="p-2.5 rounded-xl bg-rose-500/20 border border-rose-500/45 text-rose-200 text-xs font-bold">
              {errorMsg}
            </div>
          )}

          {/* ABA 1: FOTO / GABINETE / COR */}
          {activeTab === "cabinet_color" && (
            <div className="space-y-4">
              {/* Preview em Tempo Real + Botão Ampliar Foto */}
              <div className="flex items-center gap-4 p-3 rounded-2xl bg-slate-950 border border-slate-800">
                <div className="w-24 h-24 rounded-xl bg-white border border-slate-700 p-1.5 flex items-center justify-center shrink-0">
                  <img
                    src={livePhotoUrl}
                    alt={`${cabinetName} ${colorName}`}
                    onError={(e) => handleCabinetImageError(e, cabinetName, colorName)}
                    className="w-full h-full object-contain"
                  />
                </div>
                <div className="min-w-0 flex-1 space-y-1.5">
                  <div className="text-[11px] font-black uppercase text-cyan-300">
                    Pré-visualização Real no Card
                  </div>
                  <div className="text-sm font-black text-white truncate">
                    {cabinetName}
                  </div>
                  <div className="text-xs font-bold text-slate-300 truncate">
                    Acabamento: {colorName}
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      onZoomPhoto(livePhotoUrl, `${cabinetName} — ${colorName}`)
                    }
                    className="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 text-[11px] font-extrabold inline-flex items-center gap-1 cursor-pointer"
                  >
                    <ZoomIn className="w-3.5 h-3.5 text-cyan-400" />
                    <span>Ampliar Foto</span>
                  </button>
                </div>
              </div>

              {/* Seleção do Modelo do Gabinete (com miniatura real) */}
              <div className="space-y-2">
                <label className="text-[11px] font-black uppercase tracking-wide text-slate-300 block">
                  1. Selecione o Modelo do Gabinete (Foto)
                </label>
                <div className="grid grid-cols-3 gap-2">
                  {CABINET_PRESETS.map((cab) => {
                    const isSelected =
                      normalizeCompare(cabinetName).includes(normalizeCompare(cab.shortLabel)) ||
                      (cab.id === "floor" &&
                        normalizeCompare(cabinetName).includes("pedestal"));
                    const thumbUrl = resolveLocalCabinetFallbackImageUrl(cab.label, colorName);
                    return (
                      <button
                        key={cab.id}
                        type="button"
                        onClick={() => setCabinetName(cab.label)}
                        className={`p-2 rounded-2xl border-2 text-center flex flex-col items-center gap-1.5 cursor-pointer transition-all ${
                          isSelected
                            ? "border-cyan-400 bg-cyan-500/15 shadow-md"
                            : "border-slate-800 bg-slate-950 hover:border-slate-600"
                        }`}
                      >
                        <div className="w-14 h-14 rounded-xl bg-white p-1 flex items-center justify-center">
                          <img
                            src={thumbUrl}
                            alt={cab.label}
                            className="w-full h-full object-contain"
                          />
                        </div>
                        <span className="text-xs font-black text-white leading-tight">
                          {cab.shortLabel}
                        </span>
                        <span className="text-[9px] text-slate-400 leading-tight line-clamp-1">
                          {cab.subtitle}
                        </span>
                      </button>
                    );
                  })}
                </div>
                {/* fallback options from CABINET_MODELS if custom name */}
                {CABINET_MODELS.length > 3 && (
                  <div className="flex flex-wrap gap-1.5 pt-1">
                    {CABINET_MODELS.map((cm) => (
                      <button
                        key={cm.id}
                        type="button"
                        onClick={() => setCabinetName(cm.name)}
                        className="px-2 py-0.5 rounded-lg bg-slate-950 border border-slate-800 hover:border-cyan-500/50 text-[10px] font-bold text-slate-300 cursor-pointer"
                      >
                        {cm.name}
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {/* Seleção da Cor / Padrão Visual */}
              <div className="space-y-2">
                <label className="text-[11px] font-black uppercase tracking-wide text-slate-300 flex items-center gap-1.5">
                  <Palette className="w-3.5 h-3.5 text-cyan-400" />
                  <span>2. Cor do Gabinete (Muda a Foto Real)</span>
                </label>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  {COLOR_PRESETS.map((cp) => {
                    const low = normalizeCompare(colorName);
                    const isSelected =
                      cp.id === "bw"
                        ? low.includes("bicolor") ||
                          low.includes("black & white") ||
                          low.includes("blackwhite") ||
                          low.includes("blockwhite")
                        : cp.id === "black"
                        ? (low.includes("preto") || low.includes("black")) &&
                          !low.includes("bicolor") &&
                          !low.includes("white")
                        : (low.includes("branco") || low.includes("white")) &&
                          !low.includes("bicolor") &&
                          !low.includes("black");
                    return (
                      <button
                        key={cp.id}
                        type="button"
                        onClick={() => setColorName(cp.label)}
                        className={`min-h-[42px] px-3 py-2 rounded-xl border-2 flex items-center gap-2 cursor-pointer transition-all ${
                          isSelected
                            ? "border-cyan-400 bg-cyan-500/15"
                            : "border-slate-800 bg-slate-950 hover:border-slate-600"
                        }`}
                      >
                        {cp.dual ? (
                          <span className="w-5 h-5 rounded-full border border-slate-400 overflow-hidden grid grid-cols-2 shrink-0">
                            <span className="bg-zinc-900" />
                            <span className="bg-slate-50" />
                          </span>
                        ) : (
                          <span
                            className={`w-5 h-5 rounded-full border shrink-0 ${cp.swatchClass}`}
                          />
                        )}
                        <span className="text-xs font-black text-white truncate">
                          {cp.label}
                        </span>
                      </button>
                    );
                  })}
                </div>

                {/* Demais cores do catálogo ou cor customizada */}
                <div className="pt-1 flex items-center gap-2 flex-wrap">
                  {COLOR_OPTIONS.filter(
                    (c) =>
                      !normalizeCompare(c.name).includes("branco") &&
                      !normalizeCompare(c.name).includes("preto") &&
                      !normalizeCompare(c.name).includes("bicolor")
                  ).map((c) => (
                    <button
                      key={c.id}
                      type="button"
                      onClick={() => setColorName(cleanDisplayLabel(c.name))}
                      className="px-2.5 py-1 rounded-lg bg-slate-950 border border-slate-800 hover:border-cyan-500/50 text-[11px] font-bold text-slate-300 cursor-pointer"
                    >
                      {cleanDisplayLabel(c.name)}
                    </button>
                  ))}
                  <input
                    type="text"
                    value={colorName}
                    onChange={(e) => setColorName(e.target.value)}
                    placeholder="Ou digite outra cor especial..."
                    className="w-full min-h-[38px] px-3 py-1.5 bg-slate-950 border border-slate-800 rounded-xl text-xs font-bold text-white placeholder-slate-500 focus:outline-none focus:border-cyan-500"
                  />
                </div>
              </div>
            </div>
          )}

          {/* ABA 2: MONITOR / TELA */}
          {activeTab === "monitor" && (
            <div className="space-y-3">
              <div className="p-3 rounded-2xl bg-cyan-500/10 border border-cyan-500/35 flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <span className="text-[10px] font-black uppercase text-cyan-300 block">
                    Monitor / Tela Selecionado:
                  </span>
                  <span className="text-sm font-black text-white break-words">
                    {monitorName || "Nenhum definido"}
                  </span>
                </div>
                <Monitor className="w-5 h-5 text-cyan-400 shrink-0" />
              </div>

              <div className="relative">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  placeholder="Filtrar modelo (Dell, Aitek, Grasep, K-Mex, LG...)"
                  className="w-full min-h-[38px] pl-9 pr-3 py-1.5 bg-slate-950 border border-slate-800 rounded-xl text-xs font-semibold text-white placeholder-slate-500 focus:outline-none focus:border-cyan-500"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 max-h-56 overflow-y-auto pr-1">
                {filteredMonitors.map((m) => {
                  const selected = normalizeCompare(monitorName) === normalizeCompare(m);
                  return (
                    <button
                      key={m}
                      type="button"
                      onClick={() => setMonitorName(m)}
                      className={`min-h-[40px] px-3 py-2 rounded-xl border text-left text-xs font-extrabold flex items-center justify-between gap-2 cursor-pointer transition-all ${
                        selected
                          ? "bg-cyan-600 text-white border-cyan-400 shadow"
                          : "bg-slate-950 text-slate-200 border-slate-800 hover:border-cyan-500/50"
                      }`}
                    >
                      <span className="truncate">{m}</span>
                      {selected && <Check className="w-3.5 h-3.5 shrink-0" />}
                    </button>
                  );
                })}
              </div>

              <div className="space-y-1 pt-1">
                <label className="text-[11px] font-black uppercase text-slate-400 block">
                  Ou digite manualmente o modelo exato da tela / corte:
                </label>
                <input
                  type="text"
                  value={monitorName}
                  onChange={(e) => setMonitorName(e.target.value)}
                  placeholder='Ex: Dell 24", AOC 22", Sem Tela...'
                  className="w-full min-h-[40px] px-3 py-2 bg-slate-950 border border-slate-700 rounded-xl text-xs font-bold text-white placeholder-slate-500 focus:outline-none focus:border-cyan-500"
                />
              </div>
            </div>
          )}

          {/* ABA 3: IMPRESSORA */}
          {activeTab === "printer" && (
            <div className="space-y-3">
              <div className="p-3 rounded-2xl bg-emerald-500/10 border border-emerald-500/35 flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <span className="text-[10px] font-black uppercase text-emerald-300 block">
                    Impressora Selecionada:
                  </span>
                  <span className="text-sm font-black text-white break-words">
                    {printerName || "Sem Impressora"}
                  </span>
                </div>
                <Printer className="w-5 h-5 text-emerald-400 shrink-0" />
              </div>

              <div className="relative">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  placeholder="Filtrar impressora (Epson T20X, Elgin i9, Tomate, Laranja...)"
                  className="w-full min-h-[38px] pl-9 pr-3 py-1.5 bg-slate-950 border border-slate-800 rounded-xl text-xs font-semibold text-white placeholder-slate-500 focus:outline-none focus:border-emerald-500"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 max-h-56 overflow-y-auto pr-1">
                {filteredPrinters.map((p) => {
                  const selected = normalizeCompare(printerName) === normalizeCompare(p);
                  return (
                    <button
                      key={p}
                      type="button"
                      onClick={() => setPrinterName(p)}
                      className={`min-h-[40px] px-3 py-2 rounded-xl border text-left text-xs font-extrabold flex items-center justify-between gap-2 cursor-pointer transition-all ${
                        selected
                          ? "bg-emerald-600 text-white border-emerald-400 shadow"
                          : "bg-slate-950 text-slate-200 border-slate-800 hover:border-emerald-500/50"
                      }`}
                    >
                      <span className="truncate">{p}</span>
                      {selected && <Check className="w-3.5 h-3.5 shrink-0" />}
                    </button>
                  );
                })}
              </div>

              <div className="space-y-1 pt-1">
                <label className="text-[11px] font-black uppercase text-slate-400 block">
                  Ou digite manualmente o modelo da impressora:
                </label>
                <input
                  type="text"
                  value={printerName}
                  onChange={(e) => setPrinterName(e.target.value)}
                  placeholder="Ex: Epson TM-T20X, Elgin i9, Sem Impressora..."
                  className="w-full min-h-[40px] px-3 py-2 bg-slate-950 border border-slate-700 rounded-xl text-xs font-bold text-white placeholder-slate-500 focus:outline-none focus:border-emerald-500"
                />
              </div>
            </div>
          )}
        </div>

        {/* Rodapé */}
        <div className="px-4 py-3 sm:px-5 border-t border-slate-800 bg-slate-950/70 flex items-center justify-between gap-2 flex-wrap">
          <button
            type="button"
            onClick={() => {
              onClose();
              onOpenFullOrder(order);
            }}
            className="min-h-[40px] px-3 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Wrench className="w-3.5 h-3.5 text-cyan-400" />
            <span>Ficha Completa (O.S.)</span>
          </button>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="min-h-[40px] px-3.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-bold cursor-pointer"
            >
              Cancelar
            </button>
            <button
              type="button"
              disabled={isSaving}
              onClick={handleConfirmSave}
              className="min-h-[40px] px-4 py-2 rounded-xl bg-gradient-to-r from-cyan-600 to-emerald-600 hover:from-cyan-500 hover:to-emerald-500 text-white border border-cyan-400/50 text-xs font-black inline-flex items-center gap-1.5 cursor-pointer shadow-lg disabled:opacity-60"
            >
              {isSaving ? (
                <RefreshCw className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Sparkles className="w-3.5 h-3.5" />
              )}
              <span>{isSaving ? "Salvando..." : "Salvar no Card"}</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
