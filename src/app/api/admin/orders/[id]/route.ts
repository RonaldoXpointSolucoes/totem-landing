import { NextResponse } from "next/server";
import {
  updateOrderStatusAdmin,
  updateOrderAdmin,
  deleteOrderAdmin,
  getOrderWithDetails,
} from "@/lib/appwrite/server";
import { verifyAdminAuthFromCookies } from "@/lib/auth/session";
import {
  updateLocalOrderStatus,
  updateLocalOrderAdmin,
  deleteLocalOrder,
  findOrderByNumber,
} from "@/lib/orders/orderStore";
import { handleOrderDeletedForCustomers } from "@/lib/customers/customerStore";
import { logEcosystemEvent } from "@/lib/logging/ecosystemLogger";

async function verifyAuth(): Promise<boolean> {
  return verifyAdminAuthFromCookies();
}

export async function PATCH(
  req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const isAuth = await verifyAuth();
  if (!isAuth) {
    return NextResponse.json({ ok: false, error: "Acesso não autorizado." }, { status: 401 });
  }

  try {
    const { id } = await params;
    const body = await req.json();

    const validStatuses = [
      "awaiting_custom_analysis",
      "custom_approved",
      "custom_rejected",
      "awaiting_payment",
      "paid",
      "in_production",
      "ready",
      "shipped",
      "delivered",
      "cancelled",
    ];

    if (body.status && !validStatuses.includes(body.status)) {
      return NextResponse.json(
        { ok: false, error: `Status inválido. Permitidos: ${validStatuses.join(", ")}` },
        { status: 400 }
      );
    }

    // Caso seja apenas mudança rápida de status
    const isStatusOnly =
      Object.keys(body).length === 1 && typeof body.status === "string";

    let updated: any = null;
    if (isStatusOnly) {
      try {
        updated = await updateOrderStatusAdmin(id, body.status);
      } catch {
        // Se for apenas local
      }
      updateLocalOrderStatus(id, body.status);
    } else {
      try {
        updated = await updateOrderAdmin(id, {
          status: body.status,
          customer_name: body.customer_name,
          customer_document: body.customer_document,
          customer_email: body.customer_email,
          customer_whatsapp: body.customer_whatsapp,
          subtotal_cents: body.subtotal_cents,
          shipping_cents: body.shipping_cents,
          total_cents: body.total_cents,
          delivery_address_json: body.delivery_address_json,
          manufacturing_sheet_json: body.manufacturing_sheet_json,
          items: body.items,
          payment_method: body.payment_method,
        });
      } catch (err) {
        console.warn("Aviso ao atualizar no Appwrite (pode ser pedido local):", err);
      }

      const orderNumber = body.order_number || updated?.order_number || id;
      let parsedAddr: any = undefined;
      let parsedSheets: any = undefined;
      try {
        if (body.delivery_address_json) parsedAddr = JSON.parse(body.delivery_address_json);
      } catch {}
      try {
        if (body.manufacturing_sheet_json) parsedSheets = JSON.parse(body.manufacturing_sheet_json);
      } catch {}

      updateLocalOrderAdmin(orderNumber, {
        ...(body.status ? { status: body.status } : {}),
        ...(body.subtotal_cents !== undefined ? { subtotalCents: body.subtotal_cents } : {}),
        ...(body.shipping_cents !== undefined ? { shippingCents: body.shipping_cents } : {}),
        ...(body.total_cents !== undefined ? { totalCents: body.total_cents } : {}),
        ...(parsedAddr ? { deliveryAddress: parsedAddr } : {}),
        ...(parsedAddr?.shippingMethod ? { shippingMethod: parsedAddr.shippingMethod } : {}),
        ...(parsedSheets ? { manufacturingSheets: parsedSheets } : {}),
      });
    }

    // Sincroniza status do voucher, telemetria da fila CNC e conversão de venda em ads_leads_carts (se pago)
    if (body.status) {
      try {
        const { stampOrderStageTelemetryInAppwrite } = await import(
          "@/lib/production/productionTelemetryServer"
        );
        await stampOrderStageTelemetryInAppwrite({
          orderIdOrNumber: id,
          targetStatus: body.status,
          actor: "Admin (Painel Escritório)",
        });
      } catch {}
      try {
        const orderNumber = (updated as any)?.order_number || body.order_number || id;
        const { syncOrderStatusToVoucherUsage } = await import("@/lib/vouchers/voucherStore");
        await syncOrderStatusToVoucherUsage(orderNumber, body.status);
        await syncOrderStatusToVoucherUsage(id, body.status);

        if (["paid", "in_production", "ready", "shipped", "delivered"].includes(body.status)) {
          const { adsLeadsCartsStore } = await import("@/lib/analytics/adsLeadsCartsStore");
          let parsedAddrForSync: any = {};
          try {
            const rawAddr = (updated as any)?.delivery_address_json || body.delivery_address_json;
            if (rawAddr) parsedAddrForSync = typeof rawAddr === "string" ? JSON.parse(rawAddr) : rawAddr;
          } catch {}
          await adsLeadsCartsStore.syncOrderPaymentApproved({
            orderNumber,
            customerDocument: (updated as any)?.customer_document || body.customer_document,
            customerEmail: (updated as any)?.customer_email || body.customer_email,
            customerWhatsapp: (updated as any)?.customer_whatsapp || body.customer_whatsapp,
            customerCep: parsedAddrForSync?.cep,
            totalCents: Number((updated as any)?.total_cents || body.total_cents || 0),
          });

          if (body.status === "paid") {
            const { sendCustomerOrderConfirmedWhatsApp } = await import(
              "@/lib/notifications/whatsappNotifier"
            );
            await sendCustomerOrderConfirmedWhatsApp({
              orderIdOrNumber: id,
              actor: "Admin (Confirmação de Pagamento no Painel)",
            });
          }

          try {
            const { ensureOdooTaskForOrder, syncOrderChangesToOdoo } = await import(
              "@/lib/odoo/odooSyncService"
            );
            const ensured = await ensureOdooTaskForOrder({
              orderIdOrNumber: id,
              actor: "Admin (Painel Escritório)",
            });
            if (ensured.odooTaskId) {
              const targetStageFromStatus =
                body.status === "in_production"
                  ? "in_production"
                  : body.status === "ready"
                  ? "ready_collection"
                  : body.status === "shipped" || body.status === "delivered"
                  ? "dispatched"
                  : undefined;
              const detAfter = await getOrderWithDetails(id).catch(() => null);
              if (detAfter?.order && (targetStageFromStatus || parsedAddrForSync?.executionOrder?.productionStage)) {
                await syncOrderChangesToOdoo({
                  order: detAfter.order,
                  targetStageKey:
                    parsedAddrForSync?.executionOrder?.productionStage || targetStageFromStatus,
                  actor: "Admin (Painel Escritório)",
                });
              }
            }
          } catch {}
        }
      } catch (syncErr) {
        console.warn("Aviso ao sincronizar status de voucher/ads:", syncErr);
      }
    }

    try {
      const orderNumber = (updated as any)?.order_number || body.order_number || id;
      logEcosystemEvent({
        category: "orders",
        level: "info",
        action: isStatusOnly ? "Status Alterado" : "Pedido Atualizado",
        target: `Pedido #${orderNumber}`,
        details: isStatusOnly
          ? `Status do pedido #${orderNumber} atualizado para "${body.status}" no painel administrativo.`
          : `Dados cadastrais e ficha técnica do pedido #${orderNumber} atualizados no painel.`,
        actor: "Admin",
        metadata: {
          orderId: id,
          orderNumber,
          status: body.status,
          isStatusOnly,
          updatedFields: Object.keys(body),
        },
      });
    } catch {}

    return NextResponse.json({
      ok: true,
      message: isStatusOnly
        ? `Status do pedido atualizado para "${body.status}".`
        : "Pedido atualizado com sucesso!",
      data: updated,
    });
  } catch (error: any) {
    return NextResponse.json(
      { ok: false, error: "Erro ao atualizar pedido: " + error?.message },
      { status: 500 }
    );
  }
}

