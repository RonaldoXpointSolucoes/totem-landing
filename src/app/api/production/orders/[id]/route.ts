import { NextResponse } from "next/server";
import { getProductionSessionFromCookies } from "@/lib/auth/session";
import {
  getOrderWithDetails,
  updateOrderAdmin,
} from "@/lib/appwrite/server";
import {
  getAllLocalOrders,
  updateLocalOrderAdmin,
} from "@/lib/orders/orderStore";
import { normalizeLocalOrderToConsolidated } from "@/lib/orders/loadConsolidatedOrders";
import {
  ProductionStageKey,
  isValidProductionStage,
  validateProductionTransition,
  buildStatusUpdateForProductionStage,
  resolveOrderProductionStage,
} from "@/lib/production/productionStages";
import { loadProductionWorkshopConfig } from "@/lib/production/productionConfig";
import {
  applyStageTransitionTelemetry,
  applyWorkTimerAction,
  computeCurrentWorkshopWipSnapshot,
} from "@/lib/production/productionTelemetryServer";
import { sanitizeCardAssignees } from "@/lib/production/productionTeam";
import {
  isOrderEligibleForProduction,
  mergeProductionExecutionPatch,
  sanitizeOrderForProduction,
} from "@/lib/production/sanitizeOrderForProduction";
import { logEcosystemEvent } from "@/lib/logging/ecosystemLogger";

