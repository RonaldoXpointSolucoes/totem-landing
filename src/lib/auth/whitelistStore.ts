import fs from "node:fs";
import path from "node:path";
import { APPWRITE_CONFIG } from "@/lib/appwrite/config";
import { getServerDatabases } from "@/lib/appwrite/server";
import {
  APP_SETTINGS_COLLECTION_ID,
  ensureAppSettingsCollection,
} from "@/modules/shipping/correiosSettingsPersistence";

export type WhitelistUserRole = "admin" | "seller" | "production";

export interface WhitelistUser {
  id: string;
  email: string;
  name: string;
  avatarUrl?: string;
  role: WhitelistUserRole;
  linkedWorkshopUsername?: string;
  couponCode?: string;
  discountPercent?: number; // Ex: 10 para 10%
  commissionPercent?: number; // Ex: 8 para 8%
  pixKey?: string;
  phone?: string;
  status: "active" | "inactive";
  createdAt: string;
  totalSalesCents?: number;
  totalCommissionCents?: number;
}

const DATA_DIR = path.join(process.cwd(), "src", "data");
const WHITELIST_FILE = path.join(DATA_DIR, "whitelist_users.json");

// Usuários iniciais com permissão garantida
const DEFAULT_WHITELIST: WhitelistUser[] = [
  {
    id: "user-admin-ronaldo",
    email: "ronaldo.xpointsolucoes@gmail.com",
    name: "Ronaldo Clemente",
    avatarUrl: "",
    role: "admin",
    status: "active",
    createdAt: "2026-10-01T10:00:00.000Z",
  },
  {
    id: "user-admin-root",
    email: "xpointengenharia@gmail.com",
    name: "X-Point Engenharia",
    avatarUrl: "",
    role: "admin",
    status: "active",
    createdAt: "2026-10-01T10:00:00.000Z",
  },
  {
    id: "user-admin-dev",
    email: "admin@totempro.com.br",
    name: "Administrador TotemPro",
    avatarUrl: "",
    role: "admin",
    status: "active",
    createdAt: "2026-10-01T10:00:00.000Z",
  },
  {
    id: "user-seller-demo",
    email: "vendedor@totempro.com.br",
    name: "Carlos Vendedor",
    avatarUrl: "",
    role: "seller",
    couponCode: "CARLOS10",
    discountPercent: 10,
    commissionPercent: 8,
    pixKey: "11988887777",
    phone: "(11) 98888-7777",
    status: "active",
    createdAt: "2026-10-05T14:00:00.000Z",
    totalSalesCents: 99000,
    totalCommissionCents: 7920,
  },
];

export const GOOGLE_WHITELIST_DOC_ID = "google_whitelist_users";
const CACHE_TTL_MS = 12_000;
let cachedWhitelistUsers: WhitelistUser[] | null = null;
let cachedWhitelistAtMs = 0;

function hasUsableAppwriteServerConfig(): boolean {
  const key = (
    process.env.APPWRITE_API_KEY !== undefined
      ? process.env.APPWRITE_API_KEY
      : APPWRITE_CONFIG.apiKey || ""
  ).trim();
  return Boolean(key && !key.includes("placeholder"));
}

function normalizeRole(raw: unknown): WhitelistUserRole {
  if (raw === "admin" || raw === "seller" || raw === "production") return raw;
  return "production";
}

function normalizeUserRecord(raw: any): WhitelistUser | null {
  if (!raw || typeof raw !== "object") return null;
  const email = String(raw.email || "").trim().toLowerCase();
  if (!email || !email.includes("@")) return null;
  const role = normalizeRole(raw.role);
  const linked = String(raw.linkedWorkshopUsername || "").trim().toLowerCase();
  return {
    id: String(raw.id || `usr_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`),
    email,
    name: String(raw.name || email.split("@")[0]).trim(),
    ...(raw.avatarUrl ? { avatarUrl: String(raw.avatarUrl).trim() } : {}),
    role,
    ...(linked ? { linkedWorkshopUsername: linked } : {}),
    ...(raw.couponCode ? { couponCode: String(raw.couponCode).trim().toUpperCase() } : {}),
    ...(raw.discountPercent !== undefined ? { discountPercent: Number(raw.discountPercent) } : {}),
    ...(raw.commissionPercent !== undefined ? { commissionPercent: Number(raw.commissionPercent) } : {}),
    ...(raw.pixKey ? { pixKey: String(raw.pixKey).trim() } : {}),
    ...(raw.phone ? { phone: String(raw.phone).trim() } : {}),
    status: raw.status === "inactive" ? "inactive" : "active",
    createdAt: raw.createdAt ? String(raw.createdAt) : new Date().toISOString(),
    totalSalesCents: Number(raw.totalSalesCents) || 0,
    totalCommissionCents: Number(raw.totalCommissionCents) || 0,
  };
}

