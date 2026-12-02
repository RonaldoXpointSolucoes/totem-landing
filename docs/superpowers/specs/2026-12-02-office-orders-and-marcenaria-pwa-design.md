# Especificação Arquitetural e UI/UX: Dual-View de Pedidos (Escritório `/admin` Refatorado + PWA Exclusivo da Marcenaria `/producao`)

**Data:** 2026-12-02  
**Branch alvo:** `develop`  
**Escopo:** Separação operacional segura e sincronizada entre a **Área de Gestão do Escritório (`/admin`)** e um **PWA Exclusivo para a Marcenaria / Chão de Fábrica (`/producao`)**, com evolução visual SaaS Premium, cards de chão de fábrica inspirados no fluxo Odoo (`Projetar` ➔ `Pré-produção` ➔ `Em produção` ➔ `Disponível Coleta` / `Retirada no Local` ➔ `Despachado`) e leitura técnica instantânea (*Zero-Click*).

---

## 1. Visão Geral e Objetivos

O painel de pedidos de `totem.xpointsolucoes.com.br` passa a atender com clareza e isolamento suas **duas finalidades reais**:

1. **Área do Escritório (`/admin?tab=orders`)**:
   - Mantém **100%** dos recursos comerciais, financeiros, fiscais e de pós-venda já existentes (Mercado Pago, Calculadora Cartão 100% PIX, Remarketing Comercial, Etiquetas Correios CWS, Pedidos Ao Vivo / ADS, Edição Completa de Itens/Adicionais, Equipe & Vendedores, Analytics e Catálogo).
   - Recebe **refatoração UI/UX** seguindo a skill `ui-ux-enhancement` (hierarquia visual mais limpa, barra de ferramentas agrupada por função, cards da Lista Simplificada e Visão Detalhada mais legíveis, zero colisões responsivas e suporte total a Modo Escuro + Tema Claro `.admin-light`), além de atalho direto para abrir/gerenciar o PWA da Marcenaria e o PIN da oficina.

2. **PWA Exclusivo da Marcenaria (`/producao`)**:
   - Rota, layout, manifesto WebAPK (`/producao-manifest.webmanifest`) e ícone próprios, instalável separadamente em tablets, celulares e TVs do chão de fábrica.
   - Acesso via **PIN/Senha fixa da Marcenaria** (sem exigir conta Google corporativa), gerando sessão estritamente isolada (`role: "production"`).
   - **Isolamento Financeiro e Administrativo Estrito**: a Marcenaria nunca recebe valores monetários (`R$`), dados Mercado Pago, leads ADS, links de cobrança, gestão de equipe/vendedores, nem permissão de excluir pedido.
   - **Quadro Kanban Estilo Trello Orientado à Oficina**: colunas espelhando o fluxo real da marcenaria com sincronização bidirecional segura em tempo real com os status do escritório e cards estruturados com **foto do produto**, **quantidade em mega destaque**, **cliente**, **modelo do gabinete**, **cor especificada + swatch**, **modelo da tela/monitor**, **modelo da impressora**, **leitor/pinpad/montagem** e **alertas técnicos CNC** visíveis sem precisar abrir o card.

---

## 2. Arquitetura de Segurança, Sessão e Persistência

### 2.1. Sessão e Isolamento de Papéis (`src/lib/auth/session.ts` + `/api/production/auth`)
- O sistema passa a reconhecer explicitamente o papel isolado `"production"` além de `"admin"` e `"seller"`:
  - Cookie exclusivo da oficina: `totem_production_token` (HTTP-only, `SameSite=Lax`, válido por 30 dias para evitar deslogar o tablet da bancada toda semana, renovável no login).
  - Payload assinado/validado contendo `{ role: "production", operatorLabel: "Marcenaria CNC", issuedAt, expiresAt }` (assinatura HMAC SHA-256 ou segredo dedicado server-side usando `PRODUCTION_SESSION_SECRET` / derivado da chave de servidor, nunca reutilizando `LEGACY_SECRET` administrativo).
