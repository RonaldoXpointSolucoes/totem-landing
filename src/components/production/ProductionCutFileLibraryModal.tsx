"use client";

import React, { useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Cpu,
  Download,
  FileCode2,
  FolderKanban,
  Gauge,
  History,
  Layers,
  Monitor,
  Pencil,
  Printer,
  RefreshCw,
  Repeat,
  Ruler,
  Search,
  Sparkles,
  Trash2,
  Upload,
  User,
  X,
  Zap,
} from "lucide-react";
import { SanitizedProductionOrder } from "@/lib/production/sanitizeOrderForProduction";
import {
  CutFileHomologationStatus,
  CutFileLibraryItem,
  computeCardCutFileSmartSuggestion,
} from "@/lib/production/cutFileLibraryTypes";
import { formatFileBytesShort } from "@/lib/production/productionAudit";

export interface ProductionCutFileLibraryModalProps {
  libraryItems: CutFileLibraryItem[];
  allOrders: SanitizedProductionOrder[];
  targetOrder?: SanitizedProductionOrder | null;
  initialInspectFileId?: string | null;
  onClose: () => void;
  onAttachLibraryItemToOrder?: (
    orderId: string,
    libraryItem: CutFileLibraryItem
  ) => Promise<void>;
  onUploadNewCutFiles?: (
    files: FileList | File[],
    targetOrderId?: string | null
  ) => Promise<void>;
  onUpdateLibraryItem?: (
    id: string,
    patch: Partial<CutFileLibraryItem>
  ) => Promise<void>;
  onDeleteLibraryItem?: (id: string) => Promise<void>;
}

const HOMOLOGATION_BADGES: Record<
  CutFileHomologationStatus,
  { label: string; className: string }
> = {
  homologado: {
    label: "✅ Homologado",
    className: "bg-emerald-500/20 text-emerald-200 border-emerald-400/55",
  },
  teste: {
    label: "🧪 Em Teste",
    className: "bg-amber-500/20 text-amber-200 border-amber-400/55",
  },
  padrao: {
    label: "📐 Padrão Aspire",
    className: "bg-cyan-500/20 text-cyan-200 border-cyan-400/55",
  },
  rascunho: {
    label: "📝 Rascunho",
    className: "bg-slate-700/70 text-slate-300 border-slate-600",
  },
};

