import assert from "node:assert/strict";
import {
  resolvePublicOrigin,
  sanitizeReturnToPath,
  createSignedOAuthState,
  verifySignedOAuthState,
  buildOAuthPopupBridgeHtml,
} from "../src/lib/customers/googleOAuthServer";

function runTests() {
  console.log("🧪 Validando utilitários e segurança do Google OAuth em 1 clique...");

  // 1. resolvePublicOrigin com proxy Traefik/Coolify e portas locais
  const reqProd = new Request("http://localhost:3000/api/auth/customer/google-start", {
    headers: {
      "x-forwarded-host": "totem.xpointsolucoes.com.br",
      "x-forwarded-proto": "https",
    },
  });
  assert.equal(resolvePublicOrigin(reqProd), "https://totem.xpointsolucoes.com.br");

  const reqLocal = new Request("http://localhost:3099/api/auth/customer/google-start");
  assert.equal(resolvePublicOrigin(reqLocal), "http://localhost:3099");

  const reqInjectedHost = new Request("http://localhost:3000/api/auth/customer/google-start", {
    headers: {
      "x-forwarded-host": "evil.com/path?x=1",
    },
  });
  assert.equal(resolvePublicOrigin(reqInjectedHost), "http://localhost:3000");

  // 2. sanitizeReturnToPath bloqueia open redirects
  assert.equal(sanitizeReturnToPath("/checkout?step=1"), "/checkout?step=1");
  assert.equal(sanitizeReturnToPath("/cliente"), "/cliente");
  assert.equal(sanitizeReturnToPath("//evil.com"), "/checkout");
  assert.equal(sanitizeReturnToPath("https://evil.com/phish"), "/checkout");
  assert.equal(sanitizeReturnToPath("javascript:alert(1)"), "/checkout");

  // 3. State HMAC-SHA256 íntegro e resistente a adulteração
  const { stateToken, cookieValue } = createSignedOAuthState({
    mode: "popup",
    returnTo: "/checkout",
  });
  const verified = verifySignedOAuthState(cookieValue);
  assert.ok(verified);
  assert.equal(verified?.nonce, stateToken);
  assert.equal(verified?.mode, "popup");
  assert.equal(verified?.returnTo, "/checkout");

  assert.equal(verifySignedOAuthState(cookieValue + "x"), null);
  assert.equal(verifySignedOAuthState("invalid"), null);

  // 4. Bridge HTML do popup escapa </script> e sinaliza 3 canais
  const html = buildOAuthPopupBridgeHtml({
    ok: false,
    returnTo: "/checkout",
    error: "Falha </script><script>alert(1)</script>",
    code: "oauth_denied",
  });
  assert.ok(html.includes("\\u003c/script>"));
  assert.ok(!html.includes("<script>alert(1)</script>"));
  assert.ok(html.includes('BroadcastChannel("totem_google_oauth")'));
  assert.ok(html.includes("window.opener.postMessage"));

  console.log("✅ Todos os testes de segurança e fluxo OAuth 1 clique passaram!");
}

runTests();