- **Regra Estrita de Fronteira de Acesso**:
  - `verifyAdminAuth()` (em todas as rotas `/api/admin/*`) **nunca** aceita `totem_production_token`. Se um operador tentar abrir `/admin`, verá apenas a tela de login administrativa.
  - `verifyProductionAuth()` (em todas as rotas `/api/production/*`) aceita um `totem_production_token` válido **OU** uma sessão `"admin"` autenticada (permitindo que o administrador no escritório abra `/producao` em 1 clique para auditar o quadro da fábrica sem perder seu login).

### 2.2. Configuração Persistente do PIN da Oficina (`src/lib/production/productionConfig.ts`)
- Segue exatamente o padrão já consolidado em `src/modules/shipping/correiosSettingsPersistence.ts`, persistindo na coleção `app_settings` do Appwrite (`totem_db`) sob o documento `documentId = "production_workshop_config"`:
  ```ts
  export interface ProductionWorkshopConfig {
    pin: string;          // Default fallback: process.env.PRODUCTION_PIN || "cnc2026"
    boardTitle: string;   // Default: "Linha de Produção — Marcenaria CNC"
    updatedAt: string;
    updatedBy?: string;
  }
  ```
- **API Administrativa** `GET/POST /api/admin/production-config` (protegida por `verifyAdminAuth()`):
  - `GET`: retorna o PIN atual da marcenaria e metadados para que o administrador possa visualizar, copiar e compartilhar com a oficina dentro do `/admin`.
  - `POST`: permite ao administrador alterar o PIN da marcenaria (mínimo 4 caracteres), persistindo no Appwrite (`app_settings`) para sobreviver a qualquer redeploy no Coolify.
- **API da Marcenaria** `GET/POST/DELETE /api/production/auth`:
  - `POST`: recebe `{ pin, operatorName? }`, compara com o PIN configurado (via comparação segura) e grava `totem_production_token` + opcionalmente cookie não-sensível ou retorno com `operatorName` padrão para registros de comentários/checklist. Nunca retorna o PIN para o cliente em `GET`.
  - `GET`: verifica se `totem_production_token` ou sessão admin está ativa (`{ ok, authenticated, role: "production" | "admin", operatorName }`).
  - `DELETE`: encerra a sessão da marcenaria removendo `totem_production_token`.

---

## 3. Fluxo de Colunas, Sincronização e Trava Anti-Prejuízo

### 3.1. Mapeamento Bidirecional de Colunas (`src/lib/production/productionStages.ts`)
O quadro `/producao` apresenta **6 colunas operacionais** alinhadas ao processo real da fábrica:

| Ordem | Chave `ProductionStageKey` | Título na Marcenaria (`/producao`) | Origem / Mapeamento no Pedido (`orders.status`) | Comportamento ao Mover para esta Coluna |
| :---: | :--- | :--- | :--- | :--- |
| 1 | `design` | **Projetar / Análise CNC** | `awaiting_custom_analysis`, `custom_approved` ou pedido `paid` com `executionOrder.productionStage === "design"` | Se ainda é orçamento customizado (`CUST-`), mantém `status`; se já é pedido pago, mantém `status = "paid"` com `productionStage = "design"` |
| 2 | `pre_production` | **Pré-produção (Fila)** | `paid` (e sem `productionStage === "design"`) | Atualiza `status = "paid"` e `productionStage = "pre_production"` *(somente se pago)* |
| 3 | `in_production` | **Em Produção (CNC)** | `in_production` | Atualiza `status = "in_production"` e `productionStage = "in_production"` *(somente se pago)* |
| 4 | `ready_collection` | **Disponível — Coleta** | `ready` com `productionStage === "ready_collection"` (ou frete Correios/Transportadora) | Atualiza `status = "ready"` e `productionStage = "ready_collection"` |
| 5 | `ready_pickup` | **Retirada no Local** | `ready` com `productionStage === "ready_pickup"` (ou frete Retirada na Fábrica) | Atualiza `status = "ready"` e `productionStage = "ready_pickup"` |
| 6 | `dispatched` | **Despachado / Entrega** | `shipped` *(e `delivered` quando toggle "Mostrar Entregues" estiver ligado)* | Atualiza `status = "shipped"` e `productionStage = "dispatched"` |

