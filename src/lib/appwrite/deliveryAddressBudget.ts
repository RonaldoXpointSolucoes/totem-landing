/**
 * Helper centralizado para garantir que `delivery_address_json` nunca ultrapasse
 * o limite máximo de 65.535 caracteres do atributo String no Appwrite.
 */

export const APPWRITE_DELIVERY_ADDRESS_MAX_CHARS = 64000;

export function stripBloatedHtmlAttributes(rawHtml: string): string {
  const source = String(rawHtml || "").trim();
  if (!source) return "";

  return source
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/<(script|style|iframe|object|embed)\b[\s\S]*?<\/\1>/gi, "")
    .replace(/\son[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, "")
    .replace(/\sstyle\s*=\s*(?:"[^"]*"|'[^']*')/gi, "")
    .replace(/\sclass\s*=\s*(?:"[^"]*"|'[^']*')/gi, "")
    .replace(/\sdata-(?:last-history-steps|pm-slice|testid|mce-[a-z-]+|darkreader-[a-z-]+)\s*=\s*(?:"[^"]*"|'[^']*')/gi, "")
    .replace(/\s(?:contenteditable|draggable|spellcheck)\s*=\s*(?:"[^"]*"|'[^']*')/gi, "")
    .replace(/(<img\b[^>]*?\bsrc\s*=\s*)(["'])data:[^"']*\2/gi, '$1"" data-inline-omitted="1"')
    .replace(/\s{2,}/g, " ")
    .trim();
}

function stripHtmlTagsCompact(html: string): string {
  return String(html || "")
    .replace(/<\s*br\s*\/?>/gi, "\n")
    .replace(/<\/(p|div|li|tr|h[1-6])>/gi, "\n")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/[ \t]+/g, " ")
    .replace(/\n\s*\n+/g, "\n")
    .trim();
}

function truncateText(raw: string, maxLen: number): string {
  const s = String(raw || "");
  if (s.length <= maxLen) return s;
  return `${s.slice(0, Math.max(0, maxLen - 3))}...`;
}

function clonePlainObject(input: unknown): Record<string, any> {
  if (!input) return {};
  if (typeof input === "string") {
    try {
      const parsed = JSON.parse(input);
      return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : {};
    } catch {
      return {};
    }
  }
  if (typeof input === "object" && !Array.isArray(input)) {
    try {
      return JSON.parse(JSON.stringify(input));
    } catch {
      return { ...(input as Record<string, any>) };
    }
  }
  return {};
}

export function serializeDeliveryAddressWithBudget(
  input: unknown,
  maxChars: number = APPWRITE_DELIVERY_ADDRESS_MAX_CHARS
): {
  json: string;
  object: Record<string, any>;
  compacted: boolean;
} {
  const obj = clonePlainObject(input);
  let json = JSON.stringify(obj);
  if (json.length <= maxChars) {
    return { json, object: obj, compacted: false };
  }

  let compacted = false;
  const exec =
    obj.executionOrder && typeof obj.executionOrder === "object"
      ? (obj.executionOrder as Record<string, any>)
      : null;

  if (exec) {
    // Passo 1: Remover atributos CSS inline inchados (--tw-*) e duplicação odooDescriptionHtml/technicalHtml
    if (typeof exec.odooDescriptionHtml === "string" && exec.odooDescriptionHtml.length > 0) {
      const cleaned = stripBloatedHtmlAttributes(exec.odooDescriptionHtml);
      if (cleaned !== exec.odooDescriptionHtml) {
        exec.odooDescriptionHtml = cleaned;
        compacted = true;
      }
    }
    if (typeof exec.technicalHtml === "string" && exec.technicalHtml.length > 0) {
      const cleanedTech = stripBloatedHtmlAttributes(exec.technicalHtml);
      if (cleanedTech !== exec.technicalHtml) {
        exec.technicalHtml = cleanedTech;
        compacted = true;
      }
      if (
        typeof exec.odooDescriptionHtml === "string" &&
        exec.odooDescriptionHtml.length > 0 &&
        stripHtmlTagsCompact(exec.technicalHtml) === stripHtmlTagsCompact(exec.odooDescriptionHtml)
      ) {
        delete exec.technicalHtml;
        compacted = true;
      }
    }
    json = JSON.stringify(obj);
    if (json.length <= maxChars) return { json, object: obj, compacted };

    // Passo 2: Reduzir snapshots WIP redundantes de estágios antigos e limitar auditLog embarcado no card
    if (Array.isArray(exec.stageHistory) && exec.stageHistory.length > 0) {
      const len = exec.stageHistory.length;
      exec.stageHistory = exec.stageHistory.slice(-40).map((st: any, idx: number, arr: any[]) => {
        if (!st || typeof st !== "object") return st;
        const keepFullWip = idx >= arr.length - 2;
        if (!keepFullWip && st.entryWip && typeof st.entryWip === "object" && st.entryWip.columns) {
          compacted = true;
          const { columns: _omit, ...restWip } = st.entryWip;
          return { ...st, entryWip: restWip };
        }
        return st;
      });
    }
    if (exec.entryWipSnapshot && typeof exec.entryWipSnapshot === "object" && exec.entryWipSnapshot.columns) {
      const { columns: _omit, ...restSnap } = exec.entryWipSnapshot;
      exec.entryWipSnapshot = restSnap;
      compacted = true;
    }
    if (Array.isArray(exec.auditLog) && exec.auditLog.length > 35) {
      exec.auditLog = exec.auditLog.slice(0, 35).map((entry: any) =>
        entry && typeof entry === "object"
          ? {
              ...entry,
              details: truncateText(String(entry.details || ""), 280),
            }
          : entry
      );
      compacted = true;
    }
    json = JSON.stringify(obj);
    if (json.length <= maxChars) return { json, object: obj, compacted };

    // Passo 3: Limitar progressivamente HTMLs longos mantendo texto e referências de imagem
    for (const htmlCap of [10000, 5000, 2000]) {
      if (typeof exec.odooDescriptionHtml === "string" && exec.odooDescriptionHtml.length > htmlCap) {
        exec.odooDescriptionHtml = truncateText(exec.odooDescriptionHtml, htmlCap);
        compacted = true;
      }
      if (typeof exec.technicalHtml === "string" && exec.technicalHtml.length > htmlCap) {
        exec.technicalHtml = truncateText(exec.technicalHtml, htmlCap);
        compacted = true;
      }
      json = JSON.stringify(obj);
      if (json.length <= maxChars) return { json, object: obj, compacted };
    }

    // Passo 4: Limitar comentários do Trello e logs extras se documento ainda estiver acima do teto
    if (exec.trelloCard && Array.isArray(exec.trelloCard.comments) && exec.trelloCard.comments.length > 15) {
      exec.trelloCard.comments = exec.trelloCard.comments.slice(0, 15).map((c: any) =>
        c && typeof c === "object" ? { ...c, text: truncateText(String(c.text || ""), 450) } : c
      );
      compacted = true;
    }
    if (Array.isArray(exec.statusHistory) && exec.statusHistory.length > 30) {
      exec.statusHistory = exec.statusHistory.slice(-30);
      compacted = true;
    }
    if (Array.isArray(exec.auditLog) && exec.auditLog.length > 12) {
      exec.auditLog = exec.auditLog.slice(0, 12);
      compacted = true;
    }
    json = JSON.stringify(obj);
    if (json.length <= maxChars) return { json, object: obj, compacted };

    // Passo 5: Última linha de defesa para texto HTML residual ou notas gigantes
    if (typeof exec.technicalHtml === "string") {
      exec.technicalHtml = truncateText(stripHtmlTagsCompact(exec.technicalHtml), 800);
      compacted = true;
    }
    if (typeof exec.odooDescriptionHtml === "string") {
      exec.odooDescriptionHtml = truncateText(stripHtmlTagsCompact(exec.odooDescriptionHtml), 1000);
      compacted = true;
    }
    if (Array.isArray(exec.auditLog) && exec.auditLog.length > 4) {
      exec.auditLog = exec.auditLog.slice(0, 4);
      compacted = true;
    }
    json = JSON.stringify(obj);
    if (json.length <= maxChars) return { json, object: obj, compacted };
  }

  // Fallback genérico caso campo fora de executionOrder tenha crescido além do limite
  if (typeof obj.customerNotes === "string" && obj.customerNotes.length > 1200) {
    obj.customerNotes = truncateText(obj.customerNotes, 1200);
    compacted = true;
  }
  if (exec && Array.isArray(exec.auditLog)) {
    delete exec.auditLog;
    compacted = true;
  }
  if (exec && typeof exec.odooDescriptionHtml === "string") {
    exec.odooDescriptionHtml = truncateText(exec.odooDescriptionHtml, 500);
    compacted = true;
  }
  if (exec && typeof exec.technicalHtml === "string") {
    exec.technicalHtml = truncateText(exec.technicalHtml, 500);
    compacted = true;
  }
  json = JSON.stringify(obj);
  if (json.length <= maxChars) return { json, object: obj, compacted };

  // Corte final preservando JSON válido
  if (exec && Array.isArray(exec.odooAttachments) && exec.odooAttachments.length > 12) {
    exec.odooAttachments = exec.odooAttachments.slice(0, 12);
    compacted = true;
  }
  if (exec && Array.isArray(exec.stageHistory) && exec.stageHistory.length > 12) {
    exec.stageHistory = exec.stageHistory.slice(-12);
    compacted = true;
  }
  json = JSON.stringify(obj);
  return { json, object: obj, compacted };
}
