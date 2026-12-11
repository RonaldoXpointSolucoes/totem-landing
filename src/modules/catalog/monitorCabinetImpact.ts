import { CabinetModel, EquipmentSaleConfig, MonitorCabinetImpact, MonitorOption } from "@/types/catalog";

export type { MonitorCabinetImpact };

export function normalizeEquipmentSaleConfig(raw: any): EquipmentSaleConfig | null {
  if (!raw || typeof raw !== "object") return null;
  const enabled = Boolean(raw.enabled);
  const salePriceCents = Math.max(0, Math.round(Number(raw.salePriceCents) || 0));
  const paused = Boolean(raw.paused);
  const pausedReason =
    typeof raw.pausedReason === "string" ? raw.pausedReason.trim().slice(0, 140) : "";

  if (!enabled) return null;
  return {
    enabled: true,
    salePriceCents,
    paused,
    ...(pausedReason ? { pausedReason } : {}),
  };
}

export const DEFAULT_MONITOR_CABINET_IMPACT: MonitorCabinetImpact = {
  modifiesCabinetStructure: false,
  feeMode: "none",
  deltaHeightMm: 0,
  deltaWidthMm: 0,
  deltaDepthMm: 0,
  deltaWeightKg: 0,
  packageDeltaHeightCm: 0,
  packageDeltaWidthCm: 0,
  packageDeltaDepthCm: 0,
  structuralNotes: "",
};

export interface MonitorImpactPreset {
  id: "standard" | "screen_27" | "screen_32";
  label: string;
  description: string;
  recommendedFeeCents: number;
  impact: MonitorCabinetImpact;
}

export const MONITOR_IMPACT_PRESETS: ReadonlyArray<MonitorImpactPreset> = [
  {
    id: "standard",
    label: 'Padrão até 24" (Sem alteração)',
    description: "Mantém medidas, peso e valor padrão do gabinete (+ R$ 0,00).",
    recommendedFeeCents: 0,
    impact: { ...DEFAULT_MONITOR_CABINET_IMPACT },
  },
  {
    id: "screen_27",
    label: 'Gabinete 27" (Ex: Aytek 27")',
    description:
      "Chassi ampliado e reforçado (+10cm A × +8cm L × +2cm P • +4,5kg) sem enviar monitor físico.",
    recommendedFeeCents: 30000,
    impact: {
      modifiesCabinetStructure: true,
      feeMode: "enlarged_cabinet",
      deltaHeightMm: 100,
      deltaWidthMm: 80,
      deltaDepthMm: 20,
      deltaWeightKg: 4.5,
      packageDeltaHeightCm: 10,
      packageDeltaWidthCm: 8,
      packageDeltaDepthCm: 2,
      structuralNotes: 'Gabinete ampliado e reforçado para tela 27"',
    },
  },
  {
    id: "screen_32",
    label: 'Gabinete 32" (Extra-Grande)',
    description:
      "Chassi extra-grande reforçado (+20cm A × +14cm L × +4cm P • +8,5kg) sem enviar monitor físico.",
    recommendedFeeCents: 55000,
    impact: {
      modifiesCabinetStructure: true,
      feeMode: "enlarged_cabinet",
      deltaHeightMm: 200,
      deltaWidthMm: 140,
      deltaDepthMm: 40,
      deltaWeightKg: 8.5,
      packageDeltaHeightCm: 20,
      packageDeltaWidthCm: 14,
      packageDeltaDepthCm: 4,
      structuralNotes: 'Gabinete extra-grande reforçado para tela 32"',
    },
  },
];

function clampNonNegative(val: unknown, decimals = 2): number {
  const num = Number(val);
  if (!Number.isFinite(num) || num <= 0) return 0;
  const factor = Math.pow(10, decimals);
  return Math.round(num * factor) / factor;
}

