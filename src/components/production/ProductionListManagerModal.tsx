"use client";

import React, { useState } from "react";
import {
  ArrowDown,
  ArrowUp,
  Check,
  GripVertical,
  Layers,
  Plus,
  RotateCcw,
  Save,
  Trash2,
  X,
} from "lucide-react";
import {
  LinkedOrderStatus,
  PRODUCTION_STAGE_COLUMNS,
  ProductionStageColumnDef,
  STAGE_COLOR_PRESETS,
  StageColorPresetId,
  buildStageColumnFromInput,
  filterFactoryVisibleColumns,
  isFactoryHiddenStage,
  resolveColorPresetByHexOrId,
} from "@/lib/production/productionStages";

export interface ProductionListManagerModalProps {
  columns: ProductionStageColumnDef[];
  boardTitle: string;
  stageCounts: Record<string, number>;
  initialFocusStageKey?: string | null;
  onClose: () => void;
  onSaveAll: (
    nextColumns: ProductionStageColumnDef[],
    nextBoardTitle?: string
  ) => Promise<void>;
  onDeleteColumn: (key: string, moveToStageKey?: string) => Promise<void>;
}

const LINKED_STATUS_OPTIONS: Array<{ value: LinkedOrderStatus; label: string }> = [
  { value: "paid", label: "Pago / Fila (Escritório)" },
  { value: "awaiting_custom_analysis", label: "Análise CNC / Orçamento" },
  { value: "in_production", label: "Em Produção CNC" },
  { value: "ready", label: "Pronto p/ Expedição / Retirada" },
  { value: "shipped", label: "Despachado / Entrega" },
  { value: "delivered", label: "Entregue ao Cliente" },
];

