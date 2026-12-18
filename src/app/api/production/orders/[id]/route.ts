import { NextResponse } from "next/server";
import { getProductionSessionFromCookies } from "@/lib/auth/session";
import {
  getOrderWithDetails,
  invalidateOrdersAdminCache,
  updateOrderAdmin,
} from "@/lib/appwrite/server";
import { serializeDeliveryAddressWithBudget } from "@/lib/appwrite/deliveryAddressBudget";
import {
  getAllLocalOrders,
  updateLocalOrderAdmin,
} from "@/lib/orders/orderStore";
import {
  loadConsolidatedOrders,
  normalizeLocalOrderToConsolidated,
} from "@/lib/orders/loadConsolidatedOrders";
import {
  ProductionStageKey,
  isValidProductionStage,
  validateProductionTransition,
  buildStatusUpdateForProductionStage,
  resolveOrderProductionStage,
} from "@/lib/production/productionStages";
import { loadProductionWorkshopConfig } from "@/lib/production/productionConfig";
import {
  applyCardStatusTransitionTelemetry,
  applyStageTransitionTelemetry,
  applyWorkTimerAction,
  computeCurrentWorkshopWipSnapshot,
  isCollectionOrTerminalStageDef,
} from "@/lib/production/productionTelemetryServer";
import { ProductionCardOperationalStatusId } from "@/lib/production/cardStatus";
import { sanitizeCardAssignees } from "@/lib/production/productionTeam";
import {
  isOrderEligibleForProduction,
  mergeProductionExecutionPatch,
  sanitizeOrderForProduction,
} from "@/lib/production/sanitizeOrderForProduction";
import {
  appendCardAuditEntriesToExec,
  buildOrderMutationAuditEntries,
} from "@/lib/production/productionAudit";
import { appendProductionAuditLogs } from "@/lib/production/productionAuditServer";
import { publishProductionRealtimeEvent } from "@/lib/production/productionRealtimeHub";
import { resolveOdooStageIdForProductionStage } from "@/lib/odoo/odooStageMap";
import {
  beginLocalBoardWrite,
  recordLocalOrderMutationLock,
} from "@/lib/odoo/odooMutationLocks";
import { logEcosystemEvent } from "@/lib/logging/ecosystemLogger";
import {
  loadCutFileLibrary,
  syncOrderCutFilesIntoLibrary,
} from "@/lib/production/cutFileLibraryServer";

