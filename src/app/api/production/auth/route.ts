import { NextResponse } from "next/server";
import {
  clearProductionSession,
  getAuthSession,
  getProductionSessionFromCookies,
  setProductionSession,
} from "@/lib/auth/session";
import {
  authenticateProductionWorkshopLogin,
  loadProductionUserPreferences,
  loadProductionWorkshopConfig,
} from "@/lib/production/productionConfig";
import {
  normalizeWorkshopUsers,
  resolveProductionUserKey,
  toPublicWorkshopUser,
} from "@/lib/production/productionUsers";

export async function GET() {
  const [session, adminSession, config] = await Promise.all([
    getProductionSessionFromCookies(),
    getAuthSession().catch(() => null),
    loadProductionWorkshopConfig().catch(() => null),
  ]);

  const publicUsers = normalizeWorkshopUsers(config?.workshopUsers)
    .filter((u) => u.active !== false)
    .map(toPublicWorkshopUser);

  const canEnterAsAdmin = Boolean(adminSession && adminSession.role === "admin");

  if (!session) {
    return NextResponse.json({
      ok: false,
      authenticated: false,
      canEnterAsAdmin,
      adminDisplayName: canEnterAsAdmin ? adminSession?.name || "Admin Escritório" : null,
      profiles: publicUsers,
    });
  }

  const userPreferences = await loadProductionUserPreferences(session.userKey, {
    forceRefresh: true,
  }).catch(() => ({
    collapsedColumns: {},
    updatedAt: new Date(0).toISOString(),
  }));

  return NextResponse.json({
    ok: true,
    authenticated: true,
    role: session.role,
    userKey: session.userKey,
    userId: session.userId,
    username: session.username,
    operatorLabel: session.operatorLabel,
    canEnterAsAdmin,
    adminDisplayName: canEnterAsAdmin ? adminSession?.name || "Admin Escritório" : null,
    boardTitle: config?.boardTitle || "Linha de Produção — Marcenaria CNC",
    userPreferences,
    profiles: publicUsers,
  });
}

export async function POST(req: Request) {
  try {
    const body = await req.json();

    // Modo especial para voltar do modo operador para conta Admin já autenticada no navegador
    if (body?.mode === "admin") {
      const adminSession = await getAuthSession();
      if (!adminSession || adminSession.role !== "admin") {
        return NextResponse.json(
          { ok: false, error: "Sessão administrativa não encontrada neste navegador." },
          { status: 401 }
        );
      }
      await clearProductionSession({ setManualGate: false });
      const operatorLabel = adminSession.name || "Admin Escritório";
      const userKey = resolveProductionUserKey({
        role: "admin",
        username: adminSession.email,
        operatorLabel,
      });
      const [config, userPreferences] = await Promise.all([
        loadProductionWorkshopConfig().catch(() => null),
        loadProductionUserPreferences(userKey, { forceRefresh: true }),
      ]);
      const publicUsers = normalizeWorkshopUsers(config?.workshopUsers)
        .filter((u) => u.active !== false)
        .map(toPublicWorkshopUser);

      return NextResponse.json({
        ok: true,
        authenticated: true,
        role: "admin",
        userKey,
        userId: adminSession.userId || "admin",
        username: adminSession.email || "admin",
        operatorLabel,
        boardTitle: config?.boardTitle || "Linha de Produção — Marcenaria CNC",
        userPreferences,
        profiles: publicUsers,
      });
    }

    const candidatePin = String(body?.pin || "").trim();
    const candidateUsername = String(body?.username || "").trim();
    const customOpLabel = String(body?.operatorLabel || "").trim().slice(0, 60);

    const authResult = await authenticateProductionWorkshopLogin({
      username: candidateUsername,
      pin: candidatePin,
      operatorLabel: customOpLabel,
    });

    if (!authResult.ok || !authResult.user) {
      return NextResponse.json(
        { ok: false, error: authResult.error || "Credenciais inválidas." },
        { status: authResult.status || 401 }
      );
    }

    const user = authResult.user;
    const effectiveOperatorLabel =
      candidateUsername || !customOpLabel ? user.displayName : customOpLabel;

    await setProductionSession(effectiveOperatorLabel, {
      userId: user.id,
      username: user.username,
    });

    const userKey = resolveProductionUserKey({
      role: "production",
      userId: user.id,
      username: user.username,
      operatorLabel: effectiveOperatorLabel,
    });

    const [config, userPreferences] = await Promise.all([
      loadProductionWorkshopConfig().catch(() => null),
      loadProductionUserPreferences(userKey, { forceRefresh: true }),
    ]);
    const publicUsers = normalizeWorkshopUsers(config?.workshopUsers)
      .filter((u) => u.active !== false)
      .map(toPublicWorkshopUser);

    return NextResponse.json({
      ok: true,
      authenticated: true,
      role: "production",
      userKey,
      userId: user.id,
      username: user.username,
      operatorLabel: effectiveOperatorLabel,
      boardTitle: config?.boardTitle || "Linha de Produção — Marcenaria CNC",
      userPreferences,
      profiles: publicUsers,
    });
  } catch (error: any) {
    return NextResponse.json(
      { ok: false, error: error?.message || "Erro ao autenticar na Marcenaria." },
      { status: 500 }
    );
  }
}

export async function DELETE() {
  await clearProductionSession({ setManualGate: true });
  return NextResponse.json({ ok: true, message: "Sessão da Marcenaria encerrada." });
}
