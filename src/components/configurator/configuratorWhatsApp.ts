import { siteConfig } from "@/config/site";
import { formatBRL } from "@/modules/pricing/pricingEngine";
import { trackEvent, ANALYTICS_EVENTS } from "@/lib/analytics/tracker";

/**
 * Resumo legível da montagem atual do configurador, usado para pré-preencher
 * a conversa de WhatsApp com o consultor (sem qualquer autoridade sobre preço:
 * o valor é apenas uma estimativa — o backend recalcula no checkout).
 */
export interface ConfiguratorWhatsAppSummary {
  modelId: string;
  modelName: string;
  colorName?: string | null;
  purchaseModeLabel?: string | null;
  monitorLabel?: string | null;
  printerLabel?: string | null;
  readerLabel?: string | null;
  includeAssemblyService?: boolean;
  estimatedPixCents: number;
  stepNumber: number;
  totalSteps: number;
}

export function buildConfiguratorWhatsAppMessage(
  summary: ConfiguratorWhatsAppSummary,
  pageUrl?: string
): string {
  const lines: string[] = [
    "Olá! Estou montando meu totem no site e queria tirar uma dúvida.",
    "",
    `*Minha montagem (etapa ${summary.stepNumber} de ${summary.totalSteps}):*`,
    `• Gabinete: ${summary.modelName}`,
  ];
  if (summary.colorName) lines.push(`• Acabamento: ${summary.colorName}`);
  if (summary.purchaseModeLabel) lines.push(`• Modalidade: ${summary.purchaseModeLabel}`);
  if (summary.monitorLabel) lines.push(`• Monitor: ${summary.monitorLabel}`);
  if (summary.printerLabel) lines.push(`• Impressora: ${summary.printerLabel}`);
  if (summary.readerLabel) lines.push(`• Leitor: ${summary.readerLabel}`);
  if (summary.includeAssemblyService) lines.push("• Montagem de fábrica: Sim");
  lines.push(`• Estimativa atual: ${formatBRL(summary.estimatedPixCents)} no PIX`);
  if (pageUrl) {
    lines.push("", `Link da montagem: ${pageUrl}`);
  }
  return lines.join("\n");
}

export function buildConfiguratorWhatsAppUrl(
  summary: ConfiguratorWhatsAppSummary,
  pageUrl?: string
): string {
  const text = buildConfiguratorWhatsAppMessage(summary, pageUrl);
  return `https://wa.me/${siteConfig.links.whatsappRaw}?text=${encodeURIComponent(text)}`;
}

/**
 * Atualiza o href do link com a URL viva da montagem (sincronizada via replaceState).
 * Deve rodar em pointerdown/focus: o interceptor global de WhatsApp (MarketingPixels)
 * lê o href na fase de captura do clique, antes do onClick do React.
 */
export function refreshConfiguratorWhatsAppHref(
  anchor: HTMLAnchorElement,
  summary: ConfiguratorWhatsAppSummary
): string {
  const pageUrl = typeof window !== "undefined" ? window.location.href : undefined;
  const url = buildConfiguratorWhatsAppUrl(summary, pageUrl);
  try {
    anchor.href = url;
  } catch {}
  return url;
}

/**
 * Handler de clique para links de WhatsApp do configurador:
 * atualiza o href com o link vivo da montagem (URL sincronizada) e dispara o
 * evento oficial WHATSAPP_CLICK com a origem `configurator_*` (o tracker deduplica
 * com o interceptor global, que usa a mesma origem via data-whatsapp-source).
 */
export function handleConfiguratorWhatsAppClick(
  event: { currentTarget: HTMLAnchorElement },
  summary: ConfiguratorWhatsAppSummary,
  source: string,
  buttonId: string
): void {
  const url = refreshConfiguratorWhatsAppHref(event.currentTarget, summary);
  trackEvent(ANALYTICS_EVENTS.WHATSAPP_CLICK, {
    source,
    buttonId,
    number: siteConfig.links.whatsappRaw,
    url,
    modelId: summary.modelId,
    modelName: summary.modelName,
    totalPriceCents: summary.estimatedPixCents,
    step: summary.stepNumber,
  });
}
