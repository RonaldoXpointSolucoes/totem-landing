import { NextResponse } from "next/server";
import { getProductionSessionFromCookies } from "@/lib/auth/session";
import { reorderProductionColumnAndOdoo } from "@/lib/odoo/odooSyncService";
import {
  beginLocalBoardWrite,
  recordLocalOrderMutationLock,
} from "@/lib/odoo/odooMutationLocks";
import { loadProductionWorkshopConfig } from "@/lib/production/productionConfig";
import { isValidProductionStage } from "@/lib/production/productionStages";
import { publishProductionRealtimeEvent } from "@/lib/production/productionRealtimeHub";

export const runtime = "nodejs";

export async function POST(req: Request) {
  const session = await getProductionSessionFromCookies();
  if (!session) {
    return NextResponse.json(
      { ok: false, error: "Autenticação do Chão de Fábrica necessária." },
      { status: 401 }
    );
  }

  const endBoardWrite = beginLocalBoardWrite();
  try {
    const body = await req.json();
    const stageKey = String(body?.stageKey || "").trim();
    const orderedOrderIds: string[] = Array.isArray(body?.orderedOrderIds)
      ? body.orderedOrderIds.map((id: unknown) => String(id || "").trim()).filter(Boolean)
      : [];

    const config = await loadProductionWorkshopConfig().catch(() => null);
    if (!isValidProductionStage(stageKey, config?.columns)) {
      return NextResponse.json({ ok: false, error: "Coluna inválida." }, { status: 400 });
    }

    if (orderedOrderIds.length === 0) {
      return NextResponse.json(
        { ok: false, error: "Lista de IDs para reordenação vazia." },
        { status: 400 }
      );
    }

    recordLocalOrderMutationLock(orderedOrderIds);

    const actor = session.operatorLabel || "Marcenaria CNC";
    const result = await reorderProductionColumnAndOdoo({
      stageKey,
      orderedOrderIds,
      actor,
    });

    publishProductionRealtimeEvent({
      type: "column_reordered",
      actor,
      actorUserKey: session.userKey,
      summary: `${actor} reordenou cards na coluna`,
    });

    return NextResponse.json({
      ...result,
      stageKey,
      message: "Posição dos cards atualizada no quadro e no Odoo.",
    });
  } catch (error: any) {
    return NextResponse.json(
      { ok: false, error: "Erro ao reordenar coluna: " + (error?.message || "Desconhecido") },
      { status: 500 }
    );
  } finally {
    endBoardWrite();
  }
}
