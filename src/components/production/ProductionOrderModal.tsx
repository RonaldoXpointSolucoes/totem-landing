"use client";

import React, { useEffect, useRef, useState } from "react";
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  Camera,
  Check,
  CheckCircle2,
  CheckSquare,
  Clock,
  Cpu,
  Download,
  FileCode2,
  FileText,
  Flame,
  Gauge,
  History,
  Home,
  MapPin,
  MessageSquare,
  Minus,
  Monitor,
  Package,
  Pause,
  Pencil,
  Play,
  Plus,
  Printer,
  QrCode,
  RefreshCw,
  RotateCcw,
  Save,
  Send,
  Square,
  Tag,
  Trash2,
  Truck,
  Upload,
  User,
  UserPlus,
  Users,
  Wrench,
  X,
  XCircle,
  ZoomIn,
} from "lucide-react";
import {
  SanitizedProductionOrder,
  scrubFactorySensitiveHtml,
  scrubFactorySensitiveText,
} from "@/lib/production/sanitizeOrderForProduction";
import {
  PRODUCTION_STAGE_COLUMNS,
  ProductionStageColumnDef,
  ProductionStageKey,
  filterFactoryVisibleColumns,
} from "@/lib/production/productionStages";
import {
  analyzeOrderTraceability,
  DELAY_CAUSE_LABELS,
  DelayIncidentEntry,
  DelayRootCause,
  formatDurationCompact,
  formatDurationVerbose,
  formatOrderTimestampPtBr,
  formatStopwatchHms,
  resolveWorkTimerStats,
} from "@/lib/production/productionAnalytics";
import { OrderForecastResult } from "@/lib/production/productionForecasting";
import {
  ProductionCardAssignee,
  ProductionTeamMember,
} from "@/lib/production/productionTeam";
import {
  extractColorSwatch,
  extractProductionCardSummary,
  handleCabinetImageError,
  resolveCabinetImageUrl,
} from "@/lib/production/cabinetVisuals";
import { resolveCustomTagToneStyle } from "@/lib/production/customTags";
import { ProductionCustomTagIcon } from "./ProductionCustomTagIcon";
import {
  ProductionAuditEntry,
  formatFileBytesShort,
} from "@/lib/production/productionAudit";
import { ColorSwatchDot } from "./ProductionKanbanCard";
import { resolveKitEquipmentSummary, buildOrderDeliveryChecklist } from "@/modules/catalog/kitDefaults";

export interface ProductionOrderModalProps {
  order: SanitizedProductionOrder;
  columns?: ProductionStageColumnDef[];
  teamMembers?: ProductionTeamMember[];
  forecast?: OrderForecastResult;
  operatorDefaultName: string;
  onClose: () => void;
  onOpenPrintOp: (order: SanitizedProductionOrder) => void;
  onMoveStage: (orderId: string, targetStage: ProductionStageKey) => Promise<void>;
  onSaveMetadata: (
    orderId: string,
    payload: {
      trelloCard?: Record<string, any>;
      executionOrderPatch?: Record<string, any>;
      cardFieldsPatch?: Record<string, any>;
      itemsPatch?: any[];
      itemSpecPatch?: Record<string, any>;
    }
  ) => Promise<void>;
  onTimerAction?: (
    orderId: string,
    action: "start" | "pause" | "finish" | "set_start" | "reset",
    opts?: {
      memberId?: string | null;
      memberName?: string | null;
      customStartedAt?: string | null;
      note?: string;
    }
  ) => Promise<void>;
  onUpdateAssignees?: (
    orderId: string,
    assignees: ProductionCardAssignee[]
  ) => Promise<void>;
  onOpenTeamManager?: () => void;
  onZoomPhoto: (photoUrl: string, title: string) => void;
}

type ItemSupplyMode = "cabinet_only" | "full_kit" | "kit_no_monitor" | "kit_no_printer";

interface EditableDeliveryChecklistEntry {
  id: string;
  name: string;
  category: string;
  included: boolean;
  quantity: number;
  badgeLabel: string;
  notes?: string;
}

interface EditableOrderItemDraft {
  $id?: string;
  quantity: number;
  cabinetName: string;
  colorName: string;
  supplyMode: ItemSupplyMode;
  includeAssemblyService: boolean;
  monitorName: string;
  screenCutoutMm: string;
  printerName: string;
  slotOpeningMm: string;
  readerName: string;
  securityLock: string;
  heightMm: string;
  widthMm: string;
  depthMm: string;
  itemNote: string;
  deliveryChecklist: EditableDeliveryChecklistEntry[];
}

const QUICK_CABINET_OPTIONS = [
  "Gabinete de Parede",
  "Gabinete de Balcão",
  "Gabinete de Piso",
];

const QUICK_COLOR_OPTIONS = [
  "Branco TX",
  "Preto Fosco",
  "Black & White (Bicolor)",
];

const QUICK_MONITOR_OPTIONS = [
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

const QUICK_PRINTER_OPTIONS = [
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

const QUICK_READER_OPTIONS = [
  "Sem leitor / Padrão",
  "Com Leitor",
  "Com Leitor + Câmera Embutida",
  "Espaço p/ Leitor",
  "Leitor Bematech",
  "Leitor QR Code 2D Embutido",
  "Espaço Câmera Logitech Brio 100",
  "Suporte Pinpad Universal",
  "Leitor QR + Suporte Pinpad",
];

const QUICK_SHIPPING_OPTIONS = [
  "Retirada na Fábrica",
  "SEDEX (Correios)",
  "PAC (Correios)",
  "Transportadora Rodoviária",
  "Frete Dedicado / Motoboy",
];

function htmlToEditablePlainText(rawHtml?: string | null): string {
  if (!rawHtml) return "";
  const cleaned = scrubFactorySensitiveHtml(rawHtml);
  return scrubFactorySensitiveText(
    cleaned
      .replace(/<br\s*\/?>/gi, "\n")
      .replace(/<\/(p|div|li|h[1-6]|tr)>/gi, "\n")
      .replace(/<li[^>]*>/gi, "• ")
      .replace(/<[^>]+>/g, "")
      .replace(/&nbsp;/gi, " ")
      .replace(/&amp;/gi, "&")
      .replace(/&lt;/gi, "<")
      .replace(/&gt;/gi, ">")
      .replace(/&quot;/gi, '"')
      .replace(/\n{3,}/g, "\n\n")
  );
}

function toDateInputVal(isoOrDate?: string | null): string {
  if (!isoOrDate) return "";
  const raw = String(isoOrDate).trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) return raw;
  const d = new Date(raw);
  if (Number.isNaN(d.getTime())) return "";
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function buildInitialItemsDraft(order: SanitizedProductionOrder): EditableOrderItemDraft[] {
  const sourceItems =
    Array.isArray(order.items) && order.items.length > 0
      ? order.items
      : [
          {
            cabinet_name:
              order.manufacturing_sheets?.[0]?.cabinetModelName || "Gabinete de Parede",
            color_name: order.manufacturing_sheets?.[0]?.colorName || "Branco TX",
            monitor_name: "Tela a Confirmar",
            printer_name: "Sem Impressora",
            reader_name: "Sem leitor / Padrão",
            quantity: 1,
          } as any,
        ];

  return sourceItems.map((it: any, idx: number) => {
    const sheet = order.manufacturing_sheets?.[idx] || order.manufacturing_sheets?.[0] || {};
    const kitSnap = (it.kit_items_snapshot as any) || sheet.kitItemsSnapshot || null;
    const resolved = resolveKitEquipmentSummary({
      kitItemsSnapshot: kitSnap,
      monitorName: it.monitor_name,
      printerName: it.printer_name,
      readerName: it.reader_name,
    });

    let supplyMode: ItemSupplyMode = "cabinet_only";
    if (resolved.isKit) {
      if (!resolved.hasMonitorInKit) supplyMode = "kit_no_monitor";
      else if (!resolved.hasPrinterInKit) supplyMode = "kit_no_printer";
      else supplyMode = "full_kit";
    }

    const includeAssembly = Boolean(
      sheet?.includeAssemblyService ||
        String(sheet?.assemblyService || "").includes("Montagem Especializada") ||
        String(it?.monitor_name || "").includes("100% Montado")
    );

    const rawScreenName =
      (typeof sheet?.screenSpecs === "object"
        ? sheet.screenSpecs?.monitorName
        : sheet?.screenSpecs) ||
      resolved.cutoutMonitorName ||
      String(it.monitor_name || "")
        .replace(/^Kit de Montagem\s*[—-]\s*/i, "")
        .replace(/\s*\(Fura[çc][ãa]o[^)]*\)\s*/gi, "")
        .trim() ||
      "Tela a Confirmar";

    const rawPrinterName =
      (typeof sheet?.printerSpecs === "object"
        ? sheet.printerSpecs?.printerName
        : sheet?.printerSpecs) ||
      resolved.cutoutPrinterName ||
      String(it.printer_name || "")
        .replace(/\s*\(Kit\)\s*$/i, "")
        .replace(/\s*\(Suporte[^)]*\)\s*/gi, "")
        .trim() ||
      "Sem Impressora";

    const rawReaderName =
      String(
        (resolved.hasReader ? resolved.readerDisplay : it.reader_name) ||
          sheet?.scannerSpecs ||
          "Sem leitor / Padrão"
      ).trim() || "Sem leitor / Padrão";

    const checklistSource =
      Array.isArray(it.delivery_checklist) && it.delivery_checklist.length > 0
        ? it.delivery_checklist
        : Array.isArray(sheet.deliveryChecklist) && sheet.deliveryChecklist.length > 0
        ? sheet.deliveryChecklist
        : buildOrderDeliveryChecklist({
            cabinetName: it.cabinet_name,
            colorName: it.color_name,
            quantity: it.quantity || 1,
            kitItemsSnapshot: kitSnap,
            monitorName: it.monitor_name,
            printerName: it.printer_name,
            readerName: it.reader_name,
            includeAssemblyService: includeAssembly,
          });

    return {
      ...(it.$id ? { $id: String(it.$id) } : {}),
      quantity: Math.max(1, Number(it.quantity) || 1),
      cabinetName: String(it.cabinet_name || sheet.cabinetModelName || "Gabinete de Parede"),
      colorName: String(it.color_name || sheet.colorName || "Branco TX"),
      supplyMode,
      includeAssemblyService: includeAssembly,
      monitorName: String(rawScreenName),
      screenCutoutMm: String(
        (typeof sheet?.screenSpecs === "object" ? sheet.screenSpecs?.screenCutoutMm : "") || ""
      ),
      printerName: String(rawPrinterName),
      slotOpeningMm: String(
        (typeof sheet?.printerSpecs === "object" ? sheet.printerSpecs?.slotOpeningMm : "") || ""
      ),
      readerName: rawReaderName,
      securityLock: String(sheet?.securityLock || ""),
      heightMm: String(sheet?.dimensionsMm?.heightMm ?? ""),
      widthMm: String(sheet?.dimensionsMm?.widthMm ?? ""),
      depthMm: String(sheet?.dimensionsMm?.depthMm ?? ""),
      itemNote: scrubFactorySensitiveText(
        sheet?.customizationNotes || sheet?.customerNotes || sheet?.customNotes || ""
      ),
      deliveryChecklist: checklistSource.map((c: any, ci: number) => ({
        id: String(c?.id || `chk_del_${idx}_${ci}`),
        name: String(c?.name || "Item"),
        category: String(c?.category || "custom"),
        included: Boolean(c?.included),
        quantity: Math.max(1, Number(c?.quantity) || 1),
        badgeLabel: String(c?.badgeLabel || (c?.included ? "ENVIAR" : "NÃO ENVIAR")),
        ...(c?.notes ? { notes: String(c.notes) } : {}),
      })),
    };
  });
}

