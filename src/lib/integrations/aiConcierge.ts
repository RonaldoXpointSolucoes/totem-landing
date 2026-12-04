import { timingSafeEqual } from "node:crypto";
import { siteConfig } from "@/config/site";
import {
  getAppwriteCatalog,
  getOrderWithDetails,
  listAllOrdersAdmin,
} from "@/lib/appwrite/server";
import { findUserByCoupon } from "@/lib/auth/whitelistStore";
import { createSharedCart } from "@/lib/cart/sharedCartStore";
import { syncCustomerToAppwrite } from "@/lib/customers/customerAppwrite";
import {
  normalizePhone,
  upsertCustomerFromConcierge,
} from "@/lib/customers/customerStore";
import { SharedCartPrefillPayload } from "@/types/sharedCart";
import { COMMERCIAL_WHATSAPP_API_KEY } from "@/lib/notifications/whatsappNotifier";
import { getAllLocalOrders } from "@/lib/orders/orderStore";
import {
  checkoutStatusToken,
  translateMercadoPagoStatusDetail,
} from "@/lib/payments/mercadoPago";
import { refreshMercadoPagoOrder } from "@/lib/payments/mercadoPagoStore";
import {
  CABINET_MODELS,
  COLOR_OPTIONS,
  HOMOLOGATED_MONITORS,
  HOMOLOGATED_PRINTERS,
  HOMOLOGATED_READERS,
} from "@/modules/catalog/catalogData";
import {
  calculateKitTotalCents,
  doesKitIncludeMonitor,
  doesKitIncludePrinter,
  getEffectiveKitItems,
  isItemKit,
  mergeServerCatalogKitItems,
  resolveKitEquipmentSummary,
} from "@/modules/catalog/kitDefaults";
import { calculateSelectiveCouponDiscount } from "@/modules/pricing/couponEngine";
import {
  ASSEMBLY_SERVICE_PRICE_CENTS,
  calculateTotemPrice,
  formatBRL,
  simulateMercadoPagoCardBreakdown,
} from "@/modules/pricing/pricingEngine";
import { calculateShippingQuotes } from "@/modules/shipping";
import type {
  BarcodeReaderOption,
  CabinetModel,
  ColorOption,
  MonitorOption,
  PrinterOption,
} from "@/types/catalog";

export interface CatalogSnapshot {
  cabinetModels: CabinetModel[];
  colors: ColorOption[];
  monitors: MonitorOption[];
  printers: PrinterOption[];
  barcodeReaders: BarcodeReaderOption[];
  source: string;
}

export interface ConciergeQuoteInput {
  modelQuery?: string;
  colorQuery?: string;
  monitorQuery?: string;
  cutoutMonitorQuery?: string;
  printerQuery?: string;
  readerQuery?: string;
  purchaseMode?: "cabinet" | "kit" | null;
  removedKitItemIds?: string[];
  kitItems?: Array<{ id?: string; name?: string; selected?: boolean; category?: string }>;
  includeAssemblyService?: boolean;
  quantity?: number;
  cep?: string;
  couponCode?: string;
  title?: string;
  generateShareLink?: boolean;
  siteUrl?: string;
}

export const CONFIGURATOR_BLUEPRINT_STEPS = [
  {
    step: 1,
    key: "formato",
    title: "Escolha do Formato do Gabinete (MDF 15mm MaDeFibra BP — Corte Router CNC)",
    options: ["Gabinete de Parede (cabinet-wall)", "Gabinete de Balcão (cabinet-countertop)", "Gabinete de Piso (cabinet-floor)"],
  },
  {
    step: 2,
    key: "acabamento",
    title: "Escolha do Acabamento / Cor",
    options: ["Branco TX (sem acréscimo)", "Preto TX (+ acréscimo do catálogo)", "Black & White Dual-Tone (+ acréscimo do catálogo)"],
  },
  {
    step: 3,
    key: "modalidade",
    title: "Modalidade de Compra: Apenas Gabinete vs Gabinete + Kit de Montagem",
    modalities: [
      {
        id: "cabinet",
        label: "Quero APENAS o Gabinete (Furação Grátis + R$ 0,00)",
        rule: "Cliente já possui ou comprará monitor, impressora e leitor à parte. Selecionar monitor/impressora/leitor nesta modalidade gera APENAS o recorte CNC exato no MDF (+ R$ 0,00) — NÃO acompanha tela nem eletrônicos!",
        shipsAs: "Chassi em MDF CNC com recortes exatos para seus equipamentos",
      },
      {
        id: "kit",
        label: "Quero Gabinete + Kit de Montagem",
        rule: "Acompanha os equipamentos e acessórios ativos do Kit selecionado. IMPORTANTE: Todo Kit é enviado DESMONTADO por padrão (caixas lacradas com parafusos e guia de montagem, mão de obra R$ 0,00). Para ir 100% Montado, Cabeado e Testado de Fábrica (Plug & Play), o cliente deve selecionar o serviço opcional de Montagem Completa (+ R$ 999,00).",
        customizationRule: "O cliente pode adicionar ou remover peças individuais do Kit (ex: remover Impressora Térmica, manter apenas PC/Monitor All-in-One ou acessórios). Se remover monitor ou impressora do Kit, informa seu modelo próprio apenas para furação CNC grátis (+ R$ 0,00).",
      },
    ],
  },
  {
    step: 4,
    key: "impressora",
    title: "Impressora Térmica 80mm (Berço e Rasgo CNC Grátis para Homologadas)",
    rule: "Homologadas padrão (ex: Tectoy Q4, Epson TM-T20) sem custo de furação. Impressora fora do padrão: adaptação sob medidas com taxa de R$ 150,00 (Bematech MP4200HS incompatível por formato arredondado).",
  },
  {
    step: 5,
    key: "leitor",
    title: "Leitor de Código de Barras / QR Code 2D (+ R$ 0,00)",
    rule: "Gabinete liso (sem leitor) ou janela angular frontal com acrílico cristal 2mm (+ R$ 0,00).",
  },
  {
    step: 6,
    key: "revisao",
    title: "Revisão Final, Frete por CEP e Pagamento (PIX ou Cartão em até 10x)",
    rule: "Projeto CNC totalmente personalizado com alteração estrutural possui taxa de R$ 850,00.",
  },
];

export const ENGINEERING_CUSTOM_FEES = [
  { id: "factory_assembly", label: "Serviço de Montagem Completa em Fábrica (Plug & Play — apenas Kits)", priceCents: ASSEMBLY_SERVICE_PRICE_CENTS },
  { id: "custom_printer_cutout", label: "Adaptação de berço/recorte para impressora não homologada", priceCents: 15000 },
  { id: "custom_cnc_project", label: "Projeto CNC estrutural totalmente personalizado", priceCents: 85000 },
];

const ORDER_STATUS_LABELS_PT: Record<string, string> = {
  awaiting_payment: "Aguardando pagamento",
  paid: "Pagamento confirmado — Liberado para corte CNC",
  in_production: "Em fabricação na X-Point (Corte CNC / Pintura / Conferência)",
  ready: "Pronto para despacho / retirada",
  shipped: "Despachado / Em transporte",
  delivered: "Entregue",
  cancelled: "Cancelado",
};

