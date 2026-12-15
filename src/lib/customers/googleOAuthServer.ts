import { createHmac, randomBytes, timingSafeEqual } from "crypto";
import { cookies } from "next/headers";
import { APPWRITE_CONFIG } from "@/lib/appwrite/config";
import { CustomerAccount } from "@/types/customer";
import {
  findCustomerByEmail,
  loginOrCreateWithGoogleResult,
  saveCustomer,
} from "./customerStore";
import {
  findCustomerInAppwriteByEmail,
  syncCustomerToAppwrite,
} from "./customerAppwrite";
import { setCustomerSession } from "./customerSession";

export const GOOGLE_OAUTH_STATE_COOKIE = "totem_google_oauth_state";
export const STAFF_GOOGLE_OAUTH_STATE_COOKIE = "totem_staff_google_oauth_state";

export interface OAuthStatePayload {
  nonce: string;
  mode: "popup" | "redirect";
  returnTo: string;
  exp: number;
}

function getOAuthSigningSecret(): string {
  return (
    process.env.CUSTOMER_SESSION_SECRET ||
    process.env.CHECKOUT_STATUS_SECRET ||
    process.env.ADMIN_PASSWORD ||
    "xpt_totem_google_oauth_state_secret_2026"
  );
}

/**
 * Resolve a origem pública real do request (respeitando Traefik/Coolify e portas locais).
 */
export function resolvePublicOrigin(req: Request): string {
  const reqUrl = new URL(req.url);
  const rawForwardedHost = req.headers.get("x-forwarded-host")?.split(",")[0]?.trim();
  const rawHost = rawForwardedHost || req.headers.get("host")?.split(",")[0]?.trim();

  if (rawHost && /^[a-zA-Z0-9.-]+(:\d+)?$/.test(rawHost)) {
    const isLocal =
      rawHost.startsWith("localhost") ||
      rawHost.startsWith("127.0.0.1") ||
      rawHost.startsWith("[::1]");
    const rawProto = req.headers.get("x-forwarded-proto")?.split(",")[0]?.trim().toLowerCase();
    const proto =
      rawProto === "http" || rawProto === "https"
        ? rawProto
        : isLocal
        ? reqUrl.protocol.replace(":", "") || "http"
        : "https";
    return `${proto}://${rawHost}`;
  }

  return reqUrl.origin;
}

/**
 * Garante redirecionamento estritamente interno para evitar Open Redirect.
 */
export function sanitizeReturnToPath(raw?: string | null): string {
  const candidate = (raw || "").trim();
  if (!candidate || !candidate.startsWith("/") || candidate.startsWith("//")) {
    return "/checkout";
  }
  return candidate;
}

export function createSignedOAuthState(params: {
  mode: "popup" | "redirect";
  returnTo: string;
}): { stateToken: string; cookieValue: string } {
  const nonce = randomBytes(16).toString("hex");
  const payload: OAuthStatePayload = {
    nonce,
    mode: params.mode,
    returnTo: sanitizeReturnToPath(params.returnTo),
    exp: Date.now() + 10 * 60 * 1000,
  };
  const encoded = Buffer.from(JSON.stringify(payload), "utf-8").toString("base64url");
  const sig = createHmac("sha256", getOAuthSigningSecret())
    .update(encoded)
    .digest("base64url");
  return {
    stateToken: nonce,
    cookieValue: `${encoded}.${sig}`,
  };
}

export function verifySignedOAuthState(
  cookieValue?: string | null
): OAuthStatePayload | null {
  if (!cookieValue || !cookieValue.includes(".")) return null;
  const [encoded, sig] = cookieValue.split(".");
  if (!encoded || !sig) return null;

  const expectedSig = createHmac("sha256", getOAuthSigningSecret())
    .update(encoded)
    .digest("base64url");

  const sigBuf = Buffer.from(sig, "utf-8");
  const expectedBuf = Buffer.from(expectedSig, "utf-8");
  if (sigBuf.length !== expectedBuf.length || !timingSafeEqual(sigBuf, expectedBuf)) {
    return null;
  }

  try {
    const parsed = JSON.parse(
      Buffer.from(encoded, "base64url").toString("utf-8")
    ) as OAuthStatePayload;
    if (!parsed?.nonce || typeof parsed.exp !== "number" || parsed.exp < Date.now()) {
      return null;
    }
    return {
      ...parsed,
      mode: parsed.mode === "redirect" ? "redirect" : "popup",
      returnTo: sanitizeReturnToPath(parsed.returnTo),
    };
  } catch {
    return null;
  }
}

