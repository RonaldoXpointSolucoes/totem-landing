import fs from "fs";
import path from "path";
import { NextResponse } from "next/server";
import { Client, Storage, ID, Permission, Role } from "node-appwrite";
import { InputFile } from "node-appwrite/file";
import { APPWRITE_CONFIG } from "@/lib/appwrite/config";

const ORDER_MEDIA_BUCKET_ID = "order_execution_media";

function getServerStorage(): Storage {
  const client = new Client()
    .setEndpoint(APPWRITE_CONFIG.endpoint)
    .setProject(APPWRITE_CONFIG.projectId)
    .setKey(APPWRITE_CONFIG.apiKey);

  const rawHeaders = (client as any).headers;
  if (rawHeaders && typeof rawHeaders === "object") {
    delete rawHeaders["X-Appwrite-Response-Format"];
    delete rawHeaders["x-sdk-version"];
    rawHeaders["x-appwrite-response-format"] = "1.6.0";
  }

  return new Storage(client);
}

async function ensureOrderMediaBucket(storage: Storage) {
  try {
    await storage.getBucket(ORDER_MEDIA_BUCKET_ID);
  } catch {
    await storage.createBucket(
      ORDER_MEDIA_BUCKET_ID,
      "Anexos e Mídias da Ordem de Execução (Fotos e Vídeos)",
      [Permission.read(Role.any())],
      false,
      true,
      50 * 1024 * 1024,
      ["jpg", "jpeg", "png", "webp", "gif", "svg", "mp4", "webm", "mov", "m4v", "ogg", "pdf"]
    );
  }
}

/**
 * Executa upload persistente de foto/vídeo técnico para o bucket Appwrite e fallback local.
 * Reutilizado pelos endpoints administrativos (/api/admin/orders/media) e fabris (/api/production/media).
 */
export async function handleOrderExecutionMediaUpload(req: Request) {
  try {
    const formData = await req.formData();
    const file = formData.get("file") as File | null;
    const caption = String(formData.get("caption") || "").trim();
    const orderNumber = String(formData.get("orderNumber") || "ORDER").replace(
      /[^a-zA-Z0-9_-]/g,
      ""
    );

    if (!file || typeof file.arrayBuffer !== "function") {
      return NextResponse.json(
        { ok: false, error: "Nenhum arquivo válido enviado para anexo da Ordem de Execução." },
        { status: 400 }
      );
    }

    const arrayBuffer = await file.arrayBuffer();
    const uint8 = new Uint8Array(arrayBuffer);
    const buffer = Buffer.from(arrayBuffer);

    const rawName = file.name || `anexo-${Date.now()}`;
    const ext = (path.extname(rawName) || ".png").toLowerCase();
    const cleanBase = path
      .basename(rawName, ext)
      .replace(/[^a-zA-Z0-9_-]/g, "_")
      .slice(0, 48);
    const safeFileName = `${orderNumber}_${Date.now()}_${cleanBase}${ext}`;

    const mime = (file.type || "").toLowerCase();
    const isVideo =
      mime.startsWith("video/") || [".mp4", ".webm", ".mov", ".m4v", ".ogg"].includes(ext);
    const isImage =
      mime.startsWith("image/") || [".jpg", ".jpeg", ".png", ".webp", ".gif", ".svg"].includes(ext);
    const mediaType: "image" | "video" | "document" = isVideo
      ? "video"
      : isImage
      ? "image"
      : "document";

    let fileUrl = "";
    let fileId = `media_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;

    try {
      const storage = getServerStorage();
      await ensureOrderMediaBucket(storage);

      const appwriteFileId = ID.unique();
      const inputFile = InputFile.fromBuffer(uint8, safeFileName);
      const uploaded = await storage.createFile(
        ORDER_MEDIA_BUCKET_ID,
        appwriteFileId,
        inputFile,
        [Permission.read(Role.any())]
      );

      fileId = uploaded.$id;
      fileUrl = `${APPWRITE_CONFIG.endpoint}/storage/buckets/${ORDER_MEDIA_BUCKET_ID}/files/${uploaded.$id}/view?project=${APPWRITE_CONFIG.projectId}`;
    } catch (storageErr: any) {
      console.warn(
        "Aviso ao enviar para Appwrite Storage (usando fallback local):",
        storageErr?.message
      );
    }

    try {
      const uploadsDir = path.join(process.cwd(), "public", "uploads", "orders");
      if (!fs.existsSync(uploadsDir)) {
        fs.mkdirSync(uploadsDir, { recursive: true });
      }
      const localFilePath = path.join(uploadsDir, safeFileName);
      fs.writeFileSync(localFilePath, buffer);
      if (!fileUrl) {
        fileUrl = `/uploads/orders/${safeFileName}`;
      }
    } catch (localErr) {
      console.warn("Aviso ao salvar cópia local do anexo:", localErr);
    }

    if (!fileUrl) {
      return NextResponse.json(
        { ok: false, error: "Não foi possível armazenar o arquivo de mídia." },
        { status: 500 }
      );
    }

    return NextResponse.json({
      ok: true,
      attachment: {
        id: fileId,
        type: mediaType,
        url: fileUrl,
        fileName: rawName,
        mimeType: file.type || (isVideo ? "video/mp4" : "image/png"),
        sizeBytes: file.size || buffer.length,
        caption: caption || rawName,
        createdAt: new Date().toISOString(),
      },
    });
  } catch (error: any) {
    console.error("Erro no upload de mídia da Ordem de Execução:", error);
    return NextResponse.json(
      { ok: false, error: "Falha ao processar upload de mídia: " + (error?.message || "Erro interno") },
      { status: 500 }
    );
  }
}
