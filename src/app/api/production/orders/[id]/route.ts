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
import {
  ProductionStageKey,
  isValidProductionStage,
  validateProductionTransition,
  buildStatusUpdateForProductionStage,
} from "@/lib/production/productionStages";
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
      : {
          $id: localMatch!.id,
          order_number: localMatch!.orderNumber,
          status: localMatch!.status,
          customer_name: localMatch!.customer?.name,
          delivery_address: localMatch!.deliveryAddress,
          delivery_address_json: JSON.stringify(localMatch!.deliveryAddress || {}),
          shipping_method: localMatch!.shippingMethod || null,
          manufacturing_sheets: localMatch!.manufacturingSheets || [],
          $createdAt: localMatch!.createdAt,
          items: localMatch!.items || [],
          payment: localMatch!.payment || null,
        };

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

    let nextStatus = String(baseOrder.status || "paid");
    let nextStage: ProductionStageKey | undefined;

    if (body?.productionStage !== undefined) {
      if (!isValidProductionStage(body.productionStage)) {
        return NextResponse.json(
          { ok: false, error: "Coluna de produção inválida." },
          { status: 400 }
        );
      }

      const check = validateProductionTransition(baseOrder, body.productionStage);
      if (!check.ok) {
        return NextResponse.json({ ok: false, error: check.error }, { status: check.statusCode });
      }

      const statusResult = buildStatusUpdateForProductionStage(baseOrder, body.productionStage);
      nextStatus = statusResult.nextStatus;
      nextStage = statusResult.nextProductionStage;
    }

    const operatorName = String(body?.operatorName || session.operatorLabel || "Marcenaria CNC").trim();
    const existingAddr = safeParseJson(
      baseOrder.delivery_address || baseOrder.delivery_address_json
    );

    const mergedAddr = mergeProductionExecutionPatch(existingAddr, {
      productionStage: nextStage,
      trelloCard:
        body?.trelloCard && typeof body.trelloCard === "object" ? body.trelloCard : undefined,
      executionOrderPatch:
        body?.executionOrderPatch && typeof body.executionOrderPatch === "object"
          ? body.executionOrderPatch
          : undefined,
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

    const sanitized = sanitizeOrderForProduction(updatedMergedOrder);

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
