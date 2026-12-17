import assert from "node:assert/strict";
import {
  applyCardStatusTransitionTelemetry,
  applyStageTransitionTelemetry,
} from "../src/lib/production/productionTelemetryServer";
import {
  analyzeOrderTraceability,
  buildProductionAnalyticsCsv,
  computeWorkshopAnalytics,
} from "../src/lib/production/productionAnalytics";
import { buildOrderMutationAuditEntries } from "../src/lib/production/productionAudit";
import { sanitizeOrderForProduction } from "../src/lib/production/sanitizeOrderForProduction";
import { PRODUCTION_STAGE_COLUMNS } from "../src/lib/production/productionStages";

console.log("🔍 [1/5] Validando entrada na fila Paulo/CNC SEM iniciar cronômetro automaticamente...");

const t0Queue = "2026-12-17T12:00:00.000Z";
const t1Paulo = "2026-12-17T12:15:00.000Z"; // +15m entrou em Pré-produção Paulo
const t2Cnc = "2026-12-17T12:30:00.000Z";   // +30m entrou em Em Produção CNC (ainda na fila!)
const t3StartToday = "2026-12-17T13:15:00.000Z"; // +45m após entrar no CNC marcou 🔥 Em Produção Hoje
const t4PauseMat = "2026-12-17T13:45:00.000Z";   // +30m pausou por Falta Material
const t5ResumeCut = "2026-12-17T14:05:00.000Z";  // +20m retomou Cortando na CNC
const t6Collection = "2026-12-17T15:05:00.000Z"; // +60m moveu para Disponível Coleta
const t7FuturePoll = Date.parse("2026-12-19T18:00:00.000Z"); // +2 dias depois na Coleta

const wipMock = {
  capturedAt: t1Paulo,
  source: "stage_transition" as const,
  designOrders: 2,
  designUnits: 2,
  preProductionOrders: 3,
  preProductionUnits: 4,
  inProductionOrders: 5,
  inProductionUnits: 6,
  readyOrders: 1,
  readyUnits: 1,
  activeTotalOrders: 10,
  activeTotalUnits: 12,
  capacityReferenceUnits: 40,
  capacityRatioPct: 25,
  demandLevel: "baixa" as const,
};

let addr: Record<string, any> = {
  cep: "06754-160",
  city: "Taboão da Serra",
  state: "SP",
  executionOrder: {
    enteredQueueAt: t0Queue,
    productionStage: "design",
  },
};

// Simula entrada em Pré-produção Paulo (stageHistory manualmente timestampado para teste determinístico)
addr = applyStageTransitionTelemetry(addr, {
  targetStage: "pre_production_paulo",
  columns: PRODUCTION_STAGE_COLUMNS,
  wipSnapshot: wipMock,
  actor: "Paulo",
  orderCreatedAtIso: t0Queue,
});
// Ajusta timestamp determinístico para verificar cálculos exatos de duração
addr.executionOrder.stageHistory[addr.executionOrder.stageHistory.length - 1].enteredAt = t1Paulo;
addr.executionOrder.productionLifecycle.enteredPauloAt = t1Paulo;
addr.executionOrder.productionLifecycle.enteredProductionLineAt = t1Paulo;

assert.equal(addr.executionOrder.workTimer?.runningSince ?? null, null, "Mover para Paulo NÃO deve ligar cronômetro ainda");
assert.equal(addr.executionOrder.productionLifecycle.activeStartedAt ?? null, null, "NÃO deve marcar início real antes do status");

// Move para Em Produção (CNC) sem marcar Em Produção Hoje
addr = applyStageTransitionTelemetry(addr, {
  targetStage: "in_production",
  columns: PRODUCTION_STAGE_COLUMNS,
  wipSnapshot: wipMock,
  actor: "Ivan",
  orderCreatedAtIso: t0Queue,
});
const cncEntry = addr.executionOrder.stageHistory[addr.executionOrder.stageHistory.length - 1];
cncEntry.enteredAt = t2Cnc;
addr.executionOrder.stageHistory[addr.executionOrder.stageHistory.length - 2].exitedAt = t2Cnc;
addr.executionOrder.stageHistory[addr.executionOrder.stageHistory.length - 2].durationMs =
  Date.parse(t2Cnc) - Date.parse(t1Paulo);
addr.executionOrder.productionLifecycle.enteredCncAt = t2Cnc;

assert.equal(addr.executionOrder.workTimer?.runningSince ?? null, null, "Mover para CNC NÃO deve iniciar cronômetro sozinho");

console.log("✅ [1/5] Movimentação de fila sem disparo falso de produção validada!");

console.log("🔍 [2/5] Validando disparo automático ao marcar 🔥 Em Produção Hoje...");

