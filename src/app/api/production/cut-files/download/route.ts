import fs from "fs";
import path from "path";
import { NextResponse } from "next/server";
import { getProductionSessionFromCookies } from "@/lib/auth/session";
import {
  CNC_CUT_FILES_BUCKET_ID,
  ORDER_MEDIA_BUCKET_ID,
  getOrderMediaServerStorage,
} from "@/lib/media/orderMediaUpload";
import { createProductionAuditEntry } from "@/lib/production/productionAudit";
import { appendProductionAuditLogs } from "@/lib/production/productionAuditServer";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const ALLOWED_BUCKETS = new Set([CNC_CUT_FILES_BUCKET_ID, ORDER_MEDIA_BUCKET_ID]);

function buildDownloadHeaders(fileName: string, byteLength: number): HeadersInit {
  const cleanName = String(fileName || "arquivo-corte.bin")
    .replace(/[\r\n"/\\]/g, "_")
    .trim() || "arquivo-corte.bin";
  const asciiFallback = cleanName.replace(/[^\x20-\x7E]/g, "_");
  const encoded = encodeURIComponent(cleanName);
  return {
    "Content-Type": "application/octet-stream",
    "Content-Length": String(byteLength),
    "Content-Disposition": `attachment; filename="${asciiFallback}"; filename*=UTF-8''${encoded}`,
    "Cache-Control": "no-store",
  };
}

export async function GET(req: Request) {
  const session = await getProductionSessionFromCookies();
  if (!session) {
    return NextResponse.json(
      { ok: false, error: "Autenticação da Marcenaria necessária para baixar arquivos." },
      { status: 401 }
    );
  }

  try {
    const { searchParams } = new URL(req.url);
    const bucket = String(searchParams.get("bucket") || "").trim();
    const fileId = String(searchParams.get("fileId") || "").trim();
    const fileName = String(searchParams.get("name") || "arquivo-corte.bin").trim();
    const localRel = String(searchParams.get("local") || "").trim();
    const orderId = String(searchParams.get("orderId") || "").trim();
    const orderNumber = String(searchParams.get("orderNumber") || "").trim();

    let fileBuffer: Buffer | null = null;

    if (bucket && fileId && ALLOWED_BUCKETS.has(bucket)) {
      try {
        const storage = getOrderMediaServerStorage();
        const arrBuf = await storage.getFileDownload({ bucketId: bucket, fileId });
        if (arrBuf && arrBuf.byteLength > 0) {
          fileBuffer = Buffer.from(arrBuf);
        }
      } catch (err: any) {
        console.warn("[CUT_FILE_DOWNLOAD] Falha no bucket Appwrite, tentando local:", err?.message || err);
      }
    }

    if (!fileBuffer && localRel) {
      const uploadsRoot = path.resolve(process.cwd(), "public", "uploads");
      const safeRel = localRel.replace(/^\/+/, "");
      const resolved = path.resolve(uploadsRoot, safeRel);
      if (resolved.startsWith(uploadsRoot + path.sep) && fs.existsSync(resolved)) {
        fileBuffer = fs.readFileSync(resolved);
      }
    }

    if (!fileBuffer) {
      return NextResponse.json(
        { ok: false, error: "Arquivo de corte não encontrado no servidor." },
        { status: 404 }
      );
    }

    if (orderId || orderNumber) {
      appendProductionAuditLogs([
        createProductionAuditEntry({
          actor: session.operatorLabel || "Operador Router CNC",
          scope: "cut_file",
          action: "Download de Arquivo de Corte",
          ...(orderId ? { orderId } : {}),
          ...(orderNumber ? { orderNumber } : {}),
          details: `Arquivo "${fileName}" baixado para o PC da Router CNC.`,
        }),
      ]).catch(() => {});
    }

    return new NextResponse(new Uint8Array(fileBuffer), {
      status: 200,
      headers: buildDownloadHeaders(fileName, fileBuffer.length),
    });
  } catch (error: any) {
    return NextResponse.json(
      { ok: false, error: "Erro ao baixar arquivo de corte: " + (error?.message || "Erro interno") },
      { status: 500 }
    );
  }
}
