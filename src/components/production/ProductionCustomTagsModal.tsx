"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import { Check, Pencil, Plus, RefreshCw, Sparkles, Tag, Trash2, X } from "lucide-react";
import { SanitizedProductionOrder } from "@/lib/production/sanitizeOrderForProduction";
import { extractProductionCardSummary } from "@/lib/production/cabinetVisuals";
import {
  CUSTOM_TAG_ICON_OPTIONS,
  CUSTOM_TAG_TONE_OPTIONS,
  PRODUCTION_CUSTOM_TAG_PRESETS,
  ProductionCardCustomTag,
  ProductionCustomTagIconKey,
  ProductionCustomTagTone,
  createCustomTagItem,
  inferCustomTagDefaults,
  normalizeProductionCustomTags,
  resolveCustomTagToneStyle,
} from "@/lib/production/customTags";
import { ProductionCustomTagIcon } from "./ProductionCustomTagIcon";

interface ProductionCustomTagsModalProps {
  order: SanitizedProductionOrder;
  focusTagId?: string | null;
  onClose: () => void;
  onSaveCustomTags: (
    orderId: string,
    customTags: ProductionCardCustomTag[]
  ) => Promise<void>;
}

export function ProductionCustomTagsModal({
  order,
  focusTagId = null,
  onClose,
  onSaveCustomTags,
}: ProductionCustomTagsModalProps) {
  const summary = useMemo(() => extractProductionCardSummary(order), [order]);
  const initialTags = useMemo(
    () => normalizeProductionCustomTags(summary.customTags),
    [summary.customTags]
  );

  const [tags, setTags] = useState<ProductionCardCustomTag[]>(initialTags);
  const [editingTagId, setEditingTagId] = useState<string | null>(focusTagId);
  const [draftLabel, setDraftLabel] = useState<string>("");
  const [selectedIcon, setSelectedIcon] = useState<ProductionCustomTagIconKey>("tag");
  const [selectedTone, setSelectedTone] = useState<ProductionCustomTagTone>("cyan");
  const [manualAppearancePicked, setManualAppearancePicked] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [realtimeNotice, setRealtimeNotice] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    setTags(initialTags);
  }, [initialTags]);

  useEffect(() => {
    if (!focusTagId) {
      setEditingTagId(null);
      setDraftLabel("");
      setManualAppearancePicked(false);
      return;
    }
    const found = initialTags.find((t) => t.id === focusTagId);
    if (found) {
      setEditingTagId(found.id);
      setDraftLabel(found.label);
      setSelectedIcon(found.iconKey);
      setSelectedTone(found.tone);
      setManualAppearancePicked(true);
    }
  }, [focusTagId, initialTags]);

  useEffect(() => {
    const t = setTimeout(() => inputRef.current?.focus(), 60);
    return () => clearTimeout(t);
  }, [order.$id]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  const effectiveInferred = useMemo(
    () => inferCustomTagDefaults(draftLabel),
    [draftLabel]
  );
  const previewIcon: ProductionCustomTagIconKey = manualAppearancePicked
    ? selectedIcon
    : effectiveInferred.iconKey;
  const previewTone: ProductionCustomTagTone = manualAppearancePicked
    ? selectedTone
    : effectiveInferred.tone;

  const commitTagsRealtime = async (
    nextTags: ProductionCardCustomTag[],
    feedbackText: string
  ) => {
    const prevSnapshot = tags;
    setTags(nextTags);
    setErrorMsg(null);
    setIsSaving(true);
    try {
      await onSaveCustomTags(order.$id, nextTags);
      setRealtimeNotice(feedbackText);
    } catch (err: any) {
      setTags(prevSnapshot);
      setErrorMsg(err?.message || "Não foi possível salvar a etiqueta no card.");
    } finally {
      setIsSaving(false);
    }
  };

  const handleSubmitTag = async () => {
    const clean = draftLabel.replace(/\s+/g, " ").trim().slice(0, 44);
    if (!clean) {
      setErrorMsg("Digite o texto da etiqueta antes de adicionar.");
      inputRef.current?.focus();
      return;
    }

    if (editingTagId) {
      const updated = normalizeProductionCustomTags(
        tags.map((t) =>
          t.id === editingTagId
            ? {
                ...t,
                label: clean,
                iconKey: previewIcon,
                tone: previewTone,
              }
            : t
        )
      );
      setEditingTagId(null);
      setDraftLabel("");
      setManualAppearancePicked(false);
      await commitTagsRealtime(
        updated,
        `Etiqueta "${clean}" atualizada ao vivo em todas as telas!`
      );
      inputRef.current?.focus();
      return;
    }

    const dup = tags.find(
      (t) => t.label.toLowerCase() === clean.toLowerCase()
    );
    if (dup) {
      setErrorMsg(`A etiqueta "${dup.label}" já existe neste card.`);
      return;
    }

    const newItem = createCustomTagItem({
      label: clean,
      iconKey: previewIcon,
      tone: previewTone,
    });
    if (!newItem) return;

    const next = normalizeProductionCustomTags([...tags, newItem]);
    setDraftLabel("");
    setManualAppearancePicked(false);
    await commitTagsRealtime(
      next,
      `Etiqueta "${newItem.label}" adicionada e sincronizada ao vivo!`
    );
    inputRef.current?.focus();
  };

  const handleTogglePreset = async (preset: {
    label: string;
    iconKey: ProductionCustomTagIconKey;
    tone: ProductionCustomTagTone;
  }) => {
    const existing = tags.find(
      (t) => t.label.toLowerCase() === preset.label.toLowerCase()
    );
    if (existing) {
      const next = tags.filter((t) => t.id !== existing.id);
      if (editingTagId === existing.id) {
        setEditingTagId(null);
        setDraftLabel("");
        setManualAppearancePicked(false);
      }
      await commitTagsRealtime(
        next,
        `Etiqueta "${existing.label}" removida ao vivo.`
      );
      return;
    }

    const created = createCustomTagItem(preset);
    if (!created) return;
    const next = normalizeProductionCustomTags([...tags, created]);
    await commitTagsRealtime(
      next,
      `Etiqueta "${created.label}" adicionada em tempo real!`
    );
  };

  const handleRemoveTag = async (tag: ProductionCardCustomTag) => {
    const next = tags.filter((t) => t.id !== tag.id);
    if (editingTagId === tag.id) {
      setEditingTagId(null);
      setDraftLabel("");
      setManualAppearancePicked(false);
    }
    await commitTagsRealtime(next, `Etiqueta "${tag.label}" removida ao vivo.`);
  };

  const startEditTag = (tag: ProductionCardCustomTag) => {
    setEditingTagId(tag.id);
    setDraftLabel(tag.label);
    setSelectedIcon(tag.iconKey);
    setSelectedTone(tag.tone);
    setManualAppearancePicked(true);
    setErrorMsg(null);
    setTimeout(() => inputRef.current?.focus(), 30);
  };

  const cancelEditMode = () => {
    setEditingTagId(null);
    setDraftLabel("");
    setManualAppearancePicked(false);
    setErrorMsg(null);
    inputRef.current?.focus();
  };

  const previewToneStyle = resolveCustomTagToneStyle(previewTone);

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-[105] bg-slate-950/80 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full sm:max-w-lg max-h-[92dvh] flex flex-col bg-slate-900 border border-cyan-500/40 rounded-t-[28px] sm:rounded-3xl shadow-2xl overflow-hidden animate-in fade-in slide-in-from-bottom-4 sm:zoom-in-95 duration-200"
      >
        {/* Cabeçalho */}
        <div className="px-4 sm:px-5 py-3.5 border-b border-slate-800 bg-slate-950/85 flex items-center justify-between gap-2 shrink-0">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <span className="w-7 h-7 rounded-xl bg-cyan-500/20 border border-cyan-400/40 text-cyan-300 flex items-center justify-center shrink-0">
                <Tag className="w-3.5 h-3.5" />
              </span>
              <h3 className="text-sm sm:text-base font-black text-white truncate">
                {editingTagId ? "Editar Etiqueta do Card" : "Etiquetas & Detalhes do Card"}
              </h3>
            </div>
            <p className="text-[11px] font-bold text-slate-400 truncate mt-0.5 pl-9">
              {order.customer_name} • Atualiza ao vivo em todas as telas
            </p>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar janela de etiquetas"
            className="w-9 h-9 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-300 hover:text-white flex items-center justify-center cursor-pointer active:scale-95 shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Corpo rolável */}
        <div className="flex-1 overflow-y-auto px-4 sm:px-5 py-4 space-y-4">
          {realtimeNotice && (
            <div className="px-3 py-2 rounded-xl bg-emerald-500/15 border border-emerald-500/45 text-emerald-200 text-[11px] font-extrabold flex items-center gap-2">
              <Check className="w-3.5 h-3.5 shrink-0" />
              <span>⚡ {realtimeNotice}</span>
            </div>
          )}

          {errorMsg && (
            <div className="px-3 py-2 rounded-xl bg-rose-500/15 border border-rose-500/45 text-rose-200 text-[11px] font-extrabold">
              {errorMsg}
            </div>
          )}

          {/* Nova etiqueta / edição */}
          <div className="space-y-2.5 p-3.5 rounded-2xl bg-slate-950/70 border border-slate-800">
            <div className="flex items-center justify-between gap-2">
              <label
                htmlFor="custom-tag-label-input"
                className="text-[11px] font-black uppercase tracking-wide text-slate-300"
              >
                {editingTagId ? "Editar texto da etiqueta" : "1. Escreva a nova etiqueta"}
              </label>

              {draftLabel.trim() && (
                <span
                  className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md border text-[11px] font-black shadow-xs ${previewToneStyle.pillClass}`}
                >
                  <ProductionCustomTagIcon iconKey={previewIcon} className="w-3 h-3 shrink-0" />
                  <span className="truncate max-w-[160px]">{draftLabel.trim()}</span>
                </span>
              )}
            </div>

            <div className="flex items-center gap-2">
              <input
                ref={inputRef}
                id="custom-tag-label-input"
                type="text"
                value={draftLabel}
                maxLength={44}
                onChange={(e) => {
                  setDraftLabel(e.target.value);
                  if (errorMsg) setErrorMsg(null);
                }}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    void handleSubmitTag();
                  }
                }}
                placeholder="Ex: Leitor 2D, Cabo 3m, POS lateral, Frontal especial..."
                className="flex-1 min-w-0 min-h-[42px] px-3 py-2 rounded-xl bg-slate-900 border border-slate-700 focus:border-cyan-400 focus:outline-none text-white font-bold text-xs"
              />
              <button
                type="button"
                disabled={isSaving || !draftLabel.trim()}
                onClick={() => void handleSubmitTag()}
                className="min-h-[42px] px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-45 text-white border border-emerald-700 font-black text-xs inline-flex items-center gap-1.5 cursor-pointer active:scale-95 shadow shrink-0"
              >
                {isSaving ? (
                  <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                ) : editingTagId ? (
                  <Check className="w-3.5 h-3.5" />
                ) : (
                  <Plus className="w-3.5 h-3.5" />
                )}
                <span>{editingTagId ? "Salvar" : "Adicionar"}</span>
              </button>
            </div>

            {editingTagId && (
              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={cancelEditMode}
                  className="text-[11px] font-bold text-slate-400 hover:text-white cursor-pointer"
                >
                  Cancelar edição
                </button>
              </div>
            )}

            {/* Ícone & Cor (opcional — já seleciona automaticamente pelo texto!) */}
            <div className="pt-1 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[10px] font-black uppercase tracking-wider text-slate-400">
                  Ícone (automático ou toque para escolher)
                </span>
                <span className="text-[10px] text-slate-500 font-semibold">
                  Enter adiciona direto
                </span>
              </div>
              <div className="grid grid-cols-6 gap-1.5">
                {CUSTOM_TAG_ICON_OPTIONS.map((opt) => {
                  const active = previewIcon === opt.key;
                  return (
                    <button
                      key={opt.key}
                      type="button"
                      onClick={() => {
                        setSelectedIcon(opt.key);
                        if (!manualAppearancePicked) setSelectedTone(previewTone);
                        setManualAppearancePicked(true);
                      }}
                      title={opt.label}
                      className={`min-h-[34px] px-1.5 py-1 rounded-xl border text-[10px] font-bold flex flex-col items-center justify-center gap-0.5 cursor-pointer active:scale-95 transition-all ${
                        active
                          ? "bg-cyan-500/20 border-cyan-400 text-cyan-200 ring-1 ring-cyan-400/50"
                          : "bg-slate-900 border-slate-800 text-slate-400 hover:text-white hover:border-slate-600"
                      }`}
                    >
                      <ProductionCustomTagIcon iconKey={opt.key} className="w-3.5 h-3.5" />
                      <span className="text-[8.5px] leading-none truncate max-w-full">
                        {opt.label.split(" ")[0]}
                      </span>
                    </button>
                  );
                })}
              </div>

              <div className="flex items-center gap-1.5 flex-wrap pt-0.5">
                <span className="text-[10px] font-black uppercase tracking-wider text-slate-400 mr-1">
                  Cor:
                </span>
                {CUSTOM_TAG_TONE_OPTIONS.map((tone) => {
                  const active = previewTone === tone.key;
                  return (
                    <button
                      key={tone.key}
                      type="button"
                      onClick={() => {
                        setSelectedTone(tone.key);
                        if (!manualAppearancePicked) setSelectedIcon(previewIcon);
                        setManualAppearancePicked(true);
                      }}
                      title={tone.label}
                      className={`inline-flex items-center gap-1.5 px-2 py-1 rounded-lg border text-[10px] font-bold cursor-pointer active:scale-95 transition-all ${
                        active
                          ? "border-cyan-400 bg-cyan-500/15 text-white ring-1 ring-cyan-400/50"
                          : "border-slate-800 bg-slate-900 text-slate-300 hover:border-slate-600"
                      }`}
                    >
                      <span className={`w-2.5 h-2.5 rounded-full ${tone.dotClass}`} />
                      <span className="hidden sm:inline">{tone.label.split(" ")[0]}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Atalhos rápidos com 1 clique */}
          <div className="space-y-2">
            <span className="text-[10px] font-black uppercase tracking-wider text-slate-400 inline-flex items-center gap-1">
              <Sparkles className="w-3 h-3 text-cyan-400" />
              <span>Atalhos rápidos de fábrica (clique p/ adicionar ou remover na hora)</span>
            </span>
            <div className="flex flex-wrap gap-1.5">
              {PRODUCTION_CUSTOM_TAG_PRESETS.map((preset) => {
                const active = tags.some(
                  (t) => t.label.toLowerCase() === preset.label.toLowerCase()
                );
                const st = resolveCustomTagToneStyle(preset.tone);
                return (
                  <button
                    key={preset.label}
                    type="button"
                    disabled={isSaving}
                    onClick={() => void handleTogglePreset(preset)}
                    className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl border text-[11px] font-extrabold cursor-pointer active:scale-95 transition-all disabled:opacity-50 ${
                      active
                        ? `${st.pillClass} ring-2 ring-emerald-400/70`
                        : "bg-slate-950 hover:bg-slate-800 border-slate-800 text-slate-300"
                    }`}
                  >
                    <ProductionCustomTagIcon iconKey={preset.iconKey} className="w-3 h-3 shrink-0" />
                    <span>{preset.label}</span>
                    {active && <Check className="w-3 h-3 text-emerald-300 shrink-0" />}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Lista de etiquetas manuais salvas no card */}
          <div className="space-y-2 pt-1 border-t border-slate-800">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[10px] font-black uppercase tracking-wider text-slate-400">
                Etiquetas manuais neste card ({tags.length})
              </span>
              {tags.length > 0 && (
                <span className="text-[10px] text-slate-500">
                  Toque para editar ou excluir
                </span>
              )}
            </div>

            {tags.length === 0 ? (
              <p className="text-xs text-slate-400 italic py-2 px-3 rounded-xl bg-slate-950/50 border border-dashed border-slate-800">
                Nenhuma etiqueta manual adicionada ainda. Escreva acima ou toque em um atalho rápido.
              </p>
            ) : (
              <div className="space-y-1.5">
                {tags.map((tag) => {
                  const st = resolveCustomTagToneStyle(tag.tone);
                  return (
                    <div
                      key={tag.id}
                      className="flex items-center justify-between gap-2 p-2 rounded-xl bg-slate-950/80 border border-slate-800"
                    >
                      <span
                        className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-xs font-black ${st.pillClass}`}
                      >
                        <ProductionCustomTagIcon iconKey={tag.iconKey} className="w-3.5 h-3.5 shrink-0" />
                        <span>{tag.label}</span>
                      </span>
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          disabled={isSaving}
                          onClick={() => startEditTag(tag)}
                          title="Editar etiqueta"
                          className="w-8 h-8 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-300 hover:text-white flex items-center justify-center cursor-pointer active:scale-95"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          disabled={isSaving}
                          onClick={() => void handleRemoveTag(tag)}
                          title="Remover etiqueta"
                          className="w-8 h-8 rounded-lg bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/40 text-rose-300 flex items-center justify-center cursor-pointer active:scale-95"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        {/* Rodapé */}
        <div className="px-4 sm:px-5 py-3 border-t border-slate-800 bg-slate-950/90 flex items-center justify-between gap-2 shrink-0">
          <span className="text-[10px] text-slate-400">
            Sincronização instantânea em todos os PCs e TVs
          </span>
          <button
            type="button"
            onClick={onClose}
            className="min-h-[38px] px-4 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 font-black text-xs cursor-pointer active:scale-95"
          >
            Fechar
          </button>
        </div>
      </div>
    </div>
  );
}
