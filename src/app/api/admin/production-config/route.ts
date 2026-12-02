import { NextResponse } from "next/server";
import { verifyAdminAuthFromCookies, getAuthSession } from "@/lib/auth/session";
import {
  loadProductionWorkshopConfig,
  saveProductionWorkshopConfig,
} from "@/lib/production/productionConfig";
import { logEcosystemEvent } from "@/lib/logging/ecosystemLogger";

export async function GET() {
  const isAdmin = await verifyAdminAuthFromCookies();
  if (!isAdmin) {
    return NextResponse.json(
      { ok: false, error: "Acesso restrito a administradores." },
      { status: 401 }
    );
  }

  const config = await loadProductionWorkshopConfig({ forceRefresh: true });
  return NextResponse.json({
    ok: true,
    config: {
      ...config,
      productionPath: "/producao",
    },
  });
}

export async function POST(req: Request) {
  const isAdmin = await verifyAdminAuthFromCookies();
  if (!isAdmin) {
    return NextResponse.json(
      { ok: false, error: "Acesso restrito a administradores." },
      { status: 401 }
    );
  }

  try {
    const body = await req.json();
    const session = await getAuthSession();
    const actor = session?.name || session?.email || "Admin";

    const updated = await saveProductionWorkshopConfig(
      {
        pin: typeof body.pin === "string" ? body.pin : undefined,
        boardTitle: typeof body.boardTitle === "string" ? body.boardTitle : undefined,
      },
      actor
    );

    try {
      logEcosystemEvent({
        category: "orders",
        level: "info",
        action: "PIN Marcenaria Atualizado",
        target: "PWA /producao",
        details: `PIN/configuração da Marcenaria atualizada por ${actor}.`,
        actor,
      });
    } catch {}

    return NextResponse.json({
      ok: true,
      message: "PIN e configurações do PWA da Marcenaria salvos com sucesso!",
      config: {
        ...updated,
        productionPath: "/producao",
      },
    });
  } catch (error: any) {
    return NextResponse.json(
      { ok: false, error: error?.message || "Erro ao salvar configuração da Marcenaria." },
      { status: 400 }
    );
  }
}
