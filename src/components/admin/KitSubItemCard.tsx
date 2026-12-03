"use client";

import React, { useState, useEffect } from "react";
import {
  Monitor,
  Printer as PrinterIcon,
  QrCode,
  Cpu,
  Cable,
  Package,
  Trash2,
  ExternalLink,
  ChevronUp,
  ChevronDown,
  Copy,
  Check,
  ChevronRight,
  Sparkles,
  Link as LinkIcon,
  HelpCircle,
  Image as ImageIcon,
  PauseCircle,
  PlayCircle,
  AlertTriangle,
  ShieldCheck,
} from "lucide-react";
import { KitSubItem } from "@/types/catalog";
import { formatBRL } from "@/modules/pricing/pricingEngine";

export interface KitSubItemWithUid extends KitSubItem {
  _uid: string;
}

interface KitSubItemCardProps {
  subItem: KitSubItemWithUid;
  index: number;
  totalCount: number;
  onUpdate: (index: number, updates: Partial<KitSubItem>) => void;
  onRemove: (index: number) => void;
  onMoveUp: (index: number) => void;
  onMoveDown: (index: number) => void;
  onDuplicate: (index: number) => void;
}

const CATEGORY_META = {
  monitor: {
    label: "Display Touchscreen",
    shortLabel: "Touchscreen",
    badgeColor: "text-cyan-400 bg-cyan-500/10 border-cyan-500/30",
    accentColor: "cyan",
    icon: Monitor,
  },
  printer: {
    label: "Impressora Térmica",
    shortLabel: "Impressora",
    badgeColor: "text-emerald-400 bg-emerald-500/10 border-emerald-500/30",
    accentColor: "emerald",
    icon: PrinterIcon,
  },
  reader: {
    label: "Leitor 2D / QR Code",
    shortLabel: "Leitor 2D",
    badgeColor: "text-amber-400 bg-amber-500/10 border-amber-500/30",
    accentColor: "amber",
    icon: QrCode,
  },
  pc: {
    label: "Mini PC / Computador",
    shortLabel: "Mini PC",
    badgeColor: "text-purple-400 bg-purple-500/10 border-purple-500/30",
    accentColor: "purple",
    icon: Cpu,
  },
  accessory: {
    label: "Conexões & Elétrica",
    shortLabel: "Acessório",
    badgeColor: "text-indigo-400 bg-indigo-500/10 border-indigo-500/30",
    accentColor: "indigo",
    icon: Cable,
  },
  other: {
    label: "Componente Geral",
    shortLabel: "Geral",
    badgeColor: "text-slate-300 bg-slate-800/80 border-slate-700",
    accentColor: "slate",
    icon: Package,
  },
};

