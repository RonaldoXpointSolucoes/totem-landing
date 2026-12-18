import { NextResponse } from "next/server";
import { getProductionSessionFromCookies } from "@/lib/auth/session";
import {
  loadProductionUserPreferences,
  saveProductionUserPreferences,
} from "@/lib/production/productionConfig";

export async function GET() {
  const session = await getProductionSessionFromCookies();
  if (!session) {
    return NextResponse.json(
      { ok: false, error: "Autenticação do Chão de Fábrica necessária." },
      { status: 401 }
    );
  }

  const preferences = await loadProductionUserPreferences(session.userKey, {
    forceRefresh: true,
  });

  return NextResponse.json({
    ok: true,
    userKey: session.userKey,
    username: session.username,
    operatorLabel: session.operatorLabel,
    preferences,
  });
}

export async function PATCH(req: Request) {
  const session = await getProductionSessionFromCookies();
  if (!session) {
    return NextResponse.json(
      { ok: false, error: "Autenticação do Chão de Fábrica necessária." },
      { status: 401 }
    );
  }

  try {
    const body = await req.json();
    const patch: Record<string, any> = {};

    if (body?.collapsedColumns && typeof body.collapsedColumns === "object") {
      patch.collapsedColumns = body.collapsedColumns;
      if (body?.replaceCollapsedColumns === true) {
        patch.replaceCollapsedColumns = true;
      }
    } else if (typeof body?.columnKey === "string" && typeof body?.collapsed === "boolean") {
      patch.collapsedColumns = { [body.columnKey]: body.collapsed };
    }

    if (body?.theme === "light" || body?.theme === "dark") {
      patch.theme = body.theme;
    }
    if (typeof body?.compactMode === "boolean") {
      patch.compactMode = body.compactMode;
    }

    const preferences = await saveProductionUserPreferences(session.userKey, patch);

    return NextResponse.json({
      ok: true,
      userKey: session.userKey,
      preferences,
    });
  } catch (error: any) {
    return NextResponse.json(
      { ok: false, error: error?.message || "Erro ao salvar preferências do usuário." },
      { status: 400 }
    );
  }
}

export async function PUT(req: Request) {
  return PATCH(req);
}
