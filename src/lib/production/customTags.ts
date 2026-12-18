export type ProductionCustomTagIconKey =
  | "tag"
  | "wrench"
  | "qr"
  | "camera"
  | "cable"
  | "pinpad"
  | "monitor"
  | "printer"
  | "sparkles"
  | "alert"
  | "truck"
  | "ruler";

export type ProductionCustomTagTone =
  | "cyan"
  | "emerald"
  | "purple"
  | "indigo"
  | "amber"
  | "rose"
  | "slate";

export interface ProductionCardCustomTag {
  id: string;
  label: string;
  iconKey: ProductionCustomTagIconKey;
  tone: ProductionCustomTagTone;
  createdAt?: string;
  createdBy?: string;
}

export const CUSTOM_TAG_ICON_OPTIONS: Array<{
  key: ProductionCustomTagIconKey;
  label: string;
}> = [
  { key: "tag", label: "Etiqueta" },
  { key: "wrench", label: "CNC / Mont." },
  { key: "qr", label: "Leitor / QR" },
  { key: "camera", label: "Câmera" },
  { key: "pinpad", label: "Pinpad / POS" },
  { key: "cable", label: "Kit / Cabos" },
  { key: "ruler", label: "Medida CNC" },
  { key: "monitor", label: "Tela / Apoio" },
  { key: "printer", label: "Impressora" },
  { key: "truck", label: "Envio" },
  { key: "alert", label: "Atenção" },
  { key: "sparkles", label: "Detalhe" },
];

export const CUSTOM_TAG_TONE_OPTIONS: Array<{
  key: ProductionCustomTagTone;
  label: string;
  dotClass: string;
  pillClass: string;
}> = [
  {
    key: "cyan",
    label: "Azul Ciano",
    dotClass: "bg-cyan-400",
    pillClass:
      "bg-cyan-500/15 border-cyan-500/45 text-cyan-200 hover:ring-2 hover:ring-cyan-400/50",
  },
  {
    key: "emerald",
    label: "Verde",
    dotClass: "bg-emerald-400",
    pillClass:
      "bg-emerald-500/15 border-emerald-500/45 text-emerald-200 hover:ring-2 hover:ring-emerald-400/50",
  },
  {
    key: "purple",
    label: "Roxo",
    dotClass: "bg-purple-400",
    pillClass:
      "bg-purple-500/20 border-purple-400/55 text-purple-200 hover:ring-2 hover:ring-purple-400/50",
  },
  {
    key: "indigo",
    label: "Índigo",
    dotClass: "bg-indigo-400",
    pillClass:
      "bg-indigo-500/20 border-indigo-400/55 text-indigo-200 hover:ring-2 hover:ring-indigo-400/50",
  },
  {
    key: "amber",
    label: "Âmbar",
    dotClass: "bg-amber-400",
    pillClass:
      "bg-amber-500/20 border-amber-500/55 text-amber-200 hover:ring-2 hover:ring-amber-400/50",
  },
  {
    key: "rose",
    label: "Alerta",
    dotClass: "bg-rose-400",
    pillClass:
      "bg-rose-500/20 border-rose-500/55 text-rose-200 hover:ring-2 hover:ring-rose-400/50",
  },
  {
    key: "slate",
    label: "Discreto",
    dotClass: "bg-slate-400",
    pillClass:
      "bg-slate-800/90 border-slate-600/80 text-slate-200 hover:ring-2 hover:ring-slate-400/50",
  },
];

export const PRODUCTION_CUSTOM_TAG_PRESETS: Array<{
  label: string;
  iconKey: ProductionCustomTagIconKey;
  tone: ProductionCustomTagTone;
}> = [
  { label: "POS na lateral", iconKey: "pinpad", tone: "indigo" },
  { label: "Sem espaço pinpad", iconKey: "pinpad", tone: "slate" },
  { label: "Com Leitor QR", iconKey: "qr", tone: "purple" },
  { label: "Com Câmera", iconKey: "camera", tone: "purple" },
  { label: "Teclado & Mouse", iconKey: "wrench", tone: "cyan" },
  { label: "Furação Especial CNC", iconKey: "ruler", tone: "amber" },
  { label: "Kit Completo Extra", iconKey: "cable", tone: "emerald" },
  { label: "Conferir Medida Tela", iconKey: "alert", tone: "rose" },
];

const VALID_ICONS = new Set<ProductionCustomTagIconKey>(
  CUSTOM_TAG_ICON_OPTIONS.map((o) => o.key)
);
const VALID_TONES = new Set<ProductionCustomTagTone>(
  CUSTOM_TAG_TONE_OPTIONS.map((o) => o.key)
);

