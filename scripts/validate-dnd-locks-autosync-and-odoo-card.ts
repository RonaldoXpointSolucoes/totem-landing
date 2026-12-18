import assert from "node:assert/strict";
import { extractProductionCardSummary } from "../src/lib/production/cabinetVisuals";
import { sanitizeOrderForProduction } from "../src/lib/production/sanitizeOrderForProduction";
import {
  ODOO_AUTO_SYNC_INTERVAL_MS,
  beginLocalBoardWrite,
  getOdooAutoSyncStatus,
  isOrderLockedByRecentLocalMutation,
  recordLocalOrderMutationLock,
  waitForLocalBoardWritesToSettle,
} from "../src/lib/odoo/odooAutoSync";

async function main() {
  // 1. Valida intervalo automático de 10 minutos e travas de mutação local contra reversão
  assert.equal(ODOO_AUTO_SYNC_INTERVAL_MS, 10 * 60 * 1000, "Auto-sync deve ser de 10 minutos");
  const status = getOdooAutoSyncStatus();
  assert.equal(status.intervalMinutes, 10, "intervalMinutes público deve reportar 10");

  assert.equal(isOrderLockedByRecentLocalMutation(["ord_test_dnd_1"]), false);
  recordLocalOrderMutationLock(["ord_test_dnd_1", "TOT-9999", 4494], 30_000);
  assert.equal(isOrderLockedByRecentLocalMutation(["ord_test_dnd_1"]), true);
  assert.equal(isOrderLockedByRecentLocalMutation(["TOT-9999"]), true);
  assert.equal(isOrderLockedByRecentLocalMutation([4494]), true);
  assert.equal(isOrderLockedByRecentLocalMutation(["ord_other"]), false);

  const releaseWrite = beginLocalBoardWrite();
  let settled = false;
  const settlePromise = waitForLocalBoardWritesToSettle(1500).then(() => {
    settled = true;
  });
  await new Promise((r) => setTimeout(r, 120));
  assert.equal(settled, false, "Deve aguardar escrita local ativa terminar antes do sync Odoo");
  releaseWrite();
  await settlePromise;
  assert.equal(settled, true, "Deve liberar barreira imediatamente após conclusão da escrita local");

  // 2. Valida que 100% das etiquetas do Odoo aparecem na capa do card sem truncamento ou ocultação indevida
  const robsonOrder = {
    $id: "ord_robson_4494",
    order_number: "ODOO-4494",
    status: "paid",
    customer_name: "Robson Hiakuna Horizontal",
    items: [
      {
        cabinet_name: "Gabinete de Parede",
        color_name: "Black & White",
        monitor_name: "Philips 24M2N32",
        printer_name: "Epson TM-T20X",
        quantity: 1,
      },
    ],
    delivery_address: {
      executionOrder: {
        productionStage: "ready_collection",
        odooTaskId: 4494,
        odooStageName: "DISPONIVEL - COLETA",
        odooPriority: "1",
        odooDateDeadline: "2026-12-22",
        odooTagNames: [
          "25/11",
          "BLACK WHITE.",
          "CORREIO SEDEX.",
          "P/ leitor bematech",
          "Sem espaço pinpad",
          "gabinete horizontal",
          "p/ Epson Tm-t20-x",
          "tela philips 24m2n32",
        ],
        odooDescriptionHtml:
          "<p>Atenção: furar fita LED frontal especial.</p><p>Referência tela: https://produto.mercadolivre.com.br/MLB-123456-monitor</p><p>Contato comercial (11) 98888-7777 valor R$ 2.490,00</p>",
        odooAttachments: [
          {
            id: 9101,
            fileName: "foto-tela-robson.jpg",
            mimeType: "image/jpeg",
            fileSize: 84200,
            isImage: true,
            url: "/api/production/odoo/image?id=9101",
            downloadUrl: "/api/production/odoo/image?id=9101&download=1",
          },
          {
            id: 9102,
            fileName: "gabarito-furo.pdf",
            mimeType: "application/pdf",
            fileSize: 42100,
            isImage: false,
            url: "/api/production/odoo/image?id=9102",
            downloadUrl: "/api/production/odoo/image?id=9102&download=1",
          },
        ],
      },
    },
  };

  const sanitized = sanitizeOrderForProduction(robsonOrder);
  const summary = extractProductionCardSummary(sanitized);

  assert.equal(
    summary.odooTags.length,
    8,
    `Todas as 8 etiquetas do Odoo devem aparecer na capa do card, recebido: ${JSON.stringify(summary.odooTags)}`
  );
  assert.ok(summary.odooTags.includes("25/11"));
  assert.ok(summary.odooTags.includes("BLACK WHITE."));
  assert.ok(summary.odooTags.includes("CORREIO SEDEX."));
  assert.ok(summary.odooTags.includes("P/ leitor bematech"));
  assert.ok(summary.odooTags.includes("Sem espaço pinpad"));
  assert.ok(summary.odooTags.includes("gabinete horizontal"));
  assert.ok(summary.odooTags.includes("p/ Epson Tm-t20-x"));
  assert.ok(summary.odooTags.includes("tela philips 24m2n32"));

  // 3. Metadados ricos do Odoo extraídos e higienizados para o chão de fábrica
  assert.equal(summary.odooTaskId, 4494);
  assert.equal(summary.odooStageName, "DISPONIVEL - COLETA");
  assert.equal(summary.odooPriorityStar, true);
  assert.equal(summary.odooDeadlineShort, "22/12");
  assert.ok(
    summary.odooDescriptionSnippet.includes("furar fita LED frontal especial"),
    "Deve extrair texto limpo da descrição HTML do Odoo"
  );
  assert.ok(
    summary.odooDescriptionSnippet.includes("[Link Mercado Livre]"),
    "Deve encurtar links longos do Mercado Livre"
  );
  assert.ok(
    !summary.odooDescriptionSnippet.includes("98888-7777") &&
      !summary.odooDescriptionSnippet.includes("2.490"),
    "Não deve vazar telefone nem preço R$ no snippet da fábrica"
  );
  assert.equal(summary.odooImageAttachments.length, 1);
  assert.equal(summary.odooDocAttachments.length, 1);

  console.log("✅ [PASS] validate-dnd-locks-autosync-and-odoo-card: OK!");
}

main().catch((err) => {
  console.error("❌ Falha em validate-dnd-locks-autosync-and-odoo-card:", err);
  process.exit(1);
});
