"use client";

import React, { useMemo, useState } from "react";
import {
  Camera,
  Check,
  Flame,
  Minus,
  Monitor,
  Palette,
  Plus,
  Printer,
  QrCode,
  RefreshCw,
  Tag,
  Truck,
  Users,
  Wrench,
  X,
} from "lucide-react";
import { ProductionStageColumnDef, ProductionStageKey } from "@/lib/production/productionStages";
import {
  ProductionCardAssignee,
  ProductionTeamMember,
  computeMemberInitials,
} from "@/lib/production/productionTeam";
import {
  extractColorSwatch,
  handleCabinetImageError,
  resolveCabinetImageUrl,
} from "@/lib/production/cabinetVisuals";

export interface ManualProductionCardPayload {
  customerName: string;
  stageKey: ProductionStageKey;
  insertPosition: "top" | "bottom";
  quantity: number;
  cabinetName: string;
  colorName: string;
  supplyMode: "cabinet_only" | "full_kit" | "kit_no_monitor" | "kit_no_printer";
  monitorName: string;
  printerName: string;
  readerName?: string;
  hasReader: boolean;
  hasCamera: boolean;
  priority: "normal" | "urgent";
  deadlineDate: string;
  shippingName: string;
  city: string;
  state: string;
  customerNotes: string;
  technicalSummary: string;
  odooTags: string[];
  assignedMembers: ProductionCardAssignee[];
  syncToOdoo: boolean;
}

export interface ProductionCreateCardModalProps {
  columns: ProductionStageColumnDef[];
  initialStageKey: ProductionStageKey;
  teamMembers?: ProductionTeamMember[];
  onClose: () => void;
  onCreateCard: (payload: ManualProductionCardPayload) => Promise<void>;
}

const CABINET_OPTIONS = [
  "Gabinete de Piso",
  "Gabinete de Parede",
  "Gabinete de Balcão",
];

const COLOR_OPTIONS = [
  "Branco TX",
  "Preto Fosco",
  "Black & White (Bicolor)",
];