### 3.2. Regras de Proteção Financeira e Integridade
1. **Exclusão de Pedidos Não Pagos / Cancelados**:
   - Pedidos com `status` igual a `"awaiting_payment"`, `"cancelled"` ou `"custom_rejected"` são **filtrados no servidor** em `GET /api/production/orders` e nunca entram nas colunas da marcenaria.
2. **Bloqueio de Corte em Orçamento Não Pago (`CUST-...`)**:
   - Um pedido sob medida (`awaiting_custom_analysis` ou `custom_approved`) só pode ser exibido na coluna 1 (`Projetar / Análise CNC`) com badge claro **`ORÇAMENTO — NÃO CORTAR ATÉ PAGAMENTO`**.
   - Tentativas de mover um pedido cujo pagamento **não** esteja confirmado (`payment.status !== "paid"` e `status` fora de `["paid", "in_production", "ready", "shipped", "delivered"]`) para `pre_production`, `in_production`, `ready_collection`, `ready_pickup` ou `dispatched` são **bloqueadas pelo backend** (`HTTP 409`) retornando mensagem explicativa.
   - A API da marcenaria **nunca** cria nem altera pagamento para `"paid"`.
3. **Resolução Automática de Coleta vs. Retirada**:
   - Quando o escritório altera um pedido para `status = "ready"` sem `productionStage` pré-definido em `ready_collection`/`ready_pickup`, `resolveOrderProductionStage()` inspeciona `shipping_method.id` e `shipping_method.name`: se indicar retirada (`retirada`, `fábrica`, `local`), posiciona em **Retirada no Local**; caso contrário, em **Disponível — Coleta**.

---

## 4. Sanitização Estrita de Payload (`/api/production/orders` e `/api/production/orders/[id]`)

### 4.1. Contrato do DTO de Produção (`SanitizedProductionOrder`)
Implementado no helper puro `sanitizeOrderForProduction(rawOrder)` em `src/lib/production/sanitizeOrderForProduction.ts`:
- **Campos REMOVIDOS antes da resposta HTTP**:
  - Do pedido (financeiros e contato privado): `subtotal_cents`, `shipping_cents`, `total_cents`, `discount_cents`, `coupon_code`, `payment`, `gateway_diagnosis`, `payment_history`, `last_gateway_diag`, `customer_payment_url`, `customer_document`, `customer_email`, `customer_whatsapp`, `delivery_address_json` bruto e `manufacturing_sheet_json` bruto *(alinhado à regra já aplicada em `ProductionOrderPrintModal`: fábrica não recebe valores monetários, CPF/CNPJ, e-mail nem telefone/WhatsApp do cliente)*.
  - De cada item (`items[]`): `unit_price_cents`, `subtotal_cents`.
  - Dos subitens de Kit e Checklist (`kit_items_snapshot[]`, `delivery_checklist[]`): campo `priceCents` removido.
  - Do método de entrega (`shipping_method`): `priceCents` removido.
  - Do endereço (`delivery_address`): remove `additionalCharges`, `discountCents`, `couponCode`, `paymentMethod`, `paymentHistory`, `lastGatewayDiag`.
  - Das impressões (`printOverrides`): mantém apenas campos técnicos e textuais sem valores monetários.
