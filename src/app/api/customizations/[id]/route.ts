import { NextResponse } from "next/server";
import { getServerDatabases } from "@/lib/appwrite/server";
import { APPWRITE_CONFIG } from "@/lib/appwrite/config";
import { verifyAdminAuthFromCookies, verifyCustomizationToken } from "@/lib/auth/session";
import { Query } from "node-appwrite";

export async function GET(
  req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;
    const { searchParams } = new URL(req.url);
    const token = (searchParams.get("t") || searchParams.get("token") || "").trim();
    const isAdmin = await verifyAdminAuthFromCookies();

    if (!isAdmin && !token) {
      return NextResponse.json(
        { ok: false, error: "Link de acompanhamento inválido ou acesso não autorizado." },
        { status: 401 }
      );
    }

    const db = getServerDatabases();
    const dbId = APPWRITE_CONFIG.databaseId;
    const cols = APPWRITE_CONFIG.collections;

    let orderDoc;
    if (id.startsWith("CUST-") || id.startsWith("TOT-")) {
      const searchRes = await db.listDocuments(dbId, cols.orders, [
        Query.equal("order_number", id),
        Query.limit(1),
      ]);
      if (searchRes.total === 0) {
        return NextResponse.json(
          { ok: false, error: isAdmin ? "Solicitação não encontrada." : "Link de acompanhamento inválido." },
          { status: isAdmin ? 404 : 403 }
        );
      }
      orderDoc = searchRes.documents[0];
    } else {
      orderDoc = await db.getDocument(dbId, cols.orders, id);
    }

    if (!isAdmin) {
      const tokenValid =
        verifyCustomizationToken(orderDoc.$id, token) ||
        verifyCustomizationToken(id, token);
      if (!tokenValid) {
        return NextResponse.json(
          { ok: false, error: "Token de acompanhamento inválido ou expirado." },
          { status: 403 }
        );
      }
    }

    const itemsRes = await db.listDocuments(dbId, cols.orderItems, [
      Query.equal("order_id", orderDoc.$id),
      Query.limit(10),
    ]);

    let sheet = null;
    try {
      sheet = orderDoc.manufacturing_sheet_json ? JSON.parse(orderDoc.manufacturing_sheet_json) : null;
    } catch {
      sheet = null;
    }

    const safeOrder = isAdmin
      ? orderDoc
      : {
          $id: orderDoc.$id,
          $createdAt: orderDoc.$createdAt,
          order_number: orderDoc.order_number,
          status: orderDoc.status,
          subtotal_cents: orderDoc.subtotal_cents,
          total_cents: orderDoc.total_cents,
        };

    return NextResponse.json({
      ok: true,
      data: {
        order: safeOrder,
        items: itemsRes.documents,
        sheet,
      },
    });
  } catch (error: any) {
    return NextResponse.json(
      { ok: false, error: "Erro ao consultar orçamento: " + error?.message },
      { status: 500 }
    );
  }
}

/**
 * PATCH: Avaliação e Precificação Exclusiva pela Engenharia/Admin.
 */
export async function PATCH(
  req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const isAdmin = await verifyAdminAuthFromCookies();
  if (!isAdmin) {
    return NextResponse.json(
      { ok: false, error: "Apenas administradores autorizados podem aprovar ou ajustar orçamentos." },
      { status: 401 }
    );
  }

  try {
    const { id } = await params;
    const { feasibility, customAdjustmentCents, engineeringNotes } = await req.json();

    const db = getServerDatabases();
    const dbId = APPWRITE_CONFIG.databaseId;
    const cols = APPWRITE_CONFIG.collections;

    const orderDoc = await db.getDocument(dbId, cols.orders, id);

    let sheet: any = {};
    try {
      sheet = orderDoc.manufacturing_sheet_json ? JSON.parse(orderDoc.manufacturing_sheet_json) : {};
    } catch {
      sheet = {};
    }

    const adjustment = Math.max(0, Math.floor(Number(customAdjustmentCents) || 0));
    const newStatus = feasibility === "rejected" ? "custom_rejected" : "custom_approved";

    sheet.engineeringAnalysis = {
      analyzed: true,
      analyzedAt: new Date().toISOString(),
      feasibility: feasibility || "approved",
      customAdjustmentCents: adjustment,
      engineeringParecer: engineeringNotes || "Projeto especial aprovado para corte e usinagem na Router CNC.",
    };
    sheet.status = newStatus;

    const newTotalCents = (orderDoc.subtotal_cents || 0) + adjustment;

    const updated = await db.updateDocument(dbId, cols.orders, id, {
      status: newStatus,
      total_cents: newTotalCents,
      manufacturing_sheet_json: JSON.stringify(sheet),
    });

    return NextResponse.json({
      ok: true,
      message: `Orçamento de customização avaliado com sucesso. Status: "${newStatus}", Ajuste: R$ ${(adjustment / 100).toFixed(2)}`,
      data: updated,
    });
  } catch (error: any) {
    return NextResponse.json(
      { ok: false, error: "Erro ao atualizar orçamento especial: " + error?.message },
      { status: 500 }
    );
  }
}