function toDatetimeLocalValue(iso: string | null | undefined): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(
    d.getHours()
  )}:${pad(d.getMinutes())}`;
}

export function ProductionOrderModal({
  order,
  columns,
  teamMembers = [],
  forecast,
  operatorDefaultName,
  onClose,
  onOpenPrintOp,
  onMoveStage,
  onSaveMetadata,
  onTimerAction,
  onUpdateAssignees,
  onOpenTeamManager,
  onZoomPhoto,
}: ProductionOrderModalProps) {
  const stageColumns = filterFactoryVisibleColumns(
    columns && columns.length > 0 ? columns : PRODUCTION_STAGE_COLUMNS
  );
  const rawTimerStats = resolveWorkTimerStats(order);
  const [liveNowMs, setLiveNowMs] = useState<number>(() => Date.now());

  useEffect(() => {
    if (!rawTimerStats.isRunning) return;
    setLiveNowMs(Date.now());
    const interval = setInterval(() => setLiveNowMs(Date.now()), 1000);
    return () => clearInterval(interval);
  }, [rawTimerStats.isRunning, rawTimerStats.runningSinceIso]);

  const timerStats = rawTimerStats.isRunning
    ? resolveWorkTimerStats(order, liveNowMs)
    : rawTimerStats;
  const trace = analyzeOrderTraceability(
    order,
    stageColumns,
    rawTimerStats.isRunning ? liveNowMs : undefined
  );
  const summary = extractProductionCardSummary(order);
  const addr = order.delivery_address || {};
  const exec = addr.executionOrder || {};
  const trelloMeta = exec.trelloCard || {};

  const activeTeamMembers = teamMembers.filter((m) => m.active !== false);
  const cardAssignees = trace.assignedMembers;
  const [timerOperatorId, setTimerOperatorId] = useState<string>(
    timerStats.timer.activeMemberId || cardAssignees[0]?.memberId || ""
  );
  const [customStartInput, setCustomStartInput] = useState<string>(
    toDatetimeLocalValue(timerStats.startedAtIso)
  );
  useEffect(() => {
    setCustomStartInput(toDatetimeLocalValue(timerStats.startedAtIso));
  }, [timerStats.startedAtIso]);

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
  const [cutFiles, setCutFiles] = useState<any[]>(
    Array.isArray(exec.cutFiles) ? exec.cutFiles : []
  );
  const [isUploadingCutFiles, setIsUploadingCutFiles] = useState(false);
  const [isCutDropActive, setIsCutDropActive] = useState(false);
  const cutFileInputRef = useRef<HTMLInputElement | null>(null);
  const [delayCause, setDelayCause] = useState<DelayRootCause>(
    (exec.delayCause as DelayRootCause) || "none"
  );
  const [delayIncidents, setDelayIncidents] = useState<DelayIncidentEntry[]>(
    Array.isArray(exec.delayIncidents) ? exec.delayIncidents : []
  );
  const [incidentCause, setIncidentCause] = useState<DelayRootCause>(
    exec.delayCause && exec.delayCause !== "none"
      ? (exec.delayCause as DelayRootCause)
      : "technical_failure"
  );
  const [incidentReason, setIncidentReason] = useState("");
  const [isSaving, setIsSaving] = useState(false);
  const [saveToast, setSaveToast] = useState<string | null>(null);
  const [isUploadingPhoto, setIsUploadingPhoto] = useState(false);
  const photoInputRef = useRef<HTMLInputElement | null>(null);

  // Estados editáveis completos de todos os campos do Card
  const [customerNameDraft, setCustomerNameDraft] = useState<string>(() =>
    scrubFactorySensitiveText(order.customer_name) || "Cliente"
  );
  const [entryDateDraft, setEntryDateDraft] = useState<string>(() =>
    toDateInputVal(addr.originalEntryDate || order.$createdAt)
  );
  const [shippingNameDraft, setShippingNameDraft] = useState<string>(() =>
    scrubFactorySensitiveText(order.shipping_method?.name || summary.deliveryLabel)
  );
  const [shippingCarrierDraft, setShippingCarrierDraft] = useState<string>(() =>
    scrubFactorySensitiveText(order.shipping_method?.carrier || "")
  );
  const [cepDraft, setCepDraft] = useState<string>(() => String(addr.cep || ""));
  const [streetDraft, setStreetDraft] = useState<string>(() => String(addr.street || ""));
  const [numberDraft, setNumberDraft] = useState<string>(() => String(addr.number || ""));
  const [complementDraft, setComplementDraft] = useState<string>(() =>
    scrubFactorySensitiveText(addr.complement || "")
  );
  const [neighborhoodDraft, setNeighborhoodDraft] = useState<string>(() =>
    String(addr.neighborhood || "")
  );
  const [cityDraft, setCityDraft] = useState<string>(() => String(addr.city || ""));
  const [stateDraft, setStateDraft] = useState<string>(() => String(addr.state || ""));
  const [showFullAddressFields, setShowFullAddressFields] = useState<boolean>(false);
  const [isLookingUpCep, setIsLookingUpCep] = useState<boolean>(false);

  const [customerNotesDraft, setCustomerNotesDraft] = useState<string>(() =>
    scrubFactorySensitiveText(addr.customerNotes || summary.customerNotes || "")
  );
  const [technicalSummaryDraft, setTechnicalSummaryDraft] = useState<string>(() =>
    exec.technicalSummary
      ? scrubFactorySensitiveText(exec.technicalSummary)
      : exec.plainSummary
      ? scrubFactorySensitiveText(exec.plainSummary)
      : htmlToEditablePlainText(exec.technicalHtml || exec.odooDescriptionHtml)
  );
  const [itemsDraft, setItemsDraft] = useState<EditableOrderItemDraft[]>(() =>
    buildInitialItemsDraft(order)
  );
  const [isCardFormDirty, setIsCardFormDirty] = useState<boolean>(false);
  const [newDeliveryItemText, setNewDeliveryItemText] = useState<Record<number, string>>({});
  const [editingCommentId, setEditingCommentId] = useState<string | null>(null);
  const [editingCommentText, setEditingCommentText] = useState<string>("");

  // Re-sincroniza ao trocar de card (mas preserva rascunho enquanto o usuário estiver editando o mesmo card)
  useEffect(() => {
    const a = order.delivery_address || {};
    const e = a.executionOrder || {};
    const s = extractProductionCardSummary(order);
    setCustomerNameDraft(scrubFactorySensitiveText(order.customer_name) || "Cliente");
    setEntryDateDraft(toDateInputVal(a.originalEntryDate || order.$createdAt));
    setShippingNameDraft(
      scrubFactorySensitiveText(order.shipping_method?.name || s.deliveryLabel)
    );
    setShippingCarrierDraft(scrubFactorySensitiveText(order.shipping_method?.carrier || ""));
    setCepDraft(String(a.cep || ""));
    setStreetDraft(String(a.street || ""));
    setNumberDraft(String(a.number || ""));
    setComplementDraft(scrubFactorySensitiveText(a.complement || ""));
    setNeighborhoodDraft(String(a.neighborhood || ""));
    setCityDraft(String(a.city || ""));
    setStateDraft(String(a.state || ""));
    setCustomerNotesDraft(scrubFactorySensitiveText(a.customerNotes || s.customerNotes || ""));
    setTechnicalSummaryDraft(
      e.technicalSummary
        ? scrubFactorySensitiveText(e.technicalSummary)
        : e.plainSummary
        ? scrubFactorySensitiveText(e.plainSummary)
        : htmlToEditablePlainText(e.technicalHtml || e.odooDescriptionHtml)
    );
    setItemsDraft(buildInitialItemsDraft(order));
    setIsCardFormDirty(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [order.$id]);

  useEffect(() => {
    setAttachments(Array.isArray(exec.attachments) ? exec.attachments : []);
    setCutFiles(Array.isArray(exec.cutFiles) ? exec.cutFiles : []);
  }, [order.$id, exec.attachments, exec.cutFiles]);

  const cardAuditLog: ProductionAuditEntry[] = Array.isArray(exec.auditLog)
    ? exec.auditLog
    : [];

  const handleChangeDelayCause = async (nextCause: DelayRootCause) => {
    setDelayCause(nextCause);
    await persistPatch({ executionOrderPatch: { delayCause: nextCause } });
  };

  const handleAddDelayIncident = async () => {
    const reason = incidentReason.trim();
    if (!reason) return;
    const nextEntry: DelayIncidentEntry = {
      id: `dly_${Date.now()}`,
      cause: incidentCause,
      reason,
      stageKey: trace.currentStageKey,
      stageTitle: trace.currentStageTitle,
      createdAt: new Date().toISOString(),
      actor: assignedOperator.trim() || operatorDefaultName || "Marcenaria CNC",
    };
    const nextIncidents = [nextEntry, ...delayIncidents];
    const nextCause = delayCause === "none" && incidentCause !== "none" ? incidentCause : delayCause;
    setIncidentReason("");
    setDelayIncidents(nextIncidents);
    setDelayCause(nextCause);
    await persistPatch({
      executionOrderPatch: {
        delayCause: nextCause,
        delayIncidents: nextIncidents,
      },
    });
  };

  const handleRemoveDelayIncident = async (incidentId: string) => {
    const nextIncidents = delayIncidents.filter((item) => item.id !== incidentId);
    setDelayIncidents(nextIncidents);
    await persistPatch({
      executionOrderPatch: { delayIncidents: nextIncidents },
    });
  };

  const doneCount = checklist.filter((c) => c.done).length;
  const chkPct = checklist.length > 0 ? Math.round((doneCount / checklist.length) * 100) : 0;

  const persistPatch = async (
    patch: {
      trelloCard?: Record<string, any>;
      executionOrderPatch?: Record<string, any>;
      cardFieldsPatch?: Record<string, any>;
      itemsPatch?: any[];
    },
    toastText?: string
  ) => {
    setIsSaving(true);
    try {
      await onSaveMetadata(order.$id, patch);
      if (toastText) {
        setSaveToast(toastText);
        setTimeout(() => setSaveToast(null), 2600);
      }
    } finally {
      setIsSaving(false);
    }
  };

  const markDirty = () => {
    if (!isCardFormDirty) setIsCardFormDirty(true);
  };

  const updateItemDraft = (
    idx: number,
    updater: (prev: EditableOrderItemDraft) => EditableOrderItemDraft
  ) => {
    setItemsDraft((curr) => curr.map((item, i) => (i === idx ? updater(item) : item)));
    setIsCardFormDirty(true);
  };

  const regenerateItemDeliveryChecklist = (item: EditableOrderItemDraft): EditableDeliveryChecklistEntry[] => {
    const isKit = item.supplyMode !== "cabinet_only";
    const built = buildOrderDeliveryChecklist({
      cabinetName: item.cabinetName,
      colorName: item.colorName,
      quantity: item.quantity,
      monitorName:
        !isKit
          ? item.monitorName
          : item.supplyMode === "kit_no_monitor"
          ? "SEM TELA NO KIT"
          : `Kit de Montagem — ${item.monitorName}`,
      printerName:
        !isKit
          ? item.printerName
          : item.supplyMode === "kit_no_printer"
          ? "Sem Impressora (Gabinete Liso)"
          : `${item.printerName} (Kit)`,
      readerName: item.readerName,
      includeAssemblyService: item.includeAssemblyService,
    });
    return built.map((c: any, ci: number) => ({
      id: String(c?.id || `chk_regen_${ci}_${Date.now()}`),
      name: String(c?.name || "Item"),
      category: String(c?.category || "custom"),
      included: Boolean(c?.included),
      quantity: Math.max(1, Number(c?.quantity) || 1),
      badgeLabel: String(c?.badgeLabel || (c?.included ? "ENVIAR" : "NÃO ENVIAR")),
      ...(c?.notes ? { notes: String(c.notes) } : {}),
    }));
  };

  const handleLookupCep = async () => {
    const digits = cepDraft.replace(/\D/g, "");
    if (digits.length !== 8) return;
    setIsLookingUpCep(true);
    try {
      const res = await fetch(`https://viacep.com.br/ws/${digits}/json/`);
      const data = await res.json();
      if (data && !data.erro) {
        if (data.logradouro) setStreetDraft(data.logradouro);
        if (data.bairro) setNeighborhoodDraft(data.bairro);
        if (data.localidade) setCityDraft(data.localidade);
        if (data.uf) setStateDraft(data.uf);
        setIsCardFormDirty(true);
      }
    } catch {
      // Silencioso se offline
    } finally {
      setIsLookingUpCep(false);
    }
  };

  const handleSaveAllCardFields = async () => {
    await persistPatch(
      {
        trelloCard: {
          ...trelloMeta,
          assignedOperator,
          priority,
          dueDate,
          checklist,
          comments,
        },
        cardFieldsPatch: {
          customerName: customerNameDraft.trim() || "Cliente",
          originalEntryDate: entryDateDraft ? `${entryDateDraft}T12:00:00.000Z` : null,
          customerNotes: customerNotesDraft,
          technicalSummary: technicalSummaryDraft,
          shippingMethod: {
            name: shippingNameDraft.trim() || "A Definir",
            carrier: shippingCarrierDraft.trim(),
          },
          deliveryAddress: {
            cep: cepDraft.trim(),
            street: streetDraft.trim(),
            number: numberDraft.trim(),
            complement: complementDraft.trim(),
            neighborhood: neighborhoodDraft.trim(),
            city: cityDraft.trim(),
            state: stateDraft.trim().toUpperCase(),
          },
        },
        itemsPatch: itemsDraft.map((it) => ({
          ...(it.$id ? { $id: it.$id } : {}),
          quantity: Math.max(1, Number(it.quantity) || 1),
          cabinetName: it.cabinetName.trim() || "Gabinete de Parede",
          colorName: it.colorName.trim() || "Branco TX",
          supplyMode: it.supplyMode,
          includeAssemblyService: it.includeAssemblyService,
          monitorName: it.monitorName.trim() || "Tela a Confirmar",
          screenCutoutMm: it.screenCutoutMm.trim(),
          printerName: it.printerName.trim() || "Sem Impressora",
          slotOpeningMm: it.slotOpeningMm.trim(),
          readerName: it.readerName.trim() || "Sem leitor / Padrão",
          securityLock: it.securityLock.trim(),
          dimensionsMm: {
            heightMm: it.heightMm.trim(),
            widthMm: it.widthMm.trim(),
            depthMm: it.depthMm.trim(),
          },
          itemNote: it.itemNote.trim(),
          deliveryChecklist: it.deliveryChecklist,
        })),
      },
      "✅ Todos os campos do card foram salvos!"
    );
    setIsCardFormDirty(false);
  };

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") {
        e.preventDefault();
        void handleSaveAllCardFields();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    customerNameDraft,
    entryDateDraft,
    shippingNameDraft,
    shippingCarrierDraft,
    cepDraft,
    streetDraft,
    numberDraft,
    complementDraft,
    neighborhoodDraft,
    cityDraft,
    stateDraft,
    customerNotesDraft,
    technicalSummaryDraft,
    itemsDraft,
    assignedOperator,
    priority,
    dueDate,
    checklist,
    comments,
  ]);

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

  const handleUploadCutFiles = async (files: FileList | File[] | null) => {
    const fileArr = files ? Array.from(files) : [];
    if (fileArr.length === 0) return;
    setIsUploadingCutFiles(true);
    try {
      const added: any[] = [];
      for (const file of fileArr) {
        const fd = new FormData();
        fd.append("file", file);
        fd.append("fileCategory", "cut_file");
        fd.append("orderId", order.$id || "");
        fd.append("orderNumber", order.order_number || "OP");
        fd.append("customerName", order.customer_name || "");
        fd.append("cabinetName", summary.itemsSummary[0]?.cabinetName || "");
        fd.append("colorName", summary.itemsSummary[0]?.color.label || "");
        fd.append("monitorName", summary.itemsSummary[0]?.monitorShortLabel || "");
        fd.append("printerName", summary.itemsSummary[0]?.printerShortLabel || "");
        fd.append("operatorName", assignedOperator.trim() || operatorDefaultName || "Marcenaria CNC");
        fd.append("caption", file.name);
        const res = await fetch("/api/production/media", { method: "POST", body: fd });
        const json = await res.json();
        if (json.ok && json.attachment) {
          added.push(json.attachment);
        }
      }
      if (added.length > 0) {
        const nextCutFiles = [...added, ...cutFiles];
        setCutFiles(nextCutFiles);
        await persistPatch({ executionOrderPatch: { cutFiles: nextCutFiles } });
      }
    } finally {
      setIsUploadingCutFiles(false);
    }
  };

  const handleRemoveCutFile = async (fileId: string) => {
    const matchesTarget = (cf: any) => {
      if (!cf) return false;
      const candidateId = String(
        cf.id || `${cf.fileName || cf.caption || "arquivo-corte.dxf"}_${cf.createdAt || ""}`
      );
      return (
        candidateId === fileId ||
        String(cf.storageFileId || "") === fileId ||
        String(cf.fileName || "") === fileId
      );
    };
    const nextCutFiles = cutFiles.filter((cf) => !matchesTarget(cf));
    const nextAttachments = attachments.filter(
      (att) =>
        !(
          (att?.category === "cut_file" || att?.type === "cut_file") &&
          matchesTarget(att)
        )
    );
    setCutFiles(nextCutFiles);
    if (nextAttachments.length !== attachments.length) {
      setAttachments(nextAttachments);
    }
    await persistPatch({
      executionOrderPatch: {
        cutFiles: nextCutFiles,
        ...(nextAttachments.length !== attachments.length
          ? { attachments: nextAttachments }
          : {}),
      },
    });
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

        {/* Cabeçalho Técnico (Edição Direta e Sem Preços/Telefones) */}
        <div className="px-4 sm:px-6 py-3.5 sm:py-4 border-b border-slate-800 bg-slate-950 flex items-start justify-between gap-3 shrink-0">
          <div className="space-y-1.5 min-w-0 flex-1">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="px-2.5 py-0.5 rounded-lg bg-cyan-500/20 border border-cyan-400/50 text-cyan-200 font-mono font-black text-xs">
                {order.order_number}
              </span>
              <span
                className={`px-2.5 py-0.5 rounded-lg font-black text-xs border ${
                  itemsDraft.reduce((a, b) => a + (Number(b.quantity) || 1), 0) > 1
                    ? "bg-rose-600 text-white border-amber-300"
                    : "bg-slate-800 text-slate-200 border-slate-700"
                }`}
              >
                {itemsDraft.reduce((a, b) => a + (Number(b.quantity) || 1), 0)}{" "}
                {itemsDraft.reduce((a, b) => a + (Number(b.quantity) || 1), 0) > 1
                  ? "UNIDADES"
                  : "UNIDADE"}
              </span>
              {!order.is_payment_confirmed && (
                <span className="px-2 py-0.5 rounded-lg bg-orange-500 text-slate-950 font-black text-[10px] uppercase">
                  AGUARDANDO LIBERAÇÃO — NÃO CORTAR
                </span>
              )}
              {isSaving && (
                <span className="text-[11px] font-bold text-emerald-400 animate-pulse">
                  • Salvando...
                </span>
              )}
              {saveToast && !isSaving && (
                <span className="px-2 py-0.5 rounded-lg bg-emerald-500/20 border border-emerald-400/50 text-[11px] font-black text-emerald-300">
                  {saveToast}
                </span>
              )}
            </div>

            <div className="flex items-center gap-2">
              <input
                type="text"
                value={customerNameDraft}
                onChange={(e) => {
                  setCustomerNameDraft(e.target.value);
                  markDirty();
                }}
                placeholder="Nome do cliente / identificação do card..."
                aria-label="Nome do cliente ou título do card"
                className="w-full max-w-xl px-2.5 py-1 rounded-xl bg-slate-900/80 hover:bg-slate-900 focus:bg-slate-900 border border-slate-700/80 focus:border-cyan-400 text-base sm:text-xl font-black text-white leading-tight focus:outline-none transition-colors"
              />
            </div>

            <div className="flex items-center gap-2 flex-wrap text-xs text-slate-400">
              <span className="inline-flex items-center gap-1 text-cyan-300 font-bold">
                {/retirada|f[áa]brica|local/i.test(shippingNameDraft) ? (
                  <Home className="w-3.5 h-3.5" />
                ) : (
                  <Truck className="w-3.5 h-3.5" />
                )}
                <span>{shippingNameDraft || "A Definir"}</span>
              </span>
              {(cityDraft || stateDraft || cepDraft) && (
                <span>
                  • 📍 {cityDraft || "—"}/{stateDraft || "SP"} (CEP {cepDraft || "—"})
                </span>
              )}
              <button
                type="button"
                onClick={() => setShowFullAddressFields((v) => !v)}
                className="px-2 py-0.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-cyan-200 border border-slate-700 font-bold text-[11px] inline-flex items-center gap-1 cursor-pointer"
              >
                <MapPin className="w-3 h-3" />
                <span>{showFullAddressFields ? "Recolher Endereço" : "Editar Frete & Endereço"}</span>
              </button>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0 flex-wrap justify-end">
            <button
              type="button"
              onClick={() => void handleSaveAllCardFields()}
              disabled={isSaving}
              className={`min-h-[42px] px-3.5 py-2 rounded-xl font-black text-xs inline-flex items-center gap-1.5 cursor-pointer shadow-md transition-all active:scale-95 ${
                isCardFormDirty
                  ? "bg-amber-500 hover:bg-amber-400 text-slate-950 ring-2 ring-amber-300 animate-pulse"
                  : "bg-cyan-600 hover:bg-cyan-500 text-white"
              }`}
              title="Salvar todas as alterações deste card (Atalho: Ctrl+S)"
            >
              <Save className="w-4 h-4" />
              <span>{isSaving ? "Salvando..." : isCardFormDirty ? "Salvar Alterações" : "Salvar Card"}</span>
            </button>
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
                {stageColumns.map((col) => (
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

          {/* Dados de Entrega, Endereço Completo, Data de Entrada & Observação do Pedido (Edição Simples) */}
          <div className="p-4 rounded-2xl bg-slate-950 border border-slate-800 space-y-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-black uppercase text-[11px] text-cyan-300 flex items-center gap-1.5">
                <Truck className="w-4 h-4" />
                <span>Logística, Data de Entrada & Observação do Card</span>
              </span>
              <button
                type="button"
                onClick={() => setShowFullAddressFields((v) => !v)}
                className="px-2.5 py-1 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-700 text-slate-200 font-bold text-[11px] cursor-pointer"
              >
                {showFullAddressFields
                  ? "Ocultar campos de rua/bairro"
                  : "Mostrar endereço completo (Rua, Nº, Bairro, CEP)"}
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
              <div className="sm:col-span-2">
                <label className="block text-[10px] font-black uppercase text-slate-400 mb-1">
                  Modalidade de Entrega / Envio
                </label>
                <div className="flex gap-1.5">
                  <select
                    value={
                      QUICK_SHIPPING_OPTIONS.includes(shippingNameDraft)
                        ? shippingNameDraft
                        : "__custom__"
                    }
                    onChange={(e) => {
                      if (e.target.value !== "__custom__") {
                        setShippingNameDraft(e.target.value);
                        markDirty();
                      }
                    }}
                    className="w-40 min-h-[38px] px-2 py-1.5 rounded-xl bg-slate-900 border border-slate-700 text-cyan-200 font-bold text-xs cursor-pointer shrink-0"
                  >
                    {QUICK_SHIPPING_OPTIONS.map((opt) => (
                      <option key={opt} value={opt}>
                        {opt}
                      </option>
                    ))}
                    <option value="__custom__">Personalizado...</option>
                  </select>
                  <input
                    type="text"
                    value={shippingNameDraft}
                    onChange={(e) => {
                      setShippingNameDraft(e.target.value);
                      markDirty();
                    }}
                    placeholder="Ex: SEDEX / Retirada / Transportadora..."
                    className="flex-1 min-w-0 min-h-[38px] px-2.5 py-1.5 rounded-xl bg-slate-900 border border-slate-700 text-white font-bold text-xs"
                  />
                </div>
              </div>

              <div>
                <label className="block text-[10px] font-black uppercase text-slate-400 mb-1">
                  Cidade / UF Destino
                </label>
                <div className="flex gap-1.5">
                  <input
                    type="text"
                    value={cityDraft}
                    onChange={(e) => {
                      setCityDraft(e.target.value);
                      markDirty();
                    }}
                    placeholder="Cidade"
                    className="flex-1 min-w-0 min-h-[38px] px-2.5 py-1.5 rounded-xl bg-slate-900 border border-slate-700 text-white font-bold text-xs"
                  />
                  <input
                    type="text"
                    value={stateDraft}
                    onChange={(e) => {
                      setStateDraft(e.target.value.toUpperCase().slice(0, 2));
                      markDirty();
                    }}
                    placeholder="UF"
                    maxLength={2}
                    className="w-12 min-h-[38px] px-2 py-1.5 rounded-xl bg-slate-900 border border-slate-700 text-white font-mono font-bold text-xs text-center uppercase"
                  />
                </div>
              </div>

              <div>
                <label className="block text-[10px] font-black uppercase text-slate-400 mb-1">
                  Data de Entrada do Pedido
                </label>
                <input
                  type="date"
                  value={entryDateDraft}
                  onChange={(e) => {
                    setEntryDateDraft(e.target.value);
                    markDirty();
                  }}
                  className="w-full min-h-[38px] px-2.5 py-1.5 rounded-xl bg-slate-900 border border-slate-700 text-white font-mono text-xs"
                />
              </div>
            </div>

            {showFullAddressFields && (
              <div className="p-3 rounded-xl bg-slate-900/80 border border-slate-800 grid grid-cols-1 sm:grid-cols-6 gap-2.5">
                <div className="sm:col-span-2">
                  <label className="block text-[10px] font-bold text-slate-400 mb-1">CEP</label>
                  <div className="flex gap-1.5">
                    <input
                      type="text"
                      value={cepDraft}
                      onChange={(e) => {
                        setCepDraft(e.target.value);
                        markDirty();
                      }}
                      placeholder="00000-000"
                      className="flex-1 min-w-0 min-h-[36px] px-2.5 py-1 rounded-lg bg-slate-950 border border-slate-700 text-white font-mono text-xs"
                    />
                    <button
                      type="button"
                      onClick={() => void handleLookupCep()}
                      disabled={isLookingUpCep}
                      className="px-2.5 py-1 rounded-lg bg-cyan-600/30 hover:bg-cyan-600/50 border border-cyan-500/40 text-cyan-200 font-bold text-[10px] cursor-pointer shrink-0"
                    >
                      {isLookingUpCep ? "..." : "Buscar"}
                    </button>
                  </div>
                </div>
                <div className="sm:col-span-3">
                  <label className="block text-[10px] font-bold text-slate-400 mb-1">
                    Rua / Logradouro
                  </label>
                  <input
                    type="text"
                    value={streetDraft}
                    onChange={(e) => {
                      setStreetDraft(e.target.value);
                      markDirty();
                    }}
                    placeholder="Rua, Avenida..."
                    className="w-full min-h-[36px] px-2.5 py-1 rounded-lg bg-slate-950 border border-slate-700 text-white text-xs"
                  />
                </div>
                <div className="sm:col-span-1">
                  <label className="block text-[10px] font-bold text-slate-400 mb-1">Número</label>
                  <input
                    type="text"
                    value={numberDraft}
                    onChange={(e) => {
                      setNumberDraft(e.target.value);
                      markDirty();
                    }}
                    placeholder="Nº"
                    className="w-full min-h-[36px] px-2.5 py-1 rounded-lg bg-slate-950 border border-slate-700 text-white text-xs"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-[10px] font-bold text-slate-400 mb-1">Bairro</label>
                  <input
                    type="text"
                    value={neighborhoodDraft}
                    onChange={(e) => {
                      setNeighborhoodDraft(e.target.value);
                      markDirty();
                    }}
                    placeholder="Bairro"
                    className="w-full min-h-[36px] px-2.5 py-1 rounded-lg bg-slate-950 border border-slate-700 text-white text-xs"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-[10px] font-bold text-slate-400 mb-1">
                    Complemento / Galpão
                  </label>
                  <input
                    type="text"
                    value={complementDraft}
                    onChange={(e) => {
                      setComplementDraft(e.target.value);
                      markDirty();
                    }}
                    placeholder="Sala, Bloco, Referência..."
                    className="w-full min-h-[36px] px-2.5 py-1 rounded-lg bg-slate-950 border border-slate-700 text-white text-xs"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-[10px] font-bold text-slate-400 mb-1">
                    Transportadora / Obs. Coleta
                  </label>
                  <input
                    type="text"
                    value={shippingCarrierDraft}
                    onChange={(e) => {
                      setShippingCarrierDraft(e.target.value);
                      markDirty();
                    }}
                    placeholder="Ex: Jadlog, Braspress, Correios..."
                    className="w-full min-h-[36px] px-2.5 py-1 rounded-lg bg-slate-950 border border-slate-700 text-white text-xs"
                  />
                </div>
              </div>
            )}

            {/* Observação Crítica do Pedido (Sempre Editável) */}
            <div
              className={`p-3 rounded-xl border transition-colors space-y-1.5 ${
                customerNotesDraft.trim()
                  ? "bg-amber-500/15 border-2 border-amber-400/80"
                  : "bg-slate-900 border-slate-800"
              }`}
            >
              <label className="font-black text-amber-300 uppercase text-[11px] flex items-center gap-1.5">
                <AlertTriangle className="w-4 h-4 shrink-0" />
                <span>Observação Crítica / Alerta para a Marcenaria</span>
              </label>
              <textarea
                rows={2}
                value={customerNotesDraft}
                onChange={(e) => {
                  setCustomerNotesDraft(e.target.value);
                  markDirty();
                }}
                placeholder="Digite qualquer alerta importante deste pedido (ex: furação especial, saída de cabos, urgência de coleta)..."
                className="w-full px-3 py-2 rounded-xl bg-slate-950/90 border border-slate-700 focus:border-amber-400 text-white font-bold text-xs resize-y focus:outline-none"
              />
            </div>

            {/* Faixa Destacada: Etiquetas do Odoo + Acessórios Leitor / Câmera */}
            {(summary.rawOdooTags.length > 0 ||
              summary.hasReader ||
              summary.hasCamera ||
              Number(exec?.odooTaskId) > 0) && (
              <div className="p-3 rounded-xl bg-slate-900/90 border border-indigo-500/35 space-y-2">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <span className="text-[10px] font-black uppercase tracking-wider text-indigo-300 inline-flex items-center gap-1.5">
                    <Tag className="w-3.5 h-3.5 shrink-0" />
                    <span>Etiquetas & Acessórios do Card (Odoo)</span>
                  </span>
                  {Number(exec?.odooTaskId) > 0 && (
                    <span className="px-2 py-0.5 rounded-md bg-indigo-500/20 border border-indigo-400/40 text-indigo-200 font-mono text-[10px] font-bold">
                      Odoo #{exec.odooTaskId}
                    </span>
                  )}
                </div>

                <div className="flex items-center gap-1.5 flex-wrap">
                  {summary.hasReader && (
                    <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-purple-500/25 border border-purple-400/65 text-purple-100 text-[11px] font-black shadow-xs">
                      <QrCode className="w-3.5 h-3.5 shrink-0" />
                      <span>{summary.readerBadge}</span>
                    </span>
                  )}
                  {summary.hasCamera && (
                    <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-fuchsia-500/25 border border-fuchsia-400/65 text-fuchsia-100 text-[11px] font-black shadow-xs">
                      <Camera className="w-3.5 h-3.5 shrink-0" />
                      <span>{summary.cameraBadge}</span>
                    </span>
                  )}
                  {summary.rawOdooTags.map((tag) => (
                    <span
                      key={tag}
                      className="px-2 py-0.5 rounded-md bg-slate-950 border border-slate-700 text-slate-100 text-[11px] font-bold"
                    >
                      {tag}
                    </span>
                  ))}
                  {summary.rawOdooTags.length === 0 && !summary.hasReader && !summary.hasCamera && (
                    <span className="text-[11px] text-slate-400">
                      Nenhuma etiqueta adicional registrada no Odoo.
                    </span>
                  )}
                </div>
              </div>
            )}
          </div>

          {/* Cronômetro de Trabalho, Data de Início, Equipe no Cartão & Previsão Preditiva */}
          <div className="p-4 rounded-2xl bg-slate-950 border border-cyan-500/35 space-y-4">
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              {/* Esquerda: Cronômetro & Data de Início */}
              <div className="p-3.5 rounded-2xl bg-slate-900 border border-slate-800 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-black uppercase text-[11px] text-emerald-300 flex items-center gap-1.5">
                    <Clock className="w-4 h-4" />
                    <span>Cronômetro & Data de Início</span>
                  </span>
                  <span
                    className={`font-mono font-black text-lg px-2.5 py-0.5 rounded-xl border ${
                      timerStats.isRunning
                        ? "bg-emerald-500/20 text-emerald-300 border-emerald-400/60 animate-pulse"
                        : "bg-slate-950 text-white border-slate-700"
                    }`}
                  >
                    {formatStopwatchHms(timerStats.activeElapsedMs)}
                  </span>
                </div>

                {onTimerAction && !trace.isCompleted && (
                  <div className="flex flex-wrap items-center gap-2">
                    {activeTeamMembers.length > 0 && (
                      <select
                        value={timerOperatorId}
                        onChange={(e) => setTimerOperatorId(e.target.value)}
                        className="flex-1 min-w-[140px] min-h-[38px] px-2.5 py-1.5 rounded-xl bg-slate-950 border border-slate-700 text-white font-bold text-xs cursor-pointer"
                      >
                        <option value="">Operador ativo ({operatorDefaultName})</option>
                        {activeTeamMembers.map((tm) => (
                          <option key={tm.id} value={tm.id}>
                            {tm.name} ({tm.role})
                          </option>
                        ))}
                      </select>
                    )}

                    {timerStats.isRunning ? (
                      <>
                        <button
                          type="button"
                          onClick={async () => {
                            await onTimerAction(order.$id, "pause", {});
                          }}
                          className="min-h-[38px] px-3.5 py-1.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-black text-xs inline-flex items-center gap-1.5 cursor-pointer shadow"
                        >
                          <Pause className="w-3.5 h-3.5" />
                          <span>Pausar</span>
                        </button>
                        <button
                          type="button"
                          onClick={async () => {
                            await onTimerAction(order.$id, "finish", {});
                          }}
                          className="min-h-[38px] px-3 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white font-black text-xs inline-flex items-center gap-1 cursor-pointer"
                        >
                          <Square className="w-3.5 h-3.5" />
                          <span>Concluir</span>
                        </button>
                      </>
                    ) : (
                      <button
                        type="button"
                        onClick={async () => {
                          const picked = activeTeamMembers.find((m) => m.id === timerOperatorId);
                          await onTimerAction(order.$id, "start", {
                            memberId: picked?.id || null,
                            memberName: picked?.name || operatorDefaultName || "Marcenaria CNC",
                          });
                        }}
                        className="min-h-[38px] px-4 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-black text-xs inline-flex items-center gap-1.5 cursor-pointer shadow"
                      >
                        <Play className="w-3.5 h-3.5" />
                        <span>{timerStats.activeElapsedMs > 0 ? "Retomar" : "Iniciar Produção"}</span>
                      </button>
                    )}

                    {timerStats.activeElapsedMs > 0 && (
                      <button
                        type="button"
                        onClick={async () => {
                          await onTimerAction(order.$id, "reset", {});
                        }}
                        className="min-h-[38px] p-2 rounded-xl bg-slate-950 hover:bg-rose-500/20 text-slate-400 hover:text-rose-300 border border-slate-800 cursor-pointer"
                        title="Zerar cronômetro"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                )}

                <div className="flex flex-wrap items-end gap-2 pt-1">
                  <div className="flex-1 min-w-[175px]">
                    <label className="block text-[9px] font-black uppercase text-slate-400 mb-1">
                      Data / Hora Real de Início
                    </label>
                    <input
                      type="datetime-local"
                      value={customStartInput}
                      onChange={(e) => setCustomStartInput(e.target.value)}
                      className="w-full min-h-[36px] px-2.5 py-1 rounded-xl bg-slate-950 border border-slate-700 text-white font-mono text-[11px]"
                    />
                  </div>
                  {onTimerAction && (
                    <button
                      type="button"
                      onClick={async () => {
                        if (!customStartInput) return;
                        await onTimerAction(order.$id, "set_start", {
                          customStartedAt: new Date(customStartInput).toISOString(),
                        });
                      }}
                      className="min-h-[36px] px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-cyan-300 border border-slate-700 font-black text-[11px] cursor-pointer"
                    >
                      Aplicar Início
                    </button>
                  )}
                </div>

                {timerStats.sessions.length > 0 && (
                  <div className="pt-2 border-t border-slate-800 space-y-1 max-h-24 overflow-y-auto">
                    <div className="text-[9px] font-black uppercase text-slate-400">
                      Sessões Apontadas ({timerStats.sessions.length})
                    </div>
                    {[...timerStats.sessions].reverse().map((s) => (
                      <div
                        key={s.id}
                        className="flex items-center justify-between gap-2 text-[10px] text-slate-300 font-mono"
                      >
                        <span className="truncate">
                          {s.stageTitle} {s.memberName ? `• ${s.memberName}` : ""}
                        </span>
                        <span className="font-black text-emerald-300 shrink-0">
                          {formatDurationCompact(s.durationMs)}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Direita: Membros Alocados + Previsão Preditiva */}
              <div className="space-y-3">
                <div className="p-3.5 rounded-2xl bg-slate-900 border border-slate-800 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-black uppercase text-[11px] text-cyan-300 flex items-center gap-1.5">
                      <Users className="w-4 h-4" />
                      <span>Membros Alocados ({cardAssignees.length})</span>
                    </span>
                    {onOpenTeamManager && (
                      <button
                        type="button"
                        onClick={onOpenTeamManager}
                        className="px-2.5 py-1 rounded-lg bg-cyan-600/20 hover:bg-cyan-600/35 text-cyan-200 border border-cyan-500/40 text-[10px] font-black inline-flex items-center gap-1 cursor-pointer"
                      >
                        <UserPlus className="w-3 h-3" />
                        <span>Cadastrar Time</span>
                      </button>
                    )}
                  </div>

                  {activeTeamMembers.length === 0 ? (
                    <p className="text-[11px] text-slate-400">
                      Cadastre os membros do time para vincular operadores a este pedido em 1 clique.
                    </p>
                  ) : (
                    <div className="flex flex-wrap gap-1.5">
                      {activeTeamMembers.map((tm) => {
                        const isAssigned = cardAssignees.some((a) => a.memberId === tm.id);
                        return (
                          <button
                            key={tm.id}
                            type="button"
                            onClick={async () => {
                              if (!onUpdateAssignees) return;
                              const nextAssignees = isAssigned
                                ? cardAssignees.filter((a) => a.memberId !== tm.id)
                                : [
                                    ...cardAssignees,
                                    {
                                      memberId: tm.id,
                                      name: tm.name,
                                      shortName: tm.shortName,
                                      role: tm.role,
                                      accentHex: tm.accentHex,
                                      assignedAt: new Date().toISOString(),
                                    },
                                  ];
                              setAssignedOperator(
                                nextAssignees.map((m) => m.name).join(", ")
                              );
                              await onUpdateAssignees(order.$id, nextAssignees);
                            }}
                            className={`px-2.5 py-1.5 rounded-xl border text-[11px] font-bold inline-flex items-center gap-1.5 cursor-pointer transition-all ${
                              isAssigned
                                ? "bg-cyan-600/25 text-white border-cyan-400 shadow"
                                : "bg-slate-950 text-slate-300 border-slate-800 hover:border-slate-600"
                            }`}
                          >
                            <span
                              className="w-4 h-4 rounded-full text-[9px] font-black text-slate-950 flex items-center justify-center shrink-0"
                              style={{ backgroundColor: tm.accentHex }}
                            >
                              {tm.shortName}
                            </span>
                            <span>{tm.name}</span>
                            {isAssigned && <Check className="w-3 h-3 text-cyan-300" />}
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>

                {forecast && forecast.riskLevel !== "concluido" && (
                  <div className="p-3.5 rounded-2xl bg-gradient-to-br from-indigo-950/60 to-slate-900 border border-indigo-500/40 space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-black uppercase text-[11px] text-indigo-300 flex items-center gap-1.5">
                        <Cpu className="w-4 h-4" />
                        <span>Previsão Preditiva (Monte Carlo)</span>
                      </span>
                      <span
                        className={`px-2 py-0.5 rounded-lg text-[10px] font-black border ${
                          forecast.riskLevel === "atrasado_critico"
                            ? "bg-rose-500/20 text-rose-200 border-rose-500/50"
                            : forecast.riskLevel === "risco_atraso" || forecast.riskLevel === "atencao"
                            ? "bg-amber-500/20 text-amber-200 border-amber-500/50"
                            : "bg-emerald-500/20 text-emerald-200 border-emerald-500/50"
                        }`}
                      >
                        {forecast.riskLabel}
                      </span>
                    </div>

                    <div className="grid grid-cols-3 gap-2">
                      <div>
                        <div className="text-[9px] font-bold uppercase text-slate-400">
                          Entrega Estimada (P50)
                        </div>
                        <div className="text-sm font-black text-white">
                          {forecast.predictedShortLabel}
                        </div>
                      </div>
                      <div>
                        <div className="text-[9px] font-bold uppercase text-slate-400">
                          Janela P20–P80
                        </div>
                        <div className="text-xs font-mono font-black text-cyan-300">
                          {forecast.windowShortLabel}
                        </div>
                      </div>
                      <div>
                        <div className="text-[9px] font-bold uppercase text-slate-400">
                          Confiança / Fila
                        </div>
                        <div className="text-xs font-mono font-black text-emerald-300">
                          {forecast.confidenceScorePct}% • #{forecast.queuePositionInStage}
                        </div>
                      </div>
                    </div>

                    <div className="text-[10px] text-slate-300 pt-0.5">
                      <strong className="text-cyan-300">
                        {forecast.queueWaitHours}h espera + {forecast.remainingWorkHours}h execução
                      </strong>{" "}
                      ({forecast.complexityWeight}x complexidade) — {forecast.primaryDriver}
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Rastreabilidade MES, Tempo em Cada Fila & Causa de Atraso */}
          <div className="p-4 rounded-2xl bg-slate-950 border border-slate-800 space-y-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-black uppercase text-[11px] text-cyan-400 flex items-center gap-1.5">
                <Activity className="w-4 h-4" />
                <span>Rastreabilidade de Fila & Diagnóstico de Gargalo</span>
              </span>
              <span
                className={`px-2.5 py-1 rounded-lg font-black text-[10px] border ${
                  trace.diagnosisCode === "completed"
                    ? "bg-emerald-500/20 text-emerald-300 border-emerald-500/40"
                    : trace.diagnosisCode === "high_demand"
                    ? "bg-amber-500/20 text-amber-300 border-amber-500/40"
                    : trace.diagnosisCode === "technical_hold" ||
                      trace.diagnosisCode === "technical_or_bottleneck"
                    ? "bg-rose-500/20 text-rose-300 border-rose-500/40"
                    : trace.diagnosisCode === "due_soon"
                    ? "bg-orange-500/20 text-orange-300 border-orange-500/40"
                    : "bg-cyan-500/15 text-cyan-300 border-cyan-500/30"
                }`}
              >
                {trace.diagnosisLabel}
              </span>
            </div>

            <div className="grid grid-cols-2 lg:grid-cols-4 gap-2">
              <div className="p-2.5 rounded-xl bg-slate-900 border border-slate-800">
                <div className="text-[9px] font-black uppercase text-slate-400">Entrada na Fila</div>
                <div className="text-sm font-black text-white mt-0.5">{trace.dayMonthLabel}</div>
                <div className="text-[10px] text-slate-400 font-mono">
                  {new Date(trace.enteredAtIso).toLocaleDateString("pt-BR")}
                </div>
              </div>

              <div className="p-2.5 rounded-xl bg-slate-900 border border-slate-800">
                <div className="text-[9px] font-black uppercase text-slate-400 flex items-center gap-1">
                  <Clock className="w-3 h-3 text-cyan-400" />
                  <span>Tempo nesta Lista</span>
                </div>
                <div className="text-sm font-black text-cyan-300 mt-0.5">
                  {formatDurationVerbose(trace.currentStageElapsedMs)}
                </div>
                <div className="text-[10px] text-slate-400 truncate">{trace.currentStageTitle}</div>
              </div>

              <div className="p-2.5 rounded-xl bg-slate-900 border border-slate-800">
                <div className="text-[9px] font-black uppercase text-slate-400">Tempo Total na Fila</div>
                <div
                  className={`text-sm font-black mt-0.5 ${
                    trace.isOverdue ? "text-rose-400" : "text-white"
                  }`}
                >
                  {formatDurationVerbose(trace.totalQueueElapsedMs)}
                </div>
                <div className="text-[10px] text-slate-400">
                  {trace.isOverdue
                    ? `⚠️ ${trace.overdueDays}d além da meta`
                    : trace.dueDateIso
                    ? `Meta ${new Date(trace.dueDateIso).toLocaleDateString("pt-BR")}`
                    : "Dentro do SLA"}
                </div>
              </div>

              <div className="p-2.5 rounded-xl bg-slate-900 border border-slate-800">
                <div className="text-[9px] font-black uppercase text-slate-400 flex items-center gap-1">
                  <Gauge className="w-3 h-3 text-amber-400" />
                  <span>Carga na Entrada</span>
                </div>
                {trace.entryWipSnapshot ? (
                  <>
                    <div className="text-xs font-black text-white mt-0.5">
                      Pré {trace.entryWipSnapshot.preProductionOrders} ped ({trace.entryWipSnapshot.preProductionUnits}u) • CNC {trace.entryWipSnapshot.inProductionOrders} ({trace.entryWipSnapshot.inProductionUnits}u)
                    </div>
                    <div className="text-[10px] text-amber-300 font-bold">
                      Demanda {trace.entryWipSnapshot.demandLevel.toUpperCase()} ({trace.entryWipSnapshot.capacityRatioPct}%)
                    </div>
                  </>
                ) : (
                  <div className="text-[10px] text-slate-500 mt-0.5">
                    Snapshot será gravado na próxima transição.
                  </div>
                )}
              </div>
            </div>

            <div className="px-3 py-2 rounded-xl bg-slate-900/90 border border-slate-800 text-[11px] text-slate-300">
              <strong className="text-white">Diagnóstico automático:</strong> {trace.diagnosisDetail}
            </div>

            {/* Marcos do Processo Real: Entrada Paulo/CNC -> Status "Em Produção Hoje" -> Disponível Coleta */}
            <div className="p-3 rounded-2xl bg-slate-900/80 border border-emerald-500/35 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-[10px] font-black uppercase text-emerald-300 flex items-center gap-1.5">
                  <Activity className="w-3.5 h-3.5 text-emerald-400" />
                  <span>Linha do Tempo Industrial (Entrada Lista ➔ Início Hoje ➔ Coleta)</span>
                </span>
                {trace.productionCompletedAtIso ? (
                  <span className="px-2 py-0.5 rounded-md bg-emerald-500/20 border border-emerald-400/50 text-emerald-200 font-black text-[10px]">
                    ✓ Processo finalizado na Coleta
                  </span>
                ) : trace.activeProductionStartedAtIso ? (
                  <span className="px-2 py-0.5 rounded-md bg-cyan-500/20 border border-cyan-400/50 text-cyan-200 font-black text-[10px]">
                    ▶ Contabilizando até ir para Coleta
                  </span>
                ) : (
                  <span className="px-2 py-0.5 rounded-md bg-amber-500/20 border border-amber-400/50 text-amber-200 font-black text-[10px]">
                    ⏳ Aguardando marcar Em Produção Hoje
                  </span>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2">
                <div className="p-2.5 rounded-xl bg-slate-950 border border-slate-800 space-y-0.5">
                  <div className="text-[9px] font-black uppercase text-cyan-300">
                    1. Entrada Lista Produção
                  </div>
                  <div className="text-xs font-black text-white font-mono">
                    {formatOrderTimestampPtBr(
                      trace.enteredPauloAtIso ||
                        trace.enteredCncAtIso ||
                        trace.enteredProductionLineAtIso ||
                        trace.currentStageEnteredAtIso
                    )}
                  </div>
                  <div className="text-[10px] text-slate-400 space-y-0.5 font-mono">
                    {trace.enteredPauloAtIso && (
                      <div>Paulo: {formatOrderTimestampPtBr(trace.enteredPauloAtIso)}</div>
                    )}
                    {trace.enteredCncAtIso && (
                      <div>CNC Ivan: {formatOrderTimestampPtBr(trace.enteredCncAtIso)}</div>
                    )}
                    {!trace.enteredPauloAtIso && !trace.enteredCncAtIso && (
                      <div>Atual: {trace.currentStageTitle}</div>
                    )}
                  </div>
                </div>

                <div className="p-2.5 rounded-xl bg-slate-950 border border-emerald-500/30 space-y-0.5">
                  <div className="text-[9px] font-black uppercase text-emerald-300">
                    2. Início Status Ativo
                  </div>
                  <div className="text-xs font-black text-white font-mono">
                    {trace.activeProductionStartedAtIso
                      ? formatOrderTimestampPtBr(trace.activeProductionStartedAtIso)
                      : "Ainda não iniciado"}
                  </div>
                  <div className="text-[10px] text-slate-400">
                    {trace.activeProductionStartedAtIso ? (
                      <>
                        <span>{trace.activeProductionTriggerLabel || "Em Produção Hoje"}</span>
                        {trace.activeProductionStartedBy ? (
                          <span> • {trace.activeProductionStartedBy}</span>
                        ) : null}
                        {trace.queueWaitBeforeActiveMs !== null && (
                          <div className="text-amber-300 font-bold font-mono">
                            Espera antes de pegar: {formatDurationVerbose(trace.queueWaitBeforeActiveMs)}
                          </div>
                        )}
                      </>
                    ) : (
                      <span>Aguardando operador pegar o pedido</span>
                    )}
                  </div>
                </div>

                <div className="p-2.5 rounded-xl bg-slate-950 border border-slate-800 space-y-0.5">
                  <div className="text-[9px] font-black uppercase text-indigo-300">
                    3. Tempo de Execução Real
                  </div>
                  <div className="text-xs font-black text-emerald-300 font-mono">
                    {trace.activeToCollectionMs !== null
                      ? formatDurationVerbose(trace.activeToCollectionMs)
                      : "0m"}{" "}
                    <span className="text-[10px] font-normal text-slate-400">corridos</span>
                  </div>
                  <div className="text-[10px] text-slate-400 font-mono">
                    Cronômetro líquido:{" "}
                    <strong className="text-white">
                      {trace.workActiveElapsedMs > 0
                        ? formatDurationVerbose(trace.workActiveElapsedMs)
                        : "0m"}
                    </strong>
                    {trace.blockedPauseMs > 0 && (
                      <div className="text-amber-300">
                        Pausas/Bloqueios: {formatDurationCompact(trace.blockedPauseMs)}
                      </div>
                    )}
                  </div>
                </div>

                <div className="p-2.5 rounded-xl bg-slate-950 border border-purple-500/30 space-y-0.5">
                  <div className="text-[9px] font-black uppercase text-purple-300">
                    4. Chegada na Coleta
                  </div>
                  <div className="text-xs font-black text-white font-mono">
                    {trace.productionCompletedAtIso
                      ? formatOrderTimestampPtBr(trace.productionCompletedAtIso)
                      : "Em andamento"}
                  </div>
                  <div className="text-[10px] text-slate-400">
                    {trace.productionCompletedAtIso ? (
                      <>
                        <span>{trace.productionCompletedStageTitle || "Disp. Coleta"}</span>
                        {trace.productionCompletedBy ? ` • ${trace.productionCompletedBy}` : ""}
                        {trace.productionLineToCollectionMs !== null && (
                          <div className="text-purple-200 font-bold font-mono">
                            Ciclo linha ➔ Coleta: {formatDurationVerbose(trace.productionLineToCollectionMs)}
                          </div>
                        )}
                      </>
                    ) : (
                      <span>Contagem encerra ao mover para Coleta</span>
                    )}
                  </div>
                </div>
              </div>
            </div>

            {/* Permanência em cada Lista */}
            {trace.stageTimeline.length > 0 && (
              <div className="space-y-1.5">
                <div className="text-[10px] font-black uppercase text-slate-400 flex items-center gap-1.5">
                  <History className="w-3.5 h-3.5 text-cyan-400" />
                  <span>Tempo de Permanência por Lista ({trace.stageTimeline.length})</span>
                </div>
                <div className="space-y-1.5">
                  {trace.stageTimeline.map((item, idx) => {
                    const pct =
                      trace.totalQueueElapsedMs > 0
                        ? Math.max(4, Math.min(100, Math.round((item.durationMs / trace.totalQueueElapsedMs) * 100)))
                        : 100;
                    return (
                      <div
                        key={`${item.stageKey}_${idx}`}
                        className="p-2 rounded-xl bg-slate-900 border border-slate-800 space-y-1"
                      >
                        <div className="flex items-center justify-between gap-2 text-[11px]">
                          <div className="flex items-center gap-1.5 min-w-0">
                            <span
                              className={`w-2 h-2 rounded-full shrink-0 ${
                                item.isCurrent ? "bg-emerald-400 animate-pulse" : "bg-slate-500"
                              }`}
                            />
                            <span className="font-bold text-white truncate">{item.stageTitle}</span>
                            {item.isCurrent && (
                              <span className="px-1.5 py-0.2 rounded bg-emerald-500/20 text-emerald-300 text-[9px] font-black uppercase">
                                Atual
                              </span>
                            )}
                          </div>
                          <div className="flex items-center gap-2 shrink-0 font-mono text-[10px]">
                            <span className="text-slate-400">
                              {formatOrderTimestampPtBr(item.enteredAt)}
                              {item.exitedAt ? ` → ${formatOrderTimestampPtBr(item.exitedAt)}` : ""}
                            </span>
                            <span className="font-black text-cyan-300">
                              {formatDurationCompact(item.durationMs)}
                            </span>
                          </div>
                        </div>
                        <div className="h-1.5 w-full rounded-full bg-slate-800 overflow-hidden">
                          <div
                            className={`h-full rounded-full ${
                              item.isCurrent ? "bg-emerald-500" : "bg-cyan-500/70"
                            }`}
                            style={{ width: `${pct}%` }}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Permanência em cada Status Operacional */}
            {trace.statusTimeline.length > 0 && (
              <div className="space-y-1.5">
                <div className="text-[10px] font-black uppercase text-slate-400 flex items-center gap-1.5">
                  <Flame className="w-3.5 h-3.5 text-emerald-400" />
                  <span>Linha do Tempo de Status no Card ({trace.statusTimeline.length})</span>
                </div>
                <div className="space-y-1.5">
                  {trace.statusTimeline.map((stItem, sIdx) => (
                    <div
                      key={`${stItem.id}_${sIdx}`}
                      className="p-2 rounded-xl bg-slate-900 border border-slate-800 flex flex-wrap items-center justify-between gap-2 text-[11px]"
                    >
                      <div className="flex items-center gap-1.5 min-w-0">
                        <span>{stItem.emoji || "•"}</span>
                        <span className="font-bold text-white truncate">{stItem.statusLabel}</span>
                        <span className="text-[10px] text-slate-400">
                          em {stItem.stageTitle} • {stItem.actor}
                        </span>
                      </div>
                      <div className="flex items-center gap-2 font-mono text-[10px] shrink-0">
                        <span className="text-slate-400">
                          {formatOrderTimestampPtBr(stItem.startedAt)}
                          {stItem.endedAt ? ` → ${formatOrderTimestampPtBr(stItem.endedAt)}` : " → Agora"}
                        </span>
                        <span
                          className={`font-black ${
                            stItem.phase === "active_production"
                              ? "text-emerald-300"
                              : stItem.phase === "blocked_pause"
                              ? "text-amber-300"
                              : "text-slate-300"
                          }`}
                        >
                          {formatDurationCompact(stItem.durationMs || 0)}
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Classificação Manual de Causa + Registro de Ocorrência */}
            <div className="pt-2 border-t border-slate-800 space-y-2">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <div>
                  <label className="block text-[9px] font-black uppercase text-slate-400 mb-1">
                    Causa Principal / Status de Gargalo
                  </label>
                  <select
                    value={delayCause}
                    onChange={(e) => handleChangeDelayCause(e.target.value as DelayRootCause)}
                    className="w-full min-h-[38px] px-2.5 py-1.5 bg-slate-900 border border-slate-700 rounded-xl text-white font-bold text-[11px] cursor-pointer"
                  >
                    {(Object.keys(DELAY_CAUSE_LABELS) as DelayRootCause[]).map((causeKey) => (
                      <option key={causeKey} value={causeKey}>
                        {DELAY_CAUSE_LABELS[causeKey]}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-[9px] font-black uppercase text-slate-400 mb-1">
                    Registrar Ocorrência (Falha Técnica / Pico / Insumo)
                  </label>
                  <div className="flex items-center gap-1.5">
                    <select
                      value={incidentCause}
                      onChange={(e) => setIncidentCause(e.target.value as DelayRootCause)}
                      className="max-w-[130px] min-h-[38px] px-2 py-1.5 bg-slate-900 border border-slate-700 rounded-xl text-white font-bold text-[10px] cursor-pointer"
                    >
                      <option value="high_demand">Alta Demanda</option>
                      <option value="technical_failure">Falha Técnica</option>
                      <option value="material_shortage">Falta Insumo</option>
                      <option value="waiting_customer">Aguard. Cliente</option>
                    </select>
                    <input
                      type="text"
                      value={incidentReason}
                      onChange={(e) => setIncidentReason(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") {
                          e.preventDefault();
                          handleAddDelayIncident();
                        }
                      }}
                      placeholder="Ex: Fresa quebrou / aguardando medida..."
                      className="flex-1 min-w-0 min-h-[38px] px-2.5 py-1.5 bg-slate-900 border border-slate-700 rounded-xl text-white text-[11px]"
                    />
                    <button
                      type="button"
                      onClick={handleAddDelayIncident}
                      className="min-h-[38px] px-3 py-1.5 rounded-xl bg-amber-600 hover:bg-amber-500 text-white font-black text-[11px] cursor-pointer shrink-0"
                    >
                      + Log
                    </button>
                  </div>
                </div>
              </div>

              {delayIncidents.length > 0 && (
                <div className="space-y-1.5 max-h-32 overflow-y-auto">
                  {delayIncidents.map((inc) => (
                    <div
                      key={inc.id}
                      className="px-2.5 py-1.5 rounded-xl bg-slate-900 border border-slate-800 flex items-center justify-between gap-2 text-[11px]"
                    >
                      <div className="min-w-0">
                        <span className="font-black text-amber-300 mr-1.5">
                          [{DELAY_CAUSE_LABELS[inc.cause] || inc.cause}]
                        </span>
                        <span className="text-slate-100">{inc.reason}</span>
                        <span className="text-slate-500 ml-2 text-[10px]">
                          • {inc.stageTitle} ({new Date(inc.createdAt).toLocaleDateString("pt-BR")})
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleRemoveDelayIncident(inc.id)}
                        className="text-slate-500 hover:text-rose-400 p-1 cursor-pointer shrink-0"
                        title="Remover ocorrência"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* Especificações de Corte & Itens do Pedido — EDIÇÃO DIRETA E SIMPLES DE TODOS OS CAMPOS */}
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="font-black uppercase text-xs tracking-wider text-cyan-300 flex items-center gap-1.5">
                <Cpu className="w-4 h-4" />
                <span>Especificações de Corte & Itens do Pedido ({itemsDraft.length})</span>
              </h3>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setItemsDraft((curr) => {
                      const baseNew: EditableOrderItemDraft = {
                        quantity: 1,
                        cabinetName: "Gabinete de Parede",
                        colorName: "Branco TX",
                        supplyMode: "cabinet_only",
                        includeAssemblyService: false,
                        monitorName: "Tela a Confirmar",
                        screenCutoutMm: "",
                        printerName: "Sem Impressora (Gabinete Liso)",
                        slotOpeningMm: "",
                        readerName: "Sem leitor / Padrão",
                        securityLock: "",
                        heightMm: "",
                        widthMm: "",
                        depthMm: "",
                        itemNote: "",
                        deliveryChecklist: [],
                      };
                      baseNew.deliveryChecklist = regenerateItemDeliveryChecklist(baseNew);
                      return [...curr, baseNew];
                    });
                    setIsCardFormDirty(true);
                  }}
                  className="px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-cyan-200 font-black text-xs inline-flex items-center gap-1 cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Adicionar Item</span>
                </button>
                {isCardFormDirty && (
                  <button
                    type="button"
                    onClick={() => void handleSaveAllCardFields()}
                    disabled={isSaving}
                    className="px-3 py-1.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-black text-xs inline-flex items-center gap-1 cursor-pointer shadow"
                  >
                    <Save className="w-3.5 h-3.5" />
                    <span>{isSaving ? "Salvando..." : "Salvar Especificações"}</span>
                  </button>
                )}
              </div>
            </div>

            {itemsDraft.map((itDraft, idx) => {
              const liveSwatch = extractColorSwatch(itDraft.colorName);
              const liveImgUrl = resolveCabinetImageUrl(
                { cabinet_name: itDraft.cabinetName, color_name: itDraft.colorName },
                undefined
              );
              const toDeliver = itDraft.deliveryChecklist.filter((c) => c.included);
              const notToDeliver = itDraft.deliveryChecklist.filter((c) => !c.included);

              return (
                <div
                  key={itDraft.$id || `draft_item_${idx}`}
                  className="p-4 rounded-2xl bg-slate-950 border border-slate-800 space-y-3.5"
                >
                  {/* Topo do Item: Foto Dinâmica + Quantidade + Modelo + Cor + Kit/Montagem */}
                  <div className="flex flex-col sm:flex-row items-start gap-3.5">
                    <button
                      type="button"
                      onClick={() => onZoomPhoto(liveImgUrl, itDraft.cabinetName)}
                      className="w-20 h-20 rounded-xl bg-white p-1 border border-slate-700 shrink-0 cursor-zoom-in"
                      title="Clique para ampliar foto do gabinete"
                    >
                      <img
                        src={liveImgUrl}
                        alt={itDraft.cabinetName}
                        onError={(e) =>
                          handleCabinetImageError(e, itDraft.cabinetName, itDraft.colorName)
                        }
                        className="w-full h-full object-contain"
                      />
                    </button>

                    <div className="flex-1 min-w-0 w-full space-y-2.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        {/* Stepper de Quantidade */}
                        <div className="inline-flex items-center gap-1 bg-slate-900 border border-slate-700 rounded-xl p-1">
                          <button
                            type="button"
                            onClick={() =>
                              updateItemDraft(idx, (p) => ({
                                ...p,
                                quantity: Math.max(1, (Number(p.quantity) || 1) - 1),
                              }))
                            }
                            className="w-7 h-7 rounded-lg bg-slate-800 hover:bg-slate-700 text-white flex items-center justify-center cursor-pointer"
                            title="Diminuir quantidade"
                          >
                            <Minus className="w-3.5 h-3.5" />
                          </button>
                          <input
                            type="number"
                            min={1}
                            max={999}
                            value={itDraft.quantity}
                            onChange={(e) =>
                              updateItemDraft(idx, (p) => ({
                                ...p,
                                quantity: Math.max(1, Number(e.target.value) || 1),
                              }))
                            }
                            className="w-12 text-center bg-transparent text-white font-black text-xs focus:outline-none"
                          />
                          <span className="text-[10px] font-black text-rose-300 pr-1">UN.</span>
                          <button
                            type="button"
                            onClick={() =>
                              updateItemDraft(idx, (p) => ({
                                ...p,
                                quantity: Math.min(999, (Number(p.quantity) || 1) + 1),
                              }))
                            }
                            className="w-7 h-7 rounded-lg bg-slate-800 hover:bg-slate-700 text-white flex items-center justify-center cursor-pointer"
                            title="Aumentar quantidade"
                          >
                            <Plus className="w-3.5 h-3.5" />
                          </button>
                        </div>

                        {/* Atalhos 1-Clique de Modelo de Gabinete */}
                        <div className="flex flex-wrap items-center gap-1">
                          {QUICK_CABINET_OPTIONS.map((cabOpt) => {
                            const active =
                              itDraft.cabinetName.toLowerCase() === cabOpt.toLowerCase();
                            return (
                              <button
                                key={cabOpt}
                                type="button"
                                onClick={() =>
                                  updateItemDraft(idx, (p) => ({ ...p, cabinetName: cabOpt }))
                                }
                                className={`px-2.5 py-1 rounded-lg text-[11px] font-black border cursor-pointer transition-all ${
                                  active
                                    ? "bg-cyan-600 text-white border-cyan-300"
                                    : "bg-slate-900 hover:bg-slate-800 text-slate-300 border-slate-700"
                                }`}
                              >
                                {cabOpt.replace("Gabinete de ", "")}
                              </button>
                            );
                          })}
                        </div>

                        {itemsDraft.length > 1 && (
                          <button
                            type="button"
                            onClick={() => {
                              setItemsDraft((curr) => curr.filter((_, i) => i !== idx));
                              setIsCardFormDirty(true);
                            }}
                            className="px-2 py-1 rounded-lg bg-rose-500/15 hover:bg-rose-500/30 border border-rose-500/40 text-rose-300 font-bold text-[11px] inline-flex items-center gap-1 cursor-pointer"
                          >
                            <Trash2 className="w-3 h-3" />
                            <span>Remover Item</span>
                          </button>
                        )}
                      </div>

                      {/* Campo livre do Nome do Gabinete + Cor */}
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        <div>
                          <label className="block text-[10px] font-bold uppercase text-slate-400 mb-1">
                            Modelo do Gabinete
                          </label>
                          <input
                            type="text"
                            value={itDraft.cabinetName}
                            onChange={(e) =>
                              updateItemDraft(idx, (p) => ({
                                ...p,
                                cabinetName: e.target.value,
                              }))
                            }
                            placeholder="Ex: Gabinete de Parede / Balcão / Piso..."
                            className="w-full min-h-[36px] px-2.5 py-1.5 rounded-xl bg-slate-900 border border-slate-700 text-white font-black text-xs"
                          />
                        </div>

                        <div>
                          <label className="block text-[10px] font-bold uppercase text-slate-400 mb-1">
                            Cor / Acabamento MDF
                          </label>
                          <div className="flex items-center gap-1.5">
                            <div className="px-2 py-1.5 rounded-xl bg-slate-900 border border-slate-700 flex items-center">
                              <ColorSwatchDot swatch={liveSwatch} />
                            </div>
                            <select
                              value={
                                QUICK_COLOR_OPTIONS.some(
                                  (c) => c.toLowerCase() === itDraft.colorName.toLowerCase()
                                )
                                  ? QUICK_COLOR_OPTIONS.find(
                                      (c) => c.toLowerCase() === itDraft.colorName.toLowerCase()
                                    )
                                  : "__custom__"
                              }
                              onChange={(e) => {
                                if (e.target.value !== "__custom__") {
                                  updateItemDraft(idx, (p) => ({
                                    ...p,
                                    colorName: e.target.value,
                                  }));
                                }
                              }}
                              className="w-32 min-h-[36px] px-2 py-1.5 rounded-xl bg-slate-900 border border-slate-700 text-cyan-200 font-bold text-xs cursor-pointer shrink-0"
                            >
                              {QUICK_COLOR_OPTIONS.map((colOpt) => (
                                <option key={colOpt} value={colOpt}>
                                  {colOpt}
                                </option>
                              ))}
                              <option value="__custom__">Outra cor...</option>
                            </select>
                            <input
                              type="text"
                              value={itDraft.colorName}
                              onChange={(e) =>
                                updateItemDraft(idx, (p) => ({
                                  ...p,
                                  colorName: e.target.value,
                                }))
                              }
                              placeholder="Cor do MDF..."
                              className="flex-1 min-w-0 min-h-[36px] px-2.5 py-1.5 rounded-xl bg-slate-900 border border-slate-700 text-white font-bold text-xs"
                            />
                          </div>
                        </div>
                      </div>

                      {/* Modo de Fornecimento (Só Gabinete vs Kit) & Montagem 100% */}
                      <div className="flex flex-wrap items-center gap-2 pt-0.5">
                        <span className="text-[10px] font-black uppercase text-slate-400">
                          Fornecimento:
                        </span>
                        {(
                          [
                            { id: "cabinet_only", label: "Só Gabinete CNC" },
                            { id: "full_kit", label: "Kit Completo" },
                            { id: "kit_no_monitor", label: "Kit s/ Monitor" },
                            { id: "kit_no_printer", label: "Kit s/ Impressora" },
                          ] as Array<{ id: ItemSupplyMode; label: string }>
                        ).map((modeOpt) => {
                          const active = itDraft.supplyMode === modeOpt.id;
                          return (
                            <button
                              key={modeOpt.id}
                              type="button"
                              onClick={() =>
                                updateItemDraft(idx, (p) => {
                                  const next = { ...p, supplyMode: modeOpt.id };
                                  next.deliveryChecklist = regenerateItemDeliveryChecklist(next);
                                  return next;
                                })
                              }
                              className={`px-2.5 py-1 rounded-lg text-[11px] font-black border cursor-pointer transition-all ${
                                active
                                  ? "bg-indigo-600 text-white border-indigo-300"
                                  : "bg-slate-900 hover:bg-slate-800 text-slate-300 border-slate-700"
                              }`}
                            >
                              {modeOpt.label}
                            </button>
                          );
                        })}

                        <button
                          type="button"
                          onClick={() =>
                            updateItemDraft(idx, (p) => {
                              const next = {
                                ...p,
                                includeAssemblyService: !p.includeAssemblyService,
                              };
                              next.deliveryChecklist = regenerateItemDeliveryChecklist(next);
                              return next;
                            })
                          }
                          className={`px-2.5 py-1 rounded-lg text-[11px] font-black border cursor-pointer transition-all ${
                            itDraft.includeAssemblyService
                              ? "bg-emerald-600 text-white border-emerald-300"
                              : "bg-slate-900 hover:bg-slate-800 text-slate-400 border-slate-700"
                          }`}
                        >
                          ⚙️ {itDraft.includeAssemblyService ? "100% Montado (Ativo)" : "Entregar 100% Montado"}
                        </button>
                      </div>
                    </div>
                  </div>

                  {/* Grade de Hardware & Medidas de Corte: Tela / Impressora / Leitor */}
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                    {/* 1. Tela / Monitor & Recorte */}
                    <div
                      className={`p-3 rounded-xl border space-y-2 ${
                        itDraft.supplyMode === "kit_no_monitor"
                          ? "bg-rose-950/45 border-rose-500/60"
                          : "bg-slate-900 border-slate-800"
                      }`}
                    >
                      <span className="text-[10px] font-black uppercase text-cyan-400 flex items-center justify-between gap-1">
                        <span className="inline-flex items-center gap-1">
                          <Monitor className="w-3.5 h-3.5" />
                          <span>Tela / Recorte CNC</span>
                        </span>
                        {itDraft.supplyMode === "kit_no_monitor" && (
                          <span className="text-[9px] px-1.5 py-0.5 rounded bg-rose-600 text-white">
                            S/ TELA NO KIT
                          </span>
                        )}
                      </span>
                      <select
                        value={
                          QUICK_MONITOR_OPTIONS.includes(itDraft.monitorName)
                            ? itDraft.monitorName
                            : "__custom__"
                        }
                        onChange={(e) => {
                          if (e.target.value !== "__custom__") {
                            updateItemDraft(idx, (p) => ({
                              ...p,
                              monitorName: e.target.value,
                            }));
                          }
                        }}
                        className="w-full min-h-[34px] px-2 py-1 rounded-lg bg-slate-950 border border-slate-700 text-cyan-200 font-bold text-xs cursor-pointer"
                      >
                        <option value="__custom__">Atalhos de Tela...</option>
                        {QUICK_MONITOR_OPTIONS.map((mOpt) => (
                          <option key={mOpt} value={mOpt}>
                            {mOpt}
                          </option>
                        ))}
                      </select>
                      <input
                        type="text"
                        value={itDraft.monitorName}
                        onChange={(e) =>
                          updateItemDraft(idx, (p) => ({ ...p, monitorName: e.target.value }))
                        }
                        placeholder="Modelo exato da tela/monitor..."
                        className="w-full min-h-[34px] px-2.5 py-1 rounded-lg bg-slate-950 border border-slate-700 text-white font-extrabold text-xs"
                      />
                      <input
                        type="text"
                        value={itDraft.screenCutoutMm}
                        onChange={(e) =>
                          updateItemDraft(idx, (p) => ({
                            ...p,
                            screenCutoutMm: e.target.value,
                          }))
                        }
                        placeholder="Recorte CNC (mm) ex: 535 x 315 mm"
                        className="w-full min-h-[32px] px-2.5 py-1 rounded-lg bg-slate-950/70 border border-slate-800 text-cyan-200 font-mono text-[11px]"
                      />
                    </div>

                    {/* 2. Impressora & Berço */}
                    <div
                      className={`p-3 rounded-xl border space-y-2 ${
                        itDraft.supplyMode === "kit_no_printer"
                          ? "bg-rose-950/45 border-rose-500/60"
                          : "bg-slate-900 border-slate-800"
                      }`}
                    >
                      <span className="text-[10px] font-black uppercase text-emerald-400 flex items-center justify-between gap-1">
                        <span className="inline-flex items-center gap-1">
                          <Printer className="w-3.5 h-3.5" />
                          <span>Impressora / Berço</span>
                        </span>
                        {itDraft.supplyMode === "kit_no_printer" && (
                          <span className="text-[9px] px-1.5 py-0.5 rounded bg-rose-600 text-white">
                            S/ IMPR. NO KIT
                          </span>
                        )}
                      </span>
                      <select
                        value={
                          QUICK_PRINTER_OPTIONS.includes(itDraft.printerName)
                            ? itDraft.printerName
                            : "__custom__"
                        }
                        onChange={(e) => {
                          if (e.target.value !== "__custom__") {
                            updateItemDraft(idx, (p) => ({
                              ...p,
                              printerName: e.target.value,
                            }));
                          }
                        }}
                        className="w-full min-h-[34px] px-2 py-1 rounded-lg bg-slate-950 border border-slate-700 text-emerald-200 font-bold text-xs cursor-pointer"
                      >
                        <option value="__custom__">Atalhos de Impressora...</option>
                        {QUICK_PRINTER_OPTIONS.map((pOpt) => (
                          <option key={pOpt} value={pOpt}>
                            {pOpt}
                          </option>
                        ))}
                      </select>
                      <input
                        type="text"
                        value={itDraft.printerName}
                        onChange={(e) =>
                          updateItemDraft(idx, (p) => ({ ...p, printerName: e.target.value }))
                        }
                        placeholder="Modelo da impressora térmica..."
                        className="w-full min-h-[34px] px-2.5 py-1 rounded-lg bg-slate-950 border border-slate-700 text-white font-extrabold text-xs"
                      />
                      <input
                        type="text"
                        value={itDraft.slotOpeningMm}
                        onChange={(e) =>
                          updateItemDraft(idx, (p) => ({
                            ...p,
                            slotOpeningMm: e.target.value,
                          }))
                        }
                        placeholder="Rasgo / Berço (mm) ex: 145 x 142 mm"
                        className="w-full min-h-[32px] px-2.5 py-1 rounded-lg bg-slate-950/70 border border-slate-800 text-emerald-200 font-mono text-[11px]"
                      />
                    </div>

                    {/* 3. Leitor / Pinpad & Fechadura */}
                    <div className="p-3 rounded-xl border bg-slate-900 border-slate-800 space-y-2">
                      <span className="text-[10px] font-black uppercase text-purple-300 block">
                        Leitor / Pinpad / Fechadura
                      </span>
                      <select
                        value={
                          QUICK_READER_OPTIONS.includes(itDraft.readerName)
                            ? itDraft.readerName
                            : "__custom__"
                        }
                        onChange={(e) => {
                          if (e.target.value !== "__custom__") {
                            updateItemDraft(idx, (p) => ({
                              ...p,
                              readerName: e.target.value,
                            }));
                          }
                        }}
                        className="w-full min-h-[34px] px-2 py-1 rounded-lg bg-slate-950 border border-slate-700 text-purple-200 font-bold text-xs cursor-pointer"
                      >
                        <option value="__custom__">Atalhos Leitor / Pinpad...</option>
                        {QUICK_READER_OPTIONS.map((rOpt) => (
                          <option key={rOpt} value={rOpt}>
                            {rOpt}
                          </option>
                        ))}
                      </select>
                      <input
                        type="text"
                        value={itDraft.readerName}
                        onChange={(e) =>
                          updateItemDraft(idx, (p) => ({ ...p, readerName: e.target.value }))
                        }
                        placeholder="Leitor QR / Suporte Pinpad..."
                        className="w-full min-h-[34px] px-2.5 py-1 rounded-lg bg-slate-950 border border-slate-700 text-white font-extrabold text-xs"
                      />
                      <input
                        type="text"
                        value={itDraft.securityLock}
                        onChange={(e) =>
                          updateItemDraft(idx, (p) => ({
                            ...p,
                            securityLock: e.target.value,
                          }))
                        }
                        placeholder="Trava / Fechadura (ex: 2 chaves)"
                        className="w-full min-h-[32px] px-2.5 py-1 rounded-lg bg-slate-950/70 border border-slate-800 text-slate-300 text-[11px]"
                      />
                    </div>
                  </div>

                  {/* Dimensões Externas CNC (A x L x P mm) & Nota Técnica deste Item */}
                  <div className="grid grid-cols-1 lg:grid-cols-12 gap-2.5">
                    <div className="lg:col-span-5 p-2.5 rounded-xl bg-slate-900 border border-slate-800">
                      <label className="block text-[10px] font-black uppercase text-slate-400 mb-1">
                        Dimensões Externas CNC (Altura × Largura × Prof. mm)
                      </label>
                      <div className="grid grid-cols-3 gap-1.5">
                        <input
                          type="text"
                          value={itDraft.heightMm}
                          onChange={(e) =>
                            updateItemDraft(idx, (p) => ({ ...p, heightMm: e.target.value }))
                          }
                          placeholder="Alt. mm"
                          className="w-full min-h-[34px] px-2 py-1 rounded-lg bg-slate-950 border border-slate-700 text-white font-mono text-xs text-center"
                        />
                        <input
                          type="text"
                          value={itDraft.widthMm}
                          onChange={(e) =>
                            updateItemDraft(idx, (p) => ({ ...p, widthMm: e.target.value }))
                          }
                          placeholder="Larg. mm"
                          className="w-full min-h-[34px] px-2 py-1 rounded-lg bg-slate-950 border border-slate-700 text-white font-mono text-xs text-center"
                        />
                        <input
                          type="text"
                          value={itDraft.depthMm}
                          onChange={(e) =>
                            updateItemDraft(idx, (p) => ({ ...p, depthMm: e.target.value }))
                          }
                          placeholder="Prof. mm"
                          className="w-full min-h-[34px] px-2 py-1 rounded-lg bg-slate-950 border border-slate-700 text-white font-mono text-xs text-center"
                        />
                      </div>
                    </div>

                    <div className="lg:col-span-7 p-2.5 rounded-xl bg-amber-950/25 border border-amber-500/35">
                      <label className="block text-[10px] font-black uppercase text-amber-300 mb-1">
                        📌 Nota Técnica Específica deste Item
                      </label>
                      <input
                        type="text"
                        value={itDraft.itemNote}
                        onChange={(e) =>
                          updateItemDraft(idx, (p) => ({ ...p, itemNote: e.target.value }))
                        }
                        placeholder="Ex: Furar saída de cabo por baixo, suporte VESA reforçado, sem rasgo frontal..."
                        className="w-full min-h-[34px] px-2.5 py-1 rounded-lg bg-slate-950 border border-slate-700 text-amber-100 font-bold text-xs"
                      />
                    </div>
                  </div>

                  {/* Checklist Interativo: Separar & Enviar vs NÃO ENVIAR */}
                  <div className="p-3 rounded-xl bg-slate-900/75 border border-slate-800 space-y-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-[10px] font-black uppercase text-emerald-300">
                        Conferência de Envio deste Item ({toDeliver.length} enviar • {notToDeliver.length} não enviar)
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          updateItemDraft(idx, (p) => ({
                            ...p,
                            deliveryChecklist: regenerateItemDeliveryChecklist(p),
                          }))
                        }
                        className="px-2 py-0.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 border border-slate-700 text-[10px] font-bold inline-flex items-center gap-1 cursor-pointer"
                        title="Recalcular lista padrão conforme modo de fornecimento"
                      >
                        <RotateCcw className="w-3 h-3" />
                        <span>Restaurar padrão do Kit</span>
                      </button>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                      {itDraft.deliveryChecklist.map((chkItem, ci) => (
                        <div
                          key={chkItem.id || ci}
                          className={`px-2.5 py-1.5 rounded-xl border flex items-center gap-1.5 ${
                            chkItem.included
                              ? "bg-emerald-950/30 border-emerald-500/40"
                              : "bg-rose-950/35 border-rose-500/45"
                          }`}
                        >
                          <button
                            type="button"
                            onClick={() =>
                              updateItemDraft(idx, (p) => ({
                                ...p,
                                deliveryChecklist: p.deliveryChecklist.map((row, rIdx) =>
                                  rIdx === ci
                                    ? {
                                        ...row,
                                        included: !row.included,
                                        badgeLabel: !row.included ? "ENVIAR" : "NÃO ENVIAR",
                                      }
                                    : row
                                ),
                              }))
                            }
                            className={`px-2 py-0.5 rounded-md text-[10px] font-black cursor-pointer shrink-0 ${
                              chkItem.included
                                ? "bg-emerald-600 text-white"
                                : "bg-rose-600 text-white"
                            }`}
                            title="Clique para alternar entre ENVIAR e NÃO ENVIAR"
                          >
                            {chkItem.included ? "✓ ENVIAR" : "✕ NÃO"}
                          </button>

                          <input
                            type="number"
                            min={1}
                            max={999}
                            value={chkItem.quantity || 1}
                            onChange={(e) =>
                              updateItemDraft(idx, (p) => ({
                                ...p,
                                deliveryChecklist: p.deliveryChecklist.map((row, rIdx) =>
                                  rIdx === ci
                                    ? {
                                        ...row,
                                        quantity: Math.max(1, Number(e.target.value) || 1),
                                      }
                                    : row
                                ),
                              }))
                            }
                            className="w-11 px-1 py-0.5 rounded bg-slate-950 border border-slate-700 text-white font-mono font-bold text-[11px] text-center shrink-0"
                          />

                          <input
                            type="text"
                            value={chkItem.name}
                            onChange={(e) =>
                              updateItemDraft(idx, (p) => ({
                                ...p,
                                deliveryChecklist: p.deliveryChecklist.map((row, rIdx) =>
                                  rIdx === ci ? { ...row, name: e.target.value } : row
                                ),
                              }))
                            }
                            className={`flex-1 min-w-0 bg-transparent text-[11px] font-bold focus:outline-none ${
                              chkItem.included ? "text-white" : "text-rose-200 line-through"
                            }`}
                          />

                          <button
                            type="button"
                            onClick={() =>
                              updateItemDraft(idx, (p) => ({
                                ...p,
                                deliveryChecklist: p.deliveryChecklist.filter(
                                  (_, rIdx) => rIdx !== ci
                                ),
                              }))
                            }
                            className="text-slate-500 hover:text-rose-400 p-0.5 cursor-pointer shrink-0"
                            title="Remover linha"
                          >
                            <Trash2 className="w-3 h-3" />
                          </button>
                        </div>
                      ))}
                    </div>

                    <div className="flex items-center gap-1.5 pt-0.5">
                      <input
                        type="text"
                        value={newDeliveryItemText[idx] || ""}
                        onChange={(e) =>
                          setNewDeliveryItemText((prev) => ({
                            ...prev,
                            [idx]: e.target.value,
                          }))
                        }
                        onKeyDown={(e) => {
                          const txt = (newDeliveryItemText[idx] || "").trim();
                          if (e.key === "Enter" && txt) {
                            e.preventDefault();
                            updateItemDraft(idx, (p) => ({
                              ...p,
                              deliveryChecklist: [
                                ...p.deliveryChecklist,
                                {
                                  id: `chk_custom_${Date.now()}`,
                                  name: txt,
                                  category: "custom",
                                  included: true,
                                  quantity: 1,
                                  badgeLabel: "ENVIAR",
                                },
                              ],
                            }));
                            setNewDeliveryItemText((prev) => ({ ...prev, [idx]: "" }));
                          }
                        }}
                        placeholder="Adicionar acessório/item na lista de envio (ex: Cabo HDMI 2m, Fonte 12V)..."
                        className="flex-1 min-h-[34px] px-2.5 py-1 rounded-lg bg-slate-950 border border-slate-800 text-white text-xs"
                      />
                      <button
                        type="button"
                        onClick={() => {
                          const txt = (newDeliveryItemText[idx] || "").trim();
                          if (!txt) return;
                          updateItemDraft(idx, (p) => ({
                            ...p,
                            deliveryChecklist: [
                              ...p.deliveryChecklist,
                              {
                                id: `chk_custom_${Date.now()}`,
                                name: txt,
                                category: "custom",
                                included: true,
                                quantity: 1,
                                badgeLabel: "ENVIAR",
                              },
                            ],
                          }));
                          setNewDeliveryItemText((prev) => ({ ...prev, [idx]: "" }));
                        }}
                        className="min-h-[34px] px-2.5 py-1 rounded-lg bg-emerald-600/80 hover:bg-emerald-600 text-white font-bold text-xs cursor-pointer shrink-0"
                      >
                        + Item Envio
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>

          {/* ARQUIVOS DE CORTE CNC (ROUTER) — DRAG & DROP + DOWNLOAD NO PC */}
          <div className="p-4 rounded-2xl bg-slate-950 border-2 border-emerald-500/40 space-y-3 shadow-lg">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="space-y-0.5">
                <span className="font-black uppercase text-[11px] text-emerald-300 flex items-center gap-1.5">
                  <FileCode2 className="w-4 h-4" />
                  <span>Arquivos de Corte CNC / Router ({summary.cutFilesPreview.length})</span>
                </span>
                <p className="text-[11px] text-slate-400">
                  Suba arquivos de programa/vetor (.dxf, .nc, .tap, .gcode, .crv, .skp, .svg, .pdf, .zip) para o operador baixar no PC da máquina.
                </p>
              </div>
              <input
                ref={cutFileInputRef}
                type="file"
                multiple
                accept=".dxf,.dwg,.nc,.tap,.gcode,.ngc,.cnc,.iso,.crv,.crv3d,.art,.skp,.stl,.obj,.cdr,.ai,.eps,.svg,.pdf,.zip,.rar,.7z,.txt,*"
                className="hidden"
                onChange={(e) => {
                  handleUploadCutFiles(e.target.files);
                  e.target.value = "";
                }}
              />
              <button
                type="button"
                disabled={isUploadingCutFiles}
                onClick={() => cutFileInputRef.current?.click()}
                className="min-h-[38px] px-3.5 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 active:scale-95 disabled:opacity-50 text-white font-black text-xs inline-flex items-center gap-1.5 cursor-pointer shadow"
              >
                {isUploadingCutFiles ? (
                  <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Upload className="w-3.5 h-3.5" />
                )}
                <span>{isUploadingCutFiles ? "Enviando arquivo..." : "+ Selecionar Arquivo de Corte"}</span>
              </button>
            </div>

            {/* Dropzone Interativa */}
            <div
              onDragOver={(e) => {
                e.preventDefault();
                e.stopPropagation();
                if (!isCutDropActive) setIsCutDropActive(true);
              }}
              onDragLeave={(e) => {
                if (!e.currentTarget.contains(e.relatedTarget as Node)) {
                  setIsCutDropActive(false);
                }
              }}
              onDrop={async (e) => {
                e.preventDefault();
                e.stopPropagation();
                setIsCutDropActive(false);
                if (e.dataTransfer.files?.length > 0) {
                  await handleUploadCutFiles(e.dataTransfer.files);
                }
              }}
              onClick={() => cutFileInputRef.current?.click()}
              className={`rounded-2xl border-2 border-dashed p-4 text-center cursor-pointer transition-all ${
                isCutDropActive
                  ? "border-emerald-400 bg-emerald-500/20 text-emerald-100 scale-[1.01]"
                  : "border-slate-700 hover:border-emerald-500/60 bg-slate-900/70 text-slate-300"
              }`}
            >
              <Upload className="w-5 h-5 mx-auto mb-1 text-emerald-400" />
              <p className="text-xs font-black">
                {isCutDropActive
                  ? "Solte os arquivos aqui para salvar no card!"
                  : "Arraste e solte os arquivos de corte aqui (ou clique para escolher do computador)"}
              </p>
              <p className="text-[10px] text-slate-400 mt-0.5">
                Suporta DXF, NC, TAP, GCODE, CRV, SKP, CDR, AI, SVG, PDF, ZIP e múltiplos arquivos
              </p>
            </div>

            {summary.cutFilesPreview.length > 0 && (
              <div className="space-y-2">
                {summary.cutFilesPreview.map((cf) => (
                  <div
                    key={cf.id}
                    className="p-2.5 sm:px-3.5 rounded-xl bg-slate-900 border border-slate-800 hover:border-emerald-500/45 flex items-center justify-between gap-3 flex-wrap"
                  >
                    <div className="flex items-center gap-2.5 min-w-0 flex-1">
                      <span className="px-2 py-1 rounded-lg bg-emerald-500/20 border border-emerald-500/45 text-emerald-300 font-mono text-[11px] font-black shrink-0">
                        .{cf.extension}
                      </span>
                      <div className="min-w-0">
                        <p className="text-xs sm:text-sm font-black text-white truncate">
                          {cf.fileName}
                        </p>
                        <p className="text-[10px] text-slate-400 flex items-center gap-2 flex-wrap">
                          {cf.sizeBytes ? <span>{formatFileBytesShort(cf.sizeBytes)}</span> : null}
                          {cf.uploadedBy ? <span>• Enviado por {cf.uploadedBy}</span> : null}
                          {cf.createdAt ? (
                            <span>• {new Date(cf.createdAt).toLocaleString("pt-BR")}</span>
                          ) : null}
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      <a
                        href={cf.downloadUrl}
                        download={cf.fileName}
                        className="min-h-[36px] px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-black inline-flex items-center gap-1.5 cursor-pointer shadow"
                      >
                        <Download className="w-3.5 h-3.5" />
                        <span>Baixar no PC</span>
                      </a>
                      <button
                        type="button"
                        onClick={() => handleRemoveCutFile(cf.id)}
                        className="w-9 h-9 rounded-xl bg-slate-800 hover:bg-rose-600/30 border border-slate-700 hover:border-rose-500/50 text-slate-400 hover:text-rose-200 flex items-center justify-center cursor-pointer"
                        title="Remover arquivo de corte"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Descrição Rica, Tabelas & Fotos Originais do Card no Odoo */}
          {(summary.odooDescriptionHtml ||
            summary.odooAttachments.length > 0 ||
            summary.rawOdooTags.length > 0 ||
            summary.customTags.length > 0 ||
            Number(exec?.odooTaskId) > 0) && (
            <div className="p-4 rounded-2xl bg-slate-950 border border-indigo-500/40 space-y-3.5">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <span className="font-black uppercase text-[11px] text-indigo-300 flex items-center gap-1.5">
                  <Camera className="w-4 h-4 shrink-0" />
                  <span>
                    Descrição, Ficha & Fotos do Card no Odoo (
                    {summary.odooAttachments.length})
                  </span>
                </span>
                <span className="text-[10px] font-semibold text-slate-400">
                  Clique em qualquer imagem do Odoo para ampliar em tela cheia
                </span>
              </div>

              {/* Etiquetas completas do card (manuais + Odoo) */}
              {(summary.customTags.length > 0 || summary.rawOdooTags.length > 0 || summary.hasReader || summary.hasCamera) && (
                <div className="flex items-center gap-1.5 flex-wrap">
                  {summary.hasReader && (
                    <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-lg bg-purple-500/20 border border-purple-400/60 text-purple-200 text-[11px] font-black">
                      <QrCode className="w-3 h-3 shrink-0" />
                      <span>{summary.readerBadge}</span>
                    </span>
                  )}
                  {summary.hasCamera && (
                    <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-lg bg-fuchsia-500/20 border border-fuchsia-400/60 text-fuchsia-200 text-[11px] font-black">
                      <Camera className="w-3 h-3 shrink-0" />
                      <span>{summary.cameraBadge}</span>
                    </span>
                  )}
                  {summary.customTags.map((ctag) => {
                    const st = resolveCustomTagToneStyle(ctag.tone);
                    return (
                      <span
                        key={ctag.id}
                        className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-lg border text-[11px] font-black ${st.pillClass}`}
                      >
                        <ProductionCustomTagIcon iconKey={ctag.iconKey} className="w-3 h-3 shrink-0" />
                        <span>{ctag.label}</span>
                      </span>
                    );
                  })}
                  {summary.rawOdooTags.map((tag) => (
                    <span
                      key={tag}
                      className="px-2 py-0.5 rounded-md bg-slate-900 border border-slate-700 text-slate-200 text-[11px] font-bold"
                    >
                      {tag}
                    </span>
                  ))}
                </div>
              )}

              {/* Descrição HTML completa do card no Odoo (tabelas, textos e imagens inline via proxy autenticado) */}
              {summary.odooDescriptionHtml ? (
                <div
                  onClick={(e) => {
                    const img = (e.target as HTMLElement | null)?.closest("img");
                    if (img && img.src) {
                      e.preventDefault();
                      e.stopPropagation();
                      onZoomPhoto(
                        img.src,
                        img.alt || `Imagem do card Odoo (${order.customer_name})`
                      );
                    }
                  }}
                  className="rounded-xl bg-white text-slate-900 p-3.5 sm:p-4 border border-slate-300 dark:border-slate-700 overflow-x-auto shadow-inner text-xs leading-relaxed [&_img]:max-w-full [&_img]:max-h-[420px] [&_img]:h-auto [&_img]:rounded-xl [&_img]:border [&_img]:border-slate-200 [&_img]:my-2 [&_img]:shadow-sm [&_img]:cursor-zoom-in [&_table]:w-full [&_table]:border-collapse [&_table]:my-2 [&_td]:border [&_td]:border-slate-300 [&_td]:px-2.5 [&_td]:py-1.5 [&_th]:border [&_th]:border-slate-300 [&_th]:px-2.5 [&_th]:py-1.5 [&_a]:text-cyan-700 [&_a]:underline [&_ul]:list-disc [&_ul]:pl-5 [&_ol]:list-decimal [&_ol]:pl-5"
                  dangerouslySetInnerHTML={{
                    __html: scrubFactorySensitiveHtml(summary.odooDescriptionHtml),
                  }}
                />
              ) : (
                <p className="text-[11px] text-slate-400 italic">
                  Este card do Odoo não possui descrição textual adicional.
                </p>
              )}

              {/* Galeria de Anexos & Fotos Diretos do Card no Odoo */}
              {summary.odooAttachments.length > 0 && (
                <div className="space-y-2 pt-1">
                  <span className="text-[10px] font-black uppercase tracking-wider text-slate-300 block">
                    Galeria de Fotos & Anexos do Odoo ({summary.odooAttachments.length})
                  </span>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                    {summary.odooAttachments.map((att) =>
                      att.isImage ? (
                        <div
                          key={`odoo_att_${att.id}`}
                          className="group relative rounded-xl overflow-hidden bg-slate-900 border border-slate-700 hover:border-indigo-400 transition-all"
                        >
                          <button
                            type="button"
                            onClick={() => onZoomPhoto(att.url, att.fileName)}
                            className="w-full block text-left cursor-zoom-in"
                            title={`Ampliar imagem: ${att.fileName}`}
                          >
                            <img
                              src={att.url}
                              alt={att.fileName}
                              loading="lazy"
                              className="w-full h-32 object-cover bg-white"
                            />
                            <span className="absolute top-1.5 right-1.5 p-1 rounded-md bg-slate-900/80 text-white opacity-0 group-hover:opacity-100 transition-opacity">
                              <ZoomIn className="w-3.5 h-3.5" />
                            </span>
                          </button>
                          <div className="px-2 py-1.5 flex items-center justify-between gap-1.5 bg-slate-950/90 border-t border-slate-800">
                            <span className="text-[10px] text-slate-300 truncate font-semibold">
                              {att.fileName}
                            </span>
                            <a
                              href={att.downloadUrl}
                              download={att.fileName}
                              onClick={(e) => e.stopPropagation()}
                              className="p-1 rounded bg-slate-800 hover:bg-indigo-600 text-slate-200 hover:text-white shrink-0"
                              title={`Baixar ${att.fileName}`}
                            >
                              <Download className="w-3 h-3" />
                            </a>
                          </div>
                        </div>
                      ) : (
                        <a
                          key={`odoo_att_${att.id}`}
                          href={att.downloadUrl}
                          download={att.fileName}
                          className="p-3 rounded-xl bg-slate-900 border border-slate-700 hover:border-indigo-400 flex flex-col justify-between gap-2 text-slate-200 transition-all"
                          title={`Baixar anexo do Odoo: ${att.fileName}`}
                        >
                          <div className="flex items-start gap-2">
                            <FileText className="w-5 h-5 text-indigo-300 shrink-0" />
                            <span className="text-[11px] font-bold break-words line-clamp-2">
                              {att.fileName}
                            </span>
                          </div>
                          <div className="flex items-center justify-between text-[10px] text-slate-400">
                            <span>
                              {att.fileSize > 0 ? formatFileBytesShort(att.fileSize) : "Anexo"}
                            </span>
                            <span className="inline-flex items-center gap-1 text-indigo-300 font-black">
                              <Download className="w-3 h-3" />
                              Baixar
                            </span>
                          </div>
                        </a>
                      )
                    )}
                  </div>
                </div>
              )}
            </div>
          )}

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

            <textarea
              rows={4}
              value={technicalSummaryDraft}
              onChange={(e) => {
                setTechnicalSummaryDraft(e.target.value);
                markDirty();
              }}
              placeholder="Descreva ou edite aqui as instruções técnicas completas desta O.S. (furações, medidas especiais, observações de projeto, gabarito, elétrica)..."
              className="w-full p-3 rounded-xl bg-slate-900 border border-slate-700 focus:border-cyan-400 text-slate-100 text-xs leading-relaxed resize-y focus:outline-none"
            />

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
                <div
                  key={item.id || idx}
                  className={`w-full min-h-[44px] p-2 rounded-xl border flex items-center justify-between gap-2 transition-all ${
                    item.done
                      ? "bg-emerald-950/30 border-emerald-500/40 text-slate-400"
                      : "bg-slate-900 border-slate-800 text-white hover:border-cyan-500/45"
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => handleToggleChecklistItem(idx)}
                    className={`w-6 h-6 rounded-md border flex items-center justify-center shrink-0 cursor-pointer ${
                      item.done
                        ? "bg-emerald-500 border-emerald-400 text-slate-950 font-black"
                        : "border-slate-600 bg-slate-950"
                    }`}
                    title="Marcar/desmarcar etapa"
                  >
                    {item.done ? "✓" : ""}
                  </button>
                  <input
                    type="text"
                    value={item.text}
                    onChange={(e) => {
                      const val = e.target.value;
                      setChecklist((curr) =>
                        curr.map((c, ci) => (ci === idx ? { ...c, text: val } : c))
                      );
                      markDirty();
                    }}
                    onBlur={() =>
                      void persistPatch({ trelloCard: { ...trelloMeta, checklist } })
                    }
                    className={`flex-1 min-w-0 bg-transparent font-bold text-xs focus:outline-none focus:bg-slate-950/70 px-1.5 py-1 rounded ${
                      item.done ? "line-through text-slate-400" : "text-white"
                    }`}
                  />
                  <button
                    type="button"
                    onClick={async () => {
                      const next = checklist.filter((_, ci) => ci !== idx);
                      setChecklist(next);
                      await persistPatch({ trelloCard: { ...trelloMeta, checklist: next } });
                    }}
                    className="text-slate-500 hover:text-rose-400 p-1 cursor-pointer shrink-0"
                    title="Remover etapa do checklist"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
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
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2 text-[10px]">
                        <strong className="text-cyan-300">{cmt.author}</strong>
                        <span className="text-slate-500">
                          {new Date(cmt.createdAt).toLocaleString("pt-BR")}
                        </span>
                      </div>
                      {editingCommentId === cmt.id ? (
                        <div className="flex items-center gap-1.5 mt-1">
                          <input
                            type="text"
                            value={editingCommentText}
                            onChange={(e) => setEditingCommentText(e.target.value)}
                            className="flex-1 px-2 py-1 rounded-lg bg-slate-950 border border-cyan-500/50 text-white text-xs"
                          />
                          <button
                            type="button"
                            onClick={async () => {
                              const clean = editingCommentText.trim();
                              if (!clean) return;
                              const next = comments.map((c) =>
                                c.id === cmt.id
                                  ? { ...c, text: scrubFactorySensitiveText(clean) }
                                  : c
                              );
                              setComments(next);
                              setEditingCommentId(null);
                              await persistPatch({
                                trelloCard: { ...trelloMeta, comments: next },
                              });
                            }}
                            className="px-2 py-1 rounded-lg bg-emerald-600 text-white font-bold text-[11px] cursor-pointer"
                          >
                            Salvar
                          </button>
                        </div>
                      ) : (
                        <p className="text-xs text-slate-100 mt-0.5 break-words">
                          {scrubFactorySensitiveText(cmt.text)}
                        </p>
                      )}
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => {
                          setEditingCommentId(cmt.id);
                          setEditingCommentText(scrubFactorySensitiveText(cmt.text));
                        }}
                        className="text-slate-500 hover:text-cyan-300 p-1 cursor-pointer"
                        title="Editar comentário"
                      >
                        <Pencil className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={async () => {
                          const next = comments.filter((c) => c.id !== cmt.id);
                          setComments(next);
                          await persistPatch({ trelloCard: { ...trelloMeta, comments: next } });
                        }}
                        className="text-slate-500 hover:text-rose-400 p-1 cursor-pointer"
                        title="Excluir comentário"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Histórico Completo de Auditoria deste Card (Tudo Que Foi Alterado) */}
          <div className="p-4 rounded-2xl bg-slate-950 border border-slate-800 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <span className="font-black uppercase text-[11px] text-amber-300 flex items-center gap-1.5">
                <History className="w-4 h-4" />
                <span>Histórico de Alterações (Logs deste Card • {cardAuditLog.length})</span>
              </span>
            </div>

            {cardAuditLog.length === 0 ? (
              <p className="text-xs text-slate-500 italic">
                Todas as próximas alterações (movimentações, edições de specs, arquivos de corte, checklist e cronômetro) aparecerão aqui automaticamente.
              </p>
            ) : (
              <div className="space-y-2 max-h-60 overflow-y-auto pr-1">
                {cardAuditLog.map((logItem) => (
                  <div
                    key={logItem.id}
                    className="p-2.5 rounded-xl bg-slate-900 border border-slate-800 space-y-1"
                  >
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <span className="text-xs font-black text-white">
                        {logItem.action}
                      </span>
                      <span className="text-[10px] font-mono text-slate-400">
                        <strong className="text-cyan-300">{logItem.actor}</strong> •{" "}
                        {new Date(logItem.at).toLocaleString("pt-BR")}
                      </span>
                    </div>
                    {logItem.details && (
                      <p className="text-[11px] text-slate-300">{logItem.details}</p>
                    )}
                    {Array.isArray(logItem.changes) && logItem.changes.length > 0 && (
                      <div className="flex flex-wrap gap-1 pt-0.5">
                        {logItem.changes.map((chg, cIdx) => (
                          <span
                            key={`${logItem.id}_c_${cIdx}`}
                            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-slate-950 border border-slate-800 text-[10px] font-bold"
                          >
                            <span className="text-slate-400">{chg.label}:</span>
                            {chg.from && (
                              <span className="text-rose-300 line-through">{chg.from}</span>
                            )}
                            <ArrowRight className="w-2.5 h-2.5 text-cyan-400" />
                            <span className="text-emerald-300">{chg.to || "—"}</span>
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Barra Inferior Fixa de Salvamento Rápido quando há alterações pendentes */}
        {isCardFormDirty && (
          <div className="px-4 sm:px-6 py-3 border-t border-amber-400/50 bg-slate-950/95 flex items-center justify-between gap-3 shrink-0">
            <span className="text-xs font-bold text-amber-200">
              ✏️ Você alterou campos deste card. Clique para gravar tudo de uma vez:
            </span>
            <button
              type="button"
              onClick={() => void handleSaveAllCardFields()}
              disabled={isSaving}
              className="min-h-[40px] px-4 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-black text-xs inline-flex items-center gap-1.5 cursor-pointer shadow-lg"
            >
              <Save className="w-4 h-4" />
              <span>{isSaving ? "Salvando..." : "Salvar Todas as Alterações"}</span>
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
