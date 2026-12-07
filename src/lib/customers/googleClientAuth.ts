export interface RememberedGoogleProfile {
  email: string;
  name: string;
  avatarUrl?: string;
  lastUsedAt: string;
}

export interface GoogleOAuthClientConfig {
  clientId: string;
  hasDirectCodeFlow: boolean;
  hasAppwriteOAuth: boolean;
  oauthStartUrl: string;
}

const REMEMBERED_GOOGLE_PROFILES_KEY = "totem_remembered_google_profiles_v1";
const OAUTH_RESULT_STORAGE_KEY = "totem_google_oauth_result_v1";
const OAUTH_BROADCAST_CHANNEL = "totem_google_oauth";

let cachedConfig: GoogleOAuthClientConfig | null = null;
let configPromise: Promise<GoogleOAuthClientConfig> | null = null;
let gsiScriptPromise: Promise<boolean> | null = null;

export function getRememberedGoogleProfiles(): RememberedGoogleProfile[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = localStorage.getItem(REMEMBERED_GOOGLE_PROFILES_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((p) => p && typeof p.email === "string" && p.email.includes("@"))
      .slice(0, 4);
  } catch {
    return [];
  }
}

export function rememberGoogleProfile(customer: {
  email?: string;
  name?: string;
  avatarUrl?: string;
  loginMethod?: string;
}): void {
  if (typeof window === "undefined") return;
  const cleanEmail = (customer?.email || "").trim().toLowerCase();
  if (!cleanEmail || !cleanEmail.includes("@") || cleanEmail.endsWith("@cliente.totempro.com.br")) {
    return;
  }

  try {
    const existing = getRememberedGoogleProfiles().filter((p) => p.email !== cleanEmail);
    const updated: RememberedGoogleProfile[] = [
      {
        email: cleanEmail,
        name: (customer.name || cleanEmail.split("@")[0]).trim(),
        avatarUrl: customer.avatarUrl,
        lastUsedAt: new Date().toISOString(),
      },
      ...existing,
    ].slice(0, 4);
    localStorage.setItem(REMEMBERED_GOOGLE_PROFILES_KEY, JSON.stringify(updated));
  } catch {}
}

export async function fetchGoogleOAuthConfig(): Promise<GoogleOAuthClientConfig> {
  if (cachedConfig !== null) return cachedConfig;
  if (configPromise) return configPromise;

  const envClientId =
    typeof process !== "undefined" && process.env?.NEXT_PUBLIC_GOOGLE_CLIENT_ID
      ? process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID.trim()
      : "";

  configPromise = fetch("/api/auth/customer/google-config", { cache: "no-store" })
    .then((r) => r.json())
    .then((data): GoogleOAuthClientConfig => {
      const cfg: GoogleOAuthClientConfig = {
        clientId:
          (typeof data?.clientId === "string" ? data.clientId.trim() : "") || envClientId,
        hasDirectCodeFlow: Boolean(data?.hasDirectCodeFlow),
        hasAppwriteOAuth: data?.hasAppwriteOAuth !== false,
        oauthStartUrl:
          typeof data?.oauthStartUrl === "string" && data.oauthStartUrl
            ? data.oauthStartUrl
            : "/api/auth/customer/google-start",
      };
      cachedConfig = cfg;
      return cfg;
    })
    .catch((): GoogleOAuthClientConfig => {
      const fallback: GoogleOAuthClientConfig = {
        clientId: envClientId,
        hasDirectCodeFlow: false,
        hasAppwriteOAuth: true,
        oauthStartUrl: "/api/auth/customer/google-start",
      };
      cachedConfig = fallback;
      return fallback;
    });

  return configPromise;
}

export async function fetchGoogleClientId(): Promise<string> {
  const cfg = await fetchGoogleOAuthConfig();
  return cfg.clientId;
}

export function loadGoogleGsiScript(): Promise<boolean> {
  if (typeof window === "undefined") return Promise.resolve(false);
  if ((window as any).google?.accounts) return Promise.resolve(true);
  if (gsiScriptPromise) return gsiScriptPromise;

  gsiScriptPromise = new Promise<boolean>((resolve) => {
    const existing = document.querySelector('script[src="https://accounts.google.com/gsi/client"]');
    if (existing) {
      const check = () => {
        if ((window as any).google?.accounts) resolve(true);
        else setTimeout(() => resolve(Boolean((window as any).google?.accounts)), 600);
      };
      check();
      return;
    }

    const script = document.createElement("script");
    script.src = "https://accounts.google.com/gsi/client";
    script.async = true;
    script.defer = true;
    script.onload = () => resolve(Boolean((window as any).google?.accounts));
    script.onerror = () => resolve(false);
    document.head.appendChild(script);
  });

  return gsiScriptPromise;
}