const MONITOR_OPTIONS = [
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

const PRINTER_OPTIONS = [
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

const SHIPPING_OPTIONS = [
  "Transportadora / A Definir",
  "SEDEX (Correios)",
  "PAC (Correios)",
  "Retirada na Fábrica",
];

const QUICK_ODOO_TAGS = [
  "com suporte de apoio",
  "hardware completo",
  "Espaço p/ teclado e mouse",
  "Sem espaço pinpad",
  "POS na lateral",
  "gabinete horizontal",
  "SEM ESPAÇO IMPRESSORA",
];

function defaultDeadlinePlus5BusinessDays(): string {
  const d = new Date();
  let added = 0;
  while (added < 5) {
    d.setDate(d.getDate() + 1);
    const day = d.getDay();
    if (day !== 0 && day !== 6) added++;
  }
  return d.toISOString().slice(0, 10);
}

export function ProductionCreateCardModal({
  columns,
  initialStageKey,
  teamMembers = [],
  onClose,
  onCreateCard,
}: ProductionCreateCardModalProps) {
  const [customerName, setCustomerName] = useState("");
  const [stageKey, setStageKey] = useState<ProductionStageKey>(
    columns.some((c) => c.key === initialStageKey)
      ? initialStageKey
      : columns[0]?.key || "design"
  );
  const [insertPosition, setInsertPosition] = useState<"top" | "bottom">("bottom");
  const [quantity, setQuantity] = useState(1);
  const [cabinetName, setCabinetName] = useState("Gabinete de Piso");
  const [colorName, setColorName] = useState("Branco TX");
  const [supplyMode, setSupplyMode] = useState<
    "cabinet_only" | "full_kit" | "kit_no_monitor" | "kit_no_printer"
  >("cabinet_only");
  const [monitorName, setMonitorName] = useState('Dell P2422H 24"');
  const [printerName, setPrinterName] = useState("Epson TM-T20X");
  const [hasReader, setHasReader] = useState(false);
  const [hasCamera, setHasCamera] = useState(false);
  const [readerCustomDetail, setReaderCustomDetail] = useState("");
  const [priority, setPriority] = useState<"normal" | "urgent">("normal");
  const [deadlineDate, setDeadlineDate] = useState(() => defaultDeadlinePlus5BusinessDays());
  const [shippingName, setShippingName] = useState("Transportadora / A Definir");
  const [city, setCity] = useState("");
  const [stateUf, setStateUf] = useState("");
  const [selectedTags, setSelectedTags] = useState<string[]>([]);
  const [customTagInput, setCustomTagInput] = useState("");
  const [selectedMembers, setSelectedMembers] = useState<ProductionCardAssignee[]>([]);
  const [customerNotes, setCustomerNotes] = useState("");
  const [technicalSummary, setTechnicalSummary] = useState("");
  const [syncToOdoo, setSyncToOdoo] = useState(true);

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState("");

  const previewImgUrl = useMemo(
    () => resolveCabinetImageUrl({ cabinet_name: cabinetName, color_name: colorName }),
    [cabinetName, colorName]
  );
  const colorSwatch = useMemo(() => extractColorSwatch(colorName), [colorName]);

  const toggleTag = (tag: string) => {
    setSelectedTags((prev) =>
      prev.includes(tag) ? prev.filter((t) => t !== tag) : [...prev, tag]
    );
  };

  const handleAddCustomTag = () => {
    const clean = customTagInput.trim();
    if (!clean) return;
    if (!selectedTags.includes(clean)) {
      setSelectedTags((prev) => [...prev, clean]);
    }
    setCustomTagInput("");
  };

  const toggleMember = (m: ProductionTeamMember) => {
    setSelectedMembers((prev) => {
      const exists = prev.some((x) => x.memberId === m.id);
      if (exists) return prev.filter((x) => x.memberId !== m.id);
      return [
        ...prev,
        {
          memberId: m.id,
          name: m.name,
          shortName: m.shortName,
          role: m.role,
          accentHex: m.accentHex,
          assignedAt: new Date().toISOString(),
        },
      ];
    });
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg("");
    if (!customerName.trim()) {
      setErrorMsg("Informe o nome do cliente / identificação do card.");
      return;
    }

    setIsSubmitting(true);
    try {
      await onCreateCard({
        customerName: customerName.trim(),
        stageKey,
        insertPosition,
        quantity,
        cabinetName: cabinetName.trim() || "Gabinete de Piso",
        colorName: colorName.trim() || "Branco TX",
        supplyMode,
        monitorName: monitorName.trim() || "Tela a Confirmar",
        printerName: printerName.trim() || "Sem Impressora",
        readerName: readerCustomDetail.trim() || undefined,
        hasReader,
        hasCamera,
        priority,
        deadlineDate,
        shippingName,
        city: city.trim(),
        state: stateUf.trim().toUpperCase(),
        customerNotes: customerNotes.trim(),
        technicalSummary: technicalSummary.trim(),
        odooTags: selectedTags,
        assignedMembers: selectedMembers,
        syncToOdoo,
      });
      onClose();
    } catch (err: any) {
      setErrorMsg(err?.message || "Não foi possível criar o card.");
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full sm:max-w-3xl max-h-[93vh] overflow-y-auto bg-slate-900 border-t sm:border border-cyan-500/35 rounded-t-[28px] sm:rounded-3xl shadow-2xl p-5 sm:p-6 space-y-4"
      >
        {/* Cabeçalho */}
        <div className="flex items-start justify-between gap-3 border-b border-slate-800 pb-3.5">
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-2xl bg-gradient-to-tr from-cyan-500 to-emerald-500 flex items-center justify-center text-slate-950 shadow-lg shrink-0">
              <Plus className="w-6 h-6" />
            </div>
            <div>
              <h2 className="text-base sm:text-lg font-black text-white leading-tight">
                Criar Novo Card Manual na Lista
              </h2>
              <p className="text-[11px] text-slate-400">
                Cria o card diretamente na coluna escolhida e envia automaticamente para o Odoo 18.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-9 h-9 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 flex items-center justify-center cursor-pointer shrink-0"
            aria-label="Fechar"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4 text-xs">
          {/* Cliente, Lista de Destino, Posição, Quantidade e Urgência */}
          <div className="p-3.5 rounded-2xl bg-slate-950 border border-slate-800 space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-end">
              <div className="sm:col-span-6">
                <label className="block text-[10px] font-black uppercase text-cyan-300 mb-1">
                  Nome do Cliente / Card *
                </label>
                <input
                  type="text"
                  autoFocus
                  required
                  value={customerName}
                  onChange={(e) => setCustomerName(e.target.value)}
                  placeholder="Ex: Padaria Bela Vista - Balcão"
                  className="w-full min-h-[44px] px-3 py-2 rounded-xl bg-slate-900 border border-slate-700 focus:border-cyan-400 text-white font-bold text-sm focus:outline-none"
                />
              </div>

              <div className="sm:col-span-4">
                <label className="block text-[10px] font-black uppercase text-slate-400 mb-1">
                  Lista de Destino
                </label>
                <select
                  value={stageKey}
                  onChange={(e) => setStageKey(e.target.value as ProductionStageKey)}
                  className="w-full min-h-[44px] px-2.5 py-2 rounded-xl bg-slate-900 border border-slate-700 text-white font-bold text-xs cursor-pointer"
                >
                  {columns.map((c) => (
                    <option key={c.key} value={c.key}>
                      {c.title}
                    </option>
                  ))}
                </select>
              </div>

              <div className="sm:col-span-2">
                <label className="block text-[10px] font-black uppercase text-slate-400 mb-1">
                  Posição
                </label>
                <select
                  value={insertPosition}
                  onChange={(e) => setInsertPosition(e.target.value as "top" | "bottom")}
                  className="w-full min-h-[44px] px-2 py-2 rounded-xl bg-slate-900 border border-slate-700 text-white font-bold text-xs cursor-pointer"
                >
                  <option value="bottom">Final</option>
                  <option value="top">Topo (1º)</option>
                </select>
              </div>
            </div>

            <div className="flex items-center justify-between gap-3 flex-wrap pt-1">
              <div className="inline-flex items-center gap-1.5 bg-slate-900 border border-slate-700 rounded-xl p-1">
                <span className="px-2 text-[10px] font-black uppercase text-slate-400">
                  Qtd:
                </span>
                <button
                  type="button"
                  onClick={() => setQuantity((q) => Math.max(1, q - 1))}
                  className="w-8 h-8 rounded-lg bg-slate-800 hover:bg-slate-700 text-white flex items-center justify-center cursor-pointer"
                >
                  <Minus className="w-3.5 h-3.5" />
                </button>
                <input
                  type="number"
                  min={1}
                  max={999}
                  value={quantity}
                  onChange={(e) => setQuantity(Math.max(1, Number(e.target.value) || 1))}
                  className="w-12 text-center bg-transparent text-white font-black text-sm focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => setQuantity((q) => Math.min(999, q + 1))}
                  className="w-8 h-8 rounded-lg bg-slate-800 hover:bg-slate-700 text-white flex items-center justify-center cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                </button>
              </div>

              <div className="flex items-center gap-2 flex-wrap">
                <button
                  type="button"
                  onClick={() =>
                    setPriority((p) => (p === "urgent" ? "normal" : "urgent"))
                  }
                  className={`min-h-[38px] px-3 py-1.5 rounded-xl border font-black text-xs inline-flex items-center gap-1.5 cursor-pointer transition-all active:scale-95 ${
                    priority === "urgent"
                      ? "bg-rose-600/25 border-rose-400 text-rose-200 ring-2 ring-rose-500/30"
                      : "bg-slate-900 border-slate-700 text-slate-300"
                  }`}
                >
                  <Flame className="w-3.5 h-3.5" />
                  <span>{priority === "urgent" ? "Prioridade URGENTE" : "Prioridade Normal"}</span>
                </button>

                <button
                  type="button"
                  onClick={() => setSyncToOdoo((v) => !v)}
                  className={`min-h-[38px] px-3 py-1.5 rounded-xl border font-black text-xs inline-flex items-center gap-1.5 cursor-pointer transition-all active:scale-95 ${
                    syncToOdoo
                      ? "bg-emerald-500/20 border-emerald-400 text-emerald-200"
                      : "bg-slate-900 border-slate-700 text-slate-400"
                  }`}
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  <span>{syncToOdoo ? "Sync Imediato com Odoo ATIVO" : "Criar Só Local"}</span>
                </button>
              </div>
            </div>
          </div>

          {/* Gabinete, Cor, Modo & Preview em Tempo Real */}
          <div className="p-3.5 rounded-2xl bg-slate-950 border border-slate-800 flex flex-col sm:flex-row gap-3.5 items-start">
            <div className="w-20 h-20 rounded-xl bg-white p-1 border border-slate-700 shrink-0 self-center sm:self-start">
              <img
                src={previewImgUrl}
                alt={cabinetName}
                onError={(e) => handleCabinetImageError(e, cabinetName, colorName)}
                className="w-full h-full object-contain"
              />
            </div>

            <div className="flex-1 min-w-0 w-full space-y-2.5">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <div>
                  <span className="text-[10px] font-black uppercase text-cyan-300 flex items-center gap-1 mb-1">
                    <Wrench className="w-3 h-3" /> Modelo do Gabinete
                  </span>
                  <div className="flex flex-wrap gap-1 mb-1.5">
                    {CABINET_OPTIONS.map((opt) => (
                      <button
                        key={opt}
                        type="button"
                        onClick={() => setCabinetName(opt)}
                        className={`px-2 py-1 rounded-lg border text-[11px] font-bold cursor-pointer ${
                          cabinetName.toLowerCase() === opt.toLowerCase()
                            ? "bg-cyan-500/20 border-cyan-400 text-cyan-200"
                            : "bg-slate-900 border-slate-800 text-slate-400 hover:text-white"
                        }`}
                      >
                        {opt.replace("Gabinete de ", "")}
                      </button>
                    ))}
                  </div>
                  <input
                    type="text"
                    value={cabinetName}
                    onChange={(e) => setCabinetName(e.target.value)}
                    placeholder="Modelo do gabinete..."
                    className="w-full min-h-[36px] px-2.5 py-1 rounded-lg bg-slate-900 border border-slate-700 text-white text-xs font-bold"
                  />
                </div>

                <div>
                  <span className="text-[10px] font-black uppercase text-slate-300 flex items-center gap-1 mb-1">
                    <Palette className="w-3 h-3" /> Cor / Acabamento
                  </span>
                  <div className="flex flex-wrap gap-1 mb-1.5">
                    {COLOR_OPTIONS.map((cOpt) => (
                      <button
                        key={cOpt}
                        type="button"
                        onClick={() => setColorName(cOpt)}
                        className={`px-2 py-1 rounded-lg border text-[11px] font-bold cursor-pointer ${
                          colorName.toLowerCase() === cOpt.toLowerCase()
                            ? "bg-white/15 border-white text-white"
                            : "bg-slate-900 border-slate-800 text-slate-400 hover:text-white"
                        }`}
                      >
                        {cOpt.replace(" (Bicolor)", "")}
                      </button>
                    ))}
                  </div>
                  <div className="flex items-center gap-2">
                    <span
                      className="w-5 h-5 rounded-full border border-slate-500 shrink-0"
                      style={
                        colorSwatch.isDual
                          ? {
                              background: `linear-gradient(135deg, ${colorSwatch.primaryHex} 50%, ${colorSwatch.secondaryHex} 50%)`,
                            }
                          : { backgroundColor: colorSwatch.primaryHex }
                      }
                    />
                    <input
                      type="text"
                      value={colorName}
                      onChange={(e) => setColorName(e.target.value)}
                      placeholder="Cor..."
                      className="flex-1 min-h-[36px] px-2.5 py-1 rounded-lg bg-slate-900 border border-slate-700 text-white text-xs font-bold"
                    />
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap gap-1.5 pt-0.5">
                {[
                  { id: "cabinet_only", label: "Só Gabinete CNC" },
                  { id: "full_kit", label: "Kit Completo" },
                  { id: "kit_no_monitor", label: "Kit s/ Monitor" },
                  { id: "kit_no_printer", label: "Kit s/ Impressora" },
                ].map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => setSupplyMode(m.id as any)}
                    className={`px-2.5 py-1 rounded-lg border text-[11px] font-extrabold cursor-pointer ${
                      supplyMode === m.id
                        ? "bg-indigo-500/25 border-indigo-400 text-indigo-100"
                        : "bg-slate-900 border-slate-800 text-slate-400 hover:text-white"
                    }`}
                  >
                    {m.label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Hardware: Monitor, Impressora, Leitor & Câmera */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="p-3 rounded-2xl bg-slate-950 border border-cyan-500/35 space-y-2">
              <span className="text-[10px] font-black uppercase text-cyan-300 flex items-center gap-1">
                <Monitor className="w-3.5 h-3.5" /> Monitor / Tela (Recorte)
              </span>
              <select
                value={MONITOR_OPTIONS.includes(monitorName) ? monitorName : "__custom__"}
                onChange={(e) => {
                  if (e.target.value !== "__custom__") setMonitorName(e.target.value);
                }}
                className="w-full min-h-[38px] px-2.5 py-1.5 rounded-xl bg-slate-900 border border-slate-700 text-cyan-200 font-bold text-xs cursor-pointer"
              >
                <option value="__custom__">Selecionar ou digitar abaixo...</option>
                {MONITOR_OPTIONS.map((m) => (
                  <option key={m} value={m}>
                    {m}
                  </option>
                ))}
              </select>
              <input
                type="text"
                value={monitorName}
                onChange={(e) => setMonitorName(e.target.value)}
                placeholder="Modelo exato do monitor..."
                className="w-full min-h-[38px] px-2.5 py-1.5 rounded-xl bg-slate-900 border border-slate-700 text-white font-extrabold text-xs"
              />
            </div>

            <div className="p-3 rounded-2xl bg-slate-950 border border-emerald-500/35 space-y-2">
              <span className="text-[10px] font-black uppercase text-emerald-300 flex items-center gap-1">
                <Printer className="w-3.5 h-3.5" /> Impressora / Berço CNC
              </span>
              <select
                value={PRINTER_OPTIONS.includes(printerName) ? printerName : "__custom__"}
                onChange={(e) => {
                  if (e.target.value !== "__custom__") setPrinterName(e.target.value);
                }}
                className="w-full min-h-[38px] px-2.5 py-1.5 rounded-xl bg-slate-900 border border-slate-700 text-emerald-200 font-bold text-xs cursor-pointer"
              >
                <option value="__custom__">Selecionar ou digitar abaixo...</option>
                {PRINTER_OPTIONS.map((p) => (
                  <option key={p} value={p}>
                    {p}
                  </option>
                ))}
              </select>
              <input
                type="text"
                value={printerName}
                onChange={(e) => setPrinterName(e.target.value)}
                placeholder="Modelo da impressora..."
                className="w-full min-h-[38px] px-2.5 py-1.5 rounded-xl bg-slate-900 border border-slate-700 text-white font-extrabold text-xs"
              />
            </div>
          </div>

          {/* Acessórios (com: Leitor, com: Câmera) & Etiquetas do Odoo */}
          <div className="p-3.5 rounded-2xl bg-slate-950 border border-slate-800 space-y-2.5">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <span className="text-[10px] font-black uppercase text-indigo-300 flex items-center gap-1">
                <Tag className="w-3.5 h-3.5" /> Acessórios & Etiquetas (sincroniza com Odoo)
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setHasReader((v) => !v)}
                  className={`min-h-[36px] px-3 py-1 rounded-xl border font-black text-xs inline-flex items-center gap-1.5 cursor-pointer transition-all active:scale-95 ${
                    hasReader
                      ? "bg-purple-500/25 border-purple-400 text-purple-100"
                      : "bg-slate-900 border-slate-700 text-slate-400"
                  }`}
                >
                  <QrCode className="w-3.5 h-3.5" />
                  <span>{hasReader ? "✓ com: Leitor" : "com: Leitor"}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setHasCamera((v) => !v)}
                  className={`min-h-[36px] px-3 py-1 rounded-xl border font-black text-xs inline-flex items-center gap-1.5 cursor-pointer transition-all active:scale-95 ${
                    hasCamera
                      ? "bg-fuchsia-500/25 border-fuchsia-400 text-fuchsia-100"
                      : "bg-slate-900 border-slate-700 text-slate-400"
                  }`}
                >
                  <Camera className="w-3.5 h-3.5" />
                  <span>{hasCamera ? "✓ com: Câmera" : "com: Câmera"}</span>
                </button>
              </div>
            </div>

            {(hasReader || hasCamera) && (
              <input
                type="text"
                value={readerCustomDetail}
                onChange={(e) => setReaderCustomDetail(e.target.value)}
                placeholder="Detalhe opcional do leitor/câmera (ex: Leitor Bematech, Logitech Brio 100 embutida)..."
                className="w-full min-h-[36px] px-3 py-1.5 rounded-xl bg-slate-900 border border-slate-700 text-white text-xs"
              />
            )}

            <div className="flex flex-wrap gap-1.5">
              {QUICK_ODOO_TAGS.map((tag) => {
                const active = selectedTags.includes(tag);
                return (
                  <button
                    key={tag}
                    type="button"
                    onClick={() => toggleTag(tag)}
                    className={`px-2 py-1 rounded-lg border text-[11px] font-bold cursor-pointer ${
                      active
                        ? "bg-indigo-500/25 border-indigo-400 text-indigo-100"
                        : "bg-slate-900 border-slate-800 text-slate-400 hover:text-white"
                    }`}
                  >
                    {active ? "✓ " : "+ "}
                    {tag}
                  </button>
                );
              })}
            </div>

            {selectedTags.filter((t) => !QUICK_ODOO_TAGS.includes(t)).length > 0 && (
              <div className="flex flex-wrap gap-1.5">
                {selectedTags
                  .filter((t) => !QUICK_ODOO_TAGS.includes(t))
                  .map((tag) => (
                    <span
                      key={tag}
                      className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-indigo-500/25 border border-indigo-400 text-indigo-100 text-[11px] font-bold"
                    >
                      <span>{tag}</span>
                      <button
                        type="button"
                        onClick={() => toggleTag(tag)}
                        className="hover:text-rose-300 cursor-pointer"
                      >
                        <X className="w-3 h-3" />
                      </button>
                    </span>
                  ))}
              </div>
            )}

            <div className="flex gap-2">
              <input
                type="text"
                value={customTagInput}
                onChange={(e) => setCustomTagInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    handleAddCustomTag();
                  }
                }}
                placeholder="Adicionar outra etiqueta personalizada..."
                className="flex-1 min-h-[36px] px-3 py-1 rounded-xl bg-slate-900 border border-slate-700 text-white text-xs"
              />
              <button
                type="button"
                onClick={handleAddCustomTag}
                className="px-3 py-1 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 font-bold text-xs cursor-pointer"
              >
                + Tag
              </button>
            </div>
          </div>

          {/* Envio, Prazo, Equipe & Notas */}
          <div className="grid grid-cols-1 sm:grid-cols-4 gap-2.5 p-3.5 rounded-2xl bg-slate-950 border border-slate-800">
            <div className="sm:col-span-2">
              <label className="block text-[10px] font-black uppercase text-slate-400 mb-1">
                <Truck className="w-3 h-3 inline mr-1" /> Modalidade de Envio / Coleta
              </label>
              <select
                value={shippingName}
                onChange={(e) => setShippingName(e.target.value)}
                className="w-full min-h-[38px] px-2.5 py-1.5 rounded-xl bg-slate-900 border border-slate-700 text-white font-bold text-xs cursor-pointer"
              >
                {SHIPPING_OPTIONS.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-[10px] font-black uppercase text-slate-400 mb-1">
                Cidade / UF
              </label>
              <div className="flex gap-1.5">
                <input
                  type="text"
                  value={city}
                  onChange={(e) => setCity(e.target.value)}
                  placeholder="Cidade"
                  className="flex-1 min-w-0 min-h-[38px] px-2.5 py-1 rounded-xl bg-slate-900 border border-slate-700 text-white text-xs"
                />
                <input
                  type="text"
                  maxLength={2}
                  value={stateUf}
                  onChange={(e) => setStateUf(e.target.value.toUpperCase())}
                  placeholder="UF"
                  className="w-12 min-h-[38px] px-2 py-1 rounded-xl bg-slate-900 border border-slate-700 text-white text-xs text-center font-bold uppercase"
                />
              </div>
            </div>

            <div>
              <label className="block text-[10px] font-black uppercase text-slate-400 mb-1">
                Data Meta
              </label>
              <input
                type="date"
                value={deadlineDate}
                onChange={(e) => setDeadlineDate(e.target.value)}
                className="w-full min-h-[38px] px-2.5 py-1 rounded-xl bg-slate-900 border border-slate-700 text-white font-mono text-xs"
              />
            </div>

            {teamMembers.filter((m) => m.active !== false).length > 0 && (
              <div className="sm:col-span-4 pt-1">
                <span className="text-[10px] font-black uppercase text-slate-400 flex items-center gap-1 mb-1">
                  <Users className="w-3 h-3" /> Atribuir Membros (opcional)
                </span>
                <div className="flex flex-wrap gap-1.5">
                  {teamMembers
                    .filter((m) => m.active !== false)
                    .map((m) => {
                      const active = selectedMembers.some((x) => x.memberId === m.id);
                      return (
                        <button
                          key={m.id}
                          type="button"
                          onClick={() => toggleMember(m)}
                          className={`px-2.5 py-1 rounded-xl border text-[11px] font-bold inline-flex items-center gap-1.5 cursor-pointer ${
                            active
                              ? "bg-emerald-500/20 border-emerald-400 text-emerald-100"
                              : "bg-slate-900 border-slate-800 text-slate-400 hover:text-white"
                          }`}
                        >
                          <span
                            className="w-4 h-4 rounded-full text-[8px] font-black text-slate-950 inline-flex items-center justify-center"
                            style={{ backgroundColor: m.accentHex || "#06b6d4" }}
                          >
                            {m.shortName || computeMemberInitials(m.name)}
                          </span>
                          <span>{m.name}</span>
                        </button>
                      );
                    })}
                </div>
              </div>
            )}

            <div className="sm:col-span-2">
              <label className="block text-[10px] font-black uppercase text-amber-300 mb-1">
                Observação Crítica para a Bancada
              </label>
              <textarea
                rows={2}
                value={customerNotes}
                onChange={(e) => setCustomerNotes(e.target.value)}
                placeholder="Ex: Frontal especial, recorte lateral POS..."
                className="w-full px-3 py-1.5 rounded-xl bg-slate-900 border border-slate-700 text-white text-xs"
              />
            </div>

            <div className="sm:col-span-2">
              <label className="block text-[10px] font-black uppercase text-slate-400 mb-1">
                Instruções Técnicas Adicionais
              </label>
              <textarea
                rows={2}
                value={technicalSummary}
                onChange={(e) => setTechnicalSummary(e.target.value)}
                placeholder="Detalhes de corte CNC, furação VESA ou elétrica..."
                className="w-full px-3 py-1.5 rounded-xl bg-slate-900 border border-slate-700 text-white text-xs"
              />
            </div>
          </div>

          {errorMsg && (
            <div className="p-3 rounded-xl bg-rose-500/15 border border-rose-500/45 text-rose-200 font-bold text-xs">
              {errorMsg}
            </div>
          )}

          <div className="flex items-center justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={onClose}
              className="min-h-[44px] px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 font-bold text-xs cursor-pointer"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={isSubmitting || !customerName.trim()}
              className="min-h-[44px] px-5 py-2.5 rounded-xl bg-gradient-to-r from-cyan-600 to-emerald-600 hover:from-cyan-500 hover:to-emerald-500 text-white font-black text-xs inline-flex items-center gap-2 cursor-pointer shadow-lg disabled:opacity-50 active:scale-95 transition-transform"
            >
              {isSubmitting ? (
                <>
                  <RefreshCw className="w-4 h-4 animate-spin" />
                  <span>{syncToOdoo ? "Criando e sincronizando no Odoo..." : "Salvando card..."}</span>
                </>
              ) : (
                <>
                  <Check className="w-4 h-4" />
                  <span>
                    {syncToOdoo ? "Criar Card e Sincronizar com Odoo" : "Criar Card na Lista"}
                  </span>
                </>
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
