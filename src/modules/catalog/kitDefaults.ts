import { BarcodeReaderOption, KitSubItem, MonitorOption, PrinterOption } from "@/types/catalog";

export interface CatalogSaleSources {
  monitors?: MonitorOption[];
  printers?: PrinterOption[];
  barcodeReaders?: BarcodeReaderOption[];
  readers?: BarcodeReaderOption[];
}

/**
 * Converte equipamentos homologados avulsos (Monitores, Impressoras, Leitores) habilitados para
 * "Venda Avulsa" no catálogo em subitens selecionáveis e cobráveis (estritamente > R$ 0,00).
 */
export function resolveCatalogSaleSubItems(catalog?: CatalogSaleSources | null): KitSubItem[] {
  if (!catalog) return [];
  const items: KitSubItem[] = [];
  const seenIds = new Set<string>();

  const pushCatalogAddon = (
    raw: any,
    category: "monitor" | "printer" | "reader",
    prefix: string
  ) => {
    if (!raw || raw.active === false || isItemKit(raw)) return;
    const sale = raw.saleConfig;
    if (!sale || !sale.enabled) return;

    const salePriceCents = Math.max(0, Math.round(Number(sale.salePriceCents) || 0));
    const isPaused = Boolean(sale.paused || raw.paused);
    // Regra estrita: nunca aceitar item de venda avulsa com valor R$ 0,00
    if (salePriceCents <= 0) return;

    const id = `${prefix}${raw.id}`;
    if (seenIds.has(id)) return;
    seenIds.add(id);

    items.push({
      id,
      name: raw.displayName || `${raw.brand || ""} ${raw.model || ""}`.trim(),
      category,
      description:
        typeof raw.notes === "string" && raw.notes.trim()
          ? raw.notes.trim()
          : category === "monitor"
          ? `Equipamento físico fornecido junto com o gabinete (encaixe CNC ${raw.sizeInches ? `${raw.sizeInches}"` : "homologado"}).`
          : category === "printer"
          ? "Impressora térmica 80mm enviada junto com o gabinete."
          : "Leitor óptico enviado junto com o gabinete.",
      image: raw.image,
      priceCents: salePriceCents,
      selected: false,
      paused: isPaused,
      ...(isPaused
        ? { pausedReason: sale.pausedReason || "Sem estoque no momento" }
        : {}),
      sourceCatalogId: String(raw.id),
      sourceCategory: category,
    });
  };

  for (const mon of catalog.monitors || []) {
    pushCatalogAddon(mon, "monitor", "sale-monitor-");
  }
  for (const prt of catalog.printers || []) {
    pushCatalogAddon(prt, "printer", "sale-printer-");
  }
  for (const rdr of catalog.barcodeReaders || catalog.readers || []) {
    pushCatalogAddon(rdr, "reader", "sale-reader-");
  }

  return items;
}

export const GRASEP_DAI25T_SPECS: string[] = [
  "Marca / Linha: Grasep Maximus • Modelo: D-AI25T • Cor: Branco",
  'Tela: 21,5" Touchscreen • Resolução Full HD (1920 × 1080)',
  "Processador: Intel Core i7-3610QM (até 3,3 GHz)",
  "Memória RAM: 16 GB DDR3 1600 MHz",
  "Armazenamento Híbrido: 128 GB SSD + 500 GB HDD (628 GB combinados)",
  "Placa Gráfica: Intel HD Graphics (Integrada)",
  "Sem Fio & Rede: Wi-Fi 2,4 / 5,0 GHz (3D-M007), Bluetooth 4.2, LAN 10/100/1000 Mbps",
  "Conexões: HDMI, VGA, Áudio P2, 4× USB 2.0 (placa-mãe) e 2× USB Type-C (externas)",
  "Áudio & Vídeo: Webcam 3,0 MP, Microfone integrado, Alto-Falantes Estéreo (2× 3W / 4Ω)",
  "Fonte AC/DC: Entrada 100–240 Vac (1,6 A / 50–60 Hz) • Saída 12 Vdc / 6,5 A",
  "Itens inclusos: Fonte, Teclado, Mouse, Mousepad e Manual",
  "Sistema Operacional: Windows 10 Pro Trial (licença de avaliação)",
  "Garantia: 3 meses",
];

export const GRASEP_DAI25T_DESCRIPTION =
  "O Computador All In One Grasep Maximus 21,5\" Touchscreen Core i7 16GB (SSD 128GB + HD 500GB) D-AI25T reúne praticidade, organização e uma configuração completa em um único equipamento na cor Branca. Sua tela de 21,5\" Full HD 1920×1080 com touchscreen permite interação direta por toque para autoatendimento, PDV, recepções e escritórios.\n\nEquipado com processador Intel Core i7-3610QM (até 3,3 GHz), 16 GB de memória DDR3 1600 MHz e armazenamento híbrido de 128 GB SSD + 500 GB HDD (628 GB nominais), conta ainda com Intel HD Graphics integrada, Wi-Fi 2.4/5.0 GHz (módulo 3D-M007), Bluetooth 4.2, Ethernet Gigabit (10/100/1000 Mbps), HDMI, VGA, Áudio P2, 4× USB 2.0 + 2× USB Type-C, webcam 3,0 MP com microfone integrado e alto-falantes estéreo 2× 3 W.\n\nAcompanha fonte AC/DC (100–240 Vac / 12 Vdc 6,5 A), teclado, mouse, mousepad e manual.\n\n⚠️ AVISO IMPORTANTE: O sistema operacional instalado é o Windows 10 Pro Trial (versão de avaliação, ativação não inclusa) e o equipamento possui garantia de 3 meses.";

export const GRASEP_DAI25T_MONITOR_SUBITEM: KitSubItem = {
  id: "kit-monitor-grasep-dai25t",
  name: 'Computador All-in-One Grasep 21,5" Touch Core i7 (16GB • SSD 128GB + HD 500GB) D-AI25T',
  category: "monitor",
  description: GRASEP_DAI25T_DESCRIPTION,
  image: "/images/equipments/grasep-d-ai25t.webp",
  priceCents: 298000, // R$ 2.980,00
  selected: true,
  paused: false,
  osNotice: "Windows 10 Pro Trial (versão de avaliação)",
  warrantyInfo: "3 meses",
  specs: GRASEP_DAI25T_SPECS,
};

