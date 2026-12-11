import { NextResponse } from "next/server";
import { getProductionSessionFromCookies } from "@/lib/auth/session";
import { queryCombinedProductionAuditLogs } from "@/lib/production/productionAuditServer";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const session = await getProductionSessionFromCookies();
  if (!session) {
    return NextResponse.json(
      { ok: false, error: "Autenticação do Chão de Fábrica necessária." },
      { status: 401 }
    );
  }

  try {
    const { searchParams } = new URL(req.url);
    const scope = searchParams.get("scope") || "all";
    const orderId = searchParams.get("orderId") || undefined;
    const search = searchParams.get("search") || undefined;
    const limit = Number(searchParams.get("limit")) || 150;

    const logs = await queryCombinedProductionAuditLogs({
      scope,
      orderId,
      search,
      limit,
    });

    return NextResponse.json({
      ok: true,
      total: logs.length,
      logs,
    });
  } catch (error: any) {
    return NextResponse.json(
      {
        ok: false,
        error: "Erro ao consultar histórico de auditoria: " + (error?.message || "Erro interno"),
      },
      { status: 500 }
    );
  }
}
