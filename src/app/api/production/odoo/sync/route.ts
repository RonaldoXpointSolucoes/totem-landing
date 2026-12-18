import { NextResponse } from "next/server";
import { getProductionSessionFromCookies } from "@/lib/auth/session";
import { getOdooConnectionConfig, isOdooConfigured, fetchOdooProjectStages } from "@/lib/odoo/odooClient";
import {
  ensureOdooAutoSyncDaemon,
  getOdooAutoSyncStatus,
  runCoalescedOdooSync,
} from "@/lib/odoo/odooAutoSync";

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

  ensureOdooAutoSyncDaemon();
  const cfg = getOdooConnectionConfig();
  if (!cfg) {
    return NextResponse.json({
      ok: true,
      configured: false,
      autoSync: getOdooAutoSyncStatus(),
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
      autoSync: getOdooAutoSyncStatus(),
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

  ensureOdooAutoSyncDaemon();

  try {
    const body = await req.json().catch(() => ({}));
    const isAuto = body?.auto === true;
    const syncColumnsLayout = body?.syncColumnsLayout === true;
    const createMissingFromOdoo = body?.createMissingFromOdoo !== false;
    const moveMissingActiveToDispatched = body?.moveMissingActiveToDispatched !== false;

    const { skipped, summary, status } = await runCoalescedOdooSync({
      auto: isAuto,
      syncColumnsLayout,
      createMissingFromOdoo,
      moveMissingActiveToDispatched,
      actor: isAuto
        ? "Auto-Sync Odoo (10m)"
        : session.operatorLabel || "Marcenaria / Sync Odoo",
    });

    if (skipped || !summary) {
      return NextResponse.json({
        ok: true,
        skipped: true,
        autoSync: status,
        message: "Sincronização automática em dia (intervalo de 10 minutos ativo).",
      });
    }

    const warningSuffix =
      summary.errors && summary.errors.length > 0
        ? ` • ${summary.errors.length} aviso(s): ${summary.errors
            .slice(0, 2)
            .map((e) => `${e.customerName}: ${e.error}`)
            .join(" | ")}`
        : "";

    return NextResponse.json({
      ...summary,
      skipped: false,
      autoSync: status,
      message: `Odoo sincronizado: ${summary.movedCount} movido(s), ${summary.createdCount} novo(s), ${summary.dispatchedCount} despachado(s), ${summary.reorderedCount} reordenado(s).${warningSuffix}`,
    });
  } catch (error: any) {
    return NextResponse.json(
      { ok: false, error: "Erro na sincronização Odoo: " + (error?.message || "Desconhecido") },
      { status: 500 }
    );
  }
}
