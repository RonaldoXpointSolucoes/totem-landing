import assert from "node:assert/strict";
import {
  PRODUCTION_STAGE_COLUMNS,
  filterFactoryVisibleColumns,
  isFactoryHiddenStage,
  resolveOrderProductionStage,
  validateProductionTransition,
} from "../src/lib/production/productionStages";
import {
  sanitizeOrderForProduction,
  scrubFactorySensitiveHtml,
  scrubFactorySensitiveText,
} from "../src/lib/production/sanitizeOrderForProduction";
import { buildOrderMutationAuditEntries } from "../src/lib/production/productionAudit";

console.log("🔍 [1/4] Validando ocultação da lista Negociando e exibição da lista do Ronaldo (Projetar) na Fábrica...");

assert.equal(isFactoryHiddenStage("negotiating"), true);
assert.equal(isFactoryHiddenStage("design"), false);
assert.equal(isFactoryHiddenStage({ key: "custom_1", odooStageId: 252, title: "Etapa 252" }), true);
assert.equal(isFactoryHiddenStage({ key: "custom_2", odooStageId: 285, title: "Projetar — Ronaldo" }), false);
assert.equal(isFactoryHiddenStage({ key: "stage_x", title: "Negociando Comercial" }), true);
assert.equal(isFactoryHiddenStage({ key: "stage_y", shortTitle: "Projetar Ronaldo" }), false);
assert.equal(isFactoryHiddenStage("pre_production"), false);
assert.equal(isFactoryHiddenStage("in_production"), false);

const visibleFactoryCols = filterFactoryVisibleColumns(PRODUCTION_STAGE_COLUMNS);
assert.equal(
  visibleFactoryCols.some((c) => c.key === "negotiating"),
  false,
  "Negociando NÃO pode existir nas colunas visíveis da Fábrica"
);
assert.equal(
  visibleFactoryCols.some((c) => c.key === "design"),
  true,
  "Lista do Ronaldo (design / Projetar) DEVE aparecer na Fábrica"
);
assert.equal(visibleFactoryCols[0].key, "design");
assert.equal(visibleFactoryCols.length, 7);

// Pedido em Negociando ou Projetar mantém stage real na config completa e fica fora da Fábrica
const negotiatingOrder = {
  $id: "ord_neg_1",
  order_number: "TOT-2026-OD9001",
  status: "paid",
  customer_name: "Cliente em Negociação",
  delivery_address: {
    executionOrder: { productionStage: "negotiating" },
  },
  items: [],
};
const resolvedNegStage = resolveOrderProductionStage(negotiatingOrder, PRODUCTION_STAGE_COLUMNS);
assert.equal(resolvedNegStage, "negotiating");
assert.equal(isFactoryHiddenStage(resolvedNegStage), true);

// Orçamento ainda não pago continua bloqueado de avançar para Pré-produção mesmo com colunas filtradas
const unpaidQuote = {
  $id: "ord_unpaid_1",
  status: "awaiting_custom_analysis",
  is_payment_confirmed: false,
};
const unpaidTransition = validateProductionTransition(
  unpaidQuote,
  "pre_production",
  visibleFactoryCols
);
assert.equal(unpaidTransition.ok, false);

console.log("✅ [1/4] Isolamento de listas Negociando e Projetar validado!");

console.log("🔍 [2/4] Validando remoção de telefones e valores pagos (preservando medidas CNC/CEP)...");

const dirtyText = [
  "Cliente: João Silva - WhatsApp: (11) 99378-8988 / +55 42 99126-6074 / 11985348580",
  "Link: https://wa.me/5511993788988 e tel:+551134567890",
  "Valor pago: R$ 4.590,00 (PIX) • Sinal: 1.500,00 • Restante na entrega: 3.090,00",
  "Parcelado em: 10x de 459,90 • Frete pago: 185,50 • Total de 4.590,00 reais",
  "Medidas CNC: 1650 x 580 x 450 mm | Recorte Tela 23.8\" (535 x 315 mm) | Rasgo 80mm",
  "Hardware: Epson TM-T20X, Impressora VT-8360, Tomate MDK-082, Dell P2422H",
  "Entrega: CEP 06754-160 • CEP 13010-000 • Entrada 11/12/2026 • Pedido #14351 (TOT-2026-OD4509)",
].join("\n");

const scrubbed = scrubFactorySensitiveText(dirtyText);

