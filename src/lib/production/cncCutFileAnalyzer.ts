import crypto from "node:crypto";

export interface CncCutFileBlockSummary {
  id: string;
  frontalCode: string;
  elementId: string;
  elementLabel: string;
  passLabel: string;
  targetZMm: number | null;
  startLine: number;
  endLine: number;
  origLine: number | null;
  rawComment: string;
}

export interface CncCutFileBoundsMm {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  minZ: number;
  maxZ: number;
  spanX: number;
  spanY: number;
}

export interface CncCutFileTelemetry {
  analyzedAt: string;
  sha256: string;
  sha256Short: string;
  sizeBytes: number;
  lineCount: number;
  lineEnding: "CRLF" | "LF" | "BINARY";
  isGcodeProgram: boolean;
  postProcessor: string | null;
  programGuid: string | null;
  modelCodeTag: string | null;
  revisionTag: string | null;
  toolCode: string | null;
  spindleRpm: number | null;
  planeMode: string | null;
  safeZMm: number | null;
  boundsCenterMm: CncCutFileBoundsMm | null;
  boundsWithToolRadiusMm: {
    toolDiameterMm: number;
    minX: number;
    maxX: number;
    minY: number;
    maxY: number;
  } | null;
  nominalPieceMm: {
    widthMm: number;
    heightMm: number;
  } | null;
  hasNegativeXYTravel: boolean;
  maxCutDepthMm: number | null;
  spoilboardOvercutMm: number | null;
  distinctCutZLevelsMm: number[];
  feedsMmMin: number[];
  minFeedMmMin: number | null;
  maxFeedMmMin: number | null;
  totalCutDistanceMeters: number;
  rapidDistanceMeters: number;
  highFeedDistanceMeters: number;
  lowMidFeedDistanceMeters: number;
  straightRunsOver200MmCount: number;
  estimatedMachineMinutes: number;
  markingsCount: number;
  blocksCount: number;
  operationsBlocks: CncCutFileBlockSummary[];
  detectedElementsSummary: string[];
  inferredCabinetHint: string | null;
  inferredMonitorHint: string | null;
  inferredPrinterHint: string | null;
  warnings: string[];
}

const GCODE_EXTENSIONS = new Set([
  "tap",
  "nc",
  "gcode",
  "ngc",
  "cnc",
  "iso",
  "txt",
]);

const DEFAULT_ENDMILL_DIAMETER_MM = 3.175; // Fresa topo 1/8" padrão oficina X-Point (raio 1,5875 mm)
const DEFAULT_MDF_THICKNESS_MM = 15.0;

const WORKSHOP_ELEMENT_LABELS: Record<string, string> = {
  "1": "Rebaixo do monitor",
  "1A": "Rebaixo do monitor (Faixa externa)",
  "1B": "Rebaixo do monitor (Junto à janela)",
  "1C": "Rebaixo do monitor (Faixa intermediária)",
  "1D": "Rebaixo do monitor (Lateral direita)",
  "2A": "Saída na portinha (Rasgo papel)",
  "2B": "Porta da impressora",
  "3A": "Fenda esquerda do suporte",
  "3B": "Fenda direita do suporte",
  "3C": "Furo do suporte (Ø 40 mm)",
  "3D": "Suporte do PinPad",
  "4": "Trava do monitor",
  "4A": "Trava esquerda do monitor",
  "4B": "Trava direita do monitor",
  "5": "Vão do PinPad",
  "6": "Saída na frontal",
  "7": "Janela do monitor",
  "8": "Frontal completa (Perímetro)",
};