function normalizeText(value?: string | null): string {
  return String(value || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();
}

export function isConciergeRequestAuthorized(req: Request): boolean {
  const headerKey =
    req.headers.get("x-api-key") ||
    req.headers.get("apikey") ||
    req.headers.get("authorization")?.replace(/^Bearer\s+/i, "") ||
    "";
  const provided = headerKey.trim();
  if (!provided) return false;

  const candidates = [
    process.env.CHATBOOT_INTEGRATION_SECRET,
    process.env.WHATSAPP_COMMERCIAL_API_KEY,
    COMMERCIAL_WHATSAPP_API_KEY,
  ]
    .map((v) => String(v || "").trim())
    .filter(Boolean);

  for (const expected of candidates) {
    const a = Buffer.from(provided);
    const b = Buffer.from(expected);
    if (a.length === b.length && timingSafeEqual(a, b)) {
      return true;
    }
  }
  return false;
}

export async function loadLiveCatalogWithFallback(): Promise<CatalogSnapshot> {
  try {
    const live = await getAppwriteCatalog();
    if (live && Array.isArray(live.cabinetModels) && live.cabinetModels.length > 0) {
      return {
        cabinetModels: live.cabinetModels as CabinetModel[],
        colors: (live.colors || COLOR_OPTIONS) as ColorOption[],
        monitors: (live.monitors || HOMOLOGATED_MONITORS) as MonitorOption[],
        printers: (live.printers || HOMOLOGATED_PRINTERS) as PrinterOption[],
        barcodeReaders: (live.barcodeReaders || HOMOLOGATED_READERS) as BarcodeReaderOption[],
        source: "appwrite_live",
      };
    }
  } catch (err) {
    console.warn("[aiConcierge] Fallback para catálogo estático:", (err as Error)?.message);
  }

  return {
    cabinetModels: CABINET_MODELS,
    colors: COLOR_OPTIONS,
    monitors: HOMOLOGATED_MONITORS,
    printers: HOMOLOGATED_PRINTERS,
    barcodeReaders: HOMOLOGATED_READERS,
    source: "static_fallback",
  };
}

export function resolveCabinetModel(
  catalog: Pick<CatalogSnapshot, "cabinetModels">,
  query?: string | null
): CabinetModel {
  const models = catalog.cabinetModels.filter((m) => m.active !== false);
  const q = normalizeText(query);
  if (!q) return models[0] || CABINET_MODELS[0];

  const exact = models.find(
    (m) =>
      normalizeText(m.id) === q ||
      normalizeText(m.slug) === q ||
      normalizeText(m.name) === q
  );
  if (exact) return exact;

  if (q.includes("parede") || q.includes("wall")) {
    const m = models.find((x) => normalizeText(x.slug).includes("wall") || normalizeText(x.name).includes("parede"));
    if (m) return m;
  }
  if (q.includes("balcao") || q.includes("mesa") || q.includes("counter")) {
    const m = models.find(
      (x) =>
        normalizeText(x.slug).includes("counter") ||
        normalizeText(x.name).includes("balcao") ||
        normalizeText(x.name).includes("mesa")
    );
    if (m) return m;
  }
  if (q.includes("piso") || q.includes("chao") || q.includes("totem de chao") || q.includes("floor") || q.includes("pe")) {
    const m = models.find(
      (x) =>
        normalizeText(x.slug).includes("floor") ||
        normalizeText(x.name).includes("piso") ||
        normalizeText(x.name).includes("chao")
    );
    if (m) return m;
  }

  return models.find((m) => normalizeText(m.name).includes(q)) || models[0] || CABINET_MODELS[0];
}

export function resolveColorOption(
  catalog: Pick<CatalogSnapshot, "colors">,
  query?: string | null
): ColorOption {
  const colors = catalog.colors.filter((c) => c.active !== false);
  const q = normalizeText(query);
  const defaultWhite =
    colors.find((c) => normalizeText(c.slug).includes("white") || normalizeText(c.name).includes("branco")) ||
    colors[0] ||
    COLOR_OPTIONS[0];
  if (!q) return defaultWhite;

  const exact = colors.find(
    (c) =>
      normalizeText(c.id) === q ||
      normalizeText(c.slug) === q ||
      normalizeText(c.name) === q
  );
  if (exact) return exact;

  if (q.includes("black-white") || q.includes("black white") || q.includes("bicolor") || (q.includes("preto") && q.includes("branco"))) {
    const bw = colors.find(
      (c) =>
        normalizeText(c.slug).includes("black-white") ||
        normalizeText(c.name).includes("black white") ||
        normalizeText(c.name).includes("bicolor")
    );
    if (bw) return bw;
  }
  if (q.includes("preto") || q.includes("black")) {
    const blk = colors.find(
      (c) => normalizeText(c.slug) === "color-black" || (normalizeText(c.name).includes("preto") && !normalizeText(c.name).includes("branco"))
    );
    if (blk) return blk;
  }
  if (q.includes("branco") || q.includes("white")) {
    return defaultWhite;
  }

  return colors.find((c) => normalizeText(c.name).includes(q)) || defaultWhite;
}

function findOptionalEquipment<T extends { id: string; slug?: string; brand?: string; model?: string; displayName: string }>(
  list: T[],
  query?: string | null,
  preferKit = false
): T | null {
  const q = normalizeText(query);
  if (!q || q === "nenhum" || q === "sem" || q === "none" || q === "apenas gabinete") {
    return null;
  }
  const active = list.filter((item: any) => item.active !== false);
  const exact = active.find(
    (item) => normalizeText(item.id) === q || normalizeText(item.slug) === q || normalizeText(item.displayName) === q
  );
  if (exact) return exact;

  if (preferKit && (q.includes("kit") || q.includes("completo") || q.includes("all in one") || q.includes("all-in-one"))) {
    const kit = active.find((item: any) => isItemKit(item));
    if (kit) return kit;
  }

  const tokens = q.split(/\s+/).filter((t) => t.length >= 2);
  let best: T | null = null;
  let bestScore = 0;
  for (const item of active) {
    const hay = normalizeText(`${item.displayName} ${item.brand || ""} ${item.model || ""}`);
    let score = 0;
    for (const tk of tokens) {
      if (hay.includes(tk)) score += tk.length;
    }
    if (score > bestScore) {
      bestScore = score;
      best = item;
    }
  }
  return bestScore > 0 ? best : null;
}

function matchesKitRemovalToken(sub: { id?: string; name?: string; category?: string }, rawToken: string): boolean {
  const token = normalizeText(rawToken);
  if (!token) return false;
  const subId = normalizeText(sub.id);
  const subName = normalizeText(sub.name);
  const subCat = normalizeText(sub.category);

  if (subId === token) return true;
  if (subName && subName.includes(token)) return true;

  if ((token === "impressora" || token === "printer" || token === "sem impressora") && (subCat === "printer" || subId === "kit-imp-001")) {
    return true;
  }
  if ((token === "monitor" || token === "tela" || token === "pc" || token === "computador" || token === "all in one" || token === "sem monitor") && (subCat === "monitor" || subId.startsWith("kit-monitor"))) {
    return true;
  }
  if ((token.includes("cooler") || token.includes("ventilacao") || token.includes("exaust")) && subId.includes("cool")) {
    return true;
  }
  if ((token.includes("botao") || token.includes("liga")) && subId.includes("bot")) {
    return true;
  }
  if ((token.includes("regua") || token.includes("tomada")) && subId.includes("reg")) {
    return true;
  }
  if ((token.includes("cabo") && token.includes("energia")) && subId.includes("cab-energia")) {
    return true;
  }
  if (token.includes("parafuso") && subId.includes("par")) {
    return true;
  }
  if (token.includes("organizador") && subId.includes("org")) {
    return true;
  }
  if ((token.includes("fio") || token.includes("conector")) && subId.includes("fio-con")) {
    return true;
  }
  if (token.includes("c14") && subId === "kit-c14") {
    return true;
  }
  if ((token.includes("acessorio") || token.includes("eletrico")) && subCat === "accessory") {
    return true;
  }
  return false;
}

export function resolveKitMonitorWithCustomFlags(
  baseKit: MonitorOption,
  params?: {
    removedKitItemIds?: string[];
    kitItems?: Array<{ id?: string; name?: string; selected?: boolean; category?: string }>;
  }
): MonitorOption {
  const effective = getEffectiveKitItems(baseKit);
  const removedTokens = Array.isArray(params?.removedKitItemIds)
    ? params!.removedKitItemIds.map((t) => String(t || "").trim()).filter(Boolean)
    : [];

  const explicitFlags = Array.isArray(params?.kitItems) ? params!.kitItems : [];

  const mergedInput = effective.map((sub) => {
    const removedByToken = removedTokens.some((tok) => matchesKitRemovalToken(sub, tok));
    const explicitMatch = explicitFlags.find(
      (f) =>
        (f.id && normalizeText(f.id) === normalizeText(sub.id)) ||
        (f.name && normalizeText(f.name) === normalizeText(sub.name))
    );
    const resolvedSelected = explicitMatch
      ? Boolean(explicitMatch.selected)
      : removedByToken
      ? false
      : sub.selected !== false;
    return {
      id: sub.id,
      name: sub.name,
      category: sub.category,
      selected: resolvedSelected,
    };
  });

  return mergeServerCatalogKitItems(baseKit, mergedInput);
}

export function buildConfiguratorUrl(params: {
  siteUrl?: string;
  modelSlug?: string;
  colorSlug?: string;
  step?: number;
  purchaseMode?: "cabinet" | "kit" | null;
  monitorId?: string | null;
  removedKitItemIds?: string[];
  cutoutMonitorId?: string | null;
  printerId?: string | null;
  readerId?: string | null;
  includeAssemblyService?: boolean;
}): string {
  const base = (params.siteUrl || siteConfig.url || "https://totem.xpointsolucoes.com.br").replace(/\/$/, "");
  const search = new URLSearchParams();
  search.set("modelo", params.modelSlug || "cabinet-wall");
  search.set("etapa", String(params.step || 1));
  if (params.colorSlug) search.set("cor", params.colorSlug);
  if (params.purchaseMode) search.set("modo", params.purchaseMode);
  if (params.monitorId) search.set("monitor", params.monitorId);
  if (Array.isArray(params.removedKitItemIds) && params.removedKitItemIds.length > 0) {
    search.set("kitRemovidos", params.removedKitItemIds.join(","));
  }
  if (params.cutoutMonitorId) search.set("recorteMonitor", params.cutoutMonitorId);
  if (params.printerId) search.set("impressora", params.printerId);
  if (params.readerId) search.set("leitor", params.readerId);
  if (params.includeAssemblyService && params.purchaseMode === "kit") {
    search.set("montagem", "1");
  }
  return `${base}/monte-seu-totem?${search.toString()}`;
}

function canonicalModelParam(model: CabinetModel): string {
  if (model.slug && String(model.slug).startsWith("cabinet-")) return model.slug;
  return model.id || model.slug || "cabinet-wall";
}

function canonicalColorParam(color: ColorOption): string {
  if (color.slug && String(color.slug).startsWith("color-")) return color.slug;
  return color.id || color.slug || "color-white";
}

export function buildTotemKnowledgeMarkdownFromCatalog(catalog: CatalogSnapshot): string {
  const baseUrl = siteConfig.url.replace(/\/$/, "");
  const whiteColor = resolveColorOption(catalog, "branco");

  const lines: string[] = [
    "# Catálogo Oficial Totem Pro — X-Point Soluções (Dados Ao Vivo)",
    "",
    "> Operação Digital 24/7 (Autoatendimento Online): O cliente pode orçar, configurar o totem em 3D, calcular frete real por CEP, gerar link da montagem e fechar pedidos com PIX ou Cartão 24 horas por dia, 7 dias por semana pelo WhatsApp Comercial ou pelo site oficial.",
    `> Site Configurador Oficial: ${baseUrl}/monte-seu-totem?modelo=cabinet-wall&etapa=1&cor=color-white`,
    `> Fonte de dados: ${catalog.source} | Atualizado em: ${new Date().toISOString()}`,
    "",
    "## 1. Modelos de Gabinete em MDF 15mm MaDeFibra BP — Corte Router CNC",
  ];

  for (const model of catalog.cabinetModels.filter((m) => m.active !== false)) {
    const breakdown = calculateTotemPrice({ cabinet: model, color: whiteColor });
    const dims = model.dimensions;
    const dimText = dims
      ? `${dims.heightMm}mm (A) x ${dims.widthMm}mm (L) x ${dims.depthMm}mm (P)${dims.weightKg ? ` | ~${dims.weightKg}kg` : ""}`
      : "Medidas industriais CNC sob especificação oficial";
    const directUrl = buildConfiguratorUrl({
      modelSlug: canonicalModelParam(model),
      colorSlug: canonicalColorParam(whiteColor),
      step: 1,
    });

    lines.push(
      `### ${model.name} (\`${canonicalModelParam(model)}\`)`,
      `- **À vista no PIX (Gabinete cor padrão Branco):** ${formatBRL(breakdown.pixTotalPriceCents)}`,
      `- **Cartão de Crédito (1x protegido):** ${formatBRL(breakdown.cardTotalPriceCents)} | **Em 10x:** 10x de ${formatBRL(breakdown.card10xInstallmentCents)} (total ${formatBRL(breakdown.card10xTotalPriceCents)})`,
      `- **Dimensões e peso:** ${dimText}`,
      `- **Descrição técnica:** ${model.description || "Gabinete em MDF 15mm de alta densidade (MaDeFibra BP) usinado com Corte Router CNC de precisão e furação VESA 75/100."}`,
      `- **Link direto configurador:** ${directUrl}`,
      ""
    );
  }

  lines.push("## 2. Cores e Acabamentos Eletrostáticos");
  for (const color of catalog.colors.filter((c) => c.active !== false)) {
    const adj = Number(color.priceAdjustmentCents || 0);
    lines.push(
      `- **${color.name}** (\`${color.slug}\`): ${adj > 0 ? `+ ${formatBRL(adj)} sobre o modelo base` : "Incluso (sem acréscimo)"}`
    );
  }
  lines.push("");

  lines.push("## 3. Modalidades de Compra (Passo 3): Apenas Gabinete vs Gabinete + Kit de Montagem");
  lines.push(
    "- **OPÇÃO A — Quero APENAS o Gabinete (Furação Grátis + R$ 0,00):** O cliente já tem ou comprará tela/impressora/leitor à parte. Escolher qualquer monitor homologado nesta modalidade soma **+ R$ 0,00** (vai APENAS a usinagem/corte CNC e furação VESA exata — **NÃO acompanha monitor/PC/impressora**). Ex: Gabinete de Parede Branco apenas gabinete = **R$ 990,00 no PIX**.",
    "- **OPÇÃO B — Quero Gabinete + Kit de Montagem (Vai tudo DESMONTADO por padrão):** Soma os equipamentos/peças selecionadas no Kit. **REGRA OBRIGATÓRIA DE MONTAGEM:** Por padrão, todo kit é enviado **DESMONTADO** em caixas lacradas com parafusos e manual (`Montar por Conta Própria: R$ 0,00`). Se o cliente quiser receber **100% Montado, Cabeado e Testado em Bancada (Plug & Play)**, deve incluir o **Serviço de Montagem Completa de Fábrica (+ R$ 999,00)**.",
    "- **Personalização peça a peça dentro do Kit:** O cliente pode adicionar ou remover qualquer peça individual (ex: remover a Impressora Térmica `- R$ 450,00`, mantendo só o All-in-One e acessórios elétricos). Ao remover monitor ou impressora do kit, informará o seu modelo apenas para recorte CNC grátis (+ R$ 0,00).",
    ""
  );

  lines.push("### Kits de Montagem (Com Hardware) & Monitores apenas para Recorte CNC");
  for (const mon of catalog.monitors.filter((m) => m.active !== false)) {
    const kitFlag = isItemKit(mon);
    const kitItems = kitFlag ? getEffectiveKitItems(mon) : [];
    const priceCents = kitFlag
      ? calculateKitTotalCents(kitItems)
      : Number(mon.priceAdjustmentCents || 0);
    lines.push(
      `- **${mon.displayName}** (\`${mon.id}\`)${kitFlag ? " [KIT DE MONTAGEM — HARDWARE INCLUSO, VAI DESMONTADO]" : " [APENAS RECORTE CNC — NÃO INCLUI TELA]"}: ${priceCents > 0 ? `+ ${formatBRL(priceCents)} no PIX` : "Furação CNC inclusa (+ R$ 0,00 — cliente fornece a tela)"}`
    );
    if (kitFlag && kitItems.length > 0) {
      lines.push(
        `  - Peças individuais do kit: ${kitItems.map((i) => `${i.name} [${i.id}]: ${i.paused ? "INDISPONÍVEL/SEM ESTOQUE" : formatBRL(i.priceCents || 0)}`).join(" | ")}`
      );
    }
  }
  lines.push("");

  lines.push("## 4. Impressoras Térmicas 80mm e Leitores 2D Homologados");
  for (const pr of catalog.printers.filter((p) => p.active !== false)) {
    const adj = Number(pr.priceAdjustmentCents || 0);
    lines.push(
      `- **Impressora ${pr.displayName}**: ${adj > 0 ? `+ ${formatBRL(adj)}` : "Recorte CNC + suporte interno incluso (sem custo extra para gabinete)"}`
    );
  }
  for (const rd of catalog.barcodeReaders.filter((r) => r.active !== false)) {
    const adj = Number(rd.priceAdjustmentCents || 0);
    lines.push(
      `- **Leitor ${rd.displayName}**: ${adj > 0 ? `+ ${formatBRL(adj)}` : "Janela com acrílico cristal 2mm antirreflexo (+ R$ 0,00)"}`
    );
  }
  lines.push("");

  lines.push(
    "## 5. Serviços Opcionais, Personalizações CNC e Garantias",
    `- **Serviço de Montagem Completa em Fábrica (Plug & Play):** + ${formatBRL(ASSEMBLY_SERVICE_PRICE_CENTS)} (Totem montado, cabeado e testado em bancada).`,
    "- **Recorte / Furação para Impressora Não Homologada:** + R$ 150,00 (mediante medidas do equipamento).",
    "- **Projeto CNC Totalmente Personalizado (alteração estrutural):** + R$ 850,00.",
    "- **Garantia e Software:** Estrutura com garantia de fabricação; nos kits com PC/Mini-PC segue Windows Trial instalado e suporte remoto via TeamViewer/AnyDesk pela equipe técnica para instalação de drivers e sistema.",
    "- **Condições Comerciais:** Pagamento à vista via PIX (Mercado Pago) ou Cartão em até 10x online. Também atendemos projetos sob consulta com condição comercial 50% entrada + 50% na entrega.",
    "",
    "## 6. Logística e Atendimento",
    "- **Envio para todo o Brasil:** Correios e transportadoras homologadas com cotação automática em tempo real pelo CEP.",
    `- **Fábrica / Showroom (Taboão da Serra - SP):** Atendimento humano especializado de engenharia e showroom presencial de Segunda a Sexta, das 08h às 19h. Atendimento digital pelo WhatsApp (${siteConfig.links.whatsappDisplay}) e site funciona 24/7 para orçamentos e pedidos.`
  );

  return lines.join("\n");
}

export async function buildTotemKnowledgePayload() {
  const catalog = await loadLiveCatalogWithFallback();
  const markdown = buildTotemKnowledgeMarkdownFromCatalog(catalog);
  const whiteColor = resolveColorOption(catalog, "branco");

  return {
    ok: true,
    updatedAt: new Date().toISOString(),
    source: catalog.source,
    verifiedFromDatabase: catalog.source === "appwrite_live",
    title: "Catálogo Oficial Totem Pro — X-Point Soluções",
    markdown,
    configuratorFlow: CONFIGURATOR_BLUEPRINT_STEPS,
    engineeringFees: ENGINEERING_CUSTOM_FEES.map((f) => ({
      ...f,
      priceFormatted: formatBRL(f.priceCents),
    })),
    summary: {
      models: catalog.cabinetModels
        .filter((m) => m.active !== false)
        .map((m) => {
          const b = calculateTotemPrice({ cabinet: m, color: whiteColor });
          return {
            id: m.id,
            slug: m.slug,
            name: m.name,
            pixPriceCents: b.pixTotalPriceCents,
            pixPriceFormatted: formatBRL(b.pixTotalPriceCents),
            card1xCents: b.cardTotalPriceCents,
            card1xFormatted: formatBRL(b.cardTotalPriceCents),
            card10xTotalCents: b.card10xTotalPriceCents,
            card10xTotalFormatted: formatBRL(b.card10xTotalPriceCents),
            card10xInstallmentCents: b.card10xInstallmentCents,
            card10xInstallmentFormatted: formatBRL(b.card10xInstallmentCents),
            dimensions: m.dimensions || null,
            configuratorUrl: buildConfiguratorUrl({
              modelSlug: canonicalModelParam(m),
              colorSlug: canonicalColorParam(whiteColor),
            }),
          };
        }),
      colors: catalog.colors
        .filter((c) => c.active !== false)
        .map((c) => ({
          id: c.id,
          slug: c.slug,
          name: c.name,
          priceAdjustmentCents: Number(c.priceAdjustmentCents || 0),
          priceAdjustmentFormatted: formatBRL(Number(c.priceAdjustmentCents || 0)),
        })),
      kits: catalog.monitors
        .filter((m) => m.active !== false && isItemKit(m))
        .map((m) => {
          const items = getEffectiveKitItems(m);
          const totalCents = calculateKitTotalCents(items);
          return {
            id: m.id,
            displayName: m.displayName,
            totalCents,
            totalFormatted: formatBRL(totalCents),
            hasActiveMonitor: doesKitIncludeMonitor(items),
            hasActivePrinter: doesKitIncludePrinter(items),
            shipsDisassembledByDefault: true,
            factoryAssemblyPriceCents: ASSEMBLY_SERVICE_PRICE_CENTS,
            kitItems: items.map((i) => ({
              id: i.id,
              name: i.name,
              category: i.category,
              priceCents: Number(i.priceCents || 0),
              priceFormatted: formatBRL(Number(i.priceCents || 0)),
              paused: Boolean(i.paused),
              pausedReason: i.pausedReason || null,
              selected: i.selected !== false,
            })),
          };
        }),
      monitorsCount: catalog.monitors.filter((m) => m.active !== false).length,
      printersCount: catalog.printers.filter((p) => p.active !== false).length,
      readersCount: catalog.barcodeReaders.filter((r) => r.active !== false).length,
    },
  };
}

export interface ConciergeCustomerInput {
  name?: string;
  email?: string;
  whatsapp?: string;
  document?: string;
  cpfCnpj?: string;
  cpf_cnpj?: string;
  personType?: "individual" | "company";
}

export interface ConciergeDeliveryAddressInput {
  cep?: string;
  street?: string;
  number?: string;
  complement?: string;
  neighborhood?: string;
  city?: string;
  state?: string;
}

export interface ConciergeSharedCartInput extends ConciergeQuoteInput {
  items?: ConciergeQuoteInput[];
  customer?: ConciergeCustomerInput | null;
  deliveryAddress?: ConciergeDeliveryAddressInput | null;
  shippingOptionId?: string | null;
  paymentMethod?: "pix" | "credit_card" | null;
  notes?: string;
  registerCustomer?: boolean;
}

export const ENDPOINT_MASTERY_GUIDE = {
  actions: [
    "catalog",
    "quote",
    "create_shared_cart",
    "upsert_customer",
    "create_order",
    "order_status",
  ],
  checkoutDirectTemplate: "/checkout?montagem={shareCode}",
  sharedCartTemplate: "/montagem/{shareCode}",
  requiredFieldsForDirectOrder: [
    "customer.name",
    "customer.email",
    "customer.whatsapp",
    "customer.document",
    "deliveryAddress.cep",
    "deliveryAddress.street",
    "deliveryAddress.number",
    "deliveryAddress.neighborhood",
    "deliveryAddress.city",
    "deliveryAddress.state",
    "shippingOptionId",
    "paymentMethod",
  ],
};

function computeMissingOrderFields(
  customer?: { name?: string; email?: string; whatsapp?: string; document?: string } | null,
  address?: { cep?: string; street?: string; number?: string; neighborhood?: string; city?: string; state?: string } | null
): string[] {
  const missing: string[] = [];
  if (!String(customer?.name || "").trim()) missing.push("nome");
  if (!String(customer?.email || "").trim() || String(customer?.email || "").endsWith("@cliente.totempro.com.br")) {
    missing.push("email");
  }
  if (!normalizePhone(String(customer?.whatsapp || ""))) missing.push("whatsapp");
  const docDigits = String(customer?.document || "").replace(/\D/g, "");
  if (docDigits.length !== 11 && docDigits.length !== 14) missing.push("cpf_cnpj");
  const cepDigits = String(address?.cep || "").replace(/\D/g, "");
  if (cepDigits.length !== 8) missing.push("cep");
  if (!String(address?.street || "").trim()) missing.push("rua");
  if (!String(address?.number || "").trim()) missing.push("numero");
  if (!String(address?.neighborhood || "").trim()) missing.push("bairro");
  if (!String(address?.city || "").trim()) missing.push("cidade");
  if (String(address?.state || "").trim().length !== 2) missing.push("estado");
  return missing;
}

export async function upsertConciergeCustomer(input: {
  customer?: ConciergeCustomerInput | null;
  deliveryAddress?: ConciergeDeliveryAddressInput | null;
  cep?: string;
}) {
  const rawCust = input.customer || {};
  const rawAddr = input.deliveryAddress || null;
  const fallbackCep = String(rawAddr?.cep || input.cep || "").replace(/\D/g, "");
  const effectiveAddr =
    rawAddr || fallbackCep.length === 8 ? { ...(rawAddr || {}), cep: fallbackCep } : null;

  const docDigits = String(rawCust.document || rawCust.cpfCnpj || rawCust.cpf_cnpj || "").replace(/\D/g, "");
  const { customer, isNewAccount } = upsertCustomerFromConcierge({
    name: rawCust.name,
    email: rawCust.email,
    whatsapp: rawCust.whatsapp,
    document: docDigits,
    personType: rawCust.personType,
    deliveryAddress: effectiveAddr,
  });

  await syncCustomerToAppwrite(customer).catch((err) => {
    console.warn("[aiConcierge] Aviso ao sincronizar cliente pré-cadastrado no Appwrite:", err?.message || err);
  });

  const activeAddress = customer.defaultAddress || effectiveAddr || null;
  const missingOrderFields = computeMissingOrderFields(customer, activeAddress);

  return {
    ok: true,
    isNewCustomer: isNewAccount,
    customerId: customer.id,
    readyForDirectOrder: missingOrderFields.length === 0,
    missingOrderFields,
    customer: {
      id: customer.id,
      name: customer.name,
      email: customer.email,
      whatsapp: customer.whatsapp,
      document: customer.document || "",
      personType: customer.personType,
      defaultAddress: customer.defaultAddress || null,
    },
  };
}

export async function createConciergeSharedCart(input: ConciergeSharedCartInput) {
  const catalog = await loadLiveCatalogWithFallback();
  const rawList: ConciergeQuoteInput[] =
    Array.isArray(input.items) && input.items.length > 0
      ? input.items
      : [
          {
            modelQuery: input.modelQuery,
            colorQuery: input.colorQuery,
            monitorQuery: input.monitorQuery,
            cutoutMonitorQuery: input.cutoutMonitorQuery,
            printerQuery: input.printerQuery,
            readerQuery: input.readerQuery,
            purchaseMode: input.purchaseMode ?? null,
            removedKitItemIds: input.removedKitItemIds,
            kitItems: input.kitItems,
            includeAssemblyService: input.includeAssemblyService,
            quantity: input.quantity,
          },
        ];

  const resolvedCartItems: Array<{
    sharedInput: {
      modelId: string;
      colorId: string;
      monitorId: string | null;
      cutoutMonitorId: string | null;
      cutoutMonitorName: string | null;
      kitItems?: Array<{ id: string; name?: string; category?: string; selected: boolean }>;
      printerId: string | null;
      readerId: string | null;
      includeAssemblyService: boolean;
      customizationNotes?: string;
      quantity: number;
    };
    summary: {
      modelId: string;
      modelName: string;
      colorId: string;
      colorName: string;
      isKit: boolean;
      shipsDisassembled: boolean;
      monitorName: string | null;
      cutoutMonitorName: string | null;
      printerName: string | null;
      readerName: string | null;
      includeAssemblyService: boolean;
      quantity: number;
      unitPixCents: number;
      subtotalPixCents: number;
      hasMonitorInCart: boolean;
      hasPrinterInCart: boolean;
      hasReaderInCart: boolean;
    };
    syntheticCartItem: any;
    shippingPayloadItem: any;
  }> = [];

  const allowedPricesSet = new Set<number>([ASSEMBLY_SERVICE_PRICE_CENTS]);

  for (const entry of rawList.slice(0, 20)) {
    const model = resolveCabinetModel(catalog, entry.modelQuery || input.modelQuery);
    const color = resolveColorOption(catalog, entry.colorQuery || input.colorQuery);

    const effectiveMode = entry.purchaseMode ?? input.purchaseMode ?? null;
    const rawMonitorCandidate =
      effectiveMode === "cabinet"
        ? findOptionalEquipment(catalog.monitors.filter((m) => !isItemKit(m)), entry.monitorQuery, false)
        : findOptionalEquipment(catalog.monitors, entry.monitorQuery, effectiveMode === "kit");

    let monitor: MonitorOption | null = rawMonitorCandidate;
    const cutoutMonitor: MonitorOption | null = entry.cutoutMonitorQuery
      ? findOptionalEquipment(catalog.monitors.filter((m) => !isItemKit(m)), entry.cutoutMonitorQuery, false)
      : null;

    if (monitor && isItemKit(monitor)) {
      monitor = resolveKitMonitorWithCustomFlags(monitor, {
        removedKitItemIds: entry.removedKitItemIds,
        kitItems: entry.kitItems,
      });
      if (cutoutMonitor) {
        monitor = {
          ...monitor,
          cutoutMonitor: { ...cutoutMonitor, isKit: false, priceAdjustmentCents: 0 },
        };
      }
    }

    const printer = findOptionalEquipment(catalog.printers, entry.printerQuery, false);
    const barcodeReader = findOptionalEquipment(catalog.barcodeReaders, entry.readerQuery, false);
    const quantity = Math.max(1, Math.min(100, Math.round(Number(entry.quantity) || 1)));
    const isKit = Boolean(monitor && isItemKit(monitor));
    const includeAssemblyService = Boolean(isKit && entry.includeAssemblyService);

    const unitBreakdown = calculateTotemPrice({
      cabinet: model,
      color,
      monitor,
      printer,
      barcodeReader,
      includeAssemblyService,
    });

    const itemSubtotalCents = unitBreakdown.pixTotalPriceCents * quantity;
    const kitItemsList = isKit && monitor ? getEffectiveKitItems(monitor) : [];
    const kitEq = resolveKitEquipmentSummary({
      monitor,
      printerName: printer?.displayName,
      readerName: barcodeReader?.displayName,
    });

    for (const val of [
      unitBreakdown.pixBasePriceCents,
      unitBreakdown.colorAdjustmentCents,
      unitBreakdown.equipmentAdjustmentCents,
      unitBreakdown.assemblyServiceAdjustmentCents,
      unitBreakdown.pixTotalPriceCents,
      unitBreakdown.cardTotalPriceCents,
      itemSubtotalCents,
      ...kitItemsList.map((k) => Math.max(0, Number(k.priceCents || 0))),
    ]) {
      if (Number.isFinite(val) && val >= 0) allowedPricesSet.add(Math.round(val));
    }

    resolvedCartItems.push({
      sharedInput: {
        modelId: model.id,
        colorId: color.id,
        monitorId: monitor?.id || null,
        cutoutMonitorId: cutoutMonitor?.id || null,
        cutoutMonitorName: cutoutMonitor?.displayName || null,
        ...(isKit && kitItemsList.length > 0
          ? {
              kitItems: kitItemsList.map((k) => ({
                id: k.id,
                name: k.name,
                category: k.category,
                selected: !k.paused && k.selected !== false,
              })),
            }
          : {}),
        printerId: printer?.id || null,
        readerId: barcodeReader?.id || null,
        includeAssemblyService,
        ...(input.notes ? { customizationNotes: String(input.notes).trim().slice(0, 500) } : {}),
        quantity,
      },
      summary: {
        modelId: model.id,
        modelName: model.name,
        colorId: color.id,
        colorName: color.name,
        isKit,
        shipsDisassembled: Boolean(isKit && !includeAssemblyService),
        monitorName: monitor?.displayName || null,
        cutoutMonitorName: cutoutMonitor?.displayName || null,
        printerName: printer?.displayName || null,
        readerName: barcodeReader?.displayName || null,
        includeAssemblyService,
        quantity,
        unitPixCents: unitBreakdown.pixTotalPriceCents,
        subtotalPixCents: itemSubtotalCents,
        hasMonitorInCart: isKit ? kitEq.hasMonitorInKit : Boolean(monitor && Number(monitor.priceAdjustmentCents || 0) > 0),
        hasPrinterInCart: isKit ? kitEq.hasPrinterInKit : Boolean(printer && Number(printer.priceAdjustmentCents || 0) > 0),
        hasReaderInCart: isKit ? kitEq.hasReader : Boolean(barcodeReader && Number(barcodeReader.priceAdjustmentCents || 0) > 0),
      },
      syntheticCartItem: {
        id: `cart-${model.id}-${resolvedCartItems.length}`,
        configuration: {
          model,
          color,
          monitor,
          printer,
          barcodeReader,
          calculatedPriceCents: unitBreakdown.pixTotalPriceCents,
          includeAssemblyService,
        },
        quantity,
        unitPriceCents: unitBreakdown.pixTotalPriceCents,
        subtotalCents: itemSubtotalCents,
      },
      shippingPayloadItem: {
        modelId: model.slug || model.id,
        quantity,
        unitPriceCents: unitBreakdown.pixTotalPriceCents,
        declaredValueCents: unitBreakdown.cardTotalPriceCents,
        hasKit: isKit,
        hasMonitor: isKit ? kitEq.hasMonitorInKit : Boolean(monitor && Number(monitor.priceAdjustmentCents || 0) > 0),
        hasPrinter: isKit ? kitEq.hasPrinterInKit : Boolean(printer && Number(printer.priceAdjustmentCents || 0) > 0),
        hasReader: isKit ? kitEq.hasReader : Boolean(barcodeReader && Number(barcodeReader.priceAdjustmentCents || 0) > 0),
        includeAssemblyService,
      },
    });
  }

  const grossPixSubtotalCents = resolvedCartItems.reduce((s, r) => s + r.summary.subtotalPixCents, 0);
  let discountCents = 0;
  let appliedCoupon: { code: string; discountPercent: number } | null = null;
  if (input.couponCode && String(input.couponCode).trim()) {
    const cleanCode = String(input.couponCode).trim().toUpperCase();
    const seller = await findUserByCoupon(cleanCode);
    if (seller && seller.status === "active") {
      const couponResult = calculateSelectiveCouponDiscount(
        resolvedCartItems.map((r) => r.syntheticCartItem),
        {
          code: seller.couponCode || cleanCode,
          discountPercent: seller.discountPercent || 10,
          commissionPercent: seller.commissionPercent || 8,
          sellerId: seller.id,
          sellerName: seller.name,
          sellerEmail: seller.email,
          active: true,
          eligibleCategory: "cabinet_only",
        }
      );
      if (couponResult.isValid && couponResult.discountCents > 0) {
        discountCents = couponResult.discountCents;
        appliedCoupon = {
          code: seller.couponCode || cleanCode,
          discountPercent: couponResult.discountPercent,
        };
      }
    }
  }

  const netPixSubtotalCents = Math.max(0, grossPixSubtotalCents - discountCents);

  // Pré-cadastra cliente quando dados de identificação forem fornecidos
  let registeredCustomerResult: Awaited<ReturnType<typeof upsertConciergeCustomer>> | null = null;
  const rawCust = input.customer || null;
  const rawAddr = input.deliveryAddress || null;
  const hasCustomerSignal = Boolean(
    rawCust &&
      (rawCust.name || rawCust.email || rawCust.whatsapp || rawCust.document || rawCust.cpfCnpj || rawCust.cpf_cnpj)
  );
  if (hasCustomerSignal && input.registerCustomer !== false) {
    try {
      registeredCustomerResult = await upsertConciergeCustomer({
        customer: rawCust,
        deliveryAddress: rawAddr,
        cep: input.cep,
      });
    } catch (err) {
      console.warn("[aiConcierge] Aviso ao pré-cadastrar cliente junto ao carrinho:", (err as Error)?.message);
    }
  }

  const effectiveCep = String(rawAddr?.cep || input.cep || registeredCustomerResult?.customer?.defaultAddress?.cep || "")
    .replace(/\D/g, "")
    .slice(0, 8);

  let shippingQuotes: Array<{
    id: string;
    carrier: string;
    name: string;
    priceCents: number;
    deliveryDaysMin: number;
    deliveryDaysMax: number;
  }> = [];
  if (effectiveCep.length === 8) {
    try {
      const shippingCalc = await calculateShippingQuotes({
        destinationCep: effectiveCep,
        catalogCabinetsOverride: catalog.cabinetModels,
        items: resolvedCartItems.map((r) => r.shippingPayloadItem),
      });
      if (shippingCalc?.ok && Array.isArray(shippingCalc.quotes)) {
        shippingQuotes = shippingCalc.quotes
          .filter((q) => q.isAvailable)
          .map((q) => ({
            id: q.id,
            carrier: q.carrier,
            name: q.name,
            priceCents: q.priceCents,
            deliveryDaysMin: q.deliveryDaysMin,
            deliveryDaysMax: q.deliveryDaysMax,
          }));
      }
    } catch (err) {
      console.warn("[aiConcierge] Erro ao cotar frete para carrinho pronto:", (err as Error)?.message);
    }
  }

  const selectedShipping =
    (input.shippingOptionId
      ? shippingQuotes.find((q) => q.id === input.shippingOptionId)
      : null) ||
    shippingQuotes[0] ||
    null;
  const shippingCents = selectedShipping ? selectedShipping.priceCents : 0;
  const totalPixWithShippingCents = netPixSubtotalCents + shippingCents;
  const cardSubtotal = simulateMercadoPagoCardBreakdown(netPixSubtotalCents);
  const cardWithShipping = simulateMercadoPagoCardBreakdown(totalPixWithShippingCents);

  for (const val of [
    grossPixSubtotalCents,
    discountCents,
    netPixSubtotalCents,
    cardSubtotal.safeCardChargeCents,
    cardSubtotal.buyer10xTotalCents,
    cardSubtotal.buyer10xInstallmentCents,
    shippingCents,
    totalPixWithShippingCents,
    cardWithShipping.safeCardChargeCents,
    cardWithShipping.buyer10xTotalCents,
    cardWithShipping.buyer10xInstallmentCents,
    ...shippingQuotes.map((q) => Math.max(0, Number(q.priceCents || 0))),
  ]) {
    if (Number.isFinite(val) && val >= 0) allowedPricesSet.add(Math.round(val));
  }

  const custDocDigits = String(
    rawCust?.document || rawCust?.cpfCnpj || rawCust?.cpf_cnpj || registeredCustomerResult?.customer?.document || ""
  ).replace(/\D/g, "");
  const effectiveCustName = String(rawCust?.name || registeredCustomerResult?.customer?.name || "").trim();
  const effectiveCustEmail = String(rawCust?.email || registeredCustomerResult?.customer?.email || "")
    .trim()
    .toLowerCase();
  const effectiveCustWhatsapp = String(rawCust?.whatsapp || registeredCustomerResult?.customer?.whatsapp || "").trim();

  const resolvedAddrSource = rawAddr || registeredCustomerResult?.customer?.defaultAddress || null;
  const prefillPayload: SharedCartPrefillPayload | null =
    hasCustomerSignal || effectiveCep.length === 8 || input.paymentMethod || resolvedAddrSource
      ? {
          ...(hasCustomerSignal || registeredCustomerResult
            ? {
                customer: {
                  ...(registeredCustomerResult?.customerId ? { customerId: registeredCustomerResult.customerId } : {}),
                  ...(effectiveCustName ? { name: effectiveCustName } : {}),
                  ...(effectiveCustEmail && !effectiveCustEmail.endsWith("@cliente.totempro.com.br")
                    ? { email: effectiveCustEmail }
                    : {}),
                  ...(effectiveCustWhatsapp ? { whatsapp: effectiveCustWhatsapp } : {}),
                  ...(custDocDigits ? { document: custDocDigits } : {}),
                  personType:
                    rawCust?.personType ||
                    registeredCustomerResult?.customer?.personType ||
                    (custDocDigits.length === 14 ? "company" : "individual"),
                },
              }
            : {}),
          ...(resolvedAddrSource
            ? {
                deliveryAddress: {
                  cep: effectiveCep || String(resolvedAddrSource.cep || "").replace(/\D/g, ""),
                  street: resolvedAddrSource.street || "",
                  number: resolvedAddrSource.number || "",
                  complement: resolvedAddrSource.complement || "",
                  neighborhood: resolvedAddrSource.neighborhood || "",
                  city: resolvedAddrSource.city || "",
                  state: resolvedAddrSource.state || "",
                },
              }
            : {}),
          ...(effectiveCep.length === 8 ? { cep: effectiveCep } : {}),
          ...(selectedShipping
            ? {
                shippingOptionId: selectedShipping.id,
                shippingCents: selectedShipping.priceCents,
                shippingName: `${selectedShipping.carrier} — ${selectedShipping.name}`,
              }
            : {}),
          ...(input.paymentMethod === "pix" || input.paymentMethod === "credit_card"
            ? { paymentMethod: input.paymentMethod }
            : {}),
          ...(input.notes ? { notes: String(input.notes).trim().slice(0, 500) } : {}),
        }
      : null;

  const defaultTitle =
    resolvedCartItems.length === 1
      ? `${resolvedCartItems[0].summary.quantity}x ${resolvedCartItems[0].summary.modelName} (${resolvedCartItems[0].summary.colorName})`
      : `Projeto com ${resolvedCartItems.reduce((s, r) => s + r.summary.quantity, 0)} Totens (${resolvedCartItems.length} itens)`;

  const shared = await createSharedCart({
    title: input.title || defaultTitle,
    couponCode: appliedCoupon?.code || null,
    items: resolvedCartItems.map((r) => r.sharedInput),
    prefill: prefillPayload,
  });

  const siteBase = (input.siteUrl || siteConfig.url || "https://totem.xpointsolucoes.com.br").replace(/\/$/, "");
  const sharePath = `/montagem/${shared.record.shareCode}`;
  const shareUrl = `${siteBase}${sharePath}`;
  const checkoutUrl = `${siteBase}/checkout?montagem=${encodeURIComponent(shared.record.shareCode)}`;

  return {
    ok: true,
    source: catalog.source,
    verifiedFromDatabase: catalog.source === "appwrite_live",
    verifiedAt: new Date().toISOString(),
    shareCode: shared.record.shareCode,
    sharePath,
    shareUrl,
    checkoutUrl,
    title: shared.record.title,
    itemsCount: shared.hydrated.itemsCount,
    items: resolvedCartItems.map((r) => r.summary),
    appliedCoupon,
    customerPreRegistered: Boolean(registeredCustomerResult?.ok),
    customerId: registeredCustomerResult?.customerId || null,
    missingOrderFields: registeredCustomerResult?.missingOrderFields || [],
    prefill: prefillPayload,
    shippingQuotes: shippingQuotes.map((q) => ({
      id: q.id,
      carrier: q.carrier,
      name: q.name,
      priceCents: q.priceCents,
      priceFormatted: formatBRL(q.priceCents),
      deliveryDaysMin: q.deliveryDaysMin,
      deliveryDaysMax: q.deliveryDaysMax,
    })),
    selectedShipping: selectedShipping
      ? {
          id: selectedShipping.id,
          carrier: selectedShipping.carrier,
          name: selectedShipping.name,
          priceCents: selectedShipping.priceCents,
          priceFormatted: formatBRL(selectedShipping.priceCents),
        }
      : null,
    pricing: {
      grossPixSubtotalCents,
      grossPixSubtotalFormatted: formatBRL(grossPixSubtotalCents),
      discountCents,
      discountFormatted: formatBRL(discountCents),
      subtotalPixCents: netPixSubtotalCents,
      subtotalPixFormatted: formatBRL(netPixSubtotalCents),
      subtotalCard1xCents: cardSubtotal.safeCardChargeCents,
      subtotalCard1xFormatted: formatBRL(cardSubtotal.safeCardChargeCents),
      subtotalCard10xTotalCents: cardSubtotal.buyer10xTotalCents,
      subtotalCard10xTotalFormatted: formatBRL(cardSubtotal.buyer10xTotalCents),
      subtotalCard10xInstallmentCents: cardSubtotal.buyer10xInstallmentCents,
      subtotalCard10xInstallmentFormatted: formatBRL(cardSubtotal.buyer10xInstallmentCents),
      shippingCents,
      shippingFormatted: formatBRL(shippingCents),
      totalPixWithShippingCents,
      totalPixWithShippingFormatted: formatBRL(totalPixWithShippingCents),
      totalCard1xWithShippingCents: cardWithShipping.safeCardChargeCents,
      totalCard1xWithShippingFormatted: formatBRL(cardWithShipping.safeCardChargeCents),
      totalCard10xTotalWithShippingCents: cardWithShipping.buyer10xTotalCents,
      totalCard10xTotalWithShippingFormatted: formatBRL(cardWithShipping.buyer10xTotalCents),
      totalCard10xInstallmentCents: cardWithShipping.buyer10xInstallmentCents,
      totalCard10xInstallmentFormatted: formatBRL(cardWithShipping.buyer10xInstallmentCents),
      allowedPricesCents: Array.from(allowedPricesSet).sort((a, b) => a - b),
    },
  };
}

export async function calculateConciergeQuote(input: ConciergeQuoteInput) {
  const catalog = await loadLiveCatalogWithFallback();
  const model = resolveCabinetModel(catalog, input.modelQuery);
  const color = resolveColorOption(catalog, input.colorQuery);

  const rawMonitorCandidate =
    input.purchaseMode === "cabinet"
      ? findOptionalEquipment(catalog.monitors.filter((m) => !isItemKit(m)), input.monitorQuery, false)
      : findOptionalEquipment(catalog.monitors, input.monitorQuery, input.purchaseMode === "kit");

  let monitor: MonitorOption | null = rawMonitorCandidate;
  const cutoutMonitor: MonitorOption | null = input.cutoutMonitorQuery
    ? findOptionalEquipment(catalog.monitors.filter((m) => !isItemKit(m)), input.cutoutMonitorQuery, false)
    : null;

  if (monitor && isItemKit(monitor)) {
    monitor = resolveKitMonitorWithCustomFlags(monitor, {
      removedKitItemIds: input.removedKitItemIds,
      kitItems: input.kitItems,
    });
    if (cutoutMonitor) {
      monitor = {
        ...monitor,
        cutoutMonitor: { ...cutoutMonitor, isKit: false, priceAdjustmentCents: 0 },
      };
    }
  }

  const printer = findOptionalEquipment(catalog.printers, input.printerQuery, false);
  const barcodeReader = findOptionalEquipment(catalog.barcodeReaders, input.readerQuery, false);
  const quantity = Math.max(1, Math.min(100, Math.round(Number(input.quantity) || 1)));
  const isKit = Boolean(monitor && isItemKit(monitor));
  const includeAssemblyService = Boolean(isKit && input.includeAssemblyService);

  const unitBreakdown = calculateTotemPrice({
    cabinet: model,
    color,
    monitor,
    printer,
    barcodeReader,
    includeAssemblyService,
  });

  const grossPixSubtotalCents = unitBreakdown.pixTotalPriceCents * quantity;
  let discountCents = 0;
  let appliedCoupon: { code: string; discountPercent: number } | null = null;
  if (input.couponCode && String(input.couponCode).trim()) {
    const cleanCode = String(input.couponCode).trim().toUpperCase();
    const seller = await findUserByCoupon(cleanCode);
    if (seller && seller.status === "active") {
      const syntheticCartItem = {
        id: `quote-${model.id}`,
        configuration: {
          model,
          color,
          monitor,
          printer,
          barcodeReader,
          calculatedPriceCents: unitBreakdown.pixTotalPriceCents,
          includeAssemblyService,
        },
        quantity,
        unitPriceCents: unitBreakdown.pixTotalPriceCents,
        subtotalCents: grossPixSubtotalCents,
      };
      const couponResult = calculateSelectiveCouponDiscount([syntheticCartItem], {
        code: seller.couponCode || cleanCode,
        discountPercent: seller.discountPercent || 10,
        commissionPercent: seller.commissionPercent || 8,
        sellerId: seller.id,
        sellerName: seller.name,
        sellerEmail: seller.email,
        active: true,
        eligibleCategory: "cabinet_only",
      });
      if (couponResult.isValid && couponResult.discountCents > 0) {
        discountCents = couponResult.discountCents;
        appliedCoupon = {
          code: seller.couponCode || cleanCode,
          discountPercent: couponResult.discountPercent,
        };
      }
    }
  }

  const netPixSubtotalCents = Math.max(0, grossPixSubtotalCents - discountCents);

  let shippingQuotes: Array<{
    id: string;
    carrier: string;
    name: string;
    priceCents: number;
    deliveryDaysMin: number;
    deliveryDaysMax: number;
  }> = [];
  if (input.cep && String(input.cep).replace(/\D/g, "").length === 8) {
    try {
      const hasKit = Boolean(monitor && isItemKit(monitor));
      const kitEq = resolveKitEquipmentSummary({
        monitor,
        printerName: printer?.displayName,
        readerName: barcodeReader?.displayName,
      });
      const shippingCalc = await calculateShippingQuotes({
        destinationCep: String(input.cep),
        catalogCabinetsOverride: catalog.cabinetModels,
        items: [
          {
            modelId: model.slug || model.id,
            quantity,
            unitPriceCents: unitBreakdown.pixTotalPriceCents,
            declaredValueCents: unitBreakdown.cardTotalPriceCents,
            hasKit,
            hasMonitor: hasKit ? kitEq.hasMonitorInKit : Boolean(monitor && Number(monitor.priceAdjustmentCents || 0) > 0),
            hasPrinter: hasKit ? kitEq.hasPrinterInKit : Boolean(printer && Number(printer.priceAdjustmentCents || 0) > 0),
            hasReader: hasKit ? kitEq.hasReader : Boolean(barcodeReader && Number(barcodeReader.priceAdjustmentCents || 0) > 0),
            includeAssemblyService: Boolean(hasKit && input.includeAssemblyService),
          },
        ],
      });
      if (shippingCalc?.ok && Array.isArray(shippingCalc.quotes)) {
        shippingQuotes = shippingCalc.quotes
          .filter((q) => q.isAvailable)
          .map((q) => ({
            id: q.id,
            carrier: q.carrier,
            name: q.name,
            priceCents: q.priceCents,
            deliveryDaysMin: q.deliveryDaysMin,
            deliveryDaysMax: q.deliveryDaysMax,
          }));
      }
    } catch (err) {
      console.warn("[aiConcierge] Erro ao cotar frete:", (err as Error)?.message);
    }
  }

  const cheapestShipping = shippingQuotes[0] || null;
  const shippingCents = cheapestShipping ? cheapestShipping.priceCents : 0;
  const totalPixWithShippingCents = netPixSubtotalCents + shippingCents;
  const cardWithShipping = simulateMercadoPagoCardBreakdown(totalPixWithShippingCents);
  const cardSubtotal = simulateMercadoPagoCardBreakdown(netPixSubtotalCents);

  const kitItemsList = isKit && monitor ? getEffectiveKitItems(monitor) : [];
  const removedKitItemIdsResolved = kitItemsList
    .filter((k) => !k.paused && k.selected === false)
    .map((k) => k.id);

  const directConfiguratorUrl = buildConfiguratorUrl({
    siteUrl: input.siteUrl,
    modelSlug: canonicalModelParam(model),
    colorSlug: canonicalColorParam(color),
    step: monitor || isKit ? 6 : 3,
    purchaseMode: isKit ? "kit" : monitor ? "cabinet" : input.purchaseMode || null,
    monitorId: monitor?.id || null,
    removedKitItemIds: removedKitItemIdsResolved,
    cutoutMonitorId: cutoutMonitor?.id || null,
    printerId: printer?.id || null,
    readerId: barcodeReader?.id || null,
    includeAssemblyService,
  });

  let shareUrl: string | null = null;
  let shareCode: string | null = null;
  if (input.generateShareLink !== false) {
    try {
      const shared = await createSharedCart({
        title: input.title || `${model.name} (${color.name})`,
        couponCode: appliedCoupon?.code || null,
        items: [
          {
            modelId: model.id,
            colorId: color.id,
            monitorId: monitor?.id || null,
            cutoutMonitorId: cutoutMonitor?.id || null,
            cutoutMonitorName: cutoutMonitor?.displayName || null,
            ...(isKit && kitItemsList.length > 0
              ? {
                  kitItems: kitItemsList.map((k) => ({
                    id: k.id,
                    name: k.name,
                    category: k.category,
                    selected: !k.paused && k.selected !== false,
                  })),
                }
              : {}),
            printerId: printer?.id || null,
            readerId: barcodeReader?.id || null,
            includeAssemblyService,
            quantity,
          },
        ],
      });
      shareCode = shared.record.shareCode;
      const base = (input.siteUrl || siteConfig.url || "https://totem.xpointsolucoes.com.br").replace(/\/$/, "");
      shareUrl = `${base}/montagem/${shared.record.shareCode}`;
    } catch (err) {
      console.warn("[aiConcierge] Erro ao gerar link compartilhável:", (err as Error)?.message);
    }
  }

  const kitSummary = isKit && monitor ? resolveKitEquipmentSummary({ monitor, kitItemsSnapshot: kitItemsList }) : null;
  const allowedPricesSet = new Set<number>([
    unitBreakdown.pixBasePriceCents,
    unitBreakdown.colorAdjustmentCents,
    unitBreakdown.equipmentAdjustmentCents,
    unitBreakdown.assemblyServiceAdjustmentCents,
    unitBreakdown.pixTotalPriceCents,
    unitBreakdown.cardTotalPriceCents,
    unitBreakdown.card10xTotalPriceCents,
    unitBreakdown.card10xInstallmentCents,
    grossPixSubtotalCents,
    discountCents,
    netPixSubtotalCents,
    cardSubtotal.safeCardChargeCents,
    cardSubtotal.buyer10xTotalCents,
    cardSubtotal.buyer10xInstallmentCents,
    shippingCents,
    totalPixWithShippingCents,
    cardWithShipping.safeCardChargeCents,
    cardWithShipping.buyer10xTotalCents,
    cardWithShipping.buyer10xInstallmentCents,
    ASSEMBLY_SERVICE_PRICE_CENTS,
    ...kitItemsList.map((k) => Math.max(0, Number(k.priceCents || 0))),
    ...shippingQuotes.map((q) => Math.max(0, Number(q.priceCents || 0))),
  ]);

  return {
    ok: true,
    source: catalog.source,
    verifiedFromDatabase: catalog.source === "appwrite_live",
    verifiedAt: new Date().toISOString(),
    configuration: {
      model: { id: model.id, slug: model.slug, name: model.name },
      color: { id: color.id, slug: color.slug, name: color.name, adjustmentCents: color.priceAdjustmentCents || 0 },
      purchaseMode: isKit ? "kit" : "cabinet",
      isKit,
      isCutoutOnlyMonitor: Boolean(monitor && !isKit),
      shipsDisassembled: Boolean(isKit && !includeAssemblyService),
      assemblyModeLabel: !isKit
        ? "Apenas Gabinete CNC sob medida para equipamentos do cliente (sem eletrônicos)"
        : includeAssemblyService
        ? "Kit 100% Montado, Cabeado e Testado em Bancada (Fábrica Plug & Play)"
        : "Kit Enviado DESMONTADO em caixas lacradas (Gabinete CNC + peças para montagem própria)",
      monitorOrKit: monitor ? { id: monitor.id, name: monitor.displayName, isKit } : null,
      cutoutMonitor: cutoutMonitor ? { id: cutoutMonitor.id, name: cutoutMonitor.displayName } : null,
      printer: printer ? { id: printer.id, name: printer.displayName } : null,
      barcodeReader: barcodeReader ? { id: barcodeReader.id, name: barcodeReader.displayName } : null,
      includeAssemblyService,
      quantity,
      appliedCoupon,
    },
    kitDetails: isKit
      ? {
          totalHardwareCents: unitBreakdown.equipmentAdjustmentCents,
          totalHardwareFormatted: formatBRL(unitBreakdown.equipmentAdjustmentCents),
          includedCount: kitSummary?.includedSubItems.length || 0,
          removedCount: kitSummary?.removedSubItems.length || 0,
          requiresCutoutMonitor: !doesKitIncludeMonitor(kitItemsList),
          requiresCutoutPrinter: !doesKitIncludePrinter(kitItemsList),
          includedItems: (kitSummary?.includedSubItems || []).map((i) => ({
            id: i.id,
            name: i.name,
            category: i.category,
            priceCents: Number(i.priceCents || 0),
            priceFormatted: formatBRL(Number(i.priceCents || 0)),
          })),
          removedItems: (kitSummary?.removedSubItems || []).map((i) => ({
            id: i.id,
            name: i.name,
            category: i.category,
            priceCents: Number(i.priceCents || 0),
            priceFormatted: formatBRL(Number(i.priceCents || 0)),
          })),
        }
      : null,
    pricing: {
      cabinetPixCents: unitBreakdown.pixBasePriceCents,
      cabinetPixFormatted: formatBRL(unitBreakdown.pixBasePriceCents),
      colorAdjustmentCents: unitBreakdown.colorAdjustmentCents,
      colorAdjustmentFormatted: formatBRL(unitBreakdown.colorAdjustmentCents),
      kitHardwareCents: unitBreakdown.equipmentAdjustmentCents,
      kitHardwareFormatted: formatBRL(unitBreakdown.equipmentAdjustmentCents),
      assemblyServiceCents: unitBreakdown.assemblyServiceAdjustmentCents,
      assemblyServiceFormatted: formatBRL(unitBreakdown.assemblyServiceAdjustmentCents),
      unitPixCents: unitBreakdown.pixTotalPriceCents,
      unitPixFormatted: formatBRL(unitBreakdown.pixTotalPriceCents),
      subtotalPixCents: netPixSubtotalCents,
      subtotalPixFormatted: formatBRL(netPixSubtotalCents),
      discountCents,
      discountFormatted: formatBRL(discountCents),
      subtotalCard1xCents: cardSubtotal.safeCardChargeCents,
      subtotalCard1xFormatted: formatBRL(cardSubtotal.safeCardChargeCents),
      subtotalCard10xTotalCents: cardSubtotal.buyer10xTotalCents,
      subtotalCard10xTotalFormatted: formatBRL(cardSubtotal.buyer10xTotalCents),
      subtotalCard10xInstallmentCents: cardSubtotal.buyer10xInstallmentCents,
      subtotalCard10xInstallmentFormatted: formatBRL(cardSubtotal.buyer10xInstallmentCents),
      shippingCents,
      shippingFormatted: formatBRL(shippingCents),
      totalPixWithShippingCents,
      totalPixWithShippingFormatted: formatBRL(totalPixWithShippingCents),
      totalCard1xWithShippingCents: cardWithShipping.safeCardChargeCents,
      totalCard1xWithShippingFormatted: formatBRL(cardWithShipping.safeCardChargeCents),
      totalCard10xTotalWithShippingCents: cardWithShipping.buyer10xTotalCents,
      totalCard10xTotalWithShippingFormatted: formatBRL(cardWithShipping.buyer10xTotalCents),
      totalCard10xInstallmentCents: cardWithShipping.buyer10xInstallmentCents,
      totalCard10xInstallmentFormatted: formatBRL(cardWithShipping.buyer10xInstallmentCents),
      allowedPricesCents: Array.from(allowedPricesSet).sort((a, b) => a - b),
    },
    shippingQuotes: shippingQuotes.map((q) => ({
      id: q.id,
      carrier: q.carrier,
      name: q.name,
      priceCents: q.priceCents,
      priceFormatted: formatBRL(q.priceCents),
      deliveryDaysMin: q.deliveryDaysMin,
      deliveryDaysMax: q.deliveryDaysMax,
    })),
    links: {
      configuratorUrl: directConfiguratorUrl,
      shareCode,
      shareUrl,
    },
  };
}

function phoneTailDigits(phone?: string | null): string {
  const digits = normalizePhone(phone || "").replace(/\D/g, "");
  return digits.length >= 8 ? digits.slice(-8) : digits;
}

export async function lookupOrdersForAi(params: {
  query?: string;
  orderId?: string;
  orderNumber?: string;
  whatsapp?: string;
  document?: string;
  email?: string;
  syncPayment?: boolean;
}) {
  const siteBase = (siteConfig.url || "https://totem.xpointsolucoes.com.br").replace(/\/$/, "");
  const cleanOrderRef = String(params.orderId || params.orderNumber || params.query || "")
    .trim()
    .replace(/^#/, "");
  const cleanWhatsappTail = phoneTailDigits(params.whatsapp || params.query);
  const cleanDoc = String(params.document || params.query || "").replace(/\D/g, "");
  const cleanEmail = String(params.email || "").trim().toLowerCase();

  const matchesByOrderNumber = new Map<string, any>();

  // 1. Lookup direto por ID / orderNumber (com atualização de pagamento em tempo real opcional)
  if (cleanOrderRef && (cleanOrderRef.startsWith("TOT-") || cleanOrderRef.startsWith("TP-") || cleanOrderRef.length >= 16)) {
    const detailed = await getOrderWithDetails(cleanOrderRef).catch(() => null);
    if (detailed?.order) {
      let current = detailed;
      if (
        params.syncPayment !== false &&
        current.payment?.provider === "mercadopago" &&
        current.order.status === "awaiting_payment"
      ) {
        await refreshMercadoPagoOrder(
          current.order.$id,
          current.payment.gateway_payment_id || undefined,
          "Consulta Concierge WhatsApp AI"
        ).catch(() => {});
        current = (await getOrderWithDetails(current.order.$id).catch(() => null)) || current;
      }
      matchesByOrderNumber.set(current.order.order_number || current.order.$id, {
        source: "appwrite",
        orderDoc: current.order,
        items: current.items || [],
        payment: current.payment || null,
      });
    }
  }

  // 2. Varredura recente no Appwrite
  try {
    const appwriteOrders = await listAllOrdersAdmin("all");
    for (const doc of appwriteOrders) {
      const orderNum = String(doc.order_number || "").replace(/^#/, "");
      const docDigits = String(doc.customer_document || "").replace(/\D/g, "");
      const docEmail = String(doc.customer_email || "").trim().toLowerCase();
      const docPhoneTail = phoneTailDigits(doc.customer_whatsapp || "");

      const matched =
        (cleanOrderRef && (orderNum.toUpperCase() === cleanOrderRef.toUpperCase() || doc.$id === cleanOrderRef)) ||
        (cleanWhatsappTail && cleanWhatsappTail.length >= 8 && docPhoneTail === cleanWhatsappTail) ||
        (cleanDoc && cleanDoc.length >= 11 && docDigits === cleanDoc) ||
        (cleanEmail && docEmail === cleanEmail);

      if (matched) {
        matchesByOrderNumber.set(doc.order_number || doc.$id, {
          source: "appwrite",
          orderDoc: doc,
          items: doc.items || [],
          payment: doc.payment || null,
        });
      }
    }
  } catch (err) {
    console.warn("[aiConcierge] Erro ao buscar pedidos Appwrite:", (err as Error)?.message);
  }

  // 3. Fallback / enriquecimento local store
  const localOrders = getAllLocalOrders();
  for (const lo of localOrders) {
    const loNum = String(lo.orderNumber || "").replace(/^#/, "");
    const loDoc = String(lo.customer?.document || "").replace(/\D/g, "");
    const loEmail = String(lo.customer?.email || "").trim().toLowerCase();
    const loPhoneTail = phoneTailDigits(lo.customer?.whatsapp || "");

    const matched =
      (cleanOrderRef && (loNum.toUpperCase() === cleanOrderRef.toUpperCase() || lo.id === cleanOrderRef)) ||
      (cleanWhatsappTail && cleanWhatsappTail.length >= 8 && loPhoneTail === cleanWhatsappTail) ||
      (cleanDoc && cleanDoc.length >= 11 && loDoc === cleanDoc) ||
      (cleanEmail && loEmail === cleanEmail);

    if (matched && !matchesByOrderNumber.has(lo.orderNumber)) {
      matchesByOrderNumber.set(lo.orderNumber, {
        source: "local",
        localOrder: lo,
      });
    }
  }

  const normalized = Array.from(matchesByOrderNumber.values())
    .slice(0, 5)
    .map((entry) => {
      if (entry.source === "appwrite") {
        const o = entry.orderDoc;
        let parsedAddress: Record<string, any> = {};
        try {
          parsedAddress = o.delivery_address_json ? JSON.parse(o.delivery_address_json) : {};
        } catch {}

        const status = String(o.status || "awaiting_payment");
        const pay = entry.payment;
        const method = pay?.payment_method === "credit_card" ? "credit_card" : "pix";
        const paymentStatus = pay?.status || "pending";
        const statusTranslation = translateMercadoPagoStatusDetail(
          paymentStatus,
          pay?.gateway_status || paymentStatus,
          method
        );
        const token = checkoutStatusToken(o.$id);
        return {
          orderId: o.$id,
          orderNumber: o.order_number,
          createdAt: o.$createdAt,
          status,
          statusLabelPt: ORDER_STATUS_LABELS_PT[status] || status,
          customerName: o.customer_name || "",
          totalCents: Number(o.total_cents || 0),
          totalFormatted: formatBRL(Number(o.total_cents || 0)),
          paymentMethod: method,
          paymentStatus,
          paymentStatusTitle: statusTranslation.label,
          trackingCode: parsedAddress.trackingCode || o.tracking_code || null,
          shippingMethod: parsedAddress.shippingMethod || null,
          cityState: [parsedAddress.city, parsedAddress.state].filter(Boolean).join("/") || null,
          customerPaymentUrl: `${siteBase}/checkout/retorno?orderId=${encodeURIComponent(o.$id)}&token=${token}`,
          pixCode: status === "awaiting_payment" ? pay?.pix_code || null : null,
          checkoutUrl: status === "awaiting_payment" ? pay?.checkout_url || null : null,
          items: (entry.items || []).map((it: any) => ({
            cabinetName: it.cabinet_name,
            colorName: it.color_name,
            monitorName: it.monitor_name,
            printerName: it.printer_name,
            readerName: it.reader_name,
            quantity: it.quantity || 1,
          })),
        };
      }

      const lo = entry.localOrder;
      const oid = lo.id || lo.orderNumber;
      const token = checkoutStatusToken(oid);
      return {
        orderId: oid,
        orderNumber: lo.orderNumber,
        createdAt: lo.createdAt,
        status: lo.status,
        statusLabelPt: ORDER_STATUS_LABELS_PT[lo.status] || lo.status,
        customerName: lo.customer?.name || "",
        totalCents: Number(lo.totalCents || 0),
        totalFormatted: formatBRL(Number(lo.totalCents || 0)),
        paymentMethod: lo.payment?.method || "pix",
        paymentStatus: lo.payment?.status || "pending",
        paymentStatusTitle: lo.status === "paid" ? "Pagamento aprovado" : "Aguardando confirmação",
        trackingCode: (lo as any).trackingCode || null,
        shippingMethod: lo.shippingMethod?.name || null,
        cityState: [lo.deliveryAddress?.city, lo.deliveryAddress?.state].filter(Boolean).join("/") || null,
        customerPaymentUrl: `${siteBase}/checkout/retorno?orderId=${encodeURIComponent(oid)}&token=${token}`,
        pixCode: lo.status === "awaiting_payment" ? lo.payment?.pixCode || null : null,
        checkoutUrl: lo.status === "awaiting_payment" ? lo.payment?.checkoutUrl || null : null,
        items: (lo.items || []).map((it: any) => ({
          cabinetName: it.cabinet?.name || it.cabinetName,
          colorName: it.color?.name || it.colorName,
          monitorName: it.monitor?.displayName || "Nenhum",
          printerName: it.printer?.displayName || "Nenhum",
          readerName: it.barcodeReader?.displayName || "Nenhum",
          quantity: it.quantity || 1,
        })),
      };
    });

  return {
    ok: true,
    count: normalized.length,
    orders: normalized,
  };
}
