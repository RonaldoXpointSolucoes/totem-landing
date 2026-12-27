"use client";

import React, { useState, useMemo, useEffect } from "react";
import { useRouter } from "next/navigation";
import {
  CABINET_MODELS,
  COLOR_OPTIONS,
  HOMOLOGATED_MONITORS,
  HOMOLOGATED_PRINTERS,
  HOMOLOGATED_READERS,
} from "@/modules/catalog/catalogData";
import {
  ASSEMBLY_SERVICE_PRICE_CENTS,
  calculateTotemPrice,
  formatBRL,
  simulateMercadoPagoCardBreakdown,
} from "@/modules/pricing/pricingEngine";
import {
  CabinetModel,
  ColorOption,
  MonitorOption,
  PrinterOption,
  BarcodeReaderOption,
  KitSubItem,
} from "@/types/catalog";
import {
  isItemKit,
  getEffectiveKitItems,
  calculateKitTotalCents,
  mergeServerCatalogKitItems,
  doesKitIncludeMonitor,
  doesKitIncludePrinter,
  doesKitIncludeReader,
  buildUpsellKitMonitor,
  buildCustomUpsellKitMonitor,
  EquipmentUpsellPreset,
} from "@/modules/catalog/kitDefaults";
import {
  formatMonitorStructuralDeltaLabel,
  resolveMonitorCabinetImpact,
} from "@/modules/catalog/monitorCabinetImpact";
import { TotemConfiguration } from "@/types/order";
import { useCart } from "@/modules/cart/CartContext";
import { StepModel } from "./StepModel";
import { StepColor } from "./StepColor";
import { StepPurchaseMode } from "./StepPurchaseMode";
import { StepKit } from "./StepKit";
import { StepMonitor } from "./StepMonitor";
import { StepPrinter } from "./StepPrinter";
import { StepReader } from "./StepReader";
import { StepReview } from "./StepReview";
import { StickyBottomBar } from "./StickyBottomBar";
import { ConfiguratorModalCustomization } from "./ConfiguratorModalCustomization";
import { TotemViewer3DWrapper } from "./TotemViewer3DWrapper";
import { Card, Badge, Button, Modal } from "@/components/ui";
import {
  ShoppingCart,
  CheckCircle2,
  ArrowRight,
  RotateCcw,
  Box,
  Image as ImageIcon,
  Palette,
  Tv,
  Printer,
  QrCode,
  Check,
  Boxes,
  Wrench,
  Sparkles,
  Share2,
  Layers,
  Package,
  SlidersHorizontal,
} from "lucide-react";
import { ShareAssemblyModal } from "@/components/cart/ShareAssemblyModal";
import { CartItem } from "@/types/order";
import { trackEvent, ANALYTICS_EVENTS } from "@/lib/analytics/tracker";
import { ConfiguratorWhatsAppLink, ConfiguratorAbandonNudge } from "./ConfiguratorWhatsAppHelp";
import type { ConfiguratorWhatsAppSummary } from "./configuratorWhatsApp";

interface ConfiguratorWizardProps {
  initialModelId?: string;
  initialStep?: number;
  onOpenCart?: () => void;
  onGoToCheckout?: () => void;
  onBackToHome?: () => void;
}

function buildInitialKitMonitorFromUrl(
  baseKit: MonitorOption,
  params: URLSearchParams,
  monitorsList: MonitorOption[]
): MonitorOption {
  const removedRaw = params.get("kitRemovidos") || "";
  const removedSet = new Set(
    removedRaw
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean)
  );
  const baseEffective = getEffectiveKitItems(baseKit);
  const effective = baseEffective.map((sub) =>
    removedSet.has(sub.id) ? { ...sub, selected: false } : sub
  );
  const cutoutId = params.get("recorteMonitor")?.trim() || "";
  const cutoutMatch = cutoutId
    ? monitorsList.find((m) => m.id === cutoutId && !isItemKit(m)) || null
    : null;

  return {
    ...baseKit,
    isKit: true,
    kitItems: effective,
    priceAdjustmentCents: calculateKitTotalCents(effective),
    cutoutMonitor: cutoutMatch
      ? { ...cutoutMatch, isKit: false, priceAdjustmentCents: 0 }
      : null,
    notes: JSON.stringify({ kitItems: effective }),
  };
}

