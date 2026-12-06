import { CABINET_MODELS, HOMOLOGATED_MONITORS } from "@/modules/catalog/catalogData";
import { APPWRITE_CONFIG } from "@/lib/appwrite/config";
import { getAppwriteCatalog } from "@/lib/appwrite/server";
import { resolveMonitorCabinetImpact } from "@/modules/catalog/monitorCabinetImpact";
import { CabinetModel, MonitorOption } from "@/types/catalog";
import {
  ShippingCalculationRequest,
  ShippingCalculationResponse,
  ShippingProvenanceSource,
  ShippingQuote,
} from "@/types/shipping";
import { assertAndStampQuote, validateShippingInput } from "./antiFailureGuard";
import { calculateCarrierQuote } from "./carrierService";
import { calculateCorreiosQuotes } from "./correiosService";
import { MAX_CORREIOS_RETRY_ATTEMPTS } from "./correiosOnlineService";
import {
  findCabinetModelInList,
  formatCepHyphen,
  resolveItemPackageSpec,
  resolveOriginCep,
} from "./packageSpec";
import { CORREIOS_CONTRACT_METADATA } from "./receiptGroundTruth";

const DEFAULT_PICKUP_ADDRESS =
  "Praça Miguel Ortega, 340, Loja 5 - Parque Assunção, Taboão da Serra - SP";

function formatCentsToBRL(cents: number): string {
  return (cents / 100).toLocaleString("pt-BR", {
    style: "currency",
    currency: "BRL",
  });
}

async function loadShippingCatalogs(
  override?: CabinetModel[]
): Promise<{ cabinetModels: CabinetModel[]; monitors: MonitorOption[] }> {
  const apiKey = (process.env.APPWRITE_API_KEY || APPWRITE_CONFIG.apiKey || "").trim();
  let liveCabinets: CabinetModel[] = CABINET_MODELS;
  let liveMonitors: MonitorOption[] = HOMOLOGATED_MONITORS;

  if (apiKey && !apiKey.includes("placeholder") && !apiKey.includes("your_")) {
    try {
      const liveCatalog = await getAppwriteCatalog();
      if (Array.isArray(liveCatalog?.cabinetModels) && liveCatalog.cabinetModels.length > 0) {
        liveCabinets = liveCatalog.cabinetModels as CabinetModel[];
      }
      if (Array.isArray(liveCatalog?.monitors) && liveCatalog.monitors.length > 0) {
        liveMonitors = liveCatalog.monitors as MonitorOption[];
      }
    } catch (err: any) {
      console.warn(
        "[SHIPPING] Aviso ao ler catálogo do Appwrite, usando catálogo padrão local:",
        err?.message || err
      );
    }
  }

  return {
    cabinetModels:
      Array.isArray(override) && override.length > 0 ? override : liveCabinets,
    monitors: liveMonitors,
  };
}