- **Campos PRESERVADOS para operação completa de bancada**:
  - `$id`, `order_number`, `status`, `$createdAt`, `is_custom_quote`, `is_payment_confirmed`.
  - `customer_name` e endereço técnico para conferência de embalagem e impressão da O.P. A4 (`street`, `number`, `complement`, `neighborhood`, `city`, `state`, `cep`).
  - `shipping_method`: `{ id, name, carrier, deliveryDaysMin, deliveryDaysMax }` (para saber se é Retirada, SEDEX, PAC ou Transportadora).
  - `items[]`: `{ $id, cabinet_name, color_name, monitor_name, printer_name, reader_name, quantity, is_kit, has_monitor_in_kit, has_printer_in_kit, kit_items_snapshot (sem priceCents), delivery_checklist (sem priceCents) }`.
  - `manufacturing_sheets[]`: dimensões em mm, recortes VESA, rasgo de impressora, janela de leitor, ventilação, serviço de montagem, `customizationNotes`, `isCustomMonitor`, `customDimensions`, `itemAttachments`.
  - `execution_order`: `priority`, `technicianName`, `deadlineDate`, `technicalHtml`, `technicalSummary`, `attachments`, `checklist`, `trelloCard`, `productionStage`, `productionUpdatedAt`, `productionUpdatedBy`, `printOverrides`.

### 4.2. Rotas de API da Marcenaria
- `GET /api/production/orders`:
  - Autenticação: `verifyProductionAuth()`.
  - Parâmetros opcionais: `?includeDelivered=1`.
  - Retorna pedidos elegíveis sanitizados + `stageCounts` das 6 colunas + flag booleana `canOpenAdmin` (verdadeira somente se o usuário autenticado também for admin).
- `PATCH /api/production/orders/[id]`:
  - Autenticação: `verifyProductionAuth()`.
  - Aceita apenas mutações seguras de chão de fábrica:
    - `productionStage`: `"design" | "pre_production" | "in_production" | "ready_collection" | "ready_pickup" | "dispatched"` (com validação anti-corte de pedido não pago).
    - `trelloCard` / `executionOrder`: checklist de bancada, comentários internos da oficina, operador responsável, prioridade operacional (`normal | high | urgent`), data meta, capa, etiquetas de produção e anexos técnicos da execução.
    - Nunca permite alterar preço, itens faturados, cliente, frete pago ou excluir registro.
  - Registra evento no `ecosystemLogger` (`category: "orders"`, `actor: operatorName || "Marcenaria PWA"`).
- `POST /api/production/media`:
  - Autenticação: `verifyProductionAuth()`.
  - Reaproveita o mesmo upload seguro ao bucket `order_execution_media` do Appwrite (usado em `OrderExecutionEditor` / `/api/admin/orders/media`) sem expor rota `/api/admin/*` ao token da produção.

---

## 5. UX/UI de Excelência: Card "Zero-Click" da Marcenaria & Modal Técnico

### 5.1. Anexos Requeridos em Cada Card (`src/components/production/ProductionKanbanCard.tsx`)
Sem precisar clicar para entrar no card, o marceneiro enxerga em 1 olhada:
1. **Cabeçalho de Alerta & Quantidade**:
   - **Badge Gigante de Quantidade** no canto superior esquerdo:
     - Se `totalQty === 1`: badge sólido nítido **`1 UN.`**
     - Se `totalQty > 1`: badge grande de alto contraste âmbar/rosa **`🔥 2 UNIDADES!`** / **`🔥 4 UNIDADES!`** (evita erro clássico de cortar só 1 unidade quando o cliente comprou 2+!).
   - Número curto do pedido (`#...`) + Data de entrada (`DD/MM`) + Selo SLA (`Meta DD/MM` / `Vence Hoje` / `Atrasado`).
   - Faixa de **Alerta CNC** quando houver `ATENÇÃO CNC / SOB MEDIDA / OBS DO CLIENTE / FOTO ANEXA`.
