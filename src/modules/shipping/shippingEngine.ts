import { CABINET_MODELS } from "@/modules/catalog/catalogData";
import { APPWRITE_CONFIG } from "@/lib/appwrite/config";
import { getAppwriteCatalog } from "@/lib/appwrite/server";
import { CabinetModel } from "@/types/catalog";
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

async function loadShippingCabinetCatalog(
  override?: CabinetModel[]
): Promise<CabinetModel[]> {
  if (Array.isArray(override) && override.length > 0) {
    return override;
  }

  const apiKey = (process.env.APPWRITE_API_KEY || APPWRITE_CONFIG.apiKey || "").trim();
  if (apiKey && !apiKey.includes("placeholder") && !apiKey.includes("your_")) {
    try {
      const liveCatalog = await getAppwriteCatalog();
      if (Array.isArray(liveCatalog?.cabinetModels) && liveCatalog.cabinetModels.length > 0) {
        return liveCatalog.cabinetModels as CabinetModel[];
      }
    } catch (err: any) {
      console.warn(
        "[SHIPPING] Aviso ao ler catálogo do Appwrite, usando catálogo padrão local:",
        err?.message || err
      );
    }
  }

  return CABINET_MODELS;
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

  const activeCatalogModels = await loadShippingCabinetCatalog(catalogCabinetsOverride);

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

  let correiosAllUnitsAvailable = true;
  let correiosUnavailableReason = "";
  let correiosSource: ShippingProvenanceSource = "correios_contract_ground_truth";
  let correiosSourceLabel = `Contingência Segura • Matriz Contratual ECT ${CORREIOS_CONTRACT_METADATA.contractNumber}`;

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

    const pkgSpec = resolveItemPackageSpec({
      model,
      hasKit: Boolean(item.hasKit),
      hasMonitor: Boolean(item.hasMonitor || item.monitorId),
      hasPrinter: Boolean(item.hasPrinter || item.printerId),
      hasReader: Boolean(item.hasReader || item.readerId),
      includeAssemblyService: Boolean(item.includeAssemblyService),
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

    if (!unitSedex || !unitSedex.isAvailable || !unitPac || !unitPac.isAvailable) {
      correiosAllUnitsAvailable = false;
      correiosUnavailableReason =
        unitSedex?.unavailableReason ||
        unitPac?.unavailableReason ||
        "Um ou mais itens excedem os limites operacionais dos Correios. Utilize Transportadora ou Retirada.";
    } else {
      totalSedexPriceCents += unitSedex.priceCents * qty;
      totalPacPriceCents += unitPac.priceCents * qty;
      sedexMinDays = Math.max(sedexMinDays, unitSedex.deliveryDaysMin);
      sedexMaxDays = Math.max(sedexMaxDays, unitSedex.deliveryDaysMax);
      pacMinDays = Math.max(pacMinDays, unitPac.deliveryDaysMin);
      pacMaxDays = Math.max(pacMaxDays, unitPac.deliveryDaysMax);

      if (unitSedex.provenance?.source === "correios_live_cws_api") {
        correiosSource = "correios_live_cws_api";
        correiosSourceLabel = unitSedex.provenance.sourceLabel;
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
  const isLiveCwsActive = correiosAllUnitsAvailable && correiosSource === "correios_live_cws_api";

  const rawCorreiosQuotes: ShippingQuote[] = correiosAllUnitsAvailable
    ? [
        {
          id: "correios_sedex",
          name: "SEDEX Contrato AG (Correios)",
          carrier: "Correios",
          priceCents: totalSedexPriceCents,
          unitPriceCents: avgSedexUnitCents,
          packageCount: totalItemCount,
          deliveryDaysMin: sedexMinDays,
          deliveryDaysMax: sedexMaxDays,
          description:
            totalItemCount > 1
              ? `Frete calculado para ${totalItemCount} volumes individuais (${formatCentsToBRL(avgSedexUnitCents)} por unidade) • Seguro incluso (Contrato 9912722993)`
              : isLiveCwsActive
              ? `Entrega expressa oficial online CWS com seguro de carga incluso (Contrato 9912722993)`
              : `Entrega expressa com seguro de carga incluso (Contrato 9912722993 • Contingência Segura)`,
          isAvailable: true,
          badge: "Mais Rápido",
        },
        {
          id: "correios_pac",
          name: "PAC Contrato AG (Correios)",
          carrier: "Correios",
          priceCents: totalPacPriceCents,
          unitPriceCents: avgPacUnitCents,
          packageCount: totalItemCount,
          deliveryDaysMin: pacMinDays,
          deliveryDaysMax: pacMaxDays,
          description:
            totalItemCount > 1
              ? `Frete calculado para ${totalItemCount} volumes individuais (${formatCentsToBRL(avgPacUnitCents)} por unidade) • Seguro incluso (Contrato 9912722993)`
              : isLiveCwsActive
              ? `Entrega econômica oficial online CWS com seguro de carga incluso (Contrato 9912722993)`
              : `Entrega econômica com seguro de carga incluso (Contrato 9912722993 • Contingência Segura)`,
          isAvailable: true,
          badge: "Econômico",
        },
      ]
    : [
        {
          id: "correios_sedex",
          name: "SEDEX Contrato AG (Correios)",
          carrier: "Correios",
          priceCents: 0,
          unitPriceCents: 0,
          packageCount: totalItemCount,
          deliveryDaysMin: 0,
          deliveryDaysMax: 0,
          description: "Entrega expressa dos Correios com seguro total",
          isAvailable: false,
          unavailableReason: correiosUnavailableReason,
        },
        {
          id: "correios_pac",
          name: "PAC Contrato AG (Correios)",
          carrier: "Correios",
          priceCents: 0,
          unitPriceCents: 0,
          packageCount: totalItemCount,
          deliveryDaysMin: 0,
          deliveryDaysMax: 0,
          description: "Entrega econômica dos Correios com seguro",
          isAvailable: false,
          unavailableReason: correiosUnavailableReason,
        },
      ];

  const correiosQuotes = rawCorreiosQuotes.map((q) =>
    assertAndStampQuote(q, {
      source: correiosAllUnitsAvailable ? correiosSource : "correios_contract_ground_truth",
      sourceLabel: correiosAllUnitsAvailable
        ? correiosSourceLabel
        : "Limites Operacionais Correios ECT",
      destinationCep: cepClean,
    })
  );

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
