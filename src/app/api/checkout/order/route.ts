import { NextResponse } from "next/server";
import { randomBytes } from "node:crypto";
import { calculateTotemPrice, calculateSafeCardChargeCents } from "@/modules/pricing/pricingEngine";
import {
  isItemKit,
  resolveKitEquipmentSummary,
  mergeServerCatalogKitItems,
  resolveCatalogSaleSubItems,
  doesKitIncludeMonitor,
  getEffectiveKitItems,
  buildOrderDeliveryChecklist,
} from "@/modules/catalog/kitDefaults";
import { computeEffectiveCabinetSpecs } from "@/modules/catalog/monitorCabinetImpact";
import { calculateSelectiveCouponDiscount, CouponDiscountCalculation } from "@/modules/pricing/couponEngine";
import { findUserByCoupon, updateWhitelistUser } from "@/lib/auth/whitelistStore";
import { recordVoucherUsage } from "@/lib/vouchers/voucherStore";
import { CampaignTrackingData } from "@/types/voucher";
import { CustomerInfo, DeliveryAddress, OrderDetails, ManufacturingSpec, CartItem } from "@/types/order";
import { MonitorOption } from "@/types/catalog";
import { saveOrderWithSnapshot, getAppwriteCatalog } from "@/lib/appwrite/server";
import { checkoutStatusToken, createMercadoPagoPayment, requirePaymentConfiguration } from "@/lib/payments/mercadoPago";
import { updateMercadoPagoPayment } from "@/lib/payments/mercadoPagoStore";
import { calculateShippingQuotes, buildShippingQuoteItemPayload } from "@/modules/shipping";
import { findOrCreateCustomerFromCheckout } from "@/lib/customers/customerStore";
import { syncCustomerToAppwrite } from "@/lib/customers/customerAppwrite";
import { saveLocalOrder } from "@/lib/orders/orderStore";
import { setCustomerSession } from "@/lib/customers/customerSession";
import { logEcosystemEvent } from "@/lib/logging/ecosystemLogger";
import { notifyNewOrderOnWhatsApp } from "@/lib/notifications/whatsappNotifier";
import { adsLeadsCartsStore } from "@/lib/analytics/adsLeadsCartsStore";

interface RequestBody {
  sessionId?: string;
  paymentMethod?: "pix" | "credit_card";
  selectedInstallments?: number;
  customer: CustomerInfo;
  deliveryAddress: DeliveryAddress;
  shippingOptionId?: string;
  shippingCents?: number;
  couponCode?: string;
  campaignTracking?: CampaignTrackingData;
  adsAttribution?: Record<string, unknown>;
  items: {
    id?: string;
    modelId: string;
    cabinetName?: string;
    colorId: string;
    colorName?: string;
    monitorId?: string | null;
    monitorName?: string | null;
    cutoutMonitorId?: string | null;
    cutoutMonitorName?: string | null;
    kitItems?: Array<{ id?: string; selected?: boolean }>;
    customMonitor?: Partial<MonitorOption>;
    printerId?: string | null;
    printerName?: string | null;
    readerId?: string | null;
    readerName?: string | null;
    hasScanner?: boolean;
    isKitSelected?: boolean;
    customizationNotes?: string;
    includeAssemblyService?: boolean;
    unitPriceCents?: number;
    quantity: number;
  }[];
}