export async function promptGoogleOAuthToken(clientId: string): Promise<string | null> {
  if (!clientId) return null;
  const loaded = await loadGoogleGsiScript();
  const googleAccounts = typeof window !== "undefined" ? (window as any).google?.accounts : null;
  if (!loaded || !googleAccounts?.oauth2?.initTokenClient) return null;

  return new Promise<string | null>((resolve) => {
    let settled = false;
    const finish = (token: string | null) => {
      if (settled) return;
      settled = true;
      resolve(token);
    };

    try {
      const tokenClient = googleAccounts.oauth2.initTokenClient({
        client_id: clientId,
        scope: "openid email profile",
        prompt: "select_account",
        callback: (response: any) => {
          if (response?.access_token) {
            finish(response.access_token);
          } else {
            finish(null);
          }
        },
        error_callback: () => {
          finish(null);
        },
      });
      tokenClient.requestAccessToken();
      setTimeout(() => finish(null), 60000);
    } catch {
      finish(null);
    }
  });
}

export function notifyCustomerAuthSuccess(customer: any): void {
  rememberGoogleProfile(customer);
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent("totem:customer-auth-changed", { detail: customer }));
  }
}

export async function submitCustomerGoogleLogin(payload: {
  accessToken?: string;
  credential?: string;
  email?: string;
  name?: string;
}): Promise<{
  ok: boolean;
  isNewAccount?: boolean;
  message?: string;
  customer?: any;
  error?: string;
}> {
  const res = await fetch("/api/auth/customer/login", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      method: "google",
      ...payload,
    }),
  });
  const data = await res.json();
  if (res.ok && data?.ok && data.customer) {
    notifyCustomerAuthSuccess(data.customer);
  }
  return data;
}

interface PopupOAuthBridgeConfig {
  startPath: string;
  popupName: string;
  storageKey: string;
  broadcastChannel: string;
  successEventType: string;
  errorEventType: string;
  sessionCheckUrl: string;
  defaultReturnTo: string;
  returnTo?: string;
  extractSuccess: (payload: any) => boolean;
  onSuccessPayload: (payload: any) => void;
  onError: (errorMsg: string, code?: string) => void;
  onSettled?: () => void;
}

