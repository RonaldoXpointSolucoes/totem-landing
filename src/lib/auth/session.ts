import crypto from "node:crypto";
import { cookies } from "next/headers";
import { WhitelistUser } from "./whitelistStore";

export const AUTH_COOKIE_NAME = "totem_auth_session";
export const LEGACY_ADMIN_COOKIE = "totem_admin_token";
export const LEGACY_SECRET = "xpt_totem_admin_session_auth_token_99";
export const PRODUCTION_COOKIE_NAME = "totem_production_token";

export interface SessionPayload {
  userId: string;
  email: string;
  name: string;
  role: "admin" | "seller";
  couponCode?: string;
  expiresAt: number;
}

export interface ProductionSessionPayload {
  role: "production";
  operatorLabel: string;
  issuedAt: number;
  expiresAt: number;
}

function getProductionSigningSecret(): string {
  return (
    process.env.PRODUCTION_SESSION_SECRET ||
    process.env.APPWRITE_API_KEY ||
    process.env.ADMIN_PASSWORD ||
    "xpt_totem_marcenaria_cnc_isolated_secret_v1"
  );
}

/**
 * Gera token assinado HMAC exclusivo do PWA da Marcenaria (papel "production").
 * Nunca contém e-mail nem é aceito por decodeSession() ou rotas administrativas.
 */
export function encodeProductionToken(options?: {
  operatorLabel?: string;
  ttlMs?: number;
}): string {
  const now = Date.now();
  const payload: ProductionSessionPayload = {
    role: "production",
    operatorLabel: (options?.operatorLabel || "Marcenaria CNC").trim().slice(0, 60) || "Marcenaria CNC",
    issuedAt: now,
    expiresAt: now + (options?.ttlMs ?? 1000 * 60 * 60 * 24 * 30), // 30 dias para tablet de bancada
  };
  const bodyB64 = Buffer.from(JSON.stringify(payload), "utf-8").toString("base64url");
  const sig = crypto
    .createHmac("sha256", getProductionSigningSecret())
    .update(bodyB64)
    .digest("base64url");
  return `${bodyB64}.${sig}`;
}

export function decodeProductionToken(token: string): ProductionSessionPayload | null {
  try {
    const parts = String(token || "").split(".");
    if (parts.length !== 2 || !parts[0] || !parts[1]) return null;

    const [bodyB64, sig] = parts;
    const expectedSig = crypto
      .createHmac("sha256", getProductionSigningSecret())
      .update(bodyB64)
      .digest("base64url");

    const sigBuf = Buffer.from(sig, "utf-8");
    const expectedBuf = Buffer.from(expectedSig, "utf-8");
    if (sigBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(sigBuf, expectedBuf)) {
      return null;
    }

    const parsed = JSON.parse(Buffer.from(bodyB64, "base64url").toString("utf-8"));
    if (
      parsed &&
      parsed.role === "production" &&
      typeof parsed.expiresAt === "number" &&
      parsed.expiresAt > Date.now()
    ) {
      return {
        role: "production",
        operatorLabel: String(parsed.operatorLabel || "Marcenaria CNC"),
        issuedAt: Number(parsed.issuedAt) || 0,
        expiresAt: parsed.expiresAt,
      };
    }
    return null;
  } catch {
    return null;
  }
}

export function encodeSession(payload: SessionPayload): string {
  const json = JSON.stringify(payload);
  return Buffer.from(json).toString("base64url");
}

export function decodeSession(token: string): SessionPayload | null {
  try {
    const json = Buffer.from(token, "base64url").toString("utf-8");
    const parsed = JSON.parse(json);
    if (parsed && parsed.email && parsed.role && parsed.expiresAt > Date.now()) {
      return parsed;
    }
    return null;
  } catch (err) {
    return null;
  }
}

export async function setAuthSession(user: WhitelistUser): Promise<void> {
  const cookieStore = await cookies();
  const sessionPayload: SessionPayload = {
    userId: user.id,
    email: user.email,
    name: user.name,
    role: user.role,
    couponCode: user.couponCode,
    expiresAt: Date.now() + 1000 * 60 * 60 * 24 * 7, // 7 dias
  };

  const token = encodeSession(sessionPayload);

  cookieStore.set(AUTH_COOKIE_NAME, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    maxAge: 60 * 60 * 24 * 7,
    path: "/",
  });

  // Se for admin, mantemos também o legacy cookie para compatibilidade
  if (user.role === "admin") {
    cookieStore.set(LEGACY_ADMIN_COOKIE, LEGACY_SECRET, {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      maxAge: 60 * 60 * 24 * 7,
      path: "/",
    });
  }
}

export async function clearAuthSession(): Promise<void> {
  const cookieStore = await cookies();
  cookieStore.delete(AUTH_COOKIE_NAME);
  cookieStore.delete(LEGACY_ADMIN_COOKIE);
}

export async function getAuthSession(): Promise<SessionPayload | null> {
  const cookieStore = await cookies();
  const token = cookieStore.get(AUTH_COOKIE_NAME)?.value;

  if (token) {
    const session = decodeSession(token);
    if (session) return session;
  }

  // Fallback para admin autenticado via legacy token
  const legacyToken = cookieStore.get(LEGACY_ADMIN_COOKIE)?.value;
  if (legacyToken === LEGACY_SECRET) {
    return {
      userId: "user-admin-legacy",
      email: "admin@totempro.com.br",
      name: "Administrador Totem Pro",
      role: "admin",
      expiresAt: Date.now() + 1000 * 60 * 60 * 24,
    };
  }

  return null;
}

export async function verifyAdminAuthFromCookies(): Promise<boolean> {
  const session = await getAuthSession();
  if (session && session.role === "admin") return true;

  const cookieStore = await cookies();
  const token = cookieStore.get(LEGACY_ADMIN_COOKIE)?.value;
  return token === LEGACY_SECRET;
}

export async function setProductionSession(operatorLabel?: string): Promise<void> {
  const cookieStore = await cookies();
  const token = encodeProductionToken({ operatorLabel });
  cookieStore.set(PRODUCTION_COOKIE_NAME, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    maxAge: 60 * 60 * 24 * 30,
    path: "/",
  });
}

export async function clearProductionSession(): Promise<void> {
  const cookieStore = await cookies();
  cookieStore.delete(PRODUCTION_COOKIE_NAME);
}

/**
 * Valida acesso ao PWA da Marcenaria (/producao e /api/production/*).
 * Aceita token isolado da oficina OU sessão administrativa do escritório.
 */
export async function getProductionSessionFromCookies(): Promise<{
  authenticated: boolean;
  role: "production" | "admin";
  operatorLabel: string;
} | null> {
  const cookieStore = await cookies();
  const prodRaw = cookieStore.get(PRODUCTION_COOKIE_NAME)?.value;
  if (prodRaw) {
    const decoded = decodeProductionToken(prodRaw);
    if (decoded) {
      return {
        authenticated: true,
        role: "production",
        operatorLabel: decoded.operatorLabel,
      };
    }
  }

  const adminSession = await getAuthSession();
  if (adminSession && adminSession.role === "admin") {
    return {
      authenticated: true,
      role: "admin",
      operatorLabel: adminSession.name || "Admin Escritório",
    };
  }

  return null;
}