export const DEFAULT_KIT_SUB_ITEMS: KitSubItem[] = [
  {
    id: "kit-monitor-touch",
    name: 'Computador All-in-One Aytek 23.8" (24") Touch Core i5',
    category: "monitor",
    description:
      "Redução Significativa de Custos: Comprar monitor touchscreen e computador (ou mini PC) separadamente sai muito mais caro. No All-in-One, você tem ambos em um único investimento, economizando no hardware e na logística.\n\nProcessador: Intel Core i5 (3ª Geração) • Memória RAM: 8 GB • SSD NVMe de 256 GB • Wi-Fi integrado.",
    image:
      "https://http2.mlstatic.com/D_NQ_NP_2X_657397-MLB91414180451_092025-F-computador-allinone-238-touch-screen-intel-core-i5-3320.webp",
    priceCents: 279900, // R$ 2.799,00
    selected: false,
    paused: true,
    pausedReason: "PC AIO Aytek 24\" temporariamente sem estoque",
  },
  {
    id: "KIT-IMP-001",
    name: "IMPRESSORA PDV - VT-8360 80mm",
    category: "printer",
    description:
      "Impressora destinada à instalação interna no gabinete do totem de autoatendimento (80mm com guilhotina USB/Rede).",
    image:
      "https://http2.mlstatic.com/D_NQ_NP_2X_726297-MLB117214728732_102026-F-impressora-nao-fiscal-termica-80mm-com-guilhotina-usb-rede.webp",
    priceCents: 45000, // R$ 450,00
    selected: true,
  },
  {
    id: "KIT-COOL-002",
    name: "Kit 2 Coolers de Ventilação",
    category: "accessory",
    description:
      "Conjunto com 2 coolers para circulação de ar e refrigeração interna do totem. Auxilia na dissipação do calor gerado pelos equipamentos eletrônicos e melhora a ventilação do gabinete.",
    image:
      "https://http2.mlstatic.com/D_NQ_NP_2X_694664-MLB103480686980_012026-F-ventoinha-cooler-90x90x25-90mm-9cm-12v-020a.webp",
    priceCents: 9200, // R$ 92,00
    selected: true,
  },
  {
    id: "KIT-BOT-001",
    name: "Botão Liga/Desliga",
    category: "accessory",
    description:
      "Botão de acionamento externo para ligar e desligar o equipamento instalado dentro do totem, permitindo acesso prático ao comando sem necessidade de abrir o gabinete.",
    image:
      "https://http2.mlstatic.com/D_NQ_NP_2X_754057-MLA91647577034_092025-F.webp",
    priceCents: 3000, // R$ 30,00
    selected: true,
  },
  {
    id: "KIT-REG-001",
    name: "Régua de Energia",
    category: "accessory",
    description:
      "Régua interna para distribuição da alimentação elétrica entre os equipamentos instalados no totem, facilitando a organização e centralização das conexões de energia.",
    image:
      "https://http2.mlstatic.com/D_NQ_NP_2X_696349-MLB86240034854_062025-F-10-tomadas-barra-multipla-regua-extensao-20a-tripla.webp",
    priceCents: 4800, // R$ 48,00
    selected: true,
  },
  {
    id: "KIT-CAB-ENERGIA",
    name: "Cabo De Força Pc 2,50mm 20 Amperes 1,20 Metro",
    category: "accessory",
    description:
      "Cabo de alimentação responsável pela conexão elétrica principal do conjunto do totem à rede de energia.",
    image:
      "https://http2.mlstatic.com/D_NQ_NP_2X_974268-MLB81980140697_012025-F-cabo-de-forca-pc-250mm-20-amperes-120-metro.webp",
    priceCents: 4500, // R$ 45,00
    selected: true,
  },
  {
    id: "KIT-PAR-001",
    name: "Kit de Parafusos e Fixadores",
    category: "accessory",
    description:
      "Conjunto de parafusos, porcas e elementos de fixação necessários para instalação e acabamento dos componentes internos do gabinete.",
    image:
      "https://http2.mlstatic.com/D_NQ_NP_2X_838593-MLA95519907414_102025-F.webp",
    priceCents: 3000, // R$ 30,00
    selected: true,
  },
  {
    id: "KIT-ORG-001",
    name: "Kit Organizador de Fios",
    category: "accessory",
    description:
      "Conjunto de acessórios para organização e fixação dos cabos internos, proporcionando montagem mais limpa, segura e de fácil manutenção.",
    image:
      "https://http2.mlstatic.com/D_NQ_NP_2X_649655-MLB74109040915_012024-F-kit-100-clipes-de-cabo-organizador-de-cabos-adesivos-atacado.webp",
    priceCents: 3500, // R$ 35,00
    selected: true,
  },
  {
    id: "KIT-FIO-CON",
    name: "Kit de Fios e Conectores",
    category: "accessory",
    description:
      "Conjunto de fios, terminais e conectores utilizados na instalação dos coolers, botão liga/desliga, LED e demais conexões auxiliares necessárias à montagem interna do totem.",
    image:
      "https://http2.mlstatic.com/D_NQ_NP_2X_880026-MLB77708998554_072024-F-15-metros-fio-som-automotivo-alto-falante-100-cobre-15mm.webp",
    priceCents: 6000, // R$ 60,00
    selected: true,
  },
  {
    id: "EMB-TOTEM-001",
    name: "Embalagem para Transporte",
    category: "accessory",
    description:
      "Material de embalagem e proteção utilizado para preparar os componentes para transporte, reduzindo o risco de avarias durante o envio.",
    image:
      "https://http2.mlstatic.com/D_NQ_NP_2X_629186-MLB74239408117_012024-F-kit-10-caixas-mdf-21x16x5-tampa-articulada-convite-padrinho.webp",
    priceCents: 0,
    selected: true,
  },
  {
    id: "kit-c14",
    name: "Tomada de força Femea",
    category: "accessory",
    description: "Conector fêmea para ligação do cabo de força.",
    image:
      "https://http2.mlstatic.com/D_NQ_NP_2X_698999-MLB31067229972_062019-F-kit-6-tomada-de-painel-c14-de-forca-3-polos-10a-fonte-pc.webp",
    priceCents: 2300, // R$ 23,00
    selected: true,
  },
];

export const GRASEP_KIT_SUB_ITEMS: KitSubItem[] = [
  { ...GRASEP_DAI25T_MONITOR_SUBITEM },
  ...DEFAULT_KIT_SUB_ITEMS.slice(1).map((sub) => ({ ...sub })),
];

export function isKitSubItemPaused(sub?: Partial<KitSubItem> | null): boolean {
  return Boolean(sub?.paused);
}

export interface DeliveryChecklistItem {
  id: string;
  name: string;
  category:
    | "cabinet"
    | "monitor"
    | "printer"
    | "reader"
    | "accessory"
    | "service"
    | "cnc_cutout";
  priceCents: number;
  included: boolean; // true = ENTREGAR JUNTO COM O GABINETE, false = NÃO ENVIAR (removido pelo cliente ou apenas furação)
  quantity: number;
  badgeLabel: string;
  notes?: string;
}

export interface ResolvedKitEquipment {
  isKit: boolean;
  monitorDisplay: string;
  kitMonitorModel: string;
  printerDisplay: string;
  readerDisplay: string;
  hasReader: boolean;
  hasMonitorInKit: boolean;
  hasPrinterInKit: boolean;
  cutoutMonitorName?: string;
  cutoutPrinterName?: string;
  accessoriesSummary: string;
  kitExtraItems: string[];
  selectedItemsSummary: string;
  removedItemsSummary: string;
  includedSubItems: KitSubItem[];
  removedSubItems: KitSubItem[];
  selectedCount: number;
  totalCount: number;
  kitPriceCents: number;
}

/**
 * Verifica se a lista de subitens do Kit contém algum Monitor ativo (não pausado) e selecionado (`selected !== false`).
 */
export function doesKitIncludeMonitor(kitItems?: KitSubItem[] | null): boolean {
  if (!Array.isArray(kitItems) || kitItems.length === 0) return true;
  return kitItems.some(
    (sub) =>
      (sub.category === "monitor" ||
        sub.id === "kit-monitor-touch" ||
        sub.id.startsWith("kit-monitor")) &&
      sub.selected !== false &&
      !sub.paused
  );
}

/**
 * Verifica se a lista de subitens do Kit contém alguma Impressora ativa (não pausada) e selecionada (`selected !== false`).
 */
export function doesKitIncludePrinter(kitItems?: KitSubItem[] | null): boolean {
  if (!Array.isArray(kitItems) || kitItems.length === 0) return true;
  return kitItems.some(
    (sub) =>
      (sub.category === "printer" || sub.id === "KIT-IMP-001") &&
      sub.selected !== false &&
      !sub.paused
  );
}

export function doesKitIncludeReader(kitItems?: KitSubItem[] | null): boolean {
  if (!Array.isArray(kitItems) || kitItems.length === 0) return false;
  return kitItems.some(
    (sub) =>
      sub.category === "reader" &&
      sub.selected !== false &&
      !sub.paused
  );
}

/**
 * Identifica se uma opção de monitor/equipamento corresponde ao Kit de Montagem
 */
