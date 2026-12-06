import assert from "node:assert/strict";
import { ShippingQuote } from "../src/types/shipping";
import {
  formatQuotePriceDisplay,
  orderQuotesForDisplay,
  resolveShippingSelectionAfterQuoteFetch,
} from "../src/modules/shipping/shippingSelection";

const sampleQuotes: ShippingQuote[] = [
  {
    id: "retirada_fabrica",
    name: "Retirada na Fábrica",
    carrier: "X-Point Engenharia (SP)",
    priceCents: 0,
    deliveryDaysMin: 5,
    deliveryDaysMax: 8,
    description: "Coleta na fábrica em Taboão da Serra - SP",
    isAvailable: true,
    badge: "Grátis",
  },
  {
    id: "correios_sedex",
    name: "SEDEX Contrato AG (Correios)",
    carrier: "Correios",
    priceCents: 16423,
    deliveryDaysMin: 1,
    deliveryDaysMax: 2,
    description: "Entrega expressa oficial online CWS",
    isAvailable: true,
    badge: "Mais Rápido",
  },
  {
    id: "transportadora_express",
    name: "Transportadora Rodoviária Especial",
    carrier: "X-Point Cargo Industrial",
    priceCents: 17261,
    deliveryDaysMin: 3,
    deliveryDaysMax: 6,
    description: "Transporte rodoviário com seguro total",
    isAvailable: true,
    badge: "Carga Segura",
  },
  {
    id: "correios_pac",
    name: "PAC Contrato AG (Correios)",
    carrier: "Correios",
    priceCents: 0,
    deliveryDaysMin: 0,
    deliveryDaysMax: 0,
    description: "Entrega econômica dos Correios",
    isAvailable: false,
    unavailableReason: "Valor declarado acima do teto do PAC (R$ 4.668,29).",
  },
];

// 1. Nunca pré-selecionar Retirada na Fábrica ou primeira opção automaticamente
assert.equal(
  resolveShippingSelectionAfterQuoteFetch({
    currentSelectedId: null,
    quotes: sampleQuotes,
  }),
  null,
  "Quando o cliente ainda não clicou em nenhuma opção, nenhuma modalidade pode ser pré-selecionada"
);

// 2. Se cliente já clicou em SEDEX e recotou continuando válido, preserva SEDEX
assert.equal(
  resolveShippingSelectionAfterQuoteFetch({
    currentSelectedId: "correios_sedex",
    quotes: sampleQuotes,
  }),
  "correios_sedex"
);

// 3. Se cliente clicou manualmente em Retirada na Fábrica e apenas ajustou endereço, preserva a escolha explícita dele
assert.equal(
  resolveShippingSelectionAfterQuoteFetch({
    currentSelectedId: "retirada_fabrica",
    quotes: sampleQuotes,
  }),
  "retirada_fabrica"
);

// 4. Se a opção antes selecionada (ex: PAC) ficou indisponível ao trocar CEP/valor, volta para null (nunca cai em Retirada na Fábrica)
assert.equal(
  resolveShippingSelectionAfterQuoteFetch({
    currentSelectedId: "correios_pac",
    quotes: sampleQuotes,
  }),
  null
);

// 5. Ordenação visual: entregas disponíveis primeiro, depois Retirada na Fábrica, depois indisponíveis
const ordered = orderQuotesForDisplay(sampleQuotes);
assert.deepEqual(
  ordered.map((q) => q.id),
  ["correios_sedex", "transportadora_express", "retirada_fabrica", "correios_pac"],
  "Entregas disponíveis devem aparecer antes de Retirada na Fábrica, e indisponíveis por último"
);

// 6. Opção indisponível com priceCents === 0 NUNCA pode exibir 'Grátis'
const pacDisplay = formatQuotePriceDisplay(sampleQuotes[3]);
assert.equal(pacDisplay.label, "Indisponível");
assert.equal(pacDisplay.isUnavailable, true);
assert.equal(pacDisplay.isFree, false);

const pickupDisplay = formatQuotePriceDisplay(sampleQuotes[0]);
assert.equal(pickupDisplay.label, "Grátis");
assert.equal(pickupDisplay.isFree, true);
assert.equal(pickupDisplay.isUnavailable, false);

const sedexDisplay = formatQuotePriceDisplay(sampleQuotes[1]);
assert.equal(sedexDisplay.isFree, false);
assert.equal(sedexDisplay.isUnavailable, false);
assert.ok(sedexDisplay.label.includes("164,23"));

console.log("✅ TODOS OS TESTES DE SELEÇÃO E EXIBIÇÃO DE FRETE PASSARAM!");
