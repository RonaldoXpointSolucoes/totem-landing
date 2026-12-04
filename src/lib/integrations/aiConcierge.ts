import { timingSafeEqual } from "node:crypto";
import { siteConfig } from "@/config/site";
import {
  getAppwriteCatalog,
  getOrderWithDetails,
  listAllOrdersAdmin,
} from "@/lib/appwrite/server";
import { findUserByCoupon } from "@/lib/auth/whitelistStore";
import { createSharedCart } from "@/lib/cart/sharedCartStore";
import { normalizePhone } from "@/lib/customers/customerStore";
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
import { getEffectiveKitItems, isItemKit, resolveKitEquipmentSummary } from "@/modules/catalog/kitDefaults";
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
  printerQuery?: string;
  readerQuery?: string;
  includeAssemblyService?: boolean;
  quantity?: number;
  cep?: string;
  couponCode?: string;
  title?: string;
  generateShareLink?: boolean;
  siteUrl?: string;
}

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

export function buildConfiguratorUrl(params: {
  siteUrl?: string;
  modelSlug?: string;
  colorSlug?: string;
  step?: number;
}): string {
  const base = (params.siteUrl || siteConfig.url || "https://totem.xpointsolucoes.com.br").replace(/\/$/, "");
  const search = new URLSearchParams();
  search.set("modelo", params.modelSlug || "cabinet-wall");
  search.set("etapa", String(params.step || 1));
  if (params.colorSlug) search.set("cor", params.colorSlug);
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

  lines.push("## 3. Kits All-in-One e Monitores / Equipamentos Homologados");
  for (const mon of catalog.monitors.filter((m) => m.active !== false)) {
    const kitFlag = isItemKit(mon);
    const kitItems = kitFlag ? getEffectiveKitItems(mon) : [];
    const priceCents = kitFlag
      ? kitItems.filter((i) => i.selected !== false && !i.paused).reduce((acc, i) => acc + (i.priceCents || 0), 0)
      : Number(mon.priceAdjustmentCents || 0);
    lines.push(
      `- **${mon.displayName}**${kitFlag ? " [KIT COMPLETO]" : ""}: ${priceCents > 0 ? `+ ${formatBRL(priceCents)} no PIX` : "Furação CNC homologada (+ R$ 0,00 para cliente fornecer equipamento)"}`
    );
    if (kitFlag && kitItems.length > 0) {
      lines.push(
        `  - Itens do kit: ${kitItems.map((i) => `${i.name} (${formatBRL(i.priceCents || 0)})`).join(" | ")}`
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
    title: "Catálogo Oficial Totem Pro — X-Point Soluções",
    markdown,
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
      monitorsCount: catalog.monitors.filter((m) => m.active !== false).length,
      printersCount: catalog.printers.filter((p) => p.active !== false).length,
      readersCount: catalog.barcodeReaders.filter((r) => r.active !== false).length,
    },
  };
}

export async function calculateConciergeQuote(input: ConciergeQuoteInput) {
  const catalog = await loadLiveCatalogWithFallback();
  const model = resolveCabinetModel(catalog, input.modelQuery);
  const color = resolveColorOption(catalog, input.colorQuery);
  const monitor = findOptionalEquipment(catalog.monitors, input.monitorQuery, true);
  const printer = findOptionalEquipment(catalog.printers, input.printerQuery, false);
  const barcodeReader = findOptionalEquipment(catalog.barcodeReaders, input.readerQuery, false);
  const quantity = Math.max(1, Math.min(100, Math.round(Number(input.quantity) || 1)));
  const includeAssemblyService = Boolean(input.includeAssemblyService);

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

  const directConfiguratorUrl = buildConfiguratorUrl({
    siteUrl: input.siteUrl,
    modelSlug: canonicalModelParam(model),
    colorSlug: canonicalColorParam(color),
    step: 1,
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

  return {
    ok: true,
    source: catalog.source,
    configuration: {
      model: { id: model.id, slug: model.slug, name: model.name },
      color: { id: color.id, slug: color.slug, name: color.name, adjustmentCents: color.priceAdjustmentCents || 0 },
      monitorOrKit: monitor ? { id: monitor.id, name: monitor.displayName, isKit: isItemKit(monitor) } : null,
      printer: printer ? { id: printer.id, name: printer.displayName } : null,
      barcodeReader: barcodeReader ? { id: barcodeReader.id, name: barcodeReader.displayName } : null,
      includeAssemblyService,
      quantity,
      appliedCoupon,
    },
    pricing: {
      unitPixCents: unitBreakdown.pixTotalPriceCents,
      unitPixFormatted: formatBRL(unitBreakdown.pixTotalPriceCents),
      subtotalPixCents: netPixSubtotalCents,
      subtotalPixFormatted: formatBRL(netPixSubtotalCents),
      discountCents,
      discountFormatted: formatBRL(discountCents),
      subtotalCard1xCents: cardSubtotal.safeCardChargeCents,
      subtotalCard1xFormatted: formatBRL(cardSubtotal.safeCardChargeCents),
      subtotalCard10xInstallmentCents: cardSubtotal.buyer10xInstallmentCents,
      subtotalCard10xInstallmentFormatted: formatBRL(cardSubtotal.buyer10xInstallmentCents),
      shippingCents,
      shippingFormatted: formatBRL(shippingCents),
      totalPixWithShippingCents,
      totalPixWithShippingFormatted: formatBRL(totalPixWithShippingCents),
      totalCard1xWithShippingCents: cardWithShipping.safeCardChargeCents,
      totalCard1xWithShippingFormatted: formatBRL(cardWithShipping.safeCardChargeCents),
      totalCard10xInstallmentCents: cardWithShipping.buyer10xInstallmentCents,
      totalCard10xInstallmentFormatted: formatBRL(cardWithShipping.buyer10xInstallmentCents),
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
