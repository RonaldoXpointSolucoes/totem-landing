import { NextResponse } from "next/server";
import { getOrderWithDetails, getServerDatabases } from "@/lib/appwrite/server";
import { APPWRITE_CONFIG } from "@/lib/appwrite/config";
import {
  createTransparentCardPayment,
  MAX_CARD_INSTALLMENTS,
  requirePaymentConfiguration,
  translateMercadoPagoStatusDetail,
  verifyCheckoutStatusToken,
} from "@/lib/payments/mercadoPago";
import {
  reconcileMercadoPagoPayment,
  updateMercadoPagoPayment,
} from "@/lib/payments/mercadoPagoStore";
import { calculateSafeCardChargeCents } from "@/modules/pricing/pricingEngine";
import { logEcosystemEvent } from "@/lib/logging/ecosystemLogger";
import { CustomerInfo, DeliveryAddress } from "@/types/order";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  try {
    requirePaymentConfiguration();
  } catch {
    return NextResponse.json(
      { ok: false, error: "Pagamento temporariamente indisponível. Tente novamente em instantes." },
      { status: 503 }
    );
  }

  try {
    const body = await req.json();
    const orderId = String(body?.orderId || "").trim();
    const statusToken = String(body?.statusToken || body?.token || "").trim();
    const cardToken = String(body?.token || "").trim();
    const paymentMethodId = String(body?.paymentMethodId || "")
      .trim()
      .toLowerCase();
    const issuerId = body?.issuerId ? String(body.issuerId).trim() : undefined;
    const rawInstallments = Math.round(Number(body?.installments) || 1);
    const installments = Math.max(1, Math.min(MAX_CARD_INSTALLMENTS, rawInstallments));
    const payerEmail = body?.payerEmail ? String(body.payerEmail).trim().toLowerCase() : undefined;
    const identificationType = body?.identificationType === "CNPJ" ? "CNPJ" : "CPF";
    const identificationNumber = body?.identificationNumber
      ? String(body.identificationNumber).replace(/\D/g, "")
      : undefined;
    const cardholderName = body?.cardholderName ? String(body.cardholderName).trim() : undefined;
    const deviceSessionId = body?.deviceSessionId ? String(body.deviceSessionId).trim() : undefined;
    const attemptKey = body?.attemptKey ? String(body.attemptKey).trim() : String(Date.now());

    if (!orderId || !statusToken) {
      return NextResponse.json(
        { ok: false, error: "Identificação do pedido ausente ou inválida." },
        { status: 400 }
      );
    }

    if (!verifyCheckoutStatusToken(orderId, statusToken)) {
      return NextResponse.json(
        { ok: false, error: "Token de segurança do pedido inválido." },
        { status: 403 }
      );
    }

    if (!cardToken || cardToken.length < 8) {
      return NextResponse.json(
        { ok: false, error: "Token de segurança do cartão não foi gerado. Revise os campos do cartão e tente novamente." },
        { status: 400 }
      );
    }

    if (!paymentMethodId) {
      return NextResponse.json(
        { ok: false, error: "Bandeira do cartão não identificada. Confira os primeiros dígitos do cartão." },
        { status: 400 }
      );
    }

    const details = await getOrderWithDetails(orderId);
    if (!details || !details.order || !details.payment) {
      return NextResponse.json(
        { ok: false, error: "Pedido não localizado." },
        { status: 404 }
      );
    }

    const { order, payment: storedPayment, items: orderItems } = details;

    if (order.status === "paid" || storedPayment.status === "paid") {
      return NextResponse.json({
        ok: true,
        isPaid: true,
        alreadyPaid: true,
        status: "approved",
        orderNumber: order.order_number,
        paidAt: storedPayment.paid_at || new Date().toISOString(),
      });
    }

    let parsedAddress: Record<string, any> = {};
    try {
      parsedAddress = order.delivery_address_json ? JSON.parse(order.delivery_address_json) : {};
    } catch {
      parsedAddress = {};
    }

    const prevMethod =
      storedPayment.payment_method === "credit_card" || parsedAddress.paymentMethod === "credit_card"
        ? "credit_card"
        : "pix";

    let basePixTotalCents = Number(parsedAddress.basePixTotalCents) || 0;
    if (basePixTotalCents <= 0) {
      basePixTotalCents =
        prevMethod === "pix"
          ? Number(order.total_cents) || 0
          : Math.round((Number(order.total_cents) || 0) * 0.95);
    }

    const safeCardTotalCents =
      Number(parsedAddress.safeCardTotalCents) ||
      calculateSafeCardChargeCents(basePixTotalCents) ||
      Number(order.total_cents);

    const shippingCents = Number(order.shipping_cents) || 0;
    const cardSubtotalCents = Math.max(0, safeCardTotalCents - shippingCents);

    // Garante que o pedido e o registro de pagamento reflitam o valor de cartão (Gross-Up 1x) antes da conciliação
    if (
      order.total_cents !== safeCardTotalCents ||
      order.subtotal_cents !== cardSubtotalCents ||
      order.status === "cancelled"
    ) {
      const db = getServerDatabases();
      const updatedAddressJson = JSON.stringify({
        ...parsedAddress,
        paymentMethod: "credit_card",
        basePixTotalCents,
        safeCardTotalCents,
        selectedInstallments: installments,
      });
      await db.updateDocument(
        APPWRITE_CONFIG.databaseId,
        APPWRITE_CONFIG.collections.orders,
        order.$id,
        {
          status: order.status === "cancelled" ? "awaiting_payment" : order.status,
          total_cents: safeCardTotalCents,
          subtotal_cents: cardSubtotalCents,
          ...(updatedAddressJson.length < 9500 ? { delivery_address_json: updatedAddressJson } : {}),
        }
      );
      order.total_cents = safeCardTotalCents;
      order.subtotal_cents = cardSubtotalCents;
    }

    if (
      storedPayment.payment_method !== "credit_card" ||
      storedPayment.amount_cents !== safeCardTotalCents
    ) {
      await updateMercadoPagoPayment(order.$id, {
        payment_method: "credit_card",
        amount_cents: safeCardTotalCents,
      });
    }

    const cleanDoc = String(order.customer_document || "").replace(/\D/g, "");
    const customer: CustomerInfo = {
      name: order.customer_name || "Cliente Totem",
      document: order.customer_document || "",
      email: order.customer_email || "cliente@xpointsolucoes.com.br",
      whatsapp: order.customer_whatsapp || "",
      personType: cleanDoc.length > 11 ? "company" : "individual",
    };

    const deliveryAddress: DeliveryAddress = {
      cep: parsedAddress.cep || "",
      street: parsedAddress.street || "",
      number: parsedAddress.number || "",
      complement: parsedAddress.complement || "",
      neighborhood: parsedAddress.neighborhood || "",
      city: parsedAddress.city || "",
      state: parsedAddress.state || "",
    };

    const mappedItems = Array.isArray(orderItems)
      ? orderItems.map((it: any) => ({
          id: it.$id,
          title: `${it.cabinet_name || "Gabinete Totem Pro"} (${it.color_name || "Padrão"})`,
          description: `Monitor: ${it.monitor_name || "Padrão"} | Impressora: ${it.printer_name || "Padrão"}`,
          quantity: Math.max(1, Number(it.quantity) || 1),
          unitPriceCents: Number(it.unit_price_cents) || safeCardTotalCents,
        }))
      : [];

    const mpPayment = await createTransparentCardPayment({
      orderId: order.$id,
      orderNumber: order.order_number || order.$id,
      amountCents: safeCardTotalCents,
      token: cardToken,
      installments,
      paymentMethodId,
      issuerId,
      payerEmail,
      payerIdentification: identificationNumber
        ? { type: identificationType, number: identificationNumber }
        : undefined,
      cardholderName,
      customer,
      deliveryAddress,
      items: mappedItems,
      deviceSessionId,
      attemptKey,
    });

    const reconciled = await reconcileMercadoPagoPayment(
      String(mpPayment.id),
      `Checkout Transparente (${installments}x)`
    );

    const translation =
      reconciled && "translation" in reconciled && reconciled.translation
        ? reconciled.translation
        : translateMercadoPagoStatusDetail(mpPayment.status, mpPayment.status_detail, "credit_card");

    const reconciledPayStatus =
      reconciled && "paymentStatus" in reconciled ? reconciled.paymentStatus : undefined;
    const isPaid = reconciledPayStatus === "paid" || mpPayment.status === "approved";
    const isRejected = mpPayment.status === "rejected" || mpPayment.status === "cancelled";
    const totalPaidCents = Math.round(
      Number(mpPayment.transaction_details?.total_paid_amount || mpPayment.transaction_amount || safeCardTotalCents / 100) * 100
    );
    const installmentAmountCents = mpPayment.transaction_details?.installment_amount
      ? Math.round(Number(mpPayment.transaction_details.installment_amount) * 100)
      : Math.round(totalPaidCents / installments);

    return NextResponse.json(
      {
        ok: !isRejected,
        isPaid,
        rejected: isRejected,
        status: mpPayment.status,
        statusDetail: mpPayment.status_detail || "",
        paymentId: String(mpPayment.id),
        installments: mpPayment.installments || installments,
        paymentMethodId: mpPayment.payment_method_id || paymentMethodId,
        baseAmountCents: safeCardTotalCents,
        totalPaidCents,
        installmentAmountCents,
        paidAt: mpPayment.date_approved || null,
        threeDsInfo:
          mpPayment.status === "pending" &&
          mpPayment.status_detail === "pending_challenge" &&
          mpPayment.three_ds_info?.external_resource_url
            ? mpPayment.three_ds_info
            : null,
        translation,
      },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (error: any) {
    console.error("[Card Payment Transparente] Falha ao processar cartão:", error);
    try {
      logEcosystemEvent({
        category: "payments",
        level: "error",
        action: "Erro no Checkout Transparente Cartão",
        target: "API /api/checkout/card-payment",
        details: error?.message || "Erro desconhecido ao processar cartão transparente.",
        actor: "Checkout Cliente",
      });
    } catch {}
    return NextResponse.json(
      {
        ok: false,
        error:
          error?.message ||
          "Não foi possível processar os dados do cartão no Mercado Pago. Confira os dados e tente novamente.",
      },
      { status: 500 }
    );
  }
}