function safeParseJson(raw: unknown): Record<string, any> {
  if (!raw) return {};
  if (typeof raw === "object") return raw as Record<string, any>;
  try {
    const parsed = JSON.parse(String(raw));
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

export async function PATCH(
  req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const session = await getProductionSessionFromCookies();
  if (!session) {
    return NextResponse.json(
      { ok: false, error: "Autenticação do Chão de Fábrica necessária." },
      { status: 401 }
    );
  }

  try {
    const { id } = await params;
    const body = await req.json();

    // 1. Recupera pedido completo autoritativo do servidor (Appwrite ou Fallback Local)
    const appwriteRes = await getOrderWithDetails(id).catch(() => null);
    const localOrders = getAllLocalOrders();
    const localMatch = localOrders.find((lo) => lo.id === id || lo.orderNumber === id) || null;

    if (!appwriteRes && !localMatch) {
      return NextResponse.json(
        { ok: false, error: "Pedido não encontrado na fila de produção." },
        { status: 404 }
      );
    }

    const baseOrder: any = appwriteRes
      ? {
          ...appwriteRes.order,
          items: appwriteRes.items || [],
          payment: appwriteRes.payment || null,
        }
      : normalizeLocalOrderToConsolidated(localMatch!);

    if (!isOrderEligibleForProduction(baseOrder, { includeDelivered: true })) {
      return NextResponse.json(
        {
          ok: false,
          error:
            "Este pedido está aguardando pagamento ou cancelado e não pode ser movimentado pela marcenaria.",
        },
        { status: 403 }
      );
    }

    const workshopConfig = await loadProductionWorkshopConfig().catch(() => null);
    const activeColumns = workshopConfig?.columns;

    let nextStatus = String(baseOrder.status || "paid");
    let nextStage: ProductionStageKey | undefined;

    if (body?.productionStage !== undefined) {
      if (!isValidProductionStage(body.productionStage, activeColumns)) {
        return NextResponse.json(
          { ok: false, error: "Coluna de produção inválida." },
          { status: 400 }
        );
      }

      const check = validateProductionTransition(
        baseOrder,
        body.productionStage,
        activeColumns
      );
      if (!check.ok) {
        return NextResponse.json({ ok: false, error: check.error }, { status: check.statusCode });
      }

      const statusResult = buildStatusUpdateForProductionStage(
        baseOrder,
        body.productionStage,
        activeColumns
      );
      nextStatus = statusResult.nextStatus;
      nextStage = statusResult.nextProductionStage;
    }

    const operatorName = String(body?.operatorName || session.operatorLabel || "Marcenaria CNC").trim();
    const existingAddr = safeParseJson(
      baseOrder.delivery_address || baseOrder.delivery_address_json
    );

    let telemetryAddr = existingAddr;
    if (nextStage) {
      const wipSnapshot = await computeCurrentWorkshopWipSnapshot({
        columns: activeColumns,
        excludeOrderIdOrNumber: baseOrder.$id,
        source: "stage_transition",
      }).catch(() => null);
      if (wipSnapshot) {
        telemetryAddr = applyStageTransitionTelemetry(existingAddr, {
          targetStage: nextStage,
          columns: activeColumns,
          wipSnapshot,
          actor: operatorName,
          orderCreatedAtIso: baseOrder.$createdAt,
        });
      }
    }

    const extraExecPatch: Record<string, any> =
      body?.executionOrderPatch && typeof body.executionOrderPatch === "object"
        ? { ...body.executionOrderPatch }
        : {};
    const extraTrelloPatch: Record<string, any> | undefined =
      body?.trelloCard && typeof body.trelloCard === "object" ? { ...body.trelloCard } : undefined;

    if (Array.isArray(body?.assignedMembers)) {
      const cleanedMembers = sanitizeCardAssignees(body.assignedMembers);
      extraExecPatch.assignedMembers = cleanedMembers;
      extraExecPatch.technicianName = cleanedMembers.map((m) => m.name).join(", ");
    }

    if (body?.timerAction && typeof body.timerAction === "object") {
      const act = String(body.timerAction.action || "").trim() as
        | "start"
        | "pause"
        | "finish"
        | "set_start"
        | "reset";
      if (["start", "pause", "finish", "set_start", "reset"].includes(act)) {
        const currentStageKey =
          nextStage ||
          resolveOrderProductionStage(baseOrder, activeColumns) ||
          "pre_production";
        const currentCol = (activeColumns || []).find((c) => c.key === currentStageKey);
        const currentTimer = telemetryAddr?.executionOrder?.workTimer;
        const memberIdFromReq =
          body.timerAction.memberId !== undefined
            ? String(body.timerAction.memberId || "").trim() || null
            : undefined;
        const memberNameFromReq =
          body.timerAction.memberName !== undefined
            ? String(body.timerAction.memberName || "").trim() || null
            : body?.operatorName
            ? operatorName
            : undefined;

        const nextTimer = applyWorkTimerAction(currentTimer, {
          action: act,
          stageKey: currentStageKey,
          stageTitle: currentCol?.title || currentStageKey,
          memberId: memberIdFromReq,
          memberName: memberNameFromReq,
          customStartedAt: body.timerAction.customStartedAt,
          note: body.timerAction.note,
        });
        extraExecPatch.workTimer = nextTimer;

        // Auto-vincula membro ao card se iniciou timer com um memberId cadastrado e ainda não estava atribuído
        if (act === "start" && memberIdFromReq && memberNameFromReq) {
          const existingList = sanitizeCardAssignees(
            extraExecPatch.assignedMembers ??
              telemetryAddr?.executionOrder?.assignedMembers ??
              []
          );
          if (!existingList.some((m) => m.memberId === memberIdFromReq)) {
            const tmMatch = (workshopConfig?.teamMembers || []).find(
              (tm) => tm.id === memberIdFromReq
            );
            const mergedList = [
              ...existingList,
              {
                memberId: memberIdFromReq,
                name: memberNameFromReq,
                ...(tmMatch?.shortName ? { shortName: tmMatch.shortName } : {}),
                ...(tmMatch?.role ? { role: tmMatch.role } : {}),
                ...(tmMatch?.accentHex ? { accentHex: tmMatch.accentHex } : {}),
                assignedAt: new Date().toISOString(),
              },
            ];
            extraExecPatch.assignedMembers = mergedList;
            extraExecPatch.technicianName = mergedList.map((m) => m.name).join(", ");
          }
        }
      }
    }

    const mergedAddr = mergeProductionExecutionPatch(telemetryAddr, {
      productionStage: nextStage,
      trelloCard: extraTrelloPatch,
      executionOrderPatch:
        Object.keys(extraExecPatch).length > 0 ? extraExecPatch : undefined,
      operatorName,
    });

    const serializedAddr = JSON.stringify(mergedAddr);

    if (appwriteRes?.order?.$id) {
      await updateOrderAdmin(appwriteRes.order.$id, {
        ...(nextStatus !== baseOrder.status ? { status: nextStatus } : {}),
        delivery_address_json: serializedAddr,
      });
    }

    const orderNumber = String(baseOrder.order_number || id);
    updateLocalOrderAdmin(orderNumber, {
      ...(nextStatus !== baseOrder.status ? { status: nextStatus as any } : {}),
      deliveryAddress: mergedAddr as any,
    });

    const updatedMergedOrder = {
      ...baseOrder,
      status: nextStatus,
      delivery_address: mergedAddr,
      delivery_address_json: serializedAddr,
    };

    try {
      const { syncOrderChangesToOdoo } = await import("@/lib/odoo/odooSyncService");
      const priorityPatch =
        extraExecPatch?.priority || extraTrelloPatch?.priority || undefined;
      const deadlinePatch =
        extraExecPatch?.deadlineDate !== undefined
          ? extraExecPatch.deadlineDate
          : extraTrelloPatch?.dueDate !== undefined
          ? extraTrelloPatch.dueDate
          : undefined;

      if (nextStage || priorityPatch || deadlinePatch !== undefined) {
        await syncOrderChangesToOdoo({
          order: updatedMergedOrder,
          targetStageKey: nextStage,
          priority: priorityPatch === "urgent" ? "urgent" : priorityPatch === "normal" ? "normal" : undefined,
          deadlineDate: deadlinePatch,
          columns: activeColumns,
          actor: operatorName,
        });
      }
    } catch {}

    try {
      logEcosystemEvent({
        category: "orders",
        level: "info",
        action: nextStage ? "Marcenaria Moveu Card" : "Marcenaria Atualizou O.S.",
        target: `Pedido #${orderNumber}`,
        details: nextStage
          ? `Card movido para "${nextStage}" (${nextStatus}) na Marcenaria por ${operatorName}.`
          : `Checklist, anexos ou comentários técnicos atualizados na Marcenaria por ${operatorName}.`,
        actor: operatorName,
        metadata: {
          orderId: baseOrder.$id,
          orderNumber,
          nextStatus,
          nextStage,
        },
      });
    } catch {}

    const sanitized = sanitizeOrderForProduction(updatedMergedOrder, activeColumns);

    return NextResponse.json({
      ok: true,
      message: "Atualizado na linha de produção!",
      stage: sanitized.production_stage,
      order: sanitized,
    });
  } catch (error: any) {
    return NextResponse.json(
      { ok: false, error: "Erro ao atualizar pedido na produção: " + (error?.message || "") },
      { status: 500 }
    );
  }
}
