import {
  TeamAvatarColorId,
  getTeamAvatarPalette,
} from "./productionTeam";

export interface ProductionWorkshopUserPublic {
  id: string;
  username: string;
  displayName: string;
  role: string;
  avatarColor: TeamAvatarColorId;
  accentHex: string;
  hasCustomPin: boolean;
  active: boolean;
  createdAt: string;
  updatedAt?: string;
}

export interface ProductionWorkshopUser extends ProductionWorkshopUserPublic {
  pinHash?: string;
}

export interface ProductionUserPreferences {
  collapsedColumns: Record<string, boolean>;
  theme?: "light" | "dark";
  compactMode?: boolean;
  updatedAt: string;
}

export const DEFAULT_WORKSHOP_USERS: ReadonlyArray<ProductionWorkshopUserPublic> = [
  {
    id: "u_ronaldo",
    username: "ronaldo",
    displayName: "Ronaldo Clemente",
    role: "Projeto & Engenharia",
    avatarColor: "indigo",
    accentHex: "#6366f1",
    hasCustomPin: false,
    active: true,
    createdAt: "2026-12-01T10:00:00.000Z",
  },
  {
    id: "u_paulo",
    username: "paulo",
    displayName: "Paulo",
    role: "Pré-produção / Corte",
    avatarColor: "amber",
    accentHex: "#f59e0b",
    hasCustomPin: false,
    active: true,
    createdAt: "2026-12-01T10:00:00.000Z",
  },
  {
    id: "u_ivan",
    username: "ivan",
    displayName: "Ivan",
    role: "Em Produção (CNC)",
    avatarColor: "emerald",
    accentHex: "#10b981",
    hasCustomPin: false,
    active: true,
    createdAt: "2026-12-01T10:00:00.000Z",
  },
  {
    id: "u_daniela",
    username: "daniela",
    displayName: "Daniela Campos",
    role: "Atendimento / Expedição",
    avatarColor: "cyan",
    accentHex: "#06b6d4",
    hasCustomPin: false,
    active: true,
    createdAt: "2026-12-01T10:00:00.000Z",
  },
  {
    id: "u_bancada",
    username: "bancada",
    displayName: "Bancada Geral CNC",
    role: "Chão de Fábrica Compartilhado",
    avatarColor: "teal",
    accentHex: "#14b8a6",
    hasCustomPin: false,
    active: true,
    createdAt: "2026-12-01T10:00:00.000Z",
  },
];

export function normalizeWorkshopUsername(raw: string): string {
  return String(raw || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9._-]+/g, "_")
    .replace(/^[_.-]+|[_.-]+$/g, "")
    .slice(0, 32);
}

export function resolveProductionUserKey(params: {
  role?: string;
  userId?: string;
  username?: string;
  operatorLabel?: string;
}): string {
  const uid = String(params.userId || "").trim();
  if (uid) return `user:${uid.toLowerCase().slice(0, 48)}`;
  const uname = normalizeWorkshopUsername(params.username || "");
  if (uname) return `uname:${uname}`;
  const op = normalizeWorkshopUsername(params.operatorLabel || "bancada");
  return `${params.role === "admin" ? "staff" : "op"}:${op || "bancada"}`;
}

export function buildWorkshopUserFromInput(
  input: Partial<ProductionWorkshopUser> & { displayName?: string; name?: string; username?: string }
): ProductionWorkshopUser {
  const displayName =
    String(input.displayName || input.name || input.username || "Operador CNC")
      .trim()
      .slice(0, 60) || "Operador CNC";
  const username =
    normalizeWorkshopUsername(input.username || displayName) ||
    `op_${Date.now().toString(36).slice(-4)}`;
  const palette = getTeamAvatarPalette(input.avatarColor);
  const id = String(input.id || "").trim() || `u_${username}`;
  const pinHash =
    typeof input.pinHash === "string" && input.pinHash.trim()
      ? input.pinHash.trim()
      : undefined;

  return {
    id,
    username,
    displayName,
    role: String(input.role || "Operador / Marcenaria").trim().slice(0, 50) || "Operador / Marcenaria",
    avatarColor: palette.id,
    accentHex: palette.hex,
    pinHash,
    hasCustomPin: Boolean(pinHash),
    active: input.active !== false,
    createdAt: input.createdAt ? String(input.createdAt) : new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };
}

export function normalizeWorkshopUsers(raw: unknown): ProductionWorkshopUser[] {
  if (!Array.isArray(raw) || raw.length === 0) {
    return DEFAULT_WORKSHOP_USERS.map((u) => ({ ...u }));
  }
  const seen = new Set<string>();
  const out: ProductionWorkshopUser[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const built = buildWorkshopUserFromInput(item as any);
    if (seen.has(built.username)) continue;
    seen.add(built.username);
    out.push(built);
  }
  // Garante sempre acesso de fallback `bancada` se todos tiverem sido removidos
  if (out.length === 0) {
    return DEFAULT_WORKSHOP_USERS.map((u) => ({ ...u }));
  }
  return out;
}

export function toPublicWorkshopUser(user: ProductionWorkshopUser): ProductionWorkshopUserPublic {
  return {
    id: user.id,
    username: user.username,
    displayName: user.displayName,
    role: user.role,
    avatarColor: user.avatarColor,
    accentHex: user.accentHex,
    hasCustomPin: Boolean(user.pinHash || user.hasCustomPin),
    active: user.active !== false,
    createdAt: user.createdAt,
    updatedAt: user.updatedAt,
  };
}

export function normalizeUserPreferencesRecord(
  raw: unknown
): Record<string, ProductionUserPreferences> {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  const out: Record<string, ProductionUserPreferences> = {};
  for (const [k, v] of Object.entries(raw as Record<string, any>)) {
    const cleanKey = String(k || "").trim().slice(0, 80);
    if (!cleanKey || !v || typeof v !== "object") continue;
    const collapsedColumns: Record<string, boolean> = {};
    if (v.collapsedColumns && typeof v.collapsedColumns === "object") {
      for (const [colKey, flag] of Object.entries(v.collapsedColumns)) {
        if (typeof flag === "boolean") {
          collapsedColumns[String(colKey).slice(0, 60)] = flag;
        }
      }
    }
    out[cleanKey] = {
      collapsedColumns,
      ...(v.theme === "light" || v.theme === "dark" ? { theme: v.theme } : {}),
      ...(typeof v.compactMode === "boolean" ? { compactMode: v.compactMode } : {}),
      updatedAt: v.updatedAt ? String(v.updatedAt) : new Date().toISOString(),
    };
  }
  return out;
}
