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

export const PRODUCTION_SETTINGS_DOC_ID = "production_workshop_config";

export interface ProductionWorkshopConfig {
  pin: string;
  boardTitle: string;
  columns: ProductionStageColumnDef[];
  teamMembers: ProductionTeamMember[];
  updatedAt: string;
  updatedBy?: string;
}

const CACHE_TTL_MS = 15_000;
let cachedWorkshopConfig: ProductionWorkshopConfig | null = null;
let cachedWorkshopAtMs = 0;

function getFallbackPin(): string {
  return (process.env.PRODUCTION_PIN || "cnc2026").trim() || "cnc2026";
}

function getDefaultWorkshopConfig(): ProductionWorkshopConfig {
  return {
    pin: getFallbackPin(),
    boardTitle: "Linha de Produção — Marcenaria CNC",
    columns: PRODUCTION_STAGE_COLUMNS.map((c) => ({ ...c })),
    teamMembers: [],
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
  if (
    !options?.forceRefresh &&
    cachedWorkshopConfig &&
    Date.now() - cachedWorkshopAtMs < CACHE_TTL_MS
  ) {
    return cachedWorkshopConfig;
  }

  const fallback = cachedWorkshopConfig || getDefaultWorkshopConfig();
  if (!hasUsableAppwriteServerConfig()) {
    cachedWorkshopConfig = fallback;
    cachedWorkshopAtMs = Date.now();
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
        updatedAt: String(parsed.updatedAt || new Date().toISOString()),
        updatedBy: parsed.updatedBy ? String(parsed.updatedBy) : "Admin",
      };
      cachedWorkshopConfig = normalized;
      cachedWorkshopAtMs = Date.now();
      return normalized;
    }
  } catch (err: any) {
    if (err?.code !== 404 && err?.type !== "document_not_found") {
      console.warn("[PRODUCTION_CONFIG] Erro ao carregar PIN da oficina:", err?.message || err);
    }
  }

  cachedWorkshopConfig = fallback;
  cachedWorkshopAtMs = Date.now();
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
    updatedAt: new Date().toISOString(),
    updatedBy: actor,
  };

  cachedWorkshopConfig = merged;
  cachedWorkshopAtMs = Date.now();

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
