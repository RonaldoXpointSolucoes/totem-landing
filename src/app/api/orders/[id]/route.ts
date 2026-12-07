import { NextResponse } from "next/server";
import { getOrderWithDetails } from "@/lib/appwrite/server";
import { verifyAdminAuthFromCookies } from "@/lib/auth/session";
import { getCustomerSession } from "@/lib/customers/customerSession";
import { isConciergeRequestAuthorized } from "@/lib/integrations/aiConcierge";
import { verifyCheckoutStatusToken } from "@/lib/payments/mercadoPago";

function safeVerifyStatusToken(targetId: string | undefined, token: string): boolean {
  if (!targetId || !token) return false;
  try {
    return verifyCheckoutStatusToken(targetId, token);
  } catch {
    return false;
  }
}

export async function GET(
  req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;
    if (!id) {
      return NextResponse.json({ error: "ID do pedido não informado." }, { status: 400 });
    }

    const { searchParams } = new URL(req.url);
    const token = (searchParams.get("token") || searchParams.get("t") || "").trim();

    const [isAdmin, customer] = await Promise.all([
      verifyAdminAuthFromCookies(),
      getCustomerSession(),
    ]);
    const isConcierge = isConciergeRequestAuthorized(req);

    if (!isAdmin && !isConcierge && !customer && !token) {
      return NextResponse.json(
        { ok: false, error: "Acesso ao pedido não autorizado." },
        { status: 401 }
      );
    }

    const orderDetails = await getOrderWithDetails(id);
    if (!orderDetails) {
      if (!isAdmin && !isConcierge) {
        return NextResponse.json({ ok: false, error: "Acesso ao pedido negado." }, { status: 403 });
      }
      return NextResponse.json({ error: "Pedido não encontrado no Appwrite." }, { status: 404 });
    }

    if (!isAdmin && !isConcierge) {
      const tokenMatches =
        safeVerifyStatusToken(id, token) ||
        safeVerifyStatusToken(orderDetails.order.$id, token) ||
        safeVerifyStatusToken(orderDetails.order.order_number, token);
      const customerEmail = (customer?.email || "").trim().toLowerCase();
      const orderEmail = String(orderDetails.order.customer_email || "").trim().toLowerCase();
      const ownerMatches = Boolean(customerEmail && orderEmail && customerEmail === orderEmail);

      if (!tokenMatches && !ownerMatches) {
        return NextResponse.json(
          { ok: false, error: "Token ou sessão inválidos para consultar este pedido." },
          { status: 403 }
        );
      }
    }

    return NextResponse.json({
      ok: true,
      data: orderDetails,
    });
  } catch (error: any) {
    console.error("Erro na busca de pedido:", error);
    return NextResponse.json(
      { error: "Erro interno no servidor ao consultar pedido: " + (error?.message || "Desconhecido") },
      { status: 500 }
    );
  }
}
