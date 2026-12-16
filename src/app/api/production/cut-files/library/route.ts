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
  loadConsolidatedOrders,
  normalizeLocalOrderToConsolidated,
} from "@/lib/orders/loadConsolidatedOrders";
import { loadProductionWorkshopConfig } from "@/lib/production/productionConfig";
import {
  mergeProductionExecutionPatch,
  sanitizeOrderForProduction,
} from "@/lib/production/sanitizeOrderForProduction";
import {
  appendCardAuditEntriesToExec,
  createProductionAuditEntry,
} from "@/lib/production/productionAudit";
import { appendProductionAuditLogs } from "@/lib/production/productionAuditServer";
import { publishProductionRealtimeEvent } from "@/lib/production/productionRealtimeHub";
import {
  buildOrderAttachmentFromLibraryItem,
  deleteCutFileLibraryItem,
  ensureCutFileLibraryBackfilledFromOrders,
  loadCutFileLibrary,
  syncOrderCutFilesIntoLibrary,
  updateCutFileLibraryItemMetadata,
} from "@/lib/production/cutFileLibraryServer";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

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

export async function GET() {
  const session = await getProductionSessionFromCookies();
  if (!session) {
    return NextResponse.json(
      { ok: false, error: "Autenticação da Marcenaria necessária." },
      { status: 401 }
    );
  }

  try {
    const { allConsolidated } = await loadConsolidatedOrders();
    const items = await ensureCutFileLibraryBackfilledFromOrders(allConsolidated);
    return NextResponse.json({
      ok: true,
      total: items.length,
      items,
    });
  } catch (error: any) {
    return NextResponse.json(
      { ok: false, error: "Erro ao carregar coleção de cortes: " + (error?.message || "") },
      { status: 500 }
    );
  }
}