function round4(n: number): number {
  return Math.round(n * 10000) / 10000;
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function round1(n: number): number {
  return Math.round(n * 10) / 10;
}

function resolveWorkshopElementLabel(code: string): string {
  const upper = code.toUpperCase();
  if (/^M\d{1,2}$/.test(upper)) {
    return `Marcação ${upper}`;
  }
  return WORKSHOP_ELEMENT_LABELS[upper] || `Operação ${upper}`;
}

function inferHardwareHintsFromName(fileName: string, modelCodeTag: string | null): {
  cabinetHint: string | null;
  monitorHint: string | null;
  printerHint: string | null;
  revisionHint: string | null;
} {
  const blob = `${fileName} ${modelCodeTag || ""}`.toLowerCase();

  let cabinetHint: string | null = null;
  if (/piso/.test(blob)) cabinetHint = "Gabinete de Piso";
  else if (/balc[aã]o/.test(blob)) cabinetHint = "Gabinete de Balcão";
  else if (/parede|frontal/.test(blob)) cabinetHint = "Gabinete de Parede";

  let monitorHint: string | null = null;
  if (/uperfect[_\s-]*24|\bup24\b/.test(blob)) monitorHint = 'UPERFECT 24,5" Touch';
  else if (/grasep[_\s-]*21|\bgr21\b|grasep/.test(blob)) monitorHint = 'Grasep Maximus 21,5" Touch';
  else if (/aytek[_\s-]*27|aitek[_\s-]*27|\bay27\b/.test(blob)) monitorHint = 'Aytek 27"';
  else if (/aitek[_\s-]*sigma|sigma[_\s-]*24|sigma[_\s-]*23/.test(blob)) monitorHint = 'Aitek Sigma 24"';
  else if (/aitek[_\s-]*24|\bai24\b/.test(blob)) monitorHint = 'Aitek 24"';
  else if (/dell[_\s-]*24|p2422/.test(blob)) monitorHint = 'Dell P2422H 24"';
  else if (/kmex|k-mex/.test(blob)) monitorHint = 'K-Mex 21,5"';
  else if (/philips[_\s-]*24/.test(blob)) monitorHint = 'Philips 24"';
  else if (/32[_\s-]*pol|tv[_\s-]*32|xintai/.test(blob)) monitorHint = 'TV 32" + Moldura Xintai';

  let printerHint: string | null = null;
  if (/laranja|vt[_\s-]*8360|8360/.test(blob)) printerHint = "Impr. Laranja (VT-8360)";
  else if (/t20x|tmt20x|tm-t20x/.test(blob)) printerHint = "Epson TM-T20X";
  else if (/t20|tmt20|epson/.test(blob)) printerHint = "Epson TM-T20";
  else if (/elgin|\bi9\b/.test(blob)) printerHint = "Elgin i9";
  else if (/tomate|mdk/.test(blob)) printerHint = "Tomate MDK-082";
  else if (/bematech|4200/.test(blob)) printerHint = "Bematech MP-4200";
  else if (/tectoy|\bq4\b/.test(blob)) printerHint = "Tectoy Q4";
  else if (/sem[_\s-]*imp|liso/.test(blob)) printerHint = "Sem Impressora";

  let revisionHint: string | null = null;
  const revMatch = fileName.match(/\b(R\d{2}|REV\d{1,2})\b/i);
  if (revMatch) {
    revisionHint = revMatch[1].toUpperCase();
  } else if (/corte/i.test(fileName)) {
    revisionHint = "CORTE";
  } else if (/teste/i.test(fileName)) {
    revisionHint = "TESTE";
  } else if (/padr[aã]o/i.test(fileName)) {
    revisionHint = "PADRÃO";
  }

  return { cabinetHint, monitorHint, printerHint, revisionHint };
}

function isLikelyBinaryBuffer(buf: Buffer): boolean {
  const sampleLen = Math.min(buf.length, 2048);
  if (sampleLen === 0) return false;
  let zeroBytes = 0;
  for (let i = 0; i < sampleLen; i++) {
    if (buf[i] === 0) zeroBytes++;
  }
  return zeroBytes > 2;
}

/**
 * Analisa bytes brutos de um arquivo de corte CNC (.tap, .nc, .gcode, .dxf, .pdf, etc.)
 * extraindo hash SHA-256, contagem física exata de linhas, limites X/Y/Z, profundidades,
 * avanços, retas longas (>200 mm), tempo nominal de usinagem e mapa de operações da frontal.
 */
export function analyzeCncCutFileBuffer(
  buffer: Buffer,
  fileName: string
): CncCutFileTelemetry {
  const sha256 = crypto.createHash("sha256").update(buffer).digest("hex");
  const sha256Short = sha256.slice(0, 12);
  const sizeBytes = buffer.length;
  const ext = (fileName.split(".").pop() || "").toLowerCase();
  const nowIso = new Date().toISOString();

  const binary = isLikelyBinaryBuffer(buffer);
  if (binary) {
    const hints = inferHardwareHintsFromName(fileName, null);
    return {
      analyzedAt: nowIso,
      sha256,
      sha256Short,
      sizeBytes,
      lineCount: 0,
      lineEnding: "BINARY",
      isGcodeProgram: false,
      postProcessor: null,
      programGuid: null,
      modelCodeTag: null,
      revisionTag: hints.revisionHint,
      toolCode: null,
      spindleRpm: null,
      planeMode: null,
      safeZMm: null,
      boundsCenterMm: null,
      boundsWithToolRadiusMm: null,
      nominalPieceMm: null,
      hasNegativeXYTravel: false,
      maxCutDepthMm: null,
      spoilboardOvercutMm: null,
      distinctCutZLevelsMm: [],
      feedsMmMin: [],
      minFeedMmMin: null,
      maxFeedMmMin: null,
      totalCutDistanceMeters: 0,
      rapidDistanceMeters: 0,
      highFeedDistanceMeters: 0,
      lowMidFeedDistanceMeters: 0,
      straightRunsOver200MmCount: 0,
      estimatedMachineMinutes: 0,
      markingsCount: 0,
      blocksCount: 0,
      operationsBlocks: [],
      detectedElementsSummary: [],
      inferredCabinetHint: hints.cabinetHint,
      inferredMonitorHint: hints.monitorHint,
      inferredPrinterHint: hints.printerHint,
      warnings: [],
    };
  }

  const rawText = buffer.toString("utf-8");
  const hasCrlf = rawText.includes("\r\n");
  const lineEnding: "CRLF" | "LF" = hasCrlf ? "CRLF" : "LF";
  const normalized = rawText.replace(/\r\n/g, "\n").replace(/\r/g, "\n");
  const withoutTrailingBreak = normalized.endsWith("\n")
    ? normalized.slice(0, -1)
    : normalized;
  const lines = withoutTrailingBreak.length === 0 ? [] : withoutTrailingBreak.split("\n");
  const lineCount = lines.length;

  const sampleHead = lines.slice(0, 60).join("\n");
  const looksLikeGcode =
    GCODE_EXTENSIONS.has(ext) &&
    (/\bG0*0\b|\bG0*1\b|G0[XYZ]|G1[XYZ]/i.test(sampleHead) ||
      /VECTRIC|T\d+M6|S\d+M3/i.test(sampleHead));

  if (!looksLikeGcode) {
    const hints = inferHardwareHintsFromName(fileName, null);
    return {
      analyzedAt: nowIso,
      sha256,
      sha256Short,
      sizeBytes,
      lineCount,
      lineEnding,
      isGcodeProgram: false,
      postProcessor: ext === "dxf" ? "Vetor CAD DXF" : null,
      programGuid: null,
      modelCodeTag: null,
      revisionTag: hints.revisionHint,
      toolCode: null,
      spindleRpm: null,
      planeMode: null,
      safeZMm: null,
      boundsCenterMm: null,
      boundsWithToolRadiusMm: null,
      nominalPieceMm: null,
      hasNegativeXYTravel: false,
      maxCutDepthMm: null,
      spoilboardOvercutMm: null,
      distinctCutZLevelsMm: [],
      feedsMmMin: [],
      minFeedMmMin: null,
      maxFeedMmMin: null,
      totalCutDistanceMeters: 0,
      rapidDistanceMeters: 0,
      highFeedDistanceMeters: 0,
      lowMidFeedDistanceMeters: 0,
      straightRunsOver200MmCount: 0,
      estimatedMachineMinutes: 0,
      markingsCount: 0,
      blocksCount: 0,
      operationsBlocks: [],
      detectedElementsSummary: [],
      inferredCabinetHint: hints.cabinetHint,
      inferredMonitorHint: hints.monitorHint,
      inferredPrinterHint: hints.printerHint,
      warnings: [],
    };
  }

  let postProcessor: string | null = null;
  let programGuid: string | null = null;
  let modelCodeTag: string | null = null;
  let revisionTag: string | null = null;
  let toolCode: string | null = null;
  let spindleRpm: number | null = null;
  let planeMode: string | null = null;
  let safeZMm: number | null = null;

  let motionMode: "G0" | "G1" | "G2" | "G3" = "G0";
  let curX = 0;
  let curY = 0;
  let curZ = 0;
  let curFeed = 1200;

  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;

  const feedsSet = new Set<number>();
  const zCutLevelsMap = new Map<string, { val: number; count: number }>();

  let totalCutMm = 0;
  let totalRapidMm = 0;
  let highFeedCutMm = 0;
  let lowMidFeedCutMm = 0;
  let totalCutMinutes = 0;
  let totalRapidMinutes = 0;

  // Rastreamento de retas colineares contínuas em XY na mesma cota Z (ex: retas > 200 mm)
  let currentRunMm = 0;
  let prevDirX = 0;
  let prevDirY = 0;
  let hasActiveRun = false;
  let straightRunsOver200MmCount = 0;

  const flushStraightRun = () => {
    if (hasActiveRun && currentRunMm > 200.0) {
      straightRunsOver200MmCount++;
    }
    currentRunMm = 0;
    hasActiveRun = false;
    prevDirX = 0;
    prevDirY = 0;
  };

  const operationsBlocks: CncCutFileBlockSummary[] = [];
  let activeBlock: CncCutFileBlockSummary | null = null;

  // Ex: (UP24 R01 F01 2A P1 Z-8.25 ORIG L829) ou (GR21 R01 F01 M01 P1 Z-2 ORIG L9)
  const structuredCommentRe =
    /^\(\s*([A-Z0-9_-]{2,12})\s+(R\d{2}|CORTE|TESTE|PADRAO)\s+(F\d{2})\s+([A-Z0-9]{1,4})\s+(P1|P2|P3|PREP|[A-Z0-9]{2,6})\s+Z(-?\d+(?:\.\d+)?)(?:\s+ORIG\s+L(\d+))?.*\)$/i;

  const wordTokenRe = /([A-Z])([+-]?\d+(?:\.\d+)?)/gi;

  for (let i = 0; i < lines.length; i++) {
    const lineNum = i + 1;
    const rawLine = lines[i].trim();
    if (!rawLine) continue;

    if (rawLine.startsWith("(") && rawLine.endsWith(")")) {
      const inner = rawLine.slice(1, -1).trim();
      if (/VECTRIC/i.test(inner) && !postProcessor) {
        postProcessor = inner;
        continue;
      }
      if (/^[0-9A-F]{24,40}$/i.test(inner) && !programGuid) {
        programGuid = inner;
        continue;
      }

      const m = rawLine.match(structuredCommentRe);
      if (m) {
        if (activeBlock) {
          activeBlock.endLine = lineNum - 1;
          operationsBlocks.push(activeBlock);
        }
        const mCode = m[1].toUpperCase();
        const revCode = m[2].toUpperCase();
        const fCode = m[3].toUpperCase();
        const elId = m[4].toUpperCase();
        const rawPass = m[5].toUpperCase();
        const zTarget = Number(m[6]);
        const origL = m[7] ? Number(m[7]) : null;

        if (!modelCodeTag) modelCodeTag = mCode;
        if (!revisionTag) revisionTag = revCode;

        const passLabel =
          rawPass === "P1"
            ? "1ª"
            : rawPass === "P2"
            ? "2ª"
            : rawPass === "PREP"
            ? "Preparo"
            : rawPass;

        activeBlock = {
          id: `${fCode}_${elId}_${rawPass}_${lineNum}`,
          frontalCode: fCode,
          elementId: elId,
          elementLabel: resolveWorkshopElementLabel(elId),
          passLabel,
          targetZMm: Number.isFinite(zTarget) ? zTarget : null,
          startLine: lineNum,
          endLine: lineCount,
          origLine: origL,
          rawComment: inner,
        };
      }
      continue;
    }

    // Remove comentários inline eventuais antes de tokenizar palavras G-code
    const codePart = rawLine.includes("(")
      ? rawLine.replace(/\([^)]*\)/g, "").trim()
      : rawLine.split(";")[0].trim();
    if (!codePart) continue;

    let nextX = curX;
    let nextY = curY;
    let nextZ = curZ;
    let hasAxisWord = false;
    let lineMotion: "G0" | "G1" | "G2" | "G3" | null = null;

    wordTokenRe.lastIndex = 0;
    let match: RegExpExecArray | null;
    while ((match = wordTokenRe.exec(codePart)) !== null) {
      const letter = match[1].toUpperCase();
      const val = Number(match[2]);
      if (!Number.isFinite(val)) continue;

      if (letter === "G") {
        const gInt = Math.round(val);
        if (gInt === 0) lineMotion = "G0";
        else if (gInt === 1) lineMotion = "G1";
        else if (gInt === 2) lineMotion = "G2";
        else if (gInt === 3) lineMotion = "G3";
        else if (gInt === 17 || gInt === 18 || gInt === 19) {
          if (!planeMode) planeMode = `G${gInt}`;
        }
      } else if (letter === "X") {
        nextX = val;
        hasAxisWord = true;
      } else if (letter === "Y") {
        nextY = val;
        hasAxisWord = true;
      } else if (letter === "Z") {
        nextZ = val;
        hasAxisWord = true;
      } else if (letter === "F" && val > 0) {
        curFeed = val;
        feedsSet.add(Math.round(val * 10) / 10);
      } else if (letter === "S" && val > 0 && !spindleRpm) {
        spindleRpm = Math.round(val);
      } else if (letter === "T" && !toolCode) {
        toolCode = `T${Math.round(val)}`;
      }
    }

    if (lineMotion) {
      motionMode = lineMotion;
    }

    if (!hasAxisWord) continue;

    const dx = nextX - curX;
    const dy = nextY - curY;
    const dz = nextZ - curZ;
    const distXY = Math.hypot(dx, dy);
    const dist3D = Math.hypot(distXY, dz);

    if (motionMode === "G0") {
      flushStraightRun();
      totalRapidMm += dist3D;
      totalRapidMinutes += dist3D / 6000; // estimativa rápida G0 ~6.000 mm/min
      if (nextZ > 0 && (safeZMm === null || nextZ > safeZMm)) {
        safeZMm = round2(nextZ);
      }
      if (nextZ > maxZ) maxZ = nextZ;
    } else {
      // Movimento de usinagem (G1 / G2 / G3)
      if (curZ <= 0.05 || nextZ <= 0.05) {
        if (curX < minX) minX = curX;
        if (curX > maxX) maxX = curX;
        if (nextX < minX) minX = nextX;
        if (nextX > maxX) maxX = nextX;

        if (curY < minY) minY = curY;
        if (curY > maxY) maxY = curY;
        if (nextY < minY) minY = nextY;
        if (nextY > maxY) maxY = nextY;
      }
      if (nextZ < minZ) minZ = nextZ;
      if (nextZ > maxZ) maxZ = nextZ;

      const isLevelXYMove = Math.abs(dz) < 1e-5 && distXY > 1e-5;
      if (isLevelXYMove && nextZ < -0.1) {
        const zKey = (Math.round(nextZ * 100) / 100).toFixed(2);
        const prevZStat = zCutLevelsMap.get(zKey);
        if (prevZStat) {
          prevZStat.count += 1;
        } else {
          zCutLevelsMap.set(zKey, { val: Math.round(nextZ * 100) / 100, count: 1 });
        }
      }

      // Contabiliza distâncias em nível (excluindo mergulhos/rampas em Z conforme convenção da oficina) e tempo total
      totalCutMinutes += dist3D / Math.max(100, curFeed);

      if (motionMode === "G1" && isLevelXYMove && nextZ < -0.5) {
        totalCutMm += distXY;
        if (curFeed >= 2000) highFeedCutMm += distXY;
        else lowMidFeedCutMm += distXY;

        const ux = dx / distXY;
        const uy = dy / distXY;
        if (hasActiveRun && ux * prevDirX + uy * prevDirY > 0.99985) {
          currentRunMm += distXY;
        } else {
          flushStraightRun();
          hasActiveRun = true;
          currentRunMm = distXY;
          prevDirX = ux;
          prevDirY = uy;
        }
      } else {
        flushStraightRun();
        if (isLevelXYMove && nextZ < -0.5) {
          totalCutMm += distXY;
          if (curFeed >= 2000) highFeedCutMm += distXY;
          else lowMidFeedCutMm += distXY;
        }
      }
    }

    curX = nextX;
    curY = nextY;
    curZ = nextZ;
  }

  flushStraightRun();

  if (activeBlock) {
    // Fecha último bloco antes do encerramento G0/M30 final
    let endL = lineCount;
    for (let k = lines.length - 1; k >= Math.max(0, lines.length - 8); k--) {
      const t = lines[k].trim();
      if (/^(M30|G0X0|G0Z6)/i.test(t)) {
        endL = k;
      }
    }
    activeBlock.endLine = Math.max(activeBlock.startLine, endL);
    operationsBlocks.push(activeBlock);
  }

  const hasValidBounds =
    Number.isFinite(minX) &&
    Number.isFinite(maxX) &&
    Number.isFinite(minY) &&
    Number.isFinite(maxY);

  const boundsCenterMm: CncCutFileBoundsMm | null = hasValidBounds
    ? {
        minX: round4(minX),
        maxX: round4(maxX),
        minY: round4(minY),
        maxY: round4(maxY),
        minZ: Number.isFinite(minZ) ? round2(minZ) : 0,
        maxZ: Number.isFinite(maxZ) ? round2(maxZ) : 0,
        spanX: round2(maxX - minX),
        spanY: round2(maxY - minY),
      }
    : null;

  const toolRadius = DEFAULT_ENDMILL_DIAMETER_MM / 2; // 1.5875 mm
  const boundsWithToolRadiusMm = boundsCenterMm
    ? {
        toolDiameterMm: DEFAULT_ENDMILL_DIAMETER_MM,
        minX: round4(boundsCenterMm.minX - toolRadius),
        maxX: round4(boundsCenterMm.maxX + toolRadius),
        minY: round4(boundsCenterMm.minY - toolRadius),
        maxY: round4(boundsCenterMm.maxY + toolRadius),
      }
    : null;

  // Quando o contorno externo já é compensado pelo raio da fresa (ex: X -1.89 a 433.59 -> peça ~430 x 890 mm)
  const nominalPieceMm = boundsCenterMm
    ? {
        widthMm: Math.max(
          1,
          Math.round(
            boundsCenterMm.minX < -0.5
              ? boundsCenterMm.spanX - DEFAULT_ENDMILL_DIAMETER_MM
              : boundsCenterMm.spanX
          )
        ),
        heightMm: Math.max(
          1,
          Math.round(
            boundsCenterMm.minY < -0.5
              ? boundsCenterMm.spanY - DEFAULT_ENDMILL_DIAMETER_MM
              : boundsCenterMm.spanY
          )
        ),
      }
    : null;

  const hasNegativeXYTravel = Boolean(
    boundsCenterMm && (boundsCenterMm.minX < -0.05 || boundsCenterMm.minY < -0.05)
  );

  const maxCutDepthMm =
    Number.isFinite(minZ) && minZ < 0 ? round2(minZ) : null;

  const spoilboardOvercutMm =
    maxCutDepthMm !== null && Math.abs(maxCutDepthMm) > DEFAULT_MDF_THICKNESS_MM
      ? round2(Math.abs(maxCutDepthMm) - DEFAULT_MDF_THICKNESS_MM)
      : null;

  const distinctCutZLevelsMm = Array.from(zCutLevelsMap.values())
    .filter((z) => z.count >= 4)
    .sort((a, b) => b.val - a.val)
    .map((z) => z.val);

  const feedsMmMin = Array.from(feedsSet).sort((a, b) => a - b);
  const minFeedMmMin = feedsMmMin.length > 0 ? feedsMmMin[0] : null;
  const maxFeedMmMin = feedsMmMin.length > 0 ? feedsMmMin[feedsMmMin.length - 1] : null;

  const markingsCount = operationsBlocks.filter((b) =>
    /^M\d{1,2}$/i.test(b.elementId)
  ).length;

  const uniqueElements = new Map<string, string>();
  for (const blk of operationsBlocks) {
    if (/^M\d{1,2}$/i.test(blk.elementId)) continue;
    const baseCode = blk.elementId.replace(/^1[A-D]$/i, "1");
    if (!uniqueElements.has(baseCode)) {
      uniqueElements.set(baseCode, resolveWorkshopElementLabel(baseCode));
    }
  }
  const detectedElementsSummary = [
    ...(markingsCount > 0 ? [`${markingsCount} Marcações (Z -2 mm)`] : []),
    ...Array.from(uniqueElements.entries()).map(([code, lbl]) => `${code} • ${lbl}`),
  ];

  const hints = inferHardwareHintsFromName(fileName, modelCodeTag);
  if (!revisionTag && hints.revisionHint) {
    revisionTag = hints.revisionHint;
  }

  const warnings: string[] = [];
  if (hasNegativeXYTravel && boundsCenterMm) {
    warnings.push(
      `Curso negativo em X/Y (X ${boundsCenterMm.minX.toFixed(2)} mm / Y ${boundsCenterMm.minY.toFixed(
        2
      )} mm): confira área livre de fixadores e pinça.`
    );
  }
  if (spoilboardOvercutMm && maxCutDepthMm !== null) {
    warnings.push(
      `Profundidade Z ${maxCutDepthMm.toFixed(2)} mm alcança ${spoilboardOvercutMm.toFixed(
        2
      )} mm da base de sacrifício (p/ MDF 15 mm com Z zero no topo).`
    );
  }
  if (operationsBlocks.some((b) => b.elementId === "2A" || b.elementId === "6")) {
    warnings.push(
      "Contém rasgos oblongos de saída de papel (2A / 6): conferir retenção dos miolos internos."
    );
  }

  return {
    analyzedAt: nowIso,
    sha256,
    sha256Short,
    sizeBytes,
    lineCount,
    lineEnding,
    isGcodeProgram: true,
    postProcessor: postProcessor || "G-Code CNC (TAP/Mach3)",
    programGuid,
    modelCodeTag,
    revisionTag,
    toolCode,
    spindleRpm,
    planeMode,
    safeZMm,
    boundsCenterMm,
    boundsWithToolRadiusMm,
    nominalPieceMm,
    hasNegativeXYTravel,
    maxCutDepthMm,
    spoilboardOvercutMm,
    distinctCutZLevelsMm,
    feedsMmMin,
    minFeedMmMin,
    maxFeedMmMin,
    totalCutDistanceMeters: round2(totalCutMm / 1000),
    rapidDistanceMeters: round2(totalRapidMm / 1000),
    highFeedDistanceMeters: round2(highFeedCutMm / 1000),
    lowMidFeedDistanceMeters: round2(lowMidFeedCutMm / 1000),
    straightRunsOver200MmCount,
    estimatedMachineMinutes: Math.max(1, round1(totalCutMinutes + totalRapidMinutes)),
    markingsCount,
    blocksCount: operationsBlocks.length,
    operationsBlocks,
    detectedElementsSummary,
    inferredCabinetHint: hints.cabinetHint,
    inferredMonitorHint: hints.monitorHint,
    inferredPrinterHint: hints.printerHint,
    warnings,
  };
}
