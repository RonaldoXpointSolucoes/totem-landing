# Plano de Implementação: Escritório `/admin` Refatorado + PWA Exclusivo da Marcenaria (`/producao`)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Separar com segurança e sincronização em tempo real a gestão comercial/financeira de pedidos do Escritório (`/admin?tab=orders`, com UI/UX refatorada) e um novo PWA exclusivo e instalável para o chão de fábrica da Marcenaria (`/producao`), com leitura técnica instantânea (*Zero-Click*) e colunas alinhadas ao fluxo produtivo.

**Architecture:** Reaproveitar uma única fonte consolidada de pedidos (`Appwrite` + `orders_local.json`) servida por helpers compartilhados em `src/lib/orders/` e `src/lib/production/`. O PWA da Marcenaria (`/producao`) opera com cookie HTTP-only isolado (`totem_production_token`, validado por PIN configurável em `app_settings`), endpoints dedicados `/api/production/*` que removem estritamente valores monetários, cobranças e dados de contato privado (`CPF/CNPJ`, e-mail, WhatsApp), e componentes visuais focados em quantidade, foto do gabinete, cor com swatch, modelo da tela e modelo da impressora.

**Tech Stack:** Next.js 15 App Router, React 19, TypeScript, Tailwind CSS v4 (`globals.css` + `.admin-light`), Node Appwrite SDK (`app_settings`, `orders`, `order_items`, `payments`, Storage `order_execution_media`), Lucide Icons, PWA Web Manifest & Service Worker (`public/sw.js`), `tsx` test runner.