export function isItemKit(item?: MonitorOption | null): boolean {
  if (!item) return false;
  if (item.isKit === true) return true;
  if (item.id === "6ac6dbf90032d4f8586e") return true;

  const anyItem = item as Record<string, any>;
  const name = (item.displayName || anyItem.name || "").toLowerCase();
  const slug = (anyItem.slug || "").toLowerCase();
  const model = (item.model || "").toLowerCase();

  return name.includes("kit") || slug.includes("kit") || model.includes("kit");
}

function normalizeSubItems(list: KitSubItem[]): KitSubItem[] {
  return list.map((sub) => ({
    ...sub,
    paused: Boolean(sub.paused),
    selected: Boolean(sub.paused) ? false : sub.selected !== false,
  }));
}

/**
 * Retorna os subitens efetivos do Kit (do objeto ou os padrões caso ainda não inicializado)
 */
export function getEffectiveKitItems(item?: MonitorOption | null): KitSubItem[] {
  if (!item) return normalizeSubItems(GRASEP_KIT_SUB_ITEMS);

  // Se já possui kitItems no objeto
  if (Array.isArray(item.kitItems) && item.kitItems.length > 0) {
    return normalizeSubItems(item.kitItems);
  }

  // Tenta recuperar do campo notes se for JSON serializado
  if (item.notes && item.notes.includes("kitItems")) {
    try {
      const parsed = JSON.parse(item.notes);
      if (Array.isArray(parsed.kitItems) && parsed.kitItems.length > 0) {
        return normalizeSubItems(parsed.kitItems);
      }
    } catch (e) {}
  }

  return normalizeSubItems(DEFAULT_KIT_SUB_ITEMS);
}

/**
 * Mescla de forma segura e soberana no servidor os sub-itens enviados pelo cliente
 * com os preços oficiais de catálogo do servidor (impedindo adulteração de preço
 * mas respeitando quais itens o cliente marcou/desmarcou no Kit, por ID ou por Nome).
 */
export function mergeServerCatalogKitItems(
  catalogMonitor: MonitorOption,
  clientKitItems?: Array<{ id?: string; name?: string; selected?: boolean; category?: string }> | null,
  fullCatalog?: CatalogSaleSources | null
): MonitorOption {
  const authoritativeSubItems = getEffectiveKitItems(catalogMonitor);
  if (!Array.isArray(clientKitItems) || clientKitItems.length === 0) {
    return {
      ...catalogMonitor,
      kitItems: authoritativeSubItems.map((sub) => ({ ...sub })),
    };
  }

  const clientById = new Map<string, boolean>();
  const clientByName = new Map<string, boolean>();
  const clientByCategory = new Map<string, boolean>();
  let hasSaleAddonSelected = false;

  for (const ci of clientKitItems) {
    if (!ci) continue;
    const sel = Boolean(ci.selected);
    const idTrim = typeof ci.id === "string" ? ci.id.trim() : "";
    if (idTrim) {
      clientById.set(idTrim, sel);
      if (sel && idTrim.startsWith("sale-")) {
        hasSaleAddonSelected = true;
      }
    }
    if (typeof ci.name === "string" && ci.name.trim()) {
      clientByName.set(ci.name.trim().toLowerCase(), sel);
    }
    if (
      (ci.category === "monitor" || ci.category === "printer" || ci.category === "reader") &&
      typeof ci.selected === "boolean"
    ) {
      clientByCategory.set(ci.category, sel);
    }
  }

  const explicitZeroDisabled =
    (clientById.has("EMB-TOTEM-001") && clientById.get("EMB-TOTEM-001") === false) ||
    hasSaleAddonSelected;

  const mergedKitItems: KitSubItem[] = authoritativeSubItems.map((serverSub) => {
    if (serverSub.paused) {
      return {
        ...serverSub,
        paused: true,
        selected: false,
      };
    }

    const cleanId = (serverSub.id || "").trim();
    const cleanName = (serverSub.name || "").trim().toLowerCase();

    if ((serverSub.priceCents || 0) <= 0 && explicitZeroDisabled) {
      return {
        ...serverSub,
        selected: false,
      };
    }

    let resolvedSelected = Boolean(serverSub.selected);
    if (cleanId && clientById.has(cleanId)) {
      resolvedSelected = Boolean(clientById.get(cleanId));
    } else if (cleanName && clientByName.has(cleanName)) {
      resolvedSelected = Boolean(clientByName.get(cleanName));
    } else if (
      (serverSub.category === "monitor" ||
        serverSub.category === "printer" ||
        serverSub.category === "reader") &&
      clientByCategory.has(serverSub.category)
    ) {
      resolvedSelected = Boolean(clientByCategory.get(serverSub.category));
    }

    return {
      ...serverSub,
      selected: resolvedSelected,
    };
  });

  // Incorporar eventuais equipamentos avulsos homologados ("sale-monitor-*", "sale-printer-*", "sale-reader-*")
  const catalogSaleItems = resolveCatalogSaleSubItems(fullCatalog);
  for (const saleSub of catalogSaleItems) {
    if (saleSub.paused || (saleSub.priceCents || 0) <= 0) continue;
    if (clientById.get(saleSub.id) === true && !mergedKitItems.some((m) => m.id === saleSub.id)) {
      mergedKitItems.push({
        ...saleSub,
        selected: true,
      });
    }
  }

  const mergedTotalCents = calculateKitTotalCents(mergedKitItems);

  return {
    ...catalogMonitor,
    priceAdjustmentCents: mergedTotalCents,
    kitItems: mergedKitItems,
  };
}

/**
 * Calcula o somatório em centavos dos subitens ativos (selecionados e não pausados) do Kit
 */
export function calculateKitTotalCents(kitItems?: KitSubItem[]): number {
  if (!Array.isArray(kitItems) || kitItems.length === 0) return 0;
  return kitItems
    .filter((i) => i.selected !== false && !i.paused)
    .reduce((acc, i) => acc + (i.priceCents || 0), 0);
}

/**
 * Resolve os nomes equivalentes de Monitor, Impressora, Leitor e Acessórios quando o cliente
 * escolhe o "Kit de Montagem", respeitando rigorosamente os itens que foram marcados ou desmarcados.
 */