export async function setOAuthStateCookie(
  cookieValue: string,
  cookieName: string = GOOGLE_OAUTH_STATE_COOKIE
): Promise<void> {
  const cookieStore = await cookies();
  cookieStore.set(cookieName, cookieValue, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    maxAge: 600,
    path: "/",
  });
}

export async function consumeOAuthStateCookie(
  cookieName: string = GOOGLE_OAUTH_STATE_COOKIE
): Promise<OAuthStatePayload | null> {
  const cookieStore = await cookies();
  const raw = cookieStore.get(cookieName)?.value;
  cookieStore.delete(cookieName);
  return verifySignedOAuthState(raw);
}

export function getGoogleOAuthCapabilities() {
  const directClientId = (
    process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID ||
    process.env.GOOGLE_CLIENT_ID ||
    ""
  ).trim();
  const directClientSecret = (process.env.GOOGLE_CLIENT_SECRET || "").trim();

  return {
    directClientId,
    directClientSecret,
    hasDirectCodeFlow: Boolean(directClientId && directClientSecret),
    appwriteEndpoint: APPWRITE_CONFIG.endpoint.replace(/\/$/, ""),
    appwriteProjectId: APPWRITE_CONFIG.projectId,
  };
}

export async function preflightAppwriteGoogleOAuthUrl(params: {
  successUrl: string;
  failureUrl: string;
}): Promise<
  | { ok: true; googleAuthUrl: string }
  | { ok: false; status: number; isUnregisteredPlatform: boolean; error: string }
> {
  const { appwriteEndpoint, appwriteProjectId } = getGoogleOAuthCapabilities();
  const target =
    `${appwriteEndpoint}/account/tokens/oauth2/google` +
    `?project=${encodeURIComponent(appwriteProjectId)}` +
    `&success=${encodeURIComponent(params.successUrl)}` +
    `&failure=${encodeURIComponent(params.failureUrl)}`;

  const res = await fetch(target, {
    method: "GET",
    redirect: "manual",
    cache: "no-store",
  });

  if (res.status >= 300 && res.status < 400) {
    const location = res.headers.get("location") || "";
    if (location.startsWith("https://accounts.google.com/")) {
      return { ok: true, googleAuthUrl: location };
    }
  }

  const bodyText = await res.text().catch(() => "");
  const isUnregisteredPlatform =
    bodyText.includes("Invalid `success` param") ||
    bodyText.includes("Invalid `failure` param") ||
    bodyText.includes("URL host must be one of");

  return {
    ok: false,
    status: res.status || 400,
    isUnregisteredPlatform,
    error: isUnregisteredPlatform
      ? "Domínio ainda não autorizado nas Plataformas Web do Appwrite Console para login Google."
      : "Provedor Google OAuth2 indisponível no momento.",
  };
}

