import { NextResponse } from "next/server";
import { getProductionSessionFromCookies } from "@/lib/auth/session";
import { loadConsolidatedOrders } from "@/lib/orders/loadConsolidatedOrders";
import {
  loadProductionUserPreferences,
  loadProductionWorkshopConfig,
} from "@/lib/production/productionConfig";
import {
  normalizeWorkshopUsers,
  toPublicWorkshopUser,
} from "@/lib/production/productionUsers";
import {
  PRODUCTION_STAGE_COLUMNS,
  filterFactoryVisibleColumns,
  isFactoryHiddenStage,
} from "@/lib/production/productionStages";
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

    const [{ allConsolidated }, workshopConfig, userPreferences] = await Promise.all([
      loadConsolidatedOrders(),
      loadProductionWorkshopConfig({ forceRefresh: true }).catch(() => null),
      loadProductionUserPreferences(session.userKey, { forceRefresh: true }).catch(() => ({
        collapsedColumns: {},
        updatedAt: new Date(0).toISOString(),
      })),
    ]);

    const allColumns =
      workshopConfig?.columns && workshopConfig.columns.length > 0
        ? workshopConfig.columns
        : PRODUCTION_STAGE_COLUMNS;
    const visibleColumns = filterFactoryVisibleColumns(allColumns).map((c) => ({
      ...c,
      collapsed: undefined,
    }));

    const deliveredCount = allConsolidated.filter(
      (o) => String(o?.status || "") === "delivered"
    ).length;

    const eligible = allConsolidated.filter((o) =>
      isOrderEligibleForProduction(o, { includeDelivered })
    );

    const sanitizedAll = eligible.map((o) =>
      sanitizeOrderForProduction(o, allColumns)
    );
    const visibleOrders = sanitizedAll.filter((ord) => {
      if (isFactoryHiddenStage(ord.production_stage)) return false;
      const explicitStage = ord.delivery_address?.executionOrder?.productionStage;
      if (explicitStage && isFactoryHiddenStage(String(explicitStage))) return false;
      const colMatch = allColumns.find((c) => c.key === ord.production_stage);
      if (colMatch && isFactoryHiddenStage(colMatch)) return false;
      return true;
    });
    const stageCounts = computeProductionStageCounts(visibleOrders, visibleColumns);

    return NextResponse.json({
      ok: true,
      total: visibleOrders.length,
      deliveredCount,
      stageCounts,
      columns: visibleColumns,
      teamMembers: workshopConfig?.teamMembers || [],
      workshopUsers: normalizeWorkshopUsers(workshopConfig?.workshopUsers).map(
        toPublicWorkshopUser
      ),
      boardTitle: workshopConfig?.boardTitle || "Linha de Produção — Marcenaria CNC",
      canOpenAdmin: session.role === "admin",
      role: session.role,
      userKey: session.userKey,
      userId: session.userId,
      username: session.username,
      operatorLabel: session.operatorLabel,
      userPreferences,
      orders: visibleOrders,
    });
  } catch (error: any) {
    return NextResponse.json(
      { ok: false, error: "Erro ao carregar fila de produção: " + (error?.message || "") },
      { status: 500 }
    );
  }
}
