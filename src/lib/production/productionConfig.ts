import crypto from "node:crypto";
import { APPWRITE_CONFIG } from "@/lib/appwrite/config";
import { getServerDatabases } from "@/lib/appwrite/server";
import {
  APP_SETTINGS_COLLECTION_ID,
  ensureAppSettingsCollection,
} from "@/modules/shipping/correiosSettingsPersistence";
import {
  PRODUCTION_STAGE_COLUMNS,
  ProductionStageColumnDef,
  normalizeProductionColumns,
} from "./productionStages";
import {
  ProductionTeamMember,
  normalizeProductionTeamMembers,
} from "./productionTeam";
import {
  DEFAULT_WORKSHOP_USERS,
  ProductionUserPreferences,
  ProductionWorkshopUser,
  buildWorkshopUserFromInput,
  normalizeUserPreferencesRecord,
  normalizeWorkshopUsername,
  normalizeWorkshopUsers,
} from "./productionUsers";

export const PRODUCTION_SETTINGS_DOC_ID = "production_workshop_config";

export interface ProductionWorkshopConfig {
  pin: string;
  boardTitle: string;
  columns: ProductionStageColumnDef[];
  teamMembers: ProductionTeamMember[];
  workshopUsers: ProductionWorkshopUser[];
  updatedAt: string;
  updatedBy?: string;
}

const CACHE_TTL_MS = 120_000;

interface CachedUserPrefsEntry {
  prefs: ProductionUserPreferences;
  atMs: number;
  localAuthoritativeUntilMs: number;
}

interface GlobalProductionConfigState {
  cachedWorkshopConfig: ProductionWorkshopConfig | null;
  cachedWorkshopAtMs: number;
  userPrefsMemoryCache: Map<string, CachedUserPrefsEntry>;
}

function getGlobalProdConfigState(): GlobalProductionConfigState {
  const g = globalThis as unknown as {
    __totemProductionConfigSingleton?: GlobalProductionConfigState;
  };
  if (!g.__totemProductionConfigSingleton) {
    g.__totemProductionConfigSingleton = {
      cachedWorkshopConfig: null,
      cachedWorkshopAtMs: 0,
      userPrefsMemoryCache: new Map(),
    };
  }
  return g.__totemProductionConfigSingleton;
}

function getFallbackPin(): string {
  return (process.env.PRODUCTION_PIN || "cnc2026").trim() || "cnc2026";
}

function getDefaultWorkshopConfig(): ProductionWorkshopConfig {
  return {
    pin: getFallbackPin(),
    boardTitle: "Linha de Produção — Marcenaria CNC",
    columns: PRODUCTION_STAGE_COLUMNS.map((c) => ({ ...c })),
    teamMembers: [],
    workshopUsers: DEFAULT_WORKSHOP_USERS.map((u) => ({ ...u })),
    updatedAt: new Date(0).toISOString(),
    updatedBy: "Sistema Padrão",
  };
}

function hasUsableAppwriteServerConfig(): boolean {
  const key = (
    process.env.APPWRITE_API_KEY !== undefined
      ? process.env.APPWRITE_API_KEY
      : APPWRITE_CONFIG.apiKey || ""
  ).trim();
  return Boolean(key && !key.includes("placeholder"));
}

/**
 * Comparação segura de PIN em tempo constante contra ataques de timing.
 */
export function verifyCandidatePinConstantTime(
  candidatePin: string,
  expectedPin: string
): boolean {
  const candidateClean = String(candidatePin || "").trim();
  const expectedClean = String(expectedPin || "").trim();
  if (!candidateClean || !expectedClean) return false;

  const candidateBuf = Buffer.from(candidateClean, "utf-8");
  const expectedBuf = Buffer.from(expectedClean, "utf-8");
  if (candidateBuf.length !== expectedBuf.length) return false;
  return crypto.timingSafeEqual(candidateBuf, expectedBuf);
}

/**
 * Carrega o PIN e configurações da Marcenaria persistidos em `app_settings`.
 */
