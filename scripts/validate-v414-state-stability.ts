import assert from "node:assert/strict";
import {
  PRODUCTION_STAGE_COLUMNS,
  resolveOrderProductionStage,
} from "../src/lib/production/productionStages";
import {
  loadProductionUserPreferences,
  saveProductionUserPreferences,
} from "../src/lib/production/productionConfig";
import { sanitizeOrderForProduction } from "../src/lib/production/sanitizeOrderForProduction";

async function main() {
  // 1. Card com status legado divergente (ex: status "in_production" mas movido para "pre_production_paulo" ou "design")
  // NUNCA pode ser puxado de volta para "in_production" por causa de linkedOrderStatus
  const movedBackCard = {
    $id: "ord_asia_test",
    order_number: "TOT-2026-RL011",
    status: "in_production",
    customer_name: "ASIA EXPRESS ALIMENTICIO",
    items: [{ cabinet_name: "Gabinete de Parede", color_name: "Preto", quantity: 1 }],
    delivery_address: {
      executionOrder: {
        productionStage: "pre_production_paulo",
        sortOrder: 3,
      },
    },
  };

  assert.equal(
    resolveOrderProductionStage(movedBackCard, PRODUCTION_STAGE_COLUMNS),
    "pre_production_paulo",
    "Coluna explícita no Kanban deve prevalecer 100% sobre linkedOrderStatus divergente"
  );
  const sanitizedMoved = sanitizeOrderForProduction(movedBackCard, PRODUCTION_STAGE_COLUMNS);
  assert.equal(sanitizedMoved.production_stage, "pre_production_paulo");

  const movedFromReadyToDesign = {
    ...movedBackCard,
    status: "ready",
    delivery_address: {
      executionOrder: {
        productionStage: "design",
      },
    },
  };
  assert.equal(
    resolveOrderProductionStage(movedFromReadyToDesign, PRODUCTION_STAGE_COLUMNS),
    "design",
    "Card retornado de Coleta para Projetar deve permanecer em Projetar"
  );

  // 2. Escudo write-through de preferências de dobras por login (imune a leituras forceRefresh concorrentes)
  const prevApiKey = process.env.APPWRITE_API_KEY;
  process.env.APPWRITE_API_KEY = "placeholder_local_test";
  try {
    const testUserKey = "uname:ronaldo.xpointsolucoes_gmail.com_test_v414";
    await saveProductionUserPreferences(testUserKey, {
      collapsedColumns: { design: true, pre_production: true, in_production: false },
      replaceCollapsedColumns: true,
    });

    const readImmediate = await loadProductionUserPreferences(testUserKey, {
      forceRefresh: true,
    });
    assert.deepEqual(readImmediate.collapsedColumns, {
      design: true,
      pre_production: true,
      in_production: false,
    });

    // Segunda dobra consecutiva com mapa completo substitui atomicamente sem perder a primeira
    await saveProductionUserPreferences(testUserKey, {
      collapsedColumns: {
        design: true,
        pre_production: true,
        in_production: true,
        dispatched: true,
      },
      replaceCollapsedColumns: true,
    });

    const readAfterSecond = await loadProductionUserPreferences(testUserKey, {
      forceRefresh: true,
    });
    assert.equal(readAfterSecond.collapsedColumns.design, true);
    assert.equal(readAfterSecond.collapsedColumns.pre_production, true);
    assert.equal(readAfterSecond.collapsedColumns.in_production, true);
    assert.equal(readAfterSecond.collapsedColumns.dispatched, true);
  } finally {
    if (prevApiKey !== undefined) process.env.APPWRITE_API_KEY = prevApiKey;
    else delete process.env.APPWRITE_API_KEY;
  }

  console.log("✅ [PASS] validate-v414-state-stability: todos os testes passaram 100%!");
}

main().catch((err) => {
  console.error("❌ Falha em validate-v414-state-stability:", err);
  process.exit(1);
});
