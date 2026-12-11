import { NextResponse } from "next/server";
import { getProductionSessionFromCookies } from "@/lib/auth/session";
import { queryCombinedProductionAuditLogs } from "@/lib/production/productionAuditServer";
import { scrubFactorySensitiveText } from "@/lib/production/sanitizeOrderForProduction";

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

    const rawLogs = await queryCombinedProductionAuditLogs({
      scope,
      orderId,
      search,
      limit,
    });

    const logs = rawLogs.map((entry: any) => ({
      ...entry,
      ...(entry.customerName
        ? { customerName: scrubFactorySensitiveText(entry.customerName) }
        : {}),
      details: scrubFactorySensitiveText(entry.details || ""),
      ...(Array.isArray(entry.changes)
        ? {
            changes: entry.changes.map((c: any) => ({
              ...c,
              ...(c.from !== undefined ? { from: scrubFactorySensitiveText(c.from) } : {}),
              ...(c.to !== undefined ? { to: scrubFactorySensitiveText(c.to) } : {}),
            })),
          }
        : {}),
    }));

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