export function resolveKitEquipmentSummary(params: {
  monitor?: MonitorOption | null;
  kitItemsSnapshot?: KitSubItem[] | null;
  monitorName?: string | null;
  cutoutMonitorName?: string | null;
  printerName?: string | null;
  readerName?: string | null;
}): ResolvedKitEquipment {
  const rawMon = String(
    params.monitorName || params.monitor?.displayName || ""
  ).trim();
  const rawPrt = String(params.printerName || "").trim();
  const rawRdr = String(params.readerName || "").trim();

  const isEmptyLabel = (val: string) => {
    const low = val.toLowerCase();
    return (
      !low ||
      low === "nenhum" ||
      low === "nenhuma" ||
      low === "sem impressora" ||
      low === "sem impressora instalada" ||
      low === "sem leitor" ||
      low === "sem leitor frontal" ||
      low === "padrão" ||
      low === "padrao" ||
      low === "—"
    );
  };

  const isKit =
    isItemKit(params.monitor) ||
    (Array.isArray(params.kitItemsSnapshot) && params.kitItemsSnapshot.length > 0) ||
    rawMon.toLowerCase().includes("kit de montagem") ||
    rawMon.toLowerCase().includes("kit parcial") ||
    rawMon.toLowerCase().includes("kit personalizado") ||
    rawMon.toLowerCase().includes("sem monitor no kit") ||
    rawMon.toLowerCase().includes("s/ monitor no kit") ||
    rawMon.toLowerCase() === "kit" ||
    rawPrt.toLowerCase().includes("(kit)") ||
    rawPrt.toLowerCase().includes("no kit");

  if (!isKit) {
    return {
      isKit: false,
      monitorDisplay: rawMon || "Nenhum",
      kitMonitorModel: rawMon || "Nenhum",
      printerDisplay: !isEmptyLabel(rawPrt) ? rawPrt : "Sem impressora",
      readerDisplay: !isEmptyLabel(rawRdr) ? rawRdr : "Sem leitor",
      hasReader: !isEmptyLabel(rawRdr),
      hasMonitorInKit: Boolean(rawMon && !isEmptyLabel(rawMon)),
      hasPrinterInKit: !isEmptyLabel(rawPrt),
      accessoriesSummary: "",
      kitExtraItems: [],
      selectedItemsSummary: "",
      removedItemsSummary: "",
      includedSubItems: [],
      removedSubItems: [],
      selectedCount: 0,
      totalCount: 0,
      kitPriceCents: 0,
    };
  }

  const effectiveSourceItems: KitSubItem[] =
    Array.isArray(params.kitItemsSnapshot) && params.kitItemsSnapshot.length > 0
      ? params.kitItemsSnapshot
      : getEffectiveKitItems(params.monitor);

  const hasExplicitKitObject = Boolean(
    (Array.isArray(params.kitItemsSnapshot) && params.kitItemsSnapshot.length > 0) ||
      (params.monitor && Array.isArray(params.monitor.kitItems) && params.monitor.kitItems.length > 0)
  );

  // Caso não tenhamos o array explícito (ex: leitura apenas de strings salvas em order_items),
  // inferimos se o monitor ou impressora foram marcados como removidos no texto salvo:
  const rawMonLower = rawMon.toLowerCase();
  const rawPrtLower = rawPrt.toLowerCase();
  const textIndicatesNoMonitor =
    rawMonLower.includes("sem monitor") ||
    rawMonLower.includes("s/ monitor") ||
    rawMonLower.includes("sem tela") ||
    rawMonLower.includes("não incluso") ||
    rawMonLower.includes("nao incluso") ||
    rawMonLower.includes("removido") ||
    rawMonLower.includes("desmarcado");
  const textIndicatesNoPrinter =
    rawPrtLower.includes("não inclusa") ||
    rawPrtLower.includes("nao inclusa") ||
    rawPrtLower.includes("removida") ||
    rawPrtLower.includes("desmarcada") ||
    rawPrtLower.includes("sem impressora") ||
    rawPrtLower.includes("s/ impressora");

  const kitItems: KitSubItem[] = hasExplicitKitObject
    ? effectiveSourceItems
    : effectiveSourceItems.map((sub) => {
        if (sub.category === "monitor" && textIndicatesNoMonitor) {
          return { ...sub, selected: false };
        }
        if (sub.category === "printer" && textIndicatesNoPrinter) {
          return { ...sub, selected: false };
        }
        return sub;
      });

  const selectedSubItems = kitItems.filter((i) => i.selected !== false && !i.paused);
  const removedSubItems = kitItems.filter((i) => i.selected === false || Boolean(i.paused));
  const monSub = selectedSubItems.find(
    (i) =>
      i.category === "monitor" ||
      i.id === "kit-monitor-touch" ||
      i.id.startsWith("kit-monitor")
  );
  const prtSub = selectedSubItems.find((i) => i.category === "printer" || i.id === "KIT-IMP-001");
  const rdrSub = selectedSubItems.find((i) => i.category === "reader");
  const accSubs = selectedSubItems.filter((i) => i.category === "accessory");

  const accessoriesSummary = accSubs.map((a) => a.name).join(" + ");
  const selectedItemsSummary = selectedSubItems.map((s) => s.name).join(" + ");
  const removedItemsSummary = removedSubItems.map((s) => s.name).join(" + ");

  const hasMonitorInKit = Boolean(monSub);
  const hasPrinterInKit = Boolean(prtSub);

  // Extrai o monitor que o cliente informou para furação CNC quando o monitor do Kit foi desabilitado
  let cutoutMonitorName = String(
    params.cutoutMonitorName || params.monitor?.cutoutMonitor?.displayName || ""
  ).trim();
  if (!cutoutMonitorName && !hasMonitorInKit && rawMon) {
    const matchPrefixMon = rawMon.match(/^(.+?)\s*\(Fura[çc][ãa]o no Gabinete/i);
    const matchFuracao = rawMon.match(/Fura[çc][ãa]o(?:\s+CNC)?\s+p\/\s*([^•)]+)/i);
    if (matchPrefixMon && matchPrefixMon[1]) {
      cutoutMonitorName = matchPrefixMon[1].trim();
    } else if (matchFuracao && matchFuracao[1]) {
      cutoutMonitorName = matchFuracao[1].trim();
    }
  }

  // Extrai a impressora que o cliente informou para recorte/suporte CNC quando a impressora do Kit foi desabilitada
  let cutoutPrinterName = "";
  if (!hasPrinterInKit && rawPrt && !isEmptyLabel(rawPrt)) {
    const matchPrefixPrt = rawPrt.match(/^(.+?)\s*\((?:Suporte|Fura[çc][ãa]o)/i);
    const matchSuporte = rawPrt.match(/(?:Suporte|Recorte|Fura[çc][ãa]o)(?:\s+CNC)?\s+p\/\s*(.+)$/i);
    if (matchPrefixPrt && matchPrefixPrt[1]) {
      cutoutPrinterName = matchPrefixPrt[1].trim();
    } else if (matchSuporte && matchSuporte[1]) {
      cutoutPrinterName = matchSuporte[1].trim();
    } else if (
      !rawPrtLower.includes("não inclusa") &&
      !rawPrtLower.includes("nao inclusa") &&
      !rawPrtLower.includes("removida") &&
      !rawPrtLower.includes("inclusa no kit")
    ) {
      cutoutPrinterName = rawPrt;
    }
  }

  const kitMonitorModel = hasMonitorInKit
    ? monSub?.name || 'Computador All-in-One Touch 23.8" Core i5'
    : cutoutMonitorName
    ? `${cutoutMonitorName} (Furação CNC p/ Monitor do Cliente • S/ Monitor no Kit)`
    : "NÃO INCLUSO (Removido do Kit pelo Cliente)";

  const kitPrinterModel = hasPrinterInKit
    ? prtSub?.name || "IMPRESSORA PDV - VT-8360 80mm"
    : cutoutPrinterName
    ? `${cutoutPrinterName} (Suporte CNC p/ Impressora do Cliente • S/ Impressora no Kit)`
    : "NÃO INCLUSA (Removida do Kit pelo Cliente)";

  const kitReaderModel = rdrSub?.name || "";

  let monitorDisplay: string;
  if (hasMonitorInKit) {
    monitorDisplay = `Kit de Montagem — ${kitMonitorModel}`;
  } else if (accSubs.length > 0 || hasPrinterInKit) {
    monitorDisplay = cutoutMonitorName
      ? `${cutoutMonitorName} (Furação no Gabinete • Kit Parcial ${selectedSubItems.length}/${kitItems.length} itens)`
      : `Kit Parcial (${selectedSubItems.length}/${kitItems.length} itens) — SEM MONITOR TOUCH (Removido pelo Cliente)`;
  } else {
    monitorDisplay = "Kit de Montagem (Sem itens selecionados)";
  }

  const printerDisplay = hasPrinterInKit
    ? kitPrinterModel.toLowerCase().includes("kit")
      ? kitPrinterModel
      : `${kitPrinterModel} (Inclusa no Kit)`
    : cutoutPrinterName
    ? `${cutoutPrinterName} (Suporte no Gabinete • S/ Impressora no Kit)`
    : "NÃO INCLUSA (Removida do Kit pelo Cliente)";

  const hasValidRawReader =
    !isEmptyLabel(rawRdr) &&
    !rawRdr.toLowerCase().includes("coolers") &&
    !rawRdr.toLowerCase().includes("acessórios do kit");
  const readerDisplay = hasValidRawReader
    ? rawRdr.slice(0, 128)
    : kitReaderModel
    ? `${kitReaderModel} (Kit)`.slice(0, 128)
    : accessoriesSummary
    ? `Enviar do Kit (${accSubs.length} itens): ${accessoriesSummary}`.slice(0, 128)
    : "";

  return {
    isKit: true,
    monitorDisplay: monitorDisplay.slice(0, 128),
    kitMonitorModel: kitMonitorModel.slice(0, 128),
    printerDisplay: printerDisplay.slice(0, 128),
    readerDisplay,
    hasReader: Boolean(kitReaderModel || hasValidRawReader),
    hasMonitorInKit,
    hasPrinterInKit,
    cutoutMonitorName: cutoutMonitorName || undefined,
    cutoutPrinterName: cutoutPrinterName || undefined,
    accessoriesSummary,
    kitExtraItems: accSubs.map((a) => a.name),
    selectedItemsSummary,
    removedItemsSummary,
    includedSubItems: selectedSubItems,
    removedSubItems,
    selectedCount: selectedSubItems.length,
    totalCount: kitItems.length,
    kitPriceCents: calculateKitTotalCents(selectedSubItems),
  };
}

/**
 * Resolve os valores oficiais de tabela do Gabinete (Preço Base PIX, Preço Base Cartão,
 * Diferença da Modalidade Cartão e Adicional de Cor/Acabamento) a partir do nome.
 */
export function resolveCabinetBasePricing(
  cabinetName?: string | null,
  colorName?: string | null
): {
  pixBaseCents: number;
  cardBaseCents: number;
  cardAdditionCents: number;
  colorAdjustmentCents: number;
  pixCabinetWithColorCents: number;
  cardCabinetWithColorCents: number;
} {
  const cabNorm = (cabinetName || "").toLowerCase();
  let pixBaseCents = 110000; // Gabinete de Balcão (R$ 1.100,00 no PIX)

  if (cabNorm.includes("parede")) {
    pixBaseCents = 99000; // R$ 990,00 no PIX
  } else if (cabNorm.includes("piso")) {
    pixBaseCents = 159000; // R$ 1.590,00 no PIX
  }

  const colNorm = (colorName || "").toLowerCase();
  let colorAdjustmentCents = 0;
  if (colNorm.includes("bicolor") || colNorm.includes("black & white")) {
    colorAdjustmentCents = 12000; // + R$ 120,00
  } else if (colNorm.includes("preto")) {
    colorAdjustmentCents = 18000; // + R$ 180,00
  }

  const cardBaseCents = Math.ceil(pixBaseCents / 0.95);
  const pixCabinetWithColorCents = pixBaseCents + colorAdjustmentCents;
  const cardCabinetWithColorCents = Math.ceil(pixCabinetWithColorCents / 0.95);
  const cardAdditionCents = Math.max(0, cardCabinetWithColorCents - pixCabinetWithColorCents);

  return {
    pixBaseCents,
    cardBaseCents,
    cardAdditionCents,
    colorAdjustmentCents,
    pixCabinetWithColorCents,
    cardCabinetWithColorCents,
  };
}

export interface OrderFinancialStepLine {
  stepNumber: string; // "01", "02", "03"...
  label: string;
  subLabel?: string;
  amountCents: number;
  isAddition?: boolean;
  isDiscount?: boolean;
  isCardDiff?: boolean;
  isShipping?: boolean;
  isZeroIncluded?: boolean;
}

export interface OrderFinancialBreakdownResult {
  lines: OrderFinancialStepLine[];
  pixProductsSubtotalCents: number;
  cardProductsSubtotalCents: number;
  cardTotalDiffCents: number;
  additionalChargesCents: number;
  discountCents: number;
  shippingCents: number;
  pixTotalCents: number;
  cardTotalCents: number;
  activeTotalCents: number;
  isCreditCard: boolean;
  mpSellerFeeCents: number;
  expectedNetReceivedCents: number;
  buyer10xTotalCents: number;
  buyer10xInstallmentCents: number;
}

/**
 * Constrói o Demonstrativo / Memória de Cálculo em Ordem (01, 02, 03, 04...)
 * explicando exatamente como se chega no valor no PIX e no valor no Cartão.
 */
export function buildOrderFinancialBreakdown(params: {
  items: Array<{
    cabinet_name: string;
    color_name: string;
    quantity: number;
    unit_price_cents?: number;
    subtotal_cents?: number;
    monitor_name?: string;
    printer_name?: string;
    reader_name?: string;
    kit_items_snapshot?: KitSubItem[] | null;
  }>;
  sheets?: Array<{
    kitItemsSnapshot?: KitSubItem[] | null;
    assemblyService?: string | null;
  }> | null;
  additionalCharges?: Array<{
    id: string;
    type?: "addition" | "discount";
    description: string;
    amountCents: number;
    quantity?: number;
  }> | null;
  discountCents?: number;
  couponCode?: string | null;
  shippingCents?: number;
  shippingName?: string | null;
  paymentMethod?: "pix" | "credit_card" | string | null;
  orderTotalCents?: number;
}): OrderFinancialBreakdownResult {
  const isCreditCard = params.paymentMethod === "credit_card";
  const lines: OrderFinancialStepLine[] = [];
  let stepCounter = 1;
  const nextStep = () => String(stepCounter++).padStart(2, "0");

  let pixProductsSubtotalCents = 0;
  let cardTotalDiffCents = 0;

  const itemsList = Array.isArray(params.items) ? params.items : [];
  const sheetsList = Array.isArray(params.sheets) ? params.sheets : [];

  itemsList.forEach((it, idx) => {
    const qty = Math.max(1, Number(it.quantity) || 1);
    const sheet = sheetsList[idx] || null;
    const cabPricing = resolveCabinetBasePricing(it.cabinet_name, it.color_name);
    const kitSnapshot = it.kit_items_snapshot || sheet?.kitItemsSnapshot || null;

    const resolvedEq = resolveKitEquipmentSummary({
      kitItemsSnapshot: kitSnapshot,
      monitorName: it.monitor_name,
      printerName: it.printer_name,
      readerName: it.reader_name,
    });

    const hasAssembly = Boolean(
      sheet?.assemblyService?.includes("Montagem Especializada") ||
        it.monitor_name?.includes("100% Montado")
    );

    // 01 - Gabinete Base (Preço PIX)
    const cabPixTotal = cabPricing.pixBaseCents * qty;
    pixProductsSubtotalCents += cabPixTotal;
    lines.push({
      stepNumber: nextStep(),
      label: `${ String(qty).padStart(2, "0") } - ${it.cabinet_name}${qty > 1 ? ` (${qty}x)` : ""}`,
      subLabel: `Valor base na tabela PIX • Cor: ${it.color_name}`,
      amountCents: cabPixTotal,
    });

    // Se a cor tiver acréscimo (Preto TX ou Bicolor)
    if (cabPricing.colorAdjustmentCents > 0) {
      const colTotal = cabPricing.colorAdjustmentCents * qty;
      pixProductsSubtotalCents += colTotal;
      lines.push({
        stepNumber: nextStep(),
        label: `Acabamento Especial: ${it.color_name}${qty > 1 ? ` (${qty}x)` : ""}`,
        subLabel: "Adicional de acabamento sobre o Branco TX padrão",
        amountCents: colTotal,
        isAddition: true,
      });
    }

    // 02 - Kit de Montagem (Completo ou Editado)
    if (resolvedEq.isKit) {
      const kitTotal = resolvedEq.kitPriceCents * qty;
      pixProductsSubtotalCents += kitTotal;
      const isEditedKit = resolvedEq.removedSubItems.length > 0;
      const includedBreakdownText = resolvedEq.includedSubItems
        .map((sub) => `${sub.name} (${sub.priceCents > 0 ? `R$ ${(sub.priceCents / 100).toFixed(0)}` : "Incluso"})`)
        .join(" + ");

      lines.push({
        stepNumber: nextStep(),
        label: `${ String(qty).padStart(2, "0") } - ${
          isEditedKit
            ? `Kit Editado (${resolvedEq.selectedCount} de ${resolvedEq.totalCount} itens)`
            : `Kit de Montagem Completo (${resolvedEq.selectedCount} itens)`
        }`,
        subLabel: includedBreakdownText,
        amountCents: kitTotal,
        isAddition: true,
      });
    } else if (
      it.reader_name &&
      !it.reader_name.toLowerCase().includes("não") &&
      !it.reader_name.toLowerCase().includes("nenhum") &&
      !it.reader_name.toLowerCase().includes("kit")
    ) {
      // Leitor avulso fora do kit
      const readerTotal = 28000 * qty;
      pixProductsSubtotalCents += readerTotal;
      lines.push({
        stepNumber: nextStep(),
        label: `${ String(qty).padStart(2, "0") } - Leitor 2D (${it.reader_name})`,
        subLabel: "Acessório avulso selecionado",
        amountCents: readerTotal,
        isAddition: true,
      });
    }

    // Montagem de Fábrica (+ R$ 999,00)
    if (hasAssembly) {
      const asmTotal = 99900 * qty;
      pixProductsSubtotalCents += asmTotal;
      lines.push({
        stepNumber: nextStep(),
        label: `${ String(qty).padStart(2, "0") } - Serviço de Montagem Completa de Fábrica`,
        subLabel: "Totem entregue 100% montado e testado",
        amountCents: asmTotal,
        isAddition: true,
      });
    }

    // Diferença do Cartão sobre o Gabinete (ex: R$ 1.330 - R$ 1.100 = + R$ 230,00)
    cardTotalDiffCents += cabPricing.cardAdditionCents * qty;
  });

  // Acréscimos (+) e Descontos (-) com descrição do motivo inseridos pelo Admin
  let additionalChargesCents = 0;
  let manualDiscountsCents = 0;
  if (Array.isArray(params.additionalCharges)) {
    for (const chg of params.additionalCharges) {
      const chgQty = Math.max(1, Number(chg.quantity) || 1);
      const rawAmount = Number(chg.amountCents) || 0;
      const isDisc = chg.type === "discount" || rawAmount < 0;
      const absTotal = Math.abs(rawAmount) * chgQty;
      if (absTotal <= 0) continue;

      if (isDisc) {
        manualDiscountsCents += absTotal;
        lines.push({
          stepNumber: nextStep(),
          label: `Desconto${chgQty > 1 ? ` (${chgQty}x)` : ""}: ${chg.description || "Desconto Especial"}`,
          subLabel: "Motivo / justificativa do desconto aplicado na edição do pedido",
          amountCents: absTotal,
          isDiscount: true,
        });
      } else {
        additionalChargesCents += absTotal;
        lines.push({
          stepNumber: nextStep(),
          label: `Acréscimo (${String(chgQty).padStart(2, "0")}x): ${chg.description || "Valor Adicional"}`,
          subLabel: "Motivo / justificativa do acréscimo ou item extra incluído no pedido",
          amountCents: absTotal,
          isAddition: true,
        });
      }
    }
  }

  // Desconto de Cupom ou Desconto Direto (se houver)
  const couponDiscountCents = Math.max(0, Number(params.discountCents) || 0);
  if (couponDiscountCents > 0) {
    lines.push({
      stepNumber: nextStep(),
      label: `Desconto${params.couponCode ? ` (${params.couponCode})` : " Aplicado"}`,
      subLabel: params.couponCode
        ? `Motivo / Cupom registrado: ${params.couponCode}`
        : "Abatimento comercial aplicado no pedido",
      amountCents: couponDiscountCents,
      isDiscount: true,
    });
  }

  const discountCents = couponDiscountCents + manualDiscountsCents;

  // Frete (SEDEX / PAC / Transportadora)
  const shippingCents = Math.max(0, Number(params.shippingCents) || 0);
  const cleanShipName = (params.shippingName || "Frete").trim();
  lines.push({
    stepNumber: nextStep(),
    label: cleanShipName,
    subLabel: shippingCents > 0 ? "Frete calculado para o CEP de destino" : "Frete Grátis / Retirada",
    amountCents: shippingCents,
    isShipping: true,
    isZeroIncluded: shippingCents === 0,
  });

  const pixTotalCents = Math.max(
    0,
    pixProductsSubtotalCents + additionalChargesCents - discountCents + shippingCents
  );

  // Mantém a diferença do catálogo do Gabinete (ex: + R$ 230,00 no Balcão) ou a diferença real do pedido salvo no Cartão
  const catalogCardDiffCents = cardTotalDiffCents;
  const safeGrossUpCardTotalCents = Math.ceil(pixTotalCents / 0.95);
  const catalogCardTotalCents = Math.max(
    0,
    pixProductsSubtotalCents + catalogCardDiffCents + additionalChargesCents - discountCents + shippingCents
  );

  let cardTotalCents = catalogCardTotalCents > 0 ? catalogCardTotalCents : safeGrossUpCardTotalCents;
  if (isCreditCard && typeof params.orderTotalCents === "number" && params.orderTotalCents > pixTotalCents) {
    cardTotalCents = params.orderTotalCents;
  }

  cardTotalDiffCents = Math.max(0, cardTotalCents - pixTotalCents);
  const cardProductsSubtotalCents = pixProductsSubtotalCents + cardTotalDiffCents;

  if (isCreditCard && cardTotalDiffCents > 0) {
    const isCatalogDiff = cardTotalDiffCents === catalogCardDiffCents;
    lines.push({
      stepNumber: nextStep(),
      label: isCatalogDiff
        ? "Acréscimo Modalidade Cartão de Crédito (até 10x)"
        : "Acréscimo / Proteção Modalidade Cartão de Crédito",
      subLabel: isCatalogDiff
        ? "Diferença de tabela do Gabinete no Cartão vs Preço à vista no PIX"
        : "Diferença da modalidade Cartão sobre o Total na Tabela PIX à vista",
      amountCents: cardTotalDiffCents,
      isAddition: true,
      isCardDiff: true,
    });
  }

  const activeTotalCents =
    typeof params.orderTotalCents === "number" && params.orderTotalCents > 0
      ? params.orderTotalCents
      : isCreditCard
      ? cardTotalCents
      : pixTotalCents;

  const mpSellerFeeCents = Math.round(cardTotalCents * 0.0498);
  const expectedNetReceivedCents = Math.max(0, cardTotalCents - mpSellerFeeCents);
  const buyer10xTotalCents = Math.round(cardTotalCents * 1.2065);
  const buyer10xInstallmentCents = Math.round(buyer10xTotalCents / 10);

  return {
    lines,
    pixProductsSubtotalCents,
    cardProductsSubtotalCents,
    cardTotalDiffCents,
    additionalChargesCents,
    discountCents,
    shippingCents,
    pixTotalCents,
    cardTotalCents,
    activeTotalCents,
    isCreditCard,
    mpSellerFeeCents,
    expectedNetReceivedCents,
    buyer10xTotalCents,
    buyer10xInstallmentCents,
  };
}

/**
 * Constrói o Checklist Oficial de Entrega / Expedição de um item do pedido,
 * deixando 100% explícito o que DEVE ser entregue junto com o gabinete (✅)
 * e o que foi REMOVIDO pelo cliente ou é apenas furação CNC (❌).
 */
export function buildOrderDeliveryChecklist(params: {
  cabinetName: string;
  colorName: string;
  quantity?: number;
  monitor?: MonitorOption | null;
  kitItemsSnapshot?: KitSubItem[] | null;
  monitorName?: string | null;
  cutoutMonitorName?: string | null;
  printerName?: string | null;
  readerName?: string | null;
  includeAssemblyService?: boolean;
}): DeliveryChecklistItem[] {
  const qty = Math.max(1, Number(params.quantity) || 1);
  const cabPricing = resolveCabinetBasePricing(params.cabinetName, params.colorName);
  const resolved = resolveKitEquipmentSummary({
    monitor: params.monitor,
    kitItemsSnapshot: params.kitItemsSnapshot,
    monitorName: params.monitorName,
    cutoutMonitorName: params.cutoutMonitorName,
    printerName: params.printerName,
    readerName: params.readerName,
  });

  const checklist: DeliveryChecklistItem[] = [
    {
      id: "chk-cabinet",
      name: `${params.cabinetName} — Cor: ${params.colorName}`,
      category: "cabinet",
      priceCents: cabPricing.pixCabinetWithColorCents * qty,
      included: true,
      quantity: qty,
      badgeLabel: "OBRIGATÓRIO • ESTRUTURA FÍSICA (BASE PIX)",
      notes: "Gabinete usinado em CNC com fechadura e chaves.",
    },
  ];

  if (resolved.isKit) {
    // Primeiro todos os itens SELECIONADOS pelo cliente (O QUE ENTREGAR JUNTO COM O GABINETE)
    for (const sub of resolved.includedSubItems) {
      checklist.push({
        id: `chk-kit-inc-${sub.id}`,
        name: sub.name,
        category:
          sub.category === "monitor"
            ? "monitor"
            : sub.category === "printer"
            ? "printer"
            : sub.category === "reader"
            ? "reader"
            : "accessory",
        priceCents: sub.priceCents || 0,
        included: true,
        quantity: qty,
        badgeLabel: "ENTREGAR JUNTO COM O GABINETE",
        notes: "Item selecionado e pago pelo cliente no Kit.",
      });
    }

    // Se contratou Serviço de Montagem Completa (+ R$ 999)
    if (params.includeAssemblyService) {
      checklist.push({
        id: "chk-service-assembly",
        name: "Serviço de Montagem Completa de Fábrica (Totem 100% Montado e Testado)",
        category: "service",
        priceCents: 99900,
        included: true,
        quantity: qty,
        badgeLabel: "ENTREGAR 100% MONTADO",
        notes: "Entregar com todos os itens instalados internamente.",
      });
    }

    // Depois, de forma explícita, os itens que o cliente REMOVEU do Kit (NÃO ENTREGAR!)
    for (const rem of resolved.removedSubItems) {
      checklist.push({
        id: `chk-kit-rem-${rem.id}`,
        name: rem.name,
        category:
          rem.category === "monitor"
            ? "monitor"
            : rem.category === "printer"
            ? "printer"
            : rem.category === "reader"
            ? "reader"
            : "accessory",
        priceCents: rem.priceCents || 0,
        included: false,
        quantity: 0,
        badgeLabel: "NÃO ENTREGAR — REMOVIDO PELO CLIENTE",
        notes: "O cliente desmarcou este item do Kit. Não cobrar e não enviar.",
      });
    }

    // Se o cliente desmarcou o Monitor do Kit e informou o Monitor dele para a furação CNC:
    if (!resolved.hasMonitorInKit && resolved.cutoutMonitorName) {
      checklist.push({
        id: "chk-kit-cutout-mon",
        name: `Monitor do Cliente (${resolved.cutoutMonitorName}): APENAS FURAÇÃO CNC NO GABINETE`,
        category: "cnc_cutout",
        priceCents: 0,
        included: false,
        quantity: 0,
        badgeLabel: "USINAR FURAÇÃO (TELA DO CLIENTE)",
        notes: "Cliente desmarcou o monitor do Kit e informou este modelo para o recorte CNC no gabinete.",
      });
    }

    // Se o cliente desmarcou a Impressora do Kit e informou a Impressora dele para o suporte/recorte CNC:
    if (!resolved.hasPrinterInKit && resolved.cutoutPrinterName) {
      checklist.push({
        id: "chk-kit-cutout-prt",
        name: `Impressora do Cliente (${resolved.cutoutPrinterName}): APENAS RECORTE CNC NO GABINETE`,
        category: "cnc_cutout",
        priceCents: 0,
        included: false,
        quantity: 0,
        badgeLabel: "USINAR RECORTE (IMPRESSORA DO CLIENTE)",
        notes: "Cliente desmarcou a impressora do Kit e informou este modelo para o suporte/saída de papel no gabinete.",
      });
    }
  } else {
    // Pedido APENAS DO GABINETE (Sem Kit de Montagem)
    checklist.push({
      id: "chk-only-cabinet-mon",
      name: `Monitor (${resolved.monitorDisplay}): APENAS FURAÇÃO CNC NO GABINETE`,
      category: "cnc_cutout",
      priceCents: 0,
      included: false,
      quantity: 0,
      badgeLabel: "NÃO ENVIAR TELA (SÓ FURAÇÃO)",
      notes: "Cliente comprou apenas o gabinete físico.",
    });
    checklist.push({
      id: "chk-only-cabinet-prt",
      name: `Impressora (${resolved.printerDisplay}): APENAS RECORTE CNC NO GABINETE`,
      category: "cnc_cutout",
      priceCents: 0,
      included: false,
      quantity: 0,
      badgeLabel: "NÃO ENVIAR IMPRESSORA (SÓ RECORTE)",
      notes: "Cliente comprou apenas o gabinete físico.",
    });
  }

  return checklist;
}

export type EquipmentUpsellPreset = "full" | "pc_only" | "printer_only" | "custom";

export interface EquipmentUpsellSummary {
  kitOption: MonitorOption;
  pcItem: KitSubItem | null;
  printerItem: KitSubItem | null;
  electricalItemsCount: number;
  electricalTotalCents: number;
  fullKitTotalCents: number;
  pcOnlyTotalCents: number;
  printerOnlyTotalCents: number;
  /** Lista de itens disponíveis na 4ª opção personalizada (todos com priceCents > 0; nunca aceita itens de valor zero) */
  customSelectableItems: KitSubItem[];
  minCustomItemPriceCents: number;
}

/**
 * Resolve o melhor Kit ativo com PC disponível para oferta de Upsell na revisão/carrinho,
 * além de consolidar todos os itens pagos (> R$ 0) para a 4ª opção personalizada.
 */
export function resolveEquipmentUpsellSummary(
  monitors: MonitorOption[],
  catalog?: CatalogSaleSources | null
): EquipmentUpsellSummary | null {
  const kits = (monitors || []).filter((m) => isItemKit(m) && m.active !== false);
  if (kits.length === 0) return null;

  const preferredKit =
    kits.find((k) => {
      const items = getEffectiveKitItems(k);
      return items.some((s) => s.category === "monitor" && s.selected && !s.paused);
    }) || kits[0];

  const effectiveItems = getEffectiveKitItems(preferredKit);
  const pcItem =
    effectiveItems.find((s) => s.category === "monitor" && !s.paused && (s.priceCents || 0) > 0) || null;
  const printerItem =
    effectiveItems.find((s) => s.category === "printer" && !s.paused && (s.priceCents || 0) > 0) || null;
  const electricalItems = effectiveItems.filter(
    (s) =>
      s.category !== "monitor" &&
      s.category !== "printer" &&
      s.category !== "reader" &&
      !s.paused &&
      (s.priceCents || 0) > 0
  );
  const electricalTotalCents = electricalItems.reduce(
    (acc, s) => acc + Math.max(0, s.priceCents || 0),
    0
  );

  const fullItems = effectiveItems.map((s) => ({
    ...s,
    selected: !s.paused && (s.category === "reader" ? Boolean(s.selected) : true),
  }));

  // Montar lista consolidada de itens pagos (priceCents > 0) para a opção Personalizado
  const customById = new Map<string, KitSubItem>();
  const registerCustomCandidate = (sub: KitSubItem) => {
    const price = Math.max(0, Math.round(Number(sub.priceCents) || 0));
    // Regra estrita: itens de valor R$ 0,00 (ex: Embalagem para Transporte) NUNCA entram no Personalizado
    if (price <= 0) return;
    const existing = customById.get(sub.id);
    // Prefere versão não pausada se o mesmo ID existir em múltiplos kits
    if (!existing || (existing.paused && !sub.paused)) {
      customById.set(sub.id, {
        ...sub,
        priceCents: price,
        selected: false,
      });
    }
  };

  for (const s of effectiveItems) {
    registerCustomCandidate(s);
  }
  for (const extraKit of kits) {
    if (extraKit.id === preferredKit.id) continue;
    for (const s of getEffectiveKitItems(extraKit)) {
      registerCustomCandidate(s);
    }
  }
  for (const standaloneAddon of resolveCatalogSaleSubItems({
    monitors,
    printers: catalog?.printers,
    barcodeReaders: catalog?.barcodeReaders || catalog?.readers,
  })) {
    registerCustomCandidate(standaloneAddon);
  }

  const categoryPriority: Record<string, number> = {
    monitor: 0,
    pc: 0,
    printer: 1,
    reader: 2,
    accessory: 3,
    other: 4,
  };
  const customSelectableItems = Array.from(customById.values()).sort((a, b) => {
    const pa = categoryPriority[a.category] ?? 4;
    const pb = categoryPriority[b.category] ?? 4;
    if (pa !== pb) return pa - pb;
    if (Boolean(a.paused) !== Boolean(b.paused)) return a.paused ? 1 : -1;
    return (b.priceCents || 0) - (a.priceCents || 0);
  });

  const activePaidCustomItems = customSelectableItems.filter(
    (s) => !s.paused && (s.priceCents || 0) > 0
  );
  const minCustomItemPriceCents =
    activePaidCustomItems.length > 0
      ? Math.min(...activePaidCustomItems.map((s) => s.priceCents))
      : 0;

  return {
    kitOption: preferredKit,
    pcItem,
    printerItem,
    electricalItemsCount: electricalItems.length,
    electricalTotalCents,
    fullKitTotalCents: calculateKitTotalCents(fullItems),
    pcOnlyTotalCents: pcItem ? Math.max(0, pcItem.priceCents || 0) : 0,
    printerOnlyTotalCents: printerItem ? Math.max(0, printerItem.priceCents || 0) : 0,
    customSelectableItems,
    minCustomItemPriceCents,
  };
}

/**
 * Constrói um MonitorOption de Kit configurado via Upsell para recálculo 100% seguro no servidor.
 */
export function buildUpsellKitMonitor(
  baseKit: MonitorOption,
  preset: Exclude<EquipmentUpsellPreset, "custom">,
  cutoutMonitor?: MonitorOption | null
): MonitorOption {
  const baseItems = getEffectiveKitItems(baseKit);

  const nextItems: KitSubItem[] = baseItems.map((sub) => {
    if (sub.paused) {
      return { ...sub, selected: false };
    }
    if (preset === "full") {
      return {
        ...sub,
        selected: sub.category === "reader" ? Boolean(sub.selected) : true,
      };
    }
    if (preset === "pc_only") {
      return {
        ...sub,
        selected: sub.category === "monitor" && (sub.priceCents || 0) > 0,
      };
    }
    // printer_only
    return {
      ...sub,
      selected: sub.category === "printer" && (sub.priceCents || 0) > 0,
    };
  });

  const includesMon = doesKitIncludeMonitor(nextItems);
  const totalCents = calculateKitTotalCents(nextItems);

  return {
    ...baseKit,
    isKit: true,
    kitItems: nextItems,
    priceAdjustmentCents: totalCents,
    cutoutMonitor: includesMon
      ? null
      : cutoutMonitor && !isItemKit(cutoutMonitor)
      ? { ...cutoutMonitor, isKit: false }
      : null,
    notes: JSON.stringify({ isKit: true, kitItems: nextItems }),
  };
}

/**
 * Constrói um MonitorOption a partir da 4ª opção personalizada ("Personalizado"),
 * garantindo estritamente que apenas itens com valor real (> R$ 0) e disponíveis em estoque sejam incluídos.
 */
export function buildCustomUpsellKitMonitor(params: {
  baseKit: MonitorOption;
  selectedItemIds: string[];
  availableCustomItems: KitSubItem[];
  cutoutMonitor?: MonitorOption | null;
  catalog?: CatalogSaleSources | null;
}): MonitorOption | null {
  const selectedIds = new Set((params.selectedItemIds || []).map((id) => String(id).trim()).filter(Boolean));
  if (selectedIds.size === 0) return null;

  const validSelectedById = new Map<string, KitSubItem>();
  let hasMonitorChosen = false;
  let hasPrinterChosen = false;
  let hasReaderChosen = false;

  for (const item of params.availableCustomItems || []) {
    if (!selectedIds.has(item.id)) continue;
    if (item.paused || (item.priceCents || 0) <= 0) continue;

    // Garante no máximo 1 tela, 1 impressora e 1 leitor dentro de um mesmo gabinete
    if (item.category === "monitor") {
      if (hasMonitorChosen) continue;
      hasMonitorChosen = true;
    } else if (item.category === "printer") {
      if (hasPrinterChosen) continue;
      hasPrinterChosen = true;
    } else if (item.category === "reader") {
      if (hasReaderChosen) continue;
      hasReaderChosen = true;
    }

    validSelectedById.set(item.id, {
      ...item,
      selected: true,
    });
  }

  if (validSelectedById.size === 0) return null;

  const baseItems = getEffectiveKitItems(params.baseKit);
  const nextItems: KitSubItem[] = baseItems.map((sub) => {
    // Regra absoluta: na seleção personalizada nenhum item <= 0 ou pausado pode ser selecionado
    if (sub.paused || (sub.priceCents || 0) <= 0) {
      return { ...sub, selected: false };
    }
    return {
      ...sub,
      selected: validSelectedById.has(sub.id),
    };
  });

  for (const chosen of validSelectedById.values()) {
    if (!nextItems.some((sub) => sub.id === chosen.id)) {
      nextItems.push({ ...chosen, selected: true });
    }
  }

  const totalCents = calculateKitTotalCents(nextItems);
  if (totalCents <= 0) return null;

  const includesMon = doesKitIncludeMonitor(nextItems);
  const chosenMonSub = nextItems.find(
    (s) =>
      s.selected &&
      !s.paused &&
      (s.category === "monitor" || s.id === "kit-monitor-touch" || s.id.startsWith("kit-monitor"))
  );

  let resolvedCutoutMonitor: MonitorOption | null = null;
  let effectiveSizeInches = params.baseKit.sizeInches;
  let effectiveVesa = params.baseKit.vesaPattern;
  let effectiveTechCode = params.baseKit.technicalCode;

  if (!includesMon) {
    resolvedCutoutMonitor =
      params.cutoutMonitor && !isItemKit(params.cutoutMonitor)
        ? { ...params.cutoutMonitor, isKit: false }
        : null;
  } else if (chosenMonSub?.sourceCatalogId && params.catalog?.monitors) {
    const srcMon = params.catalog.monitors.find((m) => m.id === chosenMonSub.sourceCatalogId);
    if (srcMon) {
      effectiveSizeInches = srcMon.sizeInches;
      effectiveVesa = srcMon.vesaPattern;
      effectiveTechCode = srcMon.technicalCode;
      if (srcMon.cabinetImpact?.modifiesCabinetStructure && srcMon.cabinetImpact?.feeMode === "enlarged_cabinet") {
        resolvedCutoutMonitor = { ...srcMon, isKit: false };
      }
    }
  }

  return {
    ...params.baseKit,
    isKit: true,
    sizeInches: effectiveSizeInches,
    vesaPattern: effectiveVesa,
    technicalCode: effectiveTechCode,
    kitItems: nextItems,
    priceAdjustmentCents: totalCents,
    cutoutMonitor: resolvedCutoutMonitor,
    notes: JSON.stringify({ isKit: true, customUpsell: true, kitItems: nextItems }),
  };
}

