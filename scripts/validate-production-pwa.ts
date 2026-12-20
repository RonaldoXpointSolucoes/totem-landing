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
  resolveLocalCabinetFallbackImageUrl,
  handleCabinetImageError,
  extractProductionCardSummary,
} from "../src/lib/production/cabinetVisuals";
import { normalizeLocalOrderToConsolidated } from "../src/lib/orders/loadConsolidatedOrders";
import {
  encodeProductionToken,
  decodeProductionToken,
  decodeSession,
  PRODUCTION_COOKIE_NAME,
} from "../src/lib/auth/session";
import {
  isOrderEligibleForProduction,
  sanitizeOrderForProduction,
  mergeProductionExecutionPatch,
  computeProductionStageCounts,
} from "../src/lib/production/sanitizeOrderForProduction";
import { verifyCandidatePinConstantTime } from "../src/lib/production/productionConfig";

function runTask1Tests() {
  console.log("🧪 [Task 1] Validando estágios de produção e extração visual de cards...");

  // 1. As 8 colunas oficiais espelhando o fluxo Odoo (Projeto 62)
  assert.equal(PRODUCTION_STAGE_COLUMNS.length, 8);
  assert.deepEqual(
    PRODUCTION_STAGE_COLUMNS.map((c) => c.key),
    [
      "negotiating",
      "design",
      "pre_production",
      "pre_production_paulo",
      "in_production",
      "ready_collection",
      "ready_pickup",
      "dispatched",
    ]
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
  assert.equal(summary.primaryImageUrl, "/images/totems/studio/wall-black-white.webp");
  assert.equal(summary.itemsSummary[0].color.label, "Black & White");
  assert.equal(summary.itemsSummary[0].monitorRemoved, true);
  assert.equal(summary.itemsSummary[0].printerRemoved, false);
  assert.ok(summary.itemsSummary[0].printerLabel.includes("VT-8360"));
  assert.equal(
    resolveCabinetImageUrl({ cabinet_name: "Gabinete de Piso", color_name: "Preto TX" }, null),
    "/images/totems/studio/floor-black.webp"
  );

  console.log("✅ [Task 1] Todos os testes de estágio e resumo visual passaram!");
}

function runTask2Tests() {
  console.log("🧪 [Task 2] Validando isolamento de sessão, PIN e sanitizador DTO anti-vazamento...");

  // 1. Token da produção isolado do token administrativo
  assert.equal(PRODUCTION_COOKIE_NAME, "totem_production_token");
  const prodToken = encodeProductionToken({
    operatorLabel: "Bancada 01",
    ttlMs: 60_000,
  });
  const decodedProd = decodeProductionToken(prodToken);
  assert.ok(decodedProd);
  assert.equal(decodedProd?.role, "production");
  assert.equal(decodedProd?.operatorLabel, "Bancada 01");

  // Token da produção NÃO pode decodificar como sessão admin
  const asAdminSession = decodeSession(prodToken);
  assert.equal(asAdminSession, null);

  // Tampering check
  assert.equal(decodeProductionToken(prodToken + "tamper"), null);

  // PIN verification constant-time
  assert.equal(verifyCandidatePinConstantTime("cnc2026", "cnc2026"), true);
  assert.equal(verifyCandidatePinConstantTime("cnc2026 ", "cnc2026"), true);
  assert.equal(verifyCandidatePinConstantTime("errado", "cnc2026"), false);
  assert.equal(verifyCandidatePinConstantTime("", "cnc2026"), false);

  // 2. Filtro de elegibilidade (bloqueia não pagos/cancelados/rejeitados)
  assert.equal(isOrderEligibleForProduction({ status: "awaiting_payment" }), false);
  assert.equal(isOrderEligibleForProduction({ status: "cancelled" }), false);
  assert.equal(isOrderEligibleForProduction({ status: "custom_rejected" }), false);
  assert.equal(isOrderEligibleForProduction({ status: "delivered" }), false);
  assert.equal(isOrderEligibleForProduction({ status: "delivered" }, { includeDelivered: true }), true);
  assert.equal(isOrderEligibleForProduction({ status: "paid" }), true);
  assert.equal(isOrderEligibleForProduction({ status: "in_production" }), true);
  assert.equal(isOrderEligibleForProduction({ status: "ready" }), true);
  assert.equal(isOrderEligibleForProduction({ status: "shipped" }), true);
  assert.equal(isOrderEligibleForProduction({ status: "awaiting_custom_analysis" }), true);

  // 3. Sanitização estrita anti-vazamento de preços, pagamento e PII
  const sensitiveOrder = {
    $id: "ord_sec_1",
    order_number: "TOT-2026-999",
    status: "in_production",
    $createdAt: "2026-12-01T14:00:00.000Z",
    customer_name: "Empresa Teste Ltda",
    customer_document: "12.345.678/0001-99",
    customer_email: "financeiro@empresateste.com.br",
    customer_whatsapp: "11999998888",
    subtotal_cents: 450000,
    shipping_cents: 18500,
    discount_cents: 25000,
    total_cents: 443500,
    coupon_code: "VIP10",
    customer_payment_url: "https://totem.xpointsolucoes.com.br/checkout/retorno?token=secret",
    delivery_address_json: JSON.stringify({
      street: "Rua Industrial",
      number: "100",
      city: "São Paulo",
      state: "SP",
      cep: "01310-200",
      additionalCharges: [{ id: "ch1", description: "Pintura", amountCents: 30000, quantity: 1 }],
      discountCents: 25000,
      paymentMethod: "credit_card",
    }),
    manufacturing_sheet_json: JSON.stringify([{ cabinetModelName: "Gabinete Piso", secretPrice: 12345 }]),
    delivery_address: {
      street: "Rua Industrial",
      number: "100",
      city: "São Paulo",
      state: "SP",
      cep: "01310-200",
      customerNotes: "Sem rasgo de pinpad",
      additionalCharges: [{ id: "ch1", description: "Pintura", amountCents: 30000, quantity: 1 }],
      discountCents: 25000,
      couponCode: "VIP10",
      paymentMethod: "credit_card",
      executionOrder: {
        priority: "urgent",
        technicianName: "Marcos CNC",
        checklist: [{ id: "c1", text: "Cortar MDF", done: true }],
      },
    },
    shipping_method: {
      id: "correios_sedex",
      name: "Correios SEDEX",
      carrier: "Correios",
      priceCents: 18500,
      deliveryDaysMin: 2,
      deliveryDaysMax: 4,
    },
    payment: {
      status: "paid",
      pix_code: "00020101021226...",
      gateway_payment_id: "MP-999888",
    },
    gateway_diagnosis: { code: "accredited", label: "Pago" },
    payment_history: [{ amountCents: 443500 }],
    items: [
      {
        $id: "it_1",
        cabinet_name: "Gabinete de Piso",
        color_name: "Preto TX",
        monitor_name: "Grasep 21.5 Touch",
        printer_name: "Epson TM-T20X",
        reader_name: "Sem leitor",
        quantity: 2,
        unit_price_cents: 225000,
        subtotal_cents: 450000,
        kit_items_snapshot: [
          { id: "KIT-IMP-001", name: "IMPRESSORA VT-8360", category: "printer", selected: true, priceCents: 45000 },
        ],
        delivery_checklist: [
          { id: "chk-cab", name: "Gabinete Piso", included: true, quantity: 2, priceCents: 350000 },
        ],
      },
    ],
    manufacturing_sheets: [
      {
        itemIndex: 0,
        cabinetModelName: "Gabinete de Piso",
        colorName: "Preto TX",
        kitItemsSnapshot: [
          { id: "KIT-IMP-001", name: "IMPRESSORA VT-8360", category: "printer", selected: true, priceCents: 45000 },
        ],
      },
    ],
  };

  const sanitized = sanitizeOrderForProduction(sensitiveOrder);
  const serialized = JSON.stringify(sanitized);

  assert.equal((sanitized as any).total_cents, undefined);
  assert.equal((sanitized as any).subtotal_cents, undefined);
  assert.equal((sanitized as any).shipping_cents, undefined);
  assert.equal((sanitized as any).customer_document, undefined);
  assert.equal((sanitized as any).customer_email, undefined);
  assert.equal((sanitized as any).customer_whatsapp, undefined);
  assert.equal((sanitized as any).payment, undefined);
  assert.equal((sanitized as any).delivery_address_json, undefined);
  assert.equal((sanitized as any).manufacturing_sheet_json, undefined);
  assert.equal(sanitized.is_payment_confirmed, true);
  assert.equal(sanitized.production_stage, "in_production");
  assert.equal(sanitized.customer_name, "Empresa Teste Ltda");
  assert.equal(sanitized.delivery_address?.city, "São Paulo");
  assert.equal((sanitized.delivery_address as any)?.additionalCharges, undefined);
  assert.equal((sanitized.shipping_method as any)?.priceCents, undefined);
  assert.equal((sanitized.items[0] as any).unit_price_cents, undefined);
  assert.equal((sanitized.items[0] as any).subtotal_cents, undefined);

  const forbiddenTerms = [
    "443500",
    "450000",
    "225000",
    "30000",
    "18500",
    "12.345.678/0001-99",
    "financeiro@empresateste.com.br",
    "11999998888",
    "MP-999888",
    "VIP10",
    "priceCents",
    "additionalCharges",
  ];
  for (const term of forbiddenTerms) {
    assert.equal(
      serialized.includes(term),
      false,
      `Payload da marcenaria vazou termo proibido: ${term}`
    );
  }

  // 4. Merge de patch da Marcenaria preserva 100% dos campos financeiros do Escritório
  const mergedAddr = mergeProductionExecutionPatch(sensitiveOrder.delivery_address, {
    productionStage: "ready_pickup",
    operatorName: "João Marceneiro",
    trelloCard: {
      checklist: [{ id: "c1", text: "Cortar MDF", done: true }],
      comments: [{ id: "m1", author: "João Marceneiro", text: "Embalado", createdAt: "2026-12-02T12:00:00Z" }],
    },
  });
  assert.equal(mergedAddr.additionalCharges.length, 1);
  assert.equal(mergedAddr.additionalCharges[0].amountCents, 30000);
  assert.equal(mergedAddr.discountCents, 25000);
  assert.equal(mergedAddr.couponCode, "VIP10");
  assert.equal(mergedAddr.executionOrder.productionStage, "ready_pickup");
  assert.equal(mergedAddr.executionOrder.productionUpdatedBy, "João Marceneiro");
  assert.equal(mergedAddr.executionOrder.trelloCard.comments[0].text, "Embalado");

  console.log("✅ [Task 2] Todos os testes de isolamento, PIN, sanitização e merge passaram!");
}

function runTask3Tests() {
  console.log("🧪 [Task 3] Validando pipeline completo de transição, contagem de colunas e filtros...");

  const samples = [
    sanitizeOrderForProduction({
      $id: "1",
      order_number: "TOT-1",
      status: "paid",
      customer_name: "A",
      delivery_address: {},
      items: [{ cabinet_name: "Gabinete de Piso", color_name: "Branco TX", quantity: 1 }],
    }),
    sanitizeOrderForProduction({
      $id: "2",
      order_number: "TOT-2",
      status: "ready",
      customer_name: "B",
      shipping_method: { id: "retirada_fabrica", name: "Retirada na Fábrica" },
      delivery_address: {},
      items: [{ cabinet_name: "Gabinete de Parede", color_name: "Preto TX", quantity: 2 }],
    }),
    sanitizeOrderForProduction({
      $id: "3",
      order_number: "TOT-3",
      status: "ready",
      customer_name: "C",
      shipping_method: { id: "correios_sedex", name: "Correios SEDEX" },
      delivery_address: {},
      items: [{ cabinet_name: "Gabinete de Balcão", color_name: "Branco TX", quantity: 1 }],
    }),
  ];

  const counts = computeProductionStageCounts(samples);
  assert.equal(counts.pre_production, 1);
  assert.equal(counts.ready_pickup, 1);
  assert.equal(counts.ready_collection, 1);
  assert.equal(counts.in_production, 0);
  assert.equal(counts.design, 0);
  assert.equal(counts.dispatched, 0);

  console.log("✅ [Task 3] Contagem de colunas e pipeline validados!");
}

function runTask7Tests() {
  console.log("🧪 [Task 7] Validando fallback de imagens e normalização local -> produção...");

  assert.equal(
    resolveLocalCabinetFallbackImageUrl("Gabinete de Parede", "Black White Bicolor"),
    "/images/totems/studio/wall-black-white.webp"
  );
  assert.equal(
    resolveLocalCabinetFallbackImageUrl("Gabinete Balcão Compacto", "Preto TX"),
    "/images/totems/studio/countertop-black.webp"
  );
  assert.equal(
    resolveLocalCabinetFallbackImageUrl("Totem de Piso com LED", "Black & White"),
    "/images/totems/studio/floor-led.webp"
  );
  assert.equal(
    resolveLocalCabinetFallbackImageUrl("Totem de Piso", "MDF Amadeirado Freijó"),
    "/images/totems/studio/cabinet-wood.webp"
  );

  const fakeImg = {
    src: "https://broken.example.com/bad.png",
    dataset: {} as Record<string, string>,
  } as unknown as HTMLImageElement;
  handleCabinetImageError({ currentTarget: fakeImg }, "Gabinete de Parede", "Branco TX");
  assert.equal(fakeImg.src, "/images/totems/studio/wall-white.webp");
  assert.equal(fakeImg.dataset.fallbackApplied, "1");

  // Chamada subsequente não sobrescreve nem entra em loop
  fakeImg.src = "/custom-override.webp";
  handleCabinetImageError({ currentTarget: fakeImg }, "Gabinete de Parede", "Preto TX");
  assert.equal(fakeImg.src, "/custom-override.webp");

  const normalizedLocal = normalizeLocalOrderToConsolidated({
    id: "loc_1",
    orderNumber: "TOT-2026-LOC1",
    status: "paid",
    createdAt: "2026-12-02T12:00:00Z",
    subtotalCents: 200000,
    shippingCents: 0,
    totalCents: 200000,
    customer: {
      name: "Cliente Local",
      document: "111.222.333-44",
      email: "local@test.com",
      whatsapp: "11999990000",
    },
    deliveryAddress: { city: "Taboão da Serra", state: "SP" },
    items: [
      {
        quantity: 3,
        unitPriceCents: 66666,
        subtotalCents: 200000,
        configuration: {
          model: { name: "Gabinete de Parede" },
          color: { name: "Preto TX" },
          monitor: { displayName: "Dell 24" },
          printer: { displayName: "Epson TM-T20X" },
          barcodeReader: { displayName: "Control iD" },
        },
      },
    ],
    payment: { provider: "mercadopago", status: "paid", method: "pix" },
  });

  assert.equal(normalizedLocal.items[0].cabinet_name, "Gabinete de Parede");
  assert.equal(normalizedLocal.items[0].color_name, "Preto TX");
  assert.equal(normalizedLocal.items[0].quantity, 3);
  const sanitized = sanitizeOrderForProduction(normalizedLocal);
  assert.equal(sanitized.items[0].cabinet_name, "Gabinete de Parede");
  assert.equal(sanitized.production_stage, "pre_production");

  console.log("✅ [Task 7] Fallbacks visuais e normalização local verificados!");
}

runTask1Tests();
runTask2Tests();
runTask3Tests();
runTask7Tests();
