import { NextResponse } from "next/server";
import {
  buildOAuthPopupBridgeHtml,
  createSignedOAuthState,
  getGoogleOAuthCapabilities,
  preflightAppwriteGoogleOAuthUrl,
  resolvePublicOrigin,
  sanitizeReturnToPath,
  setOAuthStateCookie,
} from "@/lib/customers/googleOAuthServer";

function renderStartErrorResponse(params: {
  mode: "popup" | "redirect";
  origin: string;
  returnTo: string;
  code: string;
  error: string;
}) {
  if (params.mode === "popup") {
    const html = buildOAuthPopupBridgeHtml({
      ok: false,
      returnTo: params.returnTo,
      code: params.code,
      error: params.error,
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
  const mode = url.searchParams.get("mode") === "redirect" ? "redirect" : "popup";
  const returnTo = sanitizeReturnToPath(url.searchParams.get("returnTo"));
  const origin = resolvePublicOrigin(req);

  const { directClientId, hasDirectCodeFlow } = getGoogleOAuthCapabilities();
  const { stateToken, cookieValue } = createSignedOAuthState({ mode, returnTo });
  await setOAuthStateCookie(cookieValue);

  const callbackUrl = `${origin}/api/auth/customer/google-callback`;

  // Caminho 1: Credenciais Google Web OAuth diretas configuradas no servidor
  if (hasDirectCodeFlow && directClientId) {
    const googleAuthUrl = new URL("https://accounts.google.com/o/oauth2/v2/auth");
    googleAuthUrl.searchParams.set("client_id", directClientId);
    googleAuthUrl.searchParams.set("redirect_uri", callbackUrl);
    googleAuthUrl.searchParams.set("response_type", "code");
    googleAuthUrl.searchParams.set("scope", "openid email profile");
    googleAuthUrl.searchParams.set("prompt", "select_account");
    googleAuthUrl.searchParams.set("state", stateToken);
    return NextResponse.redirect(googleAuthUrl.toString(), { status: 302 });
  }

  // Caminho 2: Appwrite OAuth2 Token Flow (abre seletor real do Google em 1 clique)
  const preflight = await preflightAppwriteGoogleOAuthUrl({
    successUrl: `${callbackUrl}?state=${encodeURIComponent(stateToken)}`,
    failureUrl: `${callbackUrl}?oauth_error=1&state=${encodeURIComponent(stateToken)}`,
  });

  if (preflight.ok) {
    return NextResponse.redirect(preflight.googleAuthUrl, { status: 302 });
  }

  const hostOnly = new URL(origin).hostname;
  const friendlyError = preflight.isUnregisteredPlatform
    ? `Login Google em 1 clique requer autorizar o domínio "${hostOnly}" nas Plataformas Web do Appwrite Console (ou configurar GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET).`
    : preflight.error;

  return renderStartErrorResponse({
    mode,
    origin,
    returnTo,
    code: preflight.isUnregisteredPlatform ? "platform_not_whitelisted" : "oauth_unavailable",
    error: friendlyError,
  });
}
