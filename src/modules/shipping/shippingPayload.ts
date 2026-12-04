import { CartItem } from "@/types/order";
import { ShippingItemInput } from "@/types/shipping";
import { calculateTotemPrice } from "@/modules/pricing/pricingEngine";
import { resolveKitEquipmentSummary } from "@/modules/catalog/kitDefaults";

/**
 * Monta o payload de cotação de frete de um item do carrinho de forma uniforme
 * para CartView, CheckoutView e recálculo no servidor, informando se há Kit/equipamentos físicos.
 */
export function buildShippingQuoteItemPayload(item: CartItem): ShippingItemInput {
  const { configuration, quantity } = item;
  const pricing = calculateTotemPrice({
    cabinet: configuration.model,
    color: configuration.color,
    monitor: configuration.monitor,
    printer: configuration.printer,
    barcodeReader: configuration.barcodeReader,
    includeAssemblyService: configuration.includeAssemblyService,
  });

  const kitEq = resolveKitEquipmentSummary({
    monitor: configuration.monitor,
    printerName: configuration.printer?.displayName,
    readerName: configuration.barcodeReader?.displayName,
  });

  const hasPaidMonitor = Boolean(
    !kitEq.isKit &&
      configuration.monitor &&
      Number(configuration.monitor.priceAdjustmentCents || 0) > 0
  );
  const hasPaidPrinter = Boolean(
    !kitEq.isKit &&
      configuration.printer &&
      Number(configuration.printer.priceAdjustmentCents || 0) > 0
  );
  const hasPaidReader = Boolean(
    !kitEq.isKit &&
      configuration.barcodeReader &&
      Number(configuration.barcodeReader.priceAdjustmentCents || 0) > 0
  );

  return {
    modelId: configuration.model.id,
    quantity,
    unitPriceCents: pricing.cardTotalPriceCents,
    declaredValueCents: pricing.cardTotalPriceCents,
    hasKit: kitEq.isKit,
    hasMonitor: kitEq.isKit ? kitEq.hasMonitorInKit : hasPaidMonitor,
    hasPrinter: kitEq.isKit ? kitEq.hasPrinterInKit : hasPaidPrinter,
    hasReader: kitEq.isKit ? kitEq.hasReader : hasPaidReader,
    includeAssemblyService: Boolean(kitEq.isKit && configuration.includeAssemblyService),
  };
}