function launchGoogleOAuthPopup(config: PopupOAuthBridgeConfig): () => void {
  if (typeof window === "undefined") return () => {};

  const safeReturnTo =
    config.returnTo && config.returnTo.startsWith("/") && !config.returnTo.startsWith("//")
      ? config.returnTo
      : window.location.pathname + window.location.search || config.defaultReturnTo;

  try {
    localStorage.removeItem(config.storageKey);
  } catch {}

  const popupUrl = `${config.startPath}?mode=popup&returnTo=${encodeURIComponent(
    safeReturnTo
  )}`;

  const width = Math.min(520, Math.max(360, window.outerWidth - 40));
  const height = Math.min(660, Math.max(520, window.outerHeight - 60));
  const left = Math.max(0, Math.round(window.screenX + (window.outerWidth - width) / 2));
  const top = Math.max(0, Math.round(window.screenY + (window.outerHeight - height) / 2));

  // Chama window.open sincronamente dentro do gesto de clique do usuário
  const popup = window.open(
    popupUrl,
    config.popupName,
    `width=${width},height=${height},left=${left},top=${top},scrollbars=yes,resizable=yes`
  );

  // Fallback transparente em WebViews / celulares que bloqueiam popup: redireciona na mesma aba
  if (!popup || popup.closed || typeof popup.closed === "undefined") {
    window.location.href = `${config.startPath}?mode=redirect&returnTo=${encodeURIComponent(
      safeReturnTo
    )}`;
    return () => {};
  }

  let finished = false;
  let channel: BroadcastChannel | null = null;
  let closedPollTimer: number | null = null;

  const cleanup = () => {
    window.removeEventListener("message", handleWindowMessage);
    window.removeEventListener("storage", handleStorageEvent);
    if (channel) {
      try {
        channel.close();
      } catch {}
    }
    if (closedPollTimer !== null) {
      window.clearInterval(closedPollTimer);
    }
  };

  const handlePayload = (payload: any) => {
    if (finished || !payload || typeof payload !== "object") return;
    if (payload.type === config.successEventType && config.extractSuccess(payload)) {
      finished = true;
      cleanup();
      try {
        localStorage.removeItem(config.storageKey);
      } catch {}
      config.onSuccessPayload(payload);
      config.onSettled?.();
      try {
        if (!popup.closed) popup.close();
      } catch {}
    } else if (payload.type === config.errorEventType) {
      finished = true;
      cleanup();
      try {
        localStorage.removeItem(config.storageKey);
      } catch {}
      config.onError(
        payload.error || "Não foi possível concluir o login Google.",
        payload.code
      );
      config.onSettled?.();
    }
  };

  const handleWindowMessage = (event: MessageEvent) => {
    if (event.origin !== window.location.origin) return;
    handlePayload(event.data);
  };

  const handleStorageEvent = (event: StorageEvent) => {
    if (event.key !== config.storageKey || !event.newValue) return;
    try {
      handlePayload(JSON.parse(event.newValue));
    } catch {}
  };

  window.addEventListener("message", handleWindowMessage);
  window.addEventListener("storage", handleStorageEvent);

  try {
    if (typeof BroadcastChannel !== "undefined") {
      channel = new BroadcastChannel(config.broadcastChannel);
      channel.onmessage = (event) => handlePayload(event.data);
    }
  } catch {}

  closedPollTimer = window.setInterval(async () => {
    if (finished) return;

    try {
      const raw = localStorage.getItem(config.storageKey);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && Date.now() - (parsed.ts || 0) < 120_000) {
          handlePayload(parsed);
          return;
        }
      }
    } catch {}

    if (popup.closed) {
      finished = true;
      cleanup();
      try {
        const res = await fetch(config.sessionCheckUrl, { cache: "no-store" });
        if (res.ok) {
          const data = await res.json();
          if (data?.authenticated && config.extractSuccess(data)) {
            config.onSuccessPayload(data);
            config.onSettled?.();
            return;
          }
        }
      } catch {}
      config.onSettled?.();
    }
  }, 450);

  return () => {
    finished = true;
    cleanup();
  };
}

/**
 * Inicia autenticação Google OAuth em 1 clique abrindo o seletor/permissão oficial
 * em janela popup centrada (sem perder estado do formulário), com fallback automático
 * para redirecionamento na mesma aba caso o navegador bloqueie popups.
 */
export function startOneClickGoogleOAuth(options: {
  returnTo?: string;
  onSuccess: (customer: any, isNewAccount?: boolean) => void;
  onError: (errorMsg: string, code?: string) => void;
  onSettled?: () => void;
}): () => void {
  return launchGoogleOAuthPopup({
    startPath: "/api/auth/customer/google-start",
    popupName: "totem_google_oauth",
    storageKey: OAUTH_RESULT_STORAGE_KEY,
    broadcastChannel: OAUTH_BROADCAST_CHANNEL,
    successEventType: "totem:google-oauth-success",
    errorEventType: "totem:google-oauth-error",
    sessionCheckUrl: "/api/auth/customer/session",
    defaultReturnTo: "/checkout",
    returnTo: options.returnTo,
    extractSuccess: (payload) => Boolean(payload?.customer),
    onSuccessPayload: (payload) => {
      notifyCustomerAuthSuccess(payload.customer);
      options.onSuccess(payload.customer, Boolean(payload.isNewAccount));
    },
    onError: options.onError,
    onSettled: options.onSettled,
  });
}

export function startStaffGoogleOAuth(options: {
  returnTo?: string;
  onSuccess: (user: any) => void;
  onError: (errorMsg: string, code?: string) => void;
  onSettled?: () => void;
}): () => void {
  return launchGoogleOAuthPopup({
    startPath: "/api/auth/google/start",
    popupName: "totem_staff_google_oauth",
    storageKey: "totem_staff_google_oauth_result_v1",
    broadcastChannel: "totem_staff_google_oauth",
    successEventType: "totem:staff-google-oauth-success",
    errorEventType: "totem:staff-google-oauth-error",
    sessionCheckUrl: "/api/auth/session",
    defaultReturnTo: "/admin",
    returnTo: options.returnTo,
    extractSuccess: (payload) => Boolean(payload?.user),
    onSuccessPayload: (payload) => {
      options.onSuccess(payload.user);
    },
    onError: options.onError,
    onSettled: options.onSettled,
  });
}
