import assert from "node:assert/strict";
import {
  buildConfiguratorUrl,
  buildTotemKnowledgeMarkdownFromCatalog,
  CONFIGURATOR_BLUEPRINT_STEPS,
  ENDPOINT_MASTERY_GUIDE,
  ENGINEERING_CUSTOM_FEES,
  isConciergeRequestAuthorized,
  resolveCabinetModel,
  resolveColorOption,
  resolveKitMonitorWithCustomFlags,
} from "../src/lib/integrations/aiConcierge";
import {
  deleteSharedCartLocalForTest,
  getSharedCartByCode,
  createSharedCart,
} from "../src/lib/cart/sharedCartStore";
import { GRASEP_KIT_SUB_ITEMS } from "../src/modules/catalog/kitDefaults";
import { calculateTotemPrice } from "../src/modules/pricing/pricingEngine";
import {
  CABINET_MODELS,
  COLOR_OPTIONS,
  HOMOLOGATED_MONITORS,
  HOMOLOGATED_PRINTERS,
  HOMOLOGATED_READERS,
} from "../src/modules/catalog/catalogData";
import { COMMERCIAL_WHATSAPP_API_KEY } from "../src/lib/notifications/whatsappNotifier";

async function run() {
  const snapshot = {
    cabinetModels: CABINET_MODELS,
    colors: COLOR_OPTIONS,
    monitors: HOMOLOGATED_MONITORS,
    printers: HOMOLOGATED_PRINTERS,
    barcodeReaders: HOMOLOGATED_READERS,
    source: "unit_test_fixture",
  };

  assert.equal(resolveCabinetModel(snapshot, "parede").id, "cabinet-wall");
  assert.equal(resolveCabinetModel(snapshot, "balcão de mesa").id, "cabinet-countertop");
  assert.equal(resolveCabinetModel(snapshot, "totem de piso preto").id, "cabinet-floor");

  assert.equal(resolveColorOption(snapshot, undefined).id, "color-white");
  assert.equal(resolveColorOption(snapshot, "preto").id, "color-black");
  assert.equal(resolveColorOption(snapshot, "preto com branco bicolor").id, "color-black-white");

  const cfgUrl = buildConfiguratorUrl({
    modelSlug: "cabinet-floor",
    colorSlug: "color-black",
    step: 2,
  });
  assert.equal(
    cfgUrl,
    "https://totem.xpointsolucoes.com.br/monte-seu-totem?modelo=cabinet-floor&etapa=2&cor=color-black"
  );

  const markdown = buildTotemKnowledgeMarkdownFromCatalog(snapshot);
  assert.ok(markdown.includes("Catálogo Oficial Totem Pro"));
  assert.ok(markdown.includes("24/7"));
  assert.ok(markdown.includes("DESMONTADO"));
  assert.ok(markdown.includes("cabinet-wall"));
  assert.ok(markdown.includes("cabinet-countertop"));
  assert.ok(markdown.includes("cabinet-floor"));
  assert.equal(CONFIGURATOR_BLUEPRINT_STEPS.length, 6);
  assert.equal(ENGINEERING_CUSTOM_FEES.length, 3);

  const paredeModel = resolveCabinetModel(snapshot, "parede");
  const whiteColor = resolveColorOption(snapshot, "branco");
  const cutoutOnlyMonitor = HOMOLOGATED_MONITORS.find((m) => !m.isKit)!;
  const onlyCabinetQuote = calculateTotemPrice({
    cabinet: paredeModel,
    color: whiteColor,
    monitor: cutoutOnlyMonitor,
    includeAssemblyService: true, // ignorado quando não é kit
  });
  assert.equal(onlyCabinetQuote.pixTotalPriceCents, 99000, "Apenas gabinete Parede Branco deve custar exatos R$ 990,00 (furação grátis)");

  const syntheticGrasepKit = {
    id: "kit-grasep-215-i7",
    brand: "Grasep",
    model: "D-AI25T",
    displayName: 'Kit de Montagem — All-in-One Grasep 21,5" Touch Core i7',
    sizeInches: 21.5,
    vesaPattern: "100x100",
    active: true,
    isKit: true,
    priceAdjustmentCents: 379300,
    kitItems: GRASEP_KIT_SUB_ITEMS,
  };

  const fullKitDisassembled = calculateTotemPrice({
    cabinet: paredeModel,
    color: whiteColor,
    monitor: syntheticGrasepKit,
    includeAssemblyService: false,
  });
  assert.equal(fullKitDisassembled.pixTotalPriceCents, 478300, "Parede Branco + Kit Completo desmontado deve custar R$ 4.783,00");

  const fullKitAssembled = calculateTotemPrice({
    cabinet: paredeModel,
    color: whiteColor,
    monitor: syntheticGrasepKit,
    includeAssemblyService: true,
  });
  assert.equal(fullKitAssembled.pixTotalPriceCents, 578200, "Parede Branco + Kit Completo montado (+R$ 999) deve custar R$ 5.782,00");

  const kitWithoutPrinter = resolveKitMonitorWithCustomFlags(syntheticGrasepKit, {
    removedKitItemIds: ["impressora"],
  });
  const quoteWithoutPrinter = calculateTotemPrice({
    cabinet: paredeModel,
    color: whiteColor,
    monitor: kitWithoutPrinter,
    includeAssemblyService: false,
  });
  assert.equal(quoteWithoutPrinter.pixTotalPriceCents, 433300, "Removendo impressora (-R$ 450,00) do kit deve totalizar R$ 4.333,00");

  const richUrl = buildConfiguratorUrl({
    modelSlug: "cabinet-wall",
    colorSlug: "color-white",
    step: 6,
    purchaseMode: "kit",
    monitorId: "kit-grasep-215-i7",
    removedKitItemIds: ["KIT-IMP-001"],
    includeAssemblyService: true,
  });
  assert.ok(richUrl.includes("modo=kit"));
  assert.ok(richUrl.includes("kitRemovidos=KIT-IMP-001"));
  assert.ok(richUrl.includes("montagem=1"));

  const unauthorizedReq = new Request("http://localhost/api/integrations/ai-concierge", {
    method: "POST",
    headers: { "x-api-key": "invalid-secret" },
  });
  assert.equal(isConciergeRequestAuthorized(unauthorizedReq), false);

  const authorizedReq = new Request("http://localhost/api/integrations/ai-concierge", {
    method: "POST",
    headers: { "x-api-key": COMMERCIAL_WHATSAPP_API_KEY },
  });
  assert.equal(isConciergeRequestAuthorized(authorizedReq), true);
  assert.ok(ENDPOINT_MASTERY_GUIDE.actions.includes("create_shared_cart"));
  assert.ok(ENDPOINT_MASTERY_GUIDE.actions.includes("upsert_customer"));

  // Teste de criação/hidratação de carrinho pronto com pré-preenchimento cadastral e limpeza garantida
  const createdShared = await createSharedCart({
    title: "Teste Multi-Item Totem Pro",
    items: [
      { modelId: "cabinet-floor", colorId: "color-white", quantity: 4 },
      { modelId: "cabinet-wall", colorId: "color-black", quantity: 1 },
    ],
    prefill: {
      customer: {
        name: "Marcelo Araujo",
        document: "50304377000102",
        personType: "company",
      },
      deliveryAddress: {
        cep: "14505133",
        city: "Ituverava",
        state: "SP",
      },
      cep: "14505133",
      paymentMethod: "pix",
    },
  });
  try {
    const loadedShared = await getSharedCartByCode(createdShared.record.shareCode, { incrementViews: false });
    assert.ok(loadedShared?.assembly);
    assert.equal(loadedShared.assembly.itemsCount, 5);
    assert.equal(loadedShared.assembly.prefill?.customer?.name, "Marcelo Araujo");
    assert.equal(loadedShared.assembly.prefill?.customer?.document, "50304377000102");
    assert.equal(loadedShared.assembly.prefill?.deliveryAddress?.city, "Ituverava");
    assert.equal(loadedShared.assembly.prefill?.paymentMethod, "pix");
  } finally {
    deleteSharedCartLocalForTest(createdShared.record.shareCode);
  }

  console.log("✅ validate-ai-concierge passed (all assertions green).");
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
