import { ShippingOptionId, ShippingQuote } from "@/types/shipping";

export interface QuotePriceDisplay {
  label: string;
  isFree: boolean;
  isUnavailable: boolean;
}

/**
 * Ordena cotações para exibição ao cliente:
 * 1) Modalidades de envio disponíveis (Correios / Transportadora), preservando ordem original
 * 2) Retirada na Fábrica disponível (sempre clicável, nunca acima do envio)
 * 3) Modalidades indisponíveis por último
 */
export function orderQuotesForDisplay(quotes: ShippingQuote[]): ShippingQuote[] {
  const deliveryAvailable: ShippingQuote[] = [];
  const pickupAvailable: ShippingQuote[] = [];
  const unavailable: ShippingQuote[] = [];

  for (const q of quotes) {
    if (!q.isAvailable) {
      unavailable.push(q);
    } else if (q.id === "retirada_fabrica") {
      pickupAvailable.push(q);
    } else {
      deliveryAvailable.push(q);
    }
  }

  return [...deliveryAvailable, ...pickupAvailable, ...unavailable];
}

/**
 * Mantém seleção explícita já feita pelo cliente caso continue disponível;
 * caso contrário retorna null para impedir pré-seleção automática de Retirada na Fábrica.
 */
export function resolveShippingSelectionAfterQuoteFetch(params: {
  currentSelectedId: ShippingOptionId | string | null;
  quotes: ShippingQuote[];
}): ShippingOptionId | null {
  const { currentSelectedId, quotes } = params;
  if (!currentSelectedId) {
    return null;
  }

  const stillAvailable = quotes.find(
    (q) => q.id === currentSelectedId && q.isAvailable
  );
  return stillAvailable ? stillAvailable.id : null;
}

/**
 * Formata o preço exibido à direita do card de frete, garantindo que opções
 * indisponíveis com priceCents === 0 nunca apareçam como "Grátis".
 */
export function formatQuotePriceDisplay(quote: Pick<ShippingQuote, "isAvailable" | "priceCents">): QuotePriceDisplay {
  if (!quote.isAvailable) {
    return {
      label: "Indisponível",
      isFree: false,
      isUnavailable: true,
    };
  }
  if (quote.priceCents === 0) {
    return {
      label: "Grátis",
      isFree: true,
      isUnavailable: false,
    };
  }
  return {
    label: (quote.priceCents / 100).toLocaleString("pt-BR", {
      style: "currency",
      currency: "BRL",
    }),
    isFree: false,
    isUnavailable: false,
  };
}
