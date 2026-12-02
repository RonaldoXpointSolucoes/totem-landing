import assert from "node:assert/strict";
import {
  PRODUCTION_STAGE_COLUMNS,
  isOrderPaymentConfirmed,
  resolveOrderProductionStage,
  validateProductionTransition,
  buildStatusUpdateForProductionStage,
} from "../src/lib/production/productionStages";
import {
  extractColorSwatch,
  resolveCabinetImageUrl,
  extractProductionCardSummary,
} from "../src/lib/production/cabinetVisuals";

function runTask1Tests() {
  console.log("🧪 [Task 1] Validando estágios de produção e extração visual de cards...");

  // 1. As 6 colunas oficiais espelhando o fluxo Odoo
  assert.equal(PRODUCTION_STAGE_COLUMNS.length, 6);
  assert.deepEqual(
    PRODUCTION_STAGE_COLUMNS.map((c) => c.key),
    ["design", "pre_production", "in_production", "ready_collection", "ready_pickup", "dispatched"]
  );

  // 2. Resolução automática de Retirada vs Coleta no estágio ready
  const readyPickupOrder = {
    $id: "ord_pickup_1",
    order_number: "TOT-2026-001",
    status: "ready",
    shipping_method: { id: "retirada_fabrica", name: "Retirada na Fábrica" },
    delivery_address: {},
    payment: { status: "paid" },
  };
  assert.equal(resolveOrderProductionStage(readyPickupOrder), "ready_pickup");

  const readyCorreiosOrder = {
    $id: "ord_corr_1",
    order_number: "TOT-2026-002",
    status: "ready",
    shipping_method: { id: "correios_sedex", name: "Correios SEDEX" },
    delivery_address: {},
    payment: { status: "paid" },
  };
  assert.equal(resolveOrderProductionStage(readyCorreiosOrder), "ready_collection");

  // 3. Pedido pago colocado em Projetar (design) preserva estágio design
  const paidInDesignOrder = {
    $id: "ord_design_paid",
    order_number: "TOT-2026-003",
    status: "paid",
    delivery_address: {
      executionOrder: { productionStage: "design" },
    },
    payment: { status: "paid" },
  };
  assert.equal(resolveOrderProductionStage(paidInDesignOrder), "design");
  assert.equal(isOrderPaymentConfirmed(paidInDesignOrder), true);

  // 4. Trava anti-corte: orçamento customizado NÃO pago bloqueado ao avançar de design para corte
  const unpaidCustomOrder = {
    $id: "ord_cust_unpaid",
    order_number: "CUST-2026-009",
    status: "awaiting_custom_analysis",
    delivery_address: {},
    payment: { status: "pending" },
  };
  assert.equal(isOrderPaymentConfirmed(unpaidCustomOrder), false);
  assert.equal(resolveOrderProductionStage(unpaidCustomOrder), "design");

  const blockedAdvance = validateProductionTransition(unpaidCustomOrder, "pre_production");
  assert.equal(blockedAdvance.ok, false);
  if (!blockedAdvance.ok) {
    assert.equal(blockedAdvance.statusCode, 409);
  }

  const allowedDesign = validateProductionTransition(unpaidCustomOrder, "design");
  assert.equal(allowedDesign.ok, true);

  // 5. Pedido pago pode avançar entre todas as colunas e resolve próximo status corretamente
  const paidOrder = {
    $id: "ord_paid_1",
    order_number: "TOT-2026-004",
    status: "paid",
    delivery_address: {},
    payment: { status: "paid" },
  };
  assert.equal(validateProductionTransition(paidOrder, "in_production").ok, true);
  assert.deepEqual(buildStatusUpdateForProductionStage(paidOrder, "design"), {
    nextStatus: "paid",
    nextProductionStage: "design",
  });
  assert.deepEqual(buildStatusUpdateForProductionStage(paidOrder, "ready_pickup"), {
    nextStatus: "ready",
    nextProductionStage: "ready_pickup",
  });

  // 6. Cor & Swatches normalizados sem sufixos "(MaDeFibra BP)"
  const bwSwatch = extractColorSwatch("Black & White (MaDeFibra BP)");
  assert.equal(bwSwatch.label, "Black & White");
  assert.equal(bwSwatch.isDual, true);
  assert.equal(bwSwatch.primaryHex, "#18181b");
  assert.equal(bwSwatch.secondaryHex, "#f8fafc");

  const whiteSwatch = extractColorSwatch("Branco TX (MaDeFibra BP)");
  assert.equal(whiteSwatch.label, "Branco TX");
  assert.equal(whiteSwatch.isDual, false);

  // 7. Extração visual de card com múltiplas unidades, kit sem tela e impressora
  const richOrder = {
    $id: "ord_rich_1",
    order_number: "TOT-2026-005",
    status: "in_production",
    shipping_method: { id: "retirada_fabrica", name: "Retirada na Fábrica / Frete Isento" },
    delivery_address: {
      city: "Taboão da Serra",
      state: "SP",
      customerNotes: "Sem corte pinpad no gabinete horizontal",
      executionOrder: {
        attachments: [
          { id: "att1", type: "image", url: "https://example.com/foto.png", caption: "Foto monitor" },
        ],
      },
    },
    manufacturing_sheets: [
      {
        itemIndex: 0,
        screenSpecs: { screenCutoutMm: "Monitor Philips 23.8 (528 x 297 mm)" },
        printerSpecs: { slotOpeningMm: "Rasgo frontal 80mm" },
        customizationNotes: "Furar saída cabo traseira",
        kitItemsSnapshot: [
          { id: "kit-monitor-grasep-dai25t", name: 'All-in-One Grasep 21,5" Touch', category: "monitor", selected: false, priceCents: 298000 },
          { id: "KIT-IMP-001", name: "IMPRESSORA PDV - VT-8360 80mm", category: "printer", selected: true, priceCents: 45000 },
        ],
      },
    ],
    items: [
      {
        cabinet_name: "Gabinete de Parede",
        color_name: "Black & White (MaDeFibra BP)",
        quantity: 3,
        monitor_name: "Philips 23.8 (Furação CNC p/ Monitor do Cliente • S/ Monitor no Kit)",
        printer_name: "IMPRESSORA PDV - VT-8360 80mm (Inclusa no Kit)",
        reader_name: "Sem leitor",
      },
    ],
  };

  const summary = extractProductionCardSummary(richOrder);
  assert.equal(summary.totalUnits, 3);
  assert.equal(summary.isMultiUnit, true);
  assert.equal(summary.deliveryType, "pickup");
  assert.equal(summary.hasAnyAlert, true);
  assert.equal(summary.attachmentCount, 1);
  assert.ok(summary.primaryImageUrl.startsWith("/images/totems/wall/wall-black-white"));
  assert.equal(summary.itemsSummary[0].color.label, "Black & White");
  assert.equal(summary.itemsSummary[0].monitorRemoved, true);
  assert.equal(summary.itemsSummary[0].printerRemoved, false);
  assert.ok(summary.itemsSummary[0].printerLabel.includes("VT-8360"));
  assert.equal(
    resolveCabinetImageUrl({ cabinet_name: "Gabinete de Piso", color_name: "Preto TX" }, null),
    "/images/totems/floor/floor-black-31.webp"
  );

  console.log("✅ [Task 1] Todos os testes de estágio e resumo visual passaram!");
}

runTask1Tests();
