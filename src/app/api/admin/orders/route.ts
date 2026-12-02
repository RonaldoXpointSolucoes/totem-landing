import { NextResponse } from "next/server";
import { verifyAdminAuthFromCookies } from "@/lib/auth/session";
import { loadConsolidatedOrders } from "@/lib/orders/loadConsolidatedOrders";

export async function GET(req: Request) {
  const isAuth = await verifyAdminAuthFromCookies();
  if (!isAuth) {
    return NextResponse.json(
      { ok: false, error: "Acesso administrativo não autorizado." },
      { status: 401 }
    );
  }

  try {
    const { searchParams } = new URL(req.url);
    const status = searchParams.get("status") || undefined;

    const { allConsolidated, statusCounts } = await loadConsolidatedOrders();

    const consolidated =
      status && status !== "all"
        ? allConsolidated.filter((o) => o.status === status)
        : allConsolidated;

    return NextResponse.json({
      ok: true,
      total: consolidated.length,
      totalAll: allConsolidated.length,
      statusCounts,
      data: consolidated,
    });
  } catch (error: any) {
    return NextResponse.json(
      { ok: false, error: "Erro ao listar pedidos consolidados: " + error?.message },
      { status: 500 }
    );
  }
}
