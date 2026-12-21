import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { siteConfig } from "../src/config/site";
import {
  STUDIO_CABINET_IMAGES,
  resolveCabinetImageUrl,
  resolveLocalCabinetFallbackImageUrl,
  extractProductionCardSummary,
} from "../src/lib/production/cabinetVisuals";

const ROOT_DIR = path.resolve(__dirname, "..");
const STUDIO_DIR = path.join(ROOT_DIR, "public", "images", "totems", "studio");

const EXPECTED_STUDIO_FILES = [
  "wall-white.webp",
  "wall-black.webp",
  "wall-black-white.webp",
  "countertop-white.webp",
  "countertop-black.webp",
  "countertop-black-white.webp",
  "floor-white.webp",
  "floor-black.webp",
  "floor-black-white.webp",
  "floor-led.webp",
  "cabinet-wood.webp",
] as const;

async function main() {
  console.log("🧪 [v4.1.6] Validando Modo TV padrão, calibragem de legibilidade (~4 cards/lista) e 11 renders de estúdio...");

  // 1. Versionamento 4.1.6 (regra estrita de dígitos únicos 0-9)
  const pkgJson = JSON.parse(fs.readFileSync(path.join(ROOT_DIR, "package.json"), "utf8"));
  const swSource = fs.readFileSync(path.join(ROOT_DIR, "public", "sw.js"), "utf8");

  assert.equal(pkgJson.version, "4.1.6", "package.json deve estar na versão 4.1.6");
  assert.equal(siteConfig.version, "4.1.6", "siteConfig.version deve estar na versão 4.1.6");
  assert.match(
    swSource,
    /CACHE_NAME\s*=\s*"totem-pro-pwa-v4\.1\.6"/,
    "public/sw.js deve usar CACHE_NAME totem-pro-pwa-v4.1.6"
  );
  for (const part of String(pkgJson.version).split(".")) {
    assert.match(part, /^[0-9]$/, `Componente de versão '${part}' deve ter dígito único (0-9)`);
  }

  // 2. Todos os 11 arquivos WebP de estúdio existem em public/images/totems/studio/, com header RIFF/WEBP válido e < 200KB
  assert.equal(
    Object.values(STUDIO_CABINET_IMAGES).length,
    11,
    "STUDIO_CABINET_IMAGES deve expor exatamente 11 renders homologados"
  );

  for (const fileName of EXPECTED_STUDIO_FILES) {
    const absPath = path.join(STUDIO_DIR, fileName);
    assert.ok(fs.existsSync(absPath), `Render de estúdio ausente: ${absPath}`);
    const stat = fs.statSync(absPath);
    assert.ok(stat.size > 1024, `Render de estúdio vazio/corrompido: ${fileName} (${stat.size}B)`);
    assert.ok(
      stat.size < 200 * 1024,
      `Render de estúdio acima do limite de 200KB: ${fileName} (${stat.size}B)`
    );

    const header = fs.readFileSync(absPath).subarray(0, 12);
    assert.equal(header.subarray(0, 4).toString("ascii"), "RIFF", `${fileName} deve ter header RIFF`);
    assert.equal(header.subarray(8, 12).toString("ascii"), "WEBP", `${fileName} deve ter formato WEBP`);
  }

  // 3. Matriz completa Modelo × Cor em resolveLocalCabinetFallbackImageUrl e resolveCabinetImageUrl
  const legacyRestaurantCatalog = [
    {
      name: "Gabinete de Parede",
      main_image: "/images/totems/totem-parede-preto.png",
      images: ["/images/totems/totem-parede-branco.png", "/images/totems/totem-parede-preto.png"],
    },
    {
      name: "Totem de Balcão",
      main_image: "/images/totems/totem-balcao-branco.png",
      images: ["/images/totems/totem-balcao-branco.png", "/images/totems/totem-balcao-preto.png"],
    },
    {
      name: "Totem de Piso (Pedestal)",
      main_image: "/images/totems/totem-piso-preto.png",
      images: ["/images/totems/totem-piso-branco.png", "/images/totems/totem-piso-preto.png"],
    },
  ];

  const matrixCases: Array<{
    cabinet: string;
    color: string;
    expected: string;
  }> = [
    // Parede
    { cabinet: "Gabinete de Parede", color: "Branco TX (MaDeFibra BP)", expected: "/images/totems/studio/wall-white.webp" },
    { cabinet: "Gabinete de Parede", color: "Preto Fosco TX", expected: "/images/totems/studio/wall-black.webp" },
    { cabinet: "Gabinete de Parede", color: "Black & White (MaDeFibra BP)", expected: "/images/totems/studio/wall-black-white.webp" },
    { cabinet: "Totem Suspenso Mural", color: "Bicolor Preto e Branco", expected: "/images/totems/studio/wall-black-white.webp" },

    // Balcão / Mesa
    { cabinet: "Totem de Balcão", color: "Branco Neve", expected: "/images/totems/studio/countertop-white.webp" },
    { cabinet: "Gabinete de Mesa / Bancada", color: "Preto TX", expected: "/images/totems/studio/countertop-black.webp" },
    { cabinet: "Totem de Balcão / Mesa", color: "Black & White", expected: "/images/totems/studio/countertop-black-white.webp" },

    // Piso / Pedestal
    { cabinet: "Totem de Piso (Pedestal)", color: "Branco TX", expected: "/images/totems/studio/floor-white.webp" },
    { cabinet: "Totem de Piso", color: "Preto Grafite", expected: "/images/totems/studio/floor-black.webp" },
    { cabinet: "Gabinete de Piso", color: "Block White", expected: "/images/totems/studio/floor-black-white.webp" },

    // LED & Madeira / Amadeirado
    { cabinet: "Totem de Piso com Iluminação LED", color: "Preto Fosco", expected: "/images/totems/studio/floor-led.webp" },
    { cabinet: "Totem LED Perimetral", color: "Branco TX", expected: "/images/totems/studio/floor-led.webp" },
    { cabinet: "Totem de Piso (Pedestal)", color: "MDF Amadeirado Freijó", expected: "/images/totems/studio/cabinet-wood.webp" },
    { cabinet: "Gabinete de Parede", color: "Madeira Carvalho", expected: "/images/totems/studio/cabinet-wood.webp" },
  ];

  for (const tc of matrixCases) {
    const fallbackUrl = resolveLocalCabinetFallbackImageUrl(tc.cabinet, tc.color);
    assert.equal(
      fallbackUrl,
      tc.expected,
      `resolveLocalCabinetFallbackImageUrl('${tc.cabinet}', '${tc.color}') deveria retornar '${tc.expected}', mas retornou '${fallbackUrl}'`
    );
    assert.ok(fallbackUrl.startsWith("/images/totems/studio/"));

    const resolvedUrl = resolveCabinetImageUrl(
      { cabinet_name: tc.cabinet, color_name: tc.color },
      {
        cabinetModelName: tc.cabinet,
        colorName: tc.color,
        dimensionsMm: {
          images: [
            "/images/totems/totem-piso-preto.png",
            "/images/totems/totem-parede-branco.png",
          ],
        },
      },
      legacyRestaurantCatalog
    );
    assert.equal(
      resolvedUrl,
      tc.expected,
      `resolveCabinetImageUrl('${tc.cabinet}', '${tc.color}') deveria ignorar fotos legadas de restaurante e retornar '${tc.expected}', mas retornou '${resolvedUrl}'`
    );

    const cardSummary = extractProductionCardSummary({
      $id: "ord_v415_studio_check",
      order_number: "TOT-2026-V415",
      customer_name: "Cliente Studio Check",
      items: [{ cabinet_name: tc.cabinet, color_name: tc.color, quantity: 1 }],
      delivery_address: {
        executionOrder: {
          odooTagNames: ["20/04.", "Preto", "Correio - Sedex"],
        },
      },
    });
    assert.equal(cardSummary.primaryImageUrl, tc.expected);
    assert.equal(cardSummary.itemsSummary[0]?.imageUrl, tc.expected);
    assert.deepEqual(cardSummary.odooTags, ["20/04.", "Preto", "Correio - Sedex"]);
  }

  // 4. Invariantes estruturais do Modo TV ativo por padrão e Card Compacto de Alta Densidade
  const boardSource = fs.readFileSync(
    path.join(ROOT_DIR, "src", "components", "production", "ProductionKanbanBoard.tsx"),
    "utf8"
  );
  assert.match(
    boardSource,
    /const\s*\[tvMode,\s*setTvMode\]\s*=\s*useState\(true\)/,
    "ProductionKanbanBoard deve iniciar com Modo TV ativo por padrão (tvMode = true)"
  );
  assert.ok(
    boardSource.includes("kanban-tv-root"),
    "ProductionKanbanBoard deve aplicar classe kanban-tv-root para suporte limpo a Dark/Light no Modo TV"
  );
  assert.ok(
    boardSource.includes('"space-y-2"'),
    "ProductionKanbanBoard deve usar espaçamento vertical limpo space-y-2 nas listas compactas"
  );

  const cardSource = fs.readFileSync(
    path.join(ROOT_DIR, "src", "components", "production", "ProductionKanbanCard.tsx"),
    "utf8"
  );
  const compactBlockMatch =
    cardSource.split("if (compactMode)")[1]?.split(/\r?\n  return \(\r?\n/)[0] || "";
  assert.ok(
    compactBlockMatch.length > 500,
    "Bloco if (compactMode) deve existir em ProductionKanbanCard.tsx"
  );
  assert.ok(
    cardSource.includes("kanban-compact-card"),
    "ProductionKanbanCard deve marcar o card compacto com .kanban-compact-card"
  );
  assert.match(
    cardSource,
    /kanban-compact-card[^\n]*overflow-hidden/,
    "ProductionKanbanCard deve usar overflow-hidden em .kanban-compact-card para impedir overflow lateral de badges"
  );
  assert.ok(
    compactBlockMatch.includes("w-12 h-12"),
    "ProductionKanbanCard deve renderizar miniatura de estúdio 48x48 (w-12 h-12) no modo Resumido calibrado"
  );
  assert.ok(
    compactBlockMatch.includes("text-[13.5px]"),
    "ProductionKanbanCard deve renderizar título do cliente em text-[13.5px] no modo Resumido"
  );
  assert.ok(
    compactBlockMatch.includes("text-[11.5px]"),
    "ProductionKanbanCard deve renderizar specs de hardware (Monitor/Impressora) em text-[11.5px] no modo Resumido"
  );
  const odooTagsCompactSlice = compactBlockMatch.split("summary.odooTags.map")[1]?.slice(0, 400) || "";
  assert.ok(
    odooTagsCompactSlice.includes("text-[10.5px]"),
    "ProductionKanbanCard deve renderizar etiquetas Odoo em text-[10.5px] no modo Resumido"
  );
  assert.equal(
    odooTagsCompactSlice.includes("text-[8px]"),
    false,
    "ProductionKanbanCard não deve usar micro-tags text-[8px] nas etiquetas Odoo do modo Resumido"
  );
  assert.equal(
    compactBlockMatch.includes("rounded-[3px]"),
    false,
    "ProductionKanbanCard não deve usar micro-pílulas rounded-[3px] ilegíveis no modo Resumido"
  );
  assert.ok(
    cardSource.includes("summary.odooTags.map"),
    "ProductionKanbanCard deve preservar 100% das etiquetas sincronizadas do Odoo"
  );

  // 5. Proteção cssnano-simple e safe-area window-controls-overlay em globals.css
  const globalsCss = fs.readFileSync(
    path.join(ROOT_DIR, "src", "app", "globals.css"),
    "utf8"
  );
  assert.equal(
    /\[class\*="[^"]*\s+"\]/.test(globalsCss),
    false,
    "globals.css não pode conter espaços finais dentro de seletores [class*=\"...\"] (quebra cssnano-simple no next build)"
  );
  assert.ok(
    globalsCss.includes("window-controls-overlay"),
    "globals.css deve proteger .kanban-tv-root > .admin-pwa-header contra sobreposição da barra de janela PWA Windows (window-controls-overlay)"
  );

  console.log("✅ [PASS] validate-v415-tv-studio-compact (v4.1.6): 11/11 renders de estúdio, matriz Modelo×Cor, Modo TV padrão e calibragem de legibilidade (~4 cards/lista) 100% validados!");
}

main().catch((err) => {
  console.error("❌ Falha em validate-v415-tv-studio-compact:", err);
  process.exit(1);
});