export async function loadProductionWorkshopConfig(options?: {
  forceRefresh?: boolean;
}): Promise<ProductionWorkshopConfig> {
  const state = getGlobalProdConfigState();
  if (
    !options?.forceRefresh &&
    state.cachedWorkshopConfig &&
    Date.now() - state.cachedWorkshopAtMs < CACHE_TTL_MS
  ) {
    return state.cachedWorkshopConfig;
  }

  const fallback = state.cachedWorkshopConfig || getDefaultWorkshopConfig();
  if (!hasUsableAppwriteServerConfig()) {
    state.cachedWorkshopConfig = fallback;
    state.cachedWorkshopAtMs = Date.now();
    return fallback;
  }

  try {
    const ready = await ensureAppSettingsCollection();
    if (!ready) return fallback;

    const db = getServerDatabases();
    const doc = await db.getDocument(
      APPWRITE_CONFIG.databaseId,
      APP_SETTINGS_COLLECTION_ID,
      PRODUCTION_SETTINGS_DOC_ID
    );
    if (!doc?.value_json) return fallback;

    const parsed = JSON.parse(String(doc.value_json));
    if (parsed && typeof parsed === "object" && typeof parsed.pin === "string" && parsed.pin.trim()) {
      const normalized: ProductionWorkshopConfig = {
        pin: parsed.pin.trim(),
        boardTitle:
          typeof parsed.boardTitle === "string" && parsed.boardTitle.trim()
            ? parsed.boardTitle.trim()
            : "Linha de Produção — Marcenaria CNC",
        columns: normalizeProductionColumns(parsed.columns),
        teamMembers: normalizeProductionTeamMembers(parsed.teamMembers),
        workshopUsers: normalizeWorkshopUsers(parsed.workshopUsers),
        updatedAt: String(parsed.updatedAt || new Date().toISOString()),
        updatedBy: parsed.updatedBy ? String(parsed.updatedBy) : "Admin",
      };
      state.cachedWorkshopConfig = normalized;
      state.cachedWorkshopAtMs = Date.now();
      return normalized;
    }
  } catch (err: any) {
    if (err?.code !== 404 && err?.type !== "document_not_found") {
      console.warn("[PRODUCTION_CONFIG] Erro ao carregar PIN da oficina:", err?.message || err);
    }
  }

  state.cachedWorkshopConfig = fallback;
  state.cachedWorkshopAtMs = Date.now();
  return fallback;
}

/**
 * Persiste novo PIN/título da Marcenaria no Appwrite (`app_settings`).
 */
export async function saveProductionWorkshopConfig(
  next: Partial<ProductionWorkshopConfig>,
  actor = "Admin"
): Promise<ProductionWorkshopConfig> {
  const current = await loadProductionWorkshopConfig({ forceRefresh: true });
  const nextPin = typeof next.pin === "string" ? next.pin.trim() : current.pin;

  if (!nextPin || nextPin.length < 4) {
    throw new Error("O PIN da Marcenaria deve ter pelo menos 4 caracteres.");
  }

  const merged: ProductionWorkshopConfig = {
    pin: nextPin,
    boardTitle:
      typeof next.boardTitle === "string" && next.boardTitle.trim()
        ? next.boardTitle.trim().slice(0, 80)
        : current.boardTitle,
    columns: next.columns
      ? normalizeProductionColumns(next.columns)
      : normalizeProductionColumns(current.columns),
    teamMembers: next.teamMembers
      ? normalizeProductionTeamMembers(next.teamMembers)
      : normalizeProductionTeamMembers(current.teamMembers),
    workshopUsers: next.workshopUsers
      ? normalizeWorkshopUsers(next.workshopUsers)
      : normalizeWorkshopUsers(current.workshopUsers),
    updatedAt: new Date().toISOString(),
    updatedBy: actor,
  };

  const state = getGlobalProdConfigState();
  state.cachedWorkshopConfig = merged;
  state.cachedWorkshopAtMs = Date.now();

  if (!hasUsableAppwriteServerConfig()) {
    return merged;
  }

  const ready = await ensureAppSettingsCollection();
  if (!ready) return merged;

  const db = getServerDatabases();
  const payload = {
    key: PRODUCTION_SETTINGS_DOC_ID,
    value_json: JSON.stringify(merged),
    updated_at: merged.updatedAt,
  };

  try {
    await db.updateDocument(
      APPWRITE_CONFIG.databaseId,
      APP_SETTINGS_COLLECTION_ID,
      PRODUCTION_SETTINGS_DOC_ID,
      payload
    );
  } catch (err: any) {
    if (err?.code !== 404 && err?.type !== "document_not_found") {
      throw err;
    }
    await db.createDocument(
      APPWRITE_CONFIG.databaseId,
      APP_SETTINGS_COLLECTION_ID,
      PRODUCTION_SETTINGS_DOC_ID,
      payload
    );
  }

  return merged;
}