// Nenhum telefone ou valor pago pode sobrar
assert.ok(!scrubbed.includes("99378-8988"), `Vazou celular formatado: ${scrubbed}`);
assert.ok(!scrubbed.includes("99126-6074"), `Vazou celular +55: ${scrubbed}`);
assert.ok(!scrubbed.includes("11985348580"), `Vazou celular contíguo: ${scrubbed}`);
assert.ok(!scrubbed.includes("34567890"), `Vazou tel link: ${scrubbed}`);
assert.ok(!scrubbed.includes("wa.me"), `Vazou link wa.me: ${scrubbed}`);
assert.ok(!scrubbed.includes("R$"), `Vazou R$: ${scrubbed}`);
assert.ok(!scrubbed.includes("4.590,00"), `Vazou valor pago: ${scrubbed}`);
assert.ok(!scrubbed.includes("1.500,00"), `Vazou sinal: ${scrubbed}`);
assert.ok(!scrubbed.includes("3.090,00"), `Vazou restante: ${scrubbed}`);
assert.ok(!scrubbed.includes("459,90"), `Vazou parcela: ${scrubbed}`);
assert.ok(!scrubbed.includes("185,50"), `Vazou frete: ${scrubbed}`);

// Todas as medidas CNC, CEPs, datas e modelos de hardware devem permanecer intactos
assert.ok(scrubbed.includes("1650 x 580 x 450 mm"), "Corrompeu dimensão 3D CNC");
assert.ok(scrubbed.includes('23.8"'), "Corrompeu polegadas da tela");
assert.ok(scrubbed.includes("535 x 315 mm"), "Corrompeu medida de recorte");
assert.ok(scrubbed.includes("TM-T20X"), "Corrompeu código Epson TM-T20X");
assert.ok(scrubbed.includes("VT-8360"), "Corrompeu código VT-8360");
assert.ok(scrubbed.includes("MDK-082"), "Corrompeu código MDK-082");
assert.ok(scrubbed.includes("06754-160"), "Corrompeu CEP 06754-160");
assert.ok(scrubbed.includes("13010-000"), "Corrompeu CEP 13010-000");
assert.ok(scrubbed.includes("11/12/2026"), "Corrompeu data");
assert.ok(scrubbed.includes("TOT-2026-OD4509"), "Corrompeu código do pedido");

const dirtyHtml = `<p>Gabinete Parede Branco • <a href="https://api.whatsapp.com/send?phone=5511999998888">WhatsApp Cliente</a></p><p>Valor pago: R$ 3.890,00 no PIX</p><p>Furar VESA 100x100mm</p>`;
const cleanHtml = scrubFactorySensitiveHtml(dirtyHtml);
assert.ok(!cleanHtml.includes("whatsapp"), `Vazou âncora WhatsApp no HTML: ${cleanHtml}`);
assert.ok(!cleanHtml.includes("999998888"), `Vazou telefone no HTML: ${cleanHtml}`);
assert.ok(!cleanHtml.includes("3.890"), `Vazou valor no HTML: ${cleanHtml}`);
assert.ok(cleanHtml.includes("Furar VESA 100x100mm"), "Perdeu instrução técnica no HTML");

console.log("✅ [2/4] Scrubbing cirúrgico de telefones e valores validado!");

console.log("🔍 [3/4] Validando DTO completo sanitizeOrderForProduction...");

const rawConsolidatedOrder = {
  $id: "ord_prod_77",
  order_number: "TOT-2026-OD7700",
  status: "in_production",
  customer_name: "RESTAURANTE SABOR - (11) 98877-6655 - Pago R$ 5.200,00",
  customer_whatsapp: "5511988776655",
  customer_email: "contato@sabor.com.br",
  customer_document: "12.345.678/0001-99",
  subtotal_cents: 500000,
  shipping_cents: 20000,
  total_cents: 520000,
  payment: { status: "paid", amount_cents: 520000, pix_code: "000201..." },
  shipping_method: {
    id: "correios_sedex",
    name: "SEDEX Contrato (R$ 200,00)",
    carrier: "Correios",
    priceCents: 20000,
  },
  delivery_address: {
    cep: "06754-160",
    street: "Praça Miguel Ortega",
    number: "180",
    complement: "Bloco A - Falar c/ Marcos Zap 11 97766-5544",
    neighborhood: "Parque Assunção",
    city: "Taboão da Serra",
    state: "SP",
    customerNotes: "Entregar montado. Sinal pago: R$ 2.600,00. Tel: (11) 98877-6655",
    executionOrder: {
      productionStage: "in_production",
      technicalHtml: dirtyHtml,
      technicalSummary: "Corte especial 535x315mm. Valor total: R$ 5.200,00. Cel: (11) 98877-6655",
      trelloCard: {
        comments: [
          {
            id: "c1",
            author: "Dani",
            text: "Cliente pagou R$ 5.200,00 no PIX, telefone (11) 98877-6655. Liberado p/ corte!",
            createdAt: "2026-12-11T12:00:00.000Z",
          },
        ],
      },
    },
  },
  items: [
    {
      $id: "item_1",
      cabinet_name: "Gabinete de Parede",
      color_name: "Branco TX",
      monitor_name: 'Aitek 24"',
      printer_name: "Epson TM-T20X",
      reader_name: "Sem leitor",
      quantity: 2,
      unit_price_cents: 250000,
      subtotal_cents: 500000,
    },
  ],
  manufacturing_sheets: [
    {
      cabinetModelName: "Gabinete de Parede",
      colorName: "Branco TX",
      customizationNotes: "Furar saída inferior. Pago R$ 5.200,00 • Contato (11) 98877-6655",
      priceCents: 250000,
    },
  ],
};