2. **Bloco Visual Produto + Cliente**:
   - **Foto real ampliada (`72×72px` a `80×80px`)** do gabinete escolhido na cor correspondente (Piso, Parede ou Balcão + Branco/Preto/Bicolor), com clique direto para **zoom em tela cheia**. Se houver fotos anexadas na O.S. ou nos itens (`itemAttachments` / `executionOrder.attachments`), exibe mini-pílula clicável **`📷 N foto(s) cliente`**.
   - **Nome completo do cliente** em destaque (`font-black text-white text-sm sm:text-[15px] leading-snug`) + Cidade/UF.
   - **Modelo do Gabinete** explícito (ex: `Gabinete de Piso Pedestal`, `Gabinete de Parede Slim`, `Gabinete de Balcão Expresso` + selo `Só Gabinete` / `Kit Parcial` / `Kit Completo` / `⚙️ 100% Montado`).
3. **Grade Técnica Fixa (4 Blocos Legíveis Sem Abrir o Card)** *(evolução direta da Print 2 do Odoo)*:
   - 🎨 **COR**: Swatch visual fiel (Branco `#f8fafc`, Preto `#18181b`, Bicolor metade preto + metade branco, ou Especial) + nome limpo sem `(MaDeFibra BP)`.
   - 🖥️ **TELA / MONITOR**: Nome claro do monitor ou kit All-in-One (ex: `Grasep 21,5" Touch`, `Dell 24"`, `Philips 23.8"`), com destaque vermelho **`🚫 SEM TELA — Corte p/ Monitor Cliente`** quando removido do kit ou indicador **`📐 SOB MEDIDA`** + resumo de recorte quando personalizado.
   - 🖨️ **IMPRESSORA**: Nome claro da impressora (ex: `VT-8360 80mm`, `Epson TM-T20X`, `Control iD`, `Tomate`) ou destaque **`SEM IMPRESSORA`** / **`Suporte Impressora Cliente`**.
   - 🔌 **LEITOR / PINPAD / OBSERVAÇÃO CHAVE**: Modelo do leitor (`Leitor 2D Fixo`, `Sem espaço Pinpad`, etc.) + trecho visível de observação técnica se o cliente ou o escritório deixou instrução de corte.
