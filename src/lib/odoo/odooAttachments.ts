import { executeOdooKw } from "./odooClient";

export interface OdooAttachmentRecord {
  id: number;
  resId: number;
  fileName: string;
  mimeType: string;
  fileSize: number;
  isImage: boolean;
  url: string;
  downloadUrl: string;
}

export interface OdooAttachmentBinary {
  id: number;
  fileName: string;
  mimeType: string;
  buffer: Buffer;
}

function normalizeAttachmentMimeType(rawMime: unknown, fileName: string): string {
  const mime = String(rawMime || "").trim().toLowerCase();
  if (mime && mime !== "application/octet-stream") return mime;
  const low = fileName.toLowerCase();
  if (low.endsWith(".png")) return "image/png";
  if (low.endsWith(".jpg") || low.endsWith(".jpeg")) return "image/jpeg";
  if (low.endsWith(".webp")) return "image/webp";
  if (low.endsWith(".gif")) return "image/gif";
  if (low.endsWith(".pdf")) return "application/pdf";
  return mime || "application/octet-stream";
}

function isImageMimeOrName(mimeType: string, fileName: string): boolean {
  const lowMime = String(mimeType || "").toLowerCase();
  if (lowMime.startsWith("image/") && !lowMime.includes("svg")) return true;
  return /\.(png|jpe?g|webp|gif|bmp)$/i.test(String(fileName || ""));
}

/**
 * Extrai todos os IDs numéricos de anexos referenciados via /web/image/{id} ou
 * /api/production/odoo/image?id={id} no HTML da descrição do card do Odoo.
 */
export function extractInlineWebImageIdsFromHtml(html: string): number[] {
  const raw = String(html || "");
  if (!raw) return [];
  const ids = new Set<number>();

  const webImageRegex = /\/web\/image\/(\d+)(?:-[a-zA-Z0-9_-]+)?/gi;
  let match: RegExpExecArray | null;
  while ((match = webImageRegex.exec(raw)) !== null) {
    const id = Number(match[1]);
    if (Number.isInteger(id) && id > 0) ids.add(id);
  }

  const proxyRegex = /\/api\/production\/odoo\/image\?id=(\d+)/gi;
  while ((match = proxyRegex.exec(raw)) !== null) {
    const id = Number(match[1]);
    if (Number.isInteger(id) && id > 0) ids.add(id);
  }

  return Array.from(ids);
}

/**
 * Reescreve URLs relativas/absolutas do Odoo (/web/image/{id}...) no HTML para a rota autenticada
 * same-origin (/api/production/odoo/image?id={id}), garantindo carregamento confiável no /producao.
 */