export async function saveProductionColumns(
  columns: ReadonlyArray<Partial<ProductionStageColumnDef>>,
  actor = "Marcenaria / Gestão",
  boardTitle?: string
): Promise<ProductionWorkshopConfig> {
  return saveProductionWorkshopConfig(
    {
      columns: normalizeProductionColumns(columns),
      ...(typeof boardTitle === "string" && boardTitle.trim()
        ? { boardTitle: boardTitle.trim() }
        : {}),
    },
    actor
  );
}

export async function saveProductionTeamMembers(
  teamMembers: ReadonlyArray<Partial<ProductionTeamMember> & { name: string }>,
  actor = "Marcenaria / Gestão"
): Promise<ProductionWorkshopConfig> {
  return saveProductionWorkshopConfig(
    {
      teamMembers: normalizeProductionTeamMembers(teamMembers),
    },
    actor
  );
}

export async function verifyWorkshopPin(candidatePin: string): Promise<boolean> {
  const config = await loadProductionWorkshopConfig({ forceRefresh: true });
  return verifyCandidatePinConstantTime(candidatePin, config.pin);
}

export function hashWorkshopUserPin(plainPin: string): string {
  const clean = String(plainPin || "").trim();
  if (clean.length < 3) {
    throw new Error("A senha/PIN pessoal deve ter pelo menos 3 caracteres.");
  }
  const salt = crypto.randomBytes(16).toString("hex");
  const hash = crypto.scryptSync(clean, salt, 32).toString("hex");
  return `scrypt:${salt}:${hash}`;
}

export function verifyWorkshopUserPinHash(candidatePin: string, storedHash: string): boolean {
  const clean = String(candidatePin || "").trim();
  const raw = String(storedHash || "").trim();
  if (!clean || !raw.startsWith("scrypt:")) return false;
  const parts = raw.split(":");
  if (parts.length !== 3 || !parts[1] || !parts[2]) return false;
  try {
    const derived = crypto.scryptSync(clean, parts[1], 32);
    const expected = Buffer.from(parts[2], "hex");
    return derived.length === expected.length && crypto.timingSafeEqual(derived, expected);
  } catch {
    return false;
  }
}