export function ProductionListManagerModal({
  columns,
  boardTitle,
  stageCounts,
  initialFocusStageKey = null,
  onClose,
  onSaveAll,
  onDeleteColumn,
}: ProductionListManagerModalProps) {
  const [draftCols, setDraftCols] = useState<ProductionStageColumnDef[]>(() =>
    filterFactoryVisibleColumns(columns)
  );
  const [draftTitle, setDraftTitle] = useState(boardTitle);
  const [editingKey, setEditingKey] = useState<string | null>(initialFocusStageKey);
  const [dragIdx, setDragIdx] = useState<number | null>(null);

  // Formulário de nova lista
  const [showNewForm, setShowNewForm] = useState(false);
  const [newTitle, setNewTitle] = useState("");
  const [newShortTitle, setNewShortTitle] = useState("");
  const [newSubtitle, setNewSubtitle] = useState("");
  const [newPreset, setNewPreset] = useState("amber");
  const [newWipLimit, setNewWipLimit] = useState(10);
  const [newLinkedStatus, setNewLinkedStatus] = useState<LinkedOrderStatus>("in_production");
  const [newInsertPos, setNewInsertPos] = useState<number>(draftCols.length);

  // Confirmação de exclusão com migração
  const [deletingKey, setDeletingKey] = useState<string | null>(null);
  const [moveTargetKey, setMoveTargetKey] = useState<string>("");

  const [isSaving, setIsSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState("");

  const handleUpdateField = (
    idx: number,
    patch: Partial<ProductionStageColumnDef> & { colorPreset?: string }
  ) => {
    setErrorMsg("");
    setDraftCols((prev) =>
      prev.map((col, i) => {
        if (i !== idx) return col;

        const nextCol: ProductionStageColumnDef = { ...col };

        if (patch.title !== undefined) {
          const rawNextTitle = patch.title.slice(0, 60);
          const defaultCol = PRODUCTION_STAGE_COLUMNS.find((d) => d.key === col.key);
          const shortWasAutoSynced =
            !col.shortTitle ||
            col.shortTitle === col.title ||
            col.shortTitle === col.title.slice(0, 26) ||
            (defaultCol &&
              col.shortTitle === defaultCol.shortTitle &&
              col.title === defaultCol.title);

          nextCol.title = rawNextTitle;
          if (shortWasAutoSynced && patch.shortTitle === undefined) {
            nextCol.shortTitle = rawNextTitle.slice(0, 26);
          }
        }

        if (patch.shortTitle !== undefined) {
          nextCol.shortTitle = patch.shortTitle.slice(0, 26);
        }

        if (patch.subtitle !== undefined) {
          nextCol.subtitle = patch.subtitle.slice(0, 110);
        }

        if (patch.wipLimit !== undefined) {
          nextCol.wipLimit = Math.max(1, Math.min(200, Math.round(Number(patch.wipLimit) || 1)));
        }

        if (patch.linkedOrderStatus !== undefined) {
          nextCol.linkedOrderStatus = patch.linkedOrderStatus;
        }

        if (patch.colorPreset) {
          const preset = resolveColorPresetByHexOrId(patch.colorPreset);
          nextCol.colorPreset = preset.id;
          nextCol.accentHex = preset.accentHex;
          nextCol.badgeClass = preset.badgeClass;
          nextCol.borderTopClass = preset.borderTopClass;
          nextCol.headerGradientClass = preset.headerGradientClass;
        }

        return nextCol;
      })
    );
  };

  const handleMove = (idx: number, delta: -1 | 1) => {
    const target = idx + delta;
    if (target < 0 || target >= draftCols.length) return;
    setDraftCols((prev) => {
      const copy = [...prev];
      const [item] = copy.splice(idx, 1);
      copy.splice(target, 0, item);
      return copy;
    });
  };

  const handleCreateNew = () => {
    const clean = newTitle.trim();
    if (!clean) {
      setErrorMsg("Informe o nome da nova lista.");
      return;
    }
    setErrorMsg("");
    const candidate = buildStageColumnFromInput({
      title: clean,
      shortTitle: newShortTitle.trim() || clean,
      subtitle: newSubtitle.trim() || "Etapa personalizada do fluxo CNC",
      colorPreset: newPreset,
      wipLimit: newWipLimit,
      linkedOrderStatus: newLinkedStatus,
    });
    let uniqueKey = candidate.key;
    let suffix = 2;
    while (draftCols.some((c) => c.key === uniqueKey)) {
      uniqueKey = `${candidate.key.slice(0, 40)}_${suffix++}`;
    }
    const finalCol = { ...candidate, key: uniqueKey };
    const safePos = Math.max(0, Math.min(draftCols.length, newInsertPos));

    setDraftCols((prev) => {
      const next = [...prev];
      next.splice(safePos, 0, finalCol);
      return next;
    });
    setNewTitle("");
    setNewShortTitle("");
    setNewSubtitle("");
    setShowNewForm(false);
    setEditingKey(finalCol.key);
  };

  const handleConfirmDelete = async (colKey: string) => {
    const count = stageCounts[colKey] || 0;
    if (draftCols.length <= 2) {
      setErrorMsg("Mantenha pelo menos 2 listas ativas no quadro.");
      return;
    }
    if (count > 0 && !moveTargetKey) {
      setErrorMsg("Escolha para qual lista transferir os pedidos antes de excluir.");
      return;
    }
    setIsSaving(true);
    setErrorMsg("");
    try {
      await onDeleteColumn(colKey, moveTargetKey || undefined);
      setDraftCols((prev) => prev.filter((c) => c.key !== colKey));
      setDeletingKey(null);
      setMoveTargetKey("");
    } catch (e: any) {
      setErrorMsg(e?.message || "Não foi possível excluir a lista.");
    } finally {
      setIsSaving(false);
    }
  };

  const handleSaveAll = async () => {
    const emptyIdx = draftCols.findIndex((c) => !String(c.title || "").trim());
    if (emptyIdx >= 0) {
      setErrorMsg(`Informe o nome da lista #${emptyIdx + 1} antes de salvar.`);
      setEditingKey(draftCols[emptyIdx].key);
      return;
    }

    const sanitizedToSave = draftCols.map((col) => {
      const cleanTitle = col.title.trim();
      const cleanShort = col.shortTitle.trim() || cleanTitle.slice(0, 26);
      return buildStageColumnFromInput({
        key: col.key,
        title: cleanTitle,
        shortTitle: cleanShort,
        subtitle: col.subtitle,
        colorPreset: col.colorPreset,
        accentHex: col.accentHex,
        wipLimit: col.wipLimit,
        linkedOrderStatus: col.linkedOrderStatus,
        odooStageId: col.odooStageId,
        collapsed: col.collapsed,
      });
    });

    const hiddenMatch = sanitizedToSave.find((c) => isFactoryHiddenStage(c));
    if (hiddenMatch) {
      setErrorMsg(
        `O nome "${hiddenMatch.title}" começa com "Negociando" (reservado ao Escritório). Escolha outro nome para exibir na Marcenaria.`
      );
      setEditingKey(hiddenMatch.key);
      return;
    }

    setIsSaving(true);
    setErrorMsg("");
    try {
      await onSaveAll(sanitizedToSave, draftTitle);
      onClose();
    } catch (e: any) {
      setErrorMsg(e?.message || "Erro ao salvar listas.");
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[80] bg-black/80 backdrop-blur-md flex items-end sm:items-center justify-center p-0 sm:p-4 overflow-y-auto"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full sm:max-w-3xl bg-slate-900 border-t-2 sm:border-2 border-cyan-500/40 rounded-t-[28px] sm:rounded-3xl max-h-[92dvh] flex flex-col overflow-hidden shadow-2xl"
      >
        {/* Cabeçalho */}
        <div className="px-4 sm:px-6 py-4 border-b border-slate-800 bg-slate-950 flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-cyan-500/20 border border-cyan-400/40 flex items-center justify-center text-cyan-300 shrink-0">
              <Layers className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h2 className="text-base sm:text-lg font-black text-white truncate">
                Gerenciar Listas & Ordem do Fluxo CNC
              </h2>
              <p className="text-[11px] text-slate-400 truncate">
                Edite nomes, cores, limites WIP, crie novas etapas ou reordene arrastando
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="w-10 h-10 rounded-xl bg-slate-800 hover:bg-rose-500/20 text-slate-300 hover:text-rose-300 flex items-center justify-center cursor-pointer shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Corpo */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-4 text-xs">
          {errorMsg && (
            <div className="p-3 rounded-xl bg-rose-500/20 border border-rose-500/50 text-rose-200 font-bold">
              ⚠️ {errorMsg}
            </div>
          )}

          {/* Título do Quadro + Botões Rápidos */}
          <div className="p-3.5 rounded-2xl bg-slate-950 border border-slate-800 flex flex-col sm:flex-row sm:items-end justify-between gap-3">
            <div className="flex-1 min-w-0">
              <label className="block text-[10px] font-black uppercase text-cyan-300 mb-1">
                Nome do Quadro (Cabeçalho PWA)
              </label>
              <input
                type="text"
                value={draftTitle}
                onChange={(e) => setDraftTitle(e.target.value)}
                maxLength={80}
                className="w-full min-h-[40px] px-3 py-2 rounded-xl bg-slate-900 border border-slate-700 text-white font-bold text-xs"
              />
            </div>

            <div className="flex items-center gap-2 shrink-0 flex-wrap">
              <button
                type="button"
                onClick={() => {
                  setNewInsertPos(draftCols.length);
                  setShowNewForm((p) => !p);
                }}
                className="min-h-[40px] px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-black text-xs inline-flex items-center gap-1.5 cursor-pointer shadow"
              >
                <Plus className="w-4 h-4" />
                <span>Nova Lista</span>
              </button>

              <button
                type="button"
                onClick={() =>
                  setDraftCols(filterFactoryVisibleColumns(PRODUCTION_STAGE_COLUMNS))
                }
                className="min-h-[40px] px-3 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 border border-slate-700 font-bold text-xs inline-flex items-center gap-1.5 cursor-pointer"
                title="Restaurar as 6 listas originais de fábrica"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Padrão (6)</span>
              </button>
            </div>
          </div>

          {/* Formulário Criar Nova Lista */}
          {showNewForm && (
            <div className="p-4 rounded-2xl bg-emerald-950/30 border-2 border-emerald-500/45 space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-black uppercase text-emerald-300 flex items-center gap-1.5">
                  <Plus className="w-4 h-4" />
                  <span>Criar Nova Lista no Quadro</span>
                </h3>
                <button
                  type="button"
                  onClick={() => setShowNewForm(false)}
                  className="text-slate-400 hover:text-white cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <div>
                  <label className="block text-[10px] font-bold text-slate-300 mb-1">
                    Nome da Lista *
                  </label>
                  <input
                    type="text"
                    value={newTitle}
                    onChange={(e) => setNewTitle(e.target.value)}
                    placeholder="Ex: Máquina - Corte CNC"
                    className="w-full min-h-[38px] px-3 py-1.5 rounded-xl bg-slate-900 border border-slate-700 text-white font-bold"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-bold text-slate-300 mb-1">
                    Nome Curto (Abas Mobile / Minimizada)
                  </label>
                  <input
                    type="text"
                    value={newShortTitle}
                    onChange={(e) => setNewShortTitle(e.target.value)}
                    placeholder="Ex: Máq. Corte"
                    className="w-full min-h-[38px] px-3 py-1.5 rounded-xl bg-slate-900 border border-slate-700 text-white"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-[10px] font-bold text-slate-300 mb-1">
                    Descrição / Subtítulo
                  </label>
                  <input
                    type="text"
                    value={newSubtitle}
                    onChange={(e) => setNewSubtitle(e.target.value)}
                    placeholder="Ex: Chapas em corte na router CNC aguardando acabamento"
                    className="w-full min-h-[38px] px-3 py-1.5 rounded-xl bg-slate-900 border border-slate-700 text-white"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-bold text-slate-300 mb-1">
                    Cor da Coluna
                  </label>
                  <select
                    value={newPreset}
                    onChange={(e) => setNewPreset(e.target.value)}
                    className="w-full min-h-[38px] px-3 py-1.5 rounded-xl bg-slate-900 border border-slate-700 text-white font-bold"
                  >
                    {STAGE_COLOR_PRESETS.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.label}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-[10px] font-bold text-slate-300 mb-1">
                    Posição Inicial
                  </label>
                  <select
                    value={newInsertPos}
                    onChange={(e) => setNewInsertPos(Number(e.target.value))}
                    className="w-full min-h-[38px] px-3 py-1.5 rounded-xl bg-slate-900 border border-slate-700 text-white font-bold"
                  >
                    <option value={0}>1ª posição (Início do quadro)</option>
                    {draftCols.map((c, idx) => (
                      <option key={c.key} value={idx + 1}>
                        Após &ldquo;{c.shortTitle}&rdquo; (Posição {idx + 2})
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-[10px] font-bold text-slate-300 mb-1">
                    Limite WIP (Meta p/ Alerta de Demanda)
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={200}
                    value={newWipLimit}
                    onChange={(e) => setNewWipLimit(Math.max(1, Number(e.target.value) || 1))}
                    className="w-full min-h-[38px] px-3 py-1.5 rounded-xl bg-slate-900 border border-slate-700 text-white font-mono"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-bold text-slate-300 mb-1">
                    Status Vinculado no Escritório (/admin)
                  </label>
                  <select
                    value={newLinkedStatus}
                    onChange={(e) =>
                      setNewLinkedStatus(e.target.value as LinkedOrderStatus)
                    }
                    className="w-full min-h-[38px] px-3 py-1.5 rounded-xl bg-slate-900 border border-slate-700 text-white font-bold"
                  >
                    {LINKED_STATUS_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={handleCreateNew}
                  className="min-h-[38px] px-4 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-black inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Check className="w-4 h-4" />
                  <span>Adicionar ao Fluxo</span>
                </button>
              </div>
            </div>
          )}

          {/* Listas Configuradas (Arrastável + Reordenável + Editável) */}
          <div className="space-y-2">
            {draftCols.map((col, idx) => {
              const count = stageCounts[col.key] || 0;
              const isEditing = editingKey === col.key;
              const isDeleting = deletingKey === col.key;

              return (
                <div
                  key={col.key}
                  draggable
                  onDragStart={() => setDragIdx(idx)}
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={() => {
                    if (dragIdx === null || dragIdx === idx) return;
                    setDraftCols((prev) => {
                      const next = [...prev];
                      const [moved] = next.splice(dragIdx, 1);
                      next.splice(idx, 0, moved);
                      return next;
                    });
                    setDragIdx(null);
                  }}
                  onDragEnd={() => setDragIdx(null)}
                  className={`rounded-2xl bg-slate-950 border-2 border-t-4 ${col.borderTopClass} ${
                    dragIdx === idx ? "opacity-50 border-cyan-400" : "border-slate-800"
                  } p-3 space-y-2.5 transition-all`}
                >
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <div className="flex items-center gap-2 min-w-0 flex-1">
                      <span
                        className="text-slate-500 cursor-grab active:cursor-grabbing shrink-0"
                        title="Arraste para reordenar"
                      >
                        <GripVertical className="w-4 h-4" />
                      </span>
                      <span
                        className="w-3 h-3 rounded-full shrink-0"
                        style={{ backgroundColor: col.accentHex }}
                      />
                      <span className="font-mono text-[10px] font-bold text-slate-400 shrink-0">
                        #{idx + 1}
                      </span>
                      <span className="font-black text-white text-sm truncate">
                        {col.title}
                      </span>
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-black border shrink-0 ${col.badgeClass}`}
                      >
                        {count} pedido(s)
                      </span>
                      <span className="text-[10px] text-slate-400 font-mono hidden sm:inline">
                        WIP max: {col.wipLimit}
                      </span>
                    </div>

                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        disabled={idx === 0}
                        onClick={() => handleMove(idx, -1)}
                        className="p-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 disabled:opacity-30 border border-slate-700 text-slate-300 cursor-pointer"
                        title="Mover lista para esquerda / cima"
                      >
                        <ArrowUp className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        disabled={idx === draftCols.length - 1}
                        onClick={() => handleMove(idx, 1)}
                        className="p-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 disabled:opacity-30 border border-slate-700 text-slate-300 cursor-pointer"
                        title="Mover lista para direita / baixo"
                      >
                        <ArrowDown className="w-3.5 h-3.5" />
                      </button>
                      {isEditing && (
                        <button
                          type="button"
                          disabled={isSaving}
                          onClick={handleSaveAll}
                          className="px-2.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 border border-emerald-400 text-white text-[11px] font-black inline-flex items-center gap-1 cursor-pointer shadow"
                          title="Salvar alterações agora"
                        >
                          <Save className="w-3 h-3" />
                          <span>{isSaving ? "..." : "Salvar"}</span>
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() =>
                          setEditingKey(isEditing ? null : col.key)
                        }
                        className={`px-2.5 py-1.5 rounded-lg border text-[11px] font-bold cursor-pointer ${
                          isEditing
                            ? "bg-slate-800 text-slate-200 border-slate-600"
                            : "bg-slate-900 hover:bg-slate-800 text-slate-200 border-slate-700"
                        }`}
                      >
                        {isEditing ? "Recolher" : "Editar"}
                      </button>
                      <button
                        type="button"
                        disabled={draftCols.length <= 2}
                        onClick={() => {
                          setDeletingKey(isDeleting ? null : col.key);
                          const fallbackDest = draftCols.find((c) => c.key !== col.key)?.key || "";
                          setMoveTargetKey(fallbackDest);
                        }}
                        className="p-1.5 rounded-lg bg-rose-500/15 hover:bg-rose-500/30 disabled:opacity-30 border border-rose-500/35 text-rose-300 cursor-pointer"
                        title="Excluir lista"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>

                  {isEditing && (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-2 border-t border-slate-800">
                      <div>
                        <label className="block text-[10px] font-bold text-slate-400 mb-1">
                          Nome Completo da Lista
                        </label>
                        <input
                          type="text"
                          autoFocus
                          value={col.title}
                          onChange={(e) =>
                            handleUpdateField(idx, { title: e.target.value })
                          }
                          onKeyDown={(e) => {
                            if (e.key === "Enter") {
                              e.preventDefault();
                              void handleSaveAll();
                            }
                          }}
                          placeholder="Ex: Pré-produção Paulo"
                          className="w-full min-h-[36px] px-2.5 py-1.5 rounded-xl bg-slate-900 border border-slate-700 focus:border-cyan-400 focus:outline-none text-white font-bold"
                        />
                      </div>
                      <div>
                        <label className="block text-[10px] font-bold text-slate-400 mb-1">
                          Nome Curto (Mobile / Aba)
                        </label>
                        <input
                          type="text"
                          value={col.shortTitle}
                          onChange={(e) =>
                            handleUpdateField(idx, { shortTitle: e.target.value })
                          }
                          onKeyDown={(e) => {
                            if (e.key === "Enter") {
                              e.preventDefault();
                              void handleSaveAll();
                            }
                          }}
                          placeholder="Ex: Pré-prod. Paulo"
                          className="w-full min-h-[36px] px-2.5 py-1.5 rounded-xl bg-slate-900 border border-slate-700 focus:border-cyan-400 focus:outline-none text-white"
                        />
                      </div>
                      <div className="sm:col-span-2">
                        <label className="block text-[10px] font-bold text-slate-400 mb-1">
                          Subtítulo / Orientação Operacional
                        </label>
                        <input
                          type="text"
                          value={col.subtitle}
                          onChange={(e) =>
                            handleUpdateField(idx, { subtitle: e.target.value })
                          }
                          className="w-full min-h-[36px] px-2.5 py-1.5 rounded-xl bg-slate-900 border border-slate-700 text-white"
                        />
                      </div>
                      <div>
                        <label className="block text-[10px] font-bold text-slate-400 mb-1">
                          Paleta de Cor
                        </label>
                        <select
                          value={col.colorPreset || "blue"}
                          onChange={(e) =>
                            handleUpdateField(idx, {
                              colorPreset: e.target.value as StageColorPresetId,
                            })
                          }
                          className="w-full min-h-[36px] px-2.5 py-1.5 rounded-xl bg-slate-900 border border-slate-700 text-white font-bold"
                        >
                          {STAGE_COLOR_PRESETS.map((p) => (
                            <option key={p.id} value={p.id}>
                              {p.label}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div className="grid grid-cols-2 gap-2">
                        <div>
                          <label className="block text-[10px] font-bold text-slate-400 mb-1">
                            Limite WIP
                          </label>
                          <input
                            type="number"
                            min={1}
                            max={200}
                            value={col.wipLimit}
                            onChange={(e) =>
                              handleUpdateField(idx, {
                                wipLimit: Math.max(1, Number(e.target.value) || 1),
                              })
                            }
                            className="w-full min-h-[36px] px-2.5 py-1.5 rounded-xl bg-slate-900 border border-slate-700 text-white font-mono"
                          />
                        </div>
                        <div>
                          <label className="block text-[10px] font-bold text-slate-400 mb-1">
                            Status Admin
                          </label>
                          <select
                            value={col.linkedOrderStatus || "in_production"}
                            onChange={(e) =>
                              handleUpdateField(idx, {
                                linkedOrderStatus: e.target.value as LinkedOrderStatus,
                              })
                            }
                            className="w-full min-h-[36px] px-2 py-1.5 rounded-xl bg-slate-900 border border-slate-700 text-white text-[11px]"
                          >
                            {LINKED_STATUS_OPTIONS.map((opt) => (
                              <option key={opt.value} value={opt.value}>
                                {opt.label}
                              </option>
                            ))}
                          </select>
                        </div>
                      </div>
                    </div>
                  )}

                  {isDeleting && (
                    <div className="p-3 rounded-xl bg-rose-950/40 border border-rose-500/50 space-y-2">
                      <p className="text-rose-200 font-bold">
                        {count > 0
                          ? `Esta lista tem ${count} pedido(s). Escolha o destino antes de remover:`
                          : "Confirmar remoção desta lista vazia?"}
                      </p>
                      {count > 0 && (
                        <select
                          value={moveTargetKey}
                          onChange={(e) => setMoveTargetKey(e.target.value)}
                          className="w-full min-h-[36px] px-2.5 py-1.5 rounded-xl bg-slate-900 border border-rose-400/50 text-white font-bold"
                        >
                          {draftCols
                            .filter((c) => c.key !== col.key)
                            .map((c) => (
                              <option key={c.key} value={c.key}>
                                Mover pedidos para: {c.title}
                              </option>
                            ))}
                        </select>
                      )}
                      <div className="flex justify-end gap-2">
                        <button
                          type="button"
                          onClick={() => setDeletingKey(null)}
                          className="px-3 py-1.5 rounded-lg bg-slate-800 text-slate-300 font-bold cursor-pointer"
                        >
                          Cancelar
                        </button>
                        <button
                          type="button"
                          disabled={isSaving}
                          onClick={() => handleConfirmDelete(col.key)}
                          className="px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-500 text-white font-black cursor-pointer"
                        >
                          Confirmar Exclusão
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>

        {/* Rodapé */}
        <div className="px-4 sm:px-6 py-3.5 border-t border-slate-800 bg-slate-950 flex items-center justify-between gap-3 shrink-0">
          <span className="text-[11px] text-slate-400">
            Total: <strong>{draftCols.length}</strong> listas configuradas no quadro
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="min-h-[40px] px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 font-bold text-xs cursor-pointer"
            >
              Cancelar
            </button>
            <button
              type="button"
              disabled={isSaving}
              onClick={handleSaveAll}
              className="min-h-[40px] px-5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white font-black text-xs inline-flex items-center gap-1.5 cursor-pointer shadow-lg"
            >
              <Save className="w-4 h-4" />
              <span>{isSaving ? "Salvando..." : "Salvar Alterações"}</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
