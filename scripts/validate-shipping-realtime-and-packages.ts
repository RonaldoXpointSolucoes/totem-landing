import assert from "node:assert/strict";
import { CABINET_MODELS } from "../src/modules/catalog/catalogData";
import { calculateShippingQuotes } from "../src/modules/shipping/shippingEngine";
import {
  fetchLiveCorreiosQuotes,
  invalidateCorreiosOnlineTokenCache,
} from "../src/modules/shipping/correiosOnlineService";
import { resolveItemPackageSpec } from "../src/modules/shipping/packageSpec";

async function main() {
  console.log("🧪 Validando resolução de caixas, caso Corumbá/MS e contrato CWS Online...");

  // 1. Parede puro vs Parede com Kit -> expansão automática para 96x45x42 cm
  const wallModel = CABINET_MODELS.find((m) => m.id === "cabinet-wall")!;
  const wallPurePkg = resolveItemPackageSpec({ model: wallModel, hasKit: false });
  assert.equal(wallPurePkg.heightCm, 90);
  assert.equal(wallPurePkg.widthCm, 48);
  assert.equal(wallPurePkg.depthCm, 25);
  assert.equal(wallPurePkg.wasAdjustedForKitOrFloor, false);

  const wallKitPkg = resolveItemPackageSpec({
    model: wallModel,
    hasKit: true,
    hasMonitor: true,
    hasPrinter: true,
  });
  assert.equal(wallKitPkg.heightCm, 96);
  assert.equal(wallKitPkg.widthCm, 45);
  assert.equal(wallKitPkg.depthCm, 42);
  assert.equal(wallKitPkg.correiosCubicWeightKg, 30.24);
  assert.equal(wallKitPkg.hasOversizedForCorreios, false);
  assert.equal(wallKitPkg.wasAdjustedForKitOrFloor, true);
  console.log("✓ Parede com Kit expande automaticamente para 96x45x42 cm (30.24kg cúbico) sem bloquear Correios");

  // 2. Caso real Corumbá-MS (79310-190) em Contingência com Kit (96x45x42) e VD R$ 2.200,00 -> R$ 319,66
  const corumbaRes = await calculateShippingQuotes({
    destinationCep: "79310-190",
    catalogCabinetsOverride: CABINET_MODELS,
    items: [
      {
        modelId: "cabinet-wall",
        quantity: 1,
        unitPriceCents: 220000,
        declaredValueCents: 220000,
        hasKit: true,
        hasMonitor: true,
      },
    ],
  });
  assert.equal(corumbaRes.ok, true);
  assert.equal(corumbaRes.originCep, "06754-160");
  const corumbaPac = corumbaRes.quotes.find((q) => q.id === "correios_pac");
  assert.ok(corumbaPac && corumbaPac.isAvailable);
  assert.equal(
    corumbaPac.priceCents,
    31966,
    `Corumbá PAC deve bater exatamente R$ 319,66 (31966 cents), obtido: ${corumbaPac.priceCents}`
  );
  console.log("✓ Corumbá/MS (79310-190) c/ caixa 96x45x42 + VD R$ 2.200 = R$ 319,66 exatos");

  // 3. Mesmo para Parede puro (18kg cúbico), Corumbá/MS não pode mais cobrar R$ 153,32 (antigo erro de Caldas Novas)
  const corumbaPureRes = await calculateShippingQuotes({
    destinationCep: "79310-190",
    catalogCabinetsOverride: CABINET_MODELS,
    items: [
      {
        modelId: "cabinet-wall",
        quantity: 1,
        unitPriceCents: 120000,
        declaredValueCents: 120000,
        hasKit: false,
      },
    ],
  });
  const corumbaPurePac = corumbaPureRes.quotes.find((q) => q.id === "correios_pac");
  assert.ok(corumbaPurePac && corumbaPurePac.priceCents > 20000, "PAC Corumbá 18kg deve ficar acima de R$ 200,00 na faixa MS interior");
  console.log(`✓ Corumbá/MS Parede puro (18kg) protegido em contingência: R$ ${(corumbaPurePac.priceCents / 100).toFixed(2)}`);

  // 4. Simulação da API CWS Online: verifica que envia peso FÍSICO (14200g, nunca 30240g!), nuContrato, nuDR e consulta prazo
  const originalFetch = globalThis.fetch;
  const prevUser = process.env.CORREIOS_USUARIO;
  const prevPass = process.env.CORREIOS_SENHA_API;
  process.env.CORREIOS_USUARIO = "11040282000177";
  process.env.CORREIOS_SENHA_API = "mock_cws_token_secret";
  invalidateCorreiosOnlineTokenCache();

  let capturedPricePayload: any = null;
  let capturedDeadlineCalled = false;

  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    if (url.includes("/token/v1/autentica/cartaopostagem")) {
      return new Response(
        JSON.stringify({
          token: "jwt_mock_cws",
          expiraEm: new Date(Date.now() + 3600_000).toISOString(),
          cartaoPostagem: { numero: "0079659128", contrato: "9912722993", dr: 72 },
        }),
        { status: 201 }
      );
    }
    if (url.includes("/preco/v1/nacional")) {
      capturedPricePayload = JSON.parse(String(init?.body || "{}"));
      return new Response(
        JSON.stringify([
          { coProduto: "03220", pcFinal: "469,34" },
          { coProduto: "03298", pcFinal: "319,66" },
        ]),
        { status: 200 }
      );
    }
    if (url.includes("/prazo/v1/nacional")) {
      capturedDeadlineCalled = true;
      return new Response(
        JSON.stringify([
          { coProduto: "03220", prazoEntrega: 4 },
          { coProduto: "03298", prazoEntrega: 9 },
        ]),
        { status: 200 }
      );
    }
    throw new Error(`URL inesperada: ${url}`);
  }) as typeof fetch;

  try {
    const liveQuotes = await fetchLiveCorreiosQuotes({
      destinationCep: "79310190",
      totalGrossWeightKg: 14.2,
      totalCubicWeightKg: 30.24,
      maxDimensionCm: 96,
      sumDimensionsCm: 183,
      itemCount: 1,
      hasOversizedItem: false,
      declaredValueCents: 220000,
      packageDimensionsCm: [96, 45, 42],
    });

    assert.ok(liveQuotes && liveQuotes.length === 2, "Deve retornar SEDEX e PAC online CWS");
    assert.ok(capturedPricePayload?.parametrosProduto?.length === 2);
    const pacParam = capturedPricePayload.parametrosProduto.find((p: any) => p.coProduto === "03298");
    assert.equal(pacParam.psObjeto, "14200", "psObjeto deve enviar peso físico real (14200g) e não cubado (30240g)");
    assert.equal(pacParam.comprimento, "96");
    assert.equal(pacParam.largura, "45");
    assert.equal(pacParam.altura, "42");
    assert.equal(pacParam.nuContrato, "9912722993");
    assert.equal(pacParam.nuDR, "72");
    assert.equal(pacParam.cepOrigem, "06754160");
    assert.deepEqual(pacParam.servicosAdicionais, ["064"]);
    assert.equal(capturedDeadlineCalled, true, "Deve consultar /prazo/v1/nacional");

    const livePac = liveQuotes.find((q) => q.id === "correios_pac")!;
    assert.equal(livePac.priceCents, 31966);
    assert.equal(livePac.deliveryDaysMax, 9);
    console.log("✓ Integração Online CWS validada (psObjeto físico 14200g, nuContrato/nuDR, prazo e VDS 064)");
  } finally {
    globalThis.fetch = originalFetch;
    if (prevUser === undefined) delete process.env.CORREIOS_USUARIO;
    else process.env.CORREIOS_USUARIO = prevUser;
    if (prevPass === undefined) delete process.env.CORREIOS_SENHA_API;
    else process.env.CORREIOS_SENHA_API = prevPass;
    invalidateCorreiosOnlineTokenCache();
  }

  console.log("\n🎉 TODAS AS VALIDAÇÕES DE FRETE REAL PASSARAM!");
}

main().catch((err) => {
  console.error("❌ Erro na validação:", err);
  process.exit(1);
});