export function rewriteOdooDescriptionHtmlImages(rawHtml: string): {
  html: string;
  inlineImageIds: number[];
} {
  const source = String(rawHtml || "").trim();
  if (!source) return { html: "", inlineImageIds: [] };

  const cleaned = source
    // Remove blocos potencialmente perigosos/pesados antes de armazenar na O.S.
    .replace(/<(script|style|iframe|object|embed)\b[\s\S]*?<\/\1>/gi, "")
    .replace(/\son[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, "")
    .replace(/javascript:/gi, "");

  const rewritten = cleaned
    .replace(
      /(["'=(\s])((?:https?:\/\/[^"')\s>]*)?\/web\/image\/(\d+)(?:-[^"')\s>/?#]+)?(?:\/[^"')\s>?#]*)?(?:\?[^"')\s>]*)?)/gi,
      (_full, prefix, _url, idStr) => `${prefix}/api/production/odoo/image?id=${idStr}`
    )
    .replace(
      /\bdata-original-src=(["'])((?:https?:\/\/[^"']*)?\/web\/image\/(\d+)[^"']*)\1/gi,
      (_full, quote, _url, idStr) =>
        `data-original-src=${quote}/api/production/odoo/image?id=${idStr}${quote}`
    );

  // Mantém payload HTML seguro dentro do limite confortável do atributo Appwrite (65535 chars)
  const bounded = rewritten.length > 26000 ? `${rewritten.slice(0, 25980)}...` : rewritten;

  return {
    html: bounded,
    inlineImageIds: extractInlineWebImageIdsFromHtml(rewritten),
  };
}

function normalizeRawAttachmentRow(raw: any, resIdOverride?: number): OdooAttachmentRecord | null {
  const id = Number(raw?.id || 0);
  if (!Number.isInteger(id) || id <= 0) return null;
  const fileName = String(raw?.name || `anexo-odoo-${id}`).trim() || `anexo-odoo-${id}`;
  const mimeType = normalizeAttachmentMimeType(raw?.mimetype, fileName);
  const resId = Number(resIdOverride || raw?.res_id || 0);
  const isImage = isImageMimeOrName(mimeType, fileName);

  return {
    id,
    resId: Number.isInteger(resId) && resId > 0 ? resId : 0,
    fileName,
    mimeType,
    fileSize: Math.max(0, Number(raw?.file_size || 0)),
    isImage,
    url: isImage ? `/api/production/odoo/image?id=${id}` : `/api/production/odoo/image?id=${id}&download=1`,
    downloadUrl: `/api/production/odoo/image?id=${id}&download=1`,
  };
}

/**
 * Busca em lote todos os anexos (`ir.attachment`) vinculados a uma lista de tarefas (`project.task`)
 * no Odoo, incluindo eventuais imagens inline referenciadas no HTML de tarefas clonadas (`inlineIdsByTask`).
 */
export async function fetchOdooAttachmentsForTasks(
  taskIds: number[],
  inlineIdsByTask?: Map<number, number[]>
): Promise<Map<number, OdooAttachmentRecord[]>> {
  const result = new Map<number, OdooAttachmentRecord[]>();
  const cleanTaskIds = Array.from(
    new Set(taskIds.filter((id) => Number.isInteger(id) && id > 0))
  );
  if (cleanTaskIds.length === 0) return result;

  const byAttId = new Map<number, OdooAttachmentRecord>();
  const directlyLinkedByTask = new Map<number, OdooAttachmentRecord[]>();

  try {
    const rows = await executeOdooKw<any[]>(
      "ir.attachment",
      "search_read",
      [
        [
          ["res_model", "=", "project.task"],
          ["res_id", "in", cleanTaskIds],
          ["type", "=", "binary"],
        ],
      ],
      {
        fields: ["id", "name", "mimetype", "file_size", "res_id"],
        order: "id desc",
        limit: 1000,
      }
    );

    for (const row of Array.isArray(rows) ? rows : []) {
      const normalized = normalizeRawAttachmentRow(row);
      if (!normalized || normalized.resId <= 0) continue;
      byAttId.set(normalized.id, normalized);
      const list = directlyLinkedByTask.get(normalized.resId) || [];
      list.push(normalized);
      directlyLinkedByTask.set(normalized.resId, list);
    }
  } catch (err: any) {
    console.warn("[ODOO_ATTACHMENTS] Falha ao listar ir.attachment por taskIds:", err?.message || err);
  }

  // Algumas tarefas "(cópia)" no Odoo referenciam `/web/image/{id}` de anexos cujo res_id é da tarefa original.
  if (inlineIdsByTask && inlineIdsByTask.size > 0) {
    const missingInlineIds = new Set<number>();
    for (const ids of inlineIdsByTask.values()) {
      for (const attId of ids) {
        if (attId > 0 && !byAttId.has(attId)) {
          missingInlineIds.add(attId);
        }
      }
    }

    if (missingInlineIds.size > 0) {
      try {
        const extraRows = await executeOdooKw<any[]>(
          "ir.attachment",
          "read",
          [Array.from(missingInlineIds), ["id", "name", "mimetype", "file_size", "res_id"]],
          {}
        );
        for (const row of Array.isArray(extraRows) ? extraRows : []) {
          const normalized = normalizeRawAttachmentRow(row);
          if (normalized) {
            byAttId.set(normalized.id, normalized);
          }
        }
      } catch (err: any) {
        console.warn("[ODOO_ATTACHMENTS] Falha ao ler anexos inline extras:", err?.message || err);
      }
    }
  }

  for (const taskId of cleanTaskIds) {
    const dedup = new Map<number, OdooAttachmentRecord>();
    const direct = directlyLinkedByTask.get(taskId) || [];
    for (const att of direct) {
      dedup.set(att.id, att);
    }

    const inlineIds = inlineIdsByTask?.get(taskId) || [];
    for (const inlineId of inlineIds) {
      if (dedup.has(inlineId)) continue;
      const found = byAttId.get(inlineId);
      if (found) {
        dedup.set(inlineId, { ...found, resId: taskId });
      } else {
        dedup.set(inlineId, {
          id: inlineId,
          resId: taskId,
          fileName: `imagem-odoo-${inlineId}.png`,
          mimeType: "image/png",
          fileSize: 0,
          isImage: true,
          url: `/api/production/odoo/image?id=${inlineId}`,
          downloadUrl: `/api/production/odoo/image?id=${inlineId}&download=1`,
        });
      }
    }

    if (dedup.size > 0) {
      result.set(taskId, Array.from(dedup.values()));
    }
  }

  return result;
}

/**
 * Baixa o conteúdo binário de um anexo (`ir.attachment`) específico do Odoo pelo ID.
 */
export async function fetchOdooAttachmentBinary(
  attId: number
): Promise<OdooAttachmentBinary | null> {
  if (!Number.isInteger(attId) || attId <= 0) return null;

  const rows = await executeOdooKw<any[]>(
    "ir.attachment",
    "read",
    [[attId], ["id", "name", "mimetype", "datas", "type"]],
    {}
  );

  const row = Array.isArray(rows) ? rows[0] : null;
  if (!row || !row.datas || typeof row.datas !== "string") {
    return null;
  }

  const fileName = String(row.name || `anexo-odoo-${attId}`).trim() || `anexo-odoo-${attId}`;
  const mimeType = normalizeAttachmentMimeType(row.mimetype, fileName);
  const buffer = Buffer.from(row.datas, "base64");
  if (!buffer || buffer.length === 0) return null;

  return {
    id: attId,
    fileName,
    mimeType,
    buffer,
  };
}
