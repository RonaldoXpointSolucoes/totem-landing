import { NextResponse } from "next/server";
import { getProductionSessionFromCookies } from "@/lib/auth/session";
import {
  loadProductionWorkshopConfig,
  saveProductionColumns,
} from "@/lib/production/productionConfig";
import {
  PRODUCTION_STAGE_COLUMNS,
  ProductionStageColumnDef,
  buildStageColumnFromInput,
  normalizeProductionColumns,
  resolveOrderProductionStage,
} from "@/lib/production/productionStages";
import { listAllOrdersAdmin, updateOrderAdmin } from "@/lib/appwrite/server";
import { getAllLocalOrders, updateLocalOrderAdmin } from "@/lib/orders/orderStore";
import { createProductionAuditEntry } from "@/lib/production/productionAudit";
import { appendProductionAuditLogs } from "@/lib/production/productionAuditServer";
import { logEcosystemEvent } from "@/lib/logging/ecosystemLogger";

function safeParseAddr(raw: unknown): Record<string, any> {
  if (!raw) return {};
  if (typeof raw === "object") return raw as Record<string, any>;
  try {
    const parsed = JSON.parse(String(raw));
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

export async function GET() {
  const session = await getProductionSessionFromCookies();
  if (!session) {
    return NextResponse.json(
      { ok: false, error: "Autenticação do Chão de Fábrica necessária." },
      { status: 401 }
    );
  }

  const config = await loadProductionWorkshopConfig({ forceRefresh: true });
  return NextResponse.json({
    ok: true,
    boardTitle: config.boardTitle,
    columns: config.columns,
  });
}

/**
 * PUT: Salva o array completo de colunas (edição em lote, reordenação completa ou restauração do padrão).
 */
export async function PUT(req: Request) {
  const session = await getProductionSessionFromCookies();
  if (!session) {
    return NextResponse.json(
      { ok: false, error: "Autenticação do Chão de Fábrica necessária." },
      { status: 401 }
    );
  }

  try {
    const body = await req.json();
    const rawCols = body?.resetDefault ? PRODUCTION_STAGE_COLUMNS : body?.columns;
    const nextCols = normalizeProductionColumns(rawCols);
    const saved = await saveProductionColumns(
      nextCols,
      session.operatorLabel || "Marcenaria / Gestão",
      typeof body?.boardTitle === "string" ? body.boardTitle : undefined
    );

    try {
      await appendProductionAuditLogs([
        createProductionAuditEntry({
          actor: session.operatorLabel || "Marcenaria",
          scope: "board",
          action: body?.resetDefault ? "Listas Produção Restauradas" : "Listas Produção Atualizadas",
          details: `Estrutura do quadro atualizada (${saved.columns.length} listas • título "${saved.boardTitle}").`,
        }),
      ]);
    } catch {}

    return NextResponse.json({
      ok: true,
      boardTitle: saved.boardTitle,
      columns: saved.columns,
    });
  } catch (error: any) {
    return NextResponse.json(
      { ok: false, error: error?.message || "Erro ao salvar listas do quadro." },
      { status: 400 }
    );
  }
}

/**
 * POST: Cria uma nova lista/coluna no quadro (na posição desejada).
 */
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
    const config = await loadProductionWorkshopConfig({ forceRefresh: true });
    const currentCols = normalizeProductionColumns(config.columns);

    const candidate = buildStageColumnFromInput({
      key: body?.key,
      title: String(body?.title || "").trim() || "Nova Lista",
      shortTitle: body?.shortTitle,
      subtitle: body?.subtitle,
      colorPreset: body?.colorPreset,
      accentHex: body?.accentHex,
      wipLimit: body?.wipLimit,
      linkedOrderStatus: body?.linkedOrderStatus,
    });

    // Garante key única caso exista outra lista com slug parecido
    let uniqueKey = candidate.key;
    let suffix = 2;
    while (currentCols.some((c) => c.key === uniqueKey)) {
      uniqueKey = `${candidate.key.slice(0, 40)}_${suffix++}`;
    }
    const newCol: ProductionStageColumnDef = { ...candidate, key: uniqueKey };

    const insertIdx =
      typeof body?.position === "number" && body.position >= 0 && body.position <= currentCols.length
        ? Math.floor(body.position)
        : currentCols.length;

    const nextCols = [...currentCols];
    nextCols.splice(insertIdx, 0, newCol);

    const saved = await saveProductionColumns(
      nextCols,
      session.operatorLabel || "Marcenaria / Gestão"
    );

    try {
      await appendProductionAuditLogs([
        createProductionAuditEntry({
          actor: session.operatorLabel || "Marcenaria",
          scope: "board",
          action: "Nova Lista Criada",
          details: `Lista "${newCol.title}" (${newCol.key}) adicionada na posição ${insertIdx + 1}.`,
          changes: [{ field: "columns", label: "Nova Lista", from: "—", to: newCol.title }],
        }),
      ]);
    } catch {}

    return NextResponse.json({
      ok: true,
      column: newCol,
      columns: saved.columns,
    });
  } catch (error: any) {
    return NextResponse.json(
      { ok: false, error: error?.message || "Erro ao criar nova lista." },
      { status: 400 }
    );
  }
}