export const KitSubItemCard = React.memo(function KitSubItemCard({
  subItem,
  index,
  totalCount,
  onUpdate,
  onRemove,
  onMoveUp,
  onMoveDown,
  onDuplicate,
}: KitSubItemCardProps) {
  const [isExpanded, setIsExpanded] = useState(true);
  const [imgError, setImgError] = useState(false);
  const [copiedId, setCopiedId] = useState(false);

  // Estado local para o input de preço, permitindo digitação fluida sem cursor pulando
  const [priceInput, setPriceInput] = useState<string>(() => {
    return ((subItem.priceCents || 0) / 100).toFixed(2);
  });

  // Sincroniza o input quando o priceCents for alterado externamente (ex: carregar padrões ou duplicar)
  useEffect(() => {
    const currentParsed = Math.round(parseFloat(priceInput.replace(",", ".") || "0") * 100);
    if (currentParsed !== subItem.priceCents) {
      setPriceInput(((subItem.priceCents || 0) / 100).toFixed(2));
    }
  }, [subItem.priceCents]);

  const catMeta = CATEGORY_META[subItem.category] || CATEGORY_META.other;
  const CatIcon = catMeta.icon;

  // Gerador de ID amigável baseado no nome
  const handleAutoGenerateId = () => {
    const raw = subItem.name || `item-${index + 1}`;
    const slug = raw
      .toLowerCase()
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "");
    onUpdate(index, { id: `kit-${slug}` });
  };

  const handleCopyId = () => {
    if (subItem.id) {
      navigator.clipboard?.writeText(subItem.id);
      setCopiedId(true);
      setTimeout(() => setCopiedId(false), 2000);
    }
  };

  const isPaused = Boolean(subItem.paused);

  const handleTogglePause = () => {
    if (isPaused) {
      onUpdate(index, {
        paused: false,
        selected: true,
      });
    } else {
      onUpdate(index, {
        paused: true,
        selected: false,
        pausedReason: subItem.pausedReason?.trim() || "Temporariamente sem estoque",
      });
    }
  };

  return (
    <div
      className={`relative rounded-2xl border shadow-sm transition-all overflow-hidden group ${
        isPaused
          ? "bg-amber-950/15 border-amber-500/45 hover:border-amber-400/70"
          : "bg-slate-900 border-slate-800 hover:border-indigo-500/40"
      }`}
    >
      {/* Barra de Acentos Superior Sutil */}
      <div
        className={`h-1 w-full bg-gradient-to-r ${
          isPaused
            ? "from-amber-500 via-rose-500 to-transparent"
            : subItem.category === "monitor"
            ? "from-cyan-500 via-indigo-500 to-transparent"
            : subItem.category === "printer"
            ? "from-emerald-500 via-teal-500 to-transparent"
            : subItem.category === "reader"
            ? "from-amber-500 via-orange-500 to-transparent"
            : subItem.category === "pc"
            ? "from-purple-500 via-pink-500 to-transparent"
            : "from-indigo-500 via-cyan-500 to-transparent"
        }`}
      />

      {/* Header do Card Coeso (Light & Dark Mode) */}
      <div className="p-3.5 sm:p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-slate-950 border-b border-slate-800">
        <div className="flex items-center gap-2 sm:gap-2.5 flex-wrap min-w-0">
          {/* Botão de Expandir / Recolher */}
          <button
            type="button"
            onClick={() => setIsExpanded(!isExpanded)}
            className="w-8 h-8 rounded-xl bg-slate-900 hover:bg-slate-800 border border-slate-800 text-slate-400 hover:text-white flex items-center justify-center transition-all shrink-0 cursor-pointer"
            title={isExpanded ? "Recolher detalhes" : "Expandir detalhes"}
          >
            <ChevronRight
              className={`w-4 h-4 transition-transform duration-200 ${
                isExpanded ? "rotate-90 text-indigo-400" : ""
              }`}
            />
          </button>

          {/* Ordem Numérica com Botões de Reordenação */}
          <div className="flex items-center bg-slate-900 border border-slate-800 rounded-xl overflow-hidden p-0.5 shrink-0">
            <span className="px-2 py-0.5 text-xs font-mono font-black text-slate-300">
              #{index + 1}
            </span>
            <div className="flex flex-col border-l border-slate-800">
              <button
                type="button"
                disabled={index === 0}
                onClick={() => onMoveUp(index)}
                className="px-1 py-0.5 hover:bg-slate-800 text-slate-400 hover:text-white disabled:opacity-30 disabled:hover:bg-transparent transition-all cursor-pointer"
                title="Mover para cima"
              >
                <ChevronUp className="w-3 h-3" />
              </button>
              <button
                type="button"
                disabled={index >= totalCount - 1}
                onClick={() => onMoveDown(index)}
                className="px-1 py-0.5 hover:bg-slate-800 text-slate-400 hover:text-white disabled:opacity-30 disabled:hover:bg-transparent transition-all cursor-pointer"
                title="Mover para baixo"
              >
                <ChevronDown className="w-3 h-3" />
              </button>
            </div>
          </div>

          {/* Badge da Categoria */}
          <span
            className={`px-2.5 py-1.5 rounded-xl text-[11px] font-bold border flex items-center gap-1.5 whitespace-nowrap shrink-0 ${catMeta.badgeColor}`}
          >
            <CatIcon className="w-3.5 h-3.5 shrink-0" />
            <span>{catMeta.label}</span>
          </span>

          {/* Título Resumido quando recolhido */}
          {!isExpanded && (
            <span className={`text-xs font-bold truncate max-w-[200px] sm:max-w-xs ${isPaused ? "text-amber-300 line-through opacity-80" : "text-slate-200"}`}>
              {subItem.name || "Componente sem nome"}
            </span>
          )}

          {isPaused && (
            <span className="px-2.5 py-1 rounded-xl text-[10px] font-black uppercase tracking-wider bg-amber-500/15 text-amber-300 border border-amber-500/40 flex items-center gap-1 whitespace-nowrap shrink-0">
              <PauseCircle className="w-3 h-3 shrink-0" />
              <span>PAUSADO</span>
            </span>
          )}
        </div>

        {/* Lado Direito: Pausar/Reativar, Incluso no Kit Base, Preço e Botões */}
        <div className="flex items-center gap-2 flex-wrap sm:justify-end shrink-0">
          {/* Botão Pausar / Reativar Item por Estoque */}
          <button
            type="button"
            onClick={handleTogglePause}
            className={`min-h-[34px] px-2.5 py-1 rounded-xl text-[11px] font-bold border flex items-center gap-1.5 transition-all active:scale-95 cursor-pointer whitespace-nowrap shrink-0 ${
              isPaused
                ? "bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-300 border-emerald-500/35"
                : "bg-amber-500/10 hover:bg-amber-500/20 text-amber-300 border-amber-500/30"
            }`}
            title={
              isPaused
                ? "Reativar item no estoque deste Kit"
                : "Pausar item (sem estoque) sem excluí-lo do cadastro"
            }
          >
            {isPaused ? (
              <>
                <PlayCircle className="w-3.5 h-3.5 shrink-0" />
                <span>Reativar</span>
              </>
            ) : (
              <>
                <PauseCircle className="w-3.5 h-3.5 shrink-0" />
                <span>Pausar</span>
              </>
            )}
          </button>

          {/* Toggle Incluso no Kit Base */}
          <label
            className={`min-h-[34px] flex items-center gap-2 px-2.5 py-1 rounded-xl border text-xs font-semibold transition-all select-none whitespace-nowrap shrink-0 ${
              isPaused
                ? "bg-slate-900 border-slate-800 text-slate-500 opacity-60 cursor-not-allowed"
                : "bg-slate-900 border-slate-800 hover:border-indigo-500/50 cursor-pointer text-slate-300"
            }`}
          >
            <input
              type="checkbox"
              disabled={isPaused}
              checked={!isPaused && Boolean(subItem.selected)}
              onChange={(e) => onUpdate(index, { selected: e.target.checked })}
              className="w-3.5 h-3.5 rounded text-indigo-600 bg-slate-950 border-slate-700 focus:ring-indigo-500 focus:ring-offset-0 disabled:opacity-50 shrink-0"
            />
            <span className="hidden sm:inline">
              {isPaused ? "Indisponível" : subItem.selected ? "Incluso na base" : "Opcional no pedido"}
            </span>
            <span className="sm:hidden">
              {isPaused ? "Pausado" : subItem.selected ? "Incluso" : "Opcional"}
            </span>
          </label>

          {/* Badge de Preço */}
          <span className="min-h-[34px] text-xs font-mono font-black text-emerald-400 bg-emerald-500/10 px-2.5 py-1 rounded-xl border border-emerald-500/25 flex items-center whitespace-nowrap shrink-0">
            {formatBRL(subItem.priceCents || 0)}
          </span>

          {/* Botão Duplicar */}
          <button
            type="button"
            onClick={() => onDuplicate(index)}
            className="w-8 h-8 rounded-xl bg-slate-900 hover:bg-slate-800 text-slate-300 hover:text-white border border-slate-800 flex items-center justify-center transition-all active:scale-95 shrink-0 cursor-pointer"
            title="Duplicar este componente"
          >
            <Copy className="w-3.5 h-3.5" />
          </button>

          {/* Botão Excluir */}
          <button
            type="button"
            onClick={() => onRemove(index)}
            className="w-8 h-8 rounded-xl bg-rose-500/10 hover:bg-rose-500/20 text-rose-400 border border-rose-500/25 flex items-center justify-center transition-all active:scale-95 shrink-0 cursor-pointer"
            title="Remover este componente do kit"
          >
            <Trash2 className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Corpo com Grid de Edição (Exibido quando isExpanded) */}
      {isExpanded && (
        <div className="p-4 sm:p-5 space-y-4">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            {/* Coluna Visual: Imagem / Foto do Componente */}
            <div className="lg:col-span-3 flex flex-col items-center justify-start gap-2.5">
              <div className="w-full aspect-square max-w-[140px] rounded-2xl bg-slate-950 border border-slate-800 p-2 overflow-hidden flex items-center justify-center relative shadow-inner group-hover:border-slate-700 transition-all">
                {subItem.image && !imgError ? (
                  <img
                    src={subItem.image}
                    alt={subItem.name || "Foto do Componente"}
                    className="w-full h-full object-contain transition-transform duration-300 group-hover:scale-105"
                    onError={() => setImgError(true)}
                    onLoad={() => setImgError(false)}
                  />
                ) : (
                  <div className="flex flex-col items-center justify-center text-slate-600 gap-1.5 p-2 text-center">
                    <CatIcon className="w-8 h-8 opacity-40 text-indigo-400" />
                    <span className="text-[10px] font-semibold text-slate-500">
                      {imgError ? "Erro no Link da Imagem" : "Sem foto anexada"}
                    </span>
                  </div>
                )}

                {/* Badge de Categoria Flutuante */}
                <div className="absolute top-2 left-2">
                  <span className="w-6 h-6 rounded-lg bg-slate-900 border border-slate-800 flex items-center justify-center shadow-xs">
                    <CatIcon className="w-3 h-3 text-indigo-400" />
                  </span>
                </div>
              </div>

              <div className="flex flex-col items-center text-center">
                <span className="text-[10px] text-slate-400 font-semibold">
                  Foto Visível no Configurador
                </span>
                <span className="text-[9px] text-slate-500">
                  Resolução recomendada: 800x800 transparente
                </span>
              </div>
            </div>

            {/* Coluna dos Campos de Edição */}
            <div className="lg:col-span-9 space-y-4">
              {/* Linha 1: Nome do Componente e Categoria */}
              <div className="grid grid-cols-1 sm:grid-cols-12 gap-4 items-start">
                <div className="sm:col-span-7 min-w-0">
                  <label className="block text-[11px] font-black text-slate-300 uppercase tracking-wider mb-1.5 min-h-[20px]">
                    Nome do Componente *
                  </label>
                  <input
                    type="text"
                    required
                    value={subItem.name || ""}
                    onChange={(e) => onUpdate(index, { name: e.target.value })}
                    placeholder='Ex: Computador All-in-One Touch 23.8" Core i5'
                    className="w-full px-3.5 py-2.5 bg-slate-950 border border-slate-800 rounded-xl text-white text-xs font-semibold focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500 focus:outline-none transition-all placeholder:text-slate-600"
                  />
                </div>

                <div className="sm:col-span-5 min-w-0">
                  <label className="block text-[11px] font-black text-slate-300 uppercase tracking-wider mb-1.5 min-h-[20px]">
                    Categoria do Equipamento *
                  </label>
                  <select
                    value={subItem.category || "accessory"}
                    onChange={(e) =>
                      onUpdate(index, { category: e.target.value as any })
                    }
                    className="w-full px-3 py-2.5 bg-slate-950 border border-slate-800 rounded-xl text-white text-xs font-semibold focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500 focus:outline-none transition-all cursor-pointer"
                  >
                    <option value="monitor">🖥️ Display Touchscreen / All-in-One</option>
                    <option value="printer">🖨️ Impressora Térmica Homologada</option>
                    <option value="reader">📷 Leitor de Código 2D / QR Code</option>
                    <option value="accessory">⚡ Conexões, Cabos & Filtro de Linha</option>
                    <option value="pc">💻 Mini PC / Computador Industrial</option>
                    <option value="other">📦 Outro Periférico / Acessório</option>
                  </select>
                </div>
              </div>

              {/* Linha 2: Valor Individual (R$) e Identificador Técnico (ID) */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-start">
                {/* Valor Individual */}
                <div className="min-w-0">
                  <div className="flex items-center justify-between gap-2 min-h-[22px] mb-1.5">
                    <label className="text-[11px] font-black text-slate-300 uppercase tracking-wider whitespace-nowrap">
                      Valor Individual (R$) *
                    </label>
                    <span className="text-[11px] text-emerald-400 font-mono font-extrabold whitespace-nowrap shrink-0">
                      {formatBRL(subItem.priceCents || 0)}
                    </span>
                  </div>
                  <div className="flex items-stretch">
                    <span className="px-3 py-2.5 bg-slate-950 border border-r-0 border-slate-800 rounded-l-xl text-xs font-extrabold text-indigo-400 flex items-center select-none shrink-0">
                      R$
                    </span>
                    <input
                      type="text"
                      inputMode="decimal"
                      required
                      value={priceInput}
                      onChange={(e) => {
                        const raw = e.target.value;
                        setPriceInput(raw);
                        const normalized = raw.replace(",", ".");
                        const parsed = parseFloat(normalized);
                        if (!isNaN(parsed) && parsed >= 0) {
                          onUpdate(index, { priceCents: Math.round(parsed * 100) });
                        } else if (raw.trim() === "") {
                          onUpdate(index, { priceCents: 0 });
                        }
                      }}
                      onBlur={() => {
                        const normalized = priceInput.replace(",", ".");
                        const parsed = parseFloat(normalized);
                        if (isNaN(parsed) || parsed < 0) {
                          setPriceInput("0.00");
                          onUpdate(index, { priceCents: 0 });
                        } else {
                          setPriceInput(parsed.toFixed(2));
                          onUpdate(index, { priceCents: Math.round(parsed * 100) });
                        }
                      }}
                      placeholder="0.00"
                      className="flex-1 min-w-0 px-3 py-2.5 bg-slate-950 border border-slate-800 rounded-r-xl text-indigo-300 font-mono font-black text-xs focus:border-indigo-400 focus:ring-1 focus:ring-indigo-400 focus:outline-none transition-all"
                    />
                  </div>
                  <span className="text-[10px] text-slate-500 mt-1 block">
                    Valor somado ao Kit quando este componente está ativo.
                  </span>
                </div>

                {/* Identificador Técnico (ID) */}
                <div className="min-w-0">
                  <div className="flex items-center justify-between gap-2 min-h-[22px] mb-1.5">
                    <label className="text-[11px] font-black text-slate-300 uppercase tracking-wider whitespace-nowrap">
                      ID Técnico *
                    </label>
                    <div className="flex items-center gap-2 shrink-0 whitespace-nowrap">
                      <button
                        type="button"
                        onClick={handleAutoGenerateId}
                        className="text-[10px] text-indigo-400 hover:text-indigo-300 font-bold transition-all whitespace-nowrap cursor-pointer"
                        title="Gerar ID automático a partir do nome"
                      >
                        Auto-Gerar
                      </button>
                      {subItem.id && (
                        <>
                          <span className="text-slate-600">•</span>
                          <button
                            type="button"
                            onClick={handleCopyId}
                            className="text-[10px] text-slate-400 hover:text-slate-200 transition-all flex items-center gap-0.5 whitespace-nowrap cursor-pointer"
                            title="Copiar ID técnico"
                          >
                            {copiedId ? (
                              <Check className="w-3 h-3 text-emerald-400" />
                            ) : (
                              <span>Copiar</span>
                            )}
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                  <input
                    type="text"
                    required
                    value={subItem.id || ""}
                    onChange={(e) => onUpdate(index, { id: e.target.value })}
                    placeholder="Ex: kit-impressora-vt8360"
                    className="w-full px-3.5 py-2.5 bg-slate-950 border border-slate-800 rounded-xl text-white font-mono text-xs focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500 focus:outline-none transition-all placeholder:text-slate-600"
                  />
                  <span className="text-[10px] text-slate-500 mt-1 block">
                    Chave única no payload do pedido e ordem CNC.
                  </span>
                </div>
              </div>

              {/* Linha 3: URL da Imagem */}
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="text-[11px] font-black text-slate-300 uppercase tracking-wider flex items-center gap-1.5">
                    <span>URL da Foto / Imagem do Componente</span>
                  </label>
                  {subItem.image && (
                    <a
                      href={subItem.image}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-[10px] text-indigo-400 hover:text-indigo-300 font-semibold flex items-center gap-1 transition-all"
                    >
                      <span>Abrir Imagem Externa</span>
                      <ExternalLink className="w-2.5 h-2.5" />
                    </a>
                  )}
                </div>
                <div className="relative">
                  <input
                    type="text"
                    value={subItem.image || ""}
                    onChange={(e) => {
                      setImgError(false);
                      onUpdate(index, { image: e.target.value });
                    }}
                    placeholder="https://http2.mlstatic.com/... ou /images/totems/..."
                    className="w-full pl-3.5 pr-8 py-2.5 bg-slate-950 border border-slate-800 rounded-xl text-white font-mono text-xs focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500 focus:outline-none transition-all placeholder:text-slate-600"
                  />
                  {subItem.image && (
                    <button
                      type="button"
                      onClick={() => onUpdate(index, { image: "" })}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-500 hover:text-slate-300 p-0.5 rounded transition-all text-xs"
                      title="Limpar URL"
                    >
                      ×
                    </button>
                  )}
                </div>
              </div>

              {/* Alerta e Motivo da Pausa (quando pausado) */}
              {isPaused && (
                <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/35 space-y-2">
                  <div className="flex items-center justify-between gap-2 text-xs text-amber-300 font-bold">
                    <span className="flex items-center gap-1.5">
                      <AlertTriangle className="w-4 h-4 shrink-0" />
                      Este item está PAUSADO no configurador (não soma no preço nem entra em novos pedidos).
                    </span>
                  </div>
                  <div>
                    <label className="block text-[10px] font-black text-amber-200 uppercase tracking-wider mb-1">
                      Motivo exibido no Catálogo / Configurador
                    </label>
                    <input
                      type="text"
                      value={subItem.pausedReason || ""}
                      onChange={(e) => onUpdate(index, { pausedReason: e.target.value })}
                      placeholder="Ex: PC AIO Aytek 24&quot; temporariamente sem estoque"
                      className="w-full px-3 py-2 bg-slate-950 border border-amber-500/40 rounded-lg text-amber-100 text-xs focus:border-amber-400 focus:outline-none"
                    />
                  </div>
                </div>
              )}

              {/* Linha 4: Avisos Comerciais (SO Trial e Garantia) */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-black text-slate-300 uppercase tracking-wider mb-1">
                    Aviso de Sistema / Licença (Opcional)
                  </label>
                  <input
                    type="text"
                    value={subItem.osNotice || ""}
                    onChange={(e) => onUpdate(index, { osNotice: e.target.value })}
                    placeholder="Ex: Windows 10 Pro Trial (licença de avaliação)"
                    className="w-full px-3.5 py-2 bg-slate-950 border border-slate-800 rounded-xl text-amber-200 text-xs font-medium focus:border-indigo-500 focus:outline-none placeholder:text-slate-600"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-black text-slate-300 uppercase tracking-wider mb-1 flex items-center gap-1">
                    <ShieldCheck className="w-3.5 h-3.5 text-emerald-400" />
                    <span>Garantia do Item (Opcional)</span>
                  </label>
                  <input
                    type="text"
                    value={subItem.warrantyInfo || ""}
                    onChange={(e) => onUpdate(index, { warrantyInfo: e.target.value })}
                    placeholder="Ex: 3 meses"
                    className="w-full px-3.5 py-2 bg-slate-950 border border-slate-800 rounded-xl text-emerald-300 text-xs font-medium focus:border-indigo-500 focus:outline-none placeholder:text-slate-600"
                  />
                </div>
              </div>

              {/* Linha 5: Especificações Técnicas Estruturadas (1 por linha) */}
              <div>
                <label className="block text-[11px] font-black text-slate-300 uppercase tracking-wider mb-1">
                  Tópicos da Ficha Técnica (1 por linha — Opcional)
                </label>
                <textarea
                  rows={2}
                  value={Array.isArray(subItem.specs) ? subItem.specs.join("\n") : ""}
                  onChange={(e) => {
                    const lines = e.target.value
                      .split(/\r?\n/)
                      .map((l) => l.trim())
                      .filter(Boolean);
                    onUpdate(index, { specs: lines });
                  }}
                  placeholder={"Ex:\nTela: 21,5\" Full HD Touch (1920x1080)\nProcessador: Intel Core i7-3610QM\nRAM: 16 GB DDR3 • SSD 128 GB + HD 500 GB"}
                  className="w-full px-3.5 py-2 bg-slate-950 border border-slate-800 rounded-xl text-slate-200 text-xs leading-relaxed focus:border-indigo-500 focus:outline-none resize-y placeholder:text-slate-600"
                />
              </div>

              {/* Linha 6: Descrição Comercial & Técnica */}
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="text-[11px] font-black text-slate-300 uppercase tracking-wider">
                    Descrição Comercial & Especificações Técnicas *
                  </label>
                  <span className="text-[10px] text-slate-500 font-mono">
                    {subItem.description?.length || 0} caracteres
                  </span>
                </div>
                <textarea
                  rows={3}
                  required
                  value={subItem.description || ""}
                  onChange={(e) => onUpdate(index, { description: e.target.value })}
                  placeholder="Descreva as especificações do equipamento apresentadas ao cliente na modal..."
                  className="w-full px-3.5 py-2.5 bg-slate-950 border border-slate-800 rounded-xl text-white text-xs leading-relaxed focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500 focus:outline-none resize-y transition-all placeholder:text-slate-600"
                />
                <span className="text-[10px] text-slate-500 mt-1 block">
                  Aparece no configurador (/monte-seu-totem) quando o cliente clica em &quot;Ver Detalhes do Hardware&quot;.
                </span>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
});
