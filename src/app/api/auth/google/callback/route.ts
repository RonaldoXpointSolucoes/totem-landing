import { NextResponse } from "next/server";
import {
  buildOAuthPopupBridgeHtml,
  consumeOAuthStateCookie,
  exchangeAppwriteTokenForGoogleProfile,
  exchangeDirectGoogleCodeForProfile,
  resolvePublicOrigin,
  sanitizeReturnToPath,
  STAFF_GOOGLE_OAUTH_STATE_COOKIE,
} from "@/lib/customers/googleOAuthServer";
import { findUserByEmail, updateWhitelistUser } from "@/lib/auth/whitelistStore";
import { clearProductionSession, setAuthSession } from "@/lib/auth/session";

function finishWithError(params: {
  mode: "popup" | "redirect";
  origin: string;
  returnTo: string;
  error: string;
  code?: string;
}) {
  if (params.mode === "popup") {
    const html = buildOAuthPopupBridgeHtml({
      ok: false,
      channel: "staff",
      returnTo: params.returnTo,
      error: params.error,
      code: params.code || "oauth_failed",
    });
    return new NextResponse(html, {
      status: 200,
      headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" },
    });
  }

  const dest = new URL(params.returnTo, params.origin);
  dest.searchParams.set("google_auth_error", params.error);
  return NextResponse.redirect(dest.toString(), { status: 302 });
}

export async function GET(req: Request) {
  const url = new URL(req.url);
  const origin = resolvePublicOrigin(req);
  const savedState = await consumeOAuthStateCookie(STAFF_GOOGLE_OAUTH_STATE_COOKIE);
  const mode = savedState?.mode || "popup";
  const returnTo = sanitizeReturnToPath(savedState?.returnTo || "/admin");

  const oauthError = url.searchParams.get("error") || url.searchParams.get("oauth_error");
  if (oauthError) {
    return finishWithError({
      mode,
      origin,
      returnTo,
      code: oauthError === "access_denied" ? "oauth_cancelled" : "oauth_denied",
      error:
        oauthError === "access_denied"
          ? "Autorização Google cancelada pelo usuário."
          : "Não foi possível concluir a autorização Google.",
    });
  }

  const returnedState = url.searchParams.get("state");
  if (!savedState || (returnedState && returnedState !== savedState.nonce)) {
    return finishWithError({
      mode,
      origin,
      returnTo,
      code: "invalid_oauth_state",
      error: "Sessão de autenticação expirada. Tente clicar em Entrar com o Google novamente.",
    });
  }

  try {
    const code = url.searchParams.get("code");
    const appwriteUserId = url.searchParams.get("userId");
    const appwriteSecret = url.searchParams.get("secret");

    let profile: { email: string; name?: string; avatarUrl?: string } | null = null;

    if (code) {
      profile = await exchangeDirectGoogleCodeForProfile(
        code,
        `${origin}/api/auth/google/callback`
      );
    } else if (appwriteUserId && appwriteSecret) {
      profile = await exchangeAppwriteTokenForGoogleProfile(appwriteUserId, appwriteSecret);
    }

    if (!profile?.email) {
      return finishWithError({
        mode,
        origin,
        returnTo,
        code: "profile_unavailable",
        error: "Não foi possível validar sua Conta Google com segurança.",
      });
    }

    const normalizedEmail = profile.email.trim().toLowerCase();
    const user = await findUserByEmail(normalizedEmail);
    if (!user) {
      return finishWithError({
        mode,
        origin,
        returnTo,
        code: "whitelist_denied",
        error: `A conta Google (${normalizedEmail}) não possui autorização na Whitelist administrativa.`,
      });
    }

    if (user.status !== "active") {
      return finishWithError({
        mode,
        origin,
        returnTo,
        code: "user_inactive",
        error: `O acesso para a conta (${normalizedEmail}) está inativo ou suspenso.`,
      });
    }

    if (
      (profile.name && profile.name !== user.name) ||
      (profile.avatarUrl && profile.avatarUrl !== user.avatarUrl)
    ) {
      await updateWhitelistUser(user.id, {
        name: profile.name || user.name,
        avatarUrl: profile.avatarUrl || user.avatarUrl,
      });
    }

    await setAuthSession(user);

    if (user.role === "production" || returnTo.startsWith("/producao")) {
      await clearProductionSession({ setManualGate: false });
    }

    const safeDest =
      user.role === "seller" &&
      (returnTo.startsWith("/admin") || returnTo.startsWith("/producao"))
        ? "/vendedor"
        : user.role === "production"
        ? "/producao"
        : returnTo;

    const staffUser = {
      id: user.id,
      email: user.email,
      name: profile.name || user.name,
      avatarUrl: profile.avatarUrl || user.avatarUrl,
      role: user.role,
      linkedWorkshopUsername: user.linkedWorkshopUsername,
      couponCode: user.couponCode,
      discountPercent: user.discountPercent,
      commissionPercent: user.commissionPercent,
    };

    if (mode === "popup") {
      const html = buildOAuthPopupBridgeHtml({
        ok: true,
        channel: "staff",
        returnTo: safeDest,
        staffUser,
      });
      return new NextResponse(html, {
        status: 200,
        headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" },
      });
    }

    const dest = new URL(safeDest, origin);
    return NextResponse.redirect(dest.toString(), { status: 302 });
  } catch (err: any) {
    return finishWithError({
      mode,
      origin,
      returnTo,
      code: "callback_error",
      error: err?.message || "Erro ao validar sua Conta Google.",
    });
  }
}
