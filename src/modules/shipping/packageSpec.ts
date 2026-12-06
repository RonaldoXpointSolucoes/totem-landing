import { CabinetModel, MonitorCabinetImpact, PackageDimensions } from "@/types/catalog";
import { CABINET_MODELS } from "@/modules/catalog/catalogData";

export const OFFICIAL_ORIGIN_CEP = "06754160";
export const KIT_OR_FLOOR_BOX_CM: [number, number, number] = [96, 45, 42];

export interface ItemPackageResolutionInput {
  model: CabinetModel;
  hasKit?: boolean;
  hasMonitor?: boolean;
  hasPrinter?: boolean;
  hasReader?: boolean;
  includeAssemblyService?: boolean;
  monitorImpact?: MonitorCabinetImpact | null;
}

export interface ResolvedItemPackage {
  heightCm: number;
  widthCm: number;
  depthCm: number;
  grossWeightKg: number;
  correiosCubicWeightKg: number;
  carrierCubicWeightKg: number;
  maxDimensionCm: number;
  sumDimensionsCm: number;
  hasOversizedForCorreios: boolean;
  wasAdjustedForKitOrFloor: boolean;
}

export function resolveOriginCep(envCep?: string | null): string {
  const clean = String(envCep || "").replace(/\D/g, "");
  if (!clean || clean === "06754000") {
    return OFFICIAL_ORIGIN_CEP;
  }
  return clean;
}

export function formatCepHyphen(cepRaw: string): string {
  const digits = String(cepRaw || "").replace(/\D/g, "");
  if (digits.length === 8) {
    return `${digits.slice(0, 5)}-${digits.slice(5)}`;
  }
  return cepRaw;
}

export function findCabinetModelInList(
  models: CabinetModel[],
  modelIdRaw: string
): CabinetModel | undefined {
  const idLower = String(modelIdRaw || "").trim().toLowerCase();
  const exact = models.find(
    (m) => m.id.toLowerCase() === idLower || m.slug.toLowerCase() === idLower
  );
  if (exact) return exact;

  if (idLower.includes("wall") || idLower.includes("parede")) {
    return models.find((m) => m.id === "cabinet-wall" || m.slug.includes("parede"));
  }
  if (
    idLower.includes("countertop") ||
    idLower.includes("counter") ||
    idLower.includes("balcao") ||
    idLower.includes("balcão") ||
    idLower.includes("mesa")
  ) {
    return models.find((m) => m.id === "cabinet-countertop" || m.slug.includes("balcao"));
  }
  if (
    idLower.includes("floor") ||
    idLower.includes("piso") ||
    idLower.includes("chao") ||
    idLower.includes("chão")
  ) {
    return models.find(
      (m) =>
        m.id === "cabinet-floor" || m.slug.includes("chao") || m.slug.includes("piso")
    );
  }
  return undefined;
}

function extractBasePackage(model: CabinetModel): PackageDimensions {
  const fromModel = model.package || model.dimensions?.package;
  if (
    fromModel &&
    Number(fromModel.heightCm) > 0 &&
    Number(fromModel.widthCm) > 0 &&
    Number(fromModel.depthCm) > 0 &&
    Number(fromModel.grossWeightKg) > 0
  ) {
    return {
      heightCm: Number(fromModel.heightCm),
      widthCm: Number(fromModel.widthCm),
      depthCm: Number(fromModel.depthCm),
      grossWeightKg: Number(fromModel.grossWeightKg),
    };
  }

  const fallbackModel = findCabinetModelInList(CABINET_MODELS, model.id || model.slug);
  if (fallbackModel?.package) {
    return { ...fallbackModel.package };
  }

  return {
    heightCm: 90,
    widthCm: 48,
    depthCm: 25,
    grossWeightKg: Number(model.weightKg || model.dimensions?.weightKg) || 16,
  };
}

/**
 * Resolve as dimensões e peso reais da caixa de expedição combinando o cadastro
 * do Appwrite/Catálogo com a configuração do totem (Kit, Monitor, Impressora ou Piso desmontado).
 */
