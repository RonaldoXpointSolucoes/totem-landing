import { NextResponse } from "next/server";
import {
  buildLocalInstallmentPlansFromCardCharge,
  InstallmentPlanOption,
} from "@/modules/pricing/pricingEngine";
import { MAX_CARD_INSTALLMENTS } from "@/lib/payments/mercadoPago";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MP_INSTALLMENTS_API = "https://api.mercadopago.com/v1/payment_methods/installments";

export async function GET(req: Request) {
  const { searchParams } = new URL(req.url);
  const rawAmountCents = Number(searchParams.get("amountCents") || 0);
  const amountCents = Math.max(100, Math.min(50_000_000, Math.round(rawAmountCents || 10000)));
  const bin = String(searchParams.get("bin") || "").replace(/\D/g, "").slice(0, 8);
  const paymentMethodId = String(searchParams.get("paymentMethodId") || "visa")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_]/g, "");

  const publicKey =
    process.env.MERCADOPAGO_PUBLIC_KEY ||
    process.env.NEXT_PUBLIC_MERCADOPAGO_PUBLIC_KEY ||
    "";

  const fallbackPlans = buildLocalInstallmentPlansFromCardCharge(
    amountCents,
    MAX_CARD_INSTALLMENTS
  );

  if (!publicKey) {
    return NextResponse.json(
      {
        ok: true,
        source: "local_verified_table",
        publicKey: "",
        mode: process.env.MERCADOPAGO_MODE || "production",
        baseAmountCents: amountCents,
        plans: fallbackPlans,
      },
      { headers: { "Cache-Control": "no-store" } }
    );
  }

  try {
    const query = new URLSearchParams({
      public_key: publicKey,
      amount: (amountCents / 100).toFixed(2),
    });

    if (bin.length >= 6) {
      query.set("bin", bin);
    } else {
      query.set("payment_method_id", paymentMethodId || "visa");
    }

    const res = await fetch(`${MP_INSTALLMENTS_API}?${query.toString()}`, {
      cache: "no-store",
      signal: AbortSignal.timeout(4000),
    });

    if (res.ok) {
      const data = await res.json().catch(() => null);
      const firstEntry = Array.isArray(data) ? data[0] : null;
      const payerCosts = Array.isArray(firstEntry?.payer_costs) ? firstEntry.payer_costs : [];

      const livePlans: InstallmentPlanOption[] = payerCosts
        .filter(
          (p: any) =>
            Number.isInteger(Number(p?.installments)) &&
            Number(p.installments) >= 1 &&
            Number(p.installments) <= MAX_CARD_INSTALLMENTS
        )
        .map((p: any) => {
          const n = Number(p.installments);
          const ratePercent = Number(Number(p.installment_rate || 0).toFixed(2));
          const installmentAmountCents = Math.round(Number(p.installment_amount || 0) * 100);
          const totalAmountCents = Math.round(Number(p.total_amount || 0) * 100);
          return {
            installments: n,
            ratePercent,
            installmentAmountCents,
            totalAmountCents,
            hasInterest: n > 1 && ratePercent > 0,
            recommendedMessage:
              typeof p.recommended_message === "string" ? p.recommended_message : undefined,
          };
        });

      if (livePlans.length > 0) {
        return NextResponse.json(
          {
            ok: true,
            source: "mercadopago_live",
            publicKey,
            mode: process.env.MERCADOPAGO_MODE || "production",
            baseAmountCents: amountCents,
            detectedPaymentMethodId: firstEntry?.payment_method_id || paymentMethodId || null,
            detectedIssuer: firstEntry?.issuer
              ? {
                  id: String(firstEntry.issuer.id || ""),
                  name: String(firstEntry.issuer.name || ""),
                  thumbnail: String(
                    firstEntry.issuer.secure_thumbnail || firstEntry.issuer.thumbnail || ""
                  ),
                }
              : null,
            plans: livePlans,
          },
          { headers: { "Cache-Control": "no-store" } }
        );
      }
    }
  } catch (err) {
    console.warn("[Installments API] Fallback local após oscilação no Mercado Pago:", err);
  }

  return NextResponse.json(
    {
      ok: true,
      source: "local_verified_table",
      publicKey,
      mode: process.env.MERCADOPAGO_MODE || "production",
      baseAmountCents: amountCents,
      plans: fallbackPlans,
    },
    { headers: { "Cache-Control": "no-store" } }
  );
}