export async function authenticateProductionWorkshopLogin(params: {
  username?: string;
  pin: string;
  operatorLabel?: string;
}): Promise<{
  ok: boolean;
  status: number;
  error?: string;
  user?: ProductionWorkshopUser;
}> {
  const config = await loadProductionWorkshopConfig({ forceRefresh: true });
  const candidatePin = String(params.pin || "").trim();
  const rawUserInput = String(params.username || "").trim();
  const normUsername = normalizeWorkshopUsername(rawUserInput);

  if (!candidatePin) {
    return { ok: false, status: 400, error: "Informe o PIN ou senha para acessar." };
  }

  const users = normalizeWorkshopUsers(config.workshopUsers);
  let targetUser: ProductionWorkshopUser | undefined;

  if (!normUsername || normUsername === "geral") {
    targetUser =
      users.find((u) => u.username === "bancada") ||
      users[users.length - 1];
  } else {
    targetUser = users.find(
      (u) =>
        u.username === normUsername ||
        normalizeWorkshopUsername(u.displayName) === normUsername ||
        u.id.toLowerCase() === rawUserInput.toLowerCase()
    );
    if (!targetUser) {
      return {
        ok: false,
        status: 401,
        error: `Login "${rawUserInput}" não encontrado. Escolha um usuário da lista ou crie após entrar.`,
      };
    }
  }

  if (targetUser && targetUser.active === false) {
    return {
      ok: false,
      status: 403,
      error: `O login "${targetUser.displayName}" está desativado.`,
    };
  }

  if (targetUser?.pinHash) {
    const personalValid = verifyWorkshopUserPinHash(candidatePin, targetUser.pinHash);
    if (!personalValid) {
      return {
        ok: false,
        status: 401,
        error: `Senha/PIN pessoal incorreto para ${targetUser.displayName}.`,
      };
    }
  } else {
    const sharedValid = verifyCandidatePinConstantTime(candidatePin, config.pin);
    if (!sharedValid) {
      return {
        ok: false,
        status: 401,
        error: "PIN da Marcenaria incorreto. Solicite ao escritório.",
      };
    }
  }

  const resolvedUser =
    targetUser ||
    buildWorkshopUserFromInput({
      id: "u_bancada",
      username: "bancada",
      displayName: String(params.operatorLabel || "Bancada Geral CNC"),
      role: "Chão de Fábrica",
    });

  return { ok: true, status: 200, user: resolvedUser };
}

export async function saveProductionWorkshopUsers(
  workshopUsers: ReadonlyArray<ProductionWorkshopUser>,
  actor = "Marcenaria / Gestão"
): Promise<ProductionWorkshopConfig> {
  return saveProductionWorkshopConfig(
    {
      workshopUsers: normalizeWorkshopUsers(workshopUsers),
    },
    actor
  );
}

function getUserPreferencesDocId(userKey: string): string {
  const hash = crypto
    .createHash("sha256")
    .update(String(userKey || "op:bancada").trim().toLowerCase())
    .digest("hex")
    .slice(0, 20);
  return `prod_prefs_${hash}`;
}

export async function loadProductionUserPreferences(
  userKey: string,
  options?: { forceRefresh?: boolean }
): Promise<ProductionUserPreferences> {
  const state = getGlobalProdConfigState();
  const cleanKey = String(userKey || "op:bancada").trim().toLowerCase();
  const cached = state.userPrefsMemoryCache.get(cleanKey);
  const now = Date.now();

  // Se houve gravação local recente neste servidor, nunca permite que uma leitura antiga sobrescreva o estado em memória
  if (cached && cached.localAuthoritativeUntilMs > now) {
    return cached.prefs;
  }

  if (!options?.forceRefresh && cached && now - cached.atMs < CACHE_TTL_MS) {
    return cached.prefs;
  }

  const emptyPrefs: ProductionUserPreferences = {
    collapsedColumns: {},
    updatedAt: new Date(0).toISOString(),
  };

  if (!hasUsableAppwriteServerConfig()) {
    return cached?.prefs || emptyPrefs;
  }

  try {
    const ready = await ensureAppSettingsCollection();
    if (!ready) return cached?.prefs || emptyPrefs;

    const db = getServerDatabases();
    const docId = getUserPreferencesDocId(cleanKey);
    const doc = await db.getDocument(
      APPWRITE_CONFIG.databaseId,
      APP_SETTINGS_COLLECTION_ID,
      docId
    );
    if (doc?.value_json) {
      const parsed = JSON.parse(String(doc.value_json));
      const normMap = normalizeUserPreferencesRecord({ [cleanKey]: parsed });
      const resolved = normMap[cleanKey] || emptyPrefs;
      const freshAfterRead = state.userPrefsMemoryCache.get(cleanKey);
      if (freshAfterRead && freshAfterRead.localAuthoritativeUntilMs > Date.now()) {
        return freshAfterRead.prefs;
      }
      state.userPrefsMemoryCache.set(cleanKey, {
        prefs: resolved,
        atMs: Date.now(),
        localAuthoritativeUntilMs: 0,
      });
      return resolved;
    }
  } catch (err: any) {
    if (err?.code === 404 || err?.type === "document_not_found") {
      if (!cached) {
        state.userPrefsMemoryCache.set(cleanKey, {
          prefs: emptyPrefs,
          atMs: Date.now(),
          localAuthoritativeUntilMs: 0,
        });
      }
    } else {
      console.warn(
        "[PRODUCTION_PREFS] Erro ao carregar preferências do usuário:",
        err?.message || err
      );
    }
  }

  return cached?.prefs || emptyPrefs;
}

