import { NextResponse } from "next/server";
import { getProductionSessionFromCookies } from "@/lib/auth/session";
import { getOdooConnectionConfig, isOdooConfigured, fetchOdooProjectStages } from "@/lib/odoo/odooClient";
import { syncProductionBoardWithOdoo } from "@/lib/odoo/odooSyncService";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  const session = await getProductionSessionFromCookies();
  if (!session) {
    return NextResponse.json(
      { ok: false, error: "Autenticação do Chão de Fábrica necessária." },
      { status: 401 }
    );
  }

  const cfg = getOdooConnectionConfig();
  if (!cfg) {
    return NextResponse.json({
      ok: true,
      configured: false,
      message: "ODOO_API_KEY não configurada.",
    });
  }

  try {
    const stages = await fetchOdooProjectStages(cfg.projectId);
    return NextResponse.json({
      ok: true,
      configured: true,
      url: cfg.url,
      projectId: cfg.projectId,
      stagesCount: stages.length,
    });
  } catch (err: any) {
    return NextResponse.json({
      ok: false,
      configured: true,
      error: err?.message || "Erro ao consultar Odoo.",
    });
  }
}

export async function POST(req: Request) {
  const session = await getProductionSessionFromCookies();
  if (!session) {
    return NextResponse.json(
      { ok: false, error: "Autenticação do Chão de Fábrica necessária." },
      { status: 401 }
    );
  }

  if (!isOdooConfigured()) {
    return NextResponse.json(
      { ok: false, error: "Integração Odoo (ODOO_API_KEY) não configurada no servidor." },
      { status: 503 }
    );
  }

  try {
    const body = await req.json().catch(() => ({}));
    const syncColumnsLayout = body?.syncColumnsLayout === true;
    const createMissingFromOdoo = body?.createMissingFromOdoo !== false;
    const moveMissingActiveToDispatched = body?.moveMissingActiveToDispatched !== false;

    const summary = await syncProductionBoardWithOdoo({
      syncColumnsLayout,
      createMissingFromOdoo,
      moveMissingActiveToDispatched,
      actor: session.operatorLabel || "Marcenaria / Sync Odoo",
    });

    const warningSuffix =
      summary.errors && summary.errors.length > 0
        ? ` • ${summary.errors.length} aviso(s): ${summary.errors
            .slice(0, 2)
            .map((e) => `${e.customerName}: ${e.error}`)
            .join(" | ")}`
        : "";

    return NextResponse.json({
      ...summary,
      message: `Odoo sincronizado: ${summary.movedCount} movido(s), ${summary.createdCount} novo(s), ${summary.dispatchedCount} despachado(s), ${summary.reorderedCount} reordenado(s).${warningSuffix}`,
    });
  } catch (error: any) {
    return NextResponse.json(
      { ok: false, error: "Erro na sincronização Odoo: " + (error?.message || "Desconhecido") },
      { status: 500 }
    );
  }
}
