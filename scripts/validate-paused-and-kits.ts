import assert from "node:assert/strict";
import {
  DEFAULT_KIT_SUB_ITEMS,
  GRASEP_DAI25T_MONITOR_SUBITEM,
  GRASEP_KIT_SUB_ITEMS,
  calculateKitTotalCents,
  doesKitIncludeMonitor,
  doesKitIncludePrinter,
  mergeServerCatalogKitItems,
  resolveKitEquipmentSummary,
  resolveEquipmentUpsellSummary,
  buildUpsellKitMonitor,
} from "../src/modules/catalog/kitDefaults";
import {
  CABINET_MODELS,
  COLOR_OPTIONS,
  HOMOLOGATED_MONITORS,
} from "../src/modules/catalog/catalogData";
import { calculateTotemPrice } from "../src/modules/pricing/pricingEngine";

function run() {
  console.log("=== Validação: Itens Pausados & Novo Kit Grasep D-AI25T ===");

  // 1. Pausa do Aytek 24" dentro do Kit padrão
  const pausedAytekKit = HOMOLOGATED_MONITORS.find((m) => m.id === "6ac6dbf90032d4f8586e");
  assert.ok(pausedAytekKit, "Kit Aytek 24\" deve existir no fallback");
  const aytekItems = pausedAytekKit.kitItems || DEFAULT_KIT_SUB_ITEMS;
  const aytekPc = aytekItems.find((i) => i.id === "kit-monitor-touch");
  assert.equal(aytekPc?.paused, true, "PC AIO Aytek deve estar pausado");
  assert.equal(aytekPc?.selected, false, "PC pausado não pode estar selecionado");
  assert.equal(doesKitIncludeMonitor(aytekItems), false, "Kit com PC pausado não inclui monitor");
  assert.equal(doesKitIncludePrinter(aytekItems), true, "Impressora do Kit continua ativa");
  assert.equal(
    calculateKitTotalCents(aytekItems),
    81300,
    "Valor do Kit com Aytek pausado deve somar apenas impressora + acessórios (R$ 813,00)"
  );

  // 2. Tentativa de adulteração: cliente tenta enviar selected: true para item pausado
  const tamperedMerged = mergeServerCatalogKitItems(pausedAytekKit, [
    { id: "kit-monitor-touch", selected: true },
    { id: "KIT-IMP-001", selected: true },
  ]);
  const mergedAytekPc = tamperedMerged.kitItems?.find((i) => i.id === "kit-monitor-touch");
  assert.equal(mergedAytekPc?.paused, true);
  assert.equal(mergedAytekPc?.selected, false, "Servidor deve bloquear seleção de item pausado");
  assert.equal(tamperedMerged.priceAdjustmentCents, 81300);

  // 3. Novo Kit Grasep D-AI25T 21,5" Touch Core i7 (R$ 2.980,00)
  const grasepKit = HOMOLOGATED_MONITORS.find((m) => m.id === "kit-grasep-215-i7");
  assert.ok(grasepKit, "Novo Kit Grasep D-AI25T deve existir no catálogo");
  assert.equal(GRASEP_DAI25T_MONITOR_SUBITEM.priceCents, 298000, "PC Grasep deve custar R$ 2.980,00");
  assert.ok(
    GRASEP_DAI25T_MONITOR_SUBITEM.osNotice?.toLowerCase().includes("trial"),
    "Aviso de Windows Trial obrigatório"
  );
  assert.ok(
    GRASEP_DAI25T_MONITOR_SUBITEM.warrantyInfo?.includes("3 meses"),
    "Garantia de 3 meses obrigatória"
  );
  assert.equal(doesKitIncludeMonitor(GRASEP_KIT_SUB_ITEMS), true);
  assert.equal(doesKitIncludePrinter(GRASEP_KIT_SUB_ITEMS), true);
  assert.equal(
    calculateKitTotalCents(GRASEP_KIT_SUB_ITEMS),
    379300,
    "Kit Grasep completo (R$ 2.980 + R$ 813) = R$ 3.793,00"
  );

  // 4. Precificação com Gabinete de Parede (PIX R$ 990 + Kit R$ 3.793 = R$ 4.783,00)
  const wallModel = CABINET_MODELS.find((m) => m.id === "cabinet-wall") || CABINET_MODELS[0];
  const whiteColor = COLOR_OPTIONS[0];
  const pricing = calculateTotemPrice({
    cabinet: wallModel,
    color: whiteColor,
    monitor: grasepKit,
    printer: null,
    barcodeReader: null,
    customization: null,
    includeAssemblyService: false,
  });
  assert.equal(pricing.pixTotalPriceCents, 99000 + 379300);

  // 5. Ficha CNC / Resumo do Kit resolve o Grasep corretamente
  const summary = resolveKitEquipmentSummary({
    monitor: grasepKit,
    printer: null,
    barcodeReader: null,
  });
  assert.equal(summary.hasMonitorInKit, true);
  assert.equal(summary.hasPrinterInKit, true);
  assert.ok(summary.kitMonitorModel.includes("Grasep"));

  // 6. Resumo do Kit com Aytek pausado trata monitor como ausente e informa removedSubItems
  const pausedSummary = resolveKitEquipmentSummary({
    monitor: pausedAytekKit,
    printer: null,
    barcodeReader: null,
  });
  assert.equal(pausedSummary.hasMonitorInKit, false);
  assert.ok(
    pausedSummary.removedSubItems.some((i) => i.id === "kit-monitor-touch" && i.paused),
    "Item pausado deve aparecer fora da lista de envio"
  );

  // 7. Rota "Quero APENAS o Gabinete": equipamentos com preço cadastrado não devem cobrar nada (+ R$ 0,00)
  const standalonePaidLookalikeMonitor = {
    ...HOMOLOGATED_MONITORS.find((m) => m.id === "mon-grasep-dai25t")!,
    isKit: false,
    priceAdjustmentCents: 290000,
  };
  const cabinetOnlyPricing = calculateTotemPrice({
    cabinet: wallModel,
    color: whiteColor,
    monitor: standalonePaidLookalikeMonitor,
    printer: null,
    barcodeReader: null,
    customization: null,
    includeAssemblyService: true, // mesmo se flag residual vier true, deve ser bloqueado fora do Kit
  });
  assert.equal(cabinetOnlyPricing.equipmentAdjustmentCents, 0, "Apenas Gabinete deve ter R$ 0 em equipamentos");
  assert.equal(cabinetOnlyPricing.assemblyServiceAdjustmentCents, 0, "Apenas Gabinete não cobra montagem de Kit");
  assert.equal(cabinetOnlyPricing.pixTotalPriceCents, 99000, "Total Apenas Gabinete deve ser somente o chassi (R$ 990,00)");

  // 8. Upsell no final da rota Apenas Gabinete ("full", "pc_only", "printer_only")
  const upsellSummary = resolveEquipmentUpsellSummary(HOMOLOGATED_MONITORS);
  assert.ok(upsellSummary, "Deve resolver oferta de Upsell com Kit ativo");
  assert.equal(upsellSummary.fullKitTotalCents, 379300);
  assert.equal(upsellSummary.pcOnlyTotalCents, 298000);
  assert.equal(upsellSummary.printerOnlyTotalCents, 45000);

  const pcOnlyUpsellMonitor = buildUpsellKitMonitor(
    upsellSummary.kitOption,
    "pc_only",
    standalonePaidLookalikeMonitor
  );
  const pcOnlyPricing = calculateTotemPrice({
    cabinet: wallModel,
    color: whiteColor,
    monitor: pcOnlyUpsellMonitor,
    printer: null,
    barcodeReader: null,
  });
  assert.equal(pcOnlyPricing.equipmentAdjustmentCents, 298000, "Upsell só PC deve cobrar R$ 2.980,00");
  assert.equal(pcOnlyPricing.pixTotalPriceCents, 99000 + 298000);

  const printerOnlyUpsellMonitor = buildUpsellKitMonitor(
    upsellSummary.kitOption,
    "printer_only",
    standalonePaidLookalikeMonitor
  );
  const printerOnlyPricing = calculateTotemPrice({
    cabinet: wallModel,
    color: whiteColor,
    monitor: printerOnlyUpsellMonitor,
    printer: null,
    barcodeReader: null,
  });
  assert.equal(printerOnlyPricing.equipmentAdjustmentCents, 45000, "Upsell só Impressora deve cobrar R$ 450,00");
  assert.equal(printerOnlyUpsellMonitor.cutoutMonitor?.id, "mon-grasep-dai25t", "Recorte do monitor deve ser preservado");

  console.log("✓ Todos os 8 blocos de validação passaram!");
}

run();
