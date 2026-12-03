"use client";

import React, { useRef, useState } from "react";
import {
  AlertTriangle,
  Camera,
  CheckCircle2,
  CheckSquare,
  FileText,
  Home,
  MessageSquare,
  Monitor,
  Package,
  Printer,
  Send,
  Trash2,
  Truck,
  User,
  Wrench,
  X,
  XCircle,
} from "lucide-react";
import { SanitizedProductionOrder } from "@/lib/production/sanitizeOrderForProduction";
import {
  PRODUCTION_STAGE_COLUMNS,
  ProductionStageKey,
} from "@/lib/production/productionStages";
import {
  extractProductionCardSummary,
  handleCabinetImageError,
} from "@/lib/production/cabinetVisuals";
import { ColorSwatchDot } from "./ProductionKanbanCard";
import { resolveKitEquipmentSummary, buildOrderDeliveryChecklist } from "@/modules/catalog/kitDefaults";

export interface ProductionOrderModalProps {
  order: SanitizedProductionOrder;
  operatorDefaultName: string;
  onClose: () => void;
  onOpenPrintOp: (order: SanitizedProductionOrder) => void;
  onMoveStage: (orderId: string, targetStage: ProductionStageKey) => Promise<void>;
  onSaveMetadata: (
    orderId: string,
    payload: {
      trelloCard?: Record<string, any>;
      executionOrderPatch?: Record<string, any>;
    }
  ) => Promise<void>;
  onZoomPhoto: (photoUrl: string, title: string) => void;
}

