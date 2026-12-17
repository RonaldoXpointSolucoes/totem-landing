import assert from "node:assert/strict";
import {
  APPWRITE_DELIVERY_ADDRESS_MAX_CHARS,
  serializeDeliveryAddressWithBudget,
  stripBloatedHtmlAttributes,
} from "../src/lib/appwrite/deliveryAddressBudget";
import { rewriteOdooDescriptionHtmlImages } from "../src/lib/odoo/odooAttachments";

// 1. HTML inchado do Odoo com Tailwind (--tw-*) + imagens inline deve ser higienizado mantendo textos, links e proxying de /web/image
const twCss =
  "--tw-border-spacing-x: 0; --tw-border-spacing-y: 0; --tw-translate-x: 0; " +
  "font-family: ui-sans-serif, system-ui; color: rgb(15, 23, 42); ".repeat(40);
const bloatedHtml = Array.from({ length: 12 })
  .map(
    (_, idx) =>
      `<div data-last-history-steps="12345" style="${twCss}" class="prose text-sm">Passo ${
        idx + 1
      }: Impressora Epson TM-T20X + Leitor Bematech</div>`
  )
  .join("")
  .concat(
    '<img class="img-fluid" data-file-name="foto.png" src="/web/image/6227-8e5c1929/foto.png?access_token=abc">',
    '<img src="data:image/png;base64,' + "A".repeat(45000) + '">'
  );

assert.ok(bloatedHtml.length > 65535, "Input de teste precisa exceder 65.535 chars");

const rw = rewriteOdooDescriptionHtmlImages(bloatedHtml);
assert.ok(rw.html.length <= 12000, `HTML reescrito deve ser <= 12000, obteve ${rw.html.length}`);
assert.ok(!rw.html.includes("--tw-border-spacing"), "Atributos --tw-* precisam ser removidos");
assert.ok(!rw.html.includes("A".repeat(500)), "Inline base64 gigante precisa ser removido do HTML");
assert.ok(
  rw.html.includes("/api/production/odoo/image?id=6227"),
  "Imagem /web/image/{id} precisa ser preservada via proxy autenticado"
);
assert.ok(rw.inlineImageIds.includes(6227), "ID inline 6227 precisa ser extraído");
assert.ok(
  rw.html.includes("Impressora Epson TM-T20X + Leitor Bematech"),
  "Conteúdo técnico textual precisa ser mantido 100%"
);

// 2. Card com JSON extremo (> 95.000 chars) deve ser compactado abaixo de 64.000 chars mantendo dados essenciais e JSON válido
const giantAuditLog = Array.from({ length: 120 }).map((_, idx) => ({
  id: `aud_${idx}`,
  at: "2026-12-17T10:00:00.000Z",
  actor: "Odoo 18",
  scope: "card",
  action: "Atualização",
  details: `Movimento detalhado ${idx}: ` + "X".repeat(350),
}));

const giantStageHistory = Array.from({ length: 15 }).map((_, idx) => ({
  id: `stg_${idx}`,
  stageKey: "in_production",
  stageTitle: "Em Produção (CNC)",
  enteredAt: "2026-12-15T10:00:00.000Z",
  exitedAt: idx < 14 ? "2026-12-16T10:00:00.000Z" : null,
  durationMs: 86400000,
  actor: "Paulo",
  entryWip: {
    capturedAt: "2026-12-15T10:00:00.000Z",
    totalOrders: 40,
    totalUnits: 57,
    columns: {
      design: { orders: 1, units: 1 },
      pre_production: { orders: 2, units: 3 },
      pre_production_paulo: { orders: 5, units: 8 },
      in_production: { orders: 6, units: 10 },
      ready_collection: { orders: 4, units: 5 },
    },
  },
}));

const megaPayload = {
  street: "Rua Teste, 100",
  customerNotes: "Observação do cliente preservada",
  executionOrder: {
    odooTaskId: 4494,
    productionStage: "ready_collection",
    cardStatus: "producing_today",
    odooDescriptionHtml: bloatedHtml.slice(0, 32000),
    technicalHtml: bloatedHtml.slice(0, 32000),
    auditLog: giantAuditLog,
    stageHistory: giantStageHistory,
    trelloCard: {
      comments: Array.from({ length: 40 }).map((_, idx) => ({
        id: `c_${idx}`,
        author: "Operador",
        text: "Comentário longo " + "Y".repeat(600),
        createdAt: "2026-12-17T09:00:00.000Z",
      })),
    },
  },
};

assert.ok(JSON.stringify(megaPayload).length > 100000, "Payload extremo deve ultrapassar 100k chars");
const budgeted = serializeDeliveryAddressWithBudget(megaPayload);
assert.equal(budgeted.compacted, true);
assert.ok(
  budgeted.json.length <= APPWRITE_DELIVERY_ADDRESS_MAX_CHARS,
  `JSON compactado deve ser <= ${APPWRITE_DELIVERY_ADDRESS_MAX_CHARS}, obteve ${budgeted.json.length}`
);
const reparsed = JSON.parse(budgeted.json);
assert.equal(reparsed.executionOrder.odooTaskId, 4494);
assert.equal(reparsed.executionOrder.productionStage, "ready_collection");
assert.equal(reparsed.customerNotes, "Observação do cliente preservada");
assert.ok(
  stripBloatedHtmlAttributes(`<div style="--tw-x:1">Texto</div>`).includes("Texto")
);

console.log(
  `[OK] validate-delivery-address-budget passed (bloated ${bloatedHtml.length} -> ${rw.html.length} chars; mega JSON ${JSON.stringify(megaPayload).length} -> ${budgeted.json.length} chars)`
);