export function ProductionCutFileLibraryModal({
  libraryItems,
  allOrders,
  targetOrder = null,
  initialInspectFileId = null,
  onClose,
  onAttachLibraryItemToOrder,
  onUploadNewCutFiles,
  onUpdateLibraryItem,
  onDeleteLibraryItem,
}: ProductionCutFileLibraryModalProps) {
  const smartSuggestion = useMemo(
    () =>
      targetOrder
        ? computeCardCutFileSmartSuggestion(targetOrder, allOrders, libraryItems)
        : null,
    [targetOrder, allOrders, libraryItems]
  );

  const defaultTab = useMemo<"customer" | "compatible" | "all">(() => {
    if (initialInspectFileId) return "all";
    if (smartSuggestion && smartSuggestion.sameCustomerCutFiles.length > 0) {
      return "customer";
    }
    if (smartSuggestion && smartSuggestion.compatibleHardwareCutFiles.length > 0) {
      return "compatible";
    }
    return "all";
  }, [smartSuggestion, initialInspectFileId]);

  const [activeTab, setActiveTab] = useState<"customer" | "compatible" | "all">(defaultTab);
  const [searchQuery, setSearchQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<string>("all");
  const [expandedItemId, setExpandedItemId] = useState<string | null>(
    initialInspectFileId || (libraryItems.length === 1 ? libraryItems[0].id : null)
  );
  const [showFullBlocksId, setShowFullBlocksId] = useState<string | null>(null);
  const [editingItem, setEditingItem] = useState<CutFileLibraryItem | null>(null);
  const [editDraft, setEditDraft] = useState<{
    title: string;
    homologationStatus: CutFileHomologationStatus;
    revisionCode: string;
    machineProfile: string;
    cabinetName: string;
    monitorName: string;
    printerName: string;
    technicalNotes: string;
  } | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [busyItemId, setBusyItemId] = useState<string | null>(null);
  const [isUploading, setIsUploading] = useState(false);
  const uploadInputRef = useRef<HTMLInputElement | null>(null);

  const compatScoreMap = useMemo(() => {
    const map = new Map<string, string[]>();
    if (smartSuggestion) {
      for (const c of smartSuggestion.compatibleHardwareCutFiles) {
        map.set(c.item.id, c.matchReasons);
      }
    }
    return map;
  }, [smartSuggestion]);

  const sameCustSet = useMemo(() => {
    const set = new Set<string>();
    if (smartSuggestion) {
      for (const item of smartSuggestion.sameCustomerCutFiles) {
        set.add(item.id);
      }
    }
    return set;
  }, [smartSuggestion]);

  const displayedItems = useMemo(() => {
    let base: CutFileLibraryItem[] = libraryItems;
    if (activeTab === "customer" && smartSuggestion) {
      base = smartSuggestion.sameCustomerCutFiles;
    } else if (activeTab === "compatible" && smartSuggestion) {
      base = smartSuggestion.compatibleHardwareCutFiles.map((c) => c.item);
    }

    if (statusFilter !== "all") {
      base = base.filter((it) => it.homologationStatus === statusFilter);
    }

    const q = searchQuery.trim().toLowerCase();
    if (q) {
      base = base.filter((it) => {
        const tel = it.telemetry;
        const haystack = [
          it.title,
          it.fileName,
          it.extension,
          it.revisionCode,
          it.machineProfile,
          it.cabinetName,
          it.monitorName,
          it.printerName,
          it.originCustomerName,
          it.originOrderNumber,
          it.sha256,
          it.technicalNotes,
          ...(it.tags || []),
          ...(it.usedInOrders || []).map((u) => `${u.customerName} ${u.orderNumber}`),
          ...(tel?.detectedElementsSummary || []),
          tel?.nominalPieceMm
            ? `${tel.nominalPieceMm.widthMm}x${tel.nominalPieceMm.heightMm}`
            : "",
        ]
          .filter(Boolean)
          .join(" ")
          .toLowerCase();
        return haystack.includes(q);
      });
    }

    return base;
  }, [libraryItems, activeTab, smartSuggestion, statusFilter, searchQuery]);

  const startEditing = (item: CutFileLibraryItem) => {
    setEditingItem(item);
    setEditDraft({
      title: item.title || item.fileName,
      homologationStatus: item.homologationStatus || "homologado",
      revisionCode: item.revisionCode || "R01",
      machineProfile: item.machineProfile || "Router CNC / Mach3",
      cabinetName: item.cabinetName || "",
      monitorName: item.monitorName || "",
      printerName: item.printerName || "",
      technicalNotes: item.technicalNotes || "",
    });
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingItem || !editDraft || !onUpdateLibraryItem) return;
    setBusyItemId(editingItem.id);
    try {
      await onUpdateLibraryItem(editingItem.id, editDraft);
      setEditingItem(null);
      setEditDraft(null);
    } finally {
      setBusyItemId(null);
    }
  };

  const handleAttach = async (item: CutFileLibraryItem) => {
    if (!targetOrder || !onAttachLibraryItemToOrder) return;
    setBusyItemId(item.id);
    try {
      await onAttachLibraryItemToOrder(targetOrder.$id, item);
      onClose();
    } finally {
      setBusyItemId(null);
    }
  };

  const handleDelete = async (id: string) => {
    if (!onDeleteLibraryItem) return;
    setBusyItemId(id);
    try {
      await onDeleteLibraryItem(id);
      setConfirmDeleteId(null);
    } finally {
      setBusyItemId(null);
    }
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0 || !onUploadNewCutFiles) {
      e.target.value = "";
      return;
    }
    const arr = Array.from(files);
    e.target.value = "";
    setIsUploading(true);
    try {
      await onUploadNewCutFiles(arr, targetOrder?.$id || null);
      if (targetOrder) {
        onClose();
      }
    } finally {
      setIsUploading(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[85] bg-black/80 backdrop-blur-md flex items-end sm:items-center justify-center p-0 sm:p-4"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full sm:max-w-5xl bg-slate-900 border-t-2 sm:border-2 border-emerald-500/40 rounded-t-[28px] sm:rounded-3xl max-h-[92dvh] flex flex-col overflow-hidden shadow-2xl animate-in slide-in-from-bottom sm:zoom-in-95 duration-200"
      >
        {/* CABEÇALHO */}
        <div className="px-5 py-4 bg-gradient-to-r from-slate-950 via-emerald-950/35 to-slate-950 border-b border-slate-800 flex flex-wrap items-center justify-between gap-3 shrink-0">
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2 text-[10.5px] font-black uppercase tracking-wider text-emerald-300">
              <FolderKanban className="w-4 h-4 text-emerald-400 shrink-0" />
              <span>Coleção & Base Inteligente de Arquivos de Corte CNC</span>
              <span className="px-2 py-0.5 rounded-full bg-emerald-500/20 border border-emerald-400/45 text-emerald-200">
                {libraryItems.length} arquivo(s)
              </span>
            </div>
            <h3 className="text-base sm:text-lg font-black text-white truncate mt-0.5">
              {targetOrder
                ? `Selecionar ou Subir Corte para: ${targetOrder.customer_name}`
                : "Acervo Técnico de Programas (.TAP / .NC / .DXF / .CRV)"}
            </h3>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {onUploadNewCutFiles && (
              <>
                <input
                  ref={uploadInputRef}
                  type="file"
                  multiple
                  accept=".tap,.nc,.gcode,.ngc,.cnc,.dxf,.dwg,.crv,.crv3d,.pdf,.svg,.zip,.rar,*/*"
                  className="hidden"
                  onChange={handleFileUpload}
                />
                <button
                  type="button"
                  disabled={isUploading}
                  onClick={() => uploadInputRef.current?.click()}
                  className="min-h-[38px] px-3.5 py-1.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 active:scale-95 disabled:opacity-50 text-slate-950 text-xs font-black inline-flex items-center gap-1.5 cursor-pointer shadow-md"
                >
                  {isUploading ? (
                    <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Upload className="w-3.5 h-3.5" />
                  )}
                  <span>
                    {isUploading
                      ? "Analisando & Salvando..."
                      : targetOrder
                      ? "Subir Novo p/ este Card"
                      : "+ Subir p/ Coleção"}
                  </span>
                </button>
              </>
            )}
            <button
              type="button"
              onClick={onClose}
              className="w-9 h-9 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 flex items-center justify-center cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* BARRA DE ABAS INTELIGENTES + BUSCA */}
        <div className="px-5 py-3 bg-slate-950/85 border-b border-slate-800 space-y-2.5 shrink-0">
          {targetOrder && smartSuggestion && (
            <div className="flex items-center gap-1.5 flex-wrap">
              <button
                type="button"
                onClick={() => setActiveTab("customer")}
                className={`min-h-[34px] px-3 py-1 rounded-xl text-xs font-black border inline-flex items-center gap-1.5 cursor-pointer transition-all ${
                  activeTab === "customer"
                    ? "bg-amber-500 text-slate-950 border-amber-300 shadow"
                    : "bg-slate-900 text-amber-200 border-amber-500/40 hover:bg-amber-500/15"
                }`}
              >
                <Repeat className="w-3.5 h-3.5" />
                <span>
                  Do Mesmo Cliente ({smartSuggestion.sameCustomerCutFiles.length})
                </span>
              </button>

              <button
                type="button"
                onClick={() => setActiveTab("compatible")}
                className={`min-h-[34px] px-3 py-1 rounded-xl text-xs font-black border inline-flex items-center gap-1.5 cursor-pointer transition-all ${
                  activeTab === "compatible"
                    ? "bg-cyan-500 text-slate-950 border-cyan-300 shadow"
                    : "bg-slate-900 text-cyan-200 border-cyan-500/40 hover:bg-cyan-500/15"
                }`}
              >
                <Sparkles className="w-3.5 h-3.5" />
                <span>
                  Compatíveis c/ Tela & Impressora (
                  {smartSuggestion.compatibleHardwareCutFiles.length})
                </span>
              </button>

              <button
                type="button"
                onClick={() => setActiveTab("all")}
                className={`min-h-[34px] px-3 py-1 rounded-xl text-xs font-black border inline-flex items-center gap-1.5 cursor-pointer transition-all ${
                  activeTab === "all"
                    ? "bg-emerald-500 text-slate-950 border-emerald-300 shadow"
                    : "bg-slate-900 text-slate-200 border-slate-700 hover:bg-slate-800"
                }`}
              >
                <Layers className="w-3.5 h-3.5" />
                <span>Toda a Coleção ({libraryItems.length})</span>
              </button>
            </div>
          )}

          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
            <div className="relative flex-1">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Buscar por cliente, monitor (Uperfect, Aitek 27), impressora (Laranja, Epson), SHA-256, operação..."
                className="w-full min-h-[38px] pl-9 pr-8 py-1.5 rounded-xl bg-slate-900 border border-slate-800 focus:border-emerald-400 focus:outline-none text-xs text-white placeholder-slate-500"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery("")}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-white cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="min-h-[38px] px-3 py-1.5 rounded-xl bg-slate-900 border border-slate-800 text-xs font-bold text-slate-200 focus:outline-none cursor-pointer"
            >
              <option value="all">Todos os Status</option>
              <option value="homologado">✅ Homologados</option>
              <option value="teste">🧪 Em Teste</option>
              <option value="padrao">📐 Padrão Aspire</option>
              <option value="rascunho">📝 Rascunhos</option>
            </select>
          </div>
        </div>

        {/* LISTA DE ARQUIVOS DA COLEÇÃO */}
        <div className="flex-1 min-h-0 overflow-y-auto p-4 sm:p-5 space-y-3">
          {editingItem && editDraft && (
            <form
              onSubmit={handleSaveEdit}
              className="p-4 rounded-2xl bg-slate-950 border-2 border-cyan-400/60 space-y-3 shadow-xl"
            >
              <div className="flex items-center justify-between">
                <span className="text-xs font-black uppercase text-cyan-300">
                  ✏️ Editar Ficha Técnica na Coleção — {editingItem.fileName}
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setEditingItem(null);
                    setEditDraft(null);
                  }}
                  className="text-xs text-slate-400 hover:text-white cursor-pointer"
                >
                  Fechar
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-xs">
                <div className="sm:col-span-2">
                  <label className="block text-[10px] font-bold uppercase text-slate-400 mb-1">
                    Título Identificador na Coleção
                  </label>
                  <input
                    type="text"
                    value={editDraft.title}
                    onChange={(e) =>
                      setEditDraft({ ...editDraft, title: e.target.value })
                    }
                    className="w-full min-h-[38px] px-3 rounded-xl bg-slate-900 border border-slate-700 text-white font-bold"
                  />
                </div>

                <div>
                  <label className="block text-[10px] font-bold uppercase text-slate-400 mb-1">
                    Status de Homologação
                  </label>
                  <select
                    value={editDraft.homologationStatus}
                    onChange={(e) =>
                      setEditDraft({
                        ...editDraft,
                        homologationStatus: e.target.value as CutFileHomologationStatus,
                      })
                    }
                    className="w-full min-h-[38px] px-3 rounded-xl bg-slate-900 border border-slate-700 text-white font-bold"
                  >
                    <option value="homologado">✅ Homologado</option>
                    <option value="teste">🧪 Em Teste</option>
                    <option value="padrao">📐 Padrão Aspire</option>
                    <option value="rascunho">📝 Rascunho</option>
                  </select>
                </div>

                <div>
                  <label className="block text-[10px] font-bold uppercase text-slate-400 mb-1">
                    Revisão (ex: R01, CORTE)
                  </label>
                  <input
                    type="text"
                    value={editDraft.revisionCode}
                    onChange={(e) =>
                      setEditDraft({ ...editDraft, revisionCode: e.target.value })
                    }
                    className="w-full min-h-[38px] px-3 rounded-xl bg-slate-900 border border-slate-700 text-white font-mono font-bold"
                  />
                </div>

                <div>
                  <label className="block text-[10px] font-bold uppercase text-slate-400 mb-1">
                    Perfil de Máquina
                  </label>
                  <input
                    type="text"
                    value={editDraft.machineProfile}
                    onChange={(e) =>
                      setEditDraft({ ...editDraft, machineProfile: e.target.value })
                    }
                    placeholder="Router CNC / Mach3 ou R27"
                    className="w-full min-h-[38px] px-3 rounded-xl bg-slate-900 border border-slate-700 text-white font-bold"
                  />
                </div>

                <div>
                  <label className="block text-[10px] font-bold uppercase text-slate-400 mb-1">
                    Modelo de Gabinete
                  </label>
                  <input
                    type="text"
                    value={editDraft.cabinetName}
                    onChange={(e) =>
                      setEditDraft({ ...editDraft, cabinetName: e.target.value })
                    }
                    className="w-full min-h-[38px] px-3 rounded-xl bg-slate-900 border border-slate-700 text-white font-bold"
                  />
                </div>

                <div>
                  <label className="block text-[10px] font-bold uppercase text-slate-400 mb-1">
                    Monitor / Tela Compatível
                  </label>
                  <input
                    type="text"
                    value={editDraft.monitorName}
                    onChange={(e) =>
                      setEditDraft({ ...editDraft, monitorName: e.target.value })
                    }
                    className="w-full min-h-[38px] px-3 rounded-xl bg-slate-900 border border-slate-700 text-white font-bold"
                  />
                </div>

                <div>
                  <label className="block text-[10px] font-bold uppercase text-slate-400 mb-1">
                    Impressora Compatível
                  </label>
                  <input
                    type="text"
                    value={editDraft.printerName}
                    onChange={(e) =>
                      setEditDraft({ ...editDraft, printerName: e.target.value })
                    }
                    className="w-full min-h-[38px] px-3 rounded-xl bg-slate-900 border border-slate-700 text-white font-bold"
                  />
                </div>

                <div className="sm:col-span-3">
                  <label className="block text-[10px] font-bold uppercase text-slate-400 mb-1">
                    Notas Técnicas de Usinagem (Fresa, MDF, Retenção de Miolos, Fixação)
                  </label>
                  <textarea
                    rows={2}
                    value={editDraft.technicalNotes}
                    onChange={(e) =>
                      setEditDraft({ ...editDraft, technicalNotes: e.target.value })
                    }
                    placeholder="Ex: MDF 15mm c/ Z zero no topo, fresa Ø 3,175mm, conferir retenção dos miolos 2A e 6..."
                    className="w-full p-2.5 rounded-xl bg-slate-900 border border-slate-700 text-white text-xs"
                  />
                </div>
              </div>

              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setEditingItem(null);
                    setEditDraft(null);
                  }}
                  className="min-h-[36px] px-3.5 rounded-xl bg-slate-800 text-slate-300 text-xs font-bold cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={busyItemId === editingItem.id}
                  className="min-h-[36px] px-4 rounded-xl bg-cyan-500 hover:bg-cyan-400 text-slate-950 text-xs font-black inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Check className="w-3.5 h-3.5" />
                  <span>Salvar na Coleção</span>
                </button>
              </div>
            </form>
          )}

          {displayedItems.length === 0 ? (
            <div className="py-14 px-4 rounded-2xl border-2 border-dashed border-slate-800 text-center space-y-2">
              <FileCode2 className="w-9 h-9 text-emerald-400/70 mx-auto" />
              <p className="text-sm font-black text-white">
                {libraryItems.length === 0
                  ? "Nenhum arquivo de corte na coleção ainda"
                  : "Nenhum arquivo encontrado para este filtro"}
              </p>
              <p className="text-xs text-slate-400 max-w-md mx-auto">
                Sempre que você enviar um arquivo `.tap`, `.nc`, `.dxf` ou `.crv` em qualquer card, ele passa a alimentar esta coleção automaticamente com todos os detalhes técnicos e histórico de clientes.
              </p>
              {activeTab !== "all" && libraryItems.length > 0 && (
                <button
                  type="button"
                  onClick={() => setActiveTab("all")}
                  className="mt-2 px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-cyan-300 text-xs font-black cursor-pointer"
                >
                  Ver todos os {libraryItems.length} arquivo(s) da coleção
                </button>
              )}
            </div>
          ) : (
            displayedItems.map((item) => {
              const tel = item.telemetry;
              const isExpanded = expandedItemId === item.id;
              const showAllBlocks = showFullBlocksId === item.id;
              const isSameCust = sameCustSet.has(item.id);
              const compatReasons = compatScoreMap.get(item.id) || [];
              const homBadge =
                HOMOLOGATION_BADGES[item.homologationStatus || "homologado"] ||
                HOMOLOGATION_BADGES.homologado;

              return (
                <div
                  key={item.id}
                  className={`rounded-2xl bg-slate-950/90 border-2 transition-all overflow-hidden ${
                    isSameCust
                      ? "border-amber-400/80 shadow-lg shadow-amber-500/10"
                      : compatReasons.length > 0
                      ? "border-cyan-400/75 shadow-lg shadow-cyan-500/10"
                      : "border-slate-800 hover:border-emerald-500/45"
                  }`}
                >
                  {/* FAIXA DE RECOMENDAÇÃO QUANDO MESMO CLIENTE OU HARDWARE COMPATÍVEL */}
                  {(isSameCust || compatReasons.length > 0) && (
                    <div
                      className={`px-3.5 py-1 text-[10.5px] font-black flex items-center justify-between gap-2 ${
                        isSameCust
                          ? "bg-gradient-to-r from-amber-500 to-orange-400 text-slate-950"
                          : "bg-gradient-to-r from-cyan-500 to-emerald-400 text-slate-950"
                      }`}
                    >
                      <span className="inline-flex items-center gap-1.5 truncate">
                        {isSameCust ? (
                          <>
                            <Repeat className="w-3.5 h-3.5 shrink-0" />
                            <span>
                              CLIENTE RECORRENTE — Arquivo já usado anteriormente para{" "}
                              {item.originCustomerName}!
                            </span>
                          </>
                        ) : (
                          <>
                            <Sparkles className="w-3.5 h-3.5 shrink-0" />
                            <span>
                              COMPATÍVEL COM ESTE CARD: {compatReasons.join(" • ")}
                            </span>
                          </>
                        )}
                      </span>
                    </div>
                  )}

                  <div className="p-3.5 sm:p-4 space-y-3">
                    {/* LINHA PRINCIPAL DO ARQUIVO */}
                    <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-3">
                      <div className="min-w-0 flex-1 space-y-1.5">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="px-2 py-0.5 rounded-lg bg-emerald-500/25 border border-emerald-400/60 text-emerald-200 font-mono text-[11px] font-black">
                            .{item.extension}
                          </span>
                          <span
                            className={`px-2 py-0.5 rounded-lg border text-[10.5px] font-black ${homBadge.className}`}
                          >
                            {homBadge.label}
                          </span>
                          {item.revisionCode && (
                            <span className="px-2 py-0.5 rounded-lg bg-indigo-500/20 border border-indigo-400/50 text-indigo-200 font-mono text-[10.5px] font-black">
                              {item.revisionCode}
                            </span>
                          )}
                          <span className="px-2 py-0.5 rounded-lg bg-slate-900 border border-slate-700 text-slate-300 text-[10px] font-bold">
                            {item.machineProfile || "Router CNC"}
                          </span>
                          {tel?.lineCount ? (
                            <span className="px-2 py-0.5 rounded-lg bg-slate-900 border border-slate-700 text-cyan-300 font-mono text-[10.5px] font-black">
                              {tel.lineCount.toLocaleString("pt-BR")} linhas
                            </span>
                          ) : null}
                          {item.sizeBytes > 0 && (
                            <span className="text-[10.5px] font-mono text-slate-400">
                              {formatFileBytesShort(item.sizeBytes)}
                            </span>
                          )}
                        </div>

                        <div>
                          <h4 className="text-sm sm:text-base font-black text-white break-words">
                            {item.title || item.fileName}
                          </h4>
                          <p className="text-xs font-mono font-bold text-emerald-300/90 break-all">
                            {item.fileName}
                            {item.sha256 ? (
                              <span
                                className="ml-2 text-[10px] text-slate-400"
                                title={`SHA-256 completo: ${item.sha256}`}
                              >
                                • SHA-256 {item.sha256.slice(0, 12)}…
                              </span>
                            ) : null}
                          </p>
                        </div>

                        {/* CHIPS DE EQUIPAMENTOS & CLIENTE DE ORIGEM */}
                        <div className="flex items-center gap-1.5 flex-wrap pt-0.5">
                          {item.cabinetName && (
                            <span className="px-2 py-0.5 rounded-md bg-slate-900 border border-slate-700 text-cyan-200 text-[11px] font-extrabold">
                              {item.cabinetName}
                            </span>
                          )}
                          {item.monitorName && (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-cyan-500/15 border border-cyan-500/45 text-cyan-200 text-[11px] font-black">
                              <Monitor className="w-3 h-3" />
                              <span>{item.monitorName}</span>
                            </span>
                          )}
                          {item.printerName && (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-500/15 border border-emerald-500/45 text-emerald-200 text-[11px] font-black">
                              <Printer className="w-3 h-3" />
                              <span>{item.printerName}</span>
                            </span>
                          )}
                          {item.originCustomerName && (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-violet-500/15 border border-violet-400/45 text-violet-200 text-[11px] font-bold">
                              <User className="w-3 h-3" />
                              <span>Origem: {item.originCustomerName}</span>
                            </span>
                          )}
                          {item.usedInOrders?.length > 0 && (
                            <span
                              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-amber-500/15 border border-amber-400/45 text-amber-200 text-[10.5px] font-black"
                              title={`Usado em: ${item.usedInOrders
                                .map((u) => `${u.customerName} (#${u.orderNumber})`)
                                .join(", ")}`}
                            >
                              <History className="w-3 h-3" />
                              <span>Usado em {item.usedInOrders.length} pedido(s)</span>
                            </span>
                          )}
                        </div>

                        {/* RESUMO RÁPIDO DE TELEMETRIA G-CODE */}
                        {tel?.isGcodeProgram && (
                          <div className="flex items-center gap-2 flex-wrap text-[11px] text-slate-300 pt-0.5">
                            {tel.nominalPieceMm && (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-slate-900 border border-slate-800 font-mono font-bold text-white">
                                <Ruler className="w-3 h-3 text-cyan-400" />
                                <span>
                                  ~{tel.nominalPieceMm.widthMm} × {tel.nominalPieceMm.heightMm} mm
                                </span>
                              </span>
                            )}
                            {tel.maxCutDepthMm !== null && (
                              <span className="px-2 py-0.5 rounded-md bg-slate-900 border border-slate-800 font-mono font-bold text-amber-200">
                                Z máx {tel.maxCutDepthMm.toFixed(2)} mm
                              </span>
                            )}
                            {tel.feedsMmMin.length > 0 && (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-slate-900 border border-slate-800 font-mono font-bold text-emerald-200">
                                <Gauge className="w-3 h-3 text-emerald-400" />
                                <span>
                                  F {tel.minFeedMmMin}–{tel.maxFeedMmMin} mm/min
                                </span>
                              </span>
                            )}
                            {tel.totalCutDistanceMeters > 0 && (
                              <span className="px-2 py-0.5 rounded-md bg-slate-900 border border-slate-800 font-mono font-bold text-slate-200">
                                {tel.totalCutDistanceMeters.toFixed(2)} m corte
                                {tel.straightRunsOver200MmCount > 0
                                  ? ` (${tel.straightRunsOver200MmCount} retas >200mm)`
                                  : ""}
                              </span>
                            )}
                            {tel.estimatedMachineMinutes > 0 && (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-slate-900 border border-slate-800 font-mono font-bold text-cyan-200">
                                <Clock className="w-3 h-3 text-cyan-400" />
                                <span>~{tel.estimatedMachineMinutes} min</span>
                              </span>
                            )}
                          </div>
                        )}

                        {item.technicalNotes && (
                          <p className="text-xs text-amber-200 bg-amber-950/35 border border-amber-500/35 rounded-xl px-2.5 py-1.5 font-semibold">
                            📝 {item.technicalNotes}
                          </p>
                        )}
                      </div>

                      {/* AÇÕES DO ITEM */}
                      <div className="flex items-center gap-1.5 flex-wrap lg:justify-end shrink-0">
                        {targetOrder && onAttachLibraryItemToOrder && (
                          <button
                            type="button"
                            disabled={busyItemId === item.id}
                            onClick={() => handleAttach(item)}
                            className="min-h-[38px] px-3.5 py-1.5 rounded-xl bg-gradient-to-r from-emerald-500 to-cyan-500 hover:brightness-110 active:scale-95 disabled:opacity-50 text-slate-950 text-xs font-black inline-flex items-center gap-1.5 cursor-pointer shadow-md"
                            title={`Vincular "${item.fileName}" ao pedido de ${targetOrder.customer_name}`}
                          >
                            {busyItemId === item.id ? (
                              <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                            ) : (
                              <Zap className="w-3.5 h-3.5" />
                            )}
                            <span>Usar neste Pedido</span>
                          </button>
                        )}

                        <a
                          href={item.downloadUrl}
                          download={item.fileName}
                          className="min-h-[38px] px-3 py-1.5 rounded-xl bg-emerald-600/25 hover:bg-emerald-600/40 border border-emerald-400/55 text-emerald-200 text-xs font-black inline-flex items-center gap-1.5 cursor-pointer"
                          title={`Baixar ${item.fileName}`}
                        >
                          <Download className="w-3.5 h-3.5" />
                          <span>Baixar</span>
                        </a>

                        <button
                          type="button"
                          onClick={() =>
                            setExpandedItemId(isExpanded ? null : item.id)
                          }
                          className={`min-h-[38px] px-3 py-1.5 rounded-xl border text-xs font-extrabold inline-flex items-center gap-1 cursor-pointer transition-all ${
                            isExpanded
                              ? "bg-cyan-600 text-white border-cyan-400"
                              : "bg-slate-900 hover:bg-slate-800 text-cyan-200 border-slate-700"
                          }`}
                          title="Inspecionar Mapa Técnico de Corte, Limites X/Y/Z, Avanços e Operações"
                        >
                          <Cpu className="w-3.5 h-3.5" />
                          <span>{isExpanded ? "Ocultar Mapa" : "Detalhes CNC"}</span>
                          {isExpanded ? (
                            <ChevronUp className="w-3.5 h-3.5" />
                          ) : (
                            <ChevronDown className="w-3.5 h-3.5" />
                          )}
                        </button>

                        {onUpdateLibraryItem && (
                          <button
                            type="button"
                            onClick={() => startEditing(item)}
                            className="w-9 h-9 rounded-xl bg-slate-900 hover:bg-slate-800 border border-slate-700 text-slate-300 hover:text-white flex items-center justify-center cursor-pointer"
                            title="Editar informações e homologação deste arquivo"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                          </button>
                        )}

                        {onDeleteLibraryItem && (
                          confirmDeleteId === item.id ? (
                            <div className="inline-flex items-center gap-1">
                              <button
                                type="button"
                                disabled={busyItemId === item.id}
                                onClick={() => handleDelete(item.id)}
                                className="min-h-[36px] px-2.5 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-[11px] font-black cursor-pointer"
                              >
                                Excluir!
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteId(null)}
                                className="w-8 h-8 rounded-xl bg-slate-800 text-slate-300 flex items-center justify-center cursor-pointer"
                              >
                                <X className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(item.id)}
                              className="w-9 h-9 rounded-xl bg-slate-900 hover:bg-rose-600/25 border border-slate-700 hover:border-rose-500/50 text-slate-400 hover:text-rose-200 flex items-center justify-center cursor-pointer"
                              title="Remover arquivo da coleção"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )
                        )}
                      </div>
                    </div>

                    {/* GAVETA EXPANDIDA: MAPA TÉCNICO DE CORTE & RIQUEZA DE DETALHES */}
                    {isExpanded && (
                      <div className="pt-3 border-t border-slate-800/90 space-y-3 text-xs">
                        {tel?.warnings && tel.warnings.length > 0 && (
                          <div className="p-3 rounded-xl bg-amber-500/15 border border-amber-400/50 space-y-1">
                            <p className="text-[11px] font-black uppercase text-amber-300 flex items-center gap-1.5">
                              <AlertTriangle className="w-3.5 h-3.5" />
                              <span>Avisos Técnicos de Conferência antes do Corte</span>
                            </p>
                            {tel.warnings.map((w, idx) => (
                              <p key={idx} className="text-amber-100 font-semibold leading-snug">
                                • {w}
                              </p>
                            ))}
                          </div>
                        )}

                        {tel?.isGcodeProgram ? (
                          <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
                            {/* Limites de movimento X/Y/Z */}
                            <div className="p-3 rounded-xl bg-slate-900/95 border border-slate-800 space-y-1.5">
                              <p className="text-[10px] font-black uppercase tracking-wider text-cyan-300">
                                Limites de Movimento & Espaço
                              </p>
                              {tel.boundsCenterMm && (
                                <>
                                  <p className="text-[11px] text-slate-300">
                                    <strong className="text-white">Centro da fresa:</strong>
                                    <br />
                                    <span className="font-mono">
                                      X {tel.boundsCenterMm.minX.toFixed(4)} a{" "}
                                      {tel.boundsCenterMm.maxX.toFixed(4)} mm
                                    </span>
                                    <br />
                                    <span className="font-mono">
                                      Y {tel.boundsCenterMm.minY.toFixed(4)} a{" "}
                                      {tel.boundsCenterMm.maxY.toFixed(4)} mm
                                    </span>
                                  </p>
                                  {tel.boundsWithToolRadiusMm && (
                                    <p className="text-[11px] text-slate-400">
                                      <strong className="text-slate-200">
                                        Com raio (Ø {tel.boundsWithToolRadiusMm.toolDiameterMm} mm):
                                      </strong>
                                      <br />
                                      <span className="font-mono">
                                        X {tel.boundsWithToolRadiusMm.minX.toFixed(4)} a{" "}
                                        {tel.boundsWithToolRadiusMm.maxX.toFixed(4)} mm
                                      </span>
                                      <br />
                                      <span className="font-mono">
                                        Y {tel.boundsWithToolRadiusMm.minY.toFixed(4)} a{" "}
                                        {tel.boundsWithToolRadiusMm.maxY.toFixed(4)} mm
                                      </span>
                                    </p>
                                  )}
                                </>
                              )}
                            </div>

                            {/* Avanços & Metragem */}
                            <div className="p-3 rounded-xl bg-slate-900/95 border border-slate-800 space-y-1.5">
                              <p className="text-[10px] font-black uppercase tracking-wider text-emerald-300">
                                Avanços, Retas & Cinemática
                              </p>
                              <p className="text-[11px] text-slate-300">
                                <strong className="text-white">Avanços (F):</strong>{" "}
                                <span className="font-mono">
                                  {tel.feedsMmMin.join(", ")} mm/min
                                </span>
                              </p>
                              <p className="text-[11px] text-slate-300">
                                <strong className="text-white">Distância ≥ 2.000:</strong>{" "}
                                <span className="font-mono text-emerald-300 font-bold">
                                  {tel.highFeedDistanceMeters.toFixed(2)} m
                                </span>{" "}
                                ({tel.straightRunsOver200MmCount} retas &gt; 200 mm)
                              </p>
                              <p className="text-[11px] text-slate-300">
                                <strong className="text-white">Curvas / Retas curtas:</strong>{" "}
                                <span className="font-mono">
                                  {tel.lowMidFeedDistanceMeters.toFixed(2)} m
                                </span>
                              </p>
                              <p className="text-[11px] text-slate-300">
                                <strong className="text-white">Ferramenta / Rotação:</strong>{" "}
                                <span className="font-mono">
                                  {tel.toolCode || "T1"} •{" "}
                                  {tel.spindleRpm
                                    ? `${tel.spindleRpm.toLocaleString("pt-BR")} RPM`
                                    : "Mach3"}
                                </span>
                              </p>
                            </div>

                            {/* Profundidades & Pós-processador */}
                            <div className="p-3 rounded-xl bg-slate-900/95 border border-slate-800 space-y-1.5">
                              <p className="text-[10px] font-black uppercase tracking-wider text-violet-300">
                                Camadas Z & Integridade Digital
                              </p>
                              <p className="text-[11px] text-slate-300">
                                <strong className="text-white">Cotas Z de corte:</strong>{" "}
                                <span className="font-mono text-amber-200">
                                  {tel.distinctCutZLevelsMm.length > 0
                                    ? tel.distinctCutZLevelsMm.map((z) => `${z} mm`).join(" • ")
                                    : `${tel.maxCutDepthMm ?? 0} mm`}
                                </span>
                              </p>
                              <p className="text-[11px] text-slate-300">
                                <strong className="text-white">Z Seguro / Plano:</strong>{" "}
                                <span className="font-mono">
                                  {tel.safeZMm ?? "—"} mm • {tel.planeMode || "G17"}
                                </span>
                              </p>
                              <p className="text-[11px] text-slate-300">
                                <strong className="text-white">Pós-processador:</strong>{" "}
                                <span className="font-mono">
                                  {tel.postProcessor} ({tel.lineEnding})
                                </span>
                              </p>
                              {item.sha256 && (
                                <p className="text-[10px] font-mono text-slate-400 break-all">
                                  SHA-256: {item.sha256}
                                </p>
                              )}
                            </div>
                          </div>
                        ) : (
                          <div className="p-3 rounded-xl bg-slate-900 border border-slate-800 text-slate-300">
                            Arquivo {item.extension} ({formatFileBytesShort(item.sizeBytes)})
                            {item.sha256 ? ` • SHA-256: ${item.sha256}` : ""}
                          </div>
                        )}

                        {/* ELEMENTOS / OPERAÇÕES RECONHECIDOS NA FRONTAL */}
                        {tel?.detectedElementsSummary && tel.detectedElementsSummary.length > 0 && (
                          <div className="p-3 rounded-xl bg-slate-900/90 border border-slate-800 space-y-2">
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-[10px] font-black uppercase tracking-wider text-emerald-300">
                                Sequência de Operações da Frontal ({tel.blocksCount} blocos)
                              </span>
                              {tel.operationsBlocks.length > 0 && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    setShowFullBlocksId(showAllBlocks ? null : item.id)
                                  }
                                  className="text-[11px] font-black text-cyan-300 hover:text-cyan-200 cursor-pointer"
                                >
                                  {showAllBlocks
                                    ? "Ocultar linhas dos blocos"
                                    : `Ver tabela de linhas (${tel.operationsBlocks.length} blocos)`}
                                </button>
                              )}
                            </div>

                            <div className="flex items-center gap-1.5 flex-wrap">
                              {tel.detectedElementsSummary.map((el) => (
                                <span
                                  key={el}
                                  className="px-2 py-0.5 rounded-lg bg-slate-950 border border-slate-700 text-slate-200 text-[11px] font-bold"
                                >
                                  {el}
                                </span>
                              ))}
                            </div>

                            {showAllBlocks && tel.operationsBlocks.length > 0 && (
                              <div className="max-h-52 overflow-y-auto rounded-xl border border-slate-800 bg-slate-950">
                                <table className="w-full text-left text-[11px]">
                                  <thead className="bg-slate-900 text-slate-400 font-black uppercase text-[9.5px] sticky top-0">
                                    <tr>
                                      <th className="px-2.5 py-1.5">ID</th>
                                      <th className="px-2.5 py-1.5">Operação</th>
                                      <th className="px-2.5 py-1.5">Passada</th>
                                      <th className="px-2.5 py-1.5">Z (mm)</th>
                                      <th className="px-2.5 py-1.5">Linhas TAP</th>
                                    </tr>
                                  </thead>
                                  <tbody className="divide-y divide-slate-800/80 font-mono">
                                    {tel.operationsBlocks.map((b) => (
                                      <tr key={b.id} className="hover:bg-slate-900/70">
                                        <td className="px-2.5 py-1 font-black text-emerald-300">
                                          {b.elementId}
                                        </td>
                                        <td className="px-2.5 py-1 font-sans font-semibold text-slate-200">
                                          {b.elementLabel}
                                        </td>
                                        <td className="px-2.5 py-1 text-cyan-300">
                                          {b.passLabel}
                                        </td>
                                        <td className="px-2.5 py-1 text-amber-200">
                                          {b.targetZMm !== null ? b.targetZMm : "—"}
                                        </td>
                                        <td className="px-2.5 py-1 text-slate-300">
                                          {b.startLine}–{b.endLine}
                                        </td>
                                      </tr>
                                    ))}
                                  </tbody>
                                </table>
                              </div>
                            )}
                          </div>
                        )}

                        {/* HISTÓRICO DE PEDIDOS QUE USARAM ESTE ARQUIVO */}
                        {item.usedInOrders && item.usedInOrders.length > 0 && (
                          <div className="p-3 rounded-xl bg-slate-900/90 border border-slate-800 space-y-1.5">
                            <span className="text-[10px] font-black uppercase tracking-wider text-amber-300 block">
                              Histórico de Clientes & Pedidos Vinculados ({item.usedInOrders.length})
                            </span>
                            <div className="flex items-center gap-1.5 flex-wrap">
                              {item.usedInOrders.map((u) => (
                                <span
                                  key={`${u.orderId}_${u.linkedAt}`}
                                  className="px-2 py-0.5 rounded-lg bg-slate-950 border border-slate-700 text-[11px] font-bold text-slate-200 inline-flex items-center gap-1"
                                >
                                  <CheckCircle2 className="w-3 h-3 text-emerald-400" />
                                  <span>{u.customerName}</span>
                                  <span className="text-slate-400 font-mono text-[10px]">
                                    ({new Date(u.linkedAt).toLocaleDateString("pt-BR")})
                                  </span>
                                </span>
                              ))}
                            </div>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}