function safeParseJson(raw: unknown): Record<string, any> {
  if (!raw) return {};
  if (typeof raw === "object") return raw as Record<string, any>;
  try {
    const parsed = JSON.parse(String(raw));
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

export async function PATCH(
  req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const session = await getProductionSessionFromCookies();
  if (!session) {
    return NextResponse.json(
      { ok: false, error: "Autenticação do Chão de Fábrica necessária." },
      { status: 401 }
    );
  }

  const endBoardWrite = beginLocalBoardWrite();
  try {
    const { id } = await params;
    const body = await req.json();

    if (body?.productionStage || body?.sortOrder !== undefined) {
      recordLocalOrderMutationLock([id]);
    }

    // 1. Recupera pedido autoritativo (usa cache write-through em 0ms para movimentações de fila; propaga 5xx real sem virar falso 404)
    const needsFreshItems = Boolean(body?.itemsPatch || body?.itemSpecPatch);
    const localOrders = getAllLocalOrders();
    const localMatch = localOrders.find((lo) => lo.id === id || lo.orderNumber === id) || null;
    const appwriteRes = await getOrderWithDetails(id, {
      preferCache: !needsFreshItems,
    }).catch((err) => {
      if (localMatch) return null;
      throw err;
    });

    if (!appwriteRes && !localMatch) {
      return NextResponse.json(
        { ok: false, error: "Pedido não encontrado na fila de produção." },
        { status: 404 }
      );
    }

    const baseOrder: any = appwriteRes
      ? {
          ...appwriteRes.order,
          items: appwriteRes.items || [],
          payment: appwriteRes.payment || null,
        }
      : normalizeLocalOrderToConsolidated(localMatch!);

    if (body?.productionStage || body?.sortOrder !== undefined) {
      const existingExec = safeParseJson(
        baseOrder.delivery_address || baseOrder.delivery_address_json
      )?.executionOrder;
      recordLocalOrderMutationLock([
        id,
        baseOrder.$id,
        baseOrder.order_number,
        existingExec?.odooTaskId,
      ]);
    }

    if (!isOrderEligibleForProduction(baseOrder, { includeDelivered: true })) {
      return NextResponse.json(
        {
          ok: false,
          error:
            "Este pedido está aguardando pagamento ou cancelado e não pode ser movimentado pela marcenaria.",
        },
        { status: 403 }
      );
    }

    const workshopConfig = await loadProductionWorkshopConfig().catch(() => null);
    const activeColumns = workshopConfig?.columns;

    let nextStatus = String(baseOrder.status || "paid");
    let nextStage: ProductionStageKey | undefined;

    if (body?.productionStage !== undefined) {
      if (!isValidProductionStage(body.productionStage, activeColumns)) {
        return NextResponse.json(
          { ok: false, error: "Coluna de produção inválida." },
          { status: 400 }
        );
      }

      const check = validateProductionTransition(
        baseOrder,
        body.productionStage,
        activeColumns
      );
      if (!check.ok) {
        return NextResponse.json({ ok: false, error: check.error }, { status: check.statusCode });
      }

      const statusResult = buildStatusUpdateForProductionStage(
        baseOrder,
        body.productionStage,
        activeColumns
      );
      nextStatus = statusResult.nextStatus;
      nextStage = statusResult.nextProductionStage;
    }

    const sessionActor = String(session.operatorLabel || session.username || "").trim();
    const bodyActor = String(body?.operatorName || "").trim();
    const operatorName = (
      sessionActor && (!bodyActor || bodyActor === "Marcenaria CNC")
        ? sessionActor
        : bodyActor || sessionActor || "Marcenaria CNC"
    ).slice(0, 64);
    const existingAddr = safeParseJson(
      baseOrder.delivery_address || baseOrder.delivery_address_json
    );

    const nowIso = new Date().toISOString();
    let telemetryAddr = existingAddr;
    if (nextStage) {
      const wipSnapshot = (await computeCurrentWorkshopWipSnapshot({
        columns: activeColumns,
        excludeOrderIdOrNumber: baseOrder.$id,
        source: "stage_transition",
      }).catch(() => null)) || {
        capturedAt: nowIso,
        source: "stage_transition" as const,
        designOrders: 0,
        designUnits: 0,
        preProductionOrders: 0,
        preProductionUnits: 0,
        inProductionOrders: 0,
        inProductionUnits: 0,
        readyOrders: 0,
        readyUnits: 0,
        activeTotalOrders: 0,
        activeTotalUnits: 0,
        capacityReferenceUnits: 40,
        capacityRatioPct: 0,
        demandLevel: "normal" as const,
      };
      telemetryAddr = applyStageTransitionTelemetry(existingAddr, {
        targetStage: nextStage,
        columns: activeColumns,
        wipSnapshot,
        actor: operatorName,
        orderCreatedAtIso: baseOrder.$createdAt,
      });
    }

    const extraExecPatch: Record<string, any> =
      body?.executionOrderPatch && typeof body.executionOrderPatch === "object"
        ? { ...body.executionOrderPatch }
        : {};
    const extraTrelloPatch: Record<string, any> | undefined =
      body?.trelloCard && typeof body.trelloCard === "object" ? { ...body.trelloCard } : undefined;

    const prevStageKeyBefore = resolveOrderProductionStage(baseOrder, activeColumns);
    const effectiveStageForTelemetry = nextStage || prevStageKeyBefore || "pre_production";

    let statusTelemetryMeta: {
      autoTimerAction: "start" | "pause" | null;
      queueWaitMsBeforeStart: number | null;
    } = { autoTimerAction: null, queueWaitMsBeforeStart: null };

    // Conecta mudança de Status do Dia (ex: "🔥 Em Produção Hoje") ao ciclo de produção, histórico de status e cronômetro
    if (extraExecPatch.cardStatus !== undefined) {
      const requestedStatus = String(
        extraExecPatch.cardStatus || "none"
      ) as ProductionCardOperationalStatusId;
      const requestedNote =
        extraExecPatch.cardStatusNote !== undefined
          ? String(extraExecPatch.cardStatusNote || "")
          : String(telemetryAddr?.executionOrder?.cardStatusNote || "");
      const prevStatusVal = String(telemetryAddr?.executionOrder?.cardStatus || "none");
      const prevNoteVal = String(telemetryAddr?.executionOrder?.cardStatusNote || "");

      if (
        requestedStatus !== prevStatusVal ||
        requestedNote.trim() !== prevNoteVal.trim() ||
        !telemetryAddr?.executionOrder?.statusHistory
      ) {
        const applied = applyCardStatusTransitionTelemetry(telemetryAddr, {
          nextCardStatus: requestedStatus,
          nextCardStatusNote: requestedNote,
          currentStageKey: effectiveStageForTelemetry,
          columns: activeColumns,
          actor: operatorName,
          teamMembers: workshopConfig?.teamMembers,
          nowIso,
          orderCreatedAtIso: baseOrder.$createdAt,
        });
        telemetryAddr = applied.nextAddr;
        statusTelemetryMeta = {
          autoTimerAction: applied.autoTimerAction,
          queueWaitMsBeforeStart: applied.queueWaitMsBeforeStart,
        };
      }
      delete extraExecPatch.cardStatus;
      delete extraExecPatch.cardStatusNote;
      delete extraExecPatch.cardStatusUpdatedAt;
      delete extraExecPatch.cardStatusUpdatedBy;
    }
    // Toda edição manual realizada pelo painel da Marcenaria ativa proteção contra sobrescrita de especificações pelo Odoo
    if (
      nextStage ||
      body?.itemSpecPatch ||
      body?.itemsPatch ||
      body?.cardFieldsPatch ||
      body?.executionOrderPatch ||
      body?.trelloCard ||
      body?.assignedMembers ||
      body?.timerAction
    ) {
      extraExecPatch.localDataProtected = true;
      extraExecPatch.productionUpdatedAt = nowIso;
    }

    if (nextStage) {
      extraExecPatch.localStageMovedAt = nowIso;
      extraExecPatch.odooStageId = resolveOdooStageIdForProductionStage(
        nextStage,
        activeColumns
      );

      const requestedSort =
        typeof body?.sortOrder === "number" && Number.isFinite(body.sortOrder)
          ? Math.max(0, Math.round(body.sortOrder))
          : undefined;

      if (requestedSort !== undefined && typeof extraExecPatch.sortOrder !== "number") {
        extraExecPatch.sortOrder = requestedSort;
        extraExecPatch.odooSequence = requestedSort;
      }

      // Sempre que o card entra em outra lista, posiciona obrigatoriamente como o ÚLTIMO da lista destino (preservando o topo)
      if (
        nextStage !== prevStageKeyBefore &&
        typeof extraExecPatch.sortOrder !== "number"
      ) {
        try {
          const { allConsolidated } = await loadConsolidatedOrders();
          const targetColOrders = allConsolidated.filter(
            (ord: any) =>
              String(ord.$id || "") !== String(baseOrder.$id || "") &&
              String(ord.order_number || "") !== String(baseOrder.order_number || "") &&
              resolveOrderProductionStage(ord, activeColumns) === nextStage
          );
          let maxSort = targetColOrders.length;
          let maxOdooSeq = targetColOrders.length * 10;
          targetColOrders.forEach((ord: any, idx: number) => {
            const ordAddr = safeParseJson(ord.delivery_address || ord.delivery_address_json);
            const ordExec = ordAddr?.executionOrder || {};
            const sVal =
              typeof ordExec.sortOrder === "number" && Number.isFinite(ordExec.sortOrder)
                ? ordExec.sortOrder
                : typeof ordExec.odooSequence === "number" && Number.isFinite(ordExec.odooSequence)
                ? ordExec.odooSequence
                : idx;
            const oSeq =
              typeof ordExec.odooSequence === "number" && Number.isFinite(ordExec.odooSequence)
                ? ordExec.odooSequence
                : (idx + 1) * 10;
            if (sVal > maxSort) maxSort = sVal;
            if (oSeq > maxOdooSeq) maxOdooSeq = oSeq;
          });
          extraExecPatch.sortOrder = maxSort + 10;
          extraExecPatch.odooSequence = maxOdooSeq + 10;
        } catch {
          extraExecPatch.sortOrder = 99999;
          extraExecPatch.odooSequence = 99999;
        }
      }
    }

    let nextCustomerName: string | undefined;
    let nextShippingMethodObj: Record<string, any> | undefined;

    // Edição completa dos campos cadastrais, logísticos e notas do card
    if (body?.cardFieldsPatch && typeof body.cardFieldsPatch === "object") {
      const cf = body.cardFieldsPatch as Record<string, any>;
      telemetryAddr = { ...telemetryAddr };

      if (cf.customerName !== undefined) {
        const cleanCust = String(cf.customerName || "").trim().slice(0, 128);
        if (cleanCust) {
          nextCustomerName = cleanCust;
        }
      }

      if (cf.originalEntryDate !== undefined) {
        const rawEntry = String(cf.originalEntryDate || "").trim();
        telemetryAddr.originalEntryDate = rawEntry || null;
      }

      if (cf.customerNotes !== undefined) {
        telemetryAddr.customerNotes = String(cf.customerNotes || "").trim();
      }

      if (cf.technicalSummary !== undefined) {
        const cleanTech = String(cf.technicalSummary || "").trim();
        extraExecPatch.technicalSummary = cleanTech;
        extraExecPatch.plainSummary = cleanTech;
        extraExecPatch.technicalHtml = "";
      }

      if (cf.deliveryAddress && typeof cf.deliveryAddress === "object") {
        const da = cf.deliveryAddress as Record<string, any>;
        if (da.cep !== undefined) telemetryAddr.cep = String(da.cep || "").trim().slice(0, 20);
        if (da.street !== undefined) telemetryAddr.street = String(da.street || "").trim().slice(0, 160);
        if (da.number !== undefined) telemetryAddr.number = String(da.number || "").trim().slice(0, 32);
        if (da.complement !== undefined)
          telemetryAddr.complement = String(da.complement || "").trim().slice(0, 140);
        if (da.neighborhood !== undefined)
          telemetryAddr.neighborhood = String(da.neighborhood || "").trim().slice(0, 120);
        if (da.city !== undefined) telemetryAddr.city = String(da.city || "").trim().slice(0, 120);
        if (da.state !== undefined)
          telemetryAddr.state = String(da.state || "").trim().toUpperCase().slice(0, 4);
      }

      if (cf.shippingMethod && typeof cf.shippingMethod === "object") {
        const sm = cf.shippingMethod as Record<string, any>;
        const prevShip =
          telemetryAddr.shippingMethod || baseOrder.shipping_method || {};
        const shipName = String(sm.name ?? prevShip.name ?? "A Definir")
          .trim()
          .slice(0, 120) || "A Definir";
        const isPickupName = /retirada|f[áa]brica|local/i.test(shipName);
        const shipId = sm.id
          ? String(sm.id).trim()
          : isPickupName
          ? "retirada_fabrica"
          : /sedex/i.test(shipName)
          ? "correios_sedex"
          : /pac\b|correios/i.test(shipName)
          ? "correios_pac"
          : prevShip.id || "transportadora";
        const mergedShip = {
          ...prevShip,
          id: shipId,
          name: shipName,
          ...(sm.carrier !== undefined
            ? { carrier: String(sm.carrier || "").trim().slice(0, 80) }
            : {}),
        };
        telemetryAddr.shippingMethod = mergedShip;
        nextShippingMethodObj = mergedShip;
      }
    }

    // Edição rápida de especificações do card (Foto/Gabinete/Cor, Monitor/Tela, Impressora, Leitor)
    let updatedItemsForAppwrite:
      | Array<{
          $id?: string;
          cabinet_name: string;
          color_name: string;
          monitor_name?: string;
          printer_name?: string;
          reader_name?: string;
          unit_price_cents: number;
          quantity: number;
          subtotal_cents: number;
        }>
      | undefined;
    let updatedItemsForLocal: any[] | undefined;
    let updatedSheetJson: string | undefined;
    let updatedSheetsArray: any[] | undefined;

    if (body?.itemSpecPatch && typeof body.itemSpecPatch === "object") {
      const specPatch = body.itemSpecPatch as {
        itemIndex?: number;
        cabinetName?: string;
        colorName?: string;
        monitorName?: string;
        printerName?: string;
        readerName?: string;
      };

      const existingItems = Array.isArray(baseOrder.items) ? [...baseOrder.items] : [];
      let sheetsArr: any[] = Array.isArray(baseOrder.manufacturing_sheets)
        ? baseOrder.manufacturing_sheets.map((s: any) =>
            s && typeof s === "object" ? { ...s } : {}
          )
        : [];
      if (sheetsArr.length === 0 && baseOrder.manufacturing_sheet_json) {
        try {
          const parsedSheet = JSON.parse(String(baseOrder.manufacturing_sheet_json));
          sheetsArr = Array.isArray(parsedSheet)
            ? parsedSheet.map((s: any) => (s && typeof s === "object" ? { ...s } : {}))
            : parsedSheet && typeof parsedSheet === "object"
            ? [{ ...parsedSheet }]
            : [];
        } catch {
          sheetsArr = [];
        }
      }

      if (existingItems.length === 0) {
        const s0 = sheetsArr[0] || {};
        existingItems.push({
          cabinet_name: s0.cabinetModelName || "Gabinete Padrão",
          color_name: s0.colorName || "Branco TX",
          monitor_name:
            typeof s0.screenSpecs === "string"
              ? s0.screenSpecs
              : s0.screenSpecs?.monitorName || "Tela a Confirmar",
          printer_name:
            typeof s0.printerSpecs === "string"
              ? s0.printerSpecs
              : s0.printerSpecs?.printerName || "Sem Impressora",
          reader_name: s0.scannerSpecs || "Sem leitor / Padrão",
          unit_price_cents: 0,
          quantity: 1,
          subtotal_cents: 0,
        });
      }

      const targetIdx = Math.max(
        0,
        Math.min(existingItems.length - 1, Number(specPatch.itemIndex) || 0)
      );
      const itemCurr = { ...existingItems[targetIdx] };
      const sheetCurr = { ...(sheetsArr[targetIdx] || sheetsArr[0] || {}) };

      if (specPatch.cabinetName !== undefined) {
        const nextCab = String(specPatch.cabinetName).trim().slice(0, 128);
        if (nextCab) {
          itemCurr.cabinet_name = nextCab;
          sheetCurr.cabinetModelName = nextCab;
        }
      }

      if (specPatch.colorName !== undefined) {
        const nextColor = String(specPatch.colorName).trim().slice(0, 64);
        if (nextColor) {
          itemCurr.color_name = nextColor;
          sheetCurr.colorName = nextColor;
        }
      }

      if (
        (specPatch.cabinetName !== undefined || specPatch.colorName !== undefined) &&
        sheetCurr.dimensionsMm &&
        typeof sheetCurr.dimensionsMm === "object"
      ) {
        // Garante que fotos antigas de outro modelo/cor não sobrescrevam o fallback oficial Parede/Balcão/Piso x Cor
        sheetCurr.dimensionsMm = { ...sheetCurr.dimensionsMm, images: [] };
      }

      const { getEffectiveKitItems, resolveKitEquipmentSummary } = await import(
        "@/modules/catalog/kitDefaults"
      );
      const rawKitSnap = Array.isArray(sheetCurr.kitItemsSnapshot)
        ? sheetCurr.kitItemsSnapshot
        : Array.isArray(itemCurr.kit_items_snapshot)
        ? itemCurr.kit_items_snapshot
        : null;
      const resolvedBefore = resolveKitEquipmentSummary({
        kitItemsSnapshot: rawKitSnap,
        monitorName: itemCurr.monitor_name,
        printerName: itemCurr.printer_name,
        readerName: itemCurr.reader_name,
      });

      if (specPatch.monitorName !== undefined) {
        const nextMon = String(specPatch.monitorName).trim().slice(0, 128);
        const wantsNoScreen =
          /^sem\s+(monitor|tela)/i.test(nextMon) ||
          nextMon.toLowerCase().includes("não enviar") ||
          nextMon.toLowerCase().includes("nao enviar") ||
          nextMon.toLowerCase() === "nenhum";

        if (resolvedBefore.isKit) {
          const baseSnap: any[] = Array.isArray(rawKitSnap) && rawKitSnap.length > 0
            ? rawKitSnap.map((s: any) => ({ ...s }))
            : getEffectiveKitItems(null).map((s: any) => ({ ...s }));
          const monSubIdx = baseSnap.findIndex(
            (s) =>
              s?.category === "monitor" ||
              s?.id === "kit-monitor-touch" ||
              String(s?.id || "").startsWith("kit-monitor")
          );
          if (wantsNoScreen) {
            if (monSubIdx >= 0) {
              baseSnap[monSubIdx] = { ...baseSnap[monSubIdx], selected: false };
            }
            itemCurr.monitor_name = "SEM TELA NO KIT (Não enviar monitor)";
          } else if (!resolvedBefore.hasMonitorInKit) {
            // Kit parcial (cliente usa monitor próprio no recorte CNC)
            itemCurr.monitor_name = `${nextMon} (Furação CNC p/ Monitor do Cliente • S/ Monitor no Kit)`.slice(
              0,
              128
            );
          } else {
            if (monSubIdx >= 0) {
              baseSnap[monSubIdx] = { ...baseSnap[monSubIdx], selected: true, name: nextMon };
            }
            itemCurr.monitor_name = `Kit de Montagem — ${nextMon}`.slice(0, 128);
          }
          sheetCurr.kitItemsSnapshot = baseSnap;
        } else {
          itemCurr.monitor_name = nextMon || "Tela a Confirmar";
        }

        if (sheetCurr.screenSpecs && typeof sheetCurr.screenSpecs === "object") {
          sheetCurr.screenSpecs = {
            ...sheetCurr.screenSpecs,
            monitorName: nextMon || "Tela a Confirmar",
          };
        } else {
          sheetCurr.screenSpecs = nextMon || "Tela a Confirmar";
        }
      }

      if (specPatch.printerName !== undefined) {
        const nextPrt = String(specPatch.printerName).trim().slice(0, 128);
        const wantsNoPrinter =
          /^sem\s+impressora/i.test(nextPrt) ||
          /^s\/\s*impr/i.test(nextPrt) ||
          nextPrt.toLowerCase().includes("não inclusa") ||
          nextPrt.toLowerCase().includes("liso");

        if (resolvedBefore.isKit) {
          const baseSnap: any[] = Array.isArray(sheetCurr.kitItemsSnapshot)
            ? sheetCurr.kitItemsSnapshot.map((s: any) => ({ ...s }))
            : Array.isArray(rawKitSnap) && rawKitSnap.length > 0
            ? rawKitSnap.map((s: any) => ({ ...s }))
            : getEffectiveKitItems(null).map((s: any) => ({ ...s }));
          const prtSubIdx = baseSnap.findIndex(
            (s) => s?.category === "printer" || s?.id === "KIT-IMP-001"
          );
          if (wantsNoPrinter) {
            if (prtSubIdx >= 0) {
              baseSnap[prtSubIdx] = { ...baseSnap[prtSubIdx], selected: false };
            }
            itemCurr.printer_name = "Sem Impressora (Gabinete Liso)";
          } else if (!resolvedBefore.hasPrinterInKit) {
            itemCurr.printer_name = `${nextPrt} (Suporte CNC p/ Impressora do Cliente • S/ Impressora no Kit)`.slice(
              0,
              128
            );
          } else {
            if (prtSubIdx >= 0) {
              baseSnap[prtSubIdx] = { ...baseSnap[prtSubIdx], selected: true, name: nextPrt };
            }
            itemCurr.printer_name = `${nextPrt} (Kit)`.slice(0, 128);
          }
          sheetCurr.kitItemsSnapshot = baseSnap;
        } else {
          itemCurr.printer_name = nextPrt || "Sem Impressora";
        }

        if (sheetCurr.printerSpecs && typeof sheetCurr.printerSpecs === "object") {
          sheetCurr.printerSpecs = {
            ...sheetCurr.printerSpecs,
            printerName: nextPrt || "Sem Impressora",
          };
        } else {
          sheetCurr.printerSpecs = nextPrt || "Sem Impressora";
        }
      }

      if (specPatch.readerName !== undefined) {
        const nextRdr = String(specPatch.readerName).trim().slice(0, 128) || "Sem leitor / Padrão";
        itemCurr.reader_name = nextRdr;
        sheetCurr.scannerSpecs = nextRdr;
      }

      existingItems[targetIdx] = itemCurr;
      sheetsArr[targetIdx] = sheetCurr;

      updatedItemsForAppwrite = existingItems.map((it: any) => ({
        ...(it.$id && !String(it.$id).startsWith("item_") ? { $id: it.$id } : {}),
        cabinet_name: String(it.cabinet_name || "Gabinete Padrão").slice(0, 128),
        color_name: String(it.color_name || "Branco TX").slice(0, 64),
        monitor_name: String(it.monitor_name || "Nenhum").slice(0, 128),
        printer_name: String(it.printer_name || "Sem Impressora").slice(0, 128),
        reader_name: String(it.reader_name || "Padrão").slice(0, 128),
        unit_price_cents: Number(it.unit_price_cents) || 0,
        quantity: Math.max(1, Number(it.quantity) || 1),
        subtotal_cents: Number(it.subtotal_cents) || 0,
      }));
      updatedItemsForLocal = existingItems;
      updatedSheetsArray = sheetsArr;
      updatedSheetJson = JSON.stringify(sheetsArr);
      extraExecPatch.localSpecsEditedAt = nowIso;
      extraExecPatch.localDataProtected = true;
    }

    // Edição completa em lote de todos os itens e fichas técnicas do card (itemsPatch)
    if (Array.isArray(body?.itemsPatch) && body.itemsPatch.length > 0) {
      const {
        getEffectiveKitItems,
        resolveKitEquipmentSummary,
        buildOrderDeliveryChecklist,
      } = await import("@/modules/catalog/kitDefaults");

      const prevItemsList: any[] = Array.isArray(baseOrder.items) ? baseOrder.items : [];
      let prevSheetsList: any[] = Array.isArray(baseOrder.manufacturing_sheets)
        ? baseOrder.manufacturing_sheets.map((s: any) =>
            s && typeof s === "object" ? { ...s } : {}
          )
        : [];
      if (prevSheetsList.length === 0 && baseOrder.manufacturing_sheet_json) {
        try {
          const parsedSheet = JSON.parse(String(baseOrder.manufacturing_sheet_json));
          prevSheetsList = Array.isArray(parsedSheet)
            ? parsedSheet
            : parsedSheet && typeof parsedSheet === "object"
            ? [parsedSheet]
            : [];
        } catch {
          prevSheetsList = [];
        }
      }

      const nextItemsBuilt: any[] = [];
      const nextSheetsBuilt: any[] = [];

      for (let idx = 0; idx < body.itemsPatch.length; idx++) {
        const draft = body.itemsPatch[idx] || {};
        const prevItem =
          (draft.$id
            ? prevItemsList.find((p: any) => p?.$id && String(p.$id) === String(draft.$id))
            : null) ||
          prevItemsList[idx] ||
          {};
        const prevSheet = prevSheetsList[idx] || prevSheetsList[0] || {};

        const qty = Math.max(1, Math.min(999, Math.round(Number(draft.quantity) || Number(prevItem.quantity) || 1)));
        const unitPriceCents = Number(prevItem.unit_price_cents) || 0;
        const subtotalCents =
          unitPriceCents > 0
            ? unitPriceCents * qty
            : Number(prevItem.subtotal_cents) || 0;

        const cabinetName =
          String(draft.cabinetName ?? prevItem.cabinet_name ?? prevSheet.cabinetModelName ?? "Gabinete de Parede")
            .trim()
            .slice(0, 128) || "Gabinete de Parede";
        const colorName =
          String(draft.colorName ?? prevItem.color_name ?? prevSheet.colorName ?? "Branco TX")
            .trim()
            .slice(0, 64) || "Branco TX";

        const cabinetOrColorChanged =
          cabinetName !== String(prevItem.cabinet_name || "") ||
          colorName !== String(prevItem.color_name || "");

        const prevKitSnap = Array.isArray(prevSheet.kitItemsSnapshot)
          ? prevSheet.kitItemsSnapshot
          : Array.isArray(prevItem.kit_items_snapshot)
          ? prevItem.kit_items_snapshot
          : null;
        const prevResolved = resolveKitEquipmentSummary({
          kitItemsSnapshot: prevKitSnap,
          monitorName: prevItem.monitor_name,
          printerName: prevItem.printer_name,
          readerName: prevItem.reader_name,
        });

        let isKit = prevResolved.isKit;
        let hasMonitorInKit = prevResolved.hasMonitorInKit;
        let hasPrinterInKit = prevResolved.hasPrinterInKit;

        if (draft.supplyMode === "cabinet_only") {
          isKit = false;
          hasMonitorInKit = false;
          hasPrinterInKit = false;
        } else if (draft.supplyMode === "full_kit") {
          isKit = true;
          hasMonitorInKit = true;
          hasPrinterInKit = true;
        } else if (draft.supplyMode === "kit_no_monitor") {
          isKit = true;
          hasMonitorInKit = false;
          hasPrinterInKit = true;
        } else if (draft.supplyMode === "kit_no_printer") {
          isKit = true;
          hasMonitorInKit = true;
          hasPrinterInKit = false;
        } else {
          if (typeof draft.isKit === "boolean") isKit = draft.isKit;
          if (typeof draft.hasMonitorInKit === "boolean") hasMonitorInKit = draft.hasMonitorInKit;
          if (typeof draft.hasPrinterInKit === "boolean") hasPrinterInKit = draft.hasPrinterInKit;
        }

        const rawMonInput =
          draft.monitorName !== undefined
            ? String(draft.monitorName || "").trim().slice(0, 128)
            : String(
                (typeof prevSheet.screenSpecs === "object"
                  ? prevSheet.screenSpecs?.monitorName
                  : prevSheet.screenSpecs) ||
                  prevItem.monitor_name ||
                  "Tela a Confirmar"
              )
                .trim()
                .slice(0, 128);

        const rawPrtInput =
          draft.printerName !== undefined
            ? String(draft.printerName || "").trim().slice(0, 128)
            : String(
                (typeof prevSheet.printerSpecs === "object"
                  ? prevSheet.printerSpecs?.printerName
                  : prevSheet.printerSpecs) ||
                  prevItem.printer_name ||
                  "Sem Impressora"
              )
                .trim()
                .slice(0, 128);

        const rawRdrInput =
          draft.readerName !== undefined
            ? String(draft.readerName || "").trim().slice(0, 128) || "Sem leitor / Padrão"
            : String(prevItem.reader_name || prevSheet.scannerSpecs || "Sem leitor / Padrão")
                .trim()
                .slice(0, 128);

        const wantsNoScreen =
          /^sem\s+(monitor|tela)/i.test(rawMonInput) ||
          rawMonInput.toLowerCase().includes("não enviar") ||
          rawMonInput.toLowerCase().includes("nao enviar") ||
          rawMonInput.toLowerCase() === "nenhum";

        const wantsNoPrinter =
          /^sem\s+impressora/i.test(rawPrtInput) ||
          /^s\/\s*impr/i.test(rawPrtInput) ||
          rawPrtInput.toLowerCase().includes("não inclusa") ||
          rawPrtInput.toLowerCase().includes("liso");

        let kitSnapOut: any[] | undefined;
        let finalMonitorField = rawMonInput || "Tela a Confirmar";
        let finalPrinterField = rawPrtInput || "Sem Impressora";

        if (isKit) {
          const baseSnap = (
            Array.isArray(prevKitSnap) && prevKitSnap.length > 0
              ? prevKitSnap
              : getEffectiveKitItems(null)
          ).map((s: any) => ({ ...s }));

          const monIdx = baseSnap.findIndex(
            (s: any) =>
              s?.category === "monitor" ||
              s?.id === "kit-monitor-touch" ||
              String(s?.id || "").startsWith("kit-monitor")
          );
          if (!hasMonitorInKit || wantsNoScreen) {
            if (monIdx >= 0) baseSnap[monIdx] = { ...baseSnap[monIdx], selected: false };
            finalMonitorField =
              !wantsNoScreen && rawMonInput
                ? `${rawMonInput} (Furação CNC p/ Monitor do Cliente • S/ Monitor no Kit)`.slice(0, 128)
                : "SEM TELA NO KIT (Não enviar monitor)";
          } else {
            const cleanMon = rawMonInput.replace(/^Kit de Montagem\s*[—-]\s*/i, "").trim() || 'Aitek 24"';
            if (monIdx >= 0) baseSnap[monIdx] = { ...baseSnap[monIdx], selected: true, name: cleanMon };
            finalMonitorField = `Kit de Montagem — ${cleanMon}`.slice(0, 128);
          }

          const prtIdx = baseSnap.findIndex(
            (s: any) => s?.category === "printer" || s?.id === "KIT-IMP-001"
          );
          if (!hasPrinterInKit || wantsNoPrinter) {
            if (prtIdx >= 0) baseSnap[prtIdx] = { ...baseSnap[prtIdx], selected: false };
            finalPrinterField =
              !wantsNoPrinter && rawPrtInput
                ? `${rawPrtInput} (Suporte CNC p/ Impressora do Cliente • S/ Impressora no Kit)`.slice(0, 128)
                : "Sem Impressora (Gabinete Liso)";
          } else {
            const cleanPrt = rawPrtInput.replace(/\s*\(Kit\)\s*$/i, "").trim() || "Epson TM-T20X";
            if (prtIdx >= 0) baseSnap[prtIdx] = { ...baseSnap[prtIdx], selected: true, name: cleanPrt };
            finalPrinterField = `${cleanPrt} (Kit)`.slice(0, 128);
          }

          kitSnapOut = baseSnap;
        } else {
          finalMonitorField = rawMonInput
            .replace(/^Kit de Montagem\s*[—-]\s*/i, "")
            .trim()
            .slice(0, 128) || "Tela a Confirmar";
          finalPrinterField = rawPrtInput
            .replace(/\s*\(Kit\)\s*$/i, "")
            .trim()
            .slice(0, 128) || "Sem Impressora";
          kitSnapOut = undefined;
        }

        const includeAssembly =
          typeof draft.includeAssemblyService === "boolean"
            ? draft.includeAssemblyService
            : Boolean(
                prevSheet.includeAssemblyService ||
                  String(prevSheet.assemblyService || "").includes("Montagem Especializada")
              );

        const prevDims =
          prevSheet.dimensionsMm && typeof prevSheet.dimensionsMm === "object"
            ? prevSheet.dimensionsMm
            : {};
        const draftDims =
          draft.dimensionsMm && typeof draft.dimensionsMm === "object"
            ? draft.dimensionsMm
            : null;
        const nextDims = {
          ...prevDims,
          ...(draftDims
            ? {
                heightMm:
                  draftDims.heightMm !== undefined && String(draftDims.heightMm).trim() !== ""
                    ? Number(draftDims.heightMm) || String(draftDims.heightMm).trim()
                    : "",
                widthMm:
                  draftDims.widthMm !== undefined && String(draftDims.widthMm).trim() !== ""
                    ? Number(draftDims.widthMm) || String(draftDims.widthMm).trim()
                    : "",
                depthMm:
                  draftDims.depthMm !== undefined && String(draftDims.depthMm).trim() !== ""
                    ? Number(draftDims.depthMm) || String(draftDims.depthMm).trim()
                    : "",
              }
            : {}),
          ...(cabinetOrColorChanged ? { images: [] } : {}),
        };

        const prevScreenObj =
          prevSheet.screenSpecs && typeof prevSheet.screenSpecs === "object"
            ? prevSheet.screenSpecs
            : {};
        const nextScreenCutout =
          draft.screenCutoutMm !== undefined
            ? String(draft.screenCutoutMm || "").trim().slice(0, 160)
            : String(prevScreenObj.screenCutoutMm || "");

        const prevPrinterObj =
          prevSheet.printerSpecs && typeof prevSheet.printerSpecs === "object"
            ? prevSheet.printerSpecs
            : {};
        const nextSlotOpening =
          draft.slotOpeningMm !== undefined
            ? String(draft.slotOpeningMm || "").trim().slice(0, 160)
            : String(prevPrinterObj.slotOpeningMm || "");

        const nextSecurityLock =
          draft.securityLock !== undefined
            ? String(draft.securityLock || "").trim().slice(0, 140)
            : String(prevSheet.securityLock || "");

        const nextItemNote =
          draft.itemNote !== undefined
            ? String(draft.itemNote || "").trim().slice(0, 600)
            : String(
                prevSheet.customizationNotes ||
                  prevSheet.customerNotes ||
                  prevSheet.customNotes ||
                  ""
              );

        const finalDeliveryChecklist = Array.isArray(draft.deliveryChecklist)
          ? draft.deliveryChecklist.map((c: any, ci: number) => ({
              id: String(c?.id || `chk_del_${idx}_${ci}`),
              name: String(c?.name || "Item").trim().slice(0, 140),
              category: String(c?.category || "custom"),
              included: Boolean(c?.included),
              quantity: Math.max(1, Number(c?.quantity) || 1),
              badgeLabel: String(c?.badgeLabel || (c?.included ? "ENVIAR" : "NÃO ENVIAR")),
              ...(c?.notes ? { notes: String(c.notes).slice(0, 160) } : {}),
            }))
          : buildOrderDeliveryChecklist({
              cabinetName,
              colorName,
              quantity: qty,
              kitItemsSnapshot: kitSnapOut || null,
              monitorName: finalMonitorField,
              printerName: finalPrinterField,
              readerName: rawRdrInput,
              includeAssemblyService: includeAssembly,
            });

        const nextSheet = {
          ...prevSheet,
          itemIndex: idx,
          cabinetModelName: cabinetName,
          colorName,
          dimensionsMm: nextDims,
          isKit,
          kitItemsSnapshot: kitSnapOut,
          includeAssemblyService: includeAssembly,
          assemblyService: includeAssembly
            ? "Montagem Especializada Completa (Entregar 100% Montado)"
            : "",
          screenSpecs: {
            ...prevScreenObj,
            monitorName: rawMonInput || "Tela a Confirmar",
            screenCutoutMm: nextScreenCutout,
          },
          printerSpecs: {
            ...prevPrinterObj,
            printerName: rawPrtInput || "Sem Impressora",
            slotOpeningMm: nextSlotOpening,
          },
          scannerSpecs: rawRdrInput,
          securityLock: nextSecurityLock,
          customizationNotes: nextItemNote,
          customerNotes: "",
          customNotes: "",
          deliveryChecklist: finalDeliveryChecklist,
        };

        const nextItem = {
          ...prevItem,
          ...(prevItem.$id && !String(prevItem.$id).startsWith("item_")
            ? { $id: prevItem.$id }
            : {}),
          cabinet_name: cabinetName,
          color_name: colorName,
          monitor_name: finalMonitorField,
          printer_name: finalPrinterField,
          reader_name: rawRdrInput,
          quantity: qty,
          unit_price_cents: unitPriceCents,
          subtotal_cents: subtotalCents,
          is_kit: isKit,
          has_monitor_in_kit: isKit ? hasMonitorInKit && !wantsNoScreen : false,
          has_printer_in_kit: isKit ? hasPrinterInKit && !wantsNoPrinter : false,
          ...(kitSnapOut ? { kit_items_snapshot: kitSnapOut } : {}),
          delivery_checklist: finalDeliveryChecklist,
        };

        nextItemsBuilt.push(nextItem);
        nextSheetsBuilt.push(nextSheet);
      }

      updatedItemsForAppwrite = nextItemsBuilt.map((it: any) => ({
        ...(it.$id && !String(it.$id).startsWith("item_") ? { $id: it.$id } : {}),
        cabinet_name: String(it.cabinet_name || "Gabinete Padrão").slice(0, 128),
        color_name: String(it.color_name || "Branco TX").slice(0, 64),
        monitor_name: String(it.monitor_name || "Nenhum").slice(0, 128),
        printer_name: String(it.printer_name || "Sem Impressora").slice(0, 128),
        reader_name: String(it.reader_name || "Padrão").slice(0, 128),
        unit_price_cents: Number(it.unit_price_cents) || 0,
        quantity: Math.max(1, Number(it.quantity) || 1),
        subtotal_cents: Number(it.subtotal_cents) || 0,
      }));
      updatedItemsForLocal = nextItemsBuilt;
      updatedSheetsArray = nextSheetsBuilt;
      updatedSheetJson = JSON.stringify(nextSheetsBuilt);
      extraExecPatch.localSpecsEditedAt = nowIso;
      extraExecPatch.localDataProtected = true;
    }

    if (Array.isArray(body?.assignedMembers)) {
      const cleanedMembers = sanitizeCardAssignees(body.assignedMembers);
      extraExecPatch.assignedMembers = cleanedMembers;
      extraExecPatch.technicianName = cleanedMembers.map((m) => m.name).join(", ");
    }

    if (body?.timerAction && typeof body.timerAction === "object") {
      const act = String(body.timerAction.action || "").trim() as
        | "start"
        | "pause"
        | "finish"
        | "set_start"
        | "reset";
      if (["start", "pause", "finish", "set_start", "reset"].includes(act)) {
        const currentStageKey =
          nextStage ||
          resolveOrderProductionStage(baseOrder, activeColumns) ||
          "pre_production";
        const currentCol = (activeColumns || []).find((c) => c.key === currentStageKey);
        const currentTimer = telemetryAddr?.executionOrder?.workTimer;
        const memberIdFromReq =
          body.timerAction.memberId !== undefined
            ? String(body.timerAction.memberId || "").trim() || null
            : undefined;
        const memberNameFromReq =
          body.timerAction.memberName !== undefined
            ? String(body.timerAction.memberName || "").trim() || null
            : body?.operatorName
            ? operatorName
            : undefined;

        const nextTimer = applyWorkTimerAction(currentTimer, {
          action: act,
          stageKey: currentStageKey,
          stageTitle: currentCol?.title || currentStageKey,
          memberId: memberIdFromReq,
          memberName: memberNameFromReq,
          customStartedAt: body.timerAction.customStartedAt,
          note: body.timerAction.note,
          nowIso,
        });
        extraExecPatch.workTimer = nextTimer;

        // Sincroniza ciclo de produção e ativa "🔥 Em Produção Hoje" caso o cronômetro seja iniciado manualmente
        const prevLc =
          telemetryAddr?.executionOrder?.productionLifecycle &&
          typeof telemetryAddr.executionOrder.productionLifecycle === "object"
            ? { ...telemetryAddr.executionOrder.productionLifecycle }
            : {};
        if (act === "start") {
          const isTerminalStage = isCollectionOrTerminalStageDef(currentStageKey, currentCol);
          if (!prevLc.activeStartedAt && !isTerminalStage) {
            const stageHist: any[] = Array.isArray(telemetryAddr?.executionOrder?.stageHistory)
              ? telemetryAddr.executionOrder.stageHistory
              : [];
            const latestStageEntry = [...stageHist]
              .reverse()
              .find((s) => s?.stageKey === currentStageKey);

            if (String(telemetryAddr?.executionOrder?.cardStatus || "none") === "none") {
              const appliedAuto = applyCardStatusTransitionTelemetry(telemetryAddr, {
                nextCardStatus: "producing_today",
                currentStageKey,
                columns: activeColumns,
                actor: memberNameFromReq || operatorName,
                teamMembers: workshopConfig?.teamMembers,
                nowIso,
                orderCreatedAtIso: baseOrder.$createdAt,
              });
              telemetryAddr = {
                ...appliedAuto.nextAddr,
                executionOrder: {
                  ...(appliedAuto.nextAddr.executionOrder || {}),
                  workTimer: nextTimer,
                },
              };
            } else {
              extraExecPatch.productionLifecycle = {
                ...prevLc,
                activeStartedAt: nextTimer.startedAt || nowIso,
                activeStartedBy: memberNameFromReq || operatorName,
                activeStartedStatusLabel: "⏱ Cronômetro Manual",
                activeStartedInStageKey: currentStageKey,
                activeStartedInStageTitle: currentCol?.title || currentStageKey,
                activeStartedStageEnteredAt:
                  latestStageEntry?.enteredAt ||
                  telemetryAddr?.executionOrder?.localStageMovedAt ||
                  telemetryAddr?.executionOrder?.enteredQueueAt ||
                  nowIso,
                lastResumedAt: nowIso,
              };
            }
          }
        } else if (act === "set_start" && nextTimer.startedAt) {
          extraExecPatch.productionLifecycle = {
            ...prevLc,
            activeStartedAt: nextTimer.startedAt,
          };
        } else if (act === "reset") {
          extraExecPatch.productionLifecycle = {
            ...prevLc,
            activeStartedAt: null,
            activeStartedBy: null,
            activeStartedStatusId: null,
            activeStartedStatusLabel: null,
            lastResumedAt: null,
          };
        }

        // Auto-vincula membro ao card se iniciou timer com um memberId cadastrado e ainda não estava atribuído
        if (act === "start" && memberIdFromReq && memberNameFromReq) {
          const existingList = sanitizeCardAssignees(
            extraExecPatch.assignedMembers ??
              telemetryAddr?.executionOrder?.assignedMembers ??
              []
          );
          if (!existingList.some((m) => m.memberId === memberIdFromReq)) {
            const tmMatch = (workshopConfig?.teamMembers || []).find(
              (tm) => tm.id === memberIdFromReq
            );
            const mergedList = [
              ...existingList,
              {
                memberId: memberIdFromReq,
                name: memberNameFromReq,
                ...(tmMatch?.shortName ? { shortName: tmMatch.shortName } : {}),
                ...(tmMatch?.role ? { role: tmMatch.role } : {}),
                ...(tmMatch?.accentHex ? { accentHex: tmMatch.accentHex } : {}),
                assignedAt: new Date().toISOString(),
              },
            ];
            extraExecPatch.assignedMembers = mergedList;
            extraExecPatch.technicianName = mergedList.map((m) => m.name).join(", ");
          }
        }
      }
    }

    const mergedAddr = mergeProductionExecutionPatch(telemetryAddr, {
      productionStage: nextStage,
      trelloCard: extraTrelloPatch,
      executionOrderPatch:
        Object.keys(extraExecPatch).length > 0 ? extraExecPatch : undefined,
      operatorName,
    });

    const prevStageTitle =
      (activeColumns || []).find((c) => c.key === prevStageKeyBefore)?.title ||
      prevStageKeyBefore ||
      undefined;
    const nextStageTitle = nextStage
      ? (activeColumns || []).find((c) => c.key === nextStage)?.title || nextStage
      : prevStageTitle;

    const effectiveCustomerName = String(
      nextCustomerName || baseOrder.customer_name || "Cliente"
    );

    const targetColAfter = nextStage
      ? (activeColumns || []).find((c) => c.key === nextStage)
      : null;
    const stageMovedToCollection = Boolean(
      nextStage &&
        nextStage !== prevStageKeyBefore &&
        isCollectionOrTerminalStageDef(nextStage, targetColAfter)
    );

    const auditEntries = buildOrderMutationAuditEntries({
      orderId: String(baseOrder.$id || id),
      orderNumber: String(baseOrder.order_number || id),
      customerName: effectiveCustomerName,
      prevCustomerName: String(baseOrder.customer_name || "Cliente"),
      actor: operatorName,
      prevStageTitle,
      nextStageTitle,
      stageChanged: Boolean(nextStage && nextStage !== prevStageKeyBefore),
      prevItems: Array.isArray(baseOrder.items) ? baseOrder.items : [],
      nextItems: updatedItemsForLocal || (Array.isArray(baseOrder.items) ? baseOrder.items : []),
      prevAddr: existingAddr,
      nextAddr: mergedAddr,
      prevExec: existingAddr?.executionOrder || {},
      nextExec: mergedAddr?.executionOrder || {},
      timerAction: body?.timerAction?.action ? String(body.timerAction.action) : undefined,
      autoTimerAction: statusTelemetryMeta.autoTimerAction,
      queueWaitMsBeforeStart: statusTelemetryMeta.queueWaitMsBeforeStart,
      stageMovedToCollection,
    });

    if (auditEntries.length > 0) {
      mergedAddr.executionOrder = {
        ...(mergedAddr.executionOrder || {}),
        auditLog: appendCardAuditEntriesToExec(mergedAddr.executionOrder, auditEntries),
      };
    }

    const budgetedAddr = serializeDeliveryAddressWithBudget(mergedAddr);
    const serializedAddr = budgetedAddr.json;
    const boundedAddrObj = budgetedAddr.object;

    invalidateOrdersAdminCache();
    if (appwriteRes?.order?.$id) {
      await updateOrderAdmin(appwriteRes.order.$id, {
        ...(nextStatus !== baseOrder.status ? { status: nextStatus } : {}),
        ...(nextCustomerName ? { customer_name: nextCustomerName } : {}),
        ...(updatedItemsForAppwrite ? { items: updatedItemsForAppwrite } : {}),
        ...(updatedSheetJson ? { manufacturing_sheet_json: updatedSheetJson } : {}),
        delivery_address_json: serializedAddr,
      });
    }
    invalidateOrdersAdminCache();

    const orderNumber = String(baseOrder.order_number || id);
    updateLocalOrderAdmin(orderNumber, {
      ...(nextStatus !== baseOrder.status ? { status: nextStatus as any } : {}),
      ...(nextCustomerName && localMatch?.customer
        ? {
            customer: {
              ...localMatch.customer,
              name: nextCustomerName,
            },
          }
        : {}),
      ...(nextShippingMethodObj ? { shippingMethod: nextShippingMethodObj as any } : {}),
      ...(updatedSheetsArray ? { manufacturingSheets: updatedSheetsArray as any } : {}),
      ...(updatedItemsForLocal
        ? {
            items: updatedItemsForLocal.map((it: any) => ({
              cabinetId: String(it.cabinetId || ""),
              cabinetName: String(it.cabinet_name || ""),
              colorId: String(it.colorId || ""),
              colorName: String(it.color_name || ""),
              monitorId: String(it.monitorId || ""),
              monitorName: String(it.monitor_name || ""),
              printerId: String(it.printerId || ""),
              printerName: String(it.printer_name || ""),
              readerId: String(it.readerId || ""),
              readerName: String(it.reader_name || ""),
              quantity: Math.max(1, Number(it.quantity) || 1),
              unitPriceCents: Number(it.unit_price_cents) || 0,
              subtotalCents: Number(it.subtotal_cents) || 0,
            })) as any,
          }
        : {}),
      deliveryAddress: boundedAddrObj as any,
    });

    const updatedMergedOrder = {
      ...baseOrder,
      status: nextStatus,
      customer_name: effectiveCustomerName,
      ...(nextShippingMethodObj ? { shipping_method: nextShippingMethodObj } : {}),
      ...(updatedItemsForLocal ? { items: updatedItemsForLocal } : {}),
      ...(updatedSheetJson ? { manufacturing_sheet_json: updatedSheetJson } : {}),
      ...(updatedSheetsArray ? { manufacturing_sheets: updatedSheetsArray } : {}),
      delivery_address: boundedAddrObj,
      delivery_address_json: serializedAddr,
    };

    // Espelha no Odoo e grava logs de auditoria em background para confirmar o card imediatamente (~250ms) sem bloquear a UI
    const priorityPatch =
      extraExecPatch?.priority || extraTrelloPatch?.priority || undefined;
    const deadlinePatch =
      extraExecPatch?.deadlineDate !== undefined
        ? extraExecPatch.deadlineDate
        : extraTrelloPatch?.dueDate !== undefined
        ? extraTrelloPatch.dueDate
        : undefined;

    void (async () => {
      try {
        if (nextStage || priorityPatch || deadlinePatch !== undefined) {
          const { syncOrderChangesToOdoo } = await import("@/lib/odoo/odooSyncService");
          await syncOrderChangesToOdoo({
            order: updatedMergedOrder,
            targetStageKey: nextStage,
            ...(typeof extraExecPatch.odooSequence === "number"
              ? { sequence: extraExecPatch.odooSequence }
              : {}),
            priority:
              priorityPatch === "urgent"
                ? "urgent"
                : priorityPatch === "normal"
                ? "normal"
                : undefined,
            deadlineDate: deadlinePatch,
            columns: activeColumns,
            actor: operatorName,
          });
        }
      } catch {}

      try {
        if (auditEntries.length > 0) {
          await appendProductionAuditLogs(auditEntries);
        } else {
          logEcosystemEvent({
            category: "orders",
            level: "info",
            action: nextStage ? "Marcenaria Moveu Card" : "Marcenaria Atualizou O.S.",
            target: `Pedido #${orderNumber}`,
            details: nextStage
              ? `Card movido para "${nextStage}" (${nextStatus}) na Marcenaria por ${operatorName}.`
              : `Dados atualizados na Marcenaria por ${operatorName}.`,
            actor: operatorName,
            metadata: {
              orderId: baseOrder.$id,
              orderNumber,
              nextStatus,
              nextStage,
            },
          });
        }
      } catch {}
    })();

    let updatedCutFileLibrary = undefined;
    if (Array.isArray(body?.executionOrderPatch?.cutFiles)) {
      try {
        await syncOrderCutFilesIntoLibrary(updatedMergedOrder, operatorName);
        updatedCutFileLibrary = await loadCutFileLibrary({ forceRefresh: true });
      } catch {}
    }

    const sanitized = sanitizeOrderForProduction(updatedMergedOrder, activeColumns);

    const primaryAudit = auditEntries[0];
    const rtSummary =
      nextStage && nextStage !== prevStageKeyBefore
        ? `${operatorName} moveu "${effectiveCustomerName}" para ${nextStageTitle}`
        : primaryAudit
        ? `${operatorName}: ${primaryAudit.action} (${effectiveCustomerName})`
        : `${operatorName} atualizou "${effectiveCustomerName}"`;

    publishProductionRealtimeEvent({
      type: "order_updated",
      actor: operatorName,
      actorUserKey: session.userKey,
      orderId: sanitized.$id,
      orderNumber: sanitized.order_number,
      summary: rtSummary,
    });

    return NextResponse.json({
      ok: true,
      message: "Atualizado na linha de produção!",
      stage: sanitized.production_stage,
      order: sanitized,
      ...(updatedCutFileLibrary ? { cutFileLibrary: updatedCutFileLibrary } : {}),
    });
  } catch (error: any) {
    return NextResponse.json(
      { ok: false, error: "Erro ao atualizar pedido na produção: " + (error?.message || "") },
      { status: 500 }
    );
  } finally {
    endBoardWrite();
  }
}