export function ProductionOrderModal({
  order,
  operatorDefaultName,
  onClose,
  onOpenPrintOp,
  onMoveStage,
  onSaveMetadata,
  onZoomPhoto,
}: ProductionOrderModalProps) {
  const summary = extractProductionCardSummary(order);
  const addr = order.delivery_address || {};
  const exec = addr.executionOrder || {};
  const trelloMeta = exec.trelloCard || {};

  const initialChecklist: Array<{ id: string; text: string; done: boolean }> =
    Array.isArray(trelloMeta.checklist) && trelloMeta.checklist.length > 0
      ? trelloMeta.checklist
      : Array.isArray(exec.checklist) && exec.checklist.length > 0
      ? exec.checklist
      : [
          {
            id: "chk_cnc_1",
            text: "1. Corte de chapas MDF na Router CNC e acabamento de bordas",
            done: ["ready", "shipped", "delivered"].includes(order.status),
          },
          {
            id: "chk_cnc_2",
            text: "2. Conferir abertura da Tela, furação VESA e rasgo da Impressora",
            done: ["ready", "shipped", "delivered"].includes(order.status),
          },
          {
            id: "chk_cnc_3",
            text: "3. Conferir Kit (Coolers, Botão, Régua, Cabos, Chaves e Parafusos)",
            done: ["ready", "shipped", "delivered"].includes(order.status),
          },
          {
            id: "chk_cnc_4",
            text: "4. Embalagem protegida com cantoneiras e identificação do cliente",
            done: ["shipped", "delivered"].includes(order.status),
          },
        ];

  const [checklist, setChecklist] = useState(initialChecklist);
  const [newTaskText, setNewTaskText] = useState("");
  const [comments, setComments] = useState<
    Array<{ id: string; author: string; text: string; createdAt: string }>
  >(Array.isArray(trelloMeta.comments) ? trelloMeta.comments : []);
  const [newCommentText, setNewCommentText] = useState("");
  const [assignedOperator, setAssignedOperator] = useState<string>(
    trelloMeta.assignedOperator || exec.technicianName || ""
  );
  const [priority, setPriority] = useState<"normal" | "urgent">(
    trelloMeta.priority === "urgent" || exec.priority === "urgent" ? "urgent" : "normal"
  );
  const [dueDate, setDueDate] = useState<string>(
    trelloMeta.dueDate || exec.deadlineDate || ""
  );
  const [attachments, setAttachments] = useState<any[]>(
    Array.isArray(exec.attachments) ? exec.attachments : []
  );
  const [isSaving, setIsSaving] = useState(false);
  const [isUploadingPhoto, setIsUploadingPhoto] = useState(false);
  const photoInputRef = useRef<HTMLInputElement | null>(null);

  const doneCount = checklist.filter((c) => c.done).length;
  const chkPct = checklist.length > 0 ? Math.round((doneCount / checklist.length) * 100) : 0;

  const persistPatch = async (patch: {
    trelloCard?: Record<string, any>;
    executionOrderPatch?: Record<string, any>;
  }) => {
    setIsSaving(true);
    try {
      await onSaveMetadata(order.$id, patch);
    } finally {
      setIsSaving(false);
    }
  };

  const handleToggleChecklistItem = async (idx: number) => {
    const next = checklist.map((c, i) => (i === idx ? { ...c, done: !c.done } : c));
    setChecklist(next);
    await persistPatch({ trelloCard: { ...trelloMeta, checklist: next } });
  };

  const handleAddChecklistItem = async () => {
    const text = newTaskText.trim();
    if (!text) return;
    const next = [...checklist, { id: `chk_${Date.now()}`, text, done: false }];
    setNewTaskText("");
    setChecklist(next);
    await persistPatch({ trelloCard: { ...trelloMeta, checklist: next } });
  };

  const handleAddComment = async () => {
    const text = newCommentText.trim();
    if (!text) return;
    const entry = {
      id: `cmt_${Date.now()}`,
      author: assignedOperator.trim() || operatorDefaultName || "Marcenaria CNC",
      text,
      createdAt: new Date().toISOString(),
    };
    const next = [entry, ...comments];
    setNewCommentText("");
    setComments(next);
    await persistPatch({ trelloCard: { ...trelloMeta, comments: next } });
  };

  const handleUploadBenchPhoto = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    setIsUploadingPhoto(true);
    try {
      const added: any[] = [];
      for (const file of Array.from(files)) {
        const fd = new FormData();
        fd.append("file", file);
        fd.append("orderNumber", order.order_number || "OP");
        fd.append("caption", `Bancada (${operatorDefaultName || "Marcenaria"}): ${file.name}`);
        const res = await fetch("/api/production/media", { method: "POST", body: fd });
        const json = await res.json();
        if (json.ok && json.attachment) {
          added.push(json.attachment);
        }
      }
      if (added.length > 0) {
        const nextAtt = [...attachments, ...added];
        setAttachments(nextAtt);
        await persistPatch({ executionOrderPatch: { attachments: nextAtt } });
      }
    } finally {
      setIsUploadingPhoto(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[70] bg-black/80 backdrop-blur-md flex items-end sm:items-center justify-center p-0 sm:p-4 overflow-y-auto"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full sm:max-w-4xl bg-slate-900 border-t-2 sm:border-2 border-slate-700 rounded-t-[28px] sm:rounded-3xl max-h-[94dvh] flex flex-col overflow-hidden shadow-2xl animate-in slide-in-from-bottom sm:zoom-in-95 duration-200"
      >
        <div className="sm:hidden w-12 h-1.5 rounded-full bg-slate-700 mx-auto mt-2.5 shrink-0" />

        {/* Cabeçalho Técnico (Sem Preços) */}
        <div className="px-4 sm:px-6 py-3.5 sm:py-4 border-b border-slate-800 bg-slate-950 flex items-start justify-between gap-3 shrink-0">
          <div className="space-y-1 min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="px-2.5 py-0.5 rounded-lg bg-cyan-500/20 border border-cyan-400/50 text-cyan-200 font-mono font-black text-xs">
                {order.order_number}
              </span>
              <span
                className={`px-2.5 py-0.5 rounded-lg font-black text-xs border ${
                  summary.isMultiUnit
                    ? "bg-rose-600 text-white border-amber-300"
                    : "bg-slate-800 text-slate-200 border-slate-700"
                }`}
              >
                {summary.totalUnits} {summary.totalUnits > 1 ? "UNIDADES" : "UNIDADE"}
              </span>
              {!order.is_payment_confirmed && (
                <span className="px-2 py-0.5 rounded-lg bg-orange-500 text-slate-950 font-black text-[10px] uppercase">
                  ORÇAMENTO — NÃO CORTAR
                </span>
              )}
              {isSaving && (
                <span className="text-[11px] font-bold text-emerald-400 animate-pulse">
                  • Salvando na produção...
                </span>
              )}
            </div>
            <h2 className="text-lg sm:text-xl font-black text-white leading-tight break-words">
              {order.customer_name}
            </h2>
            <div className="flex items-center gap-2 flex-wrap text-xs text-slate-400">
              <span className="inline-flex items-center gap-1 text-cyan-300 font-bold">
                {summary.deliveryType === "pickup" ? (
                  <Home className="w-3.5 h-3.5" />
                ) : (
                  <Truck className="w-3.5 h-3.5" />
                )}
                <span>{order.shipping_method?.name || summary.deliveryLabel}</span>
              </span>
              {addr.city && (
                <span>
                  • 📍 {addr.city}/{addr.state || "SP"} (CEP {addr.cep || "—"})
                </span>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => onOpenPrintOp(order)}
              className="min-h-[42px] px-3 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 active:scale-95 text-white font-black text-xs inline-flex items-center gap-1.5 cursor-pointer shadow-md"
            >
              <Printer className="w-4 h-4" />
              <span className="hidden sm:inline">Imprimir O.P. A4</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              className="w-10 h-10 rounded-xl bg-slate-800 hover:bg-rose-500/20 hover:text-rose-300 text-slate-300 flex items-center justify-center cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Conteúdo */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-5 text-xs">
          {/* Barra Rápida: Mover Coluna + Operador + Prioridade + Data Meta */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5 p-3.5 rounded-2xl bg-slate-950 border border-slate-800">
            <div>
              <label className="block text-[10px] font-black uppercase text-cyan-300 mb-1">
                Estágio na Marcenaria
              </label>
              <select
                value={order.production_stage}
                onChange={(e) => onMoveStage(order.$id, e.target.value as ProductionStageKey)}
                className="w-full min-h-[42px] px-2.5 py-2 bg-slate-900 border border-slate-700 rounded-xl text-white font-bold text-xs cursor-pointer"
              >
                {PRODUCTION_STAGE_COLUMNS.map((col) => (
                  <option key={col.key} value={col.key}>
                    {col.title}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-[10px] font-black uppercase text-slate-400 mb-1">
                <User className="w-3 h-3 inline mr-1 text-cyan-400" />
                Marceneiro / Bancada
              </label>
              <input
                type="text"
                value={assignedOperator}
                onChange={(e) => setAssignedOperator(e.target.value)}
                onBlur={() =>
                  persistPatch({ trelloCard: { ...trelloMeta, assignedOperator } })
                }
                placeholder="Nome na bancada..."
                className="w-full min-h-[42px] px-2.5 py-2 bg-slate-900 border border-slate-700 rounded-xl text-white font-bold text-xs"
              />
            </div>

            <div>
              <label className="block text-[10px] font-black uppercase text-slate-400 mb-1">
                Prioridade de Corte
              </label>
              <select
                value={priority}
                onChange={(e) => {
                  const val = e.target.value === "urgent" ? "urgent" : "normal";
                  setPriority(val);
                  persistPatch({ trelloCard: { ...trelloMeta, priority: val } });
                }}
                className="w-full min-h-[42px] px-2.5 py-2 bg-slate-900 border border-slate-700 rounded-xl text-white font-bold text-xs cursor-pointer"
              >
                <option value="normal">🟢 Fila Normal</option>
                <option value="urgent">🔴 URGENTE</option>
              </select>
            </div>

            <div>
              <label className="block text-[10px] font-black uppercase text-slate-400 mb-1">
                Meta de Prontidão
              </label>
              <input
                type="date"
                value={dueDate}
                onChange={(e) => {
                  setDueDate(e.target.value);
                  persistPatch({ trelloCard: { ...trelloMeta, dueDate: e.target.value } });
                }}
                className="w-full min-h-[42px] px-2.5 py-2 bg-slate-900 border border-slate-700 rounded-xl text-white font-mono text-xs"
              />
            </div>
          </div>

          {/* Observação Crítica do Pedido */}
          {summary.customerNotes && (
            <div className="p-3.5 rounded-2xl bg-amber-500/20 border-2 border-amber-400 space-y-1">
              <div className="font-black text-amber-300 uppercase text-[11px] flex items-center gap-1.5">
                <AlertTriangle className="w-4 h-4 shrink-0" />
                <span>ATENÇÃO MARCENARIA — OBSERVAÇÃO DO PEDIDO</span>
              </div>
              <p className="text-sm font-extrabold text-white">{summary.customerNotes}</p>
            </div>
          )}

          {/* Lista Técnica de Todos os Gabinetes do Pedido */}
          <div className="space-y-3">
            <h3 className="font-black uppercase text-xs tracking-wider text-emerald-400 flex items-center gap-1.5">
              <Package className="w-4 h-4" />
              <span>Especificações de Corte & Itens do Pedido ({order.items.length})</span>
            </h3>

            {order.items.map((it, idx) => {
              const itemSum = summary.itemsSummary[idx] || summary.itemsSummary[0];
              const sheet = order.manufacturing_sheets[idx] || order.manufacturing_sheets[0] || {};
              const resolved = resolveKitEquipmentSummary({
                kitItemsSnapshot: (it.kit_items_snapshot as any) || sheet.kitItemsSnapshot || null,
                monitorName: it.monitor_name,
                printerName: it.printer_name,
                readerName: it.reader_name,
              });
              const checklistItems =
                Array.isArray(it.delivery_checklist) && it.delivery_checklist.length > 0
                  ? it.delivery_checklist
                  : Array.isArray(sheet.deliveryChecklist) && sheet.deliveryChecklist.length > 0
                  ? sheet.deliveryChecklist
                  : buildOrderDeliveryChecklist({
                      cabinetName: it.cabinet_name,
                      colorName: it.color_name,
                      quantity: it.quantity,
                      kitItemsSnapshot: (it.kit_items_snapshot as any) || sheet.kitItemsSnapshot || null,
                      monitorName: it.monitor_name,
                      printerName: it.printer_name,
                      readerName: it.reader_name,
                      includeAssemblyService: itemSum?.hasAssembly,
                    });

              const toDeliver = checklistItems.filter((c: any) => c.included);
              const notToDeliver = checklistItems.filter((c: any) => !c.included);

              return (
                <div
                  key={it.$id || idx}
                  className="p-3.5 rounded-2xl bg-slate-950 border border-slate-800 space-y-3"
                >
                  <div className="flex items-start gap-3">
                    {itemSum?.imageUrl && (
                      <button
                        type="button"
                        onClick={() => onZoomPhoto(itemSum.imageUrl, it.cabinet_name)}
                        className="w-20 h-20 rounded-xl bg-white p-1 border border-slate-700 shrink-0 cursor-zoom-in"
                      >
                        <img
                          src={itemSum.imageUrl}
                          alt={it.cabinet_name}
                          onError={(e) =>
                            handleCabinetImageError(e, it.cabinet_name, it.color_name)
                          }
                          className="w-full h-full object-contain"
                        />
                      </button>
                    )}

                    <div className="flex-1 min-w-0 space-y-1.5">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="px-2.5 py-0.5 rounded-lg bg-rose-600/90 text-white font-black text-xs">
                          {it.quantity}x UNIDADE(S)
                        </span>
                        <span className="font-black text-sm sm:text-base text-white">
                          {it.cabinet_name}
                        </span>
                      </div>

                      <div className="flex items-center gap-2 flex-wrap">
                        {itemSum && (
                          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-slate-900 border border-slate-700 font-black text-white">
                            <ColorSwatchDot swatch={itemSum.color} />
                            <span>Cor: {itemSum.color.label}</span>
                          </span>
                        )}
                        <span className="px-2.5 py-1 rounded-lg bg-indigo-500/20 border border-indigo-500/40 text-indigo-200 font-bold">
                          {itemSum?.kitModeLabel}
                        </span>
                        {sheet?.dimensionsMm?.heightMm && (
                          <span className="px-2.5 py-1 rounded-lg bg-slate-900 border border-slate-800 text-slate-300 font-mono">
                            {sheet.dimensionsMm.heightMm} × {sheet.dimensionsMm.widthMm} ×{" "}
                            {sheet.dimensionsMm.depthMm} mm
                          </span>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Tela / Impressora / Leitor */}
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                    <div
                      className={`p-2.5 rounded-xl border ${
                        resolved.isKit && !resolved.hasMonitorInKit
                          ? "bg-rose-950/60 border-rose-500/60"
                          : "bg-slate-900 border-slate-800"
                      }`}
                    >
                      <span className="text-[10px] font-black uppercase text-cyan-400 flex items-center gap-1 mb-0.5">
                        <Monitor className="w-3.5 h-3.5" />
                        <span>Tela / Recorte CNC</span>
                      </span>
                      <p className="font-extrabold text-white">{itemSum?.monitorLabel}</p>
                      {sheet?.screenSpecs?.screenCutoutMm && (
                        <p className="text-[10px] text-cyan-200 font-mono mt-0.5">
                          Recorte: {sheet.screenSpecs.screenCutoutMm}
                        </p>
                      )}
                    </div>

                    <div
                      className={`p-2.5 rounded-xl border ${
                        resolved.isKit && !resolved.hasPrinterInKit
                          ? "bg-rose-950/60 border-rose-500/60"
                          : "bg-slate-900 border-slate-800"
                      }`}
                    >
                      <span className="text-[10px] font-black uppercase text-emerald-400 flex items-center gap-1 mb-0.5">
                        <Printer className="w-3.5 h-3.5" />
                        <span>Impressora / Berço</span>
                      </span>
                      <p className="font-extrabold text-white">{itemSum?.printerLabel}</p>
                      {sheet?.printerSpecs?.slotOpeningMm && (
                        <p className="text-[10px] text-slate-300 font-mono mt-0.5">
                          {sheet.printerSpecs.slotOpeningMm}
                        </p>
                      )}
                    </div>

                    <div className="p-2.5 rounded-xl border bg-slate-900 border-slate-800">
                      <span className="text-[10px] font-black uppercase text-purple-300 block mb-0.5">
                        Leitor / Pinpad / Segurança
                      </span>
                      <p className="font-extrabold text-white">{itemSum?.readerOrPinpadLabel}</p>
                      {sheet?.securityLock && (
                        <p className="text-[10px] text-slate-400 mt-0.5">{sheet.securityLock}</p>
                      )}
                    </div>
                  </div>

                  {/* Nota Técnica do Item */}
                  {itemSum?.itemNote && (
                    <div className="p-2.5 rounded-xl bg-amber-950/40 border border-amber-500/45 text-amber-200 font-bold">
                      📌 Nota Técnica do Item: {itemSum.itemNote}
                    </div>
                  )}

                  {/* Entregar vs NÃO Entregar */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <div className="p-2.5 rounded-xl bg-emerald-950/25 border border-emerald-500/35 space-y-1">
                      <span className="font-black uppercase text-[10px] text-emerald-300 flex items-center gap-1">
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        <span>Separar & Enviar ({toDeliver.length})</span>
                      </span>
                      <ul className="space-y-0.5 text-[11px] text-slate-200">
                        {toDeliver.map((c: any, ci: number) => (
                          <li key={c.id || ci}>
                            ✓ <strong>{c.quantity || 1}x</strong> {c.name}
                          </li>
                        ))}
                      </ul>
                    </div>

                    {notToDeliver.length > 0 && (
                      <div className="p-2.5 rounded-xl bg-rose-950/35 border-2 border-rose-500/50 space-y-1">
                        <span className="font-black uppercase text-[10px] text-rose-300 flex items-center gap-1">
                          <XCircle className="w-3.5 h-3.5" />
                          <span>NÃO ENVIAR (Removidos do Kit)</span>
                        </span>
                        <ul className="space-y-0.5 text-[11px] text-rose-200 font-bold">
                          {notToDeliver.map((c: any, ri: number) => (
                            <li key={c.id || ri}>✕ {c.name}</li>
                          ))}
                        </ul>
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>

          {/* Instruções O.S. + Fotos/Vídeos da Execução */}
          <div className="p-4 rounded-2xl bg-slate-950 border border-slate-800 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-black uppercase text-[11px] text-cyan-300 flex items-center gap-1.5">
                <FileText className="w-4 h-4" />
                <span>Instruções Técnicas & Fotos da Bancada ({attachments.length})</span>
              </span>
              <input
                ref={photoInputRef}
                type="file"
                accept="image/*,video/*"
                multiple
                className="hidden"
                onChange={(e) => {
                  handleUploadBenchPhoto(e.target.files);
                  e.target.value = "";
                }}
              />
              <button
                type="button"
                disabled={isUploadingPhoto}
                onClick={() => photoInputRef.current?.click()}
                className="min-h-[38px] px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 active:scale-95 disabled:opacity-50 text-white font-black text-[11px] inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Camera className="w-3.5 h-3.5" />
                <span>{isUploadingPhoto ? "Enviando foto..." : "+ Anexar Foto da Bancada"}</span>
              </button>
            </div>

            {exec.technicalHtml ? (
              <div
                className="p-3 rounded-xl bg-slate-900 border border-slate-800 prose prose-invert prose-xs max-w-none"
                dangerouslySetInnerHTML={{ __html: exec.technicalHtml }}
              />
            ) : exec.technicalSummary ? (
              <p className="p-3 rounded-xl bg-slate-900 border border-slate-800 text-slate-200 whitespace-pre-wrap">
                {exec.technicalSummary}
              </p>
            ) : (
              <p className="text-slate-500 italic">Sem instruções HTML extras anexadas pelo escritório.</p>
            )}

            {attachments.length > 0 && (
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 pt-1">
                {attachments.map((att: any) => (
                  <div
                    key={att.id}
                    className="rounded-xl bg-slate-900 border border-slate-800 overflow-hidden p-1.5 space-y-1"
                  >
                    {att.type === "video" ? (
                      <video
                        src={att.url}
                        controls
                        className="w-full h-24 object-contain bg-black rounded-lg"
                      />
                    ) : (
                      <img
                        src={att.url}
                        alt={att.caption || "Foto O.S."}
                        onClick={() => onZoomPhoto(att.url, att.caption || "Foto O.S.")}
                        className="w-full h-24 object-cover rounded-lg cursor-zoom-in"
                      />
                    )}
                    <p className="text-[10px] text-slate-400 truncate">{att.caption || att.fileName}</p>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Checklist Interativo da Bancada */}
          <div className="p-4 rounded-2xl bg-slate-950 border border-slate-800 space-y-3">
            <div className="flex items-center justify-between">
              <span className="font-black uppercase text-[11px] text-emerald-400 flex items-center gap-1.5">
                <CheckSquare className="w-4 h-4" />
                <span>
                  Checklist da Marcenaria ({doneCount}/{checklist.length})
                </span>
              </span>
              <span className="font-mono font-black text-emerald-300">{chkPct}%</span>
            </div>

            <div className="w-full h-2 rounded-full bg-slate-800 overflow-hidden">
              <div
                className={`h-full transition-all duration-300 ${
                  chkPct === 100 ? "bg-emerald-500" : "bg-cyan-500"
                }`}
                style={{ width: `${chkPct}%` }}
              />
            </div>

            <div className="space-y-1.5">
              {checklist.map((item, idx) => (
                <button
                  key={item.id || idx}
                  type="button"
                  onClick={() => handleToggleChecklistItem(idx)}
                  className={`w-full min-h-[44px] p-2.5 rounded-xl border flex items-center justify-between gap-2 text-left transition-all cursor-pointer active:scale-[0.99] ${
                    item.done
                      ? "bg-emerald-950/30 border-emerald-500/40 text-slate-400 line-through"
                      : "bg-slate-900 border-slate-800 text-white hover:border-cyan-500/45"
                  }`}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span
                      className={`w-5 h-5 rounded-md border flex items-center justify-center shrink-0 ${
                        item.done
                          ? "bg-emerald-500 border-emerald-400 text-slate-950 font-black"
                          : "border-slate-600 bg-slate-950"
                      }`}
                    >
                      {item.done ? "✓" : ""}
                    </span>
                    <span className="font-bold text-xs break-words">{item.text}</span>
                  </div>
                </button>
              ))}
            </div>

            <div className="flex items-center gap-2 pt-1">
              <input
                type="text"
                value={newTaskText}
                onChange={(e) => setNewTaskText(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    handleAddChecklistItem();
                  }
                }}
                placeholder="Adicionar etapa no checklist da oficina..."
                className="flex-1 min-h-[42px] px-3 py-2 bg-slate-900 border border-slate-800 rounded-xl text-white text-xs"
              />
              <button
                type="button"
                onClick={handleAddChecklistItem}
                className="min-h-[42px] px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-black text-xs cursor-pointer shrink-0"
              >
                + Adicionar
              </button>
            </div>
          </div>

          {/* Comentários da Oficina */}
          <div className="p-4 rounded-2xl bg-slate-950 border border-slate-800 space-y-3">
            <span className="font-black uppercase text-[11px] text-cyan-400 flex items-center gap-1.5">
              <MessageSquare className="w-4 h-4" />
              <span>Diário da Marcenaria / Comentários ({comments.length})</span>
            </span>

            <div className="flex items-center gap-2">
              <input
                type="text"
                value={newCommentText}
                onChange={(e) => setNewCommentText(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    handleAddComment();
                  }
                }}
                placeholder="Ex: Chapa cortada, aguardando secagem da fita ou conferência..."
                className="flex-1 min-h-[42px] px-3 py-2 bg-slate-900 border border-slate-800 rounded-xl text-white text-xs"
              />
              <button
                type="button"
                onClick={handleAddComment}
                className="min-h-[42px] px-3.5 py-2 rounded-xl bg-cyan-600 hover:bg-cyan-500 text-white font-black text-xs inline-flex items-center gap-1.5 cursor-pointer shrink-0"
              >
                <Send className="w-3.5 h-3.5" />
                <span>Registrar</span>
              </button>
            </div>

            {comments.length > 0 && (
              <div className="space-y-2 max-h-44 overflow-y-auto">
                {comments.map((cmt) => (
                  <div
                    key={cmt.id}
                    className="p-2.5 rounded-xl bg-slate-900 border border-slate-800 flex items-start justify-between gap-2"
                  >
                    <div>
                      <div className="flex items-center gap-2 text-[10px]">
                        <strong className="text-cyan-300">{cmt.author}</strong>
                        <span className="text-slate-500">
                          {new Date(cmt.createdAt).toLocaleString("pt-BR")}
                        </span>
                      </div>
                      <p className="text-xs text-slate-100 mt-0.5">{cmt.text}</p>
                    </div>
                    <button
                      type="button"
                      onClick={async () => {
                        const next = comments.filter((c) => c.id !== cmt.id);
                        setComments(next);
                        await persistPatch({ trelloCard: { ...trelloMeta, comments: next } });
                      }}
                      className="text-slate-500 hover:text-rose-400 p-1 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