export function inferCustomTagDefaults(labelRaw: string): {
  iconKey: ProductionCustomTagIconKey;
  tone: ProductionCustomTagTone;
} {
  const low = String(labelRaw || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();

  if (low.includes("leitor") || low.includes("qr") || low.includes("codigo")) {
    return { iconKey: "qr", tone: "purple" };
  }
  if (low.includes("camera") || low.includes("webcam") || low.includes("brio")) {
    return { iconKey: "camera", tone: "purple" };
  }
  if (low.includes("pinpad") || low.includes("pos") || low.includes("maquininha")) {
    return { iconKey: "pinpad", tone: "indigo" };
  }
  if (
    low.includes("urgente") ||
    low.includes("errad") ||
    low.includes("atenc") ||
    low.includes("cuidado") ||
    low.includes("falta")
  ) {
    return { iconKey: "alert", tone: "rose" };
  }
  if (
    low.includes("medida") ||
    low.includes("mm") ||
    low.includes("furac") ||
    low.includes("rasgo") ||
    low.includes("cnc") ||
    low.includes("horizontal")
  ) {
    return { iconKey: "ruler", tone: "amber" };
  }
  if (
    low.includes("cabo") ||
    low.includes("kit") ||
    low.includes("cooler") ||
    low.includes("fonte") ||
    low.includes("regua")
  ) {
    return { iconKey: "cable", tone: "emerald" };
  }
  if (low.includes("impr") || low.includes("epson") || low.includes("elgin")) {
    return { iconKey: "printer", tone: "emerald" };
  }
  if (low.includes("tela") || low.includes("monitor") || low.includes("touch") || low.includes("vesa")) {
    return { iconKey: "monitor", tone: "cyan" };
  }
  if (low.includes("sedex") || low.includes("pac") || low.includes("coleta") || low.includes("retirada")) {
    return { iconKey: "truck", tone: "cyan" };
  }
  return { iconKey: "tag", tone: "cyan" };
}

export function resolveCustomTagToneStyle(tone?: string) {
  return (
    CUSTOM_TAG_TONE_OPTIONS.find((t) => t.key === tone) || CUSTOM_TAG_TONE_OPTIONS[0]
  );
}

export function createCustomTagItem(input: {
  label: string;
  iconKey?: ProductionCustomTagIconKey;
  tone?: ProductionCustomTagTone;
  createdBy?: string;
}): ProductionCardCustomTag | null {
  const cleanLabel = String(input.label || "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 44);
  if (!cleanLabel) return null;

  const inferred = inferCustomTagDefaults(cleanLabel);
  const iconKey =
    input.iconKey && VALID_ICONS.has(input.iconKey) ? input.iconKey : inferred.iconKey;
  const tone = input.tone && VALID_TONES.has(input.tone) ? input.tone : inferred.tone;

  return {
    id: `ctag_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
    label: cleanLabel,
    iconKey,
    tone,
    createdAt: new Date().toISOString(),
    ...(input.createdBy ? { createdBy: String(input.createdBy).slice(0, 48) } : {}),
  };
}

export function normalizeProductionCustomTags(raw: unknown): ProductionCardCustomTag[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: ProductionCardCustomTag[] = [];

  for (let i = 0; i < raw.length && out.length < 16; i++) {
    const item = raw[i];
    if (!item || typeof item !== "object") continue;
    const cleanLabel = String((item as any).label || "")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 44);
    if (!cleanLabel) continue;

    const dedupKey = cleanLabel
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase();
    if (seen.has(dedupKey)) continue;
    seen.add(dedupKey);

    const inferred = inferCustomTagDefaults(cleanLabel);
    const rawIcon = String((item as any).iconKey || "") as ProductionCustomTagIconKey;
    const rawTone = String((item as any).tone || "") as ProductionCustomTagTone;

    out.push({
      id: String((item as any).id || `ctag_${i}_${dedupKey.slice(0, 8)}`).slice(0, 48),
      label: cleanLabel,
      iconKey: VALID_ICONS.has(rawIcon) ? rawIcon : inferred.iconKey,
      tone: VALID_TONES.has(rawTone) ? rawTone : inferred.tone,
      ...(typeof (item as any).createdAt === "string"
        ? { createdAt: String((item as any).createdAt).slice(0, 40) }
        : {}),
      ...(typeof (item as any).createdBy === "string"
        ? { createdBy: String((item as any).createdBy).slice(0, 48) }
        : {}),
    });
  }

  return out;
}
