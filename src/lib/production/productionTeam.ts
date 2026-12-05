export type TeamAvatarColorId =
  | "cyan"
  | "emerald"
  | "amber"
  | "indigo"
  | "rose"
  | "purple"
  | "orange"
  | "teal";

export interface TeamAvatarPalette {
  id: TeamAvatarColorId;
  label: string;
  hex: string;
  chipClass: string;
}

export const TEAM_AVATAR_PALETTES: ReadonlyArray<TeamAvatarPalette> = [
  {
    id: "cyan",
    label: "Ciano",
    hex: "#06b6d4",
    chipClass: "bg-cyan-500/20 text-cyan-200 border-cyan-400/50",
  },
  {
    id: "emerald",
    label: "Esmeralda",
    hex: "#10b981",
    chipClass: "bg-emerald-500/20 text-emerald-200 border-emerald-400/50",
  },
  {
    id: "amber",
    label: "Âmbar",
    hex: "#f59e0b",
    chipClass: "bg-amber-500/20 text-amber-200 border-amber-400/50",
  },
  {
    id: "indigo",
    label: "Índigo",
    hex: "#6366f1",
    chipClass: "bg-indigo-500/20 text-indigo-200 border-indigo-400/50",
  },
  {
    id: "rose",
    label: "Rosa",
    hex: "#f43f5e",
    chipClass: "bg-rose-500/20 text-rose-200 border-rose-400/50",
  },
  {
    id: "purple",
    label: "Roxo",
    hex: "#a855f7",
    chipClass: "bg-purple-500/20 text-purple-200 border-purple-400/50",
  },
  {
    id: "orange",
    label: "Laranja",
    hex: "#f97316",
    chipClass: "bg-orange-500/20 text-orange-200 border-orange-400/50",
  },
  {
    id: "teal",
    label: "Verde-Água",
    hex: "#14b8a6",
    chipClass: "bg-teal-500/20 text-teal-200 border-teal-400/50",
  },
];

export interface ProductionTeamMember {
  id: string;
  name: string;
  shortName: string;
  role: string;
  avatarColor: TeamAvatarColorId;
  accentHex: string;
  dailyHours: number;
  efficiencyFactor: number;
  defaultStages: string[];
  active: boolean;
  createdAt: string;
  updatedAt?: string;
}

export interface ProductionCardAssignee {
  memberId: string;
  name: string;
  shortName?: string;
  role?: string;
  accentHex?: string;
  assignedAt: string;
}

export interface WorkTimerSession {
  id: string;
  startedAt: string;
  endedAt: string;
  durationMs: number;
  stageKey: string;
  stageTitle: string;
  memberId?: string;
  memberName?: string;
  note?: string;
}

export interface ProductionWorkTimerState {
  startedAt: string | null;
  runningSince: string | null;
  accumulatedActiveMs: number;
  completedAt?: string | null;
  activeMemberId?: string | null;
  activeMemberName?: string | null;
  sessions: WorkTimerSession[];
}

export function getTeamAvatarPalette(colorId?: string): TeamAvatarPalette {
  const found = TEAM_AVATAR_PALETTES.find((p) => p.id === colorId);
  return found || TEAM_AVATAR_PALETTES[0];
}

export function computeMemberInitials(name: string): string {
  const cleaned = String(name || "")
    .trim()
    .replace(/\s+/g, " ");
  if (!cleaned) return "OP";
  const parts = cleaned.split(" ").filter(Boolean);
  if (parts.length === 1) {
    return parts[0].slice(0, 2).toUpperCase();
  }
  return `${parts[0][0] || ""}${parts[1][0] || ""}`.toUpperCase();
}

export function slugifyMemberId(name: string): string {
  const base = String(name || "membro")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 28);
  return `tm_${base || "op"}`;
}

export function buildTeamMemberFromInput(
  input: Partial<ProductionTeamMember> & { name: string }
): ProductionTeamMember {
  const cleanName = String(input.name || "Operador")
    .trim()
    .slice(0, 60);
  const palette = getTeamAvatarPalette(input.avatarColor);
  const rawDailyHours = Number(input.dailyHours);
  const dailyHours =
    Number.isFinite(rawDailyHours) && rawDailyHours >= 1 && rawDailyHours <= 24
      ? Math.round(rawDailyHours * 10) / 10
      : 8;
  const rawEff = Number(input.efficiencyFactor);
  const efficiencyFactor =
    Number.isFinite(rawEff) && rawEff >= 0.3 && rawEff <= 3.0
      ? Math.round(rawEff * 100) / 100
      : 1.0;

  const shortName = String(input.shortName || "").trim()
    ? String(input.shortName).trim().slice(0, 4).toUpperCase()
    : computeMemberInitials(cleanName);

  const defaultStages = Array.isArray(input.defaultStages)
    ? input.defaultStages.map((s) => String(s || "").trim()).filter(Boolean)
    : [];

  return {
    id: String(input.id || "").trim() || `${slugifyMemberId(cleanName)}_${Date.now().toString(36).slice(-4)}`,
    name: cleanName || "Operador CNC",
    shortName,
    role: String(input.role || "Marcenaria / CNC").trim().slice(0, 50) || "Marcenaria / CNC",
    avatarColor: palette.id,
    accentHex: palette.hex,
    dailyHours,
    efficiencyFactor,
    defaultStages,
    active: input.active !== false,
    createdAt: input.createdAt ? String(input.createdAt) : new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };
}

export function normalizeProductionTeamMembers(raw: unknown): ProductionTeamMember[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: ProductionTeamMember[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object" || !String((item as any).name || "").trim()) {
      continue;
    }
    const built = buildTeamMemberFromInput(item as any);
    if (seen.has(built.id)) continue;
    seen.add(built.id);
    out.push(built);
  }
  return out;
}

export function sanitizeCardAssignees(raw: unknown): ProductionCardAssignee[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: ProductionCardAssignee[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const memberId = String((item as any).memberId || "").trim();
    const name = String((item as any).name || "").trim().slice(0, 60);
    if (!memberId || !name || seen.has(memberId)) continue;
    seen.add(memberId);
    out.push({
      memberId,
      name,
      shortName: String((item as any).shortName || computeMemberInitials(name)).slice(0, 4),
      role: (item as any).role ? String((item as any).role).slice(0, 50) : undefined,
      accentHex: (item as any).accentHex ? String((item as any).accentHex).slice(0, 20) : undefined,
      assignedAt: (item as any).assignedAt
        ? String((item as any).assignedAt)
        : new Date().toISOString(),
    });
  }
  return out;
}
