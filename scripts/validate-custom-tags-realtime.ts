import assert from "node:assert/strict";
import {
  createCustomTagItem,
  inferCustomTagDefaults,
  normalizeProductionCustomTags,
} from "../src/lib/production/customTags";
import { extractProductionCardSummary } from "../src/lib/production/cabinetVisuals";
import { sanitizeOrderForProduction } from "../src/lib/production/sanitizeOrderForProduction";
import { buildOrderMutationAuditEntries } from "../src/lib/production/productionAudit";

// 1. Inferência automática de ícone & cor ao digitar livremente
const pinpadInf = inferCustomTagDefaults("POS na lateral");
assert.equal(pinpadInf.iconKey, "pinpad");
assert.equal(pinpadInf.tone, "indigo");

const cableInf = inferCustomTagDefaults("Cabo USB extra 3m");
assert.equal(cableInf.iconKey, "cable");
assert.equal(cableInf.tone, "emerald");

// 2. Normalização & desduplicação case-insensitive preservando ícone e cor
const t1 = createCustomTagItem({ label: "POS na lateral" })!;
const t2 = createCustomTagItem({ label: "Cabo 3m extra", iconKey: "cable", tone: "emerald" })!;
const dup = createCustomTagItem({ label: "pos na lateral" })!;
const normalized = normalizeProductionCustomTags([t1, t2, dup]);
assert.equal(normalized.length, 2, "Duplicata case-insensitive precisa ser descartada");
assert.equal(normalized[0].iconKey, "pinpad");
assert.equal(normalized[1].iconKey, "cable");
assert.equal(normalized[1].tone, "emerald");

// 3. Sanitização e extractProductionCardSummary + desduplicação com odooTagNames
const rawOrder = {
  $id: "ord_test_ctags",
  order_number: "TOT-2026-CTAG",
  status: "paid",
  customer_name: "Eduarte - NL GARCIA E CIA LTDA.",
  $createdAt: "2026-12-18T10:00:00.000Z",
  delivery_address_json: JSON.stringify({
    executionOrder: {
      productionStage: "design",
      odooTagNames: ["POS na lateral", "Urgente CNC"],
      customTags: [
        {
          id: "ct_1",
          label: "POS na lateral",
          iconKey: "pinpad",
          tone: "indigo",
        },
        {
          id: "ct_2",
          label: "Tel 11999998888 Cabo Azul",
          iconKey: "cable",
          tone: "cyan",
        },
      ],
    },
  }),
  items: [
    {
      cabinet_name: "Gabinete de Parede",
      color_name: "Branco TX",
      monitor_name: 'K-Mex 21,5"',
      printer_name: "Elgin i9",
      quantity: 1,
    },
  ],
};

const sanitized = sanitizeOrderForProduction(rawOrder);
const execOut = sanitized.delivery_address?.executionOrder as any;
assert.equal(execOut.customTags.length, 2);
assert.equal(execOut.customTags[0].iconKey, "pinpad", "iconKey não pode ser alterado pelo scrub");
assert.equal(execOut.customTags[0].tone, "indigo", "tone não pode ser alterado pelo scrub");
assert.ok(!execOut.customTags[1].label.includes("11999998888"), "Telefone em etiqueta deve ser removido");

const summary = extractProductionCardSummary(sanitized);
assert.equal(summary.customTags.length, 2);
assert.ok(
  !summary.odooTags.some((t) => t.toLowerCase() === "pos na lateral"),
  "Etiqueta manual não deve repetir na lista Odoo abaixo"
);
assert.ok(summary.odooTags.includes("Urgente CNC"));

// 4. Auditoria de adição e remoção de etiquetas
const addAudit = buildOrderMutationAuditEntries({
  orderId: "ord_test_ctags",
  orderNumber: "TOT-2026-CTAG",
  customerName: "Eduarte",
  actor: "Ronaldo",
  prevExec: { customTags: [] },
  nextExec: { customTags: [t1] },
});
assert.equal(addAudit.length, 1);
assert.equal(addAudit[0].changes?.[0]?.field, "customTags");
assert.ok(addAudit[0].action.includes("POS na lateral"));

const remAudit = buildOrderMutationAuditEntries({
  orderId: "ord_test_ctags",
  orderNumber: "TOT-2026-CTAG",
  customerName: "Eduarte",
  actor: "Ronaldo",
  prevExec: { customTags: [t1] },
  nextExec: { customTags: [] },
});
assert.equal(remAudit.length, 1);
assert.ok(remAudit[0].action.includes("Etiqueta Removida"));

console.log("[OK] validate-custom-tags-realtime passed all 4 assertions!");