**Spec:** [2026-12-02-office-orders-and-marcenaria-pwa-design.md](file:///C:/Users/NOTE-(FORM)02JUL26/Documents/Projetos/Antigravity/Totem-Landing/docs/superpowers/specs/2026-12-02-office-orders-and-marcenaria-pwa-design.md)

## Global Constraints

- Versionamento rigoroso de dígito único (`0–9` por campo): atualizar `3.6.6` ➔ `3.6.7` em `package.json`, `src/config/site.ts` e `public/sw.js`.
- Desenvolvimento estritamente Mobile-First (`48x48px` alvos de toque, abas de estágio no mobile, zero scroll horizontal indesejado, suporte a Modo Escuro e `.admin-light`).
- Preço e regras comerciais soberanos no servidor/BFF; o PWA da Marcenaria (`/producao`) nunca recebe valores `R$`, Mercado Pago, ADS leads, `customer_document`, `customer_email`, `customer_whatsapp` nem ações de exclusão.
- Preservação estrita da lógica, rotas, integrações e nomes de funções existentes em `src/app/admin/page.tsx`.
- Idioma padrão da interface e comunicação: Português do Brasil (`pt-BR`).

## Review Focus

- **Isolamento de cookie `production` contra rotas `/api/admin/*`:** Uma sessão criada via PIN em `/api/production/auth` deve autenticar em `/api/production/*`, mas precisa receber `401/403` em `verifyAdminAuth()` mesmo se enviada junto a outros headers.
- **Vazamento zero em `sanitizeOrderForProduction`:** Campos financeiros (`total_cents`, `subtotal_cents`, `shipping_cents`, `unit_price_cents`, `priceCents`, `discountCents`, `additionalCharges`), pagamento (`payment`, `gateway_diagnosis`, `customer_payment_url`) e PII privada (`customer_document`, `customer_email`, `customer_whatsapp`) bem como JSONs crus (`delivery_address_json`, `manufacturing_sheet_json`) não podem aparecer no payload de saída.
- **Trava anti-corte em pedidos não pagos:** Pedidos em `awaiting_payment`, `cancelled` e `custom_rejected` não podem entrar na listagem da Marcenaria; orçamentos `awaiting_custom_analysis` / `custom_approved` não pagos ficam visíveis apenas na coluna `design` (`Projetar`) e devem falhar com `HTTP 409` se tentarem avançar para `pre_production` ou `in_production`.
- **Preservação de dados do escritório em `PATCH /api/production/orders/[id]`:** Ao salvar checklist, comentários ou mover estágio pela Marcenaria, o backend deve mesclar alterações no `delivery_address_json` já salvo no Appwrite/local store sem nunca apagar `additionalCharges`, `discountCents`, `paymentHistory` ou `couponCode`.
- **Fallback seguro para cores compostas, kits sem tela/impressora e pedidos sem ficha técnica:** Nomes como `"Branco TX (MaDeFibra BP)"`, `"Black & White (Bicolor)"`, kits com monitor/impressora desmarcados ou pedidos sem `manufacturing_sheets` precisam gerar swatch válido, alertas explícitos (`SEM TELA`, `SEM IMPRESSORA`) e imagem padrão correta sem lançar exceções.

---

### File Structure

- **Create `src/lib/production/productionStages.ts`**: Definição das 6 colunas (`design`, `pre_production`, `in_production`, `ready_collection`, `ready_pickup`, `dispatched`), resolução automática de estágio (`resolveOrderProductionStage`), validação de transição anti-prejuízo (`canTransitionProductionStage`) e mapeamento de atualização de status (`buildOrderStatusForProductionStage`).
- **Create `src/lib/production/cabinetVisuals.ts`**: Extrações puras compartilhadas entre Escritório e Marcenaria (`cleanDisplayLabel`, `resolveCabinetImageUrl`, `extractColorSwatch`, `extractProductionCardSummary`).
- **Create `src/lib/production/productionConfig.ts`**: Leitura e persistência do PIN configurável da oficina na coleção `app_settings` do Appwrite (`production_workshop_config`) com cache em memória e fallback `process.env.PRODUCTION_PIN || "cnc2026"`.
- **Create `src/lib/production/sanitizeOrderForProduction.ts`**: `isOrderEligibleForProduction`, `sanitizeOrderForProduction`, `mergeProductionExecutionPatch` (protegendo campos do escritório).
- **Modify `src/lib/auth/session.ts`**: Adicionar suporte isolado ao token/cookie `totem_production_token` (`role: "production"`), helpers `setProductionSession`, `getProductionSession`, `clearProductionSession`, `verifyAdminAuth` (estrito, nunca aceita `production`) e `verifyProductionAuth` (aceita `production` ou `admin`).
- **Create `src/lib/orders/loadConsolidatedOrders.ts`**: Extrair lógica compartilhada de `src/app/api/admin/orders/route.ts` para reutilização idêntica nas APIs Admin e Production.
- **Create `src/lib/media/orderMediaUpload.ts`**: Extrair lógica de upload ao bucket `order_execution_media` de `src/app/api/admin/orders/media/route.ts`.
- **Modify `src/app/api/admin/orders/route.ts` & `src/app/api/admin/orders/media/route.ts`**: Consumir os helpers extraídos mantendo comportamento idêntico.
- **Create `src/app/api/admin/production-config/route.ts`**: `GET/POST` admin-only para visualizar/alterar o PIN da marcenaria.
- **Create `src/app/api/production/auth/route.ts`**: `GET/POST/DELETE` de autenticação por PIN da oficina.
- **Create `src/app/api/production/orders/route.ts`**: `GET` de pedidos elegíveis e 100% sanitizados para a marcenaria.
- **Create `src/app/api/production/orders/[id]/route.ts`**: `PATCH` seguro de transição de estágio e atualização de O.S./checklist/comentários com merge preservando dados do escritório.
- **Create `src/app/api/production/media/route.ts`**: `POST` de anexo de fotos/vídeos autorizado por `verifyProductionAuth()`.
- **Create `src/components/production/ProductionKanbanCard.tsx`**: Card industrial Zero-Click (foto do gabinete, badge gigante de quantidade, cliente, gabinete, 4 pílulas de especificação: Cor+Swatch, Tela, Impressora, Leitor/Pinpad/Montagem, entrega, alertas CNC, checklist, `O.P. A4`, setas e Drag & Drop).
- **Create `src/components/production/ProductionOrderModal.tsx`**: Modal/Bottom Sheet técnico sem preços com checklist interativo, galeria/upload de fotos da bancada, medidas CNC, observações e botão O.P. A4.
- **Create `src/components/production/ProductionKanbanBoard.tsx`**: Quadro Kanban com 6 colunas Odoo, abas mobile de 1 mão, filtros fabris, Wake Lock, alerta sonoro, Tela Cheia TV e lightbox de foto.
- **Create `public/production-icon.svg`, `public/producao-manifest.webmanifest`, `src/app/producao/layout.tsx`, `src/app/producao/page.tsx`**: PWA exclusivo da Marcenaria instalável com login PIN e auto-sync silencioso.
- **Modify `public/sw.js`, `package.json`, `src/config/site.ts`**: Bump para `3.6.7` e cache do novo manifesto/ícone PWA.
- **Modify `src/components/admin/OrdersTrelloKanbanBoard.tsx`, `src/app/admin/page.tsx`, `src/app/globals.css`**: Refatoração UI/UX do Escritório (barra agrupada, modal/atalho PWA Marcenaria + gestão de PIN, cards visuais usando `extractProductionCardSummary` mantendo preços/MP/Correios do escritório).
- **Create `scripts/validate-production-pwa.ts`**: Suíte automatizada de testes unitários cobrindo estágios, sanitização, proteção anti-corte, merge de JSON e isolamento de cookies/sessão.

---

### Task 1: Shared Production Stages & Cabinet Visual Summary Helpers

**Files:**
- Create: `src/lib/production/productionStages.ts`
- Create: `src/lib/production/cabinetVisuals.ts`
- Test: `scripts/validate-production-pwa.ts` (seção Task 1)

**Interfaces:**
- Produces in `src/lib/production/productionStages.ts`:
  - `ProductionStageKey`: `"design" | "pre_production" | "in_production" | "ready_collection" | "ready_pickup" | "dispatched"`
  - `PRODUCTION_STAGE_COLUMNS`: `ReadonlyArray<{ key: ProductionStageKey; title: string; shortTitle: string; subtitle: string; accentHex: string; wipLimit: number }>`
  - `isOrderPaymentConfirmed(order: any): boolean`
  - `resolveOrderProductionStage(order: any): ProductionStageKey | null`
  - `validateProductionTransition(order: any, targetStage: ProductionStageKey): { ok: true } | { ok: false; statusCode: number; error: string }`
  - `buildStatusUpdateForProductionStage(order: any, targetStage: ProductionStageKey): { nextStatus: string; nextProductionStage: ProductionStageKey }`
- Produces in `src/lib/production/cabinetVisuals.ts`:
  - `ColorSwatchSpec`: `{ label: string; isDual: boolean; primaryHex: string; secondaryHex?: string }`
  - `ProductionItemVisualSummary`: `{ cabinetName: string; quantity: number; imageUrl: string; color: ColorSwatchSpec; kitModeLabel: string; monitorLabel: string; monitorRemoved: boolean; monitorCustom: boolean; cutoutSummary: string; printerLabel: string; printerRemoved: boolean; printerCustom: boolean; readerOrPinpadLabel: string; hasAssembly: boolean; itemNote: string; isOutOfStandard: boolean }`
  - `ProductionOrderVisualSummary`: `{ totalUnits: number; isMultiUnit: boolean; primaryImageUrl: string; deliveryType: "pickup" | "correios" | "carrier"; deliveryLabel: string; itemsSummary: ProductionItemVisualSummary[]; hasAnyAlert: boolean; attachmentCount: number; attachmentsPreview: Array<{ url: string; caption: string; type: string }> }`
  - `extractColorSwatch(colorName?: string | null): ColorSwatchSpec`
  - `resolveCabinetImageUrl(item: any, sheet?: any, catalogModels?: any[]): string`
  - `extractProductionCardSummary(order: any, catalogModels?: any[]): ProductionOrderVisualSummary`

- [ ] **Step 1: Write failing tests for production stages & cabinet visuals**

Criar início de `scripts/validate-production-pwa.ts` com assertions (`node:assert/strict`) para:
- `resolveOrderProductionStage` roteando `status: "ready"` + `shipping_method.name: "Retirada na Fábrica"` para `"ready_pickup"`, e `"Correios SEDEX"` para `"ready_collection"`.
- `resolveOrderProductionStage` mantendo `status: "paid"` com `executionOrder.productionStage: "design"` na coluna `"design"`.
- `validateProductionTransition` bloqueando (`ok: false, statusCode: 409`) transição de orçamento `awaiting_custom_analysis` não pago para `"pre_production"` ou `"in_production"`, mas permitindo para `"design"`.
- `extractColorSwatch("Black & White (MaDeFibra BP)")` retornando `isDual: true`, `label: "Black & White"` e `"Branco TX (MaDeFibra BP)"` limpando `(MaDeFibra BP)`.
- `extractProductionCardSummary` detectando `totalUnits: 3`, `isMultiUnit: true`, `monitorRemoved: true` quando kit desmarcou tela, e extraindo `cutoutMonitorName` / `printerLabel`.

- [ ] **Step 2: Run test to verify it fails**

Run: `npx tsx scripts/validate-production-pwa.ts`
Expected: FAIL com erro de módulo não encontrado (`src/lib/production/productionStages`).

- [ ] **Step 3: Implement `src/lib/production/productionStages.ts` and `src/lib/production/cabinetVisuals.ts`**

Reutilizar `resolveKitEquipmentSummary` (`@/modules/catalog/kitDefaults`) para extrair monitor, impressora, leitor e itens removidos do kit sem duplicar regra de negócio. Implementar mapeamento exato das 6 colunas e extração de cor/swatch/imagens/logística.

- [ ] **Step 4: Run test to verify Task 1 passes**

Run: `npx tsx scripts/validate-production-pwa.ts`
Expected: PASS com todos os casos de estágios e visual do card aprovados.

- [ ] **Step 5: Commit Task 1**

```bash
git add src/lib/production/productionStages.ts src/lib/production/cabinetVisuals.ts scripts/validate-production-pwa.ts
git commit -m "feat(production): add production stage mapping and cabinet visual summary helpers"
```

---

### Task 2: Auth Isolation (`production` role), Persistent Workshop PIN & Strict Order Sanitizer

**Files:**
- Modify: `src/lib/auth/session.ts`
- Create: `src/lib/production/productionConfig.ts`
- Create: `src/lib/production/sanitizeOrderForProduction.ts`
- Test: `scripts/validate-production-pwa.ts` (adicionar seção Task 2)

**Interfaces:**
- Consumes: `resolveOrderProductionStage`, `isOrderPaymentConfirmed` from `src/lib/production/productionStages.ts`; `ensureAppSettingsCollection`, `getServerDatabases`, `APPWRITE_CONFIG` pattern from `src/modules/shipping/correiosSettingsPersistence.ts`.
- Produces in `src/lib/auth/session.ts`:
  - `PRODUCTION_COOKIE_NAME = "totem_production_token"`
  - `verifyAdminAuthFromCookies(cookieStore?: ReadonlyRequestCookies): Promise<{ ok: boolean; session: SessionPayload | null }>` (NUNCA aceita token `production`)
  - `setProductionSession(operatorLabel?: string): Promise<void>`
  - `getProductionSessionFromCookies(cookieStore?: ReadonlyRequestCookies): Promise<{ authenticated: boolean; role: "production" | "admin"; operatorLabel: string } | null>`
  - `clearProductionSession(): Promise<void>`
- Produces in `src/lib/production/productionConfig.ts`:
  - `loadProductionWorkshopConfig(): Promise<ProductionWorkshopConfig>`
  - `saveProductionWorkshopConfig(next: Partial<ProductionWorkshopConfig>, actor?: string): Promise<ProductionWorkshopConfig>`
  - `verifyWorkshopPin(candidatePin: string): Promise<boolean>`
- Produces in `src/lib/production/sanitizeOrderForProduction.ts`:
  - `isOrderEligibleForProduction(order: any, options?: { includeDelivered?: boolean }): boolean`
  - `sanitizeOrderForProduction(order: any): SanitizedProductionOrder`
  - `mergeProductionExecutionPatch(existingDeliveryAddress: Record<string, any> | null, patch: { productionStage?: ProductionStageKey; trelloCard?: any; executionOrderPatch?: Partial<OrderExecutionData>; operatorName?: string }): Record<string, any>`

- [ ] **Step 1: Add failing tests in `scripts/validate-production-pwa.ts` for sanitizer, token isolation & JSON merge**

Assertions:
- `isOrderEligibleForProduction` retorna `false` para `awaiting_payment`, `cancelled`, `custom_rejected` e `delivered` (quando `includeDelivered: false`), e `true` para `paid`, `in_production`, `ready`, `shipped`, `awaiting_custom_analysis`, `custom_approved` (e `delivered` quando `includeDelivered: true`).
- `sanitizeOrderForProduction(richMockOrder)` remove `total_cents`, `subtotal_cents`, `shipping_cents`, `unit_price_cents`, `discount_cents`, `coupon_code`, `payment`, `gateway_diagnosis`, `customer_payment_url`, `customer_document`, `customer_email`, `customer_whatsapp`, `delivery_address_json`, `manufacturing_sheet_json`, `delivery_address.additionalCharges`, `priceCents` em `kit_items_snapshot` e `delivery_checklist`, e `shipping_method.priceCents` — verificando por busca profunda de chaves no objeto serializado (`JSON.stringify`).
- `mergeProductionExecutionPatch` preserva `additionalCharges`, `couponCode`, `discountCents` e `paymentHistory` presentes no `existingDeliveryAddress` original ao atualizar `productionStage`, `checklist` ou `trelloCard`.
- `encodeProductionToken` / `decodeProductionToken` valida token de produção sem permitir passagem em `decodeSession` de admin.

- [ ] **Step 2: Run tests to verify failure**

Run: `npx tsx scripts/validate-production-pwa.ts`
Expected: FAIL com funções/módulos ainda inexistentes.

- [ ] **Step 3: Implement auth helpers in `src/lib/auth/session.ts`, `src/lib/production/productionConfig.ts`, and `src/lib/production/sanitizeOrderForProduction.ts`**

Usar HMAC-SHA256 (`node:crypto`) com `timingSafeEqual` para token da produção (`totem_production_token`) e comparação de PIN (`verifyWorkshopPin`), além de `app_settings` (`production_workshop_config`) no Appwrite com cache TTL 15s e fallback seguro em memória.

- [ ] **Step 4: Run tests to verify Task 2 passes**

Run: `npx tsx scripts/validate-production-pwa.ts`
Expected: PASS validando isolamento de sessão, sanitização profunda de preços/PII e preservação de dados do escritório no merge.

- [ ] **Step 5: Commit Task 2**

```bash
git add src/lib/auth/session.ts src/lib/production/productionConfig.ts src/lib/production/sanitizeOrderForProduction.ts scripts/validate-production-pwa.ts
git commit -m "feat(production): add isolated production auth, PIN config persistence, and strict DTO sanitizer"
```

---

### Task 3: Shared Order Consolidation, Media Upload Helper & Production API Routes

**Files:**
- Create: `src/lib/orders/loadConsolidatedOrders.ts`
- Create: `src/lib/media/orderMediaUpload.ts`
- Modify: `src/app/api/admin/orders/route.ts`
- Modify: `src/app/api/admin/orders/media/route.ts`
- Create: `src/app/api/admin/production-config/route.ts`
- Create: `src/app/api/production/auth/route.ts`
- Create: `src/app/api/production/orders/route.ts`
- Create: `src/app/api/production/orders/[id]/route.ts`
- Create: `src/app/api/production/media/route.ts`

**Interfaces:**
- Consumes: `getProductionSessionFromCookies`, `setProductionSession`, `clearProductionSession`, `verifyAdminAuthFromCookies`, `PRODUCTION_COOKIE_NAME` (`@/lib/auth/session`); `loadProductionWorkshopConfig`, `saveProductionWorkshopConfig`, `verifyWorkshopPin` (`@/lib/production/productionConfig`); `validateProductionTransition`, `buildStatusUpdateForProductionStage`, `resolveOrderProductionStage` (`@/lib/production/productionStages`); `isOrderEligibleForProduction`, `sanitizeOrderForProduction`, `mergeProductionExecutionPatch` (`@/lib/production/sanitizeOrderForProduction`).
- Produces:
  - `GET /api/admin/production-config` -> `{ ok, config: { pin, boardTitle, updatedAt, updatedBy, url } }`
  - `POST /api/admin/production-config` -> `{ ok, message, config }`
  - `GET /api/production/auth` -> `{ ok, authenticated, role, operatorLabel }`
  - `POST /api/production/auth` -> valida `{ pin, operatorLabel? }`, retorna `401` se inválido ou `{ ok: true, authenticated: true, role: "production", operatorLabel }` gravando apenas `totem_production_token`
  - `DELETE /api/production/auth` -> limpa `totem_production_token`
  - `GET /api/production/orders` -> `{ ok, total, stageCounts, canOpenAdmin, orders: SanitizedProductionOrder[] }`
  - `PATCH /api/production/orders/[id]` -> `{ ok, message, stage, order: SanitizedProductionOrder }` ou `409` se orçamento não pago tentar entrar na fila de corte
  - `POST /api/production/media` -> mesmo formato `{ ok, attachment }` do upload O.S. protegido por `verifyProductionAuth`

- [ ] **Step 1: Write test cases for stageCounts computation & API transition guard logic**

Adicionar na suíte `scripts/validate-production-pwa.ts` validação de um fluxo completo simulado de `mergeProductionExecutionPatch` + `validateProductionTransition` + `buildStatusUpdateForProductionStage` (orçamento bloqueado vs. pedido pago movido do Escritório ➔ Marcenaria `in_production` ➔ `ready_pickup` ➔ `dispatched` mantendo `additionalCharges` intacto).

- [ ] **Step 2: Run test to verify and ensure baseline passes**

Run: `npx tsx scripts/validate-production-pwa.ts`
Expected: PASS ou FAIL dependendo apenas dos novos helpers se houver.

- [ ] **Step 3: Extract `src/lib/orders/loadConsolidatedOrders.ts` and `src/lib/media/orderMediaUpload.ts`**

Extrair o corpo de consolidação de `src/app/api/admin/orders/route.ts` (linhas 28-251) e o upload ao Appwrite/local de `src/app/api/admin/orders/media/route.ts` (linhas 60-152) para os helpers compartilhados, mantendo as rotas `/api/admin/*` enxutas e 100% compatíveis.

- [ ] **Step 4: Implement `/api/admin/production-config` and `/api/production/{auth,orders,orders/[id],media}`**

Garantir em `/api/production/orders/[id]/route.ts`:
- Busca o pedido atual do Appwrite/local (`getOrderWithDetails` + `findOrderByNumber` fallback);
- Nega `403` se pedido estiver `awaiting_payment`, `cancelled` ou `custom_rejected`;
- Se `body.productionStage` enviado, roda `validateProductionTransition`; se inválido retorna `{ ok: false, error }` com status `409`;
- Mescla `delivery_address_json` no servidor usando `mergeProductionExecutionPatch` (preservando `additionalCharges`, `couponCode`, `discountCents`, `paymentHistory`);
- Chama `updateOrderAdmin` + `updateLocalOrderAdmin` e registra log em `logEcosystemEvent`;
- Devolve pedido sanitizado por `sanitizeOrderForProduction`.

- [ ] **Step 5: Verify TypeScript compilation of all API routes & run validation script**

Run: `npx tsc --noEmit && npx tsx scripts/validate-production-pwa.ts`
Expected: EXIT 0 sem erros de tipos e todos os testes PASS.

- [ ] **Step 6: Commit Task 3**

```bash
git add src/lib/orders/loadConsolidatedOrders.ts src/lib/media/orderMediaUpload.ts src/app/api/admin/orders/route.ts src/app/api/admin/orders/media/route.ts src/app/api/admin/production-config/route.ts src/app/api/production/ scripts/validate-production-pwa.ts
git commit -m "feat(api): add isolated production endpoints and shared order/media helpers"
```

---

### Task 4: Marcenaria Zero-Click Card, Technical Modal (Price-Free) & Kanban Board Components

**Files:**
- Create: `src/components/production/ProductionKanbanCard.tsx`
- Create: `src/components/production/ProductionOrderModal.tsx`
- Create: `src/components/production/ProductionKanbanBoard.tsx`

**Interfaces:**
- Consumes: `SanitizedProductionOrder` (`@/lib/production/sanitizeOrderForProduction`), `PRODUCTION_STAGE_COLUMNS`, `ProductionStageKey` (`@/lib/production/productionStages`), `extractProductionCardSummary` (`@/lib/production/cabinetVisuals`), `ProductionOrderPrintModal` (`@/components/admin/ProductionOrderPrintModal`).
- Produces:
  - `<ProductionKanbanCard />`: exibe no rosto do card (Zero-Click):
    - Badge gigante de quantidade (`🔥 X UNIDADES!` se `totalUnits > 1`, ou `1 UN.`), número `#...`, SLA/prazo, badge de atenção CNC (`ATENÇÃO CNC` / `ORÇAMENTO — NÃO CORTAR` / `📷 Fotos`).
    - Foto grande real do gabinete (com clique para lightbox/zoom), nome completo do cliente + Cidade/UF, nome do modelo de gabinete + tipo (`Só Gabinete` / `Kit Completo` / `Kit Parcial` / `100% Montado`).
    - Bloco fixo de especificações obrigatórias: **Cor + Swatch visual** (sólido ou Bicolor split), **Tela/Monitor** (destaque vermelho se removida do kit / âmbar se sob medida), **Impressora** (modelo ou sem impressora), **Leitor/Pinpad/Montagem**.
    - Resumo extra se houver mais de 1 item distinto no mesmo pedido.
    - Rodapé com badge logístico (`🏠 RETIRADA NO LOCAL` vs `📦 CORREIOS / COLETA`), barra do checklist, botões táteis (`O.P. A4`, `Ficha`, `◀`, `Avançar ▶`) + drag-and-drop. Zero preços `R$`.
  - `<ProductionOrderModal />`: modal/Bottom Sheet técnico com todos os itens (dimensões, VESA, rasgo impressora, entregar vs. não entregar), galeria multimídia + upload de foto da bancada (`/api/production/media`), checklist interativo de produção, operador, prioridade, meta SLA, comentários internos e botão `Imprimir O.P. A4`. Zero campos financeiros ou botão excluir.
  - `<ProductionKanbanBoard />`: quadro com as 6 colunas Odoo, seletores de filtro (`Busca`, `Só > 1 Unidade`, `Urgentes/Atenção`, `Cor`, `Modelo`, `Prazo Crítico`), abas horizontais mobile para alternar colunas sem scroll lateral forçado, ordenação FIFO padrão nas filas de corte, modo Tela Cheia TV, e integração com `ProductionOrderPrintModal` (adaptando `SanitizedProductionOrder` para `PrintableOrderData`).

- [ ] **Step 1: Create `src/components/production/ProductionKanbanCard.tsx`**

Implementar card responsivo ergonômico para tablet/celular/monitor com hierarquia visual de alto contraste (claro e escuro), swatches CSS reais para Branco TX, Preto TX, Black & White e Cor Especial, foto real clicável para zoom, e 4 pílulas de especificação técnica sem truncar modelo de tela/impressora.

- [ ] **Step 2: Create `src/components/production/ProductionOrderModal.tsx`**

Implementar gaveta modal técnica sem valores monetários (Bottom Sheet no mobile, flutuante no desktop), permitindo marcar checklist de bancada, comentar progresso, atribuir operador, anexar foto via `/api/production/media`, mover de coluna e abrir impressão O.P. A4.

- [ ] **Step 3: Create `src/components/production/ProductionKanbanBoard.tsx`**

Implementar quadro completo com 6 colunas (`Projetar`, `Pré-produção`, `Em produção`, `Disponível — Coleta`, `Retirada no Local`, `Despachado / Entrega`), drag & drop nativo HTML5, botões táteis de avanço/recuo, KPIs fabris (total unidades na fila, em corte CNC, aguardando retirada, urgentes — sem nenhum valor `R$`), seletor rápido de coluna no celular, ordenação por coluna (FIFO / Urgentes 1º / Recentes), lightbox de foto e toast de feedback caso haja bloqueio `409`.

- [ ] **Step 4: Run TypeScript check**

Run: `npx tsc --noEmit`
Expected: EXIT 0 sem erros.

- [ ] **Step 5: Commit Task 4**

```bash
git add src/components/production/ProductionKanbanCard.tsx src/components/production/ProductionOrderModal.tsx src/components/production/ProductionKanbanBoard.tsx
git commit -m "feat(production): build factory Kanban card, technical modal, and Odoo-aligned board"
```

---

### Task 5: Dedicated Marcenaria PWA Route (`/producao`), Manifest, Service Worker & Version Bump

**Files:**
- Create: `public/production-icon.svg`
- Create: `public/producao-manifest.webmanifest`
- Create: `src/app/producao/layout.tsx`
- Create: `src/app/producao/page.tsx`
- Modify: `public/sw.js`
- Modify: `package.json`
- Modify: `src/config/site.ts`

- [ ] **Step 1: Create `public/production-icon.svg` & `public/producao-manifest.webmanifest`**

Manifesto dedicado:
- `id: "/producao"`
- `name: "Totem Pro Produção — Marcenaria CNC"`
- `short_name: "Marcenaria CNC"`
- `start_url: "/producao"`
- `scope: "/producao"`
- `display: "standalone"`
- Ícones apontando para `/production-icon.svg` e `/icons/icon-192.png` / `/icons/icon-512.png`.

- [ ] **Step 2: Create `src/app/producao/layout.tsx` & update `public/sw.js`**

- `layout.tsx` define metadata/manifest `/producao-manifest.webmanifest`, título `"Totem Produção — Marcenaria CNC"` e `viewportFit: "cover"`.
- Em `public/sw.js`: atualizar `CACHE_NAME` para `"totem-pro-pwa-v3.6.7"`, incluir `"/producao-manifest.webmanifest"` e `"/production-icon.svg"` em `STATIC_ASSETS`, e no `notificationclick` focar/abrir `/producao` quando a notificação vier da origem de produção.

- [ ] **Step 3: Create `src/app/producao/page.tsx`**

Implementar tela completa do PWA da Marcenaria:
- Verifica sessão em `GET /api/production/auth`.
- Se não autenticado: exibe tela de acesso limpa do Chão de Fábrica com input para **PIN da Oficina** + campo opcional **Nome do Marceneiro/Operador** (salvo em `localStorage` para carimbar comentários/movimentações), toggle Claro/Escuro, instalação PWA disponível e zero referências ou links ao `/admin`.
- Se autenticado: carrega `GET /api/production/orders` com cache offline em `localStorage` (`totem_production_orders_offline_cache`), auto-sync silencioso por assinatura a cada `20s`, Wake Lock (`Tela Sempre Acesa`), alerta sonoro WebAudio quando entra novo card para corte, botão de instalação PWA (e modal explicativo iOS/Android/Chrome), filtro opcional `Entregues Recentes`, botão `Sair`, e atalho discreto `Voltar ao Escritório (/admin)` exibido **somente** quando `canOpenAdmin === true`.

- [ ] **Step 4: Bump version `3.6.6` ➔ `3.6.7` in `package.json` & `src/config/site.ts` and check build**

Run: `npx tsc --noEmit && npm run build`
Expected: PASS com rota `/producao` compilada e sem erros.

- [ ] **Step 5: Commit Task 5**

```bash
git add public/production-icon.svg public/producao-manifest.webmanifest public/sw.js package.json src/config/site.ts src/app/producao/
git commit -m "feat(pwa): add dedicated /producao marcenaria PWA with PIN login and manifest (v3.6.7)"
```

---

### Task 6: Refactor Office Orders UI/UX (`/admin`) & Integrate Shared Technical Card Clarity

**Files:**
- Modify: `src/app/admin/page.tsx`
- Modify: `src/components/admin/OrdersTrelloKanbanBoard.tsx`
- Modify: `src/app/globals.css`

**Scope & Constraints:**
- Preservar integralmente todos os handlers, nomes de funções, estados de URL (`tab`, `status`, `view`, `q`, `expanded`, `modalOrder`, `editOrder`), cálculos Mercado Pago, Remarketing, Correios CWS, Vouchers, Edição completa, Visualizador 3D, AdsLeadsPanel e LiveInProgressCarts.
- Aplicar melhorias descritas na Análise de 10 Pontos e Seção 6 da Spec:
  1. **Botão e Modal/Hub "PWA Marcenaria (/producao)" na barra do Escritório**: consulta `GET /api/admin/production-config`, mostra link instalável `/producao` com botão Copiar/Abrir, e permite ao admin visualizar e atualizar o PIN da Marcenaria via `POST /api/admin/production-config`.
  2. **Barra de Comando & Filtros Agrupados (`src/app/admin/page.tsx`)**:
     - Glassmorphism sutil (`backdrop-blur-md`), alternador de visão com labels claros (`Lista Executiva` / `Visão Detalhada` / `Quadro Kanban`), agrupamento visual limpo nas pílulas de status (`Todos` & `ADS` | `Comercial & Pagto` | `Fábrica & Expedição`), melhor proporção entre campo de busca e botões `Comercial & Remarketing` + `Calculadora Cartão MP`.
  3. **Cards Refinados na Lista Executiva (`simplified`) & Detalhada (`detailed`)**:
     - Usar `extractColorSwatch` e `extractProductionCardSummary` para destacar nitidamente no próprio card da lista do escritório: foto em miniatura, **badge de quantidade** (`2 UN.` quando `> 1`), **cor com swatch visual**, **tela** e **impressora**, sem poluir nem cortar com texto amontoado ao lado do preço/status.
     - Coluna direita com valor, badge Mercado Pago (`Cartão • Link Expirado` / `PIX • Pago`) e ações (`Detalhes`, `O.P.`, `Etiqueta`, `Confirmar`/`Recuperar`, `Cobrança`, Compartilhar/Editar/Excluir) alinhados com folga em notebook, tablet e mobile (`48px` touch comfort no mobile).
  4. **Atualização visual de `OrdersTrelloKanbanBoard.tsx` + compatibilidade `.admin-light` em `src/app/globals.css`**:
     - Incorporar nos cards do Kanban interno do escritório o bloco claro (Quantidade em destaque + Swatch de Cor + Tela + Impressora + Entrega), mantendo lá os valores `R$` e atalhos financeiros que são do escritório, e ajustar seletores `.admin-light` em `globals.css` para que o Tema Claro fique cristalino em todos os novos badges e faixas glass.

- [ ] **Step 1: Read exact target line slices in `src/app/admin/page.tsx` and `src/components/admin/OrdersTrelloKanbanBoard.tsx` before editing**

Confirmar exatidão dos trechos de estado, barra superior de Pedidos (linhas ~3177–3392) e card da Lista Simplificada (linhas ~3646–3990).

- [ ] **Step 2: Add Production PWA & PIN management state/modal + refactor Office toolbar & simplified order cards in `src/app/admin/page.tsx`**

Implementar integração com `/api/admin/production-config`, barra agrupada e cards refinados usando `extractProductionCardSummary` e `extractColorSwatch` sem remover nenhum botão ou regra existente.

- [ ] **Step 3: Upgrade `src/components/admin/OrdersTrelloKanbanBoard.tsx` cards and update `.admin-light` styles in `src/app/globals.css`**

Reutilizar `extractProductionCardSummary` e `extractColorSwatch` nos cards do Kanban do escritório e assegurar contraste perfeito em Tema Claro e Escuro.

- [ ] **Step 4: Run TypeScript & Production Build check**

Run: `npx tsc --noEmit && npm run build`
Expected: EXIT 0 sem erros de tipos ou build.

- [ ] **Step 5: Commit Task 6**

```bash
git add src/app/admin/page.tsx src/components/admin/OrdersTrelloKanbanBoard.tsx src/app/globals.css
git commit -m "feat(admin): refactor office orders UI/UX and integrate marcenaria PWA PIN controls"
```

---

### Task 7: Final Automated Suite, Regression Check & Live E2E Verification

**Files:**
- Verify: `scripts/validate-production-pwa.ts`
- Run existing repo checks + build + live browser/HTTP E2E verification

- [ ] **Step 1: Run full unit & security validation script**

Run: `npx tsx scripts/validate-production-pwa.ts`
Expected: 100% PASS em todos os testes de estágio, isolamento de token, sanitização anti-vazamento e merge de edição.

- [ ] **Step 2: Run existing project verification scripts & build**

Run: `npm test && npx tsc --noEmit && npm run build`
Expected: EXIT 0 em `validate-receipts-precision.ts`, checagem estrita de tipos e `next build`.

- [ ] **Step 3: Live E2E Verification in running Next.js server**

- Subir servidor local (`npm run dev` ou `npm run start`), abrir navegador real (subagente browser / Playwright ou Chrome DevTools) ou executar validação E2E real:
  1. Verificar `GET /producao-manifest.webmanifest` HTTP 200 e JSON válido.
  2. Acessar `/producao` -> validar tela de login por PIN -> logar com PIN da marcenaria -> validar que todas as colunas Odoo aparecem sem nenhum valor `R$`, sem botão excluir, e que os cards mostram foto, quantidade em destaque, cliente, modelo do gabinete, cor com swatch, modelo da tela e modelo da impressora sem precisar clicar para abrir.
  3. Validar no servidor que o cookie da marcenaria recebe `401/403` ao tentar `GET /api/admin/orders`.
  4. Testar mover card no `/producao` (ex.: `Pré-produção` ➔ `Em Produção`), verificar persistência via `GET /api/production/orders` e refletindo no `/admin` (`status: in_production`), e depois restaurar o pedido teste ao estado original para não sujar dados reais de produção!
  5. Testar `/admin?tab=orders` em Desktop e Mobile verificando a UI/UX refatorada, Tema Claro/Escuro, e modal de gestão do PIN + atalho para `/producao`.

- [ ] **Step 4: Commit any test refinements and verify clean final git status**

Run: `git status -s`
Expected: Apenas alterações intencionais do escopo deste projeto commitadas na branch `develop`.

---

## Plan Self-Review

1. **Cobertura da Spec:** Todos os requisitos da spec (`Seção 2` segurança/PIN em `app_settings`, `Seção 3` 6 colunas Odoo e trava anti-corte, `Seção 4` DTO sanitizado sem preços e sem PII, `Seção 5` card Zero-Click + modal técnico + PWA `/producao`, `Seção 6` refatoração UI/UX do Escritório `/admin` + gerenciador de PIN, `Seção 7` testes e E2E) estão cobertos nas Tasks 1–7.
2. **Sem placeholders:** Todas as assinaturas, nomes de rotas, arquivos e comandos estão definidos concretamente.
3. **Consistência de Tipos e Nomes:** `ProductionStageKey`, `resolveOrderProductionStage`, `sanitizeOrderForProduction`, `mergeProductionExecutionPatch`, `extractProductionCardSummary`, `PRODUCTION_COOKIE_NAME`, `verifyWorkshopPin` mantêm exatamente os mesmos nomes em todas as tasks.
4. **Foco de Revisão (Review Focus):** Todos os 5 modos de falha mapeados possuem passos explícitos com código/assertions nas Tasks 1, 2, 3 e 7.
5. **Proporcionalidade:** Documento enxuto e acionável focado em arquitetura, assinaturas e validações.