export async function calculateShippingQuotes(
  request: ShippingCalculationRequest & { catalogCabinetsOverride?: CabinetModel[] }
): Promise<ShippingCalculationResponse> {
  const { destinationCep, items, catalogCabinetsOverride } = request;
  const cepClean = (destinationCep || "").replace(/\D/g, "");
  const originCepFormatted = formatCepHyphen(
    resolveOriginCep(process.env.SHIPPING_ORIGIN_CEP)
  );

  if (cepClean.length !== 8) {
    return {
      ok: false,
      destination: { cep: destinationCep },
      originCep: originCepFormatted,
      totalGrossWeightKg: 0,
      totalCubicWeightKg: 0,
      quotes: [],
      error: "CEP inválido. O CEP de entrega deve conter 8 dígitos numéricos.",
    };
  }

  if (!items || items.length === 0) {
    return {
      ok: false,
      destination: { cep: destinationCep },
      originCep: originCepFormatted,
      totalGrossWeightKg: 0,
      totalCubicWeightKg: 0,
      quotes: [],
      error: "O carrinho está vazio. Adicione ao menos um gabinete para calcular o frete.",
    };
  }

  const { cabinetModels: activeCatalogModels, monitors: activeCatalogMonitors } =
    await loadShippingCatalogs(catalogCabinetsOverride);

  let totalGrossWeightKg = 0;
  let totalVolumeM3 = 0;
  let totalItemCount = 0;

  let totalSedexPriceCents = 0;
  let totalPacPriceCents = 0;
  let totalCarrierPriceCents = 0;

  let sedexMinDays = 1;
  let sedexMaxDays = 2;
  let pacMinDays = 3;
  let pacMaxDays = 6;
  let carrierMinDays = 3;
  let carrierMaxDays = 6;

  let sedexAllUnitsAvailable = true;
  let pacAllUnitsAvailable = true;
  let sedexUnavailableReason = "";
  let pacUnavailableReason = "";
  let sedexSource: ShippingProvenanceSource = "correios_contract_ground_truth";
  let pacSource: ShippingProvenanceSource = "correios_contract_ground_truth";
  let sedexSourceLabel = `Contingência Segura • Matriz Contratual ECT ${CORREIOS_CONTRACT_METADATA.contractNumber}`;
  let pacSourceLabel = `Contingência Segura • Matriz Contratual ECT ${CORREIOS_CONTRACT_METADATA.contractNumber}`;

  let carrierSourceLabel = "Tabela Rodoviária Fracionada Especial";

  for (const item of items) {
    const qty = Math.max(1, Math.floor(Number(item.quantity) || 1));
    const model =
      findCabinetModelInList(activeCatalogModels, item.modelId) ||
      findCabinetModelInList(CABINET_MODELS, item.modelId);

    if (!model) {
      return {
        ok: false,
        destination: { cep: destinationCep },
        originCep: originCepFormatted,
        totalGrossWeightKg: 0,
        totalCubicWeightKg: 0,
        quotes: [],
        error: `Modelo de gabinete inválido para cálculo de frete: ${item.modelId}`,
      };
    }

    totalItemCount += qty;

    const cutoutMonId = item.cutoutMonitorId || item.monitorId || null;
    const resolvedMonitor = cutoutMonId
      ? activeCatalogMonitors.find(
          (m) =>
            m.id.toLowerCase() === String(cutoutMonId).toLowerCase() ||
            (m.technicalCode &&
              m.technicalCode.toLowerCase() === String(cutoutMonId).toLowerCase())
        )
      : undefined;
    const monitorImpactRes = resolvedMonitor
      ? resolveMonitorCabinetImpact(resolvedMonitor)
      : null;

    const hasPhysicalMonitor =
      typeof item.hasMonitor === "boolean"
        ? item.hasMonitor
        : Boolean(
            resolvedMonitor &&
              (monitorImpactRes?.equipmentMonitorPriceCents ||
                resolvedMonitor.isKit ||
                (resolvedMonitor.displayName || "").toLowerCase().includes("kit"))
          );

    const pkgSpec = resolveItemPackageSpec({
      model,
      hasKit: Boolean(item.hasKit),
      hasMonitor: hasPhysicalMonitor,
      hasPrinter:
        typeof item.hasPrinter === "boolean" ? item.hasPrinter : Boolean(item.printerId),
      hasReader:
        typeof item.hasReader === "boolean" ? item.hasReader : Boolean(item.readerId),
      includeAssemblyService: Boolean(item.includeAssemblyService),
      monitorImpact: monitorImpactRes?.hasStructuralChanges
        ? monitorImpactRes.impact
        : undefined,
    });

    const unitGrossWeightKg = pkgSpec.grossWeightKg;
    const unitVolumeM3 = (pkgSpec.heightCm * pkgSpec.widthCm * pkgSpec.depthCm) / 1_000_000;

    // Valor declarado real da unidade (nunca inferior ao preço base de tabela do gabinete)
    const unitDeclaredValueCents = Math.max(
      model.basePriceCents,
      Number(item.declaredValueCents || item.unitPriceCents) || model.basePriceCents
    );

    totalGrossWeightKg += unitGrossWeightKg * qty;
    totalVolumeM3 += unitVolumeM3 * qty;

    // 1. Calcula o frete INDIVIDUAL de 1 unidade nos Correios (1 caixa = 1 etiqueta de envio)
    const unitCorreiosQuotes = await calculateCorreiosQuotes({
      destinationCep: cepClean,
      totalGrossWeightKg: unitGrossWeightKg,
      totalCubicWeightKg: pkgSpec.correiosCubicWeightKg,
      maxDimensionCm: pkgSpec.maxDimensionCm,
      sumDimensionsCm: pkgSpec.sumDimensionsCm,
      itemCount: 1,
      hasOversizedItem: pkgSpec.hasOversizedForCorreios,
      declaredValueCents: unitDeclaredValueCents,
      packageDimensionsCm: [pkgSpec.heightCm, pkgSpec.widthCm, pkgSpec.depthCm],
    });

    const unitSedex = unitCorreiosQuotes.find((q) => q.id === "correios_sedex");
    const unitPac = unitCorreiosQuotes.find((q) => q.id === "correios_pac");

    if (!unitSedex || !unitSedex.isAvailable) {
      sedexAllUnitsAvailable = false;
      if (!sedexUnavailableReason) {
        sedexUnavailableReason =
          unitSedex?.unavailableReason ||
          "Um ou mais itens excedem os limites operacionais do SEDEX nos Correios.";
      }
    } else {
      totalSedexPriceCents += unitSedex.priceCents * qty;
      sedexMinDays = Math.max(sedexMinDays, unitSedex.deliveryDaysMin);
      sedexMaxDays = Math.max(sedexMaxDays, unitSedex.deliveryDaysMax);
      if (unitSedex.provenance?.source === "correios_live_cws_api") {
        sedexSource = "correios_live_cws_api";
        sedexSourceLabel = unitSedex.provenance.sourceLabel;
      }
    }

    if (!unitPac || !unitPac.isAvailable) {
      pacAllUnitsAvailable = false;
      if (!pacUnavailableReason) {
        pacUnavailableReason =
          unitPac?.unavailableReason ||
          "Um ou mais itens excedem os limites operacionais do PAC nos Correios.";
      }
    } else {
      totalPacPriceCents += unitPac.priceCents * qty;
      pacMinDays = Math.max(pacMinDays, unitPac.deliveryDaysMin);
      pacMaxDays = Math.max(pacMaxDays, unitPac.deliveryDaysMax);
      if (unitPac.provenance?.source === "correios_live_cws_api") {
        pacSource = "correios_live_cws_api";
        pacSourceLabel = unitPac.provenance.sourceLabel;
      }
    }

    // 2. Calcula o frete INDIVIDUAL de 1 unidade na Transportadora Rodoviária Especial
    const unitCarrierQuote = calculateCarrierQuote({
      destinationCep: cepClean,
      totalGrossWeightKg: unitGrossWeightKg,
      totalCubicWeightKg: pkgSpec.carrierCubicWeightKg,
      declaredValueCents: unitDeclaredValueCents,
      itemCount: 1,
    });

    totalCarrierPriceCents += unitCarrierQuote.priceCents * qty;
    carrierMinDays = Math.max(carrierMinDays, unitCarrierQuote.deliveryDaysMin);
    carrierMaxDays = Math.max(carrierMaxDays, unitCarrierQuote.deliveryDaysMax);
    if (unitCarrierQuote.provenance?.sourceLabel) {
      carrierSourceLabel = unitCarrierQuote.provenance.sourceLabel;
    }
  }

  // Validação antifalha de integridade da carga total
  const inputCheck = validateShippingInput({
    destinationCep: cepClean,
    totalGrossWeightKg,
    itemCount: totalItemCount,
  });

  if (!inputCheck.isValid) {
    return {
      ok: false,
      destination: { cep: destinationCep },
      originCep: originCepFormatted,
      totalGrossWeightKg: 0,
      totalCubicWeightKg: 0,
      quotes: [],
      error: inputCheck.error || "Dados da carga inconsistentes.",
    };
  }

  const totalCubicWeightKg = Number((totalVolumeM3 * 300).toFixed(2));
  const avgSedexUnitCents = Math.round(totalSedexPriceCents / totalItemCount);
  const avgPacUnitCents = Math.round(totalPacPriceCents / totalItemCount);
  const avgCarrierUnitCents = Math.round(totalCarrierPriceCents / totalItemCount);
  const isLiveCwsActive =
    (sedexAllUnitsAvailable && sedexSource === "correios_live_cws_api") ||
    (pacAllUnitsAvailable && pacSource === "correios_live_cws_api");

  const stampCorreiosServiceQuote = (opts: {
    id: "correios_sedex" | "correios_pac";
    name: string;
    available: boolean;
    totalPriceCents: number;
    unitPriceCents: number;
    minDays: number;
    maxDays: number;
    source: ShippingProvenanceSource;
    sourceLabel: string;
    unavailableReason: string;
    activeKindLabel: string;
    inactiveDesc: string;
    badge: string;
  }): ShippingQuote => {
    const isLive = opts.available && opts.source === "correios_live_cws_api";
    const raw: ShippingQuote = opts.available
      ? {
          id: opts.id,
          name: opts.name,
          carrier: "Correios",
          priceCents: opts.totalPriceCents,
          unitPriceCents: opts.unitPriceCents,
          packageCount: totalItemCount,
          deliveryDaysMin: opts.minDays,
          deliveryDaysMax: opts.maxDays,
          description:
            totalItemCount > 1
              ? `Frete calculado para ${totalItemCount} volumes individuais (${formatCentsToBRL(opts.unitPriceCents)} por unidade) • Seguro incluso (Contrato 9912722993)`
              : isLive
              ? `${opts.activeKindLabel} oficial online CWS com seguro de carga incluso (Contrato 9912722993)`
              : `${opts.activeKindLabel} com seguro de carga incluso (Contrato 9912722993 • Contingência Segura)`,
          isAvailable: true,
          badge: opts.badge,
        }
      : {
          id: opts.id,
          name: opts.name,
          carrier: "Correios",
          priceCents: 0,
          unitPriceCents: 0,
          packageCount: totalItemCount,
          deliveryDaysMin: 0,
          deliveryDaysMax: 0,
          description: opts.inactiveDesc,
          isAvailable: false,
          unavailableReason: opts.unavailableReason,
        };

    return assertAndStampQuote(raw, {
      source: opts.available ? opts.source : "correios_contract_ground_truth",
      sourceLabel: opts.available ? opts.sourceLabel : "Limites Operacionais Correios ECT",
      destinationCep: cepClean,
    });
  };

  const correiosQuotes: ShippingQuote[] = [
    stampCorreiosServiceQuote({
      id: "correios_sedex",
      name: "SEDEX Contrato AG (Correios)",
      available: sedexAllUnitsAvailable,
      totalPriceCents: totalSedexPriceCents,
      unitPriceCents: avgSedexUnitCents,
      minDays: sedexMinDays,
      maxDays: sedexMaxDays,
      source: sedexSource,
      sourceLabel: sedexSourceLabel,
      unavailableReason: sedexUnavailableReason,
      activeKindLabel: "Entrega expressa",
      inactiveDesc: "Entrega expressa dos Correios com seguro total",
      badge: "Mais Rápido",
    }),
    stampCorreiosServiceQuote({
      id: "correios_pac",
      name: "PAC Contrato AG (Correios)",
      available: pacAllUnitsAvailable,
      totalPriceCents: totalPacPriceCents,
      unitPriceCents: avgPacUnitCents,
      minDays: pacMinDays,
      maxDays: pacMaxDays,
      source: pacSource,
      sourceLabel: pacSourceLabel,
      unavailableReason: pacUnavailableReason,
      activeKindLabel: "Entrega econômica",
      inactiveDesc: "Entrega econômica dos Correios com seguro",
      badge: "Econômico",
    }),
  ];

  const rawCarrierQuote: ShippingQuote = {
    id: "transportadora_express",
    name: "Transportadora Rodoviária Especial",
    carrier: "X-Point Cargo Industrial",
    priceCents: totalCarrierPriceCents,
    unitPriceCents: avgCarrierUnitCents,
    packageCount: totalItemCount,
    deliveryDaysMin: carrierMinDays,
    deliveryDaysMax: carrierMaxDays,
    description:
      totalItemCount > 1
        ? `Frete calculado para ${totalItemCount} volumes individuais (${formatCentsToBRL(avgCarrierUnitCents)} por unidade) • Transporte especializado com seguro total`
        : `Transporte especializado para cargas volumétricas, com seguro total e proteção paletizada`,
    isAvailable: true,
    badge: "Carga Segura",
  };

  const carrierQuote = assertAndStampQuote(rawCarrierQuote, {
    source: "carrier_road_freight",
    sourceLabel: carrierSourceLabel,
    destinationCep: cepClean,
  });

  // 3. Retirada na Fábrica (Gratuita)
  const pickupAddress =
    process.env.SHIPPING_PICKUP_ADDRESS || DEFAULT_PICKUP_ADDRESS;
  const rawPickupQuote: ShippingQuote = {
    id: "retirada_fabrica",
    name: "Retirada na Fábrica",
    carrier: "X-Point Engenharia (SP)",
    priceCents: 0,
    unitPriceCents: 0,
    packageCount: totalItemCount,
    deliveryDaysMin: 5,
    deliveryDaysMax: 8,
    description: `Coleta direta sem custo após produção e usinagem CNC (${pickupAddress})`,
    isAvailable: true,
    badge: "Grátis",
  };

  const pickupQuote = assertAndStampQuote(rawPickupQuote, {
    source: "factory_pickup",
    sourceLabel: "Retirada Presencial na Fábrica",
    destinationCep: cepClean,
  });

  const allQuotes: ShippingQuote[] = [
    ...correiosQuotes,
    carrierQuote,
    pickupQuote,
  ];

  // Ordenação: disponíveis primeiro, depois por preço crescente
  allQuotes.sort((a, b) => {
    if (a.isAvailable && !b.isAvailable) return -1;
    if (!a.isAvailable && b.isAvailable) return 1;
    return a.priceCents - b.priceCents;
  });

  return {
    ok: true,
    destination: {
      cep: destinationCep,
    },
    originCep: originCepFormatted,
    totalGrossWeightKg: Number(totalGrossWeightKg.toFixed(2)),
    totalCubicWeightKg,
    packageCount: totalItemCount,
    quotes: allQuotes,
    antiFailureStatus: {
      isActive: true,
      liveCwsActive: isLiveCwsActive,
      mode: isLiveCwsActive ? "correios_live_cws_api" : "correios_contract_ground_truth",
      auditedPrecision: CORREIOS_CONTRACT_METADATA.auditedAveragePrecision,
      receiptsVerifiedCount: CORREIOS_CONTRACT_METADATA.auditedReceiptsCount,
      contractNumber: CORREIOS_CONTRACT_METADATA.contractNumber,
      agency: CORREIOS_CONTRACT_METADATA.agency,
      maxRetryAttempts: MAX_CORREIOS_RETRY_ATTEMPTS,
    },
  };
}
