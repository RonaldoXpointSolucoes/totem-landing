import { resolveProductionCardStatus } from "./cardStatus";

export type ProductionAuditScope = "card" | "cut_file" | "board" | "team" | "sync";

export interface ProductionAuditFieldChange {
  field: string;
  label: string;
  from?: string;
  to?: string;
}

export interface ProductionAuditEntry {
  id: string;
  at: string;
  actor: string;
  scope: ProductionAuditScope;
  action: string;
  orderId?: string;
  orderNumber?: string;
  customerName?: string;
  details: string;
  changes?: ProductionAuditFieldChange[];
}

export function createProductionAuditEntry(
  input: Omit<ProductionAuditEntry, "id" | "at"> & { id?: string; at?: string }
): ProductionAuditEntry {
  return {
    id: input.id || `aud_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    at: input.at || new Date().toISOString(),
    actor: String(input.actor || "Marcenaria CNC").trim().slice(0, 64),
    scope: input.scope,
    action: String(input.action || "Alteração Registrada").trim().slice(0, 96),
    ...(input.orderId ? { orderId: String(input.orderId) } : {}),
    ...(input.orderNumber ? { orderNumber: String(input.orderNumber) } : {}),
    ...(input.customerName ? { customerName: String(input.customerName).slice(0, 128) } : {}),
    details: String(input.details || "").trim().slice(0, 600),
    ...(Array.isArray(input.changes) && input.changes.length > 0
      ? {
          changes: input.changes.slice(0, 12).map((c) => ({
            field: String(c.field || ""),
            label: String(c.label || ""),
            ...(c.from !== undefined ? { from: String(c.from).slice(0, 160) } : {}),
            ...(c.to !== undefined ? { to: String(c.to).slice(0, 160) } : {}),
          })),
        }
      : {}),
  };
}

export function appendCardAuditEntriesToExec(
  existingExec: Record<string, any> | null | undefined,
  entries: ProductionAuditEntry[]
): ProductionAuditEntry[] {
  const current: ProductionAuditEntry[] = Array.isArray(existingExec?.auditLog)
    ? existingExec.auditLog.filter((e: any) => e && typeof e === "object" && e.id)
    : [];
  if (!Array.isArray(entries) || entries.length === 0) return current;

  const seenIds = new Set(current.map((c) => String(c.id)));
  const fresh = entries.filter((e) => !seenIds.has(String(e.id)));
  return [...fresh, ...current].slice(0, 120);
}

export function formatFileBytesShort(bytes?: number | null): string {
  const n = Number(bytes) || 0;
  if (n <= 0) return "";
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / (1024 * 1024)).toFixed(2)} MB`;
}

function formatDurationAuditShort(ms: number): string {
  const safe = Math.max(0, Math.round(ms));
  const mins = Math.floor(safe / 60_000);
  if (mins < 1) return "<1m";
  if (mins < 60) return `${mins}m`;
  const hrs = Math.floor(mins / 60);
  const remM = mins % 60;
  if (hrs < 24) return remM > 0 ? `${hrs}h ${remM}m` : `${hrs}h`;
  const days = Math.floor(hrs / 24);
  const remH = hrs % 24;
  return remH > 0 ? `${days}d ${remH}h` : `${days}d`;
}

export function buildOrderMutationAuditEntries(params: {
  orderId: string;
  orderNumber: string;
  customerName: string;
  prevCustomerName?: string;
  actor: string;
  prevStageTitle?: string;
  nextStageTitle?: string;
  stageChanged?: boolean;
  prevItems?: any[];
  nextItems?: any[];
  prevAddr?: Record<string, any> | null;
  nextAddr?: Record<string, any> | null;
  prevExec?: Record<string, any> | null;
  nextExec?: Record<string, any> | null;
  timerAction?: string;
  autoTimerAction?: "start" | "pause" | null;
  queueWaitMsBeforeStart?: number | null;
  stageMovedToCollection?: boolean;
}): ProductionAuditEntry[] {
  const {
    orderId,
    orderNumber,
    customerName,
    prevCustomerName,
    actor,
    prevStageTitle,
    nextStageTitle,
    stageChanged,
    prevItems,
    nextItems,
    prevAddr,
    nextAddr,
    prevExec,
    nextExec,
    timerAction,
    autoTimerAction,
    queueWaitMsBeforeStart,
    stageMovedToCollection,
  } = params;

  const entries: ProductionAuditEntry[] = [];
  const baseMeta = { orderId, orderNumber, customerName, actor };

  if (stageChanged && nextStageTitle) {
    const nextLc = (nextExec as any)?.productionLifecycle || {};
    const nextTimer = (nextExec as any)?.workTimer || {};
    let cycleExtras = "";
    const changes: ProductionAuditFieldChange[] = [
      {
        field: "productionStage",
        label: "Lista / Etapa",
        from: prevStageTitle || "—",
        to: nextStageTitle,
      },
    ];

    if (stageMovedToCollection) {
      const doneMs = nextLc?.completedAt ? Date.parse(String(nextLc.completedAt)) : Date.now();
      const parts: string[] = [];
      if (nextLc?.activeStartedAt && !Number.isNaN(Date.parse(String(nextLc.activeStartedAt)))) {
        const activeWallMs = Math.max(0, doneMs - Date.parse(String(nextLc.activeStartedAt)));
        parts.push(`Produção ativa → Coleta: ${formatDurationAuditShort(activeWallMs)}`);
        changes.push({
          field: "activeToCollection",
          label: "Duração Em Produção → Coleta",
          from: new Date(String(nextLc.activeStartedAt)).toLocaleTimeString("pt-BR", {
            hour: "2-digit",
            minute: "2-digit",
          }),
          to: formatDurationAuditShort(activeWallMs),
        });
      }
      if (
        nextLc?.enteredProductionLineAt &&
        !Number.isNaN(Date.parse(String(nextLc.enteredProductionLineAt)))
      ) {
        const totalLineMs = Math.max(
          0,
          doneMs - Date.parse(String(nextLc.enteredProductionLineAt))
        );
        parts.push(`Total desde fila: ${formatDurationAuditShort(totalLineMs)}`);
      }
      if (Number(nextTimer?.accumulatedActiveMs) > 0) {
        parts.push(
          `Cronômetro líquido: ${formatDurationAuditShort(Number(nextTimer.accumulatedActiveMs))}`
        );
      }
      if (parts.length > 0) {
        cycleExtras = ` [${parts.join(" • ")}]`;
      }
    }

    entries.push(
      createProductionAuditEntry({
        ...baseMeta,
        scope: "card",
        action: stageMovedToCollection
          ? "Produção Concluída → Coleta"
          : "Card Movido de Lista",
        details: `Movido de "${prevStageTitle || "Anterior"}" para "${nextStageTitle}".${cycleExtras}`,
        changes,
      })
    );
  }

  // Dados cadastrais, endereço, frete e observação do card
  const cardDiffs: ProductionAuditFieldChange[] = [];
  if (
    prevCustomerName !== undefined &&
    String(prevCustomerName || "").trim() !== String(customerName || "").trim()
  ) {
    cardDiffs.push({
      field: "customerName",
      label: "Cliente / Card",
      from: prevCustomerName || "—",
      to: customerName || "—",
    });
  }
  if (prevAddr && nextAddr) {
    if (String(prevAddr.customerNotes || "") !== String(nextAddr.customerNotes || "")) {
      cardDiffs.push({
        field: "customerNotes",
        label: "Observação do Pedido",
        from: prevAddr.customerNotes ? String(prevAddr.customerNotes).slice(0, 60) : "Vazio",
        to: nextAddr.customerNotes ? String(nextAddr.customerNotes).slice(0, 60) : "Vazio",
      });
    }
    const prevShipName = String(prevAddr.shippingMethod?.name || "");
    const nextShipName = String(nextAddr.shippingMethod?.name || "");
    if (prevShipName !== nextShipName && (prevShipName || nextShipName)) {
      cardDiffs.push({
        field: "shippingMethod",
        label: "Modalidade Entrega",
        from: prevShipName || "—",
        to: nextShipName || "—",
      });
    }
    const prevLoc = [prevAddr.street, prevAddr.number, prevAddr.city, prevAddr.state, prevAddr.cep]
      .filter(Boolean)
      .join(", ");
    const nextLoc = [nextAddr.street, nextAddr.number, nextAddr.city, nextAddr.state, nextAddr.cep]
      .filter(Boolean)
      .join(", ");
    if (prevLoc !== nextLoc) {
      cardDiffs.push({
        field: "deliveryAddress",
        label: "Endereço Entrega",
        from: prevLoc || "—",
        to: nextLoc || "—",
      });
    }
  }
  if (cardDiffs.length > 0) {
    entries.push(
      createProductionAuditEntry({
        ...baseMeta,
        scope: "card",
        action: "Campos do Card Editados",
        details: cardDiffs.map((d) => `${d.label}: ${d.to}`).join(" • "),
        changes: cardDiffs,
      })
    );
  }

  // Especificações de itens (Quantidade, Gabinete, Cor, Tela/Monitor, Impressora, Leitor)
  if (Array.isArray(prevItems) && Array.isArray(nextItems) && (prevItems.length > 0 || nextItems.length > 0)) {
    const specDiffs: ProductionAuditFieldChange[] = [];
    if (prevItems.length !== nextItems.length) {
      specDiffs.push({
        field: "itemsCount",
        label: "Qtd. Itens",
        from: String(prevItems.length),
        to: String(nextItems.length),
      });
    }
    const maxLen = Math.max(prevItems.length, nextItems.length);
    for (let idx = 0; idx < maxLen; idx++) {
      const p0 = prevItems[idx] || {};
      const n0 = nextItems[idx] || {};
      const prefix = maxLen > 1 ? `Item ${idx + 1} ` : "";
      if (prevItems[idx] && nextItems[idx]) {
        if (Number(p0.quantity || 1) !== Number(n0.quantity || 1)) {
          specDiffs.push({
            field: `qty_${idx}`,
            label: `${prefix}Unidades`,
            from: `${p0.quantity || 1}x`,
            to: `${n0.quantity || 1}x`,
          });
        }
        if (String(p0.cabinet_name || "") !== String(n0.cabinet_name || "")) {
          specDiffs.push({ field: `cabinet_${idx}`, label: `${prefix}Gabinete`, from: p0.cabinet_name || "—", to: n0.cabinet_name || "—" });
        }
        if (String(p0.color_name || "") !== String(n0.color_name || "")) {
          specDiffs.push({ field: `color_${idx}`, label: `${prefix}Cor`, from: p0.color_name || "—", to: n0.color_name || "—" });
        }
        if (String(p0.monitor_name || "") !== String(n0.monitor_name || "")) {
          specDiffs.push({ field: `monitor_${idx}`, label: `${prefix}Tela / Monitor`, from: p0.monitor_name || "—", to: n0.monitor_name || "—" });
        }
        if (String(p0.printer_name || "") !== String(n0.printer_name || "")) {
          specDiffs.push({ field: `printer_${idx}`, label: `${prefix}Impressora`, from: p0.printer_name || "—", to: n0.printer_name || "—" });
        }
        if (String(p0.reader_name || "") !== String(n0.reader_name || "")) {
          specDiffs.push({ field: `reader_${idx}`, label: `${prefix}Leitor / Acess.`, from: p0.reader_name || "—", to: n0.reader_name || "—" });
        }
      }
    }
    if (specDiffs.length > 0) {
      entries.push(
        createProductionAuditEntry({
          ...baseMeta,
          scope: "card",
          action: "Especificação Técnica Alterada",
          details: specDiffs.map((d) => `${d.label}: ${d.to}`).join(" • "),
          changes: specDiffs,
        })
      );
    }
  }

  const prevE = prevExec || {};
  const nextE = nextExec || {};

  // Arquivos de corte CNC (cutFiles)
  const prevCuts: any[] = Array.isArray(prevE.cutFiles) ? prevE.cutFiles : [];
  const nextCuts: any[] = Array.isArray(nextE.cutFiles) ? nextE.cutFiles : [];
  const prevCutIds = new Set(prevCuts.map((c) => String(c.id || c.fileName)));
  const nextCutIds = new Set(nextCuts.map((c) => String(c.id || c.fileName)));
  const addedCuts = nextCuts.filter((c) => !prevCutIds.has(String(c.id || c.fileName)));
  const removedCuts = prevCuts.filter((c) => !nextCutIds.has(String(c.id || c.fileName)));
  for (const f of addedCuts) {
    entries.push(
      createProductionAuditEntry({
        ...baseMeta,
        scope: "cut_file",
        action: "Arquivo de Corte Anexado",
        details: `Subiu "${f.fileName || f.caption || "arquivo"}"${
          f.sizeBytes ? ` (${formatFileBytesShort(f.sizeBytes)})` : ""
        }.`,
        changes: [{ field: "cutFiles", label: "Arquivo de Corte", from: "—", to: f.fileName || "Anexado" }],
      })
    );
  }
  for (const f of removedCuts) {
    entries.push(
      createProductionAuditEntry({
        ...baseMeta,
        scope: "cut_file",
        action: "Arquivo de Corte Removido",
        details: `Removeu "${f.fileName || f.caption || "arquivo"}" do card.`,
        changes: [{ field: "cutFiles", label: "Arquivo Removido", from: f.fileName || "Arquivo", to: "Removido" }],
      })
    );
  }

  // Fotos / Vídeos da bancada
  const prevAtt: any[] = Array.isArray(prevE.attachments) ? prevE.attachments : [];
  const nextAtt: any[] = Array.isArray(nextE.attachments) ? nextE.attachments : [];
  if (nextAtt.length !== prevAtt.length) {
    entries.push(
      createProductionAuditEntry({
        ...baseMeta,
        scope: "card",
        action: nextAtt.length > prevAtt.length ? "Anexo / Foto Adicionado" : "Anexo / Foto Removido",
        details: `Total de anexos da bancada alterado de ${prevAtt.length} para ${nextAtt.length}.`,
        changes: [{ field: "attachments", label: "Anexos", from: String(prevAtt.length), to: String(nextAtt.length) }],
      })
    );
  }

  // Cronômetro
  if (timerAction) {
    const labelMap: Record<string, string> = {
      start: "Cronômetro Iniciado",
      pause: "Cronômetro Pausado",
      finish: "Tempo de Bancada Finalizado",
      set_start: "Data/Hora de Início Ajustada",
      reset: "Cronômetro Zerado",
    };
    entries.push(
      createProductionAuditEntry({
        ...baseMeta,
        scope: "card",
        action: labelMap[timerAction] || "Cronômetro Atualizado",
        details: `Ação "${labelMap[timerAction] || timerAction}" registrada no temporizador.`,
      })
    );
  }

  // Membros atribuídos
  const prevMembers = Array.isArray(prevE.assignedMembers)
    ? prevE.assignedMembers.map((m: any) => m.name).join(", ")
    : "";
  const nextMembers = Array.isArray(nextE.assignedMembers)
    ? nextE.assignedMembers.map((m: any) => m.name).join(", ")
    : "";
  if (prevMembers !== nextMembers && nextE.assignedMembers !== undefined) {
    entries.push(
      createProductionAuditEntry({
        ...baseMeta,
        scope: "team",
        action: "Responsáveis do Card Alterados",
        details: `Equipe atribuída atualizada para: ${nextMembers || "Sem operador"}.`,
        changes: [{ field: "assignedMembers", label: "Equipe no Card", from: prevMembers || "Nenhum", to: nextMembers || "Nenhum" }],
      })
    );
  }

  // Status Operacional Diário e Observação Rápida do Card (ex: 🔥 Em Produção Hoje)
  const prevCardSt = String(prevE.cardStatus || "none");
  const nextCardSt = String(nextE.cardStatus || "none");
  const prevCardNote = String(prevE.cardStatusNote || "").trim();
  const nextCardNote = String(nextE.cardStatusNote || "").trim();
  if (prevCardSt !== nextCardSt || prevCardNote !== nextCardNote) {
    const prevDef = resolveProductionCardStatus(prevCardSt);
    const nextDef = resolveProductionCardStatus(nextCardSt);
    const prevLabel = prevDef ? `${prevDef.emoji} ${prevDef.shortLabel}` : "Sem status";
    const nextLabel = nextDef ? `${nextDef.emoji} ${nextDef.shortLabel}` : "Sem status";
    const statusDiffs: ProductionAuditFieldChange[] = [];
    if (prevCardSt !== nextCardSt) {
      statusDiffs.push({
        field: "cardStatus",
        label: "Status do Dia",
        from: prevLabel,
        to: nextLabel,
      });
    }
    if (prevCardNote !== nextCardNote) {
      statusDiffs.push({
        field: "cardStatusNote",
        label: "Obs. do Card",
        from: prevCardNote || "Vazio",
        to: nextCardNote || "Limpa",
      });
    }
    const timerStatusNote =
      autoTimerAction === "start"
        ? `Cronômetro iniciado automaticamente${
            queueWaitMsBeforeStart !== null && queueWaitMsBeforeStart !== undefined
              ? ` (após ${formatDurationAuditShort(queueWaitMsBeforeStart)} aguardando na fila)`
              : ""
          }`
        : autoTimerAction === "pause"
        ? "Cronômetro pausado automaticamente"
        : "";
    entries.push(
      createProductionAuditEntry({
        ...baseMeta,
        scope: "card",
        action: nextDef
          ? autoTimerAction === "start"
            ? `Status: ${nextDef.emoji} ${nextDef.label} (⏱ Iniciado)`
            : autoTimerAction === "pause"
            ? `Status: ${nextDef.emoji} ${nextDef.label} (⏸ Pausado)`
            : `Status: ${nextDef.emoji} ${nextDef.label}`
          : nextCardNote
          ? "Observação Rápida no Card"
          : autoTimerAction === "pause"
          ? "Status do Card Limpo (⏸ Pausado)"
          : "Status do Card Limpo",
        details: [
          prevCardSt !== nextCardSt ? `${prevLabel} → ${nextLabel}` : "",
          timerStatusNote,
          nextCardNote ? `Obs: "${nextCardNote}"` : "",
        ]
          .filter(Boolean)
          .join(" • "),
        changes: statusDiffs,
      })
    );
  }

  // Etiquetas manuais adicionadas/removidas no card
  const prevCustomTags: any[] = Array.isArray(prevE.customTags) ? prevE.customTags : [];
  const nextCustomTags: any[] = Array.isArray(nextE.customTags) ? nextE.customTags : [];
  const prevTagLabels = prevCustomTags
    .map((t: any) => String(t?.label || "").trim())
    .filter(Boolean);
  const nextTagLabels = nextCustomTags
    .map((t: any) => String(t?.label || "").trim())
    .filter(Boolean);
  if (
    nextE.customTags !== undefined &&
    JSON.stringify(prevTagLabels) !== JSON.stringify(nextTagLabels)
  ) {
    const prevSet = new Set(prevTagLabels.map((l) => l.toLowerCase()));
    const nextSet = new Set(nextTagLabels.map((l) => l.toLowerCase()));
    const addedLabels = nextTagLabels.filter((l) => !prevSet.has(l.toLowerCase()));
    const removedLabels = prevTagLabels.filter((l) => !nextSet.has(l.toLowerCase()));
    const shortTo =
      addedLabels.length > 0
        ? addedLabels.join(", ")
        : removedLabels.length > 0
        ? `Removida: ${removedLabels[0]}`
        : `${nextTagLabels.length} etiqueta(s)`;
    entries.push(
      createProductionAuditEntry({
        ...baseMeta,
        scope: "card",
        action:
          addedLabels.length > 0
            ? `Etiqueta(s) no Card: + ${addedLabels.join(", ")}`
            : removedLabels.length > 0
            ? `Etiqueta Removida: ${removedLabels.join(", ")}`
            : "Etiquetas do Card Atualizadas",
        details: [
          addedLabels.length > 0 ? `Adicionadas: ${addedLabels.join(", ")}` : "",
          removedLabels.length > 0 ? `Removidas: ${removedLabels.join(", ")}` : "",
          `Total atual: ${nextTagLabels.length > 0 ? nextTagLabels.join(" • ") : "Nenhuma"}`,
        ]
          .filter(Boolean)
          .join(" • "),
        changes: [
          {
            field: "customTags",
            label: "Etiquetas no Card",
            from: prevTagLabels.length > 0 ? prevTagLabels.join(" • ") : "Nenhuma",
            to: shortTo,
          },
        ],
      })
    );
  }

  // Previsão de Entrega / Coleta com Data e Hora manual (Prev)
  const prevManualPred = String(prevE.manualPredictedLocal || prevE.manualPredictedAt || "").trim();
  const nextManualPred = String(nextE.manualPredictedLocal || nextE.manualPredictedAt || "").trim();
  if (prevManualPred !== nextManualPred) {
    const formatPredShort = (val: string) => {
      if (!val) return "Automática";
      const m = val.match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}:\d{2})/);
      if (m) return `${m[3]}/${m[2]} ${m[4]}`;
      return val.slice(0, 16);
    };
    const nextFormatted = formatPredShort(nextManualPred);
    const predNote = String(nextE.manualPredictedNote || "").trim();
    entries.push(
      createProductionAuditEntry({
        ...baseMeta,
        scope: "card",
        action: nextManualPred
          ? `Prev: ${nextFormatted}`
          : "Previsão Automática Restaurada",
        details: nextManualPred
          ? `Data e hora previstas ajustadas para ${nextFormatted}${
              predNote ? ` (${predNote})` : ""
            }.`
          : "Previsão voltou ao cálculo dinâmico da fila.",
        changes: [
          {
            field: "manualPredictedLocal",
            label: "Previsão (Data/Hora)",
            from: formatPredShort(prevManualPred),
            to: nextFormatted,
          },
        ],
      })
    );
  }

  // Outros campos da O.S. (prioridade, prazo, técnico, resumo, atraso, checklist, comentários)
  const metaDiffs: ProductionAuditFieldChange[] = [];
  const prevPrio = prevE.priority || prevE.trelloCard?.priority || "normal";
  const nextPrio = nextE.priority || nextE.trelloCard?.priority || "normal";
  if (prevPrio !== nextPrio) {
    metaDiffs.push({ field: "priority", label: "Prioridade", from: prevPrio, to: nextPrio });
  }
  const prevDue = prevE.deadlineDate || prevE.trelloCard?.dueDate || "";
  const nextDue = nextE.deadlineDate || nextE.trelloCard?.dueDate || "";
  if (prevDue !== nextDue) {
    metaDiffs.push({ field: "deadlineDate", label: "Prazo", from: prevDue || "—", to: nextDue || "—" });
  }
  if (String(prevE.plainSummary || "") !== String(nextE.plainSummary || "")) {
    metaDiffs.push({ field: "plainSummary", label: "Instruções O.S.", from: prevE.plainSummary ? "Anterior" : "Vazio", to: nextE.plainSummary || "Vazio" });
  }
  if (String(prevE.delayCause || "none") !== String(nextE.delayCause || "none")) {
    metaDiffs.push({ field: "delayCause", label: "Causa de Gargalo", from: String(prevE.delayCause || "none"), to: String(nextE.delayCause || "none") });
  }
  const prevChkDone = Array.isArray(prevE.trelloCard?.checklist)
    ? prevE.trelloCard.checklist.filter((c: any) => c.done).length
    : 0;
  const nextChkDone = Array.isArray(nextE.trelloCard?.checklist)
    ? nextE.trelloCard.checklist.filter((c: any) => c.done).length
    : 0;
  const prevChkTotal = Array.isArray(prevE.trelloCard?.checklist) ? prevE.trelloCard.checklist.length : 0;
  const nextChkTotal = Array.isArray(nextE.trelloCard?.checklist) ? nextE.trelloCard.checklist.length : 0;
  if (prevChkDone !== nextChkDone || prevChkTotal !== nextChkTotal) {
    metaDiffs.push({
      field: "checklist",
      label: "Checklist",
      from: `${prevChkDone}/${prevChkTotal}`,
      to: `${nextChkDone}/${nextChkTotal}`,
    });
  }
  const prevCmt = Array.isArray(prevE.trelloCard?.comments) ? prevE.trelloCard.comments.length : 0;
  const nextCmt = Array.isArray(nextE.trelloCard?.comments) ? nextE.trelloCard.comments.length : 0;
  if (nextCmt > prevCmt) {
    const newest = nextE.trelloCard?.comments?.[0]?.text || "";
    metaDiffs.push({ field: "comments", label: "Novo Comentário", from: `${prevCmt}`, to: String(newest).slice(0, 120) });
  } else if (nextCmt < prevCmt) {
    metaDiffs.push({ field: "comments", label: "Comentários", from: `${prevCmt}`, to: `${nextCmt}` });
  }

  if (metaDiffs.length > 0) {
    entries.push(
      createProductionAuditEntry({
        ...baseMeta,
        scope: "card",
        action: "Dados da O.S. Atualizados",
        details: metaDiffs.map((d) => `${d.label}: ${d.to}`).join(" • "),
        changes: metaDiffs,
      })
    );
  }

  return entries;
}

