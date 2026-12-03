import { NextResponse } from "next/server";
import {
  buildOAuthPopupBridgeHtml,
  completeCustomerGoogleLogin,
  consumeOAuthStateCookie,
  exchangeAppwriteTokenForGoogleProfile,
  exchangeDirectGoogleCodeForProfile,
  resolvePublicOrigin,
  sanitizeReturnToPath,
} from "@/lib/customers/googleOAuthServer";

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
  const savedState = await consumeOAuthStateCookie();
  const mode = savedState?.mode || "popup";
  const returnTo = sanitizeReturnToPath(savedState?.returnTo || "/checkout");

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
      error: "Sessão de autenticação expirada. Tente clicar em Entrar com Google novamente.",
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
        `${origin}/api/auth/customer/google-callback`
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
        error: "Não foi possível obter os dados verificados da sua Conta Google.",
      });
    }

    const { customer, isNewAccount } = await completeCustomerGoogleLogin(profile);

    if (mode === "popup") {
      const html = buildOAuthPopupBridgeHtml({
        ok: true,
        returnTo,
        customer,
        isNewAccount,
      });
      return new NextResponse(html, {
        status: 200,
        headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" },
      });
    }

    const dest = new URL(returnTo, origin);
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