export function normalizeMonitorCabinetImpact(
  raw: any,
  fallbackPriceCents = 0
): MonitorCabinetImpact {
  const hasExplicit = raw && typeof raw === "object";
  const deltaHeightMm = hasExplicit ? clampNonNegative(raw.deltaHeightMm, 0) : 0;
  const deltaWidthMm = hasExplicit ? clampNonNegative(raw.deltaWidthMm, 0) : 0;
  const deltaDepthMm = hasExplicit ? clampNonNegative(raw.deltaDepthMm, 0) : 0;
  const deltaWeightKg = hasExplicit ? clampNonNegative(raw.deltaWeightKg, 2) : 0;
  const packageDeltaHeightCm = hasExplicit ? clampNonNegative(raw.packageDeltaHeightCm, 1) : 0;
  const packageDeltaWidthCm = hasExplicit ? clampNonNegative(raw.packageDeltaWidthCm, 1) : 0;
  const packageDeltaDepthCm = hasExplicit ? clampNonNegative(raw.packageDeltaDepthCm, 1) : 0;

  const hasDimensionOrWeightDelta =
    deltaHeightMm > 0 ||
    deltaWidthMm > 0 ||
    deltaDepthMm > 0 ||
    deltaWeightKg > 0 ||
    packageDeltaHeightCm > 0 ||
    packageDeltaWidthCm > 0 ||
    packageDeltaDepthCm > 0;

  let feeMode: MonitorCabinetImpact["feeMode"] = "none";
  if (raw?.feeMode === "physical_monitor" || raw?.feeMode === "enlarged_cabinet" || raw?.feeMode === "none") {
    feeMode = raw.feeMode;
  } else if (fallbackPriceCents > 0) {
    feeMode = "enlarged_cabinet";
  }

  if (feeMode === "none" && fallbackPriceCents > 0) {
    feeMode = "enlarged_cabinet";
  }

  const modifiesCabinetStructure =
    hasExplicit && typeof raw.modifiesCabinetStructure === "boolean"
      ? Boolean(raw.modifiesCabinetStructure || hasDimensionOrWeightDelta)
      : Boolean(hasDimensionOrWeightDelta || (fallbackPriceCents > 0 && feeMode === "enlarged_cabinet"));

  return {
    modifiesCabinetStructure,
    feeMode,
    deltaHeightMm,
    deltaWidthMm,
    deltaDepthMm,
    deltaWeightKg,
    packageDeltaHeightCm,
    packageDeltaWidthCm,
    packageDeltaDepthCm,
    structuralNotes:
      typeof raw?.structuralNotes === "string" ? raw.structuralNotes.trim().slice(0, 180) : "",
  };
}

/**
 * Extrai descrição limpa e impactos estruturais do campo `notes` do Appwrite (compatível com texto puro ou JSON).
 */
export function parseMonitorNotesEnvelope(
  notesRaw: unknown,
  context?: { priceAdjustmentCents?: number }
): {
  plainDescription: string;
  cabinetImpact: MonitorCabinetImpact;
  saleConfig: EquipmentSaleConfig | null;
  parsedJson: Record<string, any> | null;
} {
  const priceCents = Math.max(0, Math.round(Number(context?.priceAdjustmentCents) || 0));
  if (!notesRaw) {
    return {
      plainDescription: "",
      cabinetImpact: normalizeMonitorCabinetImpact(null, priceCents),
      saleConfig: null,
      parsedJson: null,
    };
  }

  if (typeof notesRaw === "string") {
    const trimmed = notesRaw.trim();
    if (!trimmed.startsWith("{")) {
      return {
        plainDescription: trimmed,
        cabinetImpact: normalizeMonitorCabinetImpact(null, priceCents),
        saleConfig: null,
        parsedJson: null,
      };
    }
    try {
      const parsed = JSON.parse(trimmed);
      if (parsed && typeof parsed === "object") {
        const plainDesc =
          typeof parsed.description === "string"
            ? parsed.description
            : typeof parsed.notes === "string"
            ? parsed.notes
            : "";
        return {
          plainDescription: plainDesc,
          cabinetImpact: normalizeMonitorCabinetImpact(parsed.cabinetImpact, priceCents),
          saleConfig: normalizeEquipmentSaleConfig(parsed.saleConfig),
          parsedJson: parsed,
        };
      }
    } catch {
      return {
        plainDescription: trimmed,
        cabinetImpact: normalizeMonitorCabinetImpact(null, priceCents),
        saleConfig: null,
        parsedJson: null,
      };
    }
  }

  return {
    plainDescription: "",
    cabinetImpact: normalizeMonitorCabinetImpact(null, priceCents),
    saleConfig: null,
    parsedJson: null,
  };
}

