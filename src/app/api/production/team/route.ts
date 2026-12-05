import { NextResponse } from "next/server";
import { getProductionSessionFromCookies } from "@/lib/auth/session";
import {
  loadProductionWorkshopConfig,
  saveProductionTeamMembers,
} from "@/lib/production/productionConfig";
import {
  buildTeamMemberFromInput,
  normalizeProductionTeamMembers,
} from "@/lib/production/productionTeam";
import { logEcosystemEvent } from "@/lib/logging/ecosystemLogger";

export async function GET() {
  const session = await getProductionSessionFromCookies();
  if (!session) {
    return NextResponse.json(
      { ok: false, error: "Autenticação do Chão de Fábrica necessária." },
      { status: 401 }
    );
  }

  const config = await loadProductionWorkshopConfig({ forceRefresh: true });
  return NextResponse.json({
    ok: true,
    teamMembers: config.teamMembers || [],
  });
}

export async function PUT(req: Request) {
  const session = await getProductionSessionFromCookies();
  if (!session) {
    return NextResponse.json(
      { ok: false, error: "Autenticação do Chão de Fábrica necessária." },
      { status: 401 }
    );
  }

  try {
    const body = await req.json();
    const normalized = normalizeProductionTeamMembers(body?.teamMembers || []);
    const saved = await saveProductionTeamMembers(
      normalized,
      session.operatorLabel || "Marcenaria / Gestão"
    );

    try {
      logEcosystemEvent({
        category: "orders",
        level: "info",
        action: "Equipe de Produção Atualizada",
        target: "PWA /producao",
        details: `Equipe atualizada com ${saved.teamMembers.length} membro(s) por ${session.operatorLabel}.`,
        actor: session.operatorLabel || "Marcenaria",
      });
    } catch {}

    return NextResponse.json({
      ok: true,
      teamMembers: saved.teamMembers,
    });
  } catch (error: any) {
    return NextResponse.json(
      { ok: false, error: error?.message || "Erro ao salvar membros da equipe." },
      { status: 400 }
    );
  }
}

export async function POST(req: Request) {
  const session = await getProductionSessionFromCookies();
  if (!session) {
    return NextResponse.json(
      { ok: false, error: "Autenticação do Chão de Fábrica necessária." },
      { status: 401 }
    );
  }

  try {
    const body = await req.json();
    const name = String(body?.name || "").trim();
    if (!name) {
      return NextResponse.json(
        { ok: false, error: "Informe o nome do membro do time." },
        { status: 400 }
      );
    }

    const config = await loadProductionWorkshopConfig({ forceRefresh: true });
    const current = normalizeProductionTeamMembers(config.teamMembers);
    const member = buildTeamMemberFromInput({
      ...body,
      name,
    });

    // Evita colisão de id
    let uniqueId = member.id;
    let i = 2;
    while (current.some((m) => m.id === uniqueId)) {
      uniqueId = `${member.id.slice(0, 28)}_${i++}`;
    }
    const created = { ...member, id: uniqueId };
    const saved = await saveProductionTeamMembers(
      [...current, created],
      session.operatorLabel || "Marcenaria / Gestão"
    );

    return NextResponse.json({
      ok: true,
      member: created,
      teamMembers: saved.teamMembers,
    });
  } catch (error: any) {
    return NextResponse.json(
      { ok: false, error: error?.message || "Erro ao cadastrar membro." },
      { status: 400 }
    );
  }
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
    const id = String(body?.id || "").trim();
    if (!id) {
      return NextResponse.json({ ok: false, error: "ID do membro obrigatório." }, { status: 400 });
    }

    const config = await loadProductionWorkshopConfig({ forceRefresh: true });
    const current = normalizeProductionTeamMembers(config.teamMembers);
    const idx = current.findIndex((m) => m.id === id);
    if (idx < 0) {
      return NextResponse.json({ ok: false, error: "Membro não encontrado." }, { status: 404 });
    }

    const updatedMember = buildTeamMemberFromInput({
      ...current[idx],
      ...body,
      id: current[idx].id,
      createdAt: current[idx].createdAt,
      name: String(body?.name ?? current[idx].name),
    });

    const next = [...current];
    next[idx] = updatedMember;

    const saved = await saveProductionTeamMembers(
      next,
      session.operatorLabel || "Marcenaria / Gestão"
    );

    return NextResponse.json({
      ok: true,
      member: updatedMember,
      teamMembers: saved.teamMembers,
    });
  } catch (error: any) {
    return NextResponse.json(
      { ok: false, error: error?.message || "Erro ao atualizar membro." },
      { status: 400 }
    );
  }
}

export async function DELETE(req: Request) {
  const session = await getProductionSessionFromCookies();
  if (!session) {
    return NextResponse.json(
      { ok: false, error: "Autenticação do Chão de Fábrica necessária." },
      { status: 401 }
    );
  }

  try {
    const body = await req.json();
    const id = String(body?.id || "").trim();
    const config = await loadProductionWorkshopConfig({ forceRefresh: true });
    const current = normalizeProductionTeamMembers(config.teamMembers);
    const next = current.filter((m) => m.id !== id);
    const saved = await saveProductionTeamMembers(
      next,
      session.operatorLabel || "Marcenaria / Gestão"
    );

    return NextResponse.json({
      ok: true,
      teamMembers: saved.teamMembers,
    });
  } catch (error: any) {
    return NextResponse.json(
      { ok: false, error: error?.message || "Erro ao remover membro." },
      { status: 400 }
    );
  }
}