/**
 * PATCH: Edita propriedades de uma lista ou altera sua posição (mover esquerda/direita).
 */
export async function PATCH(req: Request) {
  const session = await getProductionSessionFromCookies();
  if (!session) {
    return NextResponse.json(
      { ok: false, error: "Autenticação do Chão de Fábrica necessária." },
      { status: 401 }
    );
  }

  try {
    const body = await req.json();
    const key = String(body?.key || "").trim();
    const config = await loadProductionWorkshopConfig({ forceRefresh: true });
    const currentCols = normalizeProductionColumns(config.columns);
    const idx = currentCols.findIndex((c) => c.key === key);

    if (idx < 0) {
      return NextResponse.json(
        { ok: false, error: `Lista "${key}" não encontrada.` },
        { status: 404 }
      );
    }

    const existing = currentCols[idx];
    const updatedCol = buildStageColumnFromInput({
      key: existing.key,
      title: typeof body?.title === "string" && body.title.trim() ? body.title : existing.title,
      shortTitle:
        typeof body?.shortTitle === "string" && body.shortTitle.trim()
          ? body.shortTitle
          : typeof body?.title === "string" && body.title.trim()
          ? body.title
          : existing.shortTitle,
      subtitle: typeof body?.subtitle === "string" ? body.subtitle : existing.subtitle,
      colorPreset: body?.colorPreset || existing.colorPreset,
      accentHex: body?.accentHex || existing.accentHex,
      wipLimit: body?.wipLimit !== undefined ? Number(body.wipLimit) : existing.wipLimit,
      linkedOrderStatus: body?.linkedOrderStatus || existing.linkedOrderStatus,
      odooStageId:
        body?.odooStageId !== undefined ? Number(body.odooStageId) : existing.odooStageId,
      collapsed: typeof body?.collapsed === "boolean" ? body.collapsed : existing.collapsed,
    });

    const nextCols = [...currentCols];
    nextCols[idx] = updatedCol;

    // Reordenação por delta (-1 esquerda / +1 direita) ou targetIndex explícito
    let targetIdx = idx;
    if (body?.direction === "left" || body?.direction === "up") targetIdx = Math.max(0, idx - 1);
    else if (body?.direction === "right" || body?.direction === "down")
      targetIdx = Math.min(nextCols.length - 1, idx + 1);
    else if (typeof body?.targetIndex === "number")
      targetIdx = Math.max(0, Math.min(nextCols.length - 1, Math.floor(body.targetIndex)));

    if (targetIdx !== idx) {
      const [moved] = nextCols.splice(idx, 1);
      nextCols.splice(targetIdx, 0, moved);
    }

    const saved = await saveProductionColumns(
      nextCols,
      session.operatorLabel || "Marcenaria / Gestão"
    );

    try {
      const colChanges: Array<{ field: string; label: string; from?: string; to?: string }> = [];
      if (existing.title !== updatedCol.title) {
        colChanges.push({ field: "title", label: "Nome da Lista", from: existing.title, to: updatedCol.title });
      }
      if (Boolean(existing.collapsed) !== Boolean(updatedCol.collapsed)) {
        colChanges.push({
          field: "collapsed",
          label: "Visualização",
          from: existing.collapsed ? "Dobrada" : "Expandida",
          to: updatedCol.collapsed ? "Dobrada" : "Expandida",
        });
      }
      if (targetIdx !== idx) {
        colChanges.push({
          field: "position",
          label: "Posição",
          from: `${idx + 1}ª`,
          to: `${targetIdx + 1}ª`,
        });
      }
      if (colChanges.length === 0) {
        colChanges.push({ field: "column", label: "Lista", from: existing.title, to: updatedCol.title });
      }
      await appendProductionAuditLogs([
        createProductionAuditEntry({
          actor: session.operatorLabel || "Marcenaria",
          scope: "board",
          action:
            Boolean(existing.collapsed) !== Boolean(updatedCol.collapsed) && colChanges.length === 1
              ? updatedCol.collapsed
                ? `Lista Dobrada: ${updatedCol.shortTitle}`
                : `Lista Expandida: ${updatedCol.shortTitle}`
              : `Lista Editada: ${updatedCol.title}`,
          details: colChanges.map((c) => `${c.label}: ${c.from || "—"} → ${c.to || "—"}`).join(" • "),
          changes: colChanges,
        }),
      ]);
    } catch {}

    return NextResponse.json({
      ok: true,
      column: updatedCol,
      columns: saved.columns,
    });
  } catch (error: any) {
    return NextResponse.json(
      { ok: false, error: error?.message || "Erro ao atualizar lista." },
      { status: 400 }
    );
  }
}