const sanitizedDto = sanitizeOrderForProduction(rawConsolidatedOrder, PRODUCTION_STAGE_COLUMNS);
const serializedDto = JSON.stringify(sanitizedDto);

assert.ok(!serializedDto.includes("98877-6655"), "DTO vazou telefone principal");
assert.ok(!serializedDto.includes("988776655"), "DTO vazou customer_whatsapp");
assert.ok(!serializedDto.includes("97766-5544"), "DTO vazou telefone do complemento");
assert.ok(!serializedDto.includes("5.200"), "DTO vazou valor pago 5.200");
assert.ok(!serializedDto.includes("2.600"), "DTO vazou sinal 2.600");
assert.ok(!serializedDto.includes("200,00"), "DTO vazou valor do frete");
assert.ok(!serializedDto.includes("520000"), "DTO vazou total_cents");
assert.ok(!serializedDto.includes("250000"), "DTO vazou unit_price_cents");
assert.ok(!serializedDto.includes("contato@sabor"), "DTO vazou e-mail");
assert.ok(sanitizedDto.customer_name.includes("RESTAURANTE SABOR"));
assert.ok(sanitizedDto.delivery_address?.cep === "06754-160");

console.log("✅ [3/4] DTO sanitizeOrderForProduction 100% blindado!");

console.log("🔍 [4/4] Validando auditoria de edição completa de campos do card...");

const audit = buildOrderMutationAuditEntries({
  orderId: "ord_prod_77",
  orderNumber: "TOT-2026-OD7700",
  prevCustomerName: "RESTAURANTE SABOR",
  customerName: "RESTAURANTE SABOR PREMIUM",
  actor: "Paulo CNC",
  prevStageTitle: "Pré-produção (Fila)",
  nextStageTitle: "Em Produção (CNC)",
  stageChanged: true,
  prevAddr: {
    street: "Rua A",
    number: "10",
    city: "São Paulo",
    state: "SP",
    cep: "01001-000",
    customerNotes: "",
    shippingMethod: { name: "PAC" },
  },
  nextAddr: {
    street: "Praça Miguel Ortega",
    number: "180",
    city: "Taboão da Serra",
    state: "SP",
    cep: "06754-160",
    customerNotes: "Furação VESA reforçada",
    shippingMethod: { name: "Retirada na Fábrica" },
  },
  prevItems: [
    {
      quantity: 1,
      cabinet_name: "Gabinete de Parede",
      color_name: "Branco TX",
      monitor_name: "Tela a Confirmar",
      printer_name: "Sem Impressora",
      reader_name: "Sem leitor",
    },
  ],
  nextItems: [
    {
      quantity: 3,
      cabinet_name: "Gabinete de Piso",
      color_name: "Black & White (Bicolor)",
      monitor_name: 'Aytek 27"',
      printer_name: "Epson TM-T20X",
      reader_name: "Leitor QR Code 2D Embutido",
    },
  ],
});

assert.ok(audit.some((e) => e.action === "Card Movido de Lista"));
assert.ok(audit.some((e) => e.action === "Campos do Card Editados"));
assert.ok(audit.some((e) => e.action === "Especificação Técnica Alterada"));

console.log("✅ [4/4] Auditoria de edição completa de campos validada!");
console.log("🎉 TODOS OS TESTES PASSARAM COM 100% DE SUCESSO!");