export async function exchangeAppwriteTokenForGoogleProfile(
  userId: string,
  secret: string
): Promise<{ email: string; name?: string } | null> {
  const { appwriteEndpoint, appwriteProjectId } = getGoogleOAuthCapabilities();

  // /account/sessions/token é endpoint client-scoped; enviar X-Appwrite-Key sem scope sessions.write causa 401
  const sessionRes = await fetch(`${appwriteEndpoint}/account/sessions/token`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-Appwrite-Project": appwriteProjectId,
    },
    body: JSON.stringify({ userId, secret }),
    cache: "no-store",
  });

  if (!sessionRes.ok) {
    return null;
  }

  const sessionData: any = await sessionRes.json().catch(() => null);
  const setCookies = sessionRes.headers.getSetCookie?.() || [];
  const rawSessionCookie = setCookies
    .map((c) => c.split(";")[0]?.trim())
    .filter(Boolean)
    .join("; ");
  const fallbackCookies = sessionRes.headers.get("x-fallback-cookies") || "";

  const accountHeaders: Record<string, string> = {
    "X-Appwrite-Project": appwriteProjectId,
  };
  if (sessionData?.secret) {
    accountHeaders["X-Appwrite-Session"] = sessionData.secret;
  }
  if (rawSessionCookie) {
    accountHeaders["Cookie"] = rawSessionCookie;
  }
  if (fallbackCookies) {
    accountHeaders["X-Fallback-Cookies"] = fallbackCookies;
  }
  if (!sessionData?.secret && !rawSessionCookie && !fallbackCookies) {
    return null;
  }

  try {
    const accountRes = await fetch(`${appwriteEndpoint}/account`, {
      method: "GET",
      headers: accountHeaders,
      cache: "no-store",
    });

    if (!accountRes.ok) {
      return null;
    }

    const account: any = await accountRes.json().catch(() => null);
    const cleanEmail = String(account?.email || "").trim().toLowerCase();
    if (!cleanEmail || !cleanEmail.includes("@")) {
      return null;
    }

    return {
      email: cleanEmail,
      name: String(account?.name || "").trim() || undefined,
    };
  } finally {
    // Limpa sessão efêmera no Appwrite para não acumular tokens ociosos
    fetch(`${appwriteEndpoint}/account/sessions/current`, {
      method: "DELETE",
      headers: accountHeaders,
      cache: "no-store",
    }).catch(() => {});
  }
}

export async function exchangeDirectGoogleCodeForProfile(
  code: string,
  redirectUri: string
): Promise<{ email: string; name?: string; avatarUrl?: string } | null> {
  const { directClientId, directClientSecret } = getGoogleOAuthCapabilities();
  if (!directClientId || !directClientSecret) return null;

  const tokenRes = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      code,
      client_id: directClientId,
      client_secret: directClientSecret,
      redirect_uri: redirectUri,
      grant_type: "authorization_code",
    }),
    cache: "no-store",
  });

  if (!tokenRes.ok) return null;
  const tokenData: any = await tokenRes.json().catch(() => null);
  const accessToken = tokenData?.access_token;
  if (!accessToken) return null;

  const userRes = await fetch("https://www.googleapis.com/oauth2/v3/userinfo", {
    headers: { Authorization: `Bearer ${accessToken}` },
    cache: "no-store",
  });
  if (!userRes.ok) return null;
  const profile: any = await userRes.json().catch(() => null);
  const cleanEmail = String(profile?.email || "").trim().toLowerCase();
  if (!cleanEmail || !cleanEmail.includes("@")) return null;

  return {
    email: cleanEmail,
    name: String(profile?.name || profile?.given_name || "").trim() || undefined,
    avatarUrl: typeof profile?.picture === "string" ? profile.picture : undefined,
  };
}

/**
 * Conclui o login Google do cliente, sincroniza Appwrite e grava sessão HTTP-Only.
 */
export async function completeCustomerGoogleLogin(profile: {
  email: string;
  name?: string;
  avatarUrl?: string;
}): Promise<{ customer: CustomerAccount; isNewAccount: boolean }> {
  const email = profile.email.trim().toLowerCase();
  const name =
    (profile.name || "").trim() || (email ? email.split("@")[0] : "Cliente Google");
  const avatarUrl = profile.avatarUrl;

  if (!findCustomerByEmail(email)) {
    const remoteCustomer = await findCustomerInAppwriteByEmail(email);
    if (remoteCustomer) {
      saveCustomer(remoteCustomer);
    }
  }

  const { customer, isNewAccount } = loginOrCreateWithGoogleResult(
    email,
    name,
    avatarUrl
  );
  await setCustomerSession(customer);
  syncCustomerToAppwrite(customer).catch(() => {});

  return { customer, isNewAccount };
}