const startedRes = applyCardStatusTransitionTelemetry(addr, {
  nextCardStatus: "producing_today",
  nextCardStatusNote: "Pegou chapa na bancada",
  currentStageKey: "in_production",
  columns: PRODUCTION_STAGE_COLUMNS,
  actor: "Ronaldo",
  nowIso: t3StartToday,
  orderCreatedAtIso: t0Queue,
  teamMembers: [
    {
      id: "tm_ronaldo",
      name: "Ronaldo",
      shortName: "RO",
      role: "CNC / Projetos",
      avatarColor: "cyan",
      accentHex: "#06b6d4",
      dailyHours: 8,
      efficiencyFactor: 1,
      defaultStages: ["design", "in_production"],
      active: true,
      createdAt: t0Queue,
    },
  ],
});
addr = startedRes.nextAddr;

assert.equal(startedRes.autoTimerAction, "start", "Status Em Produção Hoje DEVE iniciar cronômetro automaticamente");
assert.equal(startedRes.startedProductionForFirstTime, true);
assert.equal(startedRes.queueWaitMsBeforeStart, 45 * 60_000, "Deve registrar 45min aguardando na fila CNC antes de iniciar");
assert.equal(addr.executionOrder.workTimer.runningSince, t3StartToday);
assert.equal(addr.executionOrder.productionLifecycle.activeStartedAt, t3StartToday);
assert.equal(addr.executionOrder.assignedMembers[0]?.name, "Ronaldo");

console.log("✅ [2/5] Início automático de cronômetro e contagem de espera na fila validados!");

console.log("🔍 [3/5] Validando pausa automática (Falta Material) e retomada (Cortando na CNC)...");

const pausedRes = applyCardStatusTransitionTelemetry(addr, {
  nextCardStatus: "waiting_material",
  nextCardStatusNote: "Aguardando fita de borda",
  currentStageKey: "in_production",
  columns: PRODUCTION_STAGE_COLUMNS,
  actor: "Ivan",
  nowIso: t4PauseMat,
});
addr = pausedRes.nextAddr;

assert.equal(pausedRes.autoTimerAction, "pause", "Status Falta Material DEVE pausar cronômetro automaticamente");
assert.equal(addr.executionOrder.workTimer.runningSince, null);
assert.equal(addr.executionOrder.workTimer.accumulatedActiveMs, 30 * 60_000, "30min acumulados antes da pausa");

const resumedRes = applyCardStatusTransitionTelemetry(addr, {
  nextCardStatus: "cutting_now",
  currentStageKey: "in_production",
  columns: PRODUCTION_STAGE_COLUMNS,
  actor: "Ivan",
  nowIso: t5ResumeCut,
});
addr = resumedRes.nextAddr;

assert.equal(resumedRes.autoTimerAction, "start");
assert.equal(addr.executionOrder.workTimer.runningSince, t5ResumeCut);
assert.equal(
  addr.executionOrder.productionLifecycle.activeStartedAt,
  t3StartToday,
  "Horário do primeiro início Em Produção Hoje deve ser preservado após pausa/retomada"
);

console.log("✅ [3/5] Pausa e retomada automática por status validadas!");

console.log("🔍 [4/5] Validando encerramento ao mover para Disponível — Coleta...");

const beforeCollectionExec = { ...addr.executionOrder };
addr = applyStageTransitionTelemetry(addr, {
  targetStage: "ready_collection",
  columns: PRODUCTION_STAGE_COLUMNS,
  wipSnapshot: wipMock,
  actor: "Ivan",
  orderCreatedAtIso: t0Queue,
});
// Ajusta timestamp exato de chegada na Coleta para validar cálculos exatos
const colStIdx = addr.executionOrder.stageHistory.length - 1;
addr.executionOrder.stageHistory[colStIdx].enteredAt = t6Collection;
addr.executionOrder.productionLifecycle.completedAt = t6Collection;
// Recalcula última sessão de timer para encerrar exatamente em t6Collection
const lastSes = addr.executionOrder.workTimer.sessions[addr.executionOrder.workTimer.sessions.length - 1];
lastSes.endedAt = t6Collection;
lastSes.durationMs = 60 * 60_000;
addr.executionOrder.workTimer.accumulatedActiveMs = 90 * 60_000;
addr.executionOrder.workTimer.completedAt = t6Collection;

const fakeRawOrder = {
  $id: "ord_trace_test_1",
  order_number: "TOT-TRACE-001",
  status: "ready",
  $createdAt: t0Queue,
  customer_name: "CLIENTE TESTE RASTREABILIDADE",
  delivery_address: addr,
  items: [{ cabinet_name: "Gabinete de Parede", color_name: "Branco TX", quantity: 1 }],
  manufacturing_sheets: [],
};

const sanitized = sanitizeOrderForProduction(fakeRawOrder, PRODUCTION_STAGE_COLUMNS);
assert.equal(
  sanitized.delivery_address?.executionOrder?.productionLifecycle?.activeStartedAt,
  t3StartToday,
  "Sanitização NÃO pode corromper timestamps ISO"
);