/**
 * Serializa descrição comercial, impacto estrutural e configuração opcional de venda avulsa em `notes` preservando compatibilidade com `isKit`/`kitItems`.
 */
export function serializeMonitorNotesEnvelope(params: {
  plainDescription?: string;
  cabinetImpact?: MonitorCabinetImpact | null;
  saleConfig?: EquipmentSaleConfig | null;
  existingKitPayload?: {
    isKit?: boolean;
    kitItems?: any[];
    kitTotalCents?: number;
  } | null;
}): string {
  const desc = String(params.plainDescription || "").trim();
  const impact = normalizeMonitorCabinetImpact(params.cabinetImpact, 0);
  const saleConfig = normalizeEquipmentSaleConfig(params.saleConfig);
  const isKit = Boolean(params.existingKitPayload?.isKit);

  const hasStructuralImpact =
    impact.modifiesCabinetStructure ||
    impact.feeMode !== "none" ||
    impact.deltaHeightMm > 0 ||
    impact.deltaWidthMm > 0 ||
    impact.deltaDepthMm > 0 ||
    impact.deltaWeightKg > 0 ||
    impact.packageDeltaHeightCm > 0 ||
    impact.packageDeltaWidthCm > 0 ||
    impact.packageDeltaDepthCm > 0;

  if (!isKit && !hasStructuralImpact && !saleConfig) {
    return desc;
  }

  const envelope: Record<string, any> = {
    ...(isKit
      ? {
          isKit: true,
          kitItems: params.existingKitPayload?.kitItems || [],
          kitTotalCents: params.existingKitPayload?.kitTotalCents || 0,
        }
      : {}),
    ...(desc ? { description: desc } : {}),
    ...(hasStructuralImpact ? { cabinetImpact: impact } : {}),
    ...(saleConfig ? { saleConfig } : {}),
    updatedAt: new Date().toISOString(),
  };

  return JSON.stringify(envelope);
}

/**
 * Dado o MonitorOption selecionado (direto ou `kit.cutoutMonitor`), retorna o monitor físico de furação
 * e os impactos no chassi + cobrança adicional.
 */
