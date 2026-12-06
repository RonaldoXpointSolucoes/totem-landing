import { CartItem } from "@/types/order";
import { ShippingItemInput } from "@/types/shipping";
import { calculateTotemPrice } from "@/modules/pricing/pricingEngine";
import { resolveKitEquipmentSummary } from "@/modules/catalog/kitDefaults";
import { resolveMonitorCabinetImpact } from "@/modules/catalog/monitorCabinetImpact";

/**
 * Monta o payload de cotação de frete de um item do carrinho de forma uniforme
 * para CartView, CheckoutView e recálculo no servidor, informando se há Kit/equipamentos físicos
 * e qual monitor de recorte impacta dimensões/peso da caixa.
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

  const monitorRes = resolveMonitorCabinetImpact(configuration.monitor);
  const hasPaidPhysicalMonitor = Boolean(
    !kitEq.isKit && monitorRes.equipmentMonitorPriceCents > 0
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
    hasMonitor: kitEq.isKit ? kitEq.hasMonitorInKit : hasPaidPhysicalMonitor,
    hasPrinter: kitEq.isKit ? kitEq.hasPrinterInKit : hasPaidPrinter,
    hasReader: kitEq.isKit ? kitEq.hasReader : hasPaidReader,
    includeAssemblyService: Boolean(kitEq.isKit && configuration.includeAssemblyService),
    monitorId: !kitEq.isKit ? configuration.monitor?.id || null : null,
    cutoutMonitorId: kitEq.isKit
      ? configuration.monitor?.cutoutMonitor?.id || null
      : configuration.monitor?.id || null,
    printerId: configuration.printer?.id || null,
    readerId: configuration.barcodeReader?.id || null,
  };
}
