import assert from "node:assert/strict";
import {
  CABINET_MODELS,
  COLOR_OPTIONS,
  HOMOLOGATED_MONITORS,
  HOMOLOGATED_PRINTERS,
  HOMOLOGATED_READERS,
} from "../src/modules/catalog/catalogData";
import {
  buildCustomUpsellKitMonitor,
  calculateKitTotalCents,
  mergeServerCatalogKitItems,
  resolveCatalogSaleSubItems,
  resolveEquipmentUpsellSummary,
  resolveKitEquipmentSummary,
} from "../src/modules/catalog/kitDefaults";
import {
  parseMonitorNotesEnvelope,
  serializeMonitorNotesEnvelope,
} from "../src/modules/catalog/monitorCabinetImpact";
import { calculateTotemPrice } from "../src/modules/pricing/pricingEngine";
import { MonitorOption } from "../src/types/catalog";

function run() {
  console.log("=== Validação: Modo Duplo (Dell Referência x Compra) & 4ª Opção Personalizada ===");

  const wallModel = CABINET_MODELS.find((m) => m.id === "cabinet-wall") || CABINET_MODELS[0];
  const whiteColor = COLOR_OPTIONS[0];
  const grasepKit = HOMOLOGATED_MONITORS.find((m) => m.id === "kit-grasep-215-i7")!;
  assert.ok(grasepKit, "Kit Grasep deve existir");

  // 1. Admin configura um monitor Dell com Modo Duplo (Referência R$ 0 + Venda Avulsa R$ 1.390,00)
  const serializedNotes = serializeMonitorNotesEnvelope({
    plainDescription: "Monitor Dell Full HD para recorte VESA.",
    saleConfig: {
      enabled: true,
      salePriceCents: 139000,
      paused: false,
    },
  });
  const parsedNotes = parseMonitorNotesEnvelope(serializedNotes, { priceAdjustmentCents: 0 });
  assert.equal(parsedNotes.plainDescription, "Monitor Dell Full HD para recorte VESA.");
  assert.equal(parsedNotes.saleConfig?.enabled, true);
  assert.equal(parsedNotes.saleConfig?.salePriceCents, 139000);
  assert.equal(parsedNotes.saleConfig?.paused, false);

  const dellMonitor: MonitorOption = {
    id: "mon-dell-p2422h",
    brand: "DELL",
    model: "P2422H",
    displayName: "Dell P2422H",
    sizeInches: 23.8,
    vesaPattern: "100x100",
    active: true,
    priceAdjustmentCents: 0,
    notes: parsedNotes.plainDescription,
    cabinetImpact: parsedNotes.cabinetImpact,
    saleConfig: parsedNotes.saleConfig || undefined,
  };

  // 2. Quando o cliente escolhe Dell na rota "Quero APENAS o Gabinete", NÃO deve cobrar nada pelo monitor
  const cabOnlyWithDell = calculateTotemPrice({
    cabinet: wallModel,
    color: whiteColor,
    monitor: dellMonitor,
    printer: HOMOLOGATED_PRINTERS[0],
    barcodeReader: HOMOLOGATED_READERS[0],
  });
  assert.equal(cabOnlyWithDell.equipmentAdjustmentCents, 0);
  assert.equal(cabOnlyWithDell.cabinetStructureAdjustmentCents, 0);
  assert.equal(cabOnlyWithDell.pixTotalPriceCents, wallModel.pixPriceCents || wallModel.basePriceCents);

  // 3. No upsell final, itens com valor R$ 0 (EMB-TOTEM-001 e suposto item avulso com R$ 0) NUNCA aparecem
  const zeroSaleMonitor: MonitorOption = {
    ...HOMOLOGATED_MONITORS.find((m) => m.id === "mon-elgin-215")!,
    saleConfig: {
      enabled: true,
      salePriceCents: 0,
      paused: false,
    },
  };
  const pausedSaleMonitor: MonitorOption = {
    ...HOMOLOGATED_MONITORS.find((m) => m.id === "mon-bematech-185")!,
    saleConfig: {
      enabled: true,
      salePriceCents: 115000,
      paused: true,
      pausedReason: "Sem estoque no fornecedor",
    },
  };

  const catalogMonitors = [...HOMOLOGATED_MONITORS, dellMonitor, zeroSaleMonitor, pausedSaleMonitor];
  const upsell = resolveEquipmentUpsellSummary(catalogMonitors, {
    monitors: catalogMonitors,
    printers: HOMOLOGATED_PRINTERS,
    barcodeReaders: HOMOLOGATED_READERS,
  });
  assert.ok(upsell, "Upsell deve existir");
  assert.equal(
    upsell.customSelectableItems.some((i) => i.id === "EMB-TOTEM-001"),
    false,
    "Embalagem de valor R$ 0,00 NÃO pode estar disponível na opção Personalizada"
  );
  assert.equal(
    upsell.customSelectableItems.some((i) => (i.priceCents || 0) <= 0),
    false,
    "Nenhum item com valor <= 0 pode ser aceito na opção Personalizada"
  );
  assert.equal(
    upsell.customSelectableItems.some((i) => i.id === "sale-monitor-mon-dell-p2422h" && !i.paused),
    true,
    "Dell P2422H habilitado e pago deve estar disponível na opção Personalizada"
  );
  const pausedCustomItem = upsell.customSelectableItems.find(
    (i) => i.id === "sale-monitor-mon-bematech-185"
  );
  assert.equal(pausedCustomItem?.paused, true, "Item pausado deve aparecer marcado como sem estoque");

  // 4. Tentativa de selecionar vazio, apenas R$ 0 ou item pausado retorna null
  assert.equal(
    buildCustomUpsellKitMonitor({
      baseKit: upsell.kitOption,
      selectedItemIds: [],
      availableCustomItems: upsell.customSelectableItems,
      cutoutMonitor: dellMonitor,
    }),
    null
  );
  assert.equal(
    buildCustomUpsellKitMonitor({
      baseKit: upsell.kitOption,
      selectedItemIds: ["EMB-TOTEM-001", "sale-monitor-mon-bematech-185"],
      availableCustomItems: upsell.customSelectableItems,
      cutoutMonitor: dellMonitor,
    }),
    null,
    "Não deve permitir montar opção personalizada somente com item R$ 0 ou pausado"
  );

  // 5. Compra personalizada de acessórios elétricos (Coolers R$ 92 + Botão R$ 30 = R$ 122) preserva recorte do Monitor Dell
  const accOnlyCustom = buildCustomUpsellKitMonitor({
    baseKit: upsell.kitOption,
    selectedItemIds: ["KIT-COOL-002", "KIT-BOT-001"],
    availableCustomItems: upsell.customSelectableItems,
    cutoutMonitor: dellMonitor,
    catalog: {
      monitors: catalogMonitors,
      printers: HOMOLOGATED_PRINTERS,
      barcodeReaders: HOMOLOGATED_READERS,
    },
  });
  assert.ok(accOnlyCustom);
  assert.equal(accOnlyCustom.priceAdjustmentCents, 12200);
  assert.equal(accOnlyCustom.cutoutMonitor?.id, dellMonitor.id);
  const accOnlySummary = resolveKitEquipmentSummary({
    monitor: accOnlyCustom,
    printerName: HOMOLOGATED_PRINTERS[0].displayName,
    readerName: HOMOLOGATED_READERS[0].displayName,
  });
  assert.equal(accOnlySummary.hasMonitorInKit, false);
  assert.equal(accOnlySummary.cutoutMonitorName, "Dell P2422H");
  assert.equal(accOnlySummary.kitPriceCents, 12200);
  assert.equal(
    accOnlySummary.includedSubItems.some((i) => i.id === "EMB-TOTEM-001"),
    false,
    "Embalagem R$ 0 não entra nos itens enviados do pacote personalizado"
  );

  // 6. Cliente muda de ideia no final e compra o Monitor Dell (R$ 1.390) + Coolers (R$ 92) = R$ 1.482
  const dellWithCoolers = buildCustomUpsellKitMonitor({
    baseKit: upsell.kitOption,
    selectedItemIds: ["sale-monitor-mon-dell-p2422h", "KIT-COOL-002"],
    availableCustomItems: upsell.customSelectableItems,
    cutoutMonitor: dellMonitor,
    catalog: {
      monitors: catalogMonitors,
      printers: HOMOLOGATED_PRINTERS,
      barcodeReaders: HOMOLOGATED_READERS,
    },
  });
  assert.ok(dellWithCoolers);
  assert.equal(dellWithCoolers.priceAdjustmentCents, 139000 + 9200);
  assert.equal(dellWithCoolers.sizeInches, 23.8);
  assert.equal(dellWithCoolers.vesaPattern, "100x100");
  const dellPricing = calculateTotemPrice({
    cabinet: wallModel,
    color: whiteColor,
    monitor: dellWithCoolers,
    printer: HOMOLOGATED_PRINTERS[0],
    barcodeReader: null,
  });
  assert.equal(
    dellPricing.pixTotalPriceCents,
    (wallModel.pixPriceCents || wallModel.basePriceCents) + 148200
  );

  // 7. Recálculo autoritativo no servidor (mergeServerCatalogKitItems) valida Dell + Coolers e bloqueia EMB R$ 0
  const serverMerged = mergeServerCatalogKitItems(
    grasepKit,
    dellWithCoolers.kitItems,
    {
      monitors: catalogMonitors,
      printers: HOMOLOGATED_PRINTERS,
      barcodeReaders: HOMOLOGATED_READERS,
    }
  );
  assert.equal(calculateKitTotalCents(serverMerged.kitItems), 148200);
  const embOnServer = serverMerged.kitItems?.find((i) => i.id === "EMB-TOTEM-001");
  assert.equal(embOnServer?.selected, false, "Servidor deve manter EMB-TOTEM-001 desmarcado quando enviado false/custom");

  // Confirma que resolveCatalogSaleSubItems nunca gera itens <= 0
  const saleAddons = resolveCatalogSaleSubItems({
    monitors: catalogMonitors,
    printers: HOMOLOGATED_PRINTERS,
    barcodeReaders: HOMOLOGATED_READERS,
  });
  assert.ok(saleAddons.every((a) => a.priceCents > 0));

  console.log("✓ Todos os cenários de Modo Duplo & Opção Personalizada sem valor zero passaram!");
}

run();
