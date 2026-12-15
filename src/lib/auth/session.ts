import crypto from "node:crypto";
import { cookies } from "next/headers";
import { WhitelistUser } from "./whitelistStore";
import { resolveProductionUserKey } from "@/lib/production/productionUsers";

export const AUTH_COOKIE_NAME = "totem_auth_session";
export const LEGACY_ADMIN_COOKIE = "totem_admin_token";
export const PRODUCTION_COOKIE_NAME = "totem_production_token";
export const PRODUCTION_MANUAL_GATE_COOKIE = "totem_production_manual_gate";
export const ADMIN_MASTER_USER_ID = "admin-master";

function getStaffSigningSecret(): string {
  const configured = (
    process.env.AUTH_SESSION_SECRET ||
    process.env.CHECKOUT_STATUS_SECRET ||
    process.env.APPWRITE_API_KEY ||
    process.env.ADMIN_PASSWORD ||
    ""
  ).trim();
  if (configured) return configured;
  if (process.env.NODE_ENV === "production") {
    throw new Error("AUTH_SESSION_SECRET não configurado no servidor.");
  }
  return "xpt_totem_dev_staff_session_secret_local_only";
}

function getCustomizationSigningSecret(): string {
  const configured = (
    process.env.CHECKOUT_STATUS_SECRET ||
    process.env.AUTH_SESSION_SECRET ||
    process.env.APPWRITE_API_KEY ||
    process.env.ADMIN_PASSWORD ||
    ""
  ).trim();
  if (configured) return configured;
  if (process.env.NODE_ENV === "production") {
    throw new Error("CHECKOUT_STATUS_SECRET não configurado no servidor.");
  }
  return "xpt_totem_dev_customization_secret_local_only";
}

function signTokenPayload(domain: string, bodyB64: string, secret: string): string {
  return crypto
    .createHmac("sha256", secret)
    .update(`${domain}:${bodyB64}`)
    .digest("base64url");
}

function constantTimeMatch(actual: string, expected: string): boolean {
  const a = Buffer.from(actual, "utf-8");
  const b = Buffer.from(expected, "utf-8");
  return a.length === b.length && a.length > 0 && crypto.timingSafeEqual(a, b);
}

export type StaffRole = "admin" | "seller" | "production";

export interface SessionPayload {
  userId: string;
  email: string;
  name: string;
  role: StaffRole;
  couponCode?: string;
  linkedWorkshopUsername?: string;
  expiresAt: number;
}

export interface ProductionSessionPayload {
  role: "production";
  operatorLabel: string;
  userId?: string;
  username?: string;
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
  userId?: string;
  username?: string;
  ttlMs?: number;
}): string {
  const now = Date.now();
  const payload: ProductionSessionPayload = {
    role: "production",
    operatorLabel: (options?.operatorLabel || "Marcenaria CNC").trim().slice(0, 60) || "Marcenaria CNC",
    ...(options?.userId ? { userId: String(options.userId).trim().slice(0, 48) } : {}),
    ...(options?.username ? { username: String(options.username).trim().slice(0, 32) } : {}),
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
        ...(parsed.userId ? { userId: String(parsed.userId) } : {}),
        ...(parsed.username ? { username: String(parsed.username) } : {}),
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
  const bodyB64 = Buffer.from(JSON.stringify(payload), "utf-8").toString("base64url");
  const sig = signTokenPayload("staff", bodyB64, getStaffSigningSecret());
  return `${bodyB64}.${sig}`;
}

export function decodeSession(token: string): SessionPayload | null {
  try {
    const parts = String(token || "").split(".");
    if (parts.length !== 2 || !parts[0] || !parts[1]) return null;

    const [bodyB64, sig] = parts;
    const expectedSig = signTokenPayload("staff", bodyB64, getStaffSigningSecret());
    if (!constantTimeMatch(sig, expectedSig)) return null;

    const json = Buffer.from(bodyB64, "base64url").toString("utf-8");
    const parsed = JSON.parse(json);
    if (
      parsed &&
      parsed.email &&
      (parsed.role === "admin" || parsed.role === "seller" || parsed.role === "production") &&
      typeof parsed.expiresAt === "number" &&
      parsed.expiresAt > Date.now()
    ) {
      return parsed;
    }
    return null;
  } catch {
    return null;
  }
}

export function encodeCustomizationToken(orderId: string): string {
  const cleanId = String(orderId || "").trim();
  if (!cleanId) throw new Error("ID do orçamento obrigatório.");
  return crypto
    .createHmac("sha256", getCustomizationSigningSecret())
    .update(`customization:${cleanId}`)
    .digest("hex");
}

export function verifyCustomizationToken(orderId: string, token: string): boolean {
  try {
    const cleanId = String(orderId || "").trim();
    const cleanToken = String(token || "").trim();
    if (!cleanId || !/^[a-f0-9]{64}$/i.test(cleanToken)) return false;
    const expected = encodeCustomizationToken(cleanId);
    return crypto.timingSafeEqual(
      Buffer.from(cleanToken, "hex"),
      Buffer.from(expected, "hex")
    );
  } catch {
    return false;
  }
}

async function writeStaffSessionCookie(sessionPayload: SessionPayload): Promise<void> {
  const cookieStore = await cookies();
  const token = encodeSession(sessionPayload);

  cookieStore.set(AUTH_COOKIE_NAME, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    maxAge: 60 * 60 * 24 * 7,
    path: "/",
  });
  // Remove o antigo cookie estático inseguro em qualquer novo login
  cookieStore.delete(LEGACY_ADMIN_COOKIE);
}

