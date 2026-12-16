import fs from "fs";
import path from "path";
import { NextResponse } from "next/server";
import { Client, Storage, ID, Permission, Role } from "node-appwrite";
import { InputFile } from "node-appwrite/file";
import { APPWRITE_CONFIG } from "@/lib/appwrite/config";
import { analyzeCncCutFileBuffer } from "@/lib/production/cncCutFileAnalyzer";

export const ORDER_MEDIA_BUCKET_ID = "order_execution_media";
export const CNC_CUT_FILES_BUCKET_ID = "cnc_cut_files";

const CUT_FILE_EXTENSIONS = new Set([
  ".dxf",
  ".dwg",
  ".nc",
  ".tap",
  ".gcode",
  ".ngc",
  ".cnc",
  ".iso",
  ".crv",
  ".crv3d",
  ".art",
  ".skp",
  ".stl",
  ".obj",
  ".cdr",
  ".ai",
  ".eps",
  ".svg",
  ".pdf",
  ".zip",
  ".rar",
  ".7z",
  ".txt",
]);

export function getOrderMediaServerStorage(): Storage {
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

async function ensureOrderMediaBucket(storage: Storage, isCutFileBucket: boolean) {
  const bucketId = isCutFileBucket ? CNC_CUT_FILES_BUCKET_ID : ORDER_MEDIA_BUCKET_ID;
  const bucketName = isCutFileBucket
    ? "Arquivos de Corte CNC e Projetos (DXF, NC, CRV, PDF, ZIP)"
    : "Anexos e Mídias da Ordem de Execução (Fotos e Vídeos)";

  try {
    const existing = await storage.getBucket(bucketId);
    if (
      isCutFileBucket &&
      Array.isArray(existing.allowedFileExtensions) &&
      existing.allowedFileExtensions.length > 0
    ) {
      await storage.updateBucket(
        bucketId,
        bucketName,
        [Permission.read(Role.any())],
        false,
        true,
        100 * 1024 * 1024,
        []
      );
    }
  } catch {
    await storage.createBucket(
      bucketId,
      bucketName,
      [Permission.read(Role.any())],
      false,
      true,
      isCutFileBucket ? 100 * 1024 * 1024 : 50 * 1024 * 1024,
      isCutFileBucket
        ? []
        : ["jpg", "jpeg", "png", "webp", "gif", "svg", "mp4", "webm", "mov", "m4v", "ogg", "pdf"]
    );
  }
}

/**
 * Executa upload persistente de foto/vídeo técnico OU arquivo de corte CNC (.dxf, .nc, .crv, .pdf, etc.)
 * para o bucket Appwrite + fallback local com URL de download direto.
 */
export async function handleOrderExecutionMediaUpload(
  req: Request,
  options?: { actorName?: string }
) {
  try {
    const formData = await req.formData();
    const file = formData.get("file") as File | null;
    const caption = String(formData.get("caption") || "").trim();
    const requestedCategory = String(formData.get("fileCategory") || "").trim().toLowerCase();
    const uploadedBy = String(
      formData.get("operatorName") || options?.actorName || "Marcenaria CNC"
    ).trim();
    const orderNumber = String(formData.get("orderNumber") || "ORDER").replace(
      /[^a-zA-Z0-9_-]/g,
      ""
    );
    const orderIdMeta = String(formData.get("orderId") || "").trim();
    const customerNameMeta = String(formData.get("customerName") || "").trim();
    const cabinetNameMeta = String(formData.get("cabinetName") || "").trim();
    const colorNameMeta = String(formData.get("colorName") || "").trim();
    const monitorNameMeta = String(formData.get("monitorName") || "").trim();
    const printerNameMeta = String(formData.get("printerName") || "").trim();
    const technicalNotesMeta = String(formData.get("technicalNotes") || "").trim();

    if (!file || typeof file.arrayBuffer !== "function") {
      return NextResponse.json(
        { ok: false, error: "Nenhum arquivo válido enviado para o card." },
        { status: 400 }
      );
    }

    const arrayBuffer = await file.arrayBuffer();
    const uint8 = new Uint8Array(arrayBuffer);
    const buffer = Buffer.from(arrayBuffer);

    const rawName = file.name || `anexo-${Date.now()}`;
    const ext = (path.extname(rawName) || ".bin").toLowerCase();
    const cleanBase = path
      .basename(rawName, ext)
      .replace(/[^a-zA-Z0-9_-]/g, "_")
      .slice(0, 48);
    const safeFileName = `${orderNumber}_${Date.now()}_${cleanBase}${ext}`;

    const mime = (file.type || "").toLowerCase();
    const isVideo =
      mime.startsWith("video/") || [".mp4", ".webm", ".mov", ".m4v", ".ogg"].includes(ext);
    const isImage =
      mime.startsWith("image/") || [".jpg", ".jpeg", ".png", ".webp", ".gif"].includes(ext);
    const isCutFile =
      requestedCategory === "cut_file" ||
      (!isVideo && !isImage) ||
      CUT_FILE_EXTENSIONS.has(ext);

    const targetBucketId = isCutFile ? CNC_CUT_FILES_BUCKET_ID : ORDER_MEDIA_BUCKET_ID;
    const mediaType: "image" | "video" | "cut_file" | "document" = isCutFile
      ? "cut_file"
      : isVideo
      ? "video"
      : isImage
      ? "image"
      : "document";

    let fileUrl = "";
    let fileId = `media_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    let storageBucketUsed = "";

    try {
      const storage = getOrderMediaServerStorage();
      await ensureOrderMediaBucket(storage, isCutFile);

      const appwriteFileId = ID.unique();
      const inputFile = InputFile.fromBuffer(uint8, safeFileName);
      const uploaded = await storage.createFile(
        targetBucketId,
        appwriteFileId,
        inputFile,
        [Permission.read(Role.any())]
      );

      fileId = uploaded.$id;
      storageBucketUsed = targetBucketId;
      fileUrl = `${APPWRITE_CONFIG.endpoint}/storage/buckets/${targetBucketId}/files/${uploaded.$id}/view?project=${APPWRITE_CONFIG.projectId}`;
    } catch (storageErr: any) {
      console.warn(
        "Aviso ao enviar para Appwrite Storage (usando fallback local):",
        storageErr?.message
      );
    }

    const subFolder = isCutFile ? "cut-files" : "orders";
    try {
      const uploadsDir = path.join(process.cwd(), "public", "uploads", subFolder);
      if (!fs.existsSync(uploadsDir)) {
        fs.mkdirSync(uploadsDir, { recursive: true });
      }
      const localFilePath = path.join(uploadsDir, safeFileName);
      fs.writeFileSync(localFilePath, buffer);
      if (!fileUrl) {
        fileUrl = `/uploads/${subFolder}/${safeFileName}`;
      }
    } catch (localErr) {
      console.warn("Aviso ao salvar cópia local do anexo:", localErr);
    }

    if (!fileUrl) {
      return NextResponse.json(
        { ok: false, error: "Não foi possível armazenar o arquivo enviado." },
        { status: 500 }
      );
    }

    const downloadParams = new URLSearchParams();
    if (storageBucketUsed) downloadParams.set("bucket", storageBucketUsed);
    downloadParams.set("fileId", fileId);
    downloadParams.set("name", rawName);
    downloadParams.set("local", `${subFolder}/${safeFileName}`);
    const downloadUrl = `/api/production/cut-files/download?${downloadParams.toString()}`;

    const cncTelemetry = isCutFile ? analyzeCncCutFileBuffer(buffer, rawName) : null;

    const attachmentObj: Record<string, any> = {
      id: fileId,
      type: mediaType,
      category: isCutFile ? "cut_file" : "bench_media",
      extension: ext.replace(".", "").toUpperCase() || "ARQ",
      bucketId: storageBucketUsed || undefined,
      storageFileId: storageBucketUsed ? fileId : undefined,
      localFileName: `${subFolder}/${safeFileName}`,
      url: fileUrl,
      downloadUrl,
      fileName: rawName,
      mimeType: file.type || "application/octet-stream",
      sizeBytes: file.size || buffer.length,
      ...(cncTelemetry
        ? {
            sha256: cncTelemetry.sha256,
            telemetry: {
              ...cncTelemetry,
              operationsBlocks: cncTelemetry.operationsBlocks.slice(0, 64),
            },
          }
        : {}),
      caption: caption || rawName,
      uploadedBy,
      createdAt: new Date().toISOString(),
    };

    let libraryItem = null;
    if (isCutFile) {
      try {
        const { upsertCutFileIntoLibrary } = await import(
          "@/lib/production/cutFileLibraryServer"
        );
        libraryItem = await upsertCutFileIntoLibrary({
          attachment: attachmentObj,
          telemetry: cncTelemetry,
          orderId: orderIdMeta || undefined,
          orderNumber: orderNumber !== "ORDER" ? orderNumber : undefined,
          rawCustomerName: customerNameMeta || undefined,
          cabinetName: cabinetNameMeta || undefined,
          colorName: colorNameMeta || undefined,
          monitorName: monitorNameMeta || undefined,
          printerName: printerNameMeta || undefined,
          technicalNotes: technicalNotesMeta || undefined,
          actor: uploadedBy,
        });
        if (libraryItem?.id) {
          attachmentObj.libraryItemId = libraryItem.id;
        }
      } catch (libErr: any) {
        console.warn("[CUT_FILE_LIBRARY] Aviso ao indexar upload:", libErr?.message || libErr);
      }
    }

    return NextResponse.json({
      ok: true,
      attachment: attachmentObj,
      ...(libraryItem ? { libraryItem } : {}),
    });
  } catch (error: any) {
    console.error("Erro no upload de arquivo/mídia da Ordem de Execução:", error);
    return NextResponse.json(
      { ok: false, error: "Falha ao processar upload: " + (error?.message || "Erro interno") },
      { status: 500 }
    );
  }
}
