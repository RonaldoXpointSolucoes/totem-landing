export interface RememberedGoogleProfile {
  email: string;
  name: string;
  avatarUrl?: string;
  lastUsedAt: string;
}

const REMEMBERED_GOOGLE_PROFILES_KEY = "totem_remembered_google_profiles_v1";

let cachedClientId: string | null = null;
let clientIdPromise: Promise<string> | null = null;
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

export async function fetchGoogleClientId(): Promise<string> {
  if (cachedClientId !== null) return cachedClientId;
  if (typeof process !== "undefined" && process.env?.NEXT_PUBLIC_GOOGLE_CLIENT_ID) {
    cachedClientId = process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID.trim();
    return cachedClientId;
  }
  if (clientIdPromise) return clientIdPromise;

  clientIdPromise = fetch("/api/auth/customer/google-config", { cache: "no-store" })
    .then((r) => r.json())
    .then((data): string => {
      const resolvedId = typeof data?.clientId === "string" ? data.clientId.trim() : "";
      cachedClientId = resolvedId;
      return resolvedId;
    })
    .catch((): string => {
      cachedClientId = "";
      return "";
    });

  return clientIdPromise;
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
    rememberGoogleProfile(data.customer);
    if (typeof window !== "undefined") {
      window.dispatchEvent(new CustomEvent("totem:customer-auth-changed", { detail: data.customer }));
    }
  }
  return data;
}
