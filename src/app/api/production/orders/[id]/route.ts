import { NextResponse } from "next/server";
import { getProductionSessionFromCookies } from "@/lib/auth/session";
import {
  getOrderWithDetails,
  updateOrderAdmin,
} from "@/lib/appwrite/server";
import {
  getAllLocalOrders,
  updateLocalOrderAdmin,
} from "@/lib/orders/orderStore";
import { normalizeLocalOrderToConsolidated } from "@/lib/orders/loadConsolidatedOrders";
import {
  ProductionStageKey,
  isValidProductionStage,
  validateProductionTransition,
  buildStatusUpdateForProductionStage,
  resolveOrderProductionStage,
} from "@/lib/production/productionStages";
import { loadProductionWorkshopConfig } from "@/lib/production/productionConfig";
import {
  applyStageTransitionTelemetry,
  applyWorkTimerAction,
  computeCurrentWorkshopWipSnapshot,
} from "@/lib/production/productionTelemetryServer";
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
import { logEcosystemEvent } from "@/lib/logging/ecosystemLogger";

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

  try {
    const { id } = await params;
    const body = await req.json();

    // 1. Recupera pedido completo autoritativo do servidor (Appwrite ou Fallback Local)
    const appwriteRes = await getOrderWithDetails(id).catch(() => null);
    const localOrders = getAllLocalOrders();
    const localMatch = localOrders.find((lo) => lo.id === id || lo.orderNumber === id) || null;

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

    const operatorName = String(body?.operatorName || session.operatorLabel || "Marcenaria CNC").trim();
    const existingAddr = safeParseJson(
      baseOrder.delivery_address || baseOrder.delivery_address_json
    );

    const nowIso = new Date().toISOString();
    let telemetryAddr = existingAddr;
    if (nextStage) {
      const wipSnapshot = await computeCurrentWorkshopWipSnapshot({
        columns: activeColumns,
        excludeOrderIdOrNumber: baseOrder.$id,
        source: "stage_transition",
      }).catch(() => null);
      if (wipSnapshot) {
        telemetryAddr = applyStageTransitionTelemetry(existingAddr, {
          targetStage: nextStage,
          columns: activeColumns,
          wipSnapshot,
          actor: operatorName,
          orderCreatedAtIso: baseOrder.$createdAt,
        });
      }
    }

    const extraExecPatch: Record<string, any> =
      body?.executionOrderPatch && typeof body.executionOrderPatch === "object"
        ? { ...body.executionOrderPatch }
        : {};
    const extraTrelloPatch: Record<string, any> | undefined =
      body?.trelloCard && typeof body.trelloCard === "object" ? { ...body.trelloCard } : undefined;

    // Toda edição manual realizada pelo painel da Marcenaria ativa proteção contra sobrescrita pelo Odoo
    if (
      nextStage ||
      body?.itemSpecPatch ||
      body?.executionOrderPatch ||
      body?.trelloCard ||
      body?.assignedMembers ||
      body?.timerAction
    ) {
      extraExecPatch.localDataProtected = true;
      extraExecPatch.productionUpdatedAt = nowIso;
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
        });
        extraExecPatch.workTimer = nextTimer;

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

    const prevStageKeyBefore = resolveOrderProductionStage(baseOrder, activeColumns);
    const prevStageTitle =
      (activeColumns || []).find((c) => c.key === prevStageKeyBefore)?.title ||
      prevStageKeyBefore ||
      undefined;
    const nextStageTitle = nextStage
      ? (activeColumns || []).find((c) => c.key === nextStage)?.title || nextStage
      : prevStageTitle;

    const auditEntries = buildOrderMutationAuditEntries({
      orderId: String(baseOrder.$id || id),
      orderNumber: String(baseOrder.order_number || id),
      customerName: String(baseOrder.customer_name || "Cliente"),
      actor: operatorName,
      prevStageTitle,
      nextStageTitle,
      stageChanged: Boolean(nextStage && nextStage !== prevStageKeyBefore),
      prevItems: Array.isArray(baseOrder.items) ? baseOrder.items : [],
      nextItems: updatedItemsForLocal || (Array.isArray(baseOrder.items) ? baseOrder.items : []),
      prevExec: existingAddr?.executionOrder || {},
      nextExec: mergedAddr?.executionOrder || {},
      timerAction: body?.timerAction?.action ? String(body.timerAction.action) : undefined,
    });

    if (auditEntries.length > 0) {
      mergedAddr.executionOrder = {
        ...(mergedAddr.executionOrder || {}),
        auditLog: appendCardAuditEntriesToExec(mergedAddr.executionOrder, auditEntries),
      };
    }

    const serializedAddr = JSON.stringify(mergedAddr);

    if (appwriteRes?.order?.$id) {
      await updateOrderAdmin(appwriteRes.order.$id, {
        ...(nextStatus !== baseOrder.status ? { status: nextStatus } : {}),
        ...(updatedItemsForAppwrite ? { items: updatedItemsForAppwrite } : {}),
        ...(updatedSheetJson ? { manufacturing_sheet_json: updatedSheetJson } : {}),
        delivery_address_json: serializedAddr,
      });
    }

    const orderNumber = String(baseOrder.order_number || id);
    updateLocalOrderAdmin(orderNumber, {
      ...(nextStatus !== baseOrder.status ? { status: nextStatus as any } : {}),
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
      deliveryAddress: mergedAddr as any,
    });

    const updatedMergedOrder = {
      ...baseOrder,
      status: nextStatus,
      ...(updatedItemsForLocal ? { items: updatedItemsForLocal } : {}),
      ...(updatedSheetJson ? { manufacturing_sheet_json: updatedSheetJson } : {}),
      ...(updatedSheetsArray ? { manufacturing_sheets: updatedSheetsArray } : {}),
      delivery_address: mergedAddr,
      delivery_address_json: serializedAddr,
    };

    try {
      const { syncOrderChangesToOdoo } = await import("@/lib/odoo/odooSyncService");
      const priorityPatch =
        extraExecPatch?.priority || extraTrelloPatch?.priority || undefined;
      const deadlinePatch =
        extraExecPatch?.deadlineDate !== undefined
          ? extraExecPatch.deadlineDate
          : extraTrelloPatch?.dueDate !== undefined
          ? extraTrelloPatch.dueDate
          : undefined;

      if (nextStage || priorityPatch || deadlinePatch !== undefined) {
        await syncOrderChangesToOdoo({
          order: updatedMergedOrder,
          targetStageKey: nextStage,
          priority: priorityPatch === "urgent" ? "urgent" : priorityPatch === "normal" ? "normal" : undefined,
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

    const sanitized = sanitizeOrderForProduction(updatedMergedOrder, activeColumns);

    return NextResponse.json({
      ok: true,
      message: "Atualizado na linha de produção!",
      stage: sanitized.production_stage,
      order: sanitized,
    });
  } catch (error: any) {
    return NextResponse.json(
      { ok: false, error: "Erro ao atualizar pedido na produção: " + (error?.message || "") },
      { status: 500 }
    );
  }
}
