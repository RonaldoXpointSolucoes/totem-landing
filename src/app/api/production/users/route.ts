import { NextResponse } from "next/server";
import { getProductionSessionFromCookies } from "@/lib/auth/session";
import {
  hashWorkshopUserPin,
  loadProductionWorkshopConfig,
  saveProductionWorkshopUsers,
} from "@/lib/production/productionConfig";
import {
  buildWorkshopUserFromInput,
  normalizeWorkshopUsername,
  normalizeWorkshopUsers,
  toPublicWorkshopUser,
} from "@/lib/production/productionUsers";
import { createProductionAuditEntry } from "@/lib/production/productionAudit";
import { appendProductionAuditLogs } from "@/lib/production/productionAuditServer";

export async function GET() {
  const session = await getProductionSessionFromCookies();
  if (!session) {
    return NextResponse.json(
      { ok: false, error: "Autenticação do Chão de Fábrica necessária." },
      { status: 401 }
    );
  }

  const config = await loadProductionWorkshopConfig({ forceRefresh: true });
  const users = normalizeWorkshopUsers(config.workshopUsers).map(toPublicWorkshopUser);

  return NextResponse.json({
    ok: true,
    currentUserKey: session.userKey,
    currentUserId: session.userId,
    currentUsername: session.username,
    currentOperatorLabel: session.operatorLabel,
    users,
  });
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
    const displayName = String(body?.displayName || "").trim();
    const usernameInput = String(body?.username || displayName).trim();
    const username = normalizeWorkshopUsername(usernameInput);

    if (!displayName || !username) {
      return NextResponse.json(
        { ok: false, error: "Informe o nome e o usuário de login." },
        { status: 400 }
      );
    }

    const config = await loadProductionWorkshopConfig({ forceRefresh: true });
    const currentUsers = normalizeWorkshopUsers(config.workshopUsers);
    if (currentUsers.some((u) => u.username === username)) {
      return NextResponse.json(
        { ok: false, error: `Já existe um login "${username}". Escolha outro nome de usuário.` },
        { status: 409 }
      );
    }

    const rawPin = String(body?.pin || "").trim();
    const pinHash = rawPin ? hashWorkshopUserPin(rawPin) : undefined;

    const newUser = buildWorkshopUserFromInput({
      id: `u_${username}_${Date.now().toString(36).slice(-4)}`,
      username,
      displayName,
      role: String(body?.role || "Operador / Marcenaria"),
      avatarColor: body?.avatarColor,
      pinHash,
      active: true,
    });

    const nextUsers = [...currentUsers, newUser];
    const saved = await saveProductionWorkshopUsers(
      nextUsers,
      session.operatorLabel || "Marcenaria"
    );

    try {
      await appendProductionAuditLogs([
        createProductionAuditEntry({
          actor: session.operatorLabel || "Marcenaria",
          scope: "board",
          action: `Novo Login Criado: ${newUser.displayName}`,
          details: `Usuário "${newUser.username}" (${newUser.role}) criado${
            newUser.hasCustomPin ? " com senha/PIN individual" : " usando PIN da oficina"
          }.`,
        }),
      ]);
    } catch {}

    return NextResponse.json({
      ok: true,
      user: toPublicWorkshopUser(newUser),
      users: saved.workshopUsers.map(toPublicWorkshopUser),
    });
  } catch (error: any) {
    return NextResponse.json(
      { ok: false, error: error?.message || "Erro ao criar usuário de acesso." },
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
    const targetId = String(body?.id || "").trim();
    const targetUsername = normalizeWorkshopUsername(body?.username || "");

    const config = await loadProductionWorkshopConfig({ forceRefresh: true });
    const currentUsers = normalizeWorkshopUsers(config.workshopUsers);
    const idx = currentUsers.findIndex(
      (u) => (targetId && u.id === targetId) || (targetUsername && u.username === targetUsername)
    );

    if (idx < 0) {
      return NextResponse.json({ ok: false, error: "Login não encontrado." }, { status: 404 });
    }

    const existing = currentUsers[idx];
    let nextPinHash = existing.pinHash;
    if (body?.clearPersonalPin === true) {
      nextPinHash = undefined;
    } else if (typeof body?.newPin === "string" && body.newPin.trim()) {
      nextPinHash = hashWorkshopUserPin(body.newPin.trim());
    }

    const updated = buildWorkshopUserFromInput({
      ...existing,
      displayName:
        typeof body?.displayName === "string" && body.displayName.trim()
          ? body.displayName.trim()
          : existing.displayName,
      role:
        typeof body?.role === "string" && body.role.trim()
          ? body.role.trim()
          : existing.role,
      avatarColor: body?.avatarColor || existing.avatarColor,
      active: typeof body?.active === "boolean" ? body.active : existing.active,
      pinHash: nextPinHash,
    });

    const nextUsers = [...currentUsers];
    nextUsers[idx] = updated;
    const saved = await saveProductionWorkshopUsers(
      nextUsers,
      session.operatorLabel || "Marcenaria"
    );

    return NextResponse.json({
      ok: true,
      user: toPublicWorkshopUser(updated),
      users: saved.workshopUsers.map(toPublicWorkshopUser),
    });
  } catch (error: any) {
    return NextResponse.json(
      { ok: false, error: error?.message || "Erro ao atualizar usuário." },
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
    const targetId = String(body?.id || "").trim();
    const config = await loadProductionWorkshopConfig({ forceRefresh: true });
    const currentUsers = normalizeWorkshopUsers(config.workshopUsers);
    const target = currentUsers.find((u) => u.id === targetId);

    if (!target) {
      return NextResponse.json({ ok: false, error: "Login não encontrado." }, { status: 404 });
    }
    if (target.username === "bancada" || currentUsers.length <= 1) {
      return NextResponse.json(
        { ok: false, error: "O acesso padrão Bancada Geral não pode ser excluído." },
        { status: 400 }
      );
    }

    const nextUsers = currentUsers.filter((u) => u.id !== targetId);
    const saved = await saveProductionWorkshopUsers(
      nextUsers,
      session.operatorLabel || "Marcenaria"
    );

    return NextResponse.json({
      ok: true,
      users: saved.workshopUsers.map(toPublicWorkshopUser),
    });
  } catch (error: any) {
    return NextResponse.json(
      { ok: false, error: error?.message || "Erro ao remover login." },
      { status: 400 }
    );
  }
}