export function buildOAuthPopupBridgeHtml(params: {
  ok: boolean;
  returnTo: string;
  channel?: "customer" | "staff";
  customer?: CustomerAccount;
  staffUser?: {
    id: string;
    email: string;
    name: string;
    avatarUrl?: string;
    role: "admin" | "seller" | "production";
    linkedWorkshopUsername?: string;
    couponCode?: string;
    discountPercent?: number;
    commissionPercent?: number;
  };
  isNewAccount?: boolean;
  error?: string;
  code?: string;
}): string {
  const isStaff = params.channel === "staff";
  const safeReturnTo = sanitizeReturnToPath(params.returnTo);
  const broadcastName = isStaff ? "totem_staff_google_oauth" : "totem_google_oauth";
  const storageKey = isStaff ? "totem_staff_google_oauth_result_v1" : "totem_google_oauth_result_v1";
  const messagePayload = params.ok
    ? isStaff
      ? {
          type: "totem:staff-google-oauth-success",
          user: params.staffUser,
        }
      : {
          type: "totem:google-oauth-success",
          customer: params.customer,
          isNewAccount: Boolean(params.isNewAccount),
        }
    : {
        type: isStaff ? "totem:staff-google-oauth-error" : "totem:google-oauth-error",
        error: params.error || "Não foi possível concluir o login com Google.",
        code: params.code || "oauth_failed",
      };

  const jsonLiteral = JSON.stringify(messagePayload).replace(/</g, "\\u003c");
  const returnToLiteral = JSON.stringify(safeReturnTo).replace(/</g, "\\u003c");
  const storageKeyLiteral = JSON.stringify(storageKey).replace(/</g, "\\u003c");
  const broadcastNameLiteral = JSON.stringify(broadcastName).replace(/</g, "\\u003c");
  const titleText = params.ok
    ? "Conta Google conectada!"
    : "Não foi possível conectar com o Google";
  const bodyText = params.ok
    ? "Autenticação concluída. Você já pode fechar esta janela e continuar no TotemPro."
    : messagePayload.error;

  const escapedBody = String(bodyText)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");

  return `<!DOCTYPE html>
<html lang="pt-BR">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>${titleText} — TotemPro</title>
  <style>
    body { margin:0; font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif; background:#0f172a; color:#f8fafc; min-height:100vh; display:flex; align-items:center; justify-content:center; padding:24px; }
    .card { max-width:420px; width:100%; background:#1e293b; border:1px solid rgba(148,163,184,0.25); border-radius:20px; padding:28px; text-align:center; box-shadow:0 24px 60px rgba(0,0,0,0.45); }
    .badge { display:inline-block; padding:5px 12px; border-radius:999px; font-size:11px; font-weight:800; letter-spacing:.04em; text-transform:uppercase; margin-bottom:14px; background:${params.ok ? "rgba(16,185,129,0.2)" : "rgba(244,63,94,0.2)"}; color:${params.ok ? "#6ee7b7" : "#fda4af"}; }
    h1 { font-size:19px; font-weight:800; margin:0 0 10px; }
    p { font-size:13px; line-height:1.55; color:#cbd5e1; margin:0 0 20px; }
    .btn { display:inline-flex; align-items:center; justify-content:center; padding:11px 18px; border-radius:12px; border:0; background:#0071e3; color:#fff; font-weight:700; font-size:13px; text-decoration:none; cursor:pointer; }
  </style>
</head>
<body>
  <div class="card">
    <span class="badge">${params.ok ? "Conectado" : "Atenção"}</span>
    <h1>${titleText}</h1>
    <p>${escapedBody}</p>
    <button class="btn" id="actionBtn" type="button">${params.ok ? "Continuar" : "Voltar"}</button>
  </div>
  <script>
    (function () {
      var payload = ${jsonLiteral};
      var returnTo = ${returnToLiteral};
      try {
        localStorage.setItem(${storageKeyLiteral}, JSON.stringify(Object.assign({}, payload, { ts: Date.now() })));
      } catch (e) {}
      try {
        if (typeof BroadcastChannel !== "undefined") {
          var ch = new BroadcastChannel(${broadcastNameLiteral});
          ch.postMessage(payload);
          ch.close();
        }
      } catch (e) {}
      try {
        if (window.opener && !window.opener.closed) {
          window.opener.postMessage(payload, window.location.origin);
        }
      } catch (e) {}
      var closeOrRedirect = function () {
        try { window.close(); } catch (e) {}
        setTimeout(function () { window.location.replace(returnTo); }, 200);
      };
      document.getElementById("actionBtn").addEventListener("click", closeOrRedirect);
      if (${params.ok ? "true" : "false"}) {
        setTimeout(function () {
          try { window.close(); } catch (e) {}
        }, 120);
      }
    })();
  </script>
</body>
</html>`;
}

