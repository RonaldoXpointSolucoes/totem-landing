import assert from "node:assert/strict";
import {
  buildConfiguratorUrl,
  buildTotemKnowledgeMarkdownFromCatalog,
  isConciergeRequestAuthorized,
  resolveCabinetModel,
  resolveColorOption,
} from "../src/lib/integrations/aiConcierge";
import {
  CABINET_MODELS,
  COLOR_OPTIONS,
  HOMOLOGATED_MONITORS,
  HOMOLOGATED_PRINTERS,
  HOMOLOGATED_READERS,
} from "../src/modules/catalog/catalogData";
import { COMMERCIAL_WHATSAPP_API_KEY } from "../src/lib/notifications/whatsappNotifier";

function run() {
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
  assert.ok(markdown.includes("cabinet-wall"));
  assert.ok(markdown.includes("cabinet-countertop"));
  assert.ok(markdown.includes("cabinet-floor"));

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

  console.log("✅ validate-ai-concierge passed (all assertions green).");
}

run();
