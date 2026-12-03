import { NextResponse } from "next/server";
import { POST as checkoutOrderPost } from "@/app/api/checkout/order/route";
import { siteConfig } from "@/config/site";
import {
  buildConfiguratorUrl,
  calculateConciergeQuote,
  isConciergeRequestAuthorized,
  loadLiveCatalogWithFallback,
  lookupOrdersForAi,
  resolveCabinetModel,
  resolveColorOption,
} from "@/lib/integrations/aiConcierge";
import { calculateTotemPrice, formatBRL } from "@/modules/pricing/pricingEngine";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  if (!isConciergeRequestAuthorized(req)) {
    return NextResponse.json(
      { ok: false, error: "Chave de integração inválida ou ausente." },
      { status: 401 }
    );
  }

  try {
    const body = await req.json();
    const action = String(body?.action || "quote").trim().toLowerCase();

    if (action === "catalog") {
      const catalog = await loadLiveCatalogWithFallback();
      const white = resolveColorOption(catalog, "branco");
      return NextResponse.json({
        ok: true,
        source: catalog.source,
        models: catalog.cabinetModels
          .filter((m) => m.active !== false)
          .map((m) => {
            const p = calculateTotemPrice({ cabinet: m, color: white });
            return {
              id: m.id,
              slug: m.slug,
              name: m.name,
              description: m.description,
              pixPriceCents: p.pixTotalPriceCents,
              pixPriceFormatted: formatBRL(p.pixTotalPriceCents),
              card1xCents: p.cardTotalPriceCents,
              card1xFormatted: formatBRL(p.cardTotalPriceCents),
              card10xInstallmentCents: p.card10xInstallmentCents,
              card10xInstallmentFormatted: formatBRL(p.card10xInstallmentCents),
              dimensions: m.dimensions || null,
              configuratorUrl: buildConfiguratorUrl({
                modelSlug: m.slug || m.id,
                colorSlug: white.slug || white.id,
              }),
            };
          }),
        colors: catalog.colors
          .filter((c) => c.active !== false)
          .map((c) => ({
            id: c.id,
            slug: c.slug,
            name: c.name,
            adjustmentCents: Number(c.priceAdjustmentCents || 0),
            adjustmentFormatted: formatBRL(Number(c.priceAdjustmentCents || 0)),
          })),
        monitors: catalog.monitors
          .filter((m) => m.active !== false)
          .map((m) => ({
            id: m.id,
            displayName: m.displayName,
            isKit: Boolean(m.isKit),
            adjustmentCents: Number(m.priceAdjustmentCents || 0),
          })),
        printers: catalog.printers
          .filter((p) => p.active !== false)
          .map((p) => ({
            id: p.id,
            displayName: p.displayName,
            adjustmentCents: Number(p.priceAdjustmentCents || 0),
          })),
        readers: catalog.barcodeReaders
          .filter((r) => r.active !== false)
          .map((r) => ({
            id: r.id,
            displayName: r.displayName,
            adjustmentCents: Number(r.priceAdjustmentCents || 0),
          })),
      });
    }

    if (action === "quote") {
      const quote = await calculateConciergeQuote({
        modelQuery: body.model || body.modelId || body.modelo,
        colorQuery: body.color || body.colorId || body.cor,
        monitorQuery: body.monitor || body.monitorId || body.kit,
        printerQuery: body.printer || body.printerId || body.impressora,
        readerQuery: body.reader || body.readerId || body.leitor,
        includeAssemblyService: Boolean(body.includeAssemblyService),
        quantity: Number(body.quantity) || 1,
        cep: body.cep || body.destinationCep,
        couponCode: body.couponCode,
        title: body.title,
        generateShareLink: body.generateShareLink !== false,
      });
      return NextResponse.json(quote);
    }

    if (action === "order_status") {
      const result = await lookupOrdersForAi({
        query: body.query,
        orderId: body.orderId,
        orderNumber: body.orderNumber,
        whatsapp: body.whatsapp,
        document: body.document || body.cpfCnpj,
        email: body.email,
        syncPayment: body.syncPayment !== false,
      });
      return NextResponse.json(result);
    }

    if (action === "create_order") {
      const catalog = await loadLiveCatalogWithFallback();
      const rawItems = Array.isArray(body.items) && body.items.length > 0
        ? body.items
        : [
            {
              modelId: body.model || body.modelId || body.modelo,
              colorId: body.color || body.colorId || body.cor || "branco",
              monitorId: body.monitorId || null,
              printerId: body.printerId || null,
              readerId: body.readerId || null,
              includeAssemblyService: Boolean(body.includeAssemblyService),
              customizationNotes: body.customizationNotes || "",
              quantity: Math.max(1, Number(body.quantity) || 1),
            },
          ];

      const resolvedItems = rawItems.map((it: any) => {
        const model = resolveCabinetModel(catalog, it.modelId || it.model || body.model);
        const color = resolveColorOption(catalog, it.colorId || it.color || body.color);
        return {
          ...it,
          modelId: model.id,
          colorId: color.id,
          quantity: Math.max(1, Math.min(100, Math.round(Number(it.quantity) || 1))),
        };
      });

      const checkoutPayload = {
        paymentMethod: body.paymentMethod === "credit_card" ? "credit_card" : "pix",
        customer: body.customer,
        deliveryAddress: body.deliveryAddress,
        shippingOptionId: body.shippingOptionId,
        couponCode: body.couponCode,
        campaignTracking: body.campaignTracking || {
          hasTracking: true,
          source: "whatsapp_ai_concierge",
          capturedAt: new Date().toISOString(),
        },
        items: resolvedItems,
      };

      const proxyRequest = new Request(req.url, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(req.headers.get("x-forwarded-for")
            ? { "x-forwarded-for": req.headers.get("x-forwarded-for")! }
            : {}),
          "user-agent": "ChatBoot-AI-Concierge/1.0",
        },
        body: JSON.stringify(checkoutPayload),
      });

      const checkoutRes = await checkoutOrderPost(proxyRequest);
      const data = await checkoutRes.json().catch(() => ({}));
      if (!checkoutRes.ok) {
        return NextResponse.json(
          { ok: false, error: data?.error || "Falha ao criar pedido no checkout Totem Pro." },
          { status: checkoutRes.status }
        );
      }

      const order = data.order || data;
      const oid = order.id;
      const token = order.payment?.statusToken;
      const siteBase = (siteConfig.url || "https://totem.xpointsolucoes.com.br").replace(/\/$/, "");
      const trackingUrl =
        oid && token
          ? `${siteBase}/checkout/retorno?orderId=${encodeURIComponent(oid)}&token=${encodeURIComponent(token)}`
          : null;

      return NextResponse.json(
        {
          ok: true,
          orderId: oid,
          orderNumber: order.orderNumber,
          status: order.status,
          totalCents: order.totalCents,
          totalFormatted: formatBRL(Number(order.totalCents || 0)),
          shippingCents: order.shippingCents || 0,
          shippingMethod: order.shippingMethod || null,
          paymentMethod: order.payment?.method || checkoutPayload.paymentMethod,
          pixCode: order.payment?.pixCode || null,
          checkoutUrl: order.payment?.checkoutUrl || null,
          expiresAt: order.payment?.expiresAt || null,
          statusToken: token || null,
          trackingUrl,
        },
        { status: 201 }
      );
    }

    return NextResponse.json(
      { ok: false, error: `Ação desconhecida: "${action}". Use catalog, quote, order_status ou create_order.` },
      { status: 400 }
    );
  } catch (err: any) {
    console.error("[POST /api/integrations/ai-concierge] Erro:", err);
    return NextResponse.json(
      { ok: false, error: err?.message || "Erro interno na integração Concierge." },
      { status: 500 }
    );
  }
}
