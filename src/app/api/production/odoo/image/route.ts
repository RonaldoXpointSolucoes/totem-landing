import { NextResponse } from "next/server";
import {
  getAuthSession,
  getProductionSessionFromCookies,
} from "@/lib/auth/session";
import { isOdooConfigured } from "@/lib/odoo/odooClient";
import { fetchOdooAttachmentBinary } from "@/lib/odoo/odooAttachments";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const SAFE_INLINE_IMAGE_MIMES = new Set([
  "image/png",
  "image/jpeg",
  "image/jpg",
  "image/webp",
  "image/gif",
  "image/bmp",
]);

function buildDownloadDisposition(fileName: string): string {
  const cleanName =
    String(fileName || "anexo-odoo.bin")
      .replace(/[\r\n"/\\]/g, "_")
      .trim() || "anexo-odoo.bin";
  const asciiFallback = cleanName.replace(/[^\x20-\x7E]/g, "_");
  const encoded = encodeURIComponent(cleanName);
  return `attachment; filename="${asciiFallback}"; filename*=UTF-8''${encoded}`;
}

export async function GET(req: Request) {
  const prodSession = await getProductionSessionFromCookies();
  const rawStaffSession = prodSession ? null : await getAuthSession();
  const staffSession =
    rawStaffSession && (rawStaffSession.role === "admin" || rawStaffSession.role === "production")
      ? rawStaffSession
      : null;

  if (!prodSession && !staffSession) {
    return NextResponse.json(
      { ok: false, error: "Autenticação necessária para visualizar mídias do Odoo." },
      { status: 401 }
    );
  }

  if (!isOdooConfigured()) {
    return NextResponse.json(
      { ok: false, error: "Integração Odoo não configurada no servidor." },
      { status: 503 }
    );
  }

  try {
    const { searchParams } = new URL(req.url);
    const idParam = Number(searchParams.get("id") || 0);
    const forceDownload = searchParams.get("download") === "1";

    if (!Number.isInteger(idParam) || idParam <= 0) {
      return NextResponse.json(
        { ok: false, error: "Parâmetro 'id' inválido." },
        { status: 400 }
      );
    }

    const attachment = await fetchOdooAttachmentBinary(idParam);
    if (!attachment) {
      return NextResponse.json(
        { ok: false, error: "Anexo não encontrado no Odoo." },
        { status: 404 }
      );
    }

    const lowerMime = attachment.mimeType.toLowerCase();
    const allowInline = !forceDownload && SAFE_INLINE_IMAGE_MIMES.has(lowerMime);

    const headers: Record<string, string> = {
      "Content-Length": String(attachment.buffer.length),
      "X-Content-Type-Options": "nosniff",
      "Cache-Control": "private, max-age=3600",
    };

    if (allowInline) {
      headers["Content-Type"] = lowerMime;
      headers["Content-Disposition"] = "inline";
    } else {
      headers["Content-Type"] =
        lowerMime === "application/pdf" && !forceDownload
          ? "application/pdf"
          : "application/octet-stream";
      headers["Content-Disposition"] = buildDownloadDisposition(attachment.fileName);
    }

    return new NextResponse(new Uint8Array(attachment.buffer), {
      status: 200,
      headers,
    });
  } catch (err: any) {
    console.error("[ODOO_IMAGE_PROXY] Erro ao buscar anexo Odoo:", err?.message || err);
    return NextResponse.json(
      { ok: false, error: "Falha ao carregar mídia do Odoo." },
      { status: 500 }
    );
  }
}
