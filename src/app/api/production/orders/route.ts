import { NextResponse } from "next/server";
import { getProductionSessionFromCookies } from "@/lib/auth/session";
import { loadConsolidatedOrders } from "@/lib/orders/loadConsolidatedOrders";
import {
  getOrderWithDetails,
  invalidateOrdersAdminCache,
  saveOrderWithSnapshot,
} from "@/lib/appwrite/server";
import { saveLocalOrder } from "@/lib/orders/orderStore";
import {
  loadProductionUserPreferences,
  loadProductionWorkshopConfig,
} from "@/lib/production/productionConfig";
import {
  normalizeWorkshopUsers,
  toPublicWorkshopUser,
} from "@/lib/production/productionUsers";
import {
  PRODUCTION_STAGE_COLUMNS,
  ProductionStageKey,
  buildStatusUpdateForProductionStage,
  filterFactoryVisibleColumns,
  isFactoryHiddenStage,
  isValidProductionStage,
  resolveOrderProductionStage,
} from "@/lib/production/productionStages";
import {
  isOrderEligibleForProduction,
  sanitizeOrderForProduction,
  computeProductionStageCounts,
} from "@/lib/production/sanitizeOrderForProduction";
import { computeCurrentWorkshopWipSnapshot } from "@/lib/production/productionTelemetryServer";
import { sanitizeCardAssignees } from "@/lib/production/productionTeam";
import { createProductionAuditEntry } from "@/lib/production/productionAudit";
import { appendProductionAuditLogs } from "@/lib/production/productionAuditServer";
import { publishProductionRealtimeEvent } from "@/lib/production/productionRealtimeHub";
import { ensureOdooTaskForOrder } from "@/lib/odoo/odooSyncService";
import { ensureOdooAutoSyncDaemon, getOdooAutoSyncStatus } from "@/lib/odoo/odooAutoSync";
import { isOdooConfigured } from "@/lib/odoo/odooClient";
import { DEFAULT_KIT_SUB_ITEMS } from "@/modules/catalog/kitDefaults";
import { ensureCutFileLibraryBackfilledFromOrders } from "@/lib/production/cutFileLibraryServer";