/**
 * DELETE: Remove uma lista. Se houver pedidos nela, exige moveToStageKey e migra automaticamente.
 */
export async function DELETE(req: Request) {
  const session = await getProductionSessionFromCookies();
  if (!session) {
    return NextResponse.json(
      { ok: false, error: "Autenticação do Chão de Fábrica necessária." },
      { status: 401 }
    );
  }

  try {
    const body = await req.json();
    const key = String(body?.key || "").trim();
    const moveToStageKey = String(body?.moveToStageKey || "").trim();

    const config = await loadProductionWorkshopConfig({ forceRefresh: true });
    const currentCols = normalizeProductionColumns(config.columns);

    if (currentCols.length <= 2) {
      return NextResponse.json(
        { ok: false, error: "Mantenha pelo menos 2 listas ativas no quadro de produção." },
        { status: 400 }
      );
    }

    const idx = currentCols.findIndex((c) => c.key === key);
    if (idx < 0) {
      return NextResponse.json({ ok: false, error: "Lista não encontrada." }, { status: 404 });
    }

    const allAppwrite = await listAllOrdersAdmin().catch(() => []);
    const affected = allAppwrite.filter(
      (ord) => resolveOrderProductionStage(ord, currentCols) === key
    );

    if (affected.length > 0) {
      const targetCol = currentCols.find((c) => c.key === moveToStageKey && c.key !== key);
      if (!targetCol) {
        return NextResponse.json(
          {
            ok: false,
            error: `Esta lista possui ${affected.length} pedido(s). Escolha uma lista de destino para transferi-los antes de excluir.`,
          },
          { status: 409 }
        );
      }

      const nowIso = new Date().toISOString();
      for (const ord of affected) {
        const addr = safeParseAddr(ord.delivery_address_json);
        const exec = addr.executionOrder && typeof addr.executionOrder === "object" ? { ...addr.executionOrder } : {};
        exec.productionStage = targetCol.key;
        exec.productionUpdatedAt = nowIso;
        exec.productionUpdatedBy = session.operatorLabel || "Marcenaria";
        const nextStatus = targetCol.linkedOrderStatus || ord.status;
        const nextAddr = { ...addr, executionOrder: exec };
        await updateOrderAdmin(ord.$id, {
          ...(nextStatus !== ord.status ? { status: nextStatus } : {}),
          delivery_address_json: JSON.stringify(nextAddr),
        }).catch(() => {});
      }

      for (const lo of getAllLocalOrders()) {
        if (resolveOrderProductionStage(lo, currentCols) === key) {
          const addr = safeParseAddr(lo.deliveryAddress);
          const nextAddr = {
            ...addr,
            executionOrder: {
              ...(addr.executionOrder || {}),
              productionStage: targetCol.key,
              productionUpdatedAt: nowIso,
            },
          };
          updateLocalOrderAdmin(lo.orderNumber, {
            ...(targetCol.linkedOrderStatus ? { status: targetCol.linkedOrderStatus as any } : {}),
            deliveryAddress: nextAddr as any,
          });
        }
      }
    }

    const removedCol = currentCols[idx];
    const nextCols = currentCols.filter((c) => c.key !== key);
    const saved = await saveProductionColumns(
      nextCols,
      session.operatorLabel || "Marcenaria / Gestão"
    );

    try {
      await appendProductionAuditLogs([
        createProductionAuditEntry({
          actor: session.operatorLabel || "Marcenaria",
          scope: "board",
          action: `Lista Excluída: ${removedCol.title}`,
          details:
            affected.length > 0
              ? `Lista removida e ${affected.length} card(s) migrado(s).`
              : `Lista vazia "${removedCol.title}" removida.`,
          changes: [{ field: "columns", label: "Lista Removida", from: removedCol.title, to: "Removida" }],
        }),
      ]);
    } catch {}

    return NextResponse.json({
      ok: true,
      migratedOrders: affected.length,
      columns: saved.columns,
    });
  } catch (error: any) {
    return NextResponse.json(
      { ok: false, error: error?.message || "Erro ao excluir lista." },
      { status: 400 }
    );
  }
}