export async function POST(req: Request) {
  const session = await getProductionSessionFromCookies();
  if (!session) {
    return NextResponse.json(
      { ok: false, error: "Autenticação da Marcenaria necessária." },
      { status: 401 }
    );
  }

  try {
    const body = await req.json();
    const action = String(body?.action || "attach_to_order").trim();
    const actor = String(session.operatorLabel || session.username || "Marcenaria CNC").slice(0, 64);

    if (action === "attach_to_order") {
      const libraryItemId = String(body?.libraryItemId || "").trim();
      const orderId = String(body?.orderId || "").trim();
      if (!libraryItemId || !orderId) {
        return NextResponse.json(
          { ok: false, error: "Informe libraryItemId e orderId para vincular o arquivo." },
          { status: 400 }
        );
      }

      const items = await loadCutFileLibrary({ forceRefresh: true });
      const libItem = items.find((it) => it.id === libraryItemId);
      if (!libItem) {
        return NextResponse.json(
          { ok: false, error: "Arquivo de corte não encontrado na coleção." },
          { status: 404 }
        );
      }

      const appwriteRes = await getOrderWithDetails(orderId).catch(() => null);
      const localMatch =
        getAllLocalOrders().find((lo) => lo.id === orderId || lo.orderNumber === orderId) || null;

      if (!appwriteRes && !localMatch) {
        return NextResponse.json(
          { ok: false, error: "Pedido de destino não encontrado." },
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

      const existingAddr = safeParseJson(
        baseOrder.delivery_address || baseOrder.delivery_address_json
      );
      const prevCuts: any[] = Array.isArray(existingAddr?.executionOrder?.cutFiles)
        ? existingAddr.executionOrder.cutFiles
        : [];

      const alreadyLinked = prevCuts.some(
        (cf) =>
          cf?.libraryItemId === libItem.id ||
          (libItem.sha256 && cf?.sha256 === libItem.sha256) ||
          (libItem.storageFileId && cf?.storageFileId === libItem.storageFileId)
      );

      const newCutAtt = buildOrderAttachmentFromLibraryItem(libItem, actor);
      const nextCuts = alreadyLinked ? prevCuts : [newCutAtt, ...prevCuts];

      const auditEntry = createProductionAuditEntry({
        actor,
        scope: "cut_file",
        orderId: String(baseOrder.$id || orderId),
        orderNumber: String(baseOrder.order_number || orderId),
        customerName: String(baseOrder.customer_name || "Cliente"),
        action: "Corte Vinculado da Coleção",
        details: `Reaproveitou o arquivo "${libItem.fileName}" da coleção CNC${
          libItem.originCustomerName ? ` (origem: ${libItem.originCustomerName})` : ""
        }.`,
        changes: [
          {
            field: "cutFiles",
            label: "Arquivo da Coleção",
            from: prevCuts.length > 0 ? `${prevCuts.length} arq.` : "Nenhum",
            to: libItem.fileName,
          },
        ],
      });

      const mergedAddr = mergeProductionExecutionPatch(existingAddr, {
        executionOrderPatch: {
          cutFiles: nextCuts,
          localDataProtected: true,
          productionUpdatedAt: new Date().toISOString(),
          auditLog: appendCardAuditEntriesToExec(existingAddr?.executionOrder, [auditEntry]),
        },
        operatorName: actor,
      });

      const serialized = JSON.stringify(mergedAddr);
      if (appwriteRes?.order?.$id) {
        await updateOrderAdmin(appwriteRes.order.$id, {
          delivery_address_json: serialized,
        });
      }
      updateLocalOrderAdmin(String(baseOrder.order_number || orderId), {
        deliveryAddress: mergedAddr as any,
      });

      const updatedMergedOrder = {
        ...baseOrder,
        delivery_address: mergedAddr,
        delivery_address_json: serialized,
      };

      await syncOrderCutFilesIntoLibrary(updatedMergedOrder, actor);
      await appendProductionAuditLogs([auditEntry]).catch(() => {});

      const workshopConfig = await loadProductionWorkshopConfig().catch(() => null);
      const sanitized = sanitizeOrderForProduction(
        updatedMergedOrder,
        workshopConfig?.columns
      );
      const updatedLibrary = await loadCutFileLibrary({ forceRefresh: true });

      publishProductionRealtimeEvent({
        type: "order_updated",
        actor,
        actorUserKey: session.userKey,
        orderId: sanitized.$id,
        orderNumber: sanitized.order_number,
        summary: `${actor} vinculou o corte "${libItem.fileName}" em "${sanitized.customer_name}"`,
      });

      return NextResponse.json({
        ok: true,
        order: sanitized,
        cutFileLibrary: updatedLibrary,
        message: `Arquivo "${libItem.fileName}" vinculado ao card!`,
      });
    }

    return NextResponse.json({ ok: false, error: "Ação inválida." }, { status: 400 });
  } catch (error: any) {
    return NextResponse.json(
      { ok: false, error: "Erro ao processar ação na coleção: " + (error?.message || "") },
      { status: 500 }
    );
  }
}

export async function PATCH(req: Request) {
  const session = await getProductionSessionFromCookies();
  if (!session) {
    return NextResponse.json(
      { ok: false, error: "Autenticação da Marcenaria necessária." },
      { status: 401 }
    );
  }

  try {
    const body = await req.json();
    const id = String(body?.id || "").trim();
    if (!id) {
      return NextResponse.json({ ok: false, error: "ID do arquivo obrigatório." }, { status: 400 });
    }

    const actor = String(session.operatorLabel || session.username || "Marcenaria CNC").slice(0, 64);
    const updated = await updateCutFileLibraryItemMetadata(id, body?.patch || body, actor);
    if (!updated) {
      return NextResponse.json(
        { ok: false, error: "Arquivo não encontrado na coleção." },
        { status: 404 }
      );
    }

    const items = await loadCutFileLibrary({ forceRefresh: true });
    publishProductionRealtimeEvent({
      type: "order_updated",
      actor,
      actorUserKey: session.userKey,
      summary: `${actor} atualizou metadados do corte "${updated.fileName}" na coleção`,
    });

    return NextResponse.json({
      ok: true,
      item: updated,
      items,
    });
  } catch (error: any) {
    return NextResponse.json(
      { ok: false, error: "Erro ao atualizar arquivo da coleção: " + (error?.message || "") },
      { status: 500 }
    );
  }
}

export async function DELETE(req: Request) {
  const session = await getProductionSessionFromCookies();
  if (!session) {
    return NextResponse.json(
      { ok: false, error: "Autenticação da Marcenaria necessária." },
      { status: 401 }
    );
  }

  try {
    const { searchParams } = new URL(req.url);
    const id = String(searchParams.get("id") || "").trim();
    if (!id) {
      return NextResponse.json({ ok: false, error: "ID do arquivo obrigatório." }, { status: 400 });
    }

    const actor = String(session.operatorLabel || session.username || "Marcenaria CNC").slice(0, 64);
    const removed = await deleteCutFileLibraryItem(id, actor);
    if (!removed) {
      return NextResponse.json(
        { ok: false, error: "Arquivo não encontrado na coleção." },
        { status: 404 }
      );
    }

    const items = await loadCutFileLibrary({ forceRefresh: true });
    publishProductionRealtimeEvent({
      type: "order_updated",
      actor,
      actorUserKey: session.userKey,
      summary: `${actor} removeu um arquivo da coleção de cortes CNC`,
    });

    return NextResponse.json({
      ok: true,
      items,
    });
  } catch (error: any) {
    return NextResponse.json(
      { ok: false, error: "Erro ao excluir da coleção: " + (error?.message || "") },
      { status: 500 }
    );
  }
}