function normalizeUsersList(raw: unknown): WhitelistUser[] {
  if (!Array.isArray(raw)) return DEFAULT_WHITELIST.map((u) => ({ ...u }));
  const seenEmails = new Set<string>();
  const out: WhitelistUser[] = [];
  for (const item of raw) {
    const normalized = normalizeUserRecord(item);
    if (!normalized || seenEmails.has(normalized.email)) continue;
    seenEmails.add(normalized.email);
    out.push(normalized);
  }
  return out.length > 0 ? out : DEFAULT_WHITELIST.map((u) => ({ ...u }));
}

function readLocalStorage(): WhitelistUser[] {
  try {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }

    if (!fs.existsSync(WHITELIST_FILE)) {
      fs.writeFileSync(WHITELIST_FILE, JSON.stringify(DEFAULT_WHITELIST, null, 2), "utf-8");
      return DEFAULT_WHITELIST.map((u) => ({ ...u }));
    }

    const content = fs.readFileSync(WHITELIST_FILE, "utf-8");
    const parsed = JSON.parse(content);
    if (Array.isArray(parsed) && parsed.length > 0) {
      return normalizeUsersList(parsed);
    }
    return DEFAULT_WHITELIST.map((u) => ({ ...u }));
  } catch (err) {
    console.error("Erro ao ler whitelist_users.json:", err);
    return DEFAULT_WHITELIST.map((u) => ({ ...u }));
  }
}

function saveLocalStorage(users: WhitelistUser[]): void {
  try {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
    fs.writeFileSync(WHITELIST_FILE, JSON.stringify(users, null, 2), "utf-8");
  } catch (err) {
    console.error("Erro ao salvar whitelist_users.json:", err);
  }
}

export function invalidateWhitelistCache(): void {
  cachedWhitelistUsers = null;
  cachedWhitelistAtMs = 0;
}

async function persistUsersToAppwrite(users: WhitelistUser[]): Promise<void> {
  if (!hasUsableAppwriteServerConfig()) return;
  try {
    const ready = await ensureAppSettingsCollection();
    if (!ready) return;

    const db = getServerDatabases();
    const updatedAt = new Date().toISOString();
    const payload = {
      key: GOOGLE_WHITELIST_DOC_ID,
      value_json: JSON.stringify({ users, updatedAt }),
      updated_at: updatedAt,
    };

    try {
      await db.updateDocument(
        APPWRITE_CONFIG.databaseId,
        APP_SETTINGS_COLLECTION_ID,
        GOOGLE_WHITELIST_DOC_ID,
        payload
      );
    } catch (err: any) {
      if (err?.code !== 404 && err?.type !== "document_not_found") {
        throw err;
      }
      await db.createDocument(
        APPWRITE_CONFIG.databaseId,
        APP_SETTINGS_COLLECTION_ID,
        GOOGLE_WHITELIST_DOC_ID,
        payload
      );
    }
  } catch (err) {
    console.error("Erro ao persistir Google Whitelist no Appwrite:", err);
  }
}

async function ensureStorage(): Promise<WhitelistUser[]> {
  if (cachedWhitelistUsers && Date.now() - cachedWhitelistAtMs < CACHE_TTL_MS) {
    return cachedWhitelistUsers.map((u) => ({ ...u }));
  }

  if (hasUsableAppwriteServerConfig()) {
    try {
      const ready = await ensureAppSettingsCollection();
      if (ready) {
        const db = getServerDatabases();
        const doc = await db.getDocument(
          APPWRITE_CONFIG.databaseId,
          APP_SETTINGS_COLLECTION_ID,
          GOOGLE_WHITELIST_DOC_ID
        );
        if (doc?.value_json) {
          const parsed = JSON.parse(String(doc.value_json));
          const normalized = normalizeUsersList(parsed?.users || parsed);
          cachedWhitelistUsers = normalized;
          cachedWhitelistAtMs = Date.now();
          saveLocalStorage(normalized);
          return normalized.map((u) => ({ ...u }));
        }
      }
    } catch (err: any) {
      if (err?.code !== 404 && err?.type !== "document_not_found") {
        console.warn("[WHITELIST] Falha ao consultar Appwrite, usando fallback local:", err?.message || err);
      }
    }
  }

  const localUsers = readLocalStorage();
  cachedWhitelistUsers = localUsers;
  cachedWhitelistAtMs = Date.now();
  // Semeia no Appwrite caso ainda não exista documento persistido
  if (hasUsableAppwriteServerConfig()) {
    await persistUsersToAppwrite(localUsers);
  }
  return localUsers.map((u) => ({ ...u }));
}

async function saveStorage(users: WhitelistUser[]): Promise<void> {
  const normalized = normalizeUsersList(users);
  cachedWhitelistUsers = normalized;
  cachedWhitelistAtMs = Date.now();
  saveLocalStorage(normalized);
  await persistUsersToAppwrite(normalized);
}

export async function getWhitelistUsers(options?: {
  forceRefresh?: boolean;
}): Promise<WhitelistUser[]> {
  if (options?.forceRefresh) {
    invalidateWhitelistCache();
  }
  return ensureStorage();
}

