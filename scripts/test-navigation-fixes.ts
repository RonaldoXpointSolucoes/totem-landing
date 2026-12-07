import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import {
  buildRemarketingCartUrl,
  buildRemarketingOrderUrl,
  buildRemarketingTemplates,
} from "../src/lib/remarketing/remarketingEngine";
import { verifyCheckoutStatusToken } from "../src/lib/payments/mercadoPago";
import LegacyCheckoutRedirectPage from "../src/app/checkout/[id]/page";

const SITE_URL = "https://totem.xpointsolucoes.com.br";

async function captureRedirectTarget(
  id: string,
  searchParams: Record<string, string | string[] | undefined>
): Promise<string> {
  try {
    await LegacyCheckoutRedirectPage({
      params: Promise.resolve({ id }),
      searchParams: Promise.resolve(searchParams),
    });
    throw new Error(`Expected redirect for id=${id}`);
  } catch (err: any) {
    const digest = String(err?.digest || "");
    if (!digest.startsWith("NEXT_REDIRECT;")) {
      throw err;
    }
    const parts = digest.split(";");
    return parts[2] || "";
  }
}

async function main() {
  const prevSecret = process.env.CHECKOUT_STATUS_SECRET;

  try {
    // 1. Remarketing URLs com token valido
    process.env.CHECKOUT_STATUS_SECRET = "test-secret-navigation-fixes-2026";
    const orderNumber = "TOT-2026-A1B2C3";
    const orderUrl = buildRemarketingOrderUrl(`${SITE_URL}/`, orderNumber);
    const parsedOrderUrl = new URL(orderUrl);

    assert.equal(parsedOrderUrl.origin, SITE_URL);
    assert.equal(parsedOrderUrl.pathname, "/checkout/retorno");
    assert.equal(parsedOrderUrl.searchParams.get("orderId"), orderNumber);
    const token = parsedOrderUrl.searchParams.get("token") || "";
    assert.ok(token.length === 64, "Token HMAC deve ter 64 caracteres hex");
    assert.equal(verifyCheckoutStatusToken(orderNumber, token), true);

    // 2. Remarketing fallback seguro quando CHECKOUT_STATUS_SECRET nao esta definido ou orderNumber vazio
    delete process.env.CHECKOUT_STATUS_SECRET;
    assert.equal(buildRemarketingOrderUrl(SITE_URL, orderNumber), `${SITE_URL}/cliente`);
    assert.equal(buildRemarketingOrderUrl(SITE_URL, ""), `${SITE_URL}/cliente`);

    // 3. Remarketing de carrinho abandonado deve apontar para /monte-seu-totem (nunca /#monte-seu-totem)
    const cartUrl = buildRemarketingCartUrl(`${SITE_URL}/`);
    assert.equal(cartUrl, `${SITE_URL}/monte-seu-totem`);
    assert.equal(cartUrl.includes("#monte-seu-totem"), false);

    // 4. Templates de remarketing recebem o link corrigido sem URL 404
    process.env.CHECKOUT_STATUS_SECRET = "test-secret-navigation-fixes-2026";
    const templates = buildRemarketingTemplates({
      customerFirstName: "Carlos",
      orderNumber,
      productSummary: "1x Totem Piso Pro",
      totalCents: 189000,
      paymentMethod: "pix",
      checkoutUrl: orderUrl,
    });
    assert.ok(templates.soft_support.includes(orderUrl));
    assert.ok(templates.payment_flex.includes(orderUrl));
    assert.equal(templates.soft_support.includes(`/checkout/${orderNumber}?`), false);
    assert.equal(templates.payment_flex.includes(`/checkout/${orderNumber}?`), false);

    // 5. Rota de compatibilidade /checkout/[id] redireciona links legados para /checkout/retorno ou /checkout
    assert.equal(
      await captureRedirectTarget("TOT-2026-A1B2C3", { t: "abc123" }),
      "/checkout/retorno?orderId=TOT-2026-A1B2C3&token=abc123"
    );
    assert.equal(
      await captureRedirectTarget("CUST-2026-XYZ999", { token: "tok999" }),
      "/checkout/retorno?orderId=CUST-2026-XYZ999&token=tok999"
    );
    assert.equal(
      await captureRedirectTarget("TOT-2026-A1B2C3", {}),
      "/checkout/retorno?orderId=TOT-2026-A1B2C3"
    );
    assert.equal(await captureRedirectTarget("invalido", {}), "/checkout");
    assert.equal(await captureRedirectTarget("null", { t: "abc" }), "/checkout");
    assert.equal(await captureRedirectTarget("undefined", { token: "abc" }), "/checkout");

    // 6. Garantias estruturais nos arquivos modificados/criados
    const root = process.cwd();
    const notFoundSrc = fs.readFileSync(path.join(root, "src/app/not-found.tsx"), "utf-8");
    assert.ok(notFoundSrc.includes("Navbar"), "not-found.tsx deve renderizar Navbar");
    assert.ok(notFoundSrc.includes("Footer"), "not-found.tsx deve renderizar Footer");
    assert.ok(notFoundSrc.includes('href="/"'), "not-found.tsx deve conter CTA para /");
    assert.ok(
      notFoundSrc.includes('href="/monte-seu-totem"'),
      "not-found.tsx deve conter CTA para /monte-seu-totem"
    );

    const retornoSrc = fs.readFileSync(path.join(root, "src/app/checkout/retorno/page.tsx"), "utf-8");
    assert.equal(
      retornoSrc.includes('href="/?view=checkout"'),
      false,
      "retorno/page.tsx nao pode mais apontar Voltar à Loja para /?view=checkout"
    );
    assert.ok(retornoSrc.includes('href="/"'), "retorno/page.tsx deve apontar Voltar à Loja para /");

    const cartViewSrc = fs.readFileSync(path.join(root, "src/components/cart/CartView.tsx"), "utf-8");
    assert.ok(
      cartViewSrc.includes("data?.data?.monitors"),
      "CartView.tsx deve ler monitors de data.data.monitors no /api/catalog"
    );
    assert.ok(
      cartViewSrc.includes("Total no PIX à vista:") && cartViewSrc.includes("whitespace-nowrap"),
      "CartView.tsx deve impedir quebra estreita de Total no PIX à vista:"
    );

    const remarketingSrc = fs.readFileSync(
      path.join(root, "src/lib/remarketing/remarketingEngine.ts"),
      "utf-8"
    );
    assert.equal(
      remarketingSrc.includes("/#monte-seu-totem"),
      false,
      "remarketingEngine.ts nao deve mais conter /#monte-seu-totem"
    );

    console.log("✅ TODOS OS TESTES DE NAVEGACAO, REMARKETING E CART PASSARAM!");
  } finally {
    if (prevSecret === undefined) {
      delete process.env.CHECKOUT_STATUS_SECRET;
    } else {
      process.env.CHECKOUT_STATUS_SECRET = prevSecret;
    }
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