export async function setAuthSession(user: WhitelistUser): Promise<void> {
  await writeStaffSessionCookie({
    userId: user.id,
    email: user.email,
    name: user.name,
    role: user.role,
    couponCode: user.couponCode,
    ...(user.linkedWorkshopUsername
      ? { linkedWorkshopUsername: user.linkedWorkshopUsername }
      : {}),
    expiresAt: Date.now() + 1000 * 60 * 60 * 24 * 7, // 7 dias
  });
}

export async function setAdminPasswordSession(): Promise<void> {
  await writeStaffSessionCookie({
    userId: ADMIN_MASTER_USER_ID,
    email: "admin@totempro.com.br",
    name: "Administrador Root",
    role: "admin",
    expiresAt: Date.now() + 1000 * 60 * 60 * 24 * 7, // 7 dias
  });
}

export async function clearAuthSession(): Promise<void> {
  const cookieStore = await cookies();
  cookieStore.delete(AUTH_COOKIE_NAME);
  cookieStore.delete(LEGACY_ADMIN_COOKIE);
}

export async function getAuthSession(): Promise<SessionPayload | null> {
  const cookieStore = await cookies();
  const token = cookieStore.get(AUTH_COOKIE_NAME)?.value;
  if (!token) return null;
  return decodeSession(token);
}

export async function verifyAdminAuthFromCookies(): Promise<boolean> {
  const session = await getAuthSession();
  return Boolean(session && session.role === "admin");
}

export async function getAuthorizedStaffSession(
  allowedRoles: Array<StaffRole> = ["admin"]
): Promise<SessionPayload | null> {
  const session = await getAuthSession();
  if (!session || !allowedRoles.includes(session.role)) return null;
  return session;
}

export async function setProductionSession(
  operatorLabel?: string,
  userMeta?: { userId?: string; username?: string }
): Promise<void> {
  const cookieStore = await cookies();
  const token = encodeProductionToken({
    operatorLabel,
    userId: userMeta?.userId,
    username: userMeta?.username,
  });
  cookieStore.set(PRODUCTION_COOKIE_NAME, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    maxAge: 60 * 60 * 24 * 30,
    path: "/",
  });
  cookieStore.delete(PRODUCTION_MANUAL_GATE_COOKIE);
}

export async function clearProductionSession(options?: {
  setManualGate?: boolean;
}): Promise<void> {
  const cookieStore = await cookies();
  cookieStore.delete(PRODUCTION_COOKIE_NAME);
  if (options?.setManualGate) {
    cookieStore.set(PRODUCTION_MANUAL_GATE_COOKIE, "1", {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      maxAge: 60 * 60 * 24,
      path: "/",
    });
  } else {
    cookieStore.delete(PRODUCTION_MANUAL_GATE_COOKIE);
  }
}

/**
 * Valida acesso ao PWA da Marcenaria (/producao e /api/production/*).
 * Aceita token isolado do usuário/operador da oficina OU sessão administrativa do escritório.
 */
export async function getProductionSessionFromCookies(): Promise<{
  authenticated: boolean;
  role: "production" | "admin";
  userKey: string;
  userId: string;
  username: string;
  operatorLabel: string;
} | null> {
  const cookieStore = await cookies();
  const prodRaw = cookieStore.get(PRODUCTION_COOKIE_NAME)?.value;
  if (prodRaw) {
    const decoded = decodeProductionToken(prodRaw);
    if (decoded) {
      const username = decoded.username || "";
      const userId = decoded.userId || "";
      const userKey = resolveProductionUserKey({
        role: "production",
        userId,
        username,
        operatorLabel: decoded.operatorLabel,
      });
      return {
        authenticated: true,
        role: "production",
        userKey,
        userId: userId || userKey,
        username: username || decoded.operatorLabel,
        operatorLabel: decoded.operatorLabel,
      };
    }
  }

  // Se o operador saiu explicitamente da Marcenaria para trocar de login, não reentra no Admin automaticamente
  const manualGate = cookieStore.get(PRODUCTION_MANUAL_GATE_COOKIE)?.value === "1";
  if (manualGate) {
    return null;
  }

  const staffSession = await getAuthSession();
  if (
    staffSession &&
    (staffSession.role === "admin" || staffSession.role === "production")
  ) {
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
    return {
      authenticated: true,
      role: staffSession.role,
      userKey,
      userId: staffSession.userId || (isAdmin ? "admin" : "google_prod"),
      username: linkedUsername || staffSession.email || (isAdmin ? "admin" : "marcenaria"),
      operatorLabel,
    };
  }

  return null;
}
