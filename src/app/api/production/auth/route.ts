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
  const canEnterWithGoogle = Boolean(
    adminSession &&
      (adminSession.role === "admin" || adminSession.role === "production")
  );

  if (!session) {
    return NextResponse.json({
      ok: false,
      authenticated: false,
      canEnterAsAdmin,
      canEnterWithGoogle,
      adminDisplayName: canEnterWithGoogle ? adminSession?.name || adminSession?.email || "Conta Google" : null,
      googleRole: canEnterWithGoogle ? adminSession?.role : null,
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
    canEnterWithGoogle,
    adminDisplayName: canEnterWithGoogle ? adminSession?.name || adminSession?.email || "Conta Google" : null,
    googleRole: canEnterWithGoogle ? adminSession?.role : null,
    boardTitle: config?.boardTitle || "Linha de Produção — Marcenaria CNC",
    userPreferences,
    profiles: publicUsers,
  });
}

export async function POST(req: Request) {
  try {
    const body = await req.json();

    // Modo especial para voltar do modo operador para conta Google/Admin já autenticada no navegador
    if (body?.mode === "admin" || body?.mode === "google") {
      const staffSession = await getAuthSession();
      const allowed =
        body?.mode === "google"
          ? Boolean(staffSession && (staffSession.role === "admin" || staffSession.role === "production"))
          : Boolean(staffSession && staffSession.role === "admin");
      if (!allowed || !staffSession) {
        return NextResponse.json(
          { ok: false, error: "Sessão Google/Administrativa não encontrada neste navegador." },
          { status: 401 }
        );
      }
      await clearProductionSession({ setManualGate: false });
      const isAdmin = staffSession.role === "admin";
      const operatorLabel =
        staffSession.name || (isAdmin ? "Admin Escritório" : "Marcenaria Google");
      const linkedUsername = (staffSession.linkedWorkshopUsername || "")
        .trim()
        .toLowerCase();
      const userKey = linkedUsername
        ? resolveProductionUserKey({
            role: "production",
            username: linkedUsername,
            operatorLabel,
          })
        : resolveProductionUserKey({
            role: isAdmin ? "admin" : "production",
            username: staffSession.email,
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
        role: staffSession.role,
        userKey,
        userId: staffSession.userId || (isAdmin ? "admin" : "google_prod"),
        username: linkedUsername || staffSession.email || (isAdmin ? "admin" : "marcenaria"),
        operatorLabel,
        canEnterAsAdmin: isAdmin,
        canEnterWithGoogle: true,
        adminDisplayName: staffSession.name || staffSession.email,
        googleRole: staffSession.role,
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
