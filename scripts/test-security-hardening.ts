import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import {
  decodeProductionToken,
  decodeSession,
  encodeCustomizationToken,
  encodeProductionToken,
  encodeSession,
  verifyCustomizationToken,
} from "../src/lib/auth/session";
import { buildOAuthPopupBridgeHtml } from "../src/lib/customers/googleOAuthServer";
import { POST as googleStaffPost } from "../src/app/api/auth/google/route";

async function runTests() {
  console.log("🧪 Executando testes de hardening de sessão, OAuth e APIs administrativas...");

  // 1. Sessão staff HMAC-SHA256
  const validAdminToken = encodeSession({
    userId: "user-admin-test",
    email: "admin@totempro.com.br",
    name: "Admin Teste",
    role: "admin",
    expiresAt: Date.now() + 60_000,
  });
  assert.ok(validAdminToken.includes("."), "Token de sessão deve conter payload.assinatura HMAC");
  const decodedAdmin = decodeSession(validAdminToken);
  assert.equal(decodedAdmin?.role, "admin");
  assert.equal(decodedAdmin?.email, "admin@totempro.com.br");

  // Rejeita base64url sem assinatura (forja antiga)
  const forgedUnsigned = Buffer.from(
    JSON.stringify({
      userId: "attacker",
      email: "admin@totempro.com.br",
      name: "Fake",
      role: "admin",
      expiresAt: Date.now() + 3600_000,
    }),
    "utf-8"
  ).toString("base64url");
  assert.equal(decodeSession(forgedUnsigned), null);

  // Rejeita token adulterado ou expirado
  assert.equal(decodeSession(validAdminToken + "x"), null);
  const expiredToken = encodeSession({
    userId: "user-admin-expired",
    email: "admin@totempro.com.br",
    name: "Expirado",
    role: "admin",
    expiresAt: Date.now() - 1000,
  });
  assert.equal(decodeSession(expiredToken), null);

  // Isolamento de domínio entre produção e staff
  const prodToken = encodeProductionToken({ operatorLabel: "CNC-01", ttlMs: 60_000 });
  assert.equal(decodeSession(prodToken), null);
  assert.equal(decodeProductionToken(validAdminToken), null);

  const prodGoogleToken = encodeSession({
    userId: "usr_prod_google_1",
    email: "marceneiro@gmail.com",
    name: "Marceneiro Teste",
    role: "production",
    linkedWorkshopUsername: "paulo",
    expiresAt: Date.now() + 60_000,
  });
  const decodedProdGoogle = decodeSession(prodGoogleToken);
  assert.equal(decodedProdGoogle?.role, "production");
  assert.equal(decodedProdGoogle?.linkedWorkshopUsername, "paulo");

  // 2. Token de acompanhamento de customização
  const custToken = encodeCustomizationToken("ord_custom_123");
  assert.equal(verifyCustomizationToken("ord_custom_123", custToken), true);
  assert.equal(verifyCustomizationToken("ord_other_999", custToken), false);
  assert.equal(verifyCustomizationToken("ord_custom_123", "invalid_hex"), false);

  // 3. /api/auth/google POST rejeita envio cru de e-mail
  const rawEmailReq = new Request("http://localhost/api/auth/google", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      email: "ronaldo.xpointsolucoes@gmail.com",
      name: "Bypass Attempt",
    }),
  });
  const rawEmailRes = await googleStaffPost(rawEmailReq);
  assert.equal(rawEmailRes.status, 400);

  // 4. Bridge popup OAuth staff usa canal isolado e escapa scripts
  const staffHtml = buildOAuthPopupBridgeHtml({
    ok: true,
    channel: "staff",
    returnTo: "/admin",
    staffUser: {
      id: "u1",
      email: "ronaldo.xpointsolucoes@gmail.com",
      name: "Ronaldo </script><script>alert(1)</script>",
      role: "admin",
    },
  });
  assert.ok(staffHtml.includes("totem_staff_google_oauth"));
  assert.ok(staffHtml.includes("totem:staff-google-oauth-success"));
  assert.ok(staffHtml.includes("\\u003c/script>"));
  assert.ok(!staffHtml.includes("<script>alert(1)</script>"));

  // 5. Invariantes estáticas anti-regressão nos arquivos críticos
  const adminAuthSrc = fs.readFileSync(
    path.join(process.cwd(), "src/app/api/admin/auth/route.ts"),
    "utf-8"
  );
  assert.ok(!adminAuthSrc.includes("admin123"));
  assert.ok(!adminAuthSrc.includes("totem2026@admin"));
  assert.ok(!adminAuthSrc.includes("xpt_totem_admin_session_auth_token_99"));

  const googleBtnSrc = fs.readFileSync(
    path.join(process.cwd(), "src/components/auth/GoogleLoginButton.tsx"),
    "utf-8"
  );
  assert.ok(!googleBtnSrc.includes('type="email"'));
  assert.ok(!googleBtnSrc.includes("Contas Pré-Homologadas"));

  const telemetryRouteSrc = fs.readFileSync(
    path.join(process.cwd(), "src/app/api/telemetry/errors/route.ts"),
    "utf-8"
  );
  assert.ok(!telemetryRouteSrc.includes("totem_telemetry_diag_live_2026"));
  assert.ok(!telemetryRouteSrc.includes("LEGACY_SECRET"));

  console.log("✅ TODOS OS TESTES DE HARDENING DE SEGURANÇA PASSARAM!");
}

runTests().catch((err) => {
  console.error("❌ Falha nos testes de segurança:", err);
  process.exit(1);
});
