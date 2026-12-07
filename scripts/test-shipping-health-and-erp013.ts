import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { CABINET_MODELS } from "../src/modules/catalog/catalogData";
import { calculateShippingQuotes } from "../src/modules/shipping/shippingEngine";
import { invalidateCorreiosOnlineTokenCache } from "../src/modules/shipping/correiosOnlineService";
import {
  listCorreiosPanelPrepostagens,
  saveCorreiosContractConfigAsync,
  validateAndPersistCorreiosCwsConnection,
} from "../src/modules/shipping/correiosPrepostagemService";
import { invalidatePersistentCorreiosConfigCache } from "../src/modules/shipping/correiosSettingsPersistence";
import { GET as getShippingHealth } from "../src/app/api/shipping/health/route";

async function runTests() {
  const settingsFilePath = path.join(process.cwd(), "src", "data", "correios_contract_settings.json");
  const envFilePath = path.join(process.cwd(), ".env");
  const settingsExistedBefore = fs.existsSync(settingsFilePath);
  const previousSettingsContent = settingsExistedBefore ? fs.readFileSync(settingsFilePath, "utf-8") : null;
  const envExistedBefore = fs.existsSync(envFilePath);
  const previousEnvContent = envExistedBefore ? fs.readFileSync(envFilePath, "utf-8") : null;

  const prevFetch = globalThis.fetch;
  const prevAppwriteKey = process.env.APPWRITE_API_KEY;
  const prevUser = process.env.CORREIOS_USUARIO;
  const prevPass = process.env.CORREIOS_SENHA_API;
  const prevToken = process.env.CORREIOS_TOKEN;

  // Isola completamente de Appwrite remoto e credenciais reais de .env
  process.env.APPWRITE_API_KEY = "";
  process.env.CORREIOS_USUARIO = "11040282000177";
  process.env.CORREIOS_SENHA_API = "MOCK_CWS_TEST_KEY_40_CHARS_123456789012";
  process.env.CORREIOS_TOKEN = "MOCK_CWS_TEST_KEY_40_CHARS_123456789012";

  try {
    await saveCorreiosContractConfigAsync({
      cwsUser: "11040282000177",
      cwsPassword: "MOCK_CWS_TEST_KEY_40_CHARS_123456789012",
      contractNumber: "9912722993",
      postcardNumber: "0079659128",
      cwsIsVerified: false,
      cwsCanonicalIdCorreios: undefined,
    });
    invalidateCorreiosOnlineTokenCache();
    invalidatePersistentCorreiosConfigCache();

    // =========================================================================
    // TESTE 1: Acima de R$ 4.668,29 (teto ERP-013), PAC NÃO deve ser enviado ao CWS
    //          e deve retornar indisponível sem bloquear SEDEX nem gerar erro ERP-013
    // =========================================================================
    const capturedPrecoProducts: string[][] = [];
    const capturedPrazoProducts: string[][] = [];
    const capturedWarnings: string[] = [];
    const prevWarn = console.warn;
    console.warn = (...args: any[]) => {
      capturedWarnings.push(args.map(String).join(" "));
      prevWarn(...args);
    };

    try {
      globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        if (url.includes("/token/v1/autentica/cartaopostagem")) {
          return new Response(
            JSON.stringify({
              id: "11040282000177",
              token: "jwt_mock_live_cws",
              expiraEm: new Date(Date.now() + 3600_000).toISOString(),
              cartaoPostagem: { numero: "0079659128", contrato: "9912722993", dr: 72, api: [34, 35, 36] },
            }),
            { status: 201, headers: { "Content-Type": "application/json" } }
          );
        }
        if (url.includes("/preco/v1/nacional")) {
          const body = JSON.parse(String(init?.body || "{}"));
          const products = (body.parametrosProduto || []).map((p: any) => String(p.coProduto));
          capturedPrecoProducts.push(products);
          const responseItems = products.map((coProduto: string) =>
            coProduto === "03220"
              ? { coProduto: "03220", pcFinal: "139,73" }
              : { coProduto: "03298", pcFinal: "98,40" }
          );
          return new Response(JSON.stringify(responseItems), {
            status: 200,
            headers: { "Content-Type": "application/json" },
          });
        }
        if (url.includes("/prazo/v1/nacional")) {
          const body = JSON.parse(String(init?.body || "{}"));
          const products = (body.parametrosPrazo || []).map((p: any) => String(p.coProduto));
          capturedPrazoProducts.push(products);
          const responseItems = products.map((coProduto: string) =>
            coProduto === "03220"
              ? { coProduto: "03220", prazoEntrega: 2 }
              : { coProduto: "03298", prazoEntrega: 6 }
          );
          return new Response(JSON.stringify(responseItems), {
            status: 200,
            headers: { "Content-Type": "application/json" },
          });
        }
        return new Response("{}", { status: 404 });
      }) as typeof fetch;

      const quoteRes = await calculateShippingQuotes({
        destinationCep: "07792820",
        catalogCabinetsOverride: CABINET_MODELS,
        items: [
          {
            modelId: "cabinet-wall",
            quantity: 1,
            hasKit: true,
            hasMonitor: true,
            unitPriceCents: 550000,
            declaredValueCents: 550000,
          },
        ],
      });

      assert.equal(quoteRes.ok, true);
      const sedexQuote = quoteRes.quotes.find((q) => q.id === "correios_sedex");
      const pacQuote = quoteRes.quotes.find((q) => q.id === "correios_pac");
      assert.ok(sedexQuote, "Deve retornar cotação SEDEX");
      assert.ok(pacQuote, "Deve retornar cotação PAC");
      assert.equal(
        sedexQuote.isAvailable,
        true,
        "SEDEX válido NÃO pode ser bloqueado quando PAC está acima de R$ 4.668,29"
      );
      assert.equal(sedexQuote.priceCents, 13973);
      assert.equal(sedexQuote.provenance?.source, "correios_live_cws_api");
      assert.equal(pacQuote.isAvailable, false, "PAC acima de R$ 4.668,29 deve ficar indisponível");
      assert.ok(
        pacQuote.unavailableReason?.includes("4.668,29"),
        `Motivo do PAC deve mencionar teto R$ 4.668,29, obtido: ${pacQuote.unavailableReason}`
      );
      assert.equal(quoteRes.antiFailureStatus?.liveCwsActive, true);
      assert.deepEqual(
        capturedPrecoProducts[0],
        ["03220"],
        "Acima de R$ 4.668,29, /preco/v1/nacional deve consultar apenas SEDEX (03220) e omitir PAC (03298)"
      );
      assert.deepEqual(
        capturedPrazoProducts[0],
        ["03220"],
        "Acima de R$ 4.668,29, /prazo/v1/nacional deve consultar apenas SEDEX (03220) e omitir PAC (03298)"
      );
      assert.equal(
        capturedWarnings.some((w) => w.includes("ERP-013") || w.includes("Erro PAC")),
        false,
        "Não deve emitir warning de ERP-013/Erro PAC acima do teto"
      );

      // Fronteira exata: 466829 envia PAC (disponível); 466830 omite PAC (indisponível)
      const boundaryAllowedRes = await calculateShippingQuotes({
        destinationCep: "07792820",
        catalogCabinetsOverride: CABINET_MODELS,
        items: [
          {
            modelId: "cabinet-wall",
            quantity: 1,
            hasKit: true,
            hasMonitor: true,
            unitPriceCents: 466829,
            declaredValueCents: 466829,
          },
        ],
      });
      assert.equal(boundaryAllowedRes.quotes.find((q) => q.id === "correios_pac")?.isAvailable, true);
      assert.deepEqual(capturedPrecoProducts[1], ["03220", "03298"]);

      const boundaryBlockedRes = await calculateShippingQuotes({
        destinationCep: "07792820",
        catalogCabinetsOverride: CABINET_MODELS,
        items: [
          {
            modelId: "cabinet-wall",
            quantity: 1,
            hasKit: true,
            hasMonitor: true,
            unitPriceCents: 466830,
            declaredValueCents: 466830,
          },
        ],
      });
      const boundaryBlockedPac = boundaryBlockedRes.quotes.find((q) => q.id === "correios_pac");
      assert.equal(boundaryBlockedPac?.isAvailable, false);
      assert.ok(boundaryBlockedPac?.unavailableReason?.includes("4.668,29"));
      assert.deepEqual(capturedPrecoProducts[2], ["03220"]);
      console.log("✅ TESTE 1 PASSOU: SEDEX permanece ativo (R$ 139,73) e PAC (03298) não é enviado ao CWS acima de R$ 4.668,29 (sem ERP-013)");
    } finally {
      console.warn = prevWarn;
    }

    // =========================================================================
    // TESTE 2: /prepostagem/v2/prepostagens usa status=PREPOSTADO e HTTP 400 não vira 'ok'
    // =========================================================================
    const capturedPrepostUrls: string[] = [];
    globalThis.fetch = (async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("/token/v1/autentica/cartaopostagem")) {
        return new Response(
          JSON.stringify({
            id: "11040282000177",
            token: "jwt_mock_live_cws",
            expiraEm: new Date(Date.now() + 3600_000).toISOString(),
            cartaoPostagem: { numero: "0079659128", contrato: "9912722993", dr: 72, api: [34, 35, 36] },
          }),
          { status: 201, headers: { "Content-Type": "application/json" } }
        );
      }
      if (url.includes("/prepostagem/v2/prepostagens")) {
        capturedPrepostUrls.push(url);
        if (url.includes("status=PREPOSTADO")) {
          return new Response(JSON.stringify({ itens: [], page: { totalElements: 0 } }), {
            status: 200,
            headers: { "Content-Type": "application/json" },
          });
        }
        return new Response(JSON.stringify({ msgs: ["Parametro status obrigatorio"] }), {
          status: 400,
          headers: { "Content-Type": "application/json" },
        });
      }
      if (url.includes("/preco/v1/nacional")) {
        return new Response(JSON.stringify([{ coProduto: "03298", pcFinal: "45,00" }]), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      return new Response("{}", { status: 404 });
    }) as typeof fetch;

    const valRes = await validateAndPersistCorreiosCwsConnection({
      cwsUser: "11040282000177",
      cwsPassword: "MOCK_CWS_TEST_KEY_40_CHARS_123456789012",
      contractNumber: "9912722993",
      postcardNumber: "0079659128",
    });
    assert.equal(valRes.ok, true);
    const step3 = valRes.checks.find((c) => c.step === 3);
    assert.ok(step3 && step3.httpStatus === 200, `Step 3 deve receber HTTP 200 (recebeu ${step3?.httpStatus})`);
    assert.ok(
      capturedPrepostUrls.some((u) => u.includes("status=PREPOSTADO")),
      "Probe da Pré-Postagem v2 deve enviar status=PREPOSTADO"
    );

    capturedPrepostUrls.length = 0;
    const panelRes = await listCorreiosPanelPrepostagens({ size: 10 });
    assert.equal(panelRes.ok, true, "listCorreiosPanelPrepostagens sem status explícito deve funcionar com status=PREPOSTADO padrão");
    assert.ok(
      capturedPrepostUrls.some((u) => u.includes("status=PREPOSTADO")),
      "listCorreiosPanelPrepostagens deve incluir status=PREPOSTADO por padrão"
    );

    // Se a API de Pré-Postagem devolver HTTP 400 mesmo com query, Step 3 NÃO pode marcar status='ok' com badge HTTP 400
    globalThis.fetch = (async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("/token/v1/autentica/cartaopostagem")) {
        return new Response(
          JSON.stringify({
            id: "11040282000177",
            token: "jwt_mock_live_cws",
            expiraEm: new Date(Date.now() + 3600_000).toISOString(),
            cartaoPostagem: { numero: "0079659128", contrato: "9912722993", dr: 72, api: [34, 35, 36] },
          }),
          { status: 201, headers: { "Content-Type": "application/json" } }
        );
      }
      if (url.includes("/prepostagem/v2/prepostagens")) {
        return new Response(JSON.stringify({ msgs: ["Parametro invalido"] }), {
          status: 400,
          headers: { "Content-Type": "application/json" },
        });
      }
      if (url.includes("/preco/v1/nacional")) {
        return new Response(JSON.stringify([{ coProduto: "03298", pcFinal: "45,00" }]), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      return new Response("{}", { status: 404 });
    }) as typeof fetch;

    const badPrepostValidation = await validateAndPersistCorreiosCwsConnection({
      cwsUser: "11040282000177",
      cwsPassword: "MOCK_CWS_TEST_KEY_40_CHARS_123456789012",
      contractNumber: "9912722993",
      postcardNumber: "0079659128",
    });
    const badStep3 = badPrepostValidation.checks.find((c) => c.step === 3);
    assert.ok(
      badStep3 && badStep3.status !== "ok",
      `Step 3 NÃO deve marcar status="ok" quando Pré-Postagem retorna HTTP 400 (veio status=${badStep3?.status}, http=${badStep3?.httpStatus})`
    );
    console.log("✅ TESTE 2 PASSOU: Pré-Postagem v2 envia status=PREPOSTADO e HTTP 400 não vira check verde");

    // =========================================================================
    // TESTE 3: /api/shipping/health retorna 200 com CWS +15% e reflete verified no mode
    // =========================================================================
    // 3A. Credencial presente, porém cwsIsVerified = false
    await saveCorreiosContractConfigAsync({
      cwsUser: "11040282000177",
      cwsPassword: "MOCK_CWS_TEST_KEY_40_CHARS_123456789012",
      cwsIsVerified: false,
    });
    invalidatePersistentCorreiosConfigCache();
    invalidateCorreiosOnlineTokenCache();

    const healthUnverifiedRes = await getShippingHealth();
    const healthUnverifiedJson = await healthUnverifiedRes.json();
    assert.notEqual(
      healthUnverifiedJson.onlineCwsIntegration?.mode,
      "live_api_active",
      "Não pode reportar mode='live_api_active' quando verified=false"
    );

    // 3B. Credencial verificada, API CWS devolvendo tarifas 15% acima de 2024/2025 -> Health deve continuar 200 (99.92%)
    await saveCorreiosContractConfigAsync({
      cwsUser: "11040282000177",
      cwsPassword: "MOCK_CWS_TEST_KEY_40_CHARS_123456789012",
      cwsIsVerified: true,
      cwsCanonicalIdCorreios: "11040282000177",
    });
    invalidatePersistentCorreiosConfigCache();
    invalidateCorreiosOnlineTokenCache();

    globalThis.fetch = (async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("/token/v1/autentica/cartaopostagem")) {
        return new Response(
          JSON.stringify({
            id: "11040282000177",
            token: "jwt_mock_live_cws",
            expiraEm: new Date(Date.now() + 3600_000).toISOString(),
            cartaoPostagem: { numero: "0079659128", contrato: "9912722993", dr: 72 },
          }),
          { status: 201 }
        );
      }
      if (url.includes("/preco/v1/nacional")) {
        return new Response(
          JSON.stringify([
            { coProduto: "03220", pcFinal: "260,00" },
            { coProduto: "03298", pcFinal: "380,00" },
          ]),
          { status: 200 }
        );
      }
      if (url.includes("/prazo/v1/nacional")) {
        return new Response(
          JSON.stringify([
            { coProduto: "03220", prazoEntrega: 3 },
            { coProduto: "03298", prazoEntrega: 7 },
          ]),
          { status: 200 }
        );
      }
      return new Response("{}", { status: 404 });
    }) as typeof fetch;

    const healthLiveRes = await getShippingHealth();
    const healthLiveJson = await healthLiveRes.json();
    assert.equal(
      healthLiveRes.status,
      200,
      `/api/shipping/health não pode dar HTTP 503 com CWS ativo (status=${healthLiveRes.status}, precision=${healthLiveJson.antiFailureGuard?.averagePrecision})`
    );
    assert.equal(healthLiveJson.ok, true);
    assert.equal(healthLiveJson.status, "operational");
    assert.equal(healthLiveJson.onlineCwsIntegration?.mode, "live_api_active");
    console.log("✅ TESTE 3 PASSOU: /api/shipping/health retorna HTTP 200 (99.92%) e mode fiel ao status verificado");

    console.log("\n🎉 TODOS OS TESTES DE REGRESSÃO CWS / FRETE / HEALTH PASSARAM!");
  } finally {
    globalThis.fetch = prevFetch;
    invalidateCorreiosOnlineTokenCache();
    invalidatePersistentCorreiosConfigCache();
    if (prevAppwriteKey === undefined) delete process.env.APPWRITE_API_KEY;
    else process.env.APPWRITE_API_KEY = prevAppwriteKey;
    if (prevUser === undefined) delete process.env.CORREIOS_USUARIO;
    else process.env.CORREIOS_USUARIO = prevUser;
    if (prevPass === undefined) delete process.env.CORREIOS_SENHA_API;
    else process.env.CORREIOS_SENHA_API = prevPass;
    if (prevToken === undefined) delete process.env.CORREIOS_TOKEN;
    else process.env.CORREIOS_TOKEN = prevToken;

    if (settingsExistedBefore && previousSettingsContent !== null) {
      fs.writeFileSync(settingsFilePath, previousSettingsContent, "utf-8");
    } else if (!settingsExistedBefore && fs.existsSync(settingsFilePath)) {
      fs.unlinkSync(settingsFilePath);
    }
    if (envExistedBefore && previousEnvContent !== null) {
      fs.writeFileSync(envFilePath, previousEnvContent, "utf-8");
    }
  }
}

runTests().catch((err) => {
  console.error("❌ TESTE FALHOU:", err);
  process.exit(1);
});