export async function findUserByEmail(email: string): Promise<WhitelistUser | null> {
  const users = await ensureStorage();
  const normalized = email.trim().toLowerCase();
  return users.find((u) => u.email.trim().toLowerCase() === normalized) || null;
}

export async function findUserByCoupon(couponCode: string): Promise<WhitelistUser | null> {
  const users = await ensureStorage();
  const normalized = couponCode.trim().toUpperCase();
  return users.find((u) => u.couponCode?.trim().toUpperCase() === normalized && u.status === "active") || null;
}

export async function addWhitelistUser(
  user: Omit<WhitelistUser, "id" | "createdAt">
): Promise<{ ok: boolean; user?: WhitelistUser; error?: string }> {
  const users = await getWhitelistUsers({ forceRefresh: true });
  const normalizedEmail = String(user.email || "").trim().toLowerCase();

  if (!normalizedEmail || !normalizedEmail.includes("@")) {
    return { ok: false, error: "E-mail do Google inválido." };
  }

  if (users.some((u) => u.email.toLowerCase() === normalizedEmail)) {
    return { ok: false, error: `O e-mail ${normalizedEmail} já está cadastrado na whitelist.` };
  }

  const normalizedRole = normalizeRole(user.role);

  if (normalizedRole === "seller" && user.couponCode) {
    const normalizedCoupon = user.couponCode.trim().toUpperCase();
    if (users.some((u) => u.couponCode?.toUpperCase() === normalizedCoupon)) {
      return { ok: false, error: `O cupom ${normalizedCoupon} já está em uso por outro vendedor.` };
    }
  }

  const cleanLinkedWorkshop = String(user.linkedWorkshopUsername || "")
    .trim()
    .toLowerCase();

  const newUser: WhitelistUser = {
    ...user,
    id: `usr_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
    email: normalizedEmail,
    name: String(user.name || "").trim() || normalizedEmail.split("@")[0],
    role: normalizedRole,
    ...(cleanLinkedWorkshop ? { linkedWorkshopUsername: cleanLinkedWorkshop } : {}),
    couponCode:
      normalizedRole === "seller" && user.couponCode
        ? user.couponCode.trim().toUpperCase()
        : undefined,
    discountPercent: user.discountPercent !== undefined ? Math.max(1, Math.min(100, user.discountPercent)) : 10,
    commissionPercent: user.commissionPercent !== undefined ? Math.max(1, Math.min(100, user.commissionPercent)) : 8,
    status: user.status || "active",
    createdAt: new Date().toISOString(),
    totalSalesCents: 0,
    totalCommissionCents: 0,
  };

  users.unshift(newUser);
  await saveStorage(users);
  return { ok: true, user: newUser };
}

export async function updateWhitelistUser(
  id: string,
  updates: Partial<WhitelistUser>
): Promise<{ ok: boolean; user?: WhitelistUser; error?: string }> {
  const users = await getWhitelistUsers({ forceRefresh: true });
  const index = users.findIndex((u) => u.id === id);

  if (index === -1) {
    return { ok: false, error: "Usuário não encontrado." };
  }

  const nextUpdates: Partial<WhitelistUser> = { ...updates };

  if (nextUpdates.email !== undefined) {
    const cleanEmail = String(nextUpdates.email).trim().toLowerCase();
    if (!cleanEmail || !cleanEmail.includes("@")) {
      return { ok: false, error: "E-mail do Google inválido." };
    }
    const emailConflict = users.find((u) => u.id !== id && u.email.toLowerCase() === cleanEmail);
    if (emailConflict) {
      return { ok: false, error: `O e-mail ${cleanEmail} já pertence a outro acesso.` };
    }
    nextUpdates.email = cleanEmail;
  }

  if (nextUpdates.role !== undefined) {
    nextUpdates.role = normalizeRole(nextUpdates.role);
  }

  if (nextUpdates.linkedWorkshopUsername !== undefined) {
    const cleanLinked = String(nextUpdates.linkedWorkshopUsername || "").trim().toLowerCase();
    nextUpdates.linkedWorkshopUsername = cleanLinked || undefined;
  }

  if (nextUpdates.couponCode) {
    const normalizedCoupon = nextUpdates.couponCode.trim().toUpperCase();
    const existing = users.find((u) => u.id !== id && u.couponCode?.toUpperCase() === normalizedCoupon);
    if (existing) {
      return { ok: false, error: `O cupom ${normalizedCoupon} já está em uso por outro vendedor.` };
    }
    nextUpdates.couponCode = normalizedCoupon;
  }

  const merged: WhitelistUser = { ...users[index], ...nextUpdates };
  if (!merged.linkedWorkshopUsername) {
    delete merged.linkedWorkshopUsername;
  }

  users[index] = merged;
  await saveStorage(users);
  return { ok: true, user: users[index] };
}

export async function deleteWhitelistUser(id: string): Promise<boolean> {
  const users = await getWhitelistUsers({ forceRefresh: true });
  const filtered = users.filter((u) => u.id !== id);
  if (filtered.length === users.length) return false;
  await saveStorage(filtered);
  return true;
}