export async function saveProductionUserPreferences(
  userKey: string,
  patch: Partial<ProductionUserPreferences> & { replaceCollapsedColumns?: boolean }
): Promise<ProductionUserPreferences> {
  const state = getGlobalProdConfigState();
  const cleanKey = String(userKey || "op:bancada").trim().toLowerCase();
  const cachedEntry = state.userPrefsMemoryCache.get(cleanKey);
  const current = cachedEntry
    ? cachedEntry.prefs
    : await loadProductionUserPreferences(cleanKey, { forceRefresh: false });

  const nextCollapsed: Record<string, boolean> = patch.replaceCollapsedColumns
    ? {}
    : { ...current.collapsedColumns };
  if (patch.collapsedColumns && typeof patch.collapsedColumns === "object") {
    for (const [colKey, val] of Object.entries(patch.collapsedColumns)) {
      if (typeof val === "boolean") {
        nextCollapsed[String(colKey).slice(0, 60)] = val;
      }
    }
  }

  const merged: ProductionUserPreferences = {
    collapsedColumns: nextCollapsed,
    ...(patch.theme === "light" || patch.theme === "dark"
      ? { theme: patch.theme }
      : current.theme
      ? { theme: current.theme }
      : {}),
    ...(typeof patch.compactMode === "boolean"
      ? { compactMode: patch.compactMode }
      : typeof current.compactMode === "boolean"
      ? { compactMode: current.compactMode }
      : {}),
    updatedAt: new Date().toISOString(),
  };

  // Grava write-through imediatamente em memória com escudo de autoridade de 60s
  state.userPrefsMemoryCache.set(cleanKey, {
    prefs: merged,
    atMs: Date.now(),
    localAuthoritativeUntilMs: Date.now() + 60_000,
  });

  if (!hasUsableAppwriteServerConfig()) {
    return merged;
  }

  const persistToAppwrite = async () => {
    const ready = await ensureAppSettingsCollection();
    if (!ready) return;

    const db = getServerDatabases();
    const docId = getUserPreferencesDocId(cleanKey);
    const latestInMem = state.userPrefsMemoryCache.get(cleanKey)?.prefs || merged;
    const payload = {
      key: docId,
      value_json: JSON.stringify(latestInMem),
      updated_at: latestInMem.updatedAt,
    };

    try {
      await db.updateDocument(
        APPWRITE_CONFIG.databaseId,
        APP_SETTINGS_COLLECTION_ID,
        docId,
        payload
      );
    } catch (err: any) {
      if (err?.code === 404 || err?.type === "document_not_found") {
        await db.createDocument(
          APPWRITE_CONFIG.databaseId,
          APP_SETTINGS_COLLECTION_ID,
          docId,
          payload
        );
      } else {
        throw err;
      }
    }
  };

  try {
    let saved = false;
    for (const delay of [0, 350, 900]) {
      if (delay > 0) await new Promise((r) => setTimeout(r, delay));
      try {
        await persistToAppwrite();
        saved = true;
        break;
      } catch (err: any) {
        const code = Number(err?.code || err?.status || 0);
        if (code >= 400 && code < 500 && code !== 408 && code !== 429) {
          throw err;
        }
      }
    }
    if (!saved) {
      void (async () => {
        for (const bgDelay of [2500, 6000]) {
          await new Promise((r) => setTimeout(r, bgDelay));
          try {
            await persistToAppwrite();
            return;
          } catch {}
        }
      })();
    }
  } catch (err: any) {
    console.warn("[PRODUCTION_PREFS] Aviso ao persistir preferências:", err?.message || err);
  }

  return merged;
}