function escapeHtmlBasic(str: string): string {
  return String(str || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function addBusinessDaysYmd(baseDateStr: string, businessDays: number): string {
  const d = new Date(`${baseDateStr}T12:00:00Z`);
  if (Number.isNaN(d.getTime())) return new Date().toISOString().slice(0, 10);
  let added = 0;
  while (added < businessDays) {
    d.setUTCDate(d.getUTCDate() + 1);
    const day = d.getUTCDay();
    if (day !== 0 && day !== 6) added++;
  }
  return d.toISOString().slice(0, 10);
}

export async function GET(req: Request) {
  const session = await getProductionSessionFromCookies();
  if (!session) {
    return NextResponse.json(
      { ok: false, error: "Autenticação do Chão de Fábrica necessária." },
      { status: 401 }
    );
  }

  ensureOdooAutoSyncDaemon();

  try {
    const { searchParams } = new URL(req.url);
    const includeDelivered = searchParams.get("includeDelivered") === "1";

    const [{ allConsolidated }, workshopConfig, userPreferences] = await Promise.all([
      loadConsolidatedOrders(),
      loadProductionWorkshopConfig({ forceRefresh: true }).catch(() => null),
      loadProductionUserPreferences(session.userKey, { forceRefresh: true }).catch(() => ({
        collapsedColumns: {},
        updatedAt: new Date(0).toISOString(),
      })),
    ]);

    const allColumns =
      workshopConfig?.columns && workshopConfig.columns.length > 0
        ? workshopConfig.columns
        : PRODUCTION_STAGE_COLUMNS;
    const visibleColumns = filterFactoryVisibleColumns(allColumns).map((c) => ({
      ...c,
      collapsed: undefined,
    }));

    const deliveredCount = allConsolidated.filter(
      (o) => String(o?.status || "") === "delivered"
    ).length;

    const eligible = allConsolidated.filter((o) =>
      isOrderEligibleForProduction(o, { includeDelivered })
    );

    const sanitizedAll = eligible.map((o) =>
      sanitizeOrderForProduction(o, allColumns)
    );
    const visibleOrders = sanitizedAll.filter((ord) => {
      if (isFactoryHiddenStage(ord.production_stage)) return false;
      const explicitStage = ord.delivery_address?.executionOrder?.productionStage;
      if (explicitStage && isFactoryHiddenStage(String(explicitStage))) return false;
      const colMatch = allColumns.find((c) => c.key === ord.production_stage);
      if (colMatch && isFactoryHiddenStage(colMatch)) return false;
      return true;
    });
    const stageCounts = computeProductionStageCounts(visibleOrders, visibleColumns);
    const cutFileLibrary = await ensureCutFileLibraryBackfilledFromOrders(allConsolidated).catch(
      () => []
    );

    return NextResponse.json({
      ok: true,
      total: visibleOrders.length,
      deliveredCount,
      stageCounts,
      columns: visibleColumns,
      teamMembers: workshopConfig?.teamMembers || [],
      cutFileLibrary,
      workshopUsers: normalizeWorkshopUsers(workshopConfig?.workshopUsers).map(
        toPublicWorkshopUser
      ),
      boardTitle: workshopConfig?.boardTitle || "Linha de Produção — Marcenaria CNC",
      canOpenAdmin: session.role === "admin",
      role: session.role,
      userKey: session.userKey,
      userId: session.userId,
      username: session.username,
      operatorLabel: session.operatorLabel,
      userPreferences,
      odooAutoSync: getOdooAutoSyncStatus(),
      orders: visibleOrders,
    });
  } catch (error: any) {
    return NextResponse.json(
      { ok: false, error: "Erro ao carregar fila de produção: " + (error?.message || "") },
      { status: 500 }
    );
  }
}

export async function POST(req: Request) {
  const session = await getProductionSessionFromCookies();
  if (!session) {
    return NextResponse.json(
      { ok: false, error: "Autenticação do Chão de Fábrica necessária." },
      { status: 401 }
    );
  }

  try {
    const body = await req.json();
    const customerName = String(body?.customerName || "").trim().slice(0, 128);
    if (!customerName) {
      return NextResponse.json(
        { ok: false, error: "Informe o nome do cliente / identificação do card." },
        { status: 400 }
      );
    }

    const [{ allConsolidated }, workshopConfig] = await Promise.all([
      loadConsolidatedOrders().catch(() => ({ allConsolidated: [] as any[] })),
      loadProductionWorkshopConfig({ forceRefresh: true }).catch(() => null),
    ]);

    const allColumns =
      workshopConfig?.columns && workshopConfig.columns.length > 0
        ? workshopConfig.columns
        : PRODUCTION_STAGE_COLUMNS;

    const requestedStage = String(body?.stageKey || "design").trim() as ProductionStageKey;
    const stageKey: ProductionStageKey =
      isValidProductionStage(requestedStage, allColumns) && !isFactoryHiddenStage(requestedStage)
        ? requestedStage
        : "design";

    const targetCol = allColumns.find((c) => c.key === stageKey);
    const quantity = Math.max(1, Math.min(999, Math.round(Number(body?.quantity) || 1)));
    const cabinetName = String(body?.cabinetName || "Gabinete de Piso").trim().slice(0, 120);
    const colorName = String(body?.colorName || "Branco TX").trim().slice(0, 64);
    const supplyMode = String(body?.supplyMode || "cabinet_only") as
      | "cabinet_only"
      | "full_kit"
      | "kit_no_monitor"
      | "kit_no_printer";
    const rawMonitor = String(body?.monitorName || "Tela a Confirmar").trim().slice(0, 120);
    const rawPrinter = String(body?.printerName || "Sem Impressora").trim().slice(0, 120);
    const hasReader = Boolean(body?.hasReader);
    const hasCamera = Boolean(body?.hasCamera);
    const customReader = String(body?.readerName || "").trim().slice(0, 120);
    const priority: "normal" | "urgent" = body?.priority === "urgent" ? "urgent" : "normal";
    const insertPosition: "top" | "bottom" = body?.insertPosition === "top" ? "top" : "bottom";
    const syncToOdoo = body?.syncToOdoo !== false;

    const now = new Date();
    const nowIso = now.toISOString();
    const todayYmd = nowIso.slice(0, 10);
    const deadlineDate =
      typeof body?.deadlineDate === "string" && /^\d{4}-\d{2}-\d{2}/.test(body.deadlineDate)
        ? body.deadlineDate.slice(0, 10)
        : addBusinessDaysYmd(todayYmd, 5);

    const shippingName = String(body?.shippingName || "Transportadora / A Definir")
      .trim()
      .slice(0, 80);
    const city = String(body?.city || "").trim().slice(0, 60);
    const state = String(body?.state || "").trim().slice(0, 4).toUpperCase();
    const customerNotes = String(body?.customerNotes || "").trim().slice(0, 1500);
    const technicalSummary = String(body?.technicalSummary || "").trim().slice(0, 2500);

    // Monta modo de fornecimento & kit_items_snapshot compatíveis com o parser visual
    const isKit = supplyMode !== "cabinet_only";
    const hasMonitorInKit = supplyMode === "full_kit" || supplyMode === "kit_no_printer";
    const hasPrinterInKit = supplyMode === "full_kit" || supplyMode === "kit_no_monitor";

    const kitSnapshot = isKit
      ? DEFAULT_KIT_SUB_ITEMS.map((sub) => ({
          id: sub.id,
          name: sub.name,
          category: sub.category,
          selected:
            sub.category === "monitor"
              ? hasMonitorInKit
              : sub.category === "printer"
              ? hasPrinterInKit
              : true,
        }))
      : undefined;

    const monitorField = !isKit
      ? rawMonitor
      : hasMonitorInKit
      ? `Kit de Montagem — ${rawMonitor}`
      : rawMonitor;

    const accessoryParts: string[] = [];
    if (customReader && !/sem leitor|padrao|padrão/i.test(customReader)) {
      accessoryParts.push(customReader);
    } else if (hasReader) {
      accessoryParts.push("Com Leitor");
    }
    if (hasCamera && !accessoryParts.some((p) => /c[aâ]mera/i.test(p))) {
      accessoryParts.push("Com Câmera");
    }
    const readerField = accessoryParts.length > 0 ? accessoryParts.join(" + ") : "Sem leitor / Padrão";

    // Etiquetas Odoo selecionadas + automáticas (data DD/MM, quantidades, leitor, câmera, envio)
    const tagSet = new Set<string>();
    const dmTag = `${String(now.getDate()).padStart(2, "0")}/${String(now.getMonth() + 1).padStart(2, "0")}`;
    tagSet.add(dmTag);
    if (quantity >= 2) tagSet.add(`${quantity} UNIDADES!`);
    if (!isKit) tagSet.add("(SO GABINETE)");
    else if (hasMonitorInKit && hasPrinterInKit) tagSet.add("hardware completo");
    if (hasReader) tagSet.add("COM LEITOR");
    if (hasCamera) tagSet.add("com camera");
    if (/sedex/i.test(shippingName)) tagSet.add("ENVIO SEDEX");
    else if (/pac/i.test(shippingName)) tagSet.add("CORREIO PAC");
    else if (/retirada/i.test(shippingName)) tagSet.add("RETIRADA NO LOCAL");

    if (Array.isArray(body?.odooTags)) {
      for (const t of body.odooTags) {
        const clean = String(t || "").trim().slice(0, 60);
        if (clean) tagSet.add(clean);
      }
    }
    const odooTagNames = Array.from(tagSet);

    // Determina sortOrder na coluna alvo
    const sameStageOrders = allConsolidated.filter(
      (o) => resolveOrderProductionStage(o, allColumns) === stageKey
    );
    const sortValues = sameStageOrders
      .map((o) => o?.delivery_address?.executionOrder?.sortOrder)
      .filter((v): v is number => typeof v === "number" && Number.isFinite(v));
    const targetSortOrder =
      sortValues.length === 0
        ? 0
        : insertPosition === "top"
        ? Math.min(...sortValues) - 1
        : Math.max(...sortValues) + 1;

    const uniqueSuffix = Date.now().toString(36).toUpperCase().slice(-5);
    const randSuffix = Math.random().toString(36).toUpperCase().slice(2, 5);
    const orderNumber = `MAN-${now.getFullYear()}-${uniqueSuffix}${randSuffix}`;

    const wipSnapshot = await computeCurrentWorkshopWipSnapshot({
      columns: allColumns,
      source: "live_entry",
    });
    const assignedMembers = sanitizeCardAssignees(body?.assignedMembers);
    const actor = session.operatorLabel || "Marcenaria CNC";

    const odooDescriptionHtml = [
      `<p><strong>Card Criado Manualmente na Marcenaria (${escapeHtmlBasic(actor)})</strong> • Ref: #${escapeHtmlBasic(orderNumber)}</p>`,
      `<table><tbody>`,
      `<tr><td><strong>Cliente</strong></td><td>${escapeHtmlBasic(customerName)} (${quantity}x)</td></tr>`,
      `<tr><td><strong>Gabinete</strong></td><td>${escapeHtmlBasic(cabinetName)} • Cor: ${escapeHtmlBasic(colorName)}</td></tr>`,
      `<tr><td><strong>Fornecimento</strong></td><td>${
        !isKit
          ? "Só Gabinete CNC"
          : supplyMode === "full_kit"
          ? "Kit Completo"
          : supplyMode === "kit_no_monitor"
          ? "Kit s/ Monitor"
          : "Kit s/ Impressora"
      }</td></tr>`,
      `<tr><td><strong>Tela / Monitor</strong></td><td>${escapeHtmlBasic(rawMonitor)}</td></tr>`,
      `<tr><td><strong>Impressora</strong></td><td>${escapeHtmlBasic(rawPrinter)}</td></tr>`,
      `<tr><td><strong>Leitor / Câmera</strong></td><td>${escapeHtmlBasic(readerField)}</td></tr>`,
      `<tr><td><strong>Envio / Entrega</strong></td><td>${escapeHtmlBasic(shippingName)}${
        city ? ` • ${escapeHtmlBasic(city)}/${escapeHtmlBasic(state || "SP")}` : ""
      }</td></tr>`,
      `</tbody></table>`,
      customerNotes
        ? `<p><strong>Observações Críticas:</strong> ${escapeHtmlBasic(customerNotes)}</p>`
        : "",
      technicalSummary
        ? `<p><strong>Instruções Técnicas:</strong> ${escapeHtmlBasic(technicalSummary).replace(/\n/g, "<br/>")}</p>`
        : "",
    ]
      .filter(Boolean)
      .join("");

    const initialHistory = [
      {
        id: `stg_man_${Date.now()}`,
        stageKey,
        stageTitle: targetCol?.title || stageKey,
        enteredAt: nowIso,
        exitedAt: null,
        durationMs: null,
        actor,
        entryWip: wipSnapshot,
        note: `Card criado manualmente direto na lista "${targetCol?.title || stageKey}".`,
      },
    ];

    const deliveryAddressPayload: Record<string, any> = {
      cep: "",
      street: "Criado manualmente no Painel da Marcenaria",
      number: "S/N",
      complement: "",
      neighborhood: "",
      city,
      state,
      customerNotes: customerNotes || null,
      manualImportSource: "manual_production_ui",
      originalEntryDate: todayYmd,
      executionOrder: {
        localDataProtected: true,
        localSpecsEditedAt: nowIso,
        localStageMovedAt: nowIso,
        priority,
        technicianName: assignedMembers[0]?.name || "",
        assignedMembers,
        deadlineDate,
        productionStage: stageKey,
        productionUpdatedAt: nowIso,
        productionUpdatedBy: actor,
        enteredQueueAt: nowIso,
        entryWipSnapshot: wipSnapshot,
        stageHistory: initialHistory,
        auditLog: [
          createProductionAuditEntry({
            at: nowIso,
            actor,
            scope: "card",
            orderNumber,
            customerName,
            action: "Card Criado Manualmente",
            details: `Adicionado em "${targetCol?.shortTitle || stageKey}".`,
            changes: [
              {
                field: "productionStage",
                label: "Lista Inicial",
                from: "Novo",
                to: targetCol?.shortTitle || stageKey,
              },
            ],
          }),
        ],
        sortOrder: targetSortOrder,
        odooSequence: Math.max(0, targetSortOrder),
        odooPriority: priority === "urgent" ? "1" : "0",
        odooTagNames,
        odooDescriptionHtml,
        technicalHtml: odooDescriptionHtml,
        technicalSummary,
        trelloCard: {
          assignedOperator: assignedMembers[0]?.name || "",
          priority,
          dueDate: deadlineDate,
          checklist: [
            { id: "chk_cnc_1", text: "1. Corte de chapas MDF na Router CNC e acabamento de bordas", done: false },
            { id: "chk_cnc_2", text: "2. Conferir abertura da Tela, furação VESA e rasgo da Impressora", done: false },
            { id: "chk_cnc_3", text: "3. Conferir Kit / Acessórios e embalagem protegida", done: false },
          ],
          comments: [
            {
              id: `cmt_man_${Date.now()}`,
              author: actor,
              text: `Card adicionado manualmente na fila "${targetCol?.title || stageKey}".`,
              createdAt: nowIso,
            },
          ],
          updatedAt: nowIso,
        },
      },
    };

    const shippingMethodPayload = {
      id: /retirada/i.test(shippingName)
        ? "retirada_fabrica"
        : /sedex/i.test(shippingName)
        ? "correios_sedex"
        : /pac/i.test(shippingName)
        ? "correios_pac"
        : "transportadora",
      name: shippingName,
      carrier: shippingName,
      priceCents: 0,
      deliveryDaysMin: 1,
      deliveryDaysMax: 5,
    };

    const statusUpdate = buildStatusUpdateForProductionStage(
      { status: "paid" },
      stageKey,
      allColumns
    );

    const sheetItem = {
      itemIndex: 0,
      cabinetModelName: cabinetName,
      colorName,
      screenSpecs: rawMonitor,
      printerSpecs: rawPrinter,
      scannerSpecs: readerField,
      customizationNotes: customerNotes,
      customerNotes,
      isKit,
      ...(kitSnapshot ? { kitItemsSnapshot: kitSnapshot } : {}),
      status: statusUpdate.nextStatus,
    };

    let createdOrderId = "";
    let lookupKeyForOdoo = orderNumber;
    try {
      const saved = await saveOrderWithSnapshot({
        orderNumber,
        customer: {
          personType: "company",
          name: customerName,
          document: "A confirmar",
          email: "manual@marcenaria.local",
          whatsapp: "A confirmar",
        },
        deliveryAddress: deliveryAddressPayload as any,
        shippingMethod: shippingMethodPayload,
        subtotalCents: 0,
        shippingCents: 0,
        totalCents: 0,
        status: statusUpdate.nextStatus as any,
        manufacturingSheetJson: JSON.stringify([sheetItem]),
        items: [
          {
            cabinetName,
            colorName,
            monitorName: monitorField,
            printerName: rawPrinter,
            readerName: readerField,
            quantity,
            unitPriceCents: 0,
            subtotalCents: 0,
          },
        ],
        payment: {
          provider: "manual_production_ui",
          amountCents: 0,
          status: "paid",
          pixCode: `MAN-${orderNumber}`,
          expiresAt: nowIso,
          method: "pix",
        },
      });
      createdOrderId = saved.orderId;
      lookupKeyForOdoo = saved.orderId;
      invalidateOrdersAdminCache();
    } catch (appwriteErr: any) {
      console.warn("[PRODUCTION_CREATE] Fallback local para pedido manual:", appwriteErr?.message || appwriteErr);
      const localSaved = saveLocalOrder({
        id: `ord_${Date.now().toString(36)}`,
        orderNumber,
        createdAt: nowIso,
        status: statusUpdate.nextStatus as any,
        customer: {
          personType: "company",
          name: customerName,
          document: "A confirmar",
          email: "manual@marcenaria.local",
          whatsapp: "A confirmar",
        },
        deliveryAddress: {
          ...deliveryAddressPayload,
          shippingMethod: shippingMethodPayload,
        } as any,
        shippingMethod: shippingMethodPayload,
        items: [
          {
            id: `it_man_${Date.now().toString(36)}`,
            quantity,
            unitPriceCents: 0,
            subtotalCents: 0,
            configuration: {
              model: { id: "manual", name: cabinetName } as any,
              color: { id: "manual_color", name: colorName } as any,
              monitor: { id: "manual_mon", displayName: monitorField, isKit, ...(kitSnapshot ? { kitItems: kitSnapshot } : {}) } as any,
              printer: { id: "manual_prt", displayName: rawPrinter } as any,
              barcodeReader: { id: "manual_rdr", displayName: readerField } as any,
              customizationNotes: customerNotes,
              calculatedPriceCents: 0,
            },
          },
        ],
        subtotalCents: 0,
        shippingCents: 0,
        totalCents: 0,
        manufacturingSheets: [sheetItem as any],
        payment: {
          method: "pix",
          provider: "manual_production_ui",
          status: "paid",
          pixCode: `MAN-${orderNumber}`,
          expiresAt: nowIso,
          paidAt: nowIso,
        },
      });
      createdOrderId = localSaved.id;
    }

    // Sincroniza imediatamente com o Odoo 18 (Projeto 62) na mesma etapa escolhida
    let odooSynced = false;
    let odooTaskId = 0;
    let odooWarning: string | undefined;

    if (syncToOdoo && isOdooConfigured()) {
      const syncRes = await ensureOdooTaskForOrder({
        orderIdOrNumber: lookupKeyForOdoo,
        targetStageKey: stageKey,
        actor,
        forceCreateNew: true,
        desiredSequence: Math.max(0, targetSortOrder),
      });
      if (syncRes.ok && syncRes.odooTaskId) {
        odooSynced = true;
        odooTaskId = syncRes.odooTaskId;
      } else {
        odooWarning = syncRes.skipped || "Odoo indisponível no momento (será vinculado no próximo Sync Odoo).";
      }
    }

    // Recarrega o pedido consolidado para devolver com odooTaskId e DTO sanitizado
    const detAfter = await getOrderWithDetails(createdOrderId || orderNumber).catch(() => null);
    const consolidatedAfter = detAfter
      ? {
          ...detAfter.order,
          items: detAfter.items || [],
          payment: detAfter.payment || null,
          delivery_address: (() => {
            try {
              return JSON.parse(String(detAfter.order.delivery_address_json || "{}"));
            } catch {
              return deliveryAddressPayload;
            }
          })(),
        }
      : {
          $id: createdOrderId,
          order_number: orderNumber,
          $createdAt: nowIso,
          status: statusUpdate.nextStatus,
          customer_name: customerName,
          delivery_address: deliveryAddressPayload,
          shipping_method: shippingMethodPayload,
          manufacturing_sheet_json: JSON.stringify([sheetItem]),
          items: [
            {
              cabinet_name: cabinetName,
              color_name: colorName,
              monitor_name: monitorField,
              printer_name: rawPrinter,
              reader_name: readerField,
              quantity,
            },
          ],
          payment: { status: "paid", provider: "manual_production_ui" },
        };

    const sanitizedOrder = sanitizeOrderForProduction(consolidatedAfter, allColumns);

    try {
      await appendProductionAuditLogs([
        createProductionAuditEntry({
          actor,
          scope: "card",
          orderId: sanitizedOrder.$id,
          orderNumber: sanitizedOrder.order_number,
          customerName: sanitizedOrder.customer_name,
          action: odooSynced
            ? `Novo Card Criado + Odoo #${odooTaskId}`
            : "Novo Card Criado Manualmente",
          details: `Card "${customerName}" (${quantity}x ${cabinetName}) adicionado em "${targetCol?.title || stageKey}"${
            odooSynced ? ` e sincronizado no Odoo #${odooTaskId}` : ""
          }.`,
        }),
      ]);
    } catch {}

    publishProductionRealtimeEvent({
      type: "order_created",
      actor,
      actorUserKey: session.userKey,
      orderId: sanitizedOrder.$id,
      orderNumber: sanitizedOrder.order_number,
      summary: `${actor} criou o card "${customerName}" em "${targetCol?.shortTitle || stageKey}"`,
    });

    return NextResponse.json(
      {
        ok: true,
        order: sanitizedOrder,
        odooSynced,
        odooTaskId,
        ...(odooWarning ? { odooWarning } : {}),
        message: odooSynced
          ? `Card "${customerName}" criado em "${targetCol?.shortTitle || stageKey}" e sincronizado no Odoo (#${odooTaskId})!`
          : `Card "${customerName}" criado em "${targetCol?.shortTitle || stageKey}"!`,
      },
      { status: 201 }
    );
  } catch (error: any) {
    console.error("[PRODUCTION_CREATE] Erro ao criar card manual:", error);
    return NextResponse.json(
      { ok: false, error: error?.message || "Erro interno ao criar card." },
      { status: 500 }
    );
  }
}