export async function DELETE(
  req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const isAuth = await verifyAuth();
  if (!isAuth) {
    return NextResponse.json({ ok: false, error: "Acesso não autorizado." }, { status: 401 });
  }

  try {
    const { id } = await params;
    let orderNumber: string | undefined;

    try {
      const existing = await getOrderWithDetails(id);
      if (existing?.order?.order_number) {
        orderNumber = existing.order.order_number;
      }
    } catch {}

    if (!orderNumber) {
      const localExisting = findOrderByNumber(id);
      if (localExisting?.orderNumber) {
        orderNumber = localExisting.orderNumber;
      }
    }

    try {
      await deleteOrderAdmin(id);
    } catch (appwriteErr) {
      console.warn("Aviso ao excluir pedido no Appwrite:", appwriteErr);
    }

    deleteLocalOrder(id, orderNumber);
    handleOrderDeletedForCustomers(orderNumber || id, id);

    try {
      logEcosystemEvent({
        category: "orders",
        level: "warn",
        action: "Pedido Excluído",
        target: `Pedido #${orderNumber || id}`,
        details: `Pedido #${orderNumber || id} removido permanentemente do painel administrativo.`,
        actor: "Admin",
        metadata: { orderId: id, orderNumber },
      });
    } catch {}

    return NextResponse.json({
      ok: true,
      message: "Pedido excluído permanentemente com sucesso.",
    });
  } catch (error: any) {
    return NextResponse.json(
      { ok: false, error: "Erro ao excluir pedido: " + error?.message },
      { status: 500 }
    );
  }
}