export async function POST(req: Request) {
  try {
    const body: RequestBody = await req.json();
    const { customer, deliveryAddress, items, shippingOptionId } = body;

    // Salva imediatamente a tentativa de checkout / lead em ads_leads_carts (Appwrite + Local)
    adsLeadsCartsStore
      .upsertFromCheckoutAttempt(
        {
          sessionId: body.sessionId,
          customer: {
            ...(customer || {}),
            ...(deliveryAddress || {}),
          },
          items,
          shippingQuote: { priceCents: body.shippingCents || 0 },
          couponCode: body.couponCode,
          paymentMethod: body.paymentMethod,
        },
        {
          ip: req.headers.get("x-forwarded-for") || "",
          userAgent: req.headers.get("user-agent") || "",
        }
      )
      .catch(() => {});
    const paymentMethod = body.paymentMethod || "pix";
    if (!["pix", "credit_card"].includes(paymentMethod)) {
      return NextResponse.json({ error: "Forma de pagamento inválida." }, { status: 400 });
    }
    try {
      requirePaymentConfiguration();
    } catch {
      return NextResponse.json({ error: "Pagamento temporariamente indisponível. Tente novamente em instantes." }, { status: 503 });
    }

    // 1. Validações preliminares
    if (!customer || !customer.name || !customer.email || !customer.whatsapp) {
      return NextResponse.json(
        { error: "Dados cadastrais incompletos. Informe nome, e-mail e WhatsApp." },
        { status: 400 }
      );
    }

    if (!customer.document || customer.document.replace(/\D/g, "").length !== (customer.personType === "company" ? 14 : 11)) {
      return NextResponse.json(
        { error: "Informe o CPF ou CNPJ do comprador para processar o pagamento." },
        { status: 400 }
      );
    }

    if (!deliveryAddress || !deliveryAddress.cep || !deliveryAddress.street || !deliveryAddress.number || !deliveryAddress.city) {
      return NextResponse.json(
        { error: "Endereço de entrega incompleto. Informe CEP, rua, número e cidade." },
        { status: 400 }
      );
    }

    if (!items || !Array.isArray(items) || items.length === 0) {
      return NextResponse.json(
        { error: "O carrinho deve conter pelo menos 1 totem configurado." },
        { status: 400 }
      );
    }

    // 2. Recálculo Rigoroso dos Preços no Backend (Soberania do Servidor com Catálogo Appwrite)
    let liveCatalog: Awaited<ReturnType<typeof getAppwriteCatalog>> | null = null;
    try {
      liveCatalog = await getAppwriteCatalog();
    } catch {
      liveCatalog = null;
    }

    if (!liveCatalog?.cabinetModels?.length || !liveCatalog.colors?.length) {
      return NextResponse.json({ error: "Catálogo indisponível para confirmar os preços. Tente novamente." }, { status: 503 });
    }
    const catalogCabinets = liveCatalog.cabinetModels;
    const catalogColors = liveCatalog.colors;
    const catalogMonitors = liveCatalog.monitors;
    const catalogPrinters = liveCatalog.printers;
    const catalogReaders = liveCatalog.barcodeReaders;

    let subtotalCents = 0;
    let pixItemsSubtotalCents = 0;
    const validatedCartItems: CartItem[] = [];
    const manufacturingSheets: ManufacturingSpec[] = [];

    for (let i = 0; i < items.length; i++) {
      const rawItem = items[i];
      const model =
        catalogCabinets.find((m: any) => m.id === rawItem.modelId || m.slug === rawItem.modelId);
      if (!model) {
        return NextResponse.json(
          { error: `Modelo inválido informado para o item ${i + 1}: ${rawItem.modelId}` },
          { status: 400 }
        );
      }

      const color =
        catalogColors.find((c: any) => c.id === rawItem.colorId || c.slug === rawItem.colorId);
      if (!color) return NextResponse.json({ error: "Acabamento inválido no carrinho." }, { status: 400 });
      const rawMonitor: MonitorOption | null = rawItem.monitorId
        ? (catalogMonitors.find((m: any) => m.id === rawItem.monitorId) as MonitorOption | undefined) ||
          (String(rawItem.monitorId).startsWith("custom-mon-") || rawItem.customMonitor
            ? {
                id: String(rawItem.monitorId),
                brand: String(rawItem.customMonitor?.brand || "Sob Medida"),
                model: String(rawItem.customMonitor?.model || "Custom"),
                displayName: String(rawItem.customMonitor?.displayName || "Monitor Sob Medida"),
                sizeInches: Number(rawItem.customMonitor?.sizeInches) || 21.5,
                vesaPattern: rawItem.customMonitor?.vesaPattern || "100x100",
                active: true,
                isCustom: true,
                priceAdjustmentCents: 0,
                customDimensions: rawItem.customMonitor?.customDimensions,
              }
            : null)
        : null;
      const resolvedCutoutMonitor: MonitorOption | null = rawItem.cutoutMonitorId
        ? (catalogMonitors.find((m: any) => m.id === rawItem.cutoutMonitorId) as MonitorOption | undefined) ||
          (String(rawItem.cutoutMonitorId).startsWith("custom-mon-") || rawItem.customMonitor
            ? {
                id: String(rawItem.cutoutMonitorId),
                brand: String(rawItem.customMonitor?.brand || "Sob Medida"),
                model: String(rawItem.customMonitor?.model || "Custom"),
                displayName: String(rawItem.customMonitor?.displayName || rawItem.cutoutMonitorName || "Monitor Sob Medida"),
                sizeInches: Number(rawItem.customMonitor?.sizeInches) || 21.5,
                vesaPattern: rawItem.customMonitor?.vesaPattern || "100x100",
                active: true,
                isCustom: true,
                priceAdjustmentCents: 0,
                customDimensions: rawItem.customMonitor?.customDimensions,
              }
            : null)
        : null;
      const isRawKitSelected = Boolean(rawMonitor && isItemKit(rawMonitor));
      const fullSaleSources = {
        monitors: catalogMonitors,
        printers: catalogPrinters,
        barcodeReaders: catalogReaders,
      };
      if (isRawKitSelected && Array.isArray(rawItem.kitItems)) {
        const availableSaleAddons = resolveCatalogSaleSubItems(fullSaleSources);
        const authoritativeKitBase = getEffectiveKitItems(rawMonitor);
        for (const reqSub of rawItem.kitItems) {
          if (!reqSub?.selected || !reqSub.id) continue;
          const reqId = String(reqSub.id).trim();
          if (reqId.startsWith("sale-")) {
            const matchedAddon = availableSaleAddons.find((a) => a.id === reqId);
            if (!matchedAddon || matchedAddon.paused || (matchedAddon.priceCents || 0) <= 0) {
              return NextResponse.json(
                {
                  error:
                    "Um ou mais equipamentos selecionados estão sem estoque (pausados) ou indisponíveis no catálogo atual. Revise o carrinho.",
                },
                { status: 400 }
              );
            }
          } else {
            const matchedBase = authoritativeKitBase.find((b) => b.id === reqId);
            if (matchedBase?.paused) {
              return NextResponse.json(
                {
                  error: `O item "${matchedBase.name}" está temporariamente sem estoque. Revise o carrinho antes de continuar.`,
                },
                { status: 400 }
              );
            }
          }
        }
      }

      const mergedKitMonitor: MonitorOption | null =
        isRawKitSelected && rawMonitor
          ? mergeServerCatalogKitItems(rawMonitor, rawItem.kitItems, fullSaleSources)
          : rawMonitor;

      // Resolver specs físicas / eventual chassi ampliado caso um monitor avulso pago (ex: Dell ou 27") faça parte do Kit
      let soldStandaloneMonitor: MonitorOption | null = null;
      if (mergedKitMonitor && isItemKit(mergedKitMonitor)) {
        const kitMonSub = (mergedKitMonitor.kitItems || []).find(
          (s) =>
            s.selected !== false &&
            !s.paused &&
            (s.category === "monitor" || s.id.startsWith("sale-monitor-")) &&
            s.sourceCatalogId
        );
        if (kitMonSub?.sourceCatalogId) {
          soldStandaloneMonitor =
            (catalogMonitors.find((m: any) => m.id === kitMonSub.sourceCatalogId) as
              | MonitorOption
              | undefined) || null;
        }
      }

      const monitor: MonitorOption | null =
        mergedKitMonitor && isItemKit(mergedKitMonitor)
          ? {
              ...mergedKitMonitor,
              ...(soldStandaloneMonitor
                ? {
                    sizeInches: soldStandaloneMonitor.sizeInches,
                    vesaPattern: soldStandaloneMonitor.vesaPattern,
                    technicalCode: soldStandaloneMonitor.technicalCode,
                  }
                : {}),
              cutoutMonitor: !doesKitIncludeMonitor(mergedKitMonitor.kitItems)
                ? resolvedCutoutMonitor
                : soldStandaloneMonitor?.cabinetImpact?.modifiesCabinetStructure &&
                  soldStandaloneMonitor.cabinetImpact?.feeMode === "enlarged_cabinet"
                ? { ...soldStandaloneMonitor, isKit: false }
                : null,
            }
          : mergedKitMonitor;
      const printer = rawItem.printerId
        ? catalogPrinters.find((p: any) => p.id === rawItem.printerId) || null
        : null;
      const barcodeReader = rawItem.readerId
        ? catalogReaders.find((r: any) => r.id === rawItem.readerId) || null
        : rawItem.hasScanner
        ? catalogReaders[0]
        : null;
      if ((rawItem.monitorId && !monitor) || (rawItem.printerId && !printer) || (rawItem.readerId && !barcodeReader)) {
        return NextResponse.json({ error: "Equipamento indisponível no catálogo. Revise o carrinho." }, { status: 400 });
      }

      if (!Number.isInteger(rawItem.quantity) || rawItem.quantity < 1 || rawItem.quantity > 100) {
        return NextResponse.json({ error: "Quantidade inválida no carrinho." }, { status: 400 });
      }
      const quantity = rawItem.quantity;

      // Validação do serviço de montagem: exclusivo para quem escolheu kit de montagem
      const isKit = isItemKit(monitor);
      const includeAssemblyService = Boolean(rawItem.includeAssemblyService && isKit);

      // Cálculo server-side inegociável
      const pricing = calculateTotemPrice({
        cabinet: model,
        color,
        monitor,
        printer,
        barcodeReader,
        includeAssemblyService,
      });
      const unitPriceCents = paymentMethod === "credit_card" ? pricing.cardTotalPriceCents : pricing.pixTotalPriceCents;
      const itemSubtotalCents = unitPriceCents * quantity;

      subtotalCents += itemSubtotalCents;
      pixItemsSubtotalCents += pricing.pixTotalPriceCents * quantity;

      const cartItem: CartItem = {
        id: rawItem.id || `item_${i + 1}_${Date.now()}`,
        configuration: {
          model,
          color,
          monitor,
          printer,
          barcodeReader,
          customizationNotes: rawItem.customizationNotes || "",
          calculatedPriceCents: unitPriceCents,
          includeAssemblyService,
          assemblyServicePriceCents: includeAssemblyService ? 99900 : 0,
        },
        quantity,
        unitPriceCents,
        subtotalCents: itemSubtotalCents,
      };

      validatedCartItems.push(cartItem);

      // 3. Montar Ficha Técnica de Fabricação para a Router CNC
      const customDims = monitor?.cutoutMonitor?.customDimensions || monitor?.customDimensions;
      const kitEq = resolveKitEquipmentSummary({
        monitor,
        printerName: printer?.displayName,
        readerName: barcodeReader?.displayName,
        cutoutMonitorName: monitor?.cutoutMonitor?.displayName || rawItem.cutoutMonitorName,
      });
      const effectiveCutoutMon =
        !kitEq.hasMonitorInKit && monitor?.cutoutMonitor ? monitor.cutoutMonitor : monitor;

      const screenSpecs = monitor
        ? {
            monitorName: kitEq.isKit ? kitEq.monitorDisplay : monitor.displayName,
            screenCutoutMm: customDims
              ? `Monitor Inteiro: ${customDims.outerWidthCm}x${customDims.outerHeightCm}cm | Tela Visível (Corte): ${customDims.screenWidthCm}x${customDims.screenHeightCm}cm | Barras (Cima:${customDims.bezelTopCm}cm, Baixo:${customDims.bezelBottomCm}cm, Esq:${customDims.bezelLeftCm}cm, Dir:${customDims.bezelRightCm}cm)`
              : `Abertura usinada para tela ${effectiveCutoutMon?.sizeInches || 23.8}" (tolerância de precisão CNC +1.5mm)`,
            vesaPattern: `Padrão VESA ${effectiveCutoutMon?.vesaPattern || "100x100"} mm com insertos roscados M4${customDims?.productUrl ? ` | Link: ${customDims.productUrl}` : ""}`,
          }
        : {
            monitorName: "Não especificado (Painel cego / Pré-disposição)",
            screenCutoutMm: "Sem recorte frontal",
            vesaPattern: "Furação universal VESA 75/100 pré-marcada a laser",
          };

      const printerSpecs =
        printer || kitEq.isKit
          ? {
              printerName: kitEq.isKit ? kitEq.printerDisplay : printer!.displayName,
              slotOpeningMm: `Rasgo de saída ${printer?.paperWidthMm || 80}mm x 6 mm com chanfro ergonômico`,
              rollSize: "Compartimento interno dedicado para bobina térmica 80mm",
            }
          : {
              printerName: "Sem impressora instalada",
              slotOpeningMm: "Painel cego sem abertura de bobina",
              rollSize: "N/A",
            };

      const scannerSpecs =
        barcodeReader || kitEq.hasReader
          ? {
              hasScanner: true,
              scannerName: kitEq.hasReader ? kitEq.readerDisplay : barcodeReader!.displayName,
              windowSpecs: "Janela usinada 65 x 45 mm com visor acrílico cristal 2mm antirreflexo",
            }
          : {
              hasScanner: false,
              scannerName: "Sem leitor frontal",
              windowSpecs: "Sem rasgo óptico",
            };

      const deliveryChecklist = buildOrderDeliveryChecklist({
        cabinetName: model.name,
        colorName: color.name,
        quantity,
        monitor,
        printerName: printer?.displayName,
        readerName: barcodeReader?.displayName,
        cutoutMonitorName: monitor?.cutoutMonitor?.displayName || rawItem.cutoutMonitorName,
        includeAssemblyService,
      });

      const effectiveCabSpecs = computeEffectiveCabinetSpecs(model, monitor);

      const manufacturingSpec: ManufacturingSpec = {
        itemIndex: i + 1,
        cabinetModelName: model.name,
        dimensionsMm: {
          ...(model.dimensions || {}),
          heightMm: effectiveCabSpecs.heightMm,
          widthMm: effectiveCabSpecs.widthMm,
          depthMm: effectiveCabSpecs.depthMm,
          weightKg: effectiveCabSpecs.weightKg,
          ...(effectiveCabSpecs.impact.structuralNotes
            ? { structuralNotes: effectiveCabSpecs.impact.structuralNotes }
            : {}),
        },
        colorName: color.name,
        finishType: "Pintura Eletrostática a Pó Microtexturizada (Cura 200°C)",
        screenSpecs,
        printerSpecs,
        scannerSpecs,
        ventilationSpecs: "Grelhas de exaustão térmica convectiva superior e inferior (passagem de ar 35 CFM)",
        securityLock: "Fechadura tipo tubular escamoteável com segredo e par de chaves",
        customizationNotes: rawItem.customizationNotes || "",
        isCustomMonitor: Boolean(monitor?.isCustom || customDims),
        customDimensions: customDims || null,
        assemblyService: includeAssemblyService
          ? "Serviço de Montagem Especializada Contratado (+ R$ 999,00) — Entregar Totem 100% montado, cabeado e testado em bancada (Pronto para ligar na tomada)"
          : kitEq.isKit
          ? `Montagem Própria pelo Cliente — Enviar Gabinete + ${kitEq.selectedCount} itens selecionados do Kit (${kitEq.selectedItemsSummary || "Nenhum"})${
              kitEq.removedSubItems.length > 0
                ? ` • ATENÇÃO: NÃO ENVIAR (${kitEq.removedItemsSummary})`
                : ""
            }`
          : "Apenas Gabinete Físico (Sem envio de equipamentos eletrônicos • Somente furação CNC)",
        isKit: kitEq.isKit,
        kitItemsSnapshot: kitEq.isKit ? getEffectiveKitItems(monitor) : [],
        deliveryChecklist,
        status: "ready_for_cutting",
      };

      manufacturingSheets.push(manufacturingSpec);
    }

    // 3.1. Recálculo Soberano do Cupom de Desconto no Backend (Apenas no Gabinete)
    let discountCents = 0;
    let appliedCouponCode: string | undefined;
    let sellerEmail: string | undefined;
    let sellerCommissionCents = 0;
    let matchedSeller: any = null;
    let executedCouponResult: CouponDiscountCalculation | null = null;

    if (body.couponCode) {
      const seller = await findUserByCoupon(body.couponCode);
      if (seller && seller.status === "active") {
        const couponResult = calculateSelectiveCouponDiscount(validatedCartItems, {
          code: seller.couponCode!,
          sellerId: seller.id,
          sellerEmail: seller.email,
          sellerName: seller.name,
          discountPercent: seller.discountPercent || 10,
          commissionPercent: seller.commissionPercent || 8,
          active: true,
          eligibleCategory: "cabinet_only",
        });

        if (couponResult.isValid && couponResult.discountCents > 0) {
          discountCents = couponResult.discountCents;
          appliedCouponCode = seller.couponCode;
          sellerEmail = seller.email;
          sellerCommissionCents = couponResult.sellerCommissionCents;
          subtotalCents = couponResult.finalSubtotalCents;
          matchedSeller = seller;
          executedCouponResult = couponResult;

          // Atualizar faturamento e comissão atribuídos ao vendedor na Whitelist
          await updateWhitelistUser(seller.id, {
            totalSalesCents: (seller.totalSalesCents || 0) + couponResult.eligibleCabinetsSubtotalCents,
            totalCommissionCents: (seller.totalCommissionCents || 0) + sellerCommissionCents,
          });
        }
      }
    }

    // 4. Geração do Número de Pedido Exclusivo
    const randomHex = randomBytes(6).toString("hex").toUpperCase();
    const currentYear = new Date().getFullYear();
    const orderNumber = `TOT-${currentYear}-${randomHex}`;
    const orderId = `ord_${Date.now()}_${randomHex.toLowerCase()}`;

    // 5. Recálculo Soberano do Frete no Servidor (Prevenção de Adulteração e Garantia de Preço)
    let shippingCents = 0;
    let selectedShippingInfo = null;

    if (shippingOptionId) {
      for (let attempt = 1; attempt <= 3; attempt++) {
        const shippingCalculation = await calculateShippingQuotes({
          destinationCep: deliveryAddress.cep,
          catalogCabinetsOverride: catalogCabinets as any,
          items: validatedCartItems.map((it) => buildShippingQuoteItemPayload(it)),
        });

        if (shippingCalculation.ok && shippingCalculation.quotes.length > 0) {
          const found = shippingCalculation.quotes.find(
            (q) => q.id === shippingOptionId && q.isAvailable
          );
          if (found) {
            shippingCents = found.priceCents;
            selectedShippingInfo = {
              id: found.id,
              name: found.name,
              carrier: found.carrier,
              priceCents: found.priceCents,
              deliveryDaysMin: found.deliveryDaysMin,
              deliveryDaysMax: found.deliveryDaysMax,
            };
            break;
          }
        }
        if (attempt < 3) {
          await new Promise((r) => setTimeout(r, 300 * attempt));
        }
      }
    }

    if (!selectedShippingInfo) {
      return NextResponse.json({ error: "Selecione uma opção de entrega válida e recalcule o frete." }, { status: 400 });
    }

    const basePixSubtotalCents = Math.max(0, pixItemsSubtotalCents - discountCents);
    const basePixTotalCents = basePixSubtotalCents + shippingCents;
    const safeCardTotalCents = calculateSafeCardChargeCents(basePixTotalCents);

    const totalCents = paymentMethod === "credit_card" ? safeCardTotalCents : basePixTotalCents;
    subtotalCents = paymentMethod === "credit_card" ? Math.max(0, safeCardTotalCents - shippingCents) : basePixSubtotalCents;

    if (!Number.isSafeInteger(totalCents) || totalCents <= 0) {
      return NextResponse.json({ error: "Valor do pedido inválido." }, { status: 400 });
    }

    // 5.1. Registro Auditado e Imutável da Utilização do Voucher com Link Tracking
    if (appliedCouponCode && matchedSeller && executedCouponResult) {
      try {
        await recordVoucherUsage({
          voucherCode: appliedCouponCode,
          orderId,
          orderNumber,
          orderStatus: "awaiting_payment",
          customer: {
            name: customer.name.trim(),
            email: customer.email.trim().toLowerCase(),
            whatsapp: customer.whatsapp.trim(),
            document: customer.document?.trim(),
            city: deliveryAddress.city.trim(),
            state: deliveryAddress.state?.trim() || "SP",
          },
          influencer: {
            sellerId: matchedSeller.id,
            name: matchedSeller.name,
            email: matchedSeller.email,
            pixKey: matchedSeller.pixKey,
            phone: matchedSeller.phone,
            commissionPercent: matchedSeller.commissionPercent || 8,
          },
          financials: {
            grossItemsTotalCents: validatedCartItems.reduce((acc, c) => acc + c.subtotalCents, 0),
            eligibleCabinetBaseCents: executedCouponResult.eligibleCabinetsSubtotalCents,
            discountPercent: executedCouponResult.discountPercent,
            discountCents,
            shippingCents,
            finalOrderTotalCents: totalCents,
            influencerCommissionCents: sellerCommissionCents,
            payoutStatus: "pending",
            payoutNotes: "Pedido criado e aguardando confirmação do pagamento para liberação do repasse ao influencer.",
          },
          campaignTracking: body.campaignTracking || {
            hasTracking: false,
            device: "desktop",
            capturedAt: new Date().toISOString(),
          },
        });
      } catch (voucherLogErr) {
        console.warn("Aviso ao registrar auditoria de voucher:", voucherLogErr);
      }
    }

    // Persist the immutable price snapshot before contacting the payment provider (validade comercial de 24h).
    const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();
    const now = new Date();

    // 7. Persistência e Congelamento de Snapshot Imutável de Venda no Appwrite
    const clampedInstallments =
      paymentMethod === "credit_card"
        ? Math.max(1, Math.min(10, Math.round(Number(body.selectedInstallments) || 1)))
        : undefined;
    const rawAttr = body.adsAttribution && typeof body.adsAttribution === "object" ? body.adsAttribution : null;
    const compactAdsAttribution = rawAttr
      ? {
          isGoogleAdsOrigin: Boolean(rawAttr.isGoogleAdsOrigin),
          gclid: rawAttr.gclid ? String(rawAttr.gclid).slice(0, 140) : undefined,
          gbraid: rawAttr.gbraid ? String(rawAttr.gbraid).slice(0, 140) : undefined,
          wbraid: rawAttr.wbraid ? String(rawAttr.wbraid).slice(0, 140) : undefined,
          gadSource: rawAttr.gadSource ? String(rawAttr.gadSource).slice(0, 32) : undefined,
          gadCampaignId: rawAttr.gadCampaignId ? String(rawAttr.gadCampaignId).slice(0, 40) : undefined,
          utmSource: rawAttr.utmSource ? String(rawAttr.utmSource).slice(0, 80) : undefined,
          utmMedium: rawAttr.utmMedium ? String(rawAttr.utmMedium).slice(0, 80) : undefined,
          utmCampaign: rawAttr.utmCampaign ? String(rawAttr.utmCampaign).slice(0, 120) : undefined,
          utmTerm: rawAttr.utmTerm ? String(rawAttr.utmTerm).slice(0, 120) : undefined,
          firstTouchAt: rawAttr.firstTouchAt ? String(rawAttr.firstTouchAt).slice(0, 40) : undefined,
          firstTouchSource: rawAttr.firstTouchSource ? String(rawAttr.firstTouchSource).slice(0, 60) : undefined,
        }
      : undefined;

    let appwriteResult: { orderId: string; orderNumber: string } | null = null;
    try {
      appwriteResult = await saveOrderWithSnapshot({
        orderNumber,
        customer,
        deliveryAddress: {
          ...deliveryAddress,
          basePixTotalCents,
          safeCardTotalCents,
          ...(clampedInstallments ? { selectedInstallments: clampedInstallments } : {}),
          ...(body.sessionId ? { originSessionId: String(body.sessionId).slice(0, 80) } : {}),
          ...(compactAdsAttribution ? { adsAttribution: compactAdsAttribution } : {}),
          ...(body.campaignTracking ? { campaignTracking: body.campaignTracking } : {}),
        } as any,
        shippingMethod: selectedShippingInfo,
        couponCode: appliedCouponCode,
        discountCents,
        subtotalCents,
        shippingCents,
        totalCents,
        status: "awaiting_payment",
        manufacturingSheetJson: JSON.stringify(manufacturingSheets),
        items: validatedCartItems.map((item) => {
          const kitEq = resolveKitEquipmentSummary({
            monitor: item.configuration.monitor,
            printerName: item.configuration.printer?.displayName,
            readerName: item.configuration.barcodeReader?.displayName,
          });
          return {
            cabinetName: item.configuration.model.name,
            colorName: item.configuration.color.name,
            monitorName:
              (kitEq.isKit ? kitEq.monitorDisplay : item.configuration.monitor?.displayName || "Nenhum") +
              (item.configuration.includeAssemblyService ? " (100% Montado de Fábrica)" : ""),
            printerName: kitEq.isKit ? kitEq.printerDisplay : item.configuration.printer?.displayName || "Nenhum",
            readerName: kitEq.hasReader
              ? kitEq.readerDisplay
              : kitEq.isKit
              ? kitEq.accessoriesSummary || "Kit Completo (Coolers + Régua + Cabos)"
              : "Nenhum",
            unitPriceCents: item.unitPriceCents,
            quantity: item.quantity,
            subtotalCents: item.subtotalCents,
          };
        }),
        payment: {
          provider: "mercadopago",
          method: paymentMethod,
          amountCents: totalCents,
          status: "pending",
          pixCode: "",
          expiresAt,
        },
      });
    } catch (persistErr: any) {
      console.error("Não foi possível persistir o pedido antes do pagamento.");
      return NextResponse.json({ error: "Não foi possível salvar o pedido. Nenhuma cobrança foi iniciada. Tente novamente." }, { status: 503 });
    }

    const payment = await createMercadoPagoPayment({
      orderId: appwriteResult!.orderId,
      orderNumber,
      amountCents: totalCents,
      customer,
      deliveryAddress,
      method: paymentMethod,
      defaultInstallments: clampedInstallments,
    });
    await updateMercadoPagoPayment(appwriteResult!.orderId, {
      pix_code: payment.pixCode,
      expires_at: payment.expiresAt,
      gateway_payment_id: "gatewayPaymentId" in payment ? payment.gatewayPaymentId : "",
      gateway_preference_id: "gatewayPreferenceId" in payment ? payment.gatewayPreferenceId : "",
      checkout_url: "checkoutUrl" in payment ? payment.checkoutUrl : "",
      gateway_status: payment.gatewayStatus || "pending",
    });

    const orderDetails: OrderDetails = {
      id: appwriteResult?.orderId || orderId,
      orderNumber,
      createdAt: now.toISOString(),
      customer,
      deliveryAddress,
      items: validatedCartItems,
      subtotalCents,
      shippingCents,
      shippingMethod: selectedShippingInfo,
      totalCents,
      status: "awaiting_payment",
      payment: {
        ...payment,
        statusToken: checkoutStatusToken(appwriteResult!.orderId),
        ...(clampedInstallments ? { selectedInstallments: clampedInstallments } : {}),
      },
      manufacturingSheets,
    };

    // 8. Persistência Local e Indexação Automática do Cliente
    try {
      saveLocalOrder(orderDetails);
      adsLeadsCartsStore
        .upsertFromCheckoutAttempt(
          {
            sessionId: body.sessionId,
            orderNumber,
            funnelStage: "pix_generated",
            customer: {
              ...(customer || {}),
              ...(deliveryAddress || {}),
            },
            items,
            shippingQuote: {
              priceCents: shippingCents,
              carrierName: selectedShippingInfo?.carrier || "",
              deliveryDays: selectedShippingInfo?.deliveryDaysMax || 0,
            },
            discountCents,
            couponCode: appliedCouponCode || body.couponCode,
            paymentMethod,
          },
          {
            ip: req.headers.get("x-forwarded-for") || "",
            userAgent: req.headers.get("user-agent") || "",
          }
        )
        .catch(() => {});
      const customerAccount = findOrCreateCustomerFromCheckout(customer, deliveryAddress, totalCents);
      await setCustomerSession(customerAccount);
      syncCustomerToAppwrite(customerAccount).catch(() => {});

      logEcosystemEvent({
        category: "orders",
        level: "info",
        action: "Novo Pedido Gerado",
        target: `Pedido #${orderNumber}`,
        details: `Pedido de ${customer.name} no valor de R$ ${(totalCents / 100).toLocaleString("pt-BR", { minimumFractionDigits: 2 })} (${paymentMethod.toUpperCase()}).`,
        actor: "Cliente (Checkout)",
        metadata: {
          orderNumber,
          customerName: customer.name,
          email: customer.email,
          paymentMethod,
          totalCents,
          itemsCount: validatedCartItems.length,
        },
      });
    } catch (custErr) {
      console.warn("Aviso ao vincular conta de cliente:", custErr);
    }

    // 9. Notificação imediata no WhatsApp (Ronaldo e Daniela) via API FooodNext
    await notifyNewOrderOnWhatsApp(orderDetails, {
      couponCode: appliedCouponCode,
      discountCents,
    });

    return NextResponse.json({
      ok: true,
      order: orderDetails,
      couponCode: appliedCouponCode || null,
      discountCents,
      sellerCommissionCents,
      appwriteOrderId: appwriteResult?.orderId || null,
      message: "Ordem de pedido gerada com sucesso, recalculada pelo servidor e persistida no Appwrite.",
    });
  } catch (error: any) {
    console.error("Erro no processamento do checkout:", error);
    return NextResponse.json(
      { error: "Não foi possível concluir o pedido. Tente novamente em instantes." },
      { status: 500 }
    );
  }
}