export function resolveMonitorCabinetImpact(monitor?: MonitorOption | null): {
  effectiveCutoutMonitor: MonitorOption | null;
  impact: MonitorCabinetImpact;
  cabinetStructureAdjustmentCents: number;
  equipmentMonitorPriceCents: number;
  hasStructuralChanges: boolean;
} {
  if (!monitor) {
    return {
      effectiveCutoutMonitor: null,
      impact: { ...DEFAULT_MONITOR_CABINET_IMPACT },
      cabinetStructureAdjustmentCents: 0,
      equipmentMonitorPriceCents: 0,
      hasStructuralChanges: false,
    };
  }

  const isKit = Boolean(
    monitor.isKit ||
      monitor.id === "6ac6dbf90032d4f8586e" ||
      (monitor.displayName || "").toLowerCase().includes("kit")
  );

  // Quando é Kit com monitor incluído, não há acréscimo estrutural extra pelo monitor
  const targetMonitor: MonitorOption | null = isKit
    ? monitor.cutoutMonitor || null
    : monitor;

  if (!targetMonitor) {
    return {
      effectiveCutoutMonitor: null,
      impact: { ...DEFAULT_MONITOR_CABINET_IMPACT },
      cabinetStructureAdjustmentCents: 0,
      equipmentMonitorPriceCents: 0,
      hasStructuralChanges: false,
    };
  }

  const rawPrice = Math.max(0, Math.round(Number(targetMonitor.priceAdjustmentCents) || 0));
  const impact = targetMonitor.cabinetImpact
    ? normalizeMonitorCabinetImpact(targetMonitor.cabinetImpact, rawPrice)
    : parseMonitorNotesEnvelope(targetMonitor.notes, { priceAdjustmentCents: rawPrice }).cabinetImpact;

  let cabinetStructureAdjustmentCents = 0;
  let equipmentMonitorPriceCents = 0;

  if (rawPrice > 0) {
    if (impact.feeMode === "physical_monitor" && !isKit) {
      equipmentMonitorPriceCents = rawPrice;
    } else {
      // Adicional por chassi ampliado / reforçado (inclusive se escolheu Kit sem monitor e selecionou tela 27"/32")
      cabinetStructureAdjustmentCents = rawPrice;
    }
  }

  const hasStructuralChanges = Boolean(
    impact.modifiesCabinetStructure ||
      impact.deltaHeightMm > 0 ||
      impact.deltaWidthMm > 0 ||
      impact.deltaDepthMm > 0 ||
      impact.deltaWeightKg > 0 ||
      impact.packageDeltaHeightCm > 0 ||
      impact.packageDeltaWidthCm > 0 ||
      impact.packageDeltaDepthCm > 0
  );

  return {
    effectiveCutoutMonitor: targetMonitor,
    impact,
    cabinetStructureAdjustmentCents,
    equipmentMonitorPriceCents,
    hasStructuralChanges,
  };
}

/**
 * Combina as dimensões/peso base do gabinete com o impacto do monitor selecionado.
 */
export function computeEffectiveCabinetSpecs(
  cabinet: CabinetModel,
  monitor?: MonitorOption | null
): {
  heightMm: number;
  widthMm: number;
  depthMm: number;
  weightKg: number;
  impact: MonitorCabinetImpact;
  hasStructuralDelta: boolean;
} {
  const baseH = Number(cabinet.dimensions?.heightMm) || 900;
  const baseW = Number(cabinet.dimensions?.widthMm) || 440;
  const baseD = Number(cabinet.dimensions?.depthMm) || 220;
  const baseWeight =
    Number(cabinet.weightKg || cabinet.dimensions?.weightKg || cabinet.package?.grossWeightKg) ||
    16;

  const { impact } = resolveMonitorCabinetImpact(monitor);

  const heightMm = Math.round(baseH + impact.deltaHeightMm);
  const widthMm = Math.round(baseW + impact.deltaWidthMm);
  const depthMm = Math.round(baseD + impact.deltaDepthMm);
  const weightKg = Number((baseWeight + impact.deltaWeightKg).toFixed(2));
  const hasStructuralDelta =
    impact.deltaHeightMm > 0 ||
    impact.deltaWidthMm > 0 ||
    impact.deltaDepthMm > 0 ||
    impact.deltaWeightKg > 0;

  return {
    heightMm,
    widthMm,
    depthMm,
    weightKg,
    impact,
    hasStructuralDelta,
  };
}

/**
 * Formata resumo curto das alterações de medidas/peso do monitor para exibir discretamente nos cards.
 */
export function formatMonitorStructuralDeltaLabel(impact?: MonitorCabinetImpact | null): string {
  if (!impact) return "";
  const parts: string[] = [];
  if (impact.deltaHeightMm > 0) parts.push(`+${Math.round(impact.deltaHeightMm / 10)}cm Alt`);
  if (impact.deltaWidthMm > 0) parts.push(`+${Math.round(impact.deltaWidthMm / 10)}cm Larg`);
  if (impact.deltaDepthMm > 0) parts.push(`+${Math.round(impact.deltaDepthMm / 10)}cm Prof`);
  if (impact.deltaWeightKg > 0) parts.push(`+${impact.deltaWeightKg}kg`);
  return parts.join(" • ");
}