export const ConfiguratorWizard: React.FC<ConfiguratorWizardProps> = ({
  initialModelId,
  initialStep,
  onOpenCart,
  onGoToCheckout,
  onBackToHome,
}) => {
  const router = useRouter();
  const { items: cartItems, appliedCoupon, addItem, updateItem, editingItem, setEditingItem } = useCart();

  // Snapshot inicial da query string antes que qualquer sincronização de URL rode
  const [initialUrlParams] = useState<URLSearchParams | null>(() =>
    typeof window !== "undefined" ? new URLSearchParams(window.location.search) : null
  );
  const [isCatalogLoaded, setIsCatalogLoaded] = useState(false);
  const userSwitchedModeBeforeCatalogRef = React.useRef(false);

  // Catálogo dinâmico sincronizado com o Appwrite (com fallback imediato para dados estáticos)
  const [catalog, setCatalog] = useState({
    models: CABINET_MODELS,
    colors: COLOR_OPTIONS,
    monitors: HOMOLOGATED_MONITORS,
    printers: HOMOLOGATED_PRINTERS,
    readers: HOMOLOGATED_READERS,
  });

  useEffect(() => {
    fetch("/api/catalog")
      .then((res) => (res.ok ? res.json() : null))
      .then((res) => {
        if (res?.ok && res.data) {
          const freshModels: CabinetModel[] = res.data.cabinetModels?.length ? res.data.cabinetModels : CABINET_MODELS;
          const freshColors: ColorOption[] = res.data.colors?.length ? res.data.colors : COLOR_OPTIONS;
          const freshMonitors: MonitorOption[] = res.data.monitors?.length ? res.data.monitors : HOMOLOGATED_MONITORS;
          const freshPrinters: PrinterOption[] = res.data.printers?.length ? res.data.printers : HOMOLOGATED_PRINTERS;
          const freshReaders: BarcodeReaderOption[] = res.data.barcodeReaders?.length ? res.data.barcodeReaders : HOMOLOGATED_READERS;

          setCatalog({
            models: freshModels,
            colors: freshColors,
            monitors: freshMonitors,
            printers: freshPrinters,
            readers: freshReaders,
          });

          setSelectedModel((prev) => {
            const match = freshModels.find((m) => m.id === prev.id || m.slug === prev.slug);
            if (match) return match;
            const urlModelId = !editingItem ? (initialUrlParams?.get("modelo")?.trim() || initialModelId || "") : "";
            if (urlModelId) {
              const fromUrl = freshModels.find((m) => m.id === urlModelId || m.slug === urlModelId);
              if (fromUrl) return fromUrl;
            }
            return prev;
          });
          setSelectedColor((prev) => {
            const match = freshColors.find((c) => c.id === prev.id || c.slug === prev.slug);
            if (match) return match;
            const urlColorId = !editingItem ? (initialUrlParams?.get("cor")?.trim() || "") : "";
            if (urlColorId) {
              const fromUrl = freshColors.find((c) => c.id === urlColorId || c.slug === urlColorId);
              if (fromUrl) return fromUrl;
            }
            return prev;
          });
          setSelectedMonitor((prev) => {
            if (!prev) {
              if (!editingItem && !userSwitchedModeBeforeCatalogRef.current && initialUrlParams) {
                const modoParam = initialUrlParams.get("modo")?.trim() || "";
                const monParam = initialUrlParams.get("monitor")?.trim() || "";
                if (modoParam === "kit") {
                  const freshKits = freshMonitors.filter((m) => isItemKit(m));
                  const foundKit =
                    (monParam ? freshKits.find((m) => m.id === monParam) : null) ||
                    freshKits.find((k) => doesKitIncludeMonitor(getEffectiveKitItems(k))) ||
                    freshKits[0];
                  if (foundKit) {
                    return buildInitialKitMonitorFromUrl(foundKit, initialUrlParams, freshMonitors);
                  }
                }
                if (monParam) {
                  const found = freshMonitors.find((m) => m.id === monParam);
                  if (found) {
                    return isItemKit(found)
                      ? buildInitialKitMonitorFromUrl(found, initialUrlParams, freshMonitors)
                      : found;
                  }
                }
              }
              return prev;
            }
            const freshKits = freshMonitors.filter((m) => isItemKit(m));
            const match =
              freshMonitors.find((m) => m.id === prev.id) ||
              (isItemKit(prev)
                ? freshKits.find((k) => doesKitIncludeMonitor(getEffectiveKitItems(k))) ||
                  freshKits[0]
                : undefined);
            if (!match) return prev;
            if (isItemKit(prev)) {
              const mergedBase = mergeServerCatalogKitItems(match, prev.kitItems, {
                monitors: freshMonitors,
                printers: freshPrinters,
                barcodeReaders: freshReaders,
              });
              const isCustomPrev =
                typeof prev.notes === "string" && prev.notes.includes('"customUpsell":true');
              const merged: MonitorOption = isCustomPrev
                ? {
                    ...mergedBase,
                    notes: JSON.stringify({
                      isKit: true,
                      customUpsell: true,
                      kitItems: mergedBase.kitItems || [],
                    }),
                  }
                : mergedBase;
              let resolvedCutout = prev.cutoutMonitor || null;
              if (!resolvedCutout && !editingItem && !userSwitchedModeBeforeCatalogRef.current && initialUrlParams) {
                const cutoutId = initialUrlParams.get("recorteMonitor")?.trim() || "";
                if (cutoutId) {
                  const foundCutout = freshMonitors.find((m) => m.id === cutoutId && !isItemKit(m));
                  if (foundCutout) {
                    const keepStructuralPrice =
                      foundCutout.cabinetImpact?.feeMode === "enlarged_cabinet"
                        ? Number(foundCutout.priceAdjustmentCents) || 0
                        : 0;
                    resolvedCutout = {
                      ...foundCutout,
                      isKit: false,
                      priceAdjustmentCents: keepStructuralPrice,
                    };
                  }
                }
              } else if (resolvedCutout && !resolvedCutout.isCustom) {
                const freshCutout = freshMonitors.find((m) => m.id === resolvedCutout!.id && !isItemKit(m));
                if (freshCutout) {
                  const keepStructuralPrice =
                    freshCutout.cabinetImpact?.feeMode === "enlarged_cabinet"
                      ? Number(freshCutout.priceAdjustmentCents) || 0
                      : 0;
                  resolvedCutout = {
                    ...freshCutout,
                    isKit: false,
                    priceAdjustmentCents: keepStructuralPrice,
                  };
                }
              }
              return {
                ...merged,
                cutoutMonitor: resolvedCutout,
              };
            }
            if (prev.isCustom) return prev;
            return match;
          });
          setSelectedPrinter((prev) => {
            if (!prev) {
              if (!editingItem && !userSwitchedModeBeforeCatalogRef.current && initialUrlParams) {
                const prtId = initialUrlParams.get("impressora")?.trim() || "";
                if (prtId) {
                  const found = freshPrinters.find((p) => p.id === prtId);
                  if (found) return found;
                }
              }
              return prev;
            }
            return freshPrinters.find((p) => p.id === prev.id) || prev;
          });
          setSelectedReader((prev) => {
            if (!prev) {
              if (!editingItem && !userSwitchedModeBeforeCatalogRef.current && initialUrlParams) {
                const rdrId = initialUrlParams.get("leitor")?.trim() || "";
                if (rdrId && rdrId !== "none") {
                  const found = freshReaders.find((r) => r.id === rdrId);
                  if (found) return found;
                }
              }
              return prev;
            }
            return freshReaders.find((r) => r.id === prev.id) || prev;
          });
        }
      })
      .catch((err) => console.warn("Catálogo offline:", err))
      .finally(() => {
        setIsCatalogLoaded(true);
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // 1. Estado da Configuração (se estiver em edição, carrega a configuração existente)
  const [selectedModel, setSelectedModel] = useState<CabinetModel>(() => {
    if (editingItem) return editingItem.configuration.model;
    if (initialModelId) {
      const found = CABINET_MODELS.find((m) => m.id === initialModelId);
      if (found) return found;
    }
    return CABINET_MODELS.find((m) => m.id === "cabinet-wall") || CABINET_MODELS[0];
  });

  const [selectedColor, setSelectedColor] = useState<ColorOption>(() => {
    if (editingItem) return editingItem.configuration.color;
    if (typeof window !== "undefined") {
      const corParam = new URLSearchParams(window.location.search).get("cor");
      if (corParam) {
        const found = COLOR_OPTIONS.find((c) => c.id === corParam);
        if (found) return found;
      }
    }
    return COLOR_OPTIONS[0];
  });

  const [selectedMonitor, setSelectedMonitor] = useState<MonitorOption | null>(() => {
    if (editingItem) return editingItem.configuration.monitor || null;
    if (typeof window !== "undefined") {
      const params = new URLSearchParams(window.location.search);
      const monParam = params.get("monitor");
      const modoParam = params.get("modo");
      if (modoParam === "kit") {
        const kits = HOMOLOGATED_MONITORS.filter((m) => isItemKit(m));
        const defaultKit =
          (monParam ? kits.find((m) => m.id === monParam) : null) ||
          kits.find((k) => doesKitIncludeMonitor(getEffectiveKitItems(k))) ||
          kits[0];
        if (defaultKit) {
          return buildInitialKitMonitorFromUrl(defaultKit, params, HOMOLOGATED_MONITORS);
        }
      }
      if (monParam) {
        const found = HOMOLOGATED_MONITORS.find((m) => m.id === monParam);
        if (found) {
          return isItemKit(found)
            ? buildInitialKitMonitorFromUrl(found, params, HOMOLOGATED_MONITORS)
            : found;
        }
      }
    }
    return null;
  });

  const [selectedPrinter, setSelectedPrinter] = useState<PrinterOption | null>(() => {
    if (editingItem) return editingItem.configuration.printer || null;
    if (typeof window !== "undefined") {
      const prtParam = new URLSearchParams(window.location.search).get("impressora");
      if (prtParam) {
        const found = HOMOLOGATED_PRINTERS.find((p) => p.id === prtParam);
        if (found) return found;
      }
    }
    return null;
  });

  const [useReader, setUseReader] = useState<boolean>(() => {
    if (editingItem) return !!editingItem.configuration.barcodeReader;
    if (typeof window !== "undefined") {
      const rdrParam = new URLSearchParams(window.location.search).get("leitor");
      if (rdrParam && rdrParam !== "none") return true;
    }
    return false;
  });

  const [selectedReader, setSelectedReader] = useState<BarcodeReaderOption | null>(() => {
    if (editingItem) return editingItem.configuration.barcodeReader || null;
    if (typeof window !== "undefined") {
      const rdrParam = new URLSearchParams(window.location.search).get("leitor");
      if (rdrParam && rdrParam !== "none") {
        const found = HOMOLOGATED_READERS.find((r) => r.id === rdrParam);
        if (found) return found;
      }
    }
    return null;
  });

  const [readerConfigured, setReaderConfigured] = useState<boolean>(() => {
    if (editingItem) return true;
    return true;
  });

  const lastCutoutMonitorRef = React.useRef<MonitorOption | null>(null);

  const [customizationNotes, setCustomizationNotes] = useState<string>(() => {
    if (editingItem) return editingItem.configuration.customizationNotes || "";
    return "";
  });

  // Serviço Opcional de Montagem Especializada de Fábrica (+ R$ 999,00)
  const [includeAssemblyService, setIncludeAssemblyService] = useState<boolean>(() => {
    if (editingItem) return Boolean(editingItem.configuration.includeAssemblyService);
    if (typeof window !== "undefined") {
      return new URLSearchParams(window.location.search).get("montagem") === "1";
    }
    return false;
  });
  const [lastAddedItemId, setLastAddedItemId] = useState<string | null>(null);

  // Passo lógico atual (1..6) + modalidade escolhida (Apenas Gabinete vs Gabinete + Kit)
  const [step, setStep] = useState<number>(() => {
    if (initialStep && initialStep >= 1 && initialStep <= 6) return initialStep;
    return 1;
  });

  const [purchaseMode, setPurchaseMode] = useState<"cabinet" | "kit" | null>(() => {
    if (editingItem) {
      if (isItemKit(editingItem.configuration.monitor)) return "kit";
      if (editingItem.configuration.monitor) return "cabinet";
      return null;
    }
    if (typeof window !== "undefined") {
      const params = new URLSearchParams(window.location.search);
      const monParam = params.get("monitor");
      if (monParam) {
        const found = HOMOLOGATED_MONITORS.find((m) => m.id === monParam);
        if (found) return isItemKit(found) ? "kit" : "cabinet";
      }
      const modoParam = params.get("modo");
      if (modoParam === "kit") return "kit";
      if (modoParam === "cabinet" || modoParam === "gabinete") return "cabinet";
    }
    return null;
  });

  const [step3View, setStep3View] = useState<
    "choice" | "cabinet-monitor" | "kit-config" | "kit-cutout-monitor"
  >(() => {
    if (typeof window !== "undefined") {
      const params = new URLSearchParams(window.location.search);
      const visao = params.get("visao");
      if (visao === "modalidade") return "choice";
      if (visao === "monitor") return "cabinet-monitor";
      if (visao === "kit") return "kit-config";
      if (visao === "recorte-monitor") return "kit-cutout-monitor";
      const monParam = params.get("monitor");
      if (monParam) {
        const found = HOMOLOGATED_MONITORS.find((m) => m.id === monParam);
        if (found) return isItemKit(found) ? "kit-config" : "cabinet-monitor";
      }
      const modoParam = params.get("modo");
      if (modoParam === "kit") return "kit-config";
      if (modoParam === "cabinet" || modoParam === "gabinete") return "cabinet-monitor";
    }
    if (editingItem) {
      return isItemKit(editingItem.configuration.monitor)
        ? "kit-config"
        : editingItem.configuration.monitor
        ? "cabinet-monitor"
        : "choice";
    }
    return "choice";
  });
  const totalSteps = 6;

  useEffect(() => {
    if (editingItem) {
      setIncludeAssemblyService(Boolean(editingItem.configuration.includeAssemblyService));
      if (isItemKit(editingItem.configuration.monitor)) {
        setPurchaseMode("kit");
        setStep3View("kit-config");
      } else if (editingItem.configuration.monitor) {
        setPurchaseMode("cabinet");
        setStep3View("cabinet-monitor");
      }
    }
  }, [editingItem]);

  // Identificação Reativa de Seleção do Kit de Montagem
  const isKitSelected = isItemKit(selectedMonitor);
  const activeKitItems = useMemo(() => {
    if (!isKitSelected) return [];
    return selectedMonitor?.kitItems || getEffectiveKitItems(selectedMonitor);
  }, [isKitSelected, selectedMonitor]);

  const hasMonitorInKit = useMemo(() => {
    if (!isKitSelected) return false;
    return doesKitIncludeMonitor(activeKitItems);
  }, [isKitSelected, activeKitItems]);

  const hasPrinterInKit = useMemo(() => {
    if (!isKitSelected) return false;
    return doesKitIncludePrinter(activeKitItems);
  }, [isKitSelected, activeKitItems]);

  const hasReaderInKit = useMemo(() => {
    if (!isKitSelected) return false;
    return doesKitIncludeReader(activeKitItems);
  }, [isKitSelected, activeKitItems]);

  // Se escolheu o Kit de Montagem mas DESABILITOU o Monitor do Kit, precisa obrigatoriamente informar qual monitor vai usar
  const requiresCutoutMonitorForKit = isKitSelected && !hasMonitorInKit;
  const selectedCutoutMonitor = isKitSelected ? selectedMonitor?.cutoutMonitor || null : null;

  // Se escolheu o Kit de Montagem mas DESABILITOU a Impressora do Kit, precisa obrigatoriamente informar qual impressora vai usar no Passo 4
  const requiresCutoutPrinterForKit = isKitSelected && !hasPrinterInKit;

  useEffect(() => {
    if (step3View === "kit-cutout-monitor" && !requiresCutoutMonitorForKit) {
      setStep3View(purchaseMode === "kit" ? "kit-config" : "choice");
    }
  }, [step3View, requiresCutoutMonitorForKit, purchaseMode]);

  const kitAdjustmentCents = useMemo(() => {
    if (!isKitSelected) return 0;
    return calculateKitTotalCents(activeKitItems);
  }, [isKitSelected, activeKitItems]);

  // Sincronizar todos os parâmetros de rota na URL sem reload (aguardando carga do catálogo para não apagar IDs dinâmicos)
  useEffect(() => {
    if (!isCatalogLoaded) return;
    if (typeof window !== "undefined") {
      const url = new URL(window.location.href);
      if (url.pathname.includes("monte-seu-totem") || url.pathname.includes("configurador")) {
        url.searchParams.set("modelo", selectedModel.id);
        url.searchParams.set("etapa", step.toString());
        if (selectedColor?.id) {
          url.searchParams.set("cor", selectedColor.id);
        }
        if (purchaseMode) {
          url.searchParams.set("modo", purchaseMode);
        } else {
          url.searchParams.delete("modo");
        }
        if (step === 3) {
          const visaoMap: Record<typeof step3View, string> = {
            choice: "modalidade",
            "cabinet-monitor": "monitor",
            "kit-config": "kit",
            "kit-cutout-monitor": "recorte-monitor",
          };
          url.searchParams.set("visao", visaoMap[step3View]);
        } else {
          url.searchParams.delete("visao");
        }
        if (selectedMonitor?.id) {
          url.searchParams.set("monitor", selectedMonitor.id);
        } else {
          url.searchParams.delete("monitor");
        }
        if (isKitSelected) {
          const removedIds = activeKitItems
            .filter((i) => !i.selected && !i.paused)
            .map((i) => i.id);
          if (removedIds.length > 0) {
            url.searchParams.set("kitRemovidos", removedIds.join(","));
          } else {
            url.searchParams.delete("kitRemovidos");
          }
          if (selectedMonitor?.cutoutMonitor?.id) {
            url.searchParams.set("recorteMonitor", selectedMonitor.cutoutMonitor.id);
          } else {
            url.searchParams.delete("recorteMonitor");
          }
        } else {
          url.searchParams.delete("kitRemovidos");
          url.searchParams.delete("recorteMonitor");
        }
        if (selectedPrinter?.id) {
          url.searchParams.set("impressora", selectedPrinter.id);
        } else {
          url.searchParams.delete("impressora");
        }
        if (isKitSelected) {
          url.searchParams.delete("leitor");
        } else if (!useReader) {
          url.searchParams.set("leitor", "none");
        } else if (selectedReader?.id) {
          url.searchParams.set("leitor", selectedReader.id);
        } else {
          url.searchParams.delete("leitor");
        }
        if (isKitSelected && includeAssemblyService) {
          url.searchParams.set("montagem", "1");
        } else {
          url.searchParams.delete("montagem");
        }
        window.history.replaceState({}, "", url.toString());
      }
    }
  }, [
    step,
    step3View,
    purchaseMode,
    isKitSelected,
    activeKitItems,
    selectedModel.id,
    selectedColor?.id,
    selectedMonitor?.id,
    selectedMonitor?.cutoutMonitor?.id,
    selectedPrinter?.id,
    useReader,
    selectedReader?.id,
    includeAssemblyService,
    isCatalogLoaded,
  ]);

  // Modais de apoio
  const [isCustomModalOpen, setIsCustomModalOpen] = useState(false);
  const [isCartSuccessModalOpen, setIsCartSuccessModalOpen] = useState(false);
  const [isShareAfterBuildOpen, setIsShareAfterBuildOpen] = useState(false);
  const [isMobileViewerOpen, setIsMobileViewerOpen] = useState(false);
  const hasTrackedModelRef = React.useRef(false);

  useEffect(() => {
    if (step > 1 && !hasTrackedModelRef.current) {
      hasTrackedModelRef.current = true;
      trackEvent(ANALYTICS_EVENTS.SELECT_CABINET_MODEL, {
        modelId: selectedModel.id,
        modelName: selectedModel.name,
        basePriceCents: selectedModel.basePriceCents,
      });
    }
  }, [step, selectedModel]);

  const effectiveStandaloneReader = hasReaderInKit ? null : useReader ? selectedReader : null;

  // 2. Motor de Cálculo de Preço Reativo e Autoritativo
  const pricing = useMemo(() => {
    return calculateTotemPrice({
      cabinet: selectedModel,
      color: selectedColor,
      monitor: selectedMonitor,
      printer: selectedPrinter,
      barcodeReader: effectiveStandaloneReader,
      customization: null,
      kitAdjustmentCents: isKitSelected ? kitAdjustmentCents : undefined,
      includeAssemblyService: isKitSelected && includeAssemblyService,
    });
  }, [selectedModel, selectedColor, selectedMonitor, selectedPrinter, effectiveStandaloneReader, isKitSelected, kitAdjustmentCents, includeAssemblyService]);

  const currentBuiltShareItems = useMemo<CartItem[]>(() => {
    const targetId = editingItem?.id || lastAddedItemId;
    const matched = targetId ? cartItems.find((i) => i.id === targetId) : null;
    if (matched) return [matched];
    const cfg: TotemConfiguration = {
      model: selectedModel,
      color: selectedColor,
      monitor: selectedMonitor,
      printer: selectedPrinter,
      barcodeReader: effectiveStandaloneReader,
      customizationNotes: customizationNotes.trim() || undefined,
      calculatedPriceCents: pricing.pixTotalPriceCents,
      includeAssemblyService: isKitSelected ? includeAssemblyService : false,
      assemblyServicePriceCents: isKitSelected && includeAssemblyService ? 99900 : 0,
    };
    return [
      {
        id: targetId || "current-built-item",
        configuration: cfg,
        quantity: 1,
        unitPriceCents: pricing.pixTotalPriceCents,
        subtotalCents: pricing.pixTotalPriceCents,
      },
    ];
  }, [
    editingItem?.id,
    lastAddedItemId,
    cartItems,
    selectedModel,
    selectedColor,
    selectedMonitor,
    selectedPrinter,
    useReader,
    selectedReader,
    customizationNotes,
    pricing.pixTotalPriceCents,
    isKitSelected,
    includeAssemblyService,
  ]);

  // Lista de Kits ordenada com opções disponíveis em estoque primeiro
  const availableKits = useMemo(() => {
    const kits = catalog.monitors.filter((m) => isItemKit(m));
    const source = kits.length > 0 ? kits : HOMOLOGATED_MONITORS.filter((m) => isItemKit(m));
    return [...source].sort((a, b) => {
      const aAvail = doesKitIncludeMonitor(getEffectiveKitItems(a)) ? 0 : 1;
      const bAvail = doesKitIncludeMonitor(getEffectiveKitItems(b)) ? 0 : 1;
      if (aAvail !== bAvail) return aAvail - bAvail;
      return (a.sortOrder ?? 999) - (b.sortOrder ?? 999);
    });
  }, [catalog.monitors]);

  // Preços comparativos autoritativos para os 2 cards da pergunta inicial (Apenas Gabinete vs Gabinete + Kit)
  const defaultKitMonitor = useMemo(() => {
    return availableKits[0] || null;
  }, [availableKits]);

  const previewKitMonitor = useMemo(() => {
    return isKitSelected ? selectedMonitor : defaultKitMonitor;
  }, [isKitSelected, selectedMonitor, defaultKitMonitor]);

  const previewKitItems = useMemo(() => {
    if (isKitSelected) return activeKitItems;
    return getEffectiveKitItems(defaultKitMonitor || undefined);
  }, [isKitSelected, activeKitItems, defaultKitMonitor]);

  const previewKitActiveMonitor = useMemo(() => {
    return previewKitItems.find(
      (i) =>
        (i.category === "monitor" || i.id === "kit-monitor-touch" || i.id.startsWith("kit-monitor")) &&
        !i.paused &&
        i.selected !== false
    );
  }, [previewKitItems]);

  const previewKitPausedMonitor = useMemo(() => {
    return previewKitItems.find(
      (i) =>
        (i.category === "monitor" || i.id === "kit-monitor-touch" || i.id.startsWith("kit-monitor")) &&
        i.paused
    );
  }, [previewKitItems]);

  const previewKitIncludesPrinter = useMemo(() => {
    return doesKitIncludePrinter(previewKitItems);
  }, [previewKitItems]);

  const previewKitOnlyCents = useMemo(() => {
    return calculateKitTotalCents(previewKitItems);
  }, [previewKitItems]);

  const previewKitAccessoryCount = useMemo(() => {
    return previewKitItems.filter(
      (i) =>
        i.category !== "monitor" &&
        i.id !== "kit-monitor-touch" &&
        !i.id.startsWith("kit-monitor") &&
        i.category !== "printer" &&
        i.id !== "KIT-IMP-001" &&
        !i.paused &&
        i.selected !== false
    ).length;
  }, [previewKitItems]);

  const cabinetPreviewPricing = useMemo(() => {
    return calculateTotemPrice({
      cabinet: selectedModel,
      color: selectedColor,
      monitor: null,
      printer: null,
      barcodeReader: null,
      customization: null,
      includeAssemblyService: false,
    });
  }, [selectedModel, selectedColor]);

  const kitPreviewPricing = useMemo(() => {
    const kitTarget: MonitorOption | null = previewKitMonitor
      ? { ...previewKitMonitor, isKit: true, kitItems: previewKitItems }
      : null;
    return calculateTotemPrice({
      cabinet: selectedModel,
      color: selectedColor,
      monitor: kitTarget,
      printer: null,
      barcodeReader: null,
      customization: null,
      kitAdjustmentCents: previewKitOnlyCents,
      includeAssemblyService: false,
    });
  }, [selectedModel, selectedColor, previewKitMonitor, previewKitItems, previewKitOnlyCents]);

  const isNextDisabled =
    (step === 3 && step3View === "choice" && !purchaseMode) ||
    (step === 3 && step3View === "cabinet-monitor" && (!selectedMonitor || isItemKit(selectedMonitor))) ||
    (step === 3 && step3View === "kit-config" && !isKitSelected) ||
    (step === 3 && step3View === "kit-cutout-monitor" && requiresCutoutMonitorForKit && !selectedCutoutMonitor) ||
    (step === 4 && (!isKitSelected || requiresCutoutPrinterForKit) && !selectedPrinter) ||
    (step === 5 && !isKitSelected && useReader && !selectedReader);

  // Troca imediata para Rota A ("Quero APENAS o Gabinete") -> pula direto para escolha de Monitor
  const handleChooseCabinetMode = (stayOnCurrentStep = false) => {
    userSwitchedModeBeforeCatalogRef.current = true;
    setPurchaseMode("cabinet");
    setIncludeAssemblyService(false);
    if (isItemKit(selectedMonitor)) {
      const cutout = selectedMonitor?.cutoutMonitor || lastCutoutMonitorRef.current;
      let recoveredMonitor: MonitorOption | null = null;
      if (cutout && !isItemKit(cutout)) {
        if (cutout.isCustom) {
          recoveredMonitor = cutout;
        } else {
          const canonicalMatch = catalog.monitors.find((m) => m.id === cutout.id && !isItemKit(m));
          recoveredMonitor = canonicalMatch || cutout;
        }
      }
      setSelectedMonitor(recoveredMonitor);
    }
    if (!selectedReader) {
      setUseReader(false);
      setReaderConfigured(true);
    }
    if (!stayOnCurrentStep) {
      setStep(3);
      setStep3View("cabinet-monitor");
      window.scrollTo({ top: 0, behavior: "smooth" });
    }
  };

  // Troca imediata para Rota B ("Quero Gabinete + Kit de Montagem") -> abre personalização do Kit + Montagem
  const handleChooseKitMode = () => {
    userSwitchedModeBeforeCatalogRef.current = true;
    if (selectedMonitor && !isItemKit(selectedMonitor)) {
      lastCutoutMonitorRef.current = selectedMonitor;
    }
    setPurchaseMode("kit");
    // Limpa eventual leitor selecionado na rota "Apenas Gabinete" para não vazar cobrança oculta no Kit
    setSelectedReader(null);
    setUseReader(false);
    setReaderConfigured(true);
    if (!isItemKit(selectedMonitor) && defaultKitMonitor) {
      const effectiveItems = getEffectiveKitItems(defaultKitMonitor);
      const totalCents = calculateKitTotalCents(effectiveItems);
      const kitObj: MonitorOption = {
        ...defaultKitMonitor,
        isKit: true,
        kitItems: effectiveItems,
        priceAdjustmentCents: totalCents,
        cutoutMonitor: null,
        notes: JSON.stringify({ kitItems: effectiveItems }),
      };
      setSelectedMonitor(kitObj);
      if (doesKitIncludePrinter(effectiveItems)) {
        setSelectedPrinter(null);
      }
      trackEvent(ANALYTICS_EVENTS.SELECT_MONITOR, {
        monitorId: kitObj.id,
        monitorName: kitObj.displayName || "Kit de Montagem",
      });
    }
    setStep(3);
    setStep3View("kit-config");
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  // Aplica Upsell de Equipamentos no final da rota "Apenas Gabinete" mantendo recortes CNC
  const handleApplyEquipmentUpsell = (
    kitOption: MonitorOption,
    preset: Exclude<EquipmentUpsellPreset, "custom">
  ) => {
    userSwitchedModeBeforeCatalogRef.current = true;
    if (selectedMonitor && !isItemKit(selectedMonitor)) {
      lastCutoutMonitorRef.current = selectedMonitor;
    }
    const baseCutoutMonitor =
      selectedMonitor && !isItemKit(selectedMonitor)
        ? selectedMonitor
        : lastCutoutMonitorRef.current;

    const upsellKit = buildUpsellKitMonitor(kitOption, preset, baseCutoutMonitor);
    setPurchaseMode("kit");
    setSelectedMonitor(upsellKit);
    if (doesKitIncludeReader(upsellKit.kitItems || [])) {
      setSelectedReader(null);
      setUseReader(false);
    }
    setReaderConfigured(true);
    if (doesKitIncludePrinter(upsellKit.kitItems || [])) {
      setSelectedPrinter(null);
    }
    trackEvent(ANALYTICS_EVENTS.SELECT_MONITOR, {
      monitorId: upsellKit.id,
      monitorName: `${upsellKit.displayName} (Upsell ${preset})`,
    });
  };

  // Aplica 4ª Opção Personalizada (somente itens > R$ 0,00) preservando recortes não comprados
  const handleApplyCustomUpsell = (
    kitOption: MonitorOption,
    selectedItemIds: string[],
    availableCustomItems: KitSubItem[]
  ) => {
    userSwitchedModeBeforeCatalogRef.current = true;
    if (selectedMonitor && !isItemKit(selectedMonitor)) {
      lastCutoutMonitorRef.current = selectedMonitor;
    }
    const baseCutoutMonitor =
      selectedMonitor && !isItemKit(selectedMonitor)
        ? selectedMonitor
        : lastCutoutMonitorRef.current;

    const customKit = buildCustomUpsellKitMonitor({
      baseKit: kitOption,
      selectedItemIds,
      availableCustomItems,
      cutoutMonitor: baseCutoutMonitor,
      catalog: {
        monitors: catalog.monitors,
        printers: catalog.printers,
        barcodeReaders: catalog.readers,
      },
    });
    if (!customKit) return;

    setPurchaseMode("kit");
    setSelectedMonitor(customKit);
    if (doesKitIncludePrinter(customKit.kitItems || [])) {
      setSelectedPrinter(null);
    }
    if (doesKitIncludeReader(customKit.kitItems || [])) {
      setSelectedReader(null);
      setUseReader(false);
    }
    setReaderConfigured(true);
    trackEvent(ANALYTICS_EVENTS.SELECT_MONITOR, {
      monitorId: customKit.id,
      monitorName: `${customKit.displayName} (Upsell Personalizado)`,
    });
  };

  // Troca entre versões de Kit no catálogo (ex: Kit Grasep 21,5" Touch i7 vs Kit Aytek)
  const handleSelectKitOption = (kitOpt: MonitorOption) => {
    const effectiveItems = getEffectiveKitItems(kitOpt);
    const totalCents = calculateKitTotalCents(effectiveItems);
    const monIncluded = doesKitIncludeMonitor(effectiveItems);
    const prtIncluded = doesKitIncludePrinter(effectiveItems);
    if (prtIncluded) {
      setSelectedPrinter(null);
    }
    const nextKitObj: MonitorOption = {
      ...kitOpt,
      isKit: true,
      kitItems: effectiveItems,
      priceAdjustmentCents: totalCents,
      cutoutMonitor: monIncluded ? null : selectedMonitor?.cutoutMonitor || null,
      notes: JSON.stringify({ kitItems: effectiveItems }),
    };
    setSelectedMonitor(nextKitObj);
    trackEvent(ANALYTICS_EVENTS.SELECT_MONITOR, {
      monitorId: nextKitObj.id,
      monitorName: nextKitObj.displayName || "Kit de Montagem",
    });
  };

  // Atualiza sub-itens do Kit e limpa recorte extra se o equipamento voltou para o Kit
  const handleUpdateKitItems = (updatedItems: KitSubItem[]) => {
    const base = isItemKit(selectedMonitor) ? selectedMonitor : defaultKitMonitor;
    if (!base) return;
    const totalCents = calculateKitTotalCents(updatedItems);
    const monIncluded = doesKitIncludeMonitor(updatedItems);
    const prtIncluded = doesKitIncludePrinter(updatedItems);
    if (prtIncluded) {
      setSelectedPrinter(null);
    }
    setSelectedMonitor({
      ...base,
      isKit: true,
      kitItems: updatedItems,
      priceAdjustmentCents: totalCents,
      cutoutMonitor: monIncluded ? null : selectedMonitor?.cutoutMonitor || null,
      notes: JSON.stringify({ kitItems: updatedItems }),
    });
  };

  // Navegação para Frente: respeita a rota escolhida (Apenas Gabinete vs Kit com ou sem monitor/impressora)
  const handleNext = () => {
    if (step === 1) {
      setStep(2);
      window.scrollTo({ top: 0, behavior: "smooth" });
      return;
    }
    if (step === 2) {
      setStep(3);
      setStep3View(
        purchaseMode === "cabinet"
          ? "cabinet-monitor"
          : purchaseMode === "kit"
          ? "kit-config"
          : "choice"
      );
      window.scrollTo({ top: 0, behavior: "smooth" });
      return;
    }
    if (step === 3) {
      if (step3View === "choice") {
        if (purchaseMode === "cabinet") {
          handleChooseCabinetMode();
        } else if (purchaseMode === "kit") {
          handleChooseKitMode();
        }
        return;
      }
      if (step3View === "cabinet-monitor") {
        if (!selectedMonitor || isItemKit(selectedMonitor)) return;
        setStep(4);
        window.scrollTo({ top: 0, behavior: "smooth" });
        return;
      }
      if (step3View === "kit-config") {
        if (requiresCutoutMonitorForKit) {
          setStep3View("kit-cutout-monitor");
          window.scrollTo({ top: 0, behavior: "smooth" });
          return;
        }
        if (requiresCutoutPrinterForKit) {
          setStep(4);
          window.scrollTo({ top: 0, behavior: "smooth" });
          return;
        }
        setStep(6);
        window.scrollTo({ top: 0, behavior: "smooth" });
        return;
      }
      if (step3View === "kit-cutout-monitor") {
        if (requiresCutoutMonitorForKit && !selectedCutoutMonitor) return;
        if (requiresCutoutPrinterForKit) {
          setStep(4);
          window.scrollTo({ top: 0, behavior: "smooth" });
          return;
        }
        setStep(6);
        window.scrollTo({ top: 0, behavior: "smooth" });
        return;
      }
    }
    if (step === 4) {
      if ((!isKitSelected || requiresCutoutPrinterForKit) && !selectedPrinter) {
        return;
      }
      if (isKitSelected) {
        setStep(6);
        window.scrollTo({ top: 0, behavior: "smooth" });
        return;
      }
      setStep(5);
      window.scrollTo({ top: 0, behavior: "smooth" });
      return;
    }
    if (step === 5) {
      if (!isKitSelected && useReader && !selectedReader) {
        return;
      }
      setStep(6);
      window.scrollTo({ top: 0, behavior: "smooth" });
      return;
    }
    handleAddToCart();
  };

  // Navegação para Trás: espelha exatamente a rota ativa sem deixar becos sem saída
  const handleBack = () => {
    if (step === 6) {
      if (isKitSelected) {
        if (requiresCutoutPrinterForKit) {
          setStep(4);
        } else if (requiresCutoutMonitorForKit) {
          setStep(3);
          setStep3View("kit-cutout-monitor");
        } else {
          setStep(3);
          setStep3View("kit-config");
        }
      } else {
        setStep(5);
      }
      window.scrollTo({ top: 0, behavior: "smooth" });
      return;
    }
    if (step === 5) {
      setStep(4);
      window.scrollTo({ top: 0, behavior: "smooth" });
      return;
    }
    if (step === 4) {
      setStep(3);
      if (isKitSelected) {
        setStep3View(requiresCutoutMonitorForKit ? "kit-cutout-monitor" : "kit-config");
      } else {
        setStep3View("cabinet-monitor");
      }
      window.scrollTo({ top: 0, behavior: "smooth" });
      return;
    }
    if (step === 3) {
      if (step3View === "kit-cutout-monitor") {
        setStep3View("kit-config");
        window.scrollTo({ top: 0, behavior: "smooth" });
        return;
      }
      if (step3View === "cabinet-monitor" || step3View === "kit-config") {
        setStep3View("choice");
        window.scrollTo({ top: 0, behavior: "smooth" });
        return;
      }
      setStep(2);
      window.scrollTo({ top: 0, behavior: "smooth" });
      return;
    }
    if (step > 1) {
      setStep((prev) => prev - 1);
      window.scrollTo({ top: 0, behavior: "smooth" });
    } else if (onBackToHome) {
      onBackToHome();
    }
  };

  const handleSelectModel = (model: CabinetModel) => {
    hasTrackedModelRef.current = true;
    setSelectedModel(model);
    trackEvent(ANALYTICS_EVENTS.SELECT_CABINET_MODEL, {
      modelId: model.id,
      modelName: model.name,
      basePriceCents: model.basePriceCents,
    });
  };

  const handleSelectColor = (color: ColorOption) => {
    setSelectedColor(color);
    trackEvent(ANALYTICS_EVENTS.SELECT_COLOR, {
      colorId: color.id,
      colorName: color.name,
      priceAdjustmentCents: color.priceAdjustmentCents,
    });
  };

  const handleSelectMonitor = (monitor: MonitorOption | null) => {
    setSelectedMonitor(monitor);
    trackEvent(ANALYTICS_EVENTS.SELECT_MONITOR, {
      monitorId: monitor?.id || null,
      monitorName: monitor?.displayName || "Nenhum",
    });
  };

  const handleSelectPrinter = (printer: PrinterOption | null) => {
    setSelectedPrinter(printer);
    trackEvent(ANALYTICS_EVENTS.SELECT_PRINTER, {
      printerId: printer?.id || null,
      printerName: printer?.displayName || "Nenhum",
    });
  };

  const handleSelectReader = (reader: BarcodeReaderOption | null) => {
    setSelectedReader(reader);
    setUseReader(true);
    setReaderConfigured(true);
    trackEvent(ANALYTICS_EVENTS.SELECT_BARCODE_READER, {
      readerId: reader?.id || null,
      readerName: reader?.displayName || "Nenhum",
      enabled: true,
    });
  };

  const handleToggleReader = (use: boolean) => {
    setUseReader(use);
    setReaderConfigured(true);
    if (!use) {
      setSelectedReader(null);
    }
    trackEvent(ANALYTICS_EVENTS.SELECT_BARCODE_READER, {
      enabled: use,
      readerId: use ? selectedReader?.id || null : null,
    });
  };

  const handleAddToCart = () => {
    const configuration: TotemConfiguration = {
      model: selectedModel,
      color: selectedColor,
      monitor: selectedMonitor,
      printer: selectedPrinter,
      barcodeReader: effectiveStandaloneReader,
      customizationNotes: customizationNotes.trim() || undefined,
      calculatedPriceCents: pricing.pixTotalPriceCents,
      includeAssemblyService: isKitSelected ? includeAssemblyService : false,
      assemblyServicePriceCents: isKitSelected && includeAssemblyService ? 99900 : 0,
    };

    let targetId: string;
    if (editingItem) {
      // Atualiza o item existente sem criar duplicata
      updateItem(editingItem.id, configuration, editingItem.quantity);
      targetId = editingItem.id;
    } else {
      // Adiciona novo item ao carrinho e memoriza o ID gerado
      targetId = addItem(configuration, 1);
    }
    setLastAddedItemId(targetId);

    trackEvent(ANALYTICS_EVENTS.ADD_TO_CART, {
      modelId: selectedModel.id,
      modelName: selectedModel.name,
      cabinetName: selectedModel.name,
      colorId: selectedColor?.id || "",
      colorName: selectedColor?.name || "",
      monitorId: selectedMonitor?.id || "",
      monitorName: selectedMonitor?.displayName || "",
      printerId: selectedPrinter?.id || "",
      printerName: selectedPrinter?.displayName || "",
      readerId: effectiveStandaloneReader ? effectiveStandaloneReader.id : "",
      readerName: effectiveStandaloneReader ? effectiveStandaloneReader.displayName : "",
      isKitSelected,
      pixPriceCents: pricing.pixTotalPriceCents,
      cardPriceCents: pricing.cardTotalPriceCents,
      totalCents: pricing.pixTotalPriceCents,
      totalPriceCents: pricing.totalPriceCents,
      customizationNotes: customizationNotes.trim() || "",
      isEditing: !!editingItem,
      assemblyServiceSelected: isKitSelected ? includeAssemblyService : false,
      includeAssemblyService: isKitSelected ? includeAssemblyService : false,
    });

    setIsCartSuccessModalOpen(true);
  };

  // Alterna o serviço de montagem dinamicamente mesmo com o modal de sucesso aberto
  const handleToggleAssemblyInModal = () => {
    const nextVal = !includeAssemblyService;
    setIncludeAssemblyService(nextVal);

    const updatedPricing = calculateTotemPrice({
      cabinet: selectedModel,
      color: selectedColor,
      monitor: selectedMonitor,
      printer: selectedPrinter,
      barcodeReader: effectiveStandaloneReader,
      customization: null,
      kitAdjustmentCents: isKitSelected ? kitAdjustmentCents : undefined,
      includeAssemblyService: isKitSelected && nextVal,
    });

    const targetId = editingItem ? editingItem.id : lastAddedItemId;
    if (targetId) {
      const updatedConfig: TotemConfiguration = {
        model: selectedModel,
        color: selectedColor,
        monitor: selectedMonitor,
        printer: selectedPrinter,
        barcodeReader: effectiveStandaloneReader,
        customizationNotes: customizationNotes.trim() || undefined,
        calculatedPriceCents: updatedPricing.pixTotalPriceCents,
        includeAssemblyService: isKitSelected ? nextVal : false,
        assemblyServicePriceCents: isKitSelected && nextVal ? 99900 : 0,
      };
      updateItem(targetId, updatedConfig);
      trackEvent(ANALYTICS_EVENTS.VIEW_CART, {
        modelId: selectedModel.id,
        cabinetName: selectedModel.name,
        assemblyServiceSelected: isKitSelected ? nextVal : false,
        includeAssemblyService: isKitSelected ? nextVal : false,
        pixPriceCents: updatedPricing.pixTotalPriceCents,
        totalCents: updatedPricing.pixTotalPriceCents,
      });
    }
  };

  const handleResetForNewTotem = () => {
    setEditingItem(null);
    setSelectedModel(CABINET_MODELS.find((m) => m.id === "cabinet-wall") || CABINET_MODELS[0]);
    setSelectedColor(COLOR_OPTIONS[0]);
    setSelectedMonitor(null);
    setSelectedPrinter(null);
    setUseReader(false);
    setSelectedReader(null);
    setReaderConfigured(true);
    setCustomizationNotes("");
    setIncludeAssemblyService(false);
    setPurchaseMode(null);
    setStep3View("choice");
    setLastAddedItemId(null);
    setStep(1);
    setIsCartSuccessModalOpen(false);
  };

  // Passos dinâmicos conforme a rota escolhida (Apenas Gabinete vs Gabinete + Kit)
  type StepKey =
    | "1"
    | "2"
    | "3-choice"
    | "3-mon"
    | "3-kit"
    | "3-cutout-mon"
    | "4"
    | "5"
    | "6"
    | "future-equip"
    | "future-rev";

  interface ConfigStepPill {
    id: StepKey;
    displayNum: string;
    label: string;
    subtitle: string;
    icon: React.ComponentType<{ className?: string }>;
    isPreviewOnly?: boolean;
  }

  const activeStepKey: StepKey = useMemo(() => {
    if (step === 1) return "1";
    if (step === 2) return "2";
    if (step === 3) {
      if (step3View === "cabinet-monitor") return "3-mon";
      if (step3View === "kit-config") return "3-kit";
      if (step3View === "kit-cutout-monitor") return "3-cutout-mon";
      return "3-choice";
    }
    if (step === 4) return "4";
    if (step === 5) return "5";
    return "6";
  }, [step, step3View]);

  const CONFIG_STEPS: ConfigStepPill[] = useMemo(() => {
    const baseSteps: Omit<ConfigStepPill, "displayNum">[] = [
      { id: "1", label: "Formato", subtitle: "Gabinete", icon: Box },
      { id: "2", label: "Acabamento", subtitle: "MDF BP", icon: Palette },
      {
        id: "3-choice",
        label: "Modalidade",
        subtitle:
          purchaseMode === "kit"
            ? "Gabinete + Kit"
            : purchaseMode === "cabinet"
            ? "Só Gabinete"
            : "Gabinete ou Kit?",
        icon: purchaseMode === "kit" ? Boxes : purchaseMode === "cabinet" ? Package : Layers,
      },
    ];

    if (purchaseMode === "cabinet") {
      baseSteps.push(
        { id: "3-mon", label: "Monitor", subtitle: "Furação CNC", icon: Tv },
        { id: "4", label: "Impressora", subtitle: "Térmica", icon: Printer },
        { id: "5", label: "Leitor", subtitle: "Código 2D", icon: QrCode },
        { id: "6", label: "Revisão", subtitle: "Ficha CNC", icon: CheckCircle2 }
      );
    } else if (purchaseMode === "kit") {
      baseSteps.push({
        id: "3-kit",
        label: "Kit & Montagem",
        subtitle: includeAssemblyService ? "100% Montado" : "Em Peças",
        icon: SlidersHorizontal,
      });
      if (requiresCutoutMonitorForKit) {
        baseSteps.push({
          id: "3-cutout-mon",
          label: "Seu Monitor",
          subtitle: selectedCutoutMonitor ? selectedCutoutMonitor.displayName : "Furação CNC",
          icon: Tv,
        });
      }
      if (requiresCutoutPrinterForKit) {
        baseSteps.push({
          id: "4",
          label: "Sua Impressora",
          subtitle: selectedPrinter ? selectedPrinter.displayName : "Rasgo CNC",
          icon: Printer,
        });
      }
      baseSteps.push({
        id: "6",
        label: "Revisão",
        subtitle: "Ficha CNC",
        icon: CheckCircle2,
      });
    } else {
      baseSteps.push(
        { id: "future-equip", label: "Equipamentos", subtitle: "Após escolher acima", icon: Tv, isPreviewOnly: true },
        { id: "future-rev", label: "Revisão", subtitle: "Ficha CNC", icon: CheckCircle2, isPreviewOnly: true }
      );
    }

    return baseSteps.map((item, idx) => ({
      ...item,
      displayNum: String(idx + 1),
    }));
  }, [
    purchaseMode,
    includeAssemblyService,
    requiresCutoutMonitorForKit,
    selectedCutoutMonitor,
    requiresCutoutPrinterForKit,
    selectedPrinter,
  ]);

  const activeStepIndex = Math.max(
    0,
    CONFIG_STEPS.findIndex((s) => s.id === activeStepKey)
  );
  const displayStepNumber = activeStepIndex + 1;
  const displayTotalSteps = CONFIG_STEPS.length;

  // Resumo vivo da montagem para o atalho "Tirar dúvidas no WhatsApp" e recuperação de abandono
  // (preço apenas estimativo — o backend recalcula no checkout)
  const whatsAppSummary = useMemo<ConfiguratorWhatsAppSummary>(() => {
    let monitorLabel: string | null = null;
    if (isKitSelected && selectedMonitor) {
      monitorLabel = hasMonitorInKit
        ? `Kit de Montagem (${selectedMonitor.displayName})`
        : `Kit sem monitor${selectedCutoutMonitor ? ` — furo p/ ${selectedCutoutMonitor.displayName}` : ""}`;
    } else if (selectedMonitor) {
      monitorLabel = `${selectedMonitor.displayName} (furo p/ meu monitor)`;
    }
    let printerLabel: string | null = null;
    if (isKitSelected && hasPrinterInKit) {
      printerLabel = "Inclusa no Kit";
    } else if (selectedPrinter) {
      printerLabel = `${selectedPrinter.displayName} (berço p/ minha impressora)`;
    }
    let readerLabel: string | null = null;
    if (isKitSelected && hasReaderInKit) {
      readerLabel = "Incluso no Kit";
    } else if (readerConfigured && step >= 5) {
      readerLabel = useReader && selectedReader ? `${selectedReader.displayName} (janela p/ meu leitor)` : "Sem leitor";
    }
    return {
      modelId: selectedModel.id,
      modelName: selectedModel.name,
      colorName: step >= 2 ? selectedColor?.name || null : null,
      purchaseModeLabel: purchaseMode ? (purchaseMode === "kit" ? "Gabinete + Kit" : "Apenas Gabinete") : null,
      monitorLabel,
      printerLabel,
      readerLabel,
      includeAssemblyService: isKitSelected && includeAssemblyService,
      estimatedPixCents: pricing.pixTotalPriceCents,
      stepNumber: displayStepNumber,
      totalSteps: displayTotalSteps,
    };
  }, [
    isKitSelected,
    selectedMonitor,
    hasMonitorInKit,
    selectedCutoutMonitor,
    hasPrinterInKit,
    selectedPrinter,
    hasReaderInKit,
    readerConfigured,
    useReader,
    selectedReader,
    selectedModel.id,
    selectedModel.name,
    step,
    selectedColor?.name,
    purchaseMode,
    includeAssemblyService,
    pricing.pixTotalPriceCents,
    displayStepNumber,
    displayTotalSteps,
  ]);

  // Destaque temporário do preço na barra fixa (acionado pelo aviso "Ver meu preço")
  const [highlightStickyPrice, setHighlightStickyPrice] = useState(false);
  useEffect(() => {
    if (!highlightStickyPrice) return;
    const t = setTimeout(() => setHighlightStickyPrice(false), 2400);
    return () => clearTimeout(t);
  }, [highlightStickyPrice]);

  const handleClickStepperPill = (id: StepKey) => {
    if (id === "1") {
      setStep(1);
      return;
    }
    if (id === "2") {
      setStep(2);
      return;
    }
    if (id === "3-choice" || id === "future-equip" || id === "future-rev") {
      setStep(3);
      setStep3View("choice");
      return;
    }
    if (id === "3-mon") {
      setStep(3);
      setStep3View("cabinet-monitor");
      return;
    }
    if (id === "3-kit") {
      setStep(3);
      setStep3View("kit-config");
      return;
    }
    if (id === "3-cutout-mon") {
      setStep(3);
      setStep3View("kit-cutout-monitor");
      return;
    }
    if (id === "4") {
      if (!purchaseMode) {
        setStep(3);
        setStep3View("choice");
        return;
      }
      if (purchaseMode === "cabinet" && (!selectedMonitor || isItemKit(selectedMonitor))) {
        setStep(3);
        setStep3View("cabinet-monitor");
        return;
      }
      if (purchaseMode === "kit" && requiresCutoutMonitorForKit && !selectedCutoutMonitor) {
        setStep(3);
        setStep3View("kit-cutout-monitor");
        return;
      }
      setStep(4);
      return;
    }
    if (id === "5") {
      if (purchaseMode !== "cabinet") {
        setStep(3);
        setStep3View("choice");
        return;
      }
      if (!selectedMonitor || isItemKit(selectedMonitor)) {
        setStep(3);
        setStep3View("cabinet-monitor");
        return;
      }
      if (!selectedPrinter) {
        setStep(4);
        return;
      }
      setStep(5);
      return;
    }
    if (id === "6") {
      if (!purchaseMode) {
        setStep(3);
        setStep3View("choice");
        return;
      }
      if (purchaseMode === "cabinet") {
        if (!selectedMonitor || isItemKit(selectedMonitor)) {
          setStep(3);
          setStep3View("cabinet-monitor");
          return;
        }
        if (!selectedPrinter) {
          setStep(4);
          return;
        }
        if (!readerConfigured || (useReader && !selectedReader)) {
          setStep(5);
          return;
        }
      } else {
        if (!isKitSelected) {
          setStep(3);
          setStep3View("kit-config");
          return;
        }
        if (requiresCutoutMonitorForKit && !selectedCutoutMonitor) {
          setStep(3);
          setStep3View("kit-cutout-monitor");
          return;
        }
        if (requiresCutoutPrinterForKit && !selectedPrinter) {
          setStep(4);
          return;
        }
      }
      setStep(6);
    }
  };

  return (
    <div className="flex-1 flex flex-col justify-start pb-44 sm:pb-40">
      <div className="max-w-7xl mx-auto px-3 sm:px-6 w-full flex-1 flex flex-col pt-2 sm:pt-3">
        {/* Topo: Identificação Enxuta + Cardápio Digital dos Passos */}
        <div className="space-y-2 mb-2 sm:mb-3 shrink-0">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <span className="text-[11px] font-black text-[#0071e3] uppercase tracking-wider whitespace-nowrap">
                Configurador Pro
              </span>
              <span className="hidden sm:inline text-slate-300 dark:text-slate-700">•</span>
              <span className="hidden sm:inline text-xs text-slate-500 font-medium">
                Gabinete Industrial de Autoatendimento
              </span>
              {editingItem && (
                <Badge variant="warning" className="text-[10px] shrink-0">
                  Editando Item
                </Badge>
              )}
            </div>

            <div className="flex items-center gap-2">
              <ConfiguratorWhatsAppLink
                variant="pill"
                summary={whatsAppSummary}
                source="configurator_header"
                buttonId="btn-configurator-whatsapp-header"
              />
              <button
                onClick={() => {
                  setIsMobileViewerOpen(true);
                  trackEvent(ANALYTICS_EVENTS.VIEW_3D_MODEL, {
                    modelId: selectedModel.id,
                    modelName: selectedModel.name,
                    source: "mobile_top_header",
                  });
                }}
                className="lg:hidden px-2.5 py-0.5 rounded-full bg-blue-50 dark:bg-indigo-950/40 hover:bg-blue-100 border border-blue-200 dark:border-indigo-800 text-[#0071e3] dark:text-cyan-300 text-[11px] font-bold flex items-center gap-1 active:scale-95 transition-all shadow-sm cursor-pointer"
                title="Ver Fotos e Vídeos do Gabinete"
              >
                <ImageIcon className="w-3 h-3 text-[#0071e3] dark:text-cyan-300" />
                <span>Ver Fotos</span>
              </button>

              <div className="hidden sm:flex items-center gap-1.5 text-xs text-slate-500 font-medium">
                <span>
                  Etapa <strong>0{displayStepNumber}</strong> de <strong>0{displayTotalSteps}</strong>
                </span>
              </div>
            </div>
          </div>

          {/* Barra de Categorias / Passos Adaptativa */}
          <div className="flex items-center gap-1 sm:gap-2 overflow-x-auto no-scrollbar scroll-px-3 p-1 rounded-2xl bg-white/80 dark:bg-slate-900/80 border border-black/10 dark:border-slate-800 backdrop-blur-md shadow-sm">
            {CONFIG_STEPS.map((s, idx) => {
              const Icon = s.icon;
              const isActive = idx === activeStepIndex;
              const isCompleted = idx < activeStepIndex;
              const isPreviewOnly = Boolean(s.isPreviewOnly);

              return (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => handleClickStepperPill(s.id)}
                  className={`min-h-[34px] flex items-center gap-1.5 sm:gap-2 py-1.5 px-2.5 sm:px-3 rounded-xl text-[11px] sm:text-xs font-bold transition-all shrink-0 whitespace-nowrap cursor-pointer ${
                    isActive
                      ? "bg-[#0071e3] text-white shadow-md shadow-blue-500/25 ring-2 ring-[#0071e3]/30"
                      : isPreviewOnly
                      ? "bg-slate-100/80 dark:bg-slate-800/50 text-slate-400 dark:text-slate-500 border border-dashed border-slate-300 dark:border-slate-700 hover:bg-slate-200/60"
                      : isCompleted
                      ? "bg-blue-50 dark:bg-indigo-950/40 text-[#0071e3] dark:text-indigo-300 hover:bg-blue-100"
                      : "text-slate-700 dark:text-slate-300 hover:bg-black/5 hover:text-black dark:hover:text-white"
                  }`}
                  title={`Passo ${s.displayNum}: ${s.label}`}
                >
                  <div
                    className={`w-4 h-4 rounded-full flex items-center justify-center text-[9px] font-black shrink-0 ${
                      isActive
                        ? "bg-white/20 text-white"
                        : isPreviewOnly
                        ? "bg-slate-200 dark:bg-slate-700 text-slate-500"
                        : isCompleted
                        ? "bg-[#0071e3] text-white"
                        : "bg-black/5 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border border-black/10 dark:border-slate-700"
                    }`}
                  >
                    {isCompleted ? <Check className="w-2.5 h-2.5 stroke-[3]" /> : s.displayNum}
                  </div>
                  <Icon className="w-3.5 h-3.5 shrink-0 opacity-90" />
                  <span className="truncate">{s.label}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Layout Desktop e Notebook em Duas Colunas com Rolagem Livre */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 lg:gap-6 items-start">
          {/* Coluna Esquerda: Preview Visual Permanente do Gabinete */}
          <div className="hidden lg:flex lg:col-span-4 lg:sticky lg:top-20 flex-col justify-between lg:h-[calc(100vh-11.5rem)] lg:min-h-[480px] lg:max-h-[680px] overflow-hidden">
            <Card className="p-3 sm:p-3.5 border-black/10 dark:border-slate-800 bg-white/95 dark:bg-slate-900/70 backdrop-blur-xl shadow-md rounded-2xl flex flex-col justify-between h-full space-y-2.5 overflow-hidden">
              <div className="flex items-center justify-between shrink-0">
                <span className="text-[11px] font-bold text-slate-500 uppercase tracking-wider">
                  {step === 3
                    ? step3View === "choice"
                      ? "Visualização do Gabinete"
                      : step3View === "kit-cutout-monitor"
                      ? "Seu Monitor (Furação CNC)"
                      : step3View === "kit-config"
                      ? "Kit de Montagem Completo"
                      : "Visualização do Monitor"
                    : step === 4
                    ? "Visualização da Impressora"
                    : step === 5
                    ? "Visualização do Leitor"
                    : "Visualização do Gabinete"}
                </span>
                <Badge variant={isKitSelected ? "primary" : "secondary"} className="text-[9px]">
                  {step === 3 && step3View === "choice"
                    ? "Fotos Reais"
                    : isKitSelected && step === 3
                    ? "Pacote Hardware"
                    : step >= 3 && step <= 5
                    ? "Item Selecionado"
                    : "Fotos Reais"}
                </Badge>
              </div>

              {/* Visualizador de Fotos e Vídeos com Suporte a Equipamentos e Totem */}
              <div className="flex-1 min-h-0 flex items-center justify-center overflow-hidden">
                <TotemViewer3DWrapper
                  selectedModel={selectedModel}
                  selectedColor={selectedColor}
                  selectedMonitor={
                    step === 3 && step3View === "kit-cutout-monitor" && selectedCutoutMonitor
                      ? selectedCutoutMonitor
                      : selectedMonitor
                  }
                  selectedPrinter={selectedPrinter}
                  selectedReader={selectedReader}
                  useReader={useReader}
                  currentStep={step === 3 && step3View === "choice" ? 2 : step}
                  hasPrinter={!!selectedPrinter}
                  hasScanner={useReader && !!selectedReader}
                />
              </div>

              {/* Resumo Dinâmico Compacto Lateral */}
              <div className="space-y-1.5 text-xs border-t border-black/10 dark:border-slate-800/80 pt-2 text-slate-500 dark:text-slate-400 shrink-0">
                <div className="flex justify-between items-center gap-2">
                  <span className="shrink-0 font-medium">Modelo:</span>
                  <span className="font-bold text-[#1d1d1f] dark:text-white text-right leading-tight">
                    {selectedModel.name}
                  </span>
                </div>
                <div className="flex justify-between items-center gap-2">
                  <span className="shrink-0 font-medium">Acabamento:</span>
                  <div className="flex items-center gap-1.5 justify-end min-w-0">
                    <span
                      className="w-3.5 h-3.5 rounded-full border border-black/20 dark:border-white/30 shrink-0 shadow-xs ring-1 ring-black/10"
                      style={{
                        background: selectedColor.hexReference,
                        boxShadow:
                          selectedColor.slug === "white"
                            ? "inset 0 0 0 1px rgba(0,0,0,0.15), 0 1px 2px rgba(0,0,0,0.12)"
                            : undefined,
                      }}
                    />
                    <span className="font-semibold text-[#1d1d1f] dark:text-white text-right leading-tight break-words">
                      {selectedColor.name}
                    </span>
                  </div>
                </div>
                {purchaseMode && (
                  <div className="flex justify-between items-center gap-2">
                    <span className="shrink-0 font-medium">Modalidade:</span>
                    <span className="font-bold text-[#0071e3] dark:text-cyan-400 text-right leading-tight">
                      {purchaseMode === "kit" ? "Gabinete + Kit" : "Apenas Gabinete"}
                    </span>
                  </div>
                )}
                {selectedMonitor ? (
                  <>
                    <div className="flex justify-between items-center gap-2">
                      <span className="shrink-0 font-medium">
                        {isKitSelected ? "Kit / Adicionais:" : "Seu Monitor (Só Corte):"}
                      </span>
                      <span className="font-semibold text-[#1d1d1f] dark:text-white text-right leading-tight">
                        {isKitSelected
                          ? `Kit / Peças (${activeKitItems.filter((i) => i.selected && (i.priceCents || 0) > 0).length} pagos)`
                          : `${selectedMonitor.displayName} (NÃO incluso)`}
                      </span>
                    </div>
                    {requiresCutoutMonitorForKit && (
                      <div className="flex justify-between items-center gap-2">
                        <span className="shrink-0 font-medium">Seu Monitor (Só Corte):</span>
                        <span
                          className={`font-semibold text-right leading-tight ${
                            selectedCutoutMonitor
                              ? "text-emerald-600 dark:text-emerald-400"
                              : "text-amber-600 dark:text-amber-400"
                          }`}
                        >
                          {selectedCutoutMonitor
                            ? `${selectedCutoutMonitor.displayName} (NÃO incluso)`
                            : "Pendente (Obrigatório)"}
                        </span>
                      </div>
                    )}
                    {pricing.cabinetStructureAdjustmentCents > 0 && (() => {
                      const monRes = resolveMonitorCabinetImpact(selectedMonitor);
                      const delta = formatMonitorStructuralDeltaLabel(monRes.impact);
                      return (
                        <div className="flex justify-between items-start gap-2">
                          <span className="shrink-0 font-medium text-amber-700 dark:text-amber-300">
                            Gabinete Ampliado:
                          </span>
                          <span className="font-bold text-amber-700 dark:text-amber-300 text-right leading-tight">
                            + {formatBRL(pricing.cabinetStructureAdjustmentCents)}
                            {delta && (
                              <span className="block text-[9px] font-medium text-slate-500 dark:text-slate-400">
                                {delta}
                              </span>
                            )}
                          </span>
                        </div>
                      );
                    })()}
                  </>
                ) : step === 3 && step3View === "cabinet-monitor" ? (
                  <div className="flex justify-between items-center gap-2">
                    <span className="shrink-0 font-medium">Seu Monitor (Só Corte):</span>
                    <span className="font-bold text-amber-600 dark:text-amber-400 text-right leading-tight flex items-center gap-1 justify-end">
                      <span className="w-1.5 h-1.5 rounded-full bg-amber-500 animate-pulse" />
                      Seleção Obrigatória
                    </span>
                  </div>
                ) : null}

                {(isKitSelected || selectedPrinter) && (
                  <div className="flex justify-between items-center gap-2">
                    <span className="shrink-0 font-medium">
                      {!isKitSelected || requiresCutoutPrinterForKit
                        ? "Sua Impressora (Só Berço):"
                        : "Impressora:"}
                    </span>
                    <span
                      className={`font-semibold text-right leading-tight ${
                        requiresCutoutPrinterForKit && !selectedPrinter
                          ? "text-amber-600 dark:text-amber-400"
                          : "text-[#1d1d1f] dark:text-white"
                      }`}
                    >
                      {isKitSelected
                        ? hasPrinterInKit
                          ? "Inclusa no Pedido"
                          : selectedPrinter
                          ? `${selectedPrinter.displayName} (NÃO inclusa)`
                          : "Pendente (Obrigatório)"
                        : `${selectedPrinter?.displayName} (NÃO inclusa)`}
                    </span>
                  </div>
                )}

                {readerConfigured && (!useReader || selectedReader) && (
                  <div className="flex justify-between items-center gap-2">
                    <span className="shrink-0 font-medium">
                      {useReader && selectedReader ? "Seu Leitor (Só Janela):" : "Leitor 2D:"}
                    </span>
                    <span className="font-semibold text-[#1d1d1f] dark:text-white text-right leading-tight">
                      {useReader && selectedReader
                        ? `${selectedReader.displayName} (NÃO incluso)`
                        : "Sem leitor (Gabinete liso)"}
                    </span>
                  </div>
                )}

                {isKitSelected && (
                  <div className="flex justify-between items-center gap-2">
                    <span
                      className={`shrink-0 font-medium flex items-center gap-1 ${
                        includeAssemblyService
                          ? "text-amber-600 dark:text-amber-400"
                          : "text-slate-500 dark:text-slate-400"
                      }`}
                    >
                      {includeAssemblyService && <Wrench className="w-3 h-3" />}
                      Montagem:
                    </span>
                    <span
                      className={`text-right leading-tight text-[11px] ${
                        includeAssemblyService
                          ? "font-extrabold text-amber-600 dark:text-amber-400"
                          : "font-semibold text-[#1d1d1f] dark:text-white"
                      }`}
                    >
                      {includeAssemblyService ? "100% Montado (+ R$ 999)" : "Em peças (R$ 0)"}
                    </span>
                  </div>
                )}

                <div className="pt-2 border-t border-black/10 dark:border-slate-800 space-y-1">
                  <div className="flex justify-between items-center">
                    <div className="flex items-center gap-1.5">
                      <span className="font-bold text-slate-700 dark:text-slate-300 text-xs sm:text-sm">Total Atual:</span>
                      <span className="text-[9px] font-black px-1.5 py-0.5 rounded-full bg-emerald-100 dark:bg-emerald-950/80 text-emerald-700 dark:text-emerald-400 uppercase tracking-wide">
                        no PIX
                      </span>
                    </div>
                    <span className="text-lg sm:text-xl font-black text-emerald-600 dark:text-emerald-400">
                      {formatBRL(pricing.pixTotalPriceCents)}
                    </span>
                  </div>
                  <div className="space-y-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                    <div className="flex justify-between items-center gap-2">
                      <span>Cartão 1x (à vista):</span>
                      <span className="font-semibold text-slate-700 dark:text-slate-200">
                        {formatBRL(pricing.cardTotalPriceCents)}
                      </span>
                    </div>
                    <div className="flex justify-between items-center gap-2">
                      <span>Cartão em 10x (juros MP):</span>
                      <span className="font-medium text-slate-600 dark:text-slate-300">
                        ~10x de {formatBRL(pricing.card10xInstallmentCents)}
                      </span>
                    </div>
                  </div>
                </div>
              </div>
            </Card>
          </div>

          {/* Coluna Direita: Área do Passo Ativo (Espaço Integral em Mobile, Tablet, Notebook e Desktop) */}
          <div className="lg:col-span-8 flex flex-col justify-start pb-8">
            {step === 1 && (
              <>
                {/* Banner Compacto Mobile: Prova Social, Economia -50% e Acesso Imediato às Fotos Reais */}
                <button
                  type="button"
                  onClick={() => {
                    setIsMobileViewerOpen(true);
                    trackEvent(ANALYTICS_EVENTS.VIEW_3D_MODEL, {
                      modelId: selectedModel.id,
                      modelName: selectedModel.name,
                      source: "mobile_step1_banner",
                    });
                  }}
                  className="lg:hidden mb-3 w-full px-3 py-2 rounded-2xl bg-gradient-to-r from-emerald-500/12 via-blue-50/80 to-indigo-50/80 dark:from-emerald-950/50 dark:via-slate-900 dark:to-indigo-950/40 border border-emerald-500/25 dark:border-indigo-800/70 flex items-center justify-between gap-2.5 text-left active:scale-[0.99] transition-transform cursor-pointer shadow-xs"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div className="w-10 h-10 rounded-xl bg-white dark:bg-slate-950 border border-black/10 dark:border-slate-800 p-1 flex items-center justify-center shrink-0">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={selectedModel.mainImage || "/models/cabinet-wall.svg"}
                        alt={selectedModel.name}
                        className="h-full w-auto object-contain"
                      />
                    </div>
                    <div className="min-w-0">
                      <span className="inline-flex items-center gap-1 text-[10px] font-black uppercase tracking-wide text-emerald-700 dark:text-emerald-300">
                        ✓ Direto da Fábrica • Economize +50%
                      </span>
                      <p className="text-[11px] font-semibold text-slate-700 dark:text-slate-200 leading-snug">
                        Furação CNC grátis + Envio p/ todo o Brasil
                      </p>
                    </div>
                  </div>
                  <span className="px-2.5 py-1 rounded-full bg-white/95 dark:bg-slate-900 border border-[#0071e3]/30 text-[#0071e3] dark:text-cyan-300 text-[10px] font-extrabold shrink-0 whitespace-nowrap flex items-center gap-1">
                    <ImageIcon className="w-3 h-3" />
                    Fotos
                  </span>
                </button>

                <StepModel
                  models={catalog.models}
                  selectedModel={selectedModel}
                  onSelectModel={handleSelectModel}
                />
              </>
            )}

            {step === 2 && (
              <StepColor
                colors={catalog.colors}
                selectedColor={selectedColor}
                onSelectColor={handleSelectColor}
              />
            )}

            {step === 3 && step3View === "choice" && (
              <StepPurchaseMode
                cabinetName={selectedModel.name}
                purchaseMode={purchaseMode}
                cabinetPixCents={cabinetPreviewPricing.pixTotalPriceCents}
                cabinetCardCents={cabinetPreviewPricing.cardTotalPriceCents}
                kitPixCents={kitPreviewPricing.pixTotalPriceCents}
                kitCardCents={kitPreviewPricing.cardTotalPriceCents}
                kitOnlyCents={previewKitOnlyCents}
                kitAccessoryCount={previewKitAccessoryCount}
                kitPcName={
                  previewKitActiveMonitor?.name ||
                  (previewKitPausedMonitor
                    ? "acessórios e estrutura do Kit (PC All-in-One pausado sem estoque)"
                    : "peças selecionadas do Kit (sem PC/Monitor incluso — furação grátis para sua tela)")
                }
                kitPcShortSpecs={
                  previewKitActiveMonitor
                    ? [
                        ...(previewKitActiveMonitor.specs?.length
                          ? previewKitActiveMonitor.specs
                              .slice(1, 3)
                              .map((s) => s.replace(/^[^:]+:\s*/, ""))
                          : ['PC Touch 21,5" Core i7 • 16GB']),
                        previewKitIncludesPrinter ? "Impressora Térmica 80mm" : "Sem Impressora no Kit",
                      ]
                    : [
                        ...(previewKitIncludesPrinter ? ["Impressora Térmica 80mm"] : []),
                        "Furação CNC p/ Seu Monitor",
                      ]
                }
                kitPcNotice={
                  previewKitActiveMonitor
                    ? [
                        previewKitActiveMonitor.osNotice,
                        previewKitActiveMonitor.warrantyInfo
                          ? `Garantia ${previewKitActiveMonitor.warrantyInfo}`
                          : null,
                      ]
                        .filter(Boolean)
                        .join(" • ") || undefined
                    : previewKitPausedMonitor?.pausedReason ||
                      "Configuração atual do Kit sem PC/Monitor incluso (furação CNC para sua tela grátis)."
                }
                onSelectCabinet={() => handleChooseCabinetMode(false)}
                onSelectKit={handleChooseKitMode}
              />
            )}

            {step === 3 && step3View === "cabinet-monitor" && (
              <StepMonitor
                monitors={catalog.monitors}
                selectedMonitor={selectedMonitor}
                onSelectMonitor={handleSelectMonitor}
                onRequestCustomization={() => setIsCustomModalOpen(true)}
                cabinetName={selectedModel.name}
                cabinetBasePixCents={selectedModel.pixPriceCents || selectedModel.basePriceCents}
                cabinetBaseCardCents={selectedModel.basePriceCents}
                isKitCutoutMonitorMode={false}
                onSwitchPurchaseMode={() => {
                  setStep3View("choice");
                  window.scrollTo({ top: 0, behavior: "smooth" });
                }}
              />
            )}

            {step === 3 && step3View === "kit-config" && (
              <StepKit
                kitMonitor={
                  (isKitSelected && selectedMonitor) ||
                  defaultKitMonitor ||
                  HOMOLOGATED_MONITORS.find((m) => isItemKit(m)) ||
                  HOMOLOGATED_MONITORS[0]
                }
                availableKits={availableKits}
                onSelectKitOption={handleSelectKitOption}
                cabinetName={selectedModel.name}
                cabinetBasePixCents={cabinetPreviewPricing.pixTotalPriceCents}
                includeAssemblyService={includeAssemblyService}
                onToggleAssemblyService={setIncludeAssemblyService}
                onUpdateKitItems={handleUpdateKitItems}
                onSwitchToCabinet={() => handleChooseCabinetMode(false)}
                selectedCutoutMonitorName={selectedCutoutMonitor?.displayName || null}
                selectedCutoutPrinterName={selectedPrinter?.displayName || null}
                onJumpToCutoutMonitor={() => {
                  setStep3View("kit-cutout-monitor");
                  window.scrollTo({ top: 0, behavior: "smooth" });
                }}
                onJumpToCutoutPrinter={() => {
                  setStep(4);
                  window.scrollTo({ top: 0, behavior: "smooth" });
                }}
              />
            )}

            {step === 3 && step3View === "kit-cutout-monitor" && (
              <StepMonitor
                monitors={catalog.monitors}
                selectedMonitor={selectedMonitor}
                onSelectMonitor={handleSelectMonitor}
                onRequestCustomization={() => setIsCustomModalOpen(true)}
                cabinetName={selectedModel.name}
                cabinetBasePixCents={selectedModel.pixPriceCents || selectedModel.basePriceCents}
                cabinetBaseCardCents={selectedModel.basePriceCents}
                isKitCutoutMonitorMode={requiresCutoutMonitorForKit}
                onSwitchPurchaseMode={() => {
                  setStep3View("kit-config");
                  window.scrollTo({ top: 0, behavior: "smooth" });
                }}
              />
            )}

            {step === 4 && (
              <StepPrinter
                printers={catalog.printers}
                selectedPrinter={selectedPrinter}
                onSelectPrinter={handleSelectPrinter}
                onRequestCustomization={() => setIsCustomModalOpen(true)}
                isKitWithoutPrinter={requiresCutoutPrinterForKit}
                cabinetName={selectedModel.name}
              />
            )}

            {step === 5 && (
              <StepReader
                readers={catalog.readers}
                useReader={useReader}
                selectedReader={selectedReader}
                onToggleUseReader={handleToggleReader}
                onSelectReader={handleSelectReader}
                onRequestCustomization={() => setIsCustomModalOpen(true)}
              />
            )}

            {step === 6 && (
              <StepReview
                model={selectedModel}
                color={selectedColor}
                monitor={selectedMonitor}
                printer={selectedPrinter}
                reader={effectiveStandaloneReader}
                useReader={!hasReaderInKit && useReader}
                pricing={pricing}
                includeAssemblyService={includeAssemblyService}
                onToggleAssemblyService={setIncludeAssemblyService}
                customizationNotes={customizationNotes}
                onChangeNotes={setCustomizationNotes}
                onEditStep={(stepNum) => {
                  if (stepNum === 3) {
                    setStep(3);
                    setStep3View(isKitSelected || purchaseMode === "kit" ? "kit-config" : "cabinet-monitor");
                  } else {
                    setStep(stepNum);
                  }
                  window.scrollTo({ top: 0, behavior: "smooth" });
                }}
                onEditCutoutMonitor={() => {
                  setStep(3);
                  setStep3View("kit-cutout-monitor");
                  window.scrollTo({ top: 0, behavior: "smooth" });
                }}
                availableKits={availableKits}
                availableMonitors={catalog.monitors}
                catalogPrinters={catalog.printers}
                catalogReaders={catalog.readers}
                onApplyEquipmentUpsell={handleApplyEquipmentUpsell}
                onApplyCustomUpsell={handleApplyCustomUpsell}
                onRemoveKit={() => handleChooseCabinetMode(true)}
                onAddToCart={handleAddToCart}
              />
            )}

            {/* Atalho "Tirar dúvidas no WhatsApp" com o resumo da montagem atual (o flutuante global fica oculto aqui) */}
            {step < 6 && (
              <ConfiguratorWhatsAppLink
                variant="strip"
                summary={whatsAppSummary}
                source={`configurator_inline_step${step}`}
                buttonId="btn-configurator-whatsapp-inline"
              />
            )}
          </div>
        </div>
      </div>

      {/* Barra Fixa Inferior Mobile */}
      <StickyBottomBar
        currentStep={displayStepNumber}
        totalSteps={displayTotalSteps}
        totalPriceCents={pricing.totalPriceCents}
        cardTotalPriceCents={pricing.cardTotalPriceCents}
        onNext={handleNext}
        onBack={handleBack}
        isLastStep={step === 6}
        isNextDisabled={isNextDisabled}
        priceLabel={step < 6 ? "Sua montagem" : "Total Atual"}
        highlightPrice={highlightStickyPrice}
        nextButtonLabel={
          step === 3 && step3View === "choice" && !purchaseMode
            ? "Escolha uma Opção"
            : step === 3 && step3View === "cabinet-monitor" && (!selectedMonitor || isItemKit(selectedMonitor))
            ? "Selecione o Monitor"
            : step === 3 && step3View === "kit-config" && requiresCutoutMonitorForKit && !selectedCutoutMonitor
            ? "Informar Meu Monitor"
            : step === 3 && step3View === "kit-config" && requiresCutoutPrinterForKit
            ? "Informar Minha Impressora"
            : step === 3 && step3View === "kit-config"
            ? "Avançar para Revisão"
            : step === 3 && step3View === "kit-cutout-monitor" && !selectedCutoutMonitor
            ? "Selecione seu Monitor"
            : step === 3 && step3View === "kit-cutout-monitor"
            ? requiresCutoutPrinterForKit
              ? "Informar Minha Impressora"
              : "Avançar para Revisão"
            : step === 4 && (!isKitSelected || requiresCutoutPrinterForKit) && !selectedPrinter
            ? "Selecione a Impressora"
            : step === 4 && isKitSelected
            ? "Avançar para Revisão"
            : step === 5 && !isKitSelected && useReader && !selectedReader
            ? "Selecione o Leitor"
            : undefined
        }
      />

      {/* Recuperação leve de abandono (exit-intent desktop / inatividade mobile nas etapas 1-3) */}
      <ConfiguratorAbandonNudge
        step={step}
        summary={whatsAppSummary}
        onContinue={() => setHighlightStickyPrice(true)}
        disabled={isCustomModalOpen || isCartSuccessModalOpen || isShareAfterBuildOpen || isMobileViewerOpen}
      />

      {/* Modal de Personalização Especial */}
      <ConfiguratorModalCustomization
        isOpen={isCustomModalOpen}
        onClose={() => setIsCustomModalOpen(false)}
      />

      {/* Modal de Confirmação de Carrinho */}
      <Modal
        isOpen={isCartSuccessModalOpen}
        onClose={() => setIsCartSuccessModalOpen(false)}
        title={editingItem ? "Gabinete Atualizado com Sucesso!" : "Gabinete Adicionado ao Carrinho!"}
        description="A configuração foi salva com sucesso e está pronta para compra ou duplicação."
      >
        <div className="py-2 space-y-3 text-xs sm:text-sm text-slate-600 dark:text-slate-300">
          <div className="p-3.5 rounded-2xl bg-[#f8f9fa] dark:bg-slate-950 border border-black/10 dark:border-slate-800 space-y-1">
            <p className="font-bold text-[#1d1d1f] dark:text-white">{selectedModel.name} ({selectedColor.name})</p>
            <p className="text-slate-500 dark:text-slate-400">
              Monitor: {selectedMonitor?.displayName || "Sob Medida"}
              {isKitSelected && !hasMonitorInKit && selectedCutoutMonitor
                ? ` • Tela do Cliente: ${selectedCutoutMonitor.displayName}`
                : ""}{" "}
              • Impressora:{" "}
              {isKitSelected && hasPrinterInKit
                ? "Inclusa no Kit"
                : selectedPrinter?.displayName || "Padrão"}
            </p>
            {isKitSelected && includeAssemblyService && (
              <div className="flex items-center gap-1.5 text-xs text-amber-600 dark:text-amber-400 font-bold pt-0.5">
                <Wrench className="w-3.5 h-3.5 shrink-0" />
                <span>Serviço de Montagem de Fábrica Incluso (+ R$ 999,00)</span>
              </div>
            )}
            <div className="pt-1.5 space-y-0.5">
              <div className="flex items-baseline gap-2 flex-wrap">
                <span className="text-emerald-600 dark:text-emerald-400 font-black text-lg">
                  {formatBRL(pricing.pixTotalPriceCents)}
                </span>
                <span className="text-[10px] font-black px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 uppercase">
                  no PIX à vista
                </span>
              </div>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 font-medium leading-snug">
                Cartão: <strong className="text-slate-700 dark:text-slate-200">1x de {formatBRL(pricing.cardTotalPriceCents)}</strong>{" "}
                · ou até 10x de ~{formatBRL(pricing.card10xInstallmentCents)} (Total ~{formatBRL(pricing.card10xTotalPriceCents)} c/ juros MP)
              </p>
            </div>
          </div>

          {/* OFERTA / CONTROLE DO SERVIÇO DE MONTAGEM NO MODAL DE CARRINHO (EXCLUSIVO PARA QUEM ESCOLHEU KIT) */}
          {isKitSelected && (
            <div
              className={`p-3.5 rounded-2xl border transition-all ${
                includeAssemblyService
                  ? "bg-emerald-500/10 dark:bg-emerald-500/15 border-emerald-500/30"
                  : "bg-gradient-to-br from-amber-500/15 via-orange-500/10 to-transparent border-amber-500/30 dark:border-amber-500/40"
              }`}
            >
              {includeAssemblyService ? (
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                  <div className="flex items-center gap-2">
                    <div className="w-7 h-7 rounded-lg bg-emerald-600 text-white flex items-center justify-center shrink-0">
                      <Check className="w-4 h-4" />
                    </div>
                    <div>
                      <p className="font-extrabold text-xs text-emerald-800 dark:text-emerald-300">
                        Totem 100% Montado de Fábrica (+ R$ 999,00)
                      </p>
                      <p className="text-[11px] text-slate-600 dark:text-slate-400">
                        Enviamos montado, cabeado e testado em bancada. É só ligar na tomada e usar!
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={handleToggleAssemblyInModal}
                    className="text-[11px] text-rose-500 hover:text-rose-600 underline font-semibold cursor-pointer shrink-0 self-start sm:self-auto"
                  >
                    Remover montagem
                  </button>
                </div>
              ) : (
                <div className="space-y-2">
                  <div className="flex items-start gap-2.5">
                    <div className="w-8 h-8 rounded-lg bg-amber-500 text-white flex items-center justify-center shrink-0 shadow-sm mt-0.5">
                      <Wrench className="w-4 h-4" />
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className="font-black text-xs text-[#1d1d1f] dark:text-white flex items-center gap-1.5 flex-wrap">
                        <span>Quer que a gente mande o Totem já montado?</span>
                        <span className="text-[9px] font-extrabold uppercase px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-700 dark:text-amber-300">
                          Serviço Especializado
                        </span>
                      </p>
                      <p className="text-[11px] text-slate-600 dark:text-slate-400 leading-snug mt-0.5">
                        Nesse pedido você escolheu Gabinete + Kit para você mesmo montar. Mas se preferir, nossos técnicos montam tudo aqui e mandam o totem pronto para só ligar na tomada e usar!
                      </p>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-amber-500/20">
                    <div className="text-xs">
                      <span className="font-black text-amber-600 dark:text-amber-400 text-sm">
                        + {formatBRL(ASSEMBLY_SERVICE_PRICE_CENTS)} no PIX
                      </span>
                      <span className="text-[10px] text-slate-500 ml-1 block sm:inline">
                        ou 1x {formatBRL(simulateMercadoPagoCardBreakdown(ASSEMBLY_SERVICE_PRICE_CENTS).safeCardChargeCents)} · ~10x de{" "}
                        {formatBRL(simulateMercadoPagoCardBreakdown(ASSEMBLY_SERVICE_PRICE_CENTS).buyer10xInstallmentCents)} (MP)
                      </span>
                    </div>
                    <Button
                      type="button"
                      variant="primary"
                      size="sm"
                      onClick={handleToggleAssemblyInModal}
                      className="bg-amber-500 hover:bg-amber-600 text-white font-bold text-xs py-1 px-3 shadow-md shadow-amber-500/25 border-transparent cursor-pointer"
                    >
                      <Wrench className="w-3.5 h-3.5 mr-1" />
                      Incluir Montagem de Fábrica
                    </Button>
                  </div>
                </div>
              )}
            </div>
          )}
          <p className="text-slate-600 dark:text-slate-400">
            Você pode montar outro gabinete com configuração diferente ou ir para o carrinho para duplicar em lote e finalizar via Pix.
          </p>
        </div>
        <div className="mt-5 flex flex-col gap-2">
          <Button
            variant="primary"
            size="lg"
            onClick={() => {
              setIsCartSuccessModalOpen(false);
              trackEvent(ANALYTICS_EVENTS.BEGIN_CHECKOUT, {
                totalItems: cartItems.length || 1,
                totalPriceCents: pricing.pixTotalPriceCents,
                source: "configurator_success_modal",
              });
              if (onGoToCheckout) {
                onGoToCheckout();
              } else {
                router.push("/checkout");
              }
            }}
            className="w-full font-extrabold bg-emerald-600 hover:bg-emerald-500 text-white shadow-lg shadow-emerald-600/25 border-transparent"
          >
            <CheckCircle2 className="w-4 h-4 mr-1.5" />
            Finalizar Compra Agora (PIX ou Cartão)
            <ArrowRight className="w-4 h-4 ml-1.5" />
          </Button>

          <div className="flex flex-col sm:flex-row justify-end gap-2">
            <Button
              variant="outline"
              size="sm"
              onClick={handleResetForNewTotem}
            >
              <RotateCcw className="w-3.5 h-3.5 mr-1" />
              Configurar Outro Gabinete
            </Button>
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={() => {
                setIsCartSuccessModalOpen(false);
                setIsShareAfterBuildOpen(true);
              }}
              className="text-[#0071e3] dark:text-cyan-300 border border-[#0071e3]/30"
            >
              <Share2 className="w-3.5 h-3.5 mr-1.5" />
              Compartilhar Montagem
            </Button>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => {
                setIsCartSuccessModalOpen(false);
                if (onOpenCart) {
                  onOpenCart();
                } else {
                  router.push("/carrinho");
                }
              }}
            >
              <ShoppingCart className="w-3.5 h-3.5 mr-1.5" />
              Ver Carrinho / Frete
            </Button>
          </div>
        </div>
      </Modal>

      {/* Modal de Compartilhamento Imediato Após Montar o Totem */}
      <ShareAssemblyModal
        isOpen={isShareAfterBuildOpen}
        onClose={() => setIsShareAfterBuildOpen(false)}
        itemsToShare={currentBuiltShareItems}
        appliedCoupon={appliedCoupon}
        mode="single_item"
        onGoToCart={onOpenCart}
      />

      {/* Modal de Visualização de Fotos e Vídeos Mobile */}
      <Modal
        isOpen={isMobileViewerOpen}
        onClose={() => setIsMobileViewerOpen(false)}
        title={`Galeria Oficial — ${selectedModel.name}`}
        description="Carrossel automático a cada 10 segundos com controle manual e fotos industriais em alta resolução."
        className="max-w-2xl sm:max-w-2xl p-4 sm:p-6"
      >
        <div className="py-1">
          <TotemViewer3DWrapper
            selectedModel={selectedModel}
            selectedColor={selectedColor}
            selectedMonitor={
              step === 3 && step3View === "kit-cutout-monitor" && selectedCutoutMonitor
                ? selectedCutoutMonitor
                : selectedMonitor
            }
            selectedPrinter={selectedPrinter}
            selectedReader={selectedReader}
            useReader={useReader}
            currentStep={step === 3 && step3View === "choice" ? 2 : step}
            hasPrinter={!!selectedPrinter}
            hasScanner={useReader && !!selectedReader}
          />
        </div>
      </Modal>
    </div>
  );
};
