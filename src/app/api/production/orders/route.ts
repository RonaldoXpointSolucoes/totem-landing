import { NextResponse } from "next/server";
import { getProductionSessionFromCookies } from "@/lib/auth/session";
import { loadConsolidatedOrders } from "@/lib/orders/loadConsolidatedOrders";
import { loadProductionWorkshopConfig } from "@/lib/production/productionConfig";
import {
  isOrderEligibleForProduction,
  sanitizeOrderForProduction,
  computeProductionStageCounts,
} from "@/lib/production/sanitizeOrderForProduction";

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
    const includeDelivered = searchParams.get("includeDelivered") === "1";

    const [{ allConsolidated }, workshopConfig] = await Promise.all([
      loadConsolidatedOrders(),
      loadProductionWorkshopConfig({ forceRefresh: true }).catch(() => null),
    ]);

    const activeColumns = workshopConfig?.columns;

    const deliveredCount = allConsolidated.filter(
      (o) => String(o?.status || "") === "delivered"
    ).length;

    const eligible = allConsolidated.filter((o) =>
      isOrderEligibleForProduction(o, { includeDelivered })
    );

    const sanitizedOrders = eligible.map((o) =>
      sanitizeOrderForProduction(o, activeColumns)
    );
    const stageCounts = computeProductionStageCounts(sanitizedOrders, activeColumns);

    return NextResponse.json({
      ok: true,
      total: sanitizedOrders.length,
      deliveredCount,
      stageCounts,
      columns: activeColumns || undefined,
      teamMembers: workshopConfig?.teamMembers || [],
      boardTitle: workshopConfig?.boardTitle || "Linha de Produção — Marcenaria CNC",
      canOpenAdmin: session.role === "admin",
      role: session.role,
      operatorLabel: session.operatorLabel,
      orders: sanitizedOrders,
    });
  } catch (error: any) {
    return NextResponse.json(
      { ok: false, error: "Erro ao carregar fila de produção: " + (error?.message || "") },
      { status: 500 }
    );
  }
}