export function resolveItemPackageSpec(
  input: ItemPackageResolutionInput
): ResolvedItemPackage {
  const {
    model,
    hasKit,
    hasMonitor,
    hasPrinter,
    hasReader,
    includeAssemblyService,
    monitorImpact,
  } = input;
  const basePkg = extractBasePackage(model);

  const idOrSlug = `${model.id || ""} ${model.slug || ""} ${model.name || ""}`.toLowerCase();
  const isWall = idOrSlug.includes("wall") || idOrSlug.includes("parede");
  const isFloor =
    idOrSlug.includes("floor") ||
    idOrSlug.includes("piso") ||
    idOrSlug.includes("chao") ||
    idOrSlug.includes("chão");

  const hasKitOrMonitor = Boolean(hasKit || hasMonitor || includeAssemblyService);
  const hasEquipmentOrKit = Boolean(hasKitOrMonitor || hasPrinter);

  let heightCm = basePkg.heightCm;
  let widthCm = basePkg.widthCm;
  let depthCm = basePkg.depthCm;
  let grossWeightKg = basePkg.grossWeightKg;
  let wasAdjustedForKitOrFloor = false;

  const baseVolumeCm3 = heightCm * widthCm * depthCm;
  const standardLargeVolumeCm3 =
    KIT_OR_FLOOR_BOX_CM[0] * KIT_OR_FLOOR_BOX_CM[1] * KIT_OR_FLOOR_BOX_CM[2];

  // Se houver Kit/Equipamentos ou Piso desmontado (dentro dos limites físicos <= 100cm),
  // garante no mínimo a caixa real 96x45x42 cm caso a caixa base seja menor em volume.
  if (hasEquipmentOrKit || (isFloor && Math.max(heightCm, widthCm, depthCm) <= 100)) {
    if (baseVolumeCm3 < standardLargeVolumeCm3) {
      heightCm = KIT_OR_FLOOR_BOX_CM[0];
      widthCm = KIT_OR_FLOOR_BOX_CM[1];
      depthCm = KIT_OR_FLOOR_BOX_CM[2];
      wasAdjustedForKitOrFloor = true;
    }
  }

  // Ajuste de peso físico coerente com os equipamentos embarcados
  if (isFloor && grossWeightKg <= 30) {
    grossWeightKg = Math.max(grossWeightKg, 26);
  } else if (hasKitOrMonitor && grossWeightKg <= 30) {
    const targetMinWeight = isWall ? 24 : 22;
    grossWeightKg = Math.min(29, Math.max(grossWeightKg, targetMinWeight));
  } else if (grossWeightKg <= 30) {
    const extraKg = (hasPrinter ? 1.5 : 0) + (hasReader ? 0.5 : 0);
    if (extraKg > 0) {
      grossWeightKg = Math.min(29, Number((grossWeightKg + extraKg).toFixed(2)));
    }
  }

  // Aplica ampliação dimensional e acréscimo real de peso quando o monitor selecionado altera o chassi (ex: 27" / 32")
  if (monitorImpact) {
    const pkgAddH = Math.max(
      0,
      Number(monitorImpact.packageDeltaHeightCm) ||
        Math.round((Number(monitorImpact.deltaHeightMm) || 0) / 10)
    );
    const pkgAddW = Math.max(
      0,
      Number(monitorImpact.packageDeltaWidthCm) ||
        Math.round((Number(monitorImpact.deltaWidthMm) || 0) / 10)
    );
    const pkgAddD = Math.max(
      0,
      Number(monitorImpact.packageDeltaDepthCm) ||
        Math.round((Number(monitorImpact.deltaDepthMm) || 0) / 10)
    );
    const weightAddKg = Math.max(0, Number(monitorImpact.deltaWeightKg) || 0);

    if (pkgAddH > 0) heightCm = Number((heightCm + pkgAddH).toFixed(1));
    if (pkgAddW > 0) widthCm = Number((widthCm + pkgAddW).toFixed(1));
    if (pkgAddD > 0) depthCm = Number((depthCm + pkgAddD).toFixed(1));
    if (weightAddKg > 0) {
      grossWeightKg = Number((grossWeightKg + weightAddKg).toFixed(2));
    }
  }

  const volumeM3 = (heightCm * widthCm * depthCm) / 1_000_000;
  const correiosCubicWeightKg = Number(((heightCm * widthCm * depthCm) / 6000).toFixed(2));
  const carrierCubicWeightKg = Number((volumeM3 * 300).toFixed(2));
  const maxDimensionCm = Math.max(heightCm, widthCm, depthCm);
  const sumDimensionsCm = heightCm + widthCm + depthCm;
  const hasOversizedForCorreios =
    maxDimensionCm > 100 || sumDimensionsCm > 200 || grossWeightKg > 30.5;

  return {
    heightCm,
    widthCm,
    depthCm,
    grossWeightKg,
    correiosCubicWeightKg,
    carrierCubicWeightKg,
    maxDimensionCm,
    sumDimensionsCm,
    hasOversizedForCorreios,
    wasAdjustedForKitOrFloor,
  };
}