4. **Rodapé de Ação de Bancada**:
   - Badge de Logística de fácil leitura (**`🏠 RETIRADA NO LOCAL`** em índigo/esmeralda vs **`📦 CORREIOS / COLETA`** em ciano/âmbar).
   - Barra de progresso do **Checklist de Bancada** (`☑ 2/5 • 40%`), contagem de comentários e botões grandes ergonômicos:
     - **`🖨️ O.P. A4`** (abre [`ProductionOrderPrintModal`](file:///C:/Users/NOTE-(FORM)02JUL26/Documents/Projetos/Antigravity/Totem-Landing/src/components/admin/ProductionOrderPrintModal.tsx) sem valores monetários)
     - **`Ficha`** (abre a gaveta/modal da O.S. completa sem preços)
     - Botões rápidos **`◀`** e **`Avançar ▶`** para mover de coluna com um toque no celular/tablet, além do **Arrastar & Soltar (Drag & Drop)** estilo Trello no Desktop/Tablet.

*(Observação para pedidos com múltiplos itens diferentes no mesmo pedido: o card lista o resumo de cada item distinto em blocos compactos dentro do próprio card para que nada fique oculto.)*

### 5.2. Ficha Técnica do Card (Modal/Bottom Sheet da Marcenaria Sem Preços)
Ao tocar no card:
- Exibe topo com Foto + Modelo + Quantidade + Cliente + Cor + Seletor de Coluna.
- Exibe **100% das especificações técnicas CNC** de todos os itens (dimensões mm, corte de tela, VESA, rasgo impressora, leitor, itens a entregar vs. itens **não entregar** removidos do kit).
- Exibe **Galeria Multimídia da O.S.** (fotos e vídeos do cliente + botão para o marceneiro tirar foto da peça pronta e anexar direto pelo celular via `/api/production/media`).
- **Checklist Interativo da Marcenaria**, **Responsável / Bancada**, **Comentários da Oficina** e **Impressão O.P. A4**.
- **Zero campos de valor (`R$`), pagamento, links financeiros ou botão de exclusão.**

### 5.3. PWA Instalável (`/producao` + `public/producao-manifest.webmanifest`)
- **Meta & Manifest (`src/app/producao/layout.tsx` + `public/producao-manifest.webmanifest`)**:
  - `id: "/producao"`, `start_url: "/producao"`, `scope: "/producao"`, `display: "standalone"`, nome `"Totem Produção — Marcenaria CNC"`.
  - Ícone próprio em SVG/PNG (`public/production-icon.svg` + `/icons/icon-192.png` / `icon-512.png`).
  - Atualização segura em [`public/sw.js`](file:///C:/Users/NOTE-(FORM)02JUL26/Documents/Projetos/Antigravity/Totem-Landing/public/sw.js) incrementando a versão do cache (`totem-pro-pwa-v3.6.7`) para cachear `/producao-manifest.webmanifest` e `/production-icon.svg` sem interferir nas rotas API ou no Admin.
- **Recursos de Chão de Fábrica no Header de `/producao`**:
  - Status `Ao Vivo • Sync HH:MM:SS` com polling silencioso por assinatura a cada `20s` (sem piscar cards nem perder scroll).
  - Botão **Instalar PWA Marcenaria**, **Alerta Sonoro de Novo Pedido** (chime quando entrar novo pedido para produção), **Tela Sempre Acesa (Wake Lock)** para tablets/celulares da oficina, **Modo TV Tela Cheia**, **Filtro rápido** (busca por cliente/nº, `Só Urgentes / Atenção CNC`, `Quantidade > 1`, `Cor`, `Tipo de Gabinete`, `Operador`) e alternador Claro/Escuro.
  - Mobile UX dedicado: barra horizontal fixa com abas das 6 colunas e badge de contagem para operar em uma mão no celular sem scroll horizontal forçado, além de suporte ao quadro horizontal completo em tablets e monitores.

---

## 6. Refatoração UI/UX da Tela de Pedidos do Escritório (`src/app/admin/page.tsx` + Componentes)

Sem alterar nomes de funções, fluxos de cálculo, APIs ou integrações do escritório:
1. **Header & Conexão com a Oficina**:
   - Na aba `Pedidos & Produção CNC`, adicionar botão estilizado **"🏭 PWA Marcenaria"** que abre modal/atalho rápido permitindo:
     - Abrir `/producao` em nova guia;
     - Visualizar, copiar e alterar o **PIN de Acesso da Marcenaria** (via `/api/admin/production-config`);
     - Copiar link direto de instalação (`https://totem.xpointsolucoes.com.br/producao`).
   - Renomear/esclarecer o alternador de visão para mostrar claramente o papel do escritório:
     - **`Lista Executiva`** (`simplified`) — listagem ágil do escritório;
     - **`Visão Detalhada`** (`detailed`) — cards completos abertos com financeiro, Mercado Pago, Correios e CNC;
     - **`Quadro Kanban`** (`kanban`) — board completo no escritório (integrado aos cards visuais aprimorados).
2. **Barra de Comando & Filtros por Status Mais Limpa**:
   - Reorganizar a Faixa 1 (Alternador de Visão + Busca + Ações Comerciais `Comercial & Remarketing` e `Calculadora Cartão MP`) com vidro fosco sutil (`backdrop-blur-md`), separadores limpos e melhor respiro em `1024px–1440px` (como no laptop do print 1).
   - Agrupar visualmente a Faixa 2 de filtros com micro-indicadores de categoria:
     - **Acesso Rápido**: `Todos`, `Em Andamento (Ao Vivo)`, `ADS`
     - **Comercial / Pagamento**: `Aguardando Pagto`, `Pago / Confirmado`, `Cancelado`
     - **Linha Fabril & Logística**: `Em Análise CNC`, `Orçamento Aprovado`, `Em Produção CNC`, `Pronto para Expedição`, `Despachado / Enviado`, `Entregue ao Cliente`
   - Preservar `Em Andamento (Ao Vivo)` já especificada e toda a reordenação/contadores existentes.
3. **Refinamento dos Cards da Lista Simplificada (`simplified`) e Detalhada (`detailed`)**:
   - Na **Lista Simplificada**:
     - Destacar visualmente **Quantidade + Foto do Gabinete + Cor + Tela/Impressora** em pílulas bem alinhadas e sem truncamento feio em resoluções medianas.
     - Exibir badge de gateway Mercado Pago (`PIX`, `Cartão`, `Link Expirado`, `Pago`) mais limpo e legível ao lado do valor `R$`.
     - Melhorar alinhamento da coluna direita de ações (`Detalhes`, `O.P.`, `Etiqueta`, `Confirmar`/`Recuperar`, `Cobrança`, menu secundário Compartilhar/Editar/Excluir) mantendo 48×48 ergonomia no mobile e grade limpa no desktop.
   - Compatibilidade integral garantida com **Modo Escuro** e **Modo Claro (`.admin-light` em `src/app/globals.css`)**.
4. **Atualização do Board Interno (`OrdersTrelloKanbanBoard.tsx`)**:
   - Reaproveitar o novo layout de informações técnicas claras nos cards (Foto grande, Quantidade em destaque, Cor com swatch, Tela, Impressora, Entrega) dentro do Kanban interno do escritório também, mantendo lá os valores em `R$` e ações financeiras que são exclusivas do escritório.

---

## 7. Plano de Validação & Testes

1. **Testes Unitários e de Segurança (`scripts/validate-production-pwa.ts`)**:
   - Testar `sanitizeOrderForProduction`: garantir que **nenhum** campo financeiro (`total_cents`, `subtotal_cents`, `shipping_cents`, `unit_price_cents`, `priceCents`, `discountCents`, `additionalCharges`), de pagamento (`payment`, `pixCode`, `checkoutUrl`, `gatewayStatus`) ou contato privado/fiscal (`customer_document`, `customer_email`, `customer_whatsapp`) vaza para a Marcenaria.
   - Testar filtro de elegibilidade: garantir que `awaiting_payment`, `cancelled` e `custom_rejected` retornam vazios para a Marcenaria.
   - Testar `resolveOrderProductionStage` e validação de transição:
     - Pedido `ready` + `Retirada na Fábrica` cai automaticamente em `ready_pickup`;
     - Pedido `ready` + `Correios SEDEX` cai em `ready_collection`;
     - Bloquear transição de orçamento não pago (`awaiting_custom_analysis`) para `pre_production` / `in_production` (`paid`);
     - Permitir transição completa entre as 6 colunas para pedidos pagos, atualizando `status` e `productionStage` de forma coerente.
   - Testar que `verifyAdminAuth` rejeita token `"production"`, enquanto `verifyProductionAuth` aceita token `"production"` e token `"admin"`.
2. **Verificação de Build, Lint & Versionamento**:
   - Seguir regra global de versionamento de dígito único (`3.6.6` ➔ `3.6.7`).
   - Rodar `npm test`, `npx tsx scripts/validate-production-pwa.ts`, `npx tsc --noEmit` e `npm run build` sem erros.
3. **Verificação E2E Visual em Navegador Real**:
   - Validar `/admin?tab=orders` (desktop e mobile) confirmando todos os fluxos de escritório e Tema Claro/Escuro.
   - Validar `/producao`: login com PIN da marcenaria, tentativa bloqueada de acessar `/api/admin/orders`, exibição dos 6 estágios do Kanban, arrastar/mover cards entre colunas (e sincronia imediata no `/admin`), inspeção de payload de rede confirmando zero vazamento de preços e instalação do manifesto PWA `/producao-manifest.webmanifest`.