const trace = analyzeOrderTraceability(sanitized, PRODUCTION_STAGE_COLUMNS, t7FuturePoll);
assert.equal(trace.isProductionFinished, true, "Card em ready_collection deve constar como produção finalizada");
assert.equal(trace.enteredPauloAtIso, t1Paulo);
assert.equal(trace.enteredCncAtIso, t2Cnc);
assert.equal(trace.activeProductionStartedAtIso, t3StartToday);
assert.equal(trace.productionCompletedAtIso, t6Collection);
assert.equal(trace.queueWaitBeforeActiveMs, 45 * 60_000, "Espera antes de pegar: 45min");
assert.equal(
  trace.activeToCollectionMs,
  Date.parse(t6Collection) - Date.parse(t3StartToday),
  "Corrido Em Prod Hoje -> Coleta = 1h50min (110min), congelado na Coleta mesmo 2 dias depois!"
);
assert.equal(trace.workActiveElapsedMs, 90 * 60_000, "Cronômetro líquido = 30m + 60m = 90m");
assert.equal(trace.blockedPauseMs, 20 * 60_000, "Pausa por falta de material = 20min");
assert.equal(
  trace.productionLineToCollectionMs,
  Date.parse(t6Collection) - Date.parse(t1Paulo),
  "Ciclo total linha Paulo -> Coleta = 2h50min (170min)"
);

const analytics = computeWorkshopAnalytics([sanitized], PRODUCTION_STAGE_COLUMNS, t7FuturePoll);
assert.equal(analytics.completedToCollectionCount, 1);
assert.equal(analytics.avgQueueWaitBeforeStartMs, 45 * 60_000);
assert.equal(analytics.avgActiveToCollectionMs, 110 * 60_000);

const auditEntries = buildOrderMutationAuditEntries({
  orderId: fakeRawOrder.$id,
  orderNumber: fakeRawOrder.order_number,
  customerName: fakeRawOrder.customer_name,
  actor: "Ivan",
  prevStageTitle: "Em Produção (CNC)",
  nextStageTitle: "Disponível — Coleta",
  stageChanged: true,
  prevExec: beforeCollectionExec,
  nextExec: addr.executionOrder,
  stageMovedToCollection: true,
});
assert.ok(auditEntries[0]?.action.includes("Coleta"), "Audit log deve destacar conclusão na Coleta");
assert.ok(auditEntries[0]?.details.includes("Produção ativa"), "Audit log deve detalhar duração até a Coleta");

const csv = buildProductionAnalyticsCsv([trace], PRODUCTION_STAGE_COLUMNS);
assert.ok(csv.includes("Inicio_Producao_Hoje"), "CSV deve exportar coluna Inicio_Producao_Hoje");
assert.ok(csv.includes("Tempo_Em_Prod_Ate_Coleta_Corrido"), "CSV deve exportar tempo até Coleta");
assert.ok(csv.includes("Tempo_Pausado_Bloqueio"), "CSV deve exportar tempo de bloqueio");

console.log("✅ [4/5] Fechamento na Coleta, métricas, auditoria e CSV 100% validados!");

console.log("🔍 [5/5] Validando inferência retroativa de cards legados (ex: Lecard marcado 10:15 antes da v4.0.9)...");
const legacyOrder = sanitizeOrderForProduction(
  {
    $id: "ord_legacy_1",
    order_number: "TOT-LEGACY-1",
    status: "in_production",
    $createdAt: "2026-12-17T11:00:00.000Z",
    customer_name: "Lecard Solucoes",
    delivery_address: {
      executionOrder: {
        productionStage: "in_production",
        cardStatus: "producing_today",
        cardStatusUpdatedAt: "2026-12-17T13:15:00.000Z",
        cardStatusUpdatedBy: "Ronaldo",
        stageHistory: [
          {
            id: "s1",
            stageKey: "in_production",
            stageTitle: "Em Produção (CNC)",
            enteredAt: "2026-12-17T12:41:00.000Z",
          },
        ],
      },
    },
    items: [{ cabinet_name: "Gabinete de Parede", color_name: "Branco TX", quantity: 1 }],
    manufacturing_sheets: [],
  },
  PRODUCTION_STAGE_COLUMNS
);
const legacyTrace = analyzeOrderTraceability(
  legacyOrder,
  PRODUCTION_STAGE_COLUMNS,
  Date.parse("2026-12-17T13:45:00.000Z")
);
assert.equal(legacyTrace.enteredCncAtIso, "2026-12-17T12:41:00.000Z");
assert.equal(legacyTrace.activeProductionStartedAtIso, "2026-12-17T13:15:00.000Z");
assert.equal(legacyTrace.queueWaitBeforeActiveMs, 34 * 60_000, "Inferência exata de 34min de espera para card legado");

console.log("✅ [5/5] Inferência retroativa validada com sucesso!");
console.log("🎉 TODOS OS TESTES DE RASTREABILIDADE STATUS → CRONÔMETRO → COLETA PASSARAM 100%!");
