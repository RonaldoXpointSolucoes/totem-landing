"use client";

import React, { useState, useEffect } from "react";
import { useUrlParamState } from "@/lib/navigation/useUrlParamState";
import {
  X,
  Save,
  Trash2,
  Image as ImageIcon,
  Plus,
  Layers,
  Wrench,
  Sparkles,
  RefreshCw,
  AlertCircle,
  Eye,
  Check,
  Monitor,
  Package,
  Cpu,
  Tv,
  Film,
  ExternalLink,
  Video,
  Boxes,
  Printer as PrinterIcon,
  QrCode,
  Cable,
  DollarSign,
  PackageCheck,
  PauseCircle,
  ShoppingCart,
} from "lucide-react";
import { InstagramVideoPlayer, InstagramGlyph } from "@/components/media";
import { parseInstagramUrl, isValidVideoUrl } from "@/lib/media/videoUtils";
import { KitSubItem } from "@/types/catalog";
import { KitSubItemCard, KitSubItemWithUid } from "./KitSubItemCard";
import {
  DEFAULT_KIT_SUB_ITEMS,
  isItemKit,
  getEffectiveKitItems,
  calculateKitTotalCents,
} from "@/modules/catalog/kitDefaults";
import {
  DEFAULT_MONITOR_CABINET_IMPACT,
  MONITOR_IMPACT_PRESETS,
  normalizeMonitorCabinetImpact,
  parseMonitorNotesEnvelope,
  serializeMonitorNotesEnvelope,
} from "@/modules/catalog/monitorCabinetImpact";
import { formatBRL } from "@/modules/pricing/pricingEngine";
import { SmartPricingAssistant } from "./SmartPricingAssistant";

interface CatalogItemModalProps {
  isOpen: boolean;
  onClose: () => void;
  collectionType: "models" | "colors" | "monitors" | "printers" | "readers";
  initialItem?: any | null; // Se nulo, modo criação (+ Novo Elemento)
  onSave: (collectionType: string, docId: string | null, data: any) => Promise<boolean>;
  onDelete?: (collectionType: string, docId: string) => Promise<boolean>;
}

const PRESET_EPOXY_COLORS = [
  { name: "Branco Neve Industrial", hex: "#f8fafc" },
  { name: "Preto Fosco Titanium", hex: "#0f172a" },
  { name: "Cinza Grafite Acetinado", hex: "#334155" },
  { name: "Azul Cobalto Corporativo", hex: "#1e3a8a" },
  { name: "Vermelho Rubi Metálico", hex: "#991b1b" },
  { name: "Amarelo Segurança Canário", hex: "#eab308" },
  { name: "Dual-Tone Preto/Branco", hex: "linear-gradient(135deg, #0f172a 50%, #f8fafc 50%)" },
];

export function CatalogItemModal({
  isOpen,
  onClose,
  collectionType,
  initialItem,
  onSave,
  onDelete,
}: CatalogItemModalProps) {
  const isEditing = Boolean(initialItem?.$id);

  // Abas internas do Modal sincronizadas com a URL (?itemModalTab=...)
  const [activeTab, setActiveTab] = useUrlParamState<
    "general" | "media" | "engineering" | "kitItems"
  >("itemModalTab", "general", {
    validValues: ["general", "media", "engineering", "kitItems"] as const,
  });

  // Estados dos Campos
  const [formData, setFormData] = useState<Record<string, any>>({});
  const [newImageUrl, setNewImageUrl] = useState("");
  const [galleryImages, setGalleryImages] = useState<string[]>([]);
  const [newVideoUrl, setNewVideoUrl] = useState("");
  const [instagramVideos, setInstagramVideos] = useState<string[]>([]);
  const [videoInputError, setVideoInputError] = useState("");
  const [isSaving, setIsSaving] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [errorMessage, setErrorMessage] = useState("");

  // Estados dos Sub-Itens do Kit de Montagem
  const [isKitEnabled, setIsKitEnabled] = useState(false);
  const [kitSubItems, setKitSubItems] = useState<KitSubItemWithUid[]>([]);

  // Garante que cada item tenha uma chave interna _uid imutável que nunca se perde na edição de inputs
  const ensureKitUid = (items: KitSubItem[]): KitSubItemWithUid[] => {
    return items.map((it, idx) => ({
      ...it,
      _uid: (it as any)._uid || `kit-uid-${idx}-${it.id || "item"}-${Math.random().toString(36).slice(2, 9)}`,
    }));
  };

  useEffect(() => {
    if (!isOpen) return;

    if (initialItem) {
      // Carrega dados existentes
      let parsedDimensions: any = {};
      try {
        if (initialItem.dimensions_json) {
          parsedDimensions = JSON.parse(initialItem.dimensions_json);
        } else if (initialItem.dimensions) {
          parsedDimensions = initialItem.dimensions;
        }
      } catch (e) {
        parsedDimensions = {};
      }

      // Imagem primária unificada (verifica tanto main_image quanto image)
      const primaryImage =
        initialItem.main_image ||
        initialItem.image ||
        (Array.isArray(parsedDimensions.images) && parsedDimensions.images[0]) ||
        "";

      // Galeria unificada
      let existingGallery: string[] = [];
      if (Array.isArray(parsedDimensions.images) && parsedDimensions.images.length > 0) {
        existingGallery = parsedDimensions.images;
      } else if (Array.isArray(parsedDimensions.galleryImages) && parsedDimensions.galleryImages.length > 0) {
        existingGallery = parsedDimensions.galleryImages;
      } else if (primaryImage) {
        existingGallery = [primaryImage];
      }

      setGalleryImages(Array.from(new Set(existingGallery)));

      // Vídeos do Instagram unificados
      let existingVideos: string[] = [];
      if (Array.isArray(parsedDimensions.videoUrls) && parsedDimensions.videoUrls.length > 0) {
        existingVideos = parsedDimensions.videoUrls;
      } else if (Array.isArray(parsedDimensions.instagramVideos) && parsedDimensions.instagramVideos.length > 0) {
        existingVideos = parsedDimensions.instagramVideos;
      } else if (Array.isArray(initialItem.videoUrls) && initialItem.videoUrls.length > 0) {
        existingVideos = initialItem.videoUrls;
      } else if (Array.isArray(initialItem.instagramVideos) && initialItem.instagramVideos.length > 0) {
        existingVideos = initialItem.instagramVideos;
      }
      setInstagramVideos(Array.from(new Set(existingVideos)));

      const loadedMaterial =
        parsedDimensions.material ||
        (parsedDimensions.steelGauge && !parsedDimensions.steelGauge.includes("SAE 1020")
          ? parsedDimensions.steelGauge
          : "MaDeFibra (MDF) BP 15mm");

      const loadedSizeInches =
        initialItem.sizeInches ||
        (initialItem.size ? parseFloat(initialItem.size) : 21.5);

      const loadedMonitorPrice =
        initialItem.price_adjustment_cents ?? initialItem.priceAdjustmentCents ?? 0;
      const monEnvelope = parseMonitorNotesEnvelope(initialItem.notes, {
        priceAdjustmentCents: loadedMonitorPrice,
      });
      const isEquipmentCollection =
        collectionType === "monitors" ||
        collectionType === "printers" ||
        collectionType === "readers";

      let initialNotes = isEquipmentCollection
        ? monEnvelope.plainDescription
        : initialItem.notes || "";
      let initialDescription = isEquipmentCollection
        ? monEnvelope.plainDescription || initialItem.description || ""
        : initialItem.description || "";
      if (typeof initialNotes === "string" && (initialNotes.includes("kitItems") || initialNotes.trim().startsWith("{"))) {
        initialNotes = "";
      }
      if (typeof initialDescription === "string" && (initialDescription.includes("kitItems") || initialDescription.trim().startsWith("{"))) {
        initialDescription = "";
      }

      setFormData({
        name: initialItem.name || initialItem.display_name || "",
        display_name: initialItem.display_name || initialItem.name || "",
        slug: initialItem.slug || "",
        description: initialDescription || initialNotes || "",
        notes: initialNotes || initialDescription || "",
        base_price_cents: initialItem.base_price_cents ?? 0,
        pix_price_cents: parsedDimensions.pixPriceCents || parsedDimensions.pix_price_cents || (initialItem.base_price_cents ? Math.round(initialItem.base_price_cents * 0.825) : 99000),
        target_net_cents: parsedDimensions.targetNetCents || parsedDimensions.target_net_cents || (parsedDimensions.pixPriceCents || initialItem.base_price_cents || 99000),
        customer_discount_cents: parsedDimensions.customerDiscountCents || parsedDimensions.customer_discount_cents || 10000,
        influencer_commission_cents: parsedDimensions.influencerCommissionCents || parsedDimensions.influencer_commission_cents || 10000,
        card_fee_cents: parsedDimensions.cardFeeCents || parsedDimensions.card_fee_cents || 20000,
        anchor_price_cents: parsedDimensions.anchorPriceCents || 0,
        max_installments: parsedDimensions.maxInstallments || 10,
        price_adjustment_cents: loadedMonitorPrice,
        active: initialItem.active ?? true,
        sort_order: initialItem.sort_order ?? 1,
        main_image: primaryImage,
        image: primaryImage,
        hex_reference: initialItem.hex_reference || "#0f172a",
        brand: initialItem.brand || "",
        model: initialItem.model || "",
        sizeInches: loadedSizeInches,
        size: initialItem.size || String(loadedSizeInches),
        technical_code: initialItem.technical_code || "",
        vesa_pattern: initialItem.vesa_pattern || "100x100",
        paper_width_mm: initialItem.paper_width_mm || 80,
        is_2d: initialItem.is_2d ?? true,
        // Impacto estrutural de monitores grandes (ex: 27" / 32")
        monModifiesStructure: monEnvelope.cabinetImpact.modifiesCabinetStructure,
        monFeeMode: monEnvelope.cabinetImpact.feeMode,
        monDeltaHeightMm: monEnvelope.cabinetImpact.deltaHeightMm,
        monDeltaWidthMm: monEnvelope.cabinetImpact.deltaWidthMm,
        monDeltaDepthMm: monEnvelope.cabinetImpact.deltaDepthMm,
        monDeltaWeightKg: monEnvelope.cabinetImpact.deltaWeightKg,
        monPkgDeltaHeightCm: monEnvelope.cabinetImpact.packageDeltaHeightCm,
        monPkgDeltaWidthCm: monEnvelope.cabinetImpact.packageDeltaWidthCm,
        monPkgDeltaDepthCm: monEnvelope.cabinetImpact.packageDeltaDepthCm,
        monStructuralNotes: monEnvelope.cabinetImpact.structuralNotes || "",
        // Configuração de venda avulsa no upsell final (modo duplo: referência grátis + venda paga opcional)
        saleEnabled: Boolean(monEnvelope.saleConfig?.enabled),
        salePriceCents: Number(monEnvelope.saleConfig?.salePriceCents) || 0,
        salePaused: Boolean(monEnvelope.saleConfig?.paused),
        salePausedReason: monEnvelope.saleConfig?.pausedReason || "",
        // Dimensões de engenharia
        heightMm: parsedDimensions.heightMm || 1650,
        widthMm: parsedDimensions.widthMm || 480,
        depthMm: parsedDimensions.depthMm || 380,
        material: loadedMaterial,
        steelGauge: loadedMaterial,
        weightKg: parsedDimensions.weightKg || initialItem.weightKg || 25,
        packageHeightCm: parsedDimensions.package?.heightCm || 90,
        packageWidthCm: parsedDimensions.package?.widthCm || 48,
        packageDepthCm: parsedDimensions.package?.depthCm || 25,
        packageGrossWeightKg: parsedDimensions.package?.grossWeightKg || 16,
        supportedScreenSizes: parsedDimensions.supportedScreenSizes || "15.6\" a 23.8\"",
        printerSlot: parsedDimensions.printerSlot || "80mm / 58mm",
        readerSlot: parsedDimensions.readerSlot || "2D / QR Code",
      });

      // Inicialização de Sub-Itens do Kit para Monitores
      const isKitCandidate =
        collectionType === "monitors" &&
        (Boolean(initialItem.$id === "6ac6dbf90032d4f8586e") ||
          isItemKit(initialItem) ||
          (initialItem.slug || "").toLowerCase().includes("kit") ||
          (initialItem.model || "").toLowerCase().includes("kit") ||
          (initialItem.display_name || initialItem.name || "").toLowerCase().includes("kit") ||
          (Boolean(initialItem.notes && typeof initialItem.notes === "string" && initialItem.notes.includes("kitItems"))));

      setIsKitEnabled(isKitCandidate);

      if (isKitCandidate) {
        const loadedSubItems = getEffectiveKitItems(initialItem);
        setKitSubItems(ensureKitUid(loadedSubItems));
      } else {
        setKitSubItems([]);
      }
    } else {
      // Padrões para novo item
      const defaultImg =
        collectionType === "models"
          ? "/models/cabinet-floor.svg"
          : "";
      setGalleryImages(defaultImg ? [defaultImg] : []);
      setInstagramVideos([]);
      setIsKitEnabled(false);
      setKitSubItems([]);
      setFormData({
        name: "",
        display_name: "",
        slug: "",
        description: "",
        notes: "",
        base_price_cents: collectionType === "models" ? 129000 : 0,
        price_adjustment_cents: 0,
        active: true,
        sort_order: 1,
        main_image: defaultImg,
        image: defaultImg,
        hex_reference: "#0f172a",
        brand: collectionType === "monitors" ? "Elgin" : "Totem Pro",
        model: "",
        sizeInches: 21.5,
        size: "21.5",
        technical_code: "TP-" + Math.floor(1000 + Math.random() * 9000),
        vesa_pattern: "100x100",
        paper_width_mm: 80,
        is_2d: true,
        monModifiesStructure: DEFAULT_MONITOR_CABINET_IMPACT.modifiesCabinetStructure,
        monFeeMode: DEFAULT_MONITOR_CABINET_IMPACT.feeMode,
        monDeltaHeightMm: 0,
        monDeltaWidthMm: 0,
        monDeltaDepthMm: 0,
        monDeltaWeightKg: 0,
        monPkgDeltaHeightCm: 0,
        monPkgDeltaWidthCm: 0,
        monPkgDeltaDepthCm: 0,
        monStructuralNotes: "",
        saleEnabled: false,
        salePriceCents: 0,
        salePaused: false,
        salePausedReason: "",
        heightMm: 1650,
        widthMm: 480,
        depthMm: 380,
        material: "MaDeFibra (MDF) BP 15mm",
        steelGauge: "MaDeFibra (MDF) BP 15mm",
        weightKg: 25,
        packageHeightCm: 90,
        packageWidthCm: 48,
        packageDepthCm: 25,
        packageGrossWeightKg: 16,
        supportedScreenSizes: "15.6\" a 23.8\"",
        printerSlot: "80mm / 58mm",
        readerSlot: "2D / QR Code",
      });
    }

    setConfirmDelete(false);
    setErrorMessage("");
    setActiveTab("general");
    setNewImageUrl("");
    setNewVideoUrl("");
    setVideoInputError("");
  }, [isOpen, initialItem, collectionType]);

  if (!isOpen) return null;

  // Auto-gerar slug a partir do nome
  const generateSlug = () => {
    const raw =
      formData.slug ||
      formData.name ||
      formData.display_name ||
      (formData.brand && formData.model ? `${formData.brand}-${formData.model}` : "") ||
      "";
    const clean = raw
      .toLowerCase()
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "");
    setFormData((prev) => ({ ...prev, slug: clean }));
    return clean;
  };

  // Adicionar imagem à galeria
  const handleAddImage = () => {
    const url = newImageUrl.trim();
    if (!url) return;
    if (!galleryImages.includes(url)) {
      const updated = [...galleryImages, url];
      setGalleryImages(updated);
      setFormData((prev) => ({
        ...prev,
        main_image: prev.main_image || url,
        image: prev.image || url,
      }));
    }
    setNewImageUrl("");
  };

  // Remover foto da galeria
  const handleRemoveImage = (indexToRemove: number) => {
    const removedUrl = galleryImages[indexToRemove];
    const updated = galleryImages.filter((_, idx) => idx !== indexToRemove);
    setGalleryImages(updated);
    if (removedUrl === formData.main_image || removedUrl === formData.image) {
      const nextImg = updated[0] || "";
      setFormData((prev) => ({ ...prev, main_image: nextImg, image: nextImg }));
    }
  };

  // Definir foto como Capa Principal
  const handleSetAsMainImage = (url: string) => {
    setGalleryImages((prev) => [url, ...prev.filter((u) => u !== url)]);
    setFormData((prev) => ({ ...prev, main_image: url, image: url }));
  };

  // Adicionar Vídeo do Instagram
  const handleAddInstagramVideo = () => {
    const url = newVideoUrl.trim();
    if (!url) return;
    setVideoInputError("");

    if (!isValidVideoUrl(url)) {
      setVideoInputError("Insira um link válido do Instagram (Reels ou Post) ou link de arquivo de vídeo.");
      return;
    }

    if (!instagramVideos.includes(url)) {
      setInstagramVideos((prev) => [...prev, url]);
    }
    setNewVideoUrl("");
  };

  // Remover Vídeo do Instagram
  const handleRemoveInstagramVideo = (indexToRemove: number) => {
    setInstagramVideos((prev) => prev.filter((_, idx) => idx !== indexToRemove));
  };

  // Gerenciamento de Sub-Itens do Kit de Montagem
  const handleAddKitItem = () => {
    const nextId = `kit-item-${Date.now()}`;
    const newItem: KitSubItemWithUid = {
      _uid: `kit-uid-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`,
      id: nextId,
      name: "Novo Componente",
      category: "accessory",
      description: "Descrição técnica e comercial do componente.",
      image: "",
      priceCents: 0,
      selected: true,
    };
    setKitSubItems((prev) => [...prev, newItem]);
  };

  const handleUpdateKitItem = (index: number, updates: Partial<KitSubItem>) => {
    setKitSubItems((prev) =>
      prev.map((item, i) => {
        if (i !== index) return item;
        const merged = { ...item, ...updates };
        if (merged.paused) {
          merged.selected = false;
        }
        return merged;
      })
    );
  };

  const handleRemoveKitItem = (index: number) => {
    setKitSubItems((prev) => prev.filter((_, i) => i !== index));
  };

  const handleMoveUpKitItem = (index: number) => {
    if (index <= 0) return;
    setKitSubItems((prev) => {
      const next = [...prev];
      const temp = next[index - 1];
      next[index - 1] = next[index];
      next[index] = temp;
      return next;
    });
  };

  const handleMoveDownKitItem = (index: number) => {
    setKitSubItems((prev) => {
      if (index >= prev.length - 1) return prev;
      const next = [...prev];
      const temp = next[index + 1];
      next[index + 1] = next[index];
      next[index] = temp;
      return next;
    });
  };

  const handleDuplicateKitItem = (index: number) => {
    setKitSubItems((prev) => {
      const target = prev[index];
      if (!target) return prev;
      const dup: KitSubItemWithUid = {
        ...target,
        _uid: `kit-uid-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`,
        id: `${target.id}-copia`,
        name: `${target.name} (Cópia)`,
      };
      const next = [...prev];
      next.splice(index + 1, 0, dup);
      return next;
    });
  };

  const handleResetKitDefaults = () => {
    setKitSubItems(ensureKitUid(DEFAULT_KIT_SUB_ITEMS));
  };

  // Salvar Item
  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSaving(true);
    setErrorMessage("");

    try {
      // Se o usuário digitou uma URL no campo de nova foto mas não clicou em 'Adicionar' antes de salvar:
      let finalGallery = [...galleryImages];
      if (newImageUrl.trim() && !finalGallery.includes(newImageUrl.trim())) {
        finalGallery.push(newImageUrl.trim());
      }

      // Se o usuário digitou uma URL de vídeo mas não clicou em 'Adicionar':
      let finalVideos = [...instagramVideos];
      if (newVideoUrl.trim() && isValidVideoUrl(newVideoUrl.trim()) && !finalVideos.includes(newVideoUrl.trim())) {
        finalVideos.push(newVideoUrl.trim());
      }

      const primaryImg =
        formData.main_image ||
        formData.image ||
        finalGallery[0] ||
        "";

      const effectiveSlug =
        formData.slug?.trim() ||
        generateSlug() ||
        `${collectionType}-${Date.now()}`;

      // Monta payload de acordo com a coleção
      let payload: Record<string, any> = {};

      if (collectionType === "models") {
        if (!formData.name) throw new Error("O nome do modelo de gabinete é obrigatório.");

        const materialValue = formData.material || "MaDeFibra (MDF) BP 15mm";
        const dimensionsObj = {
          heightMm: Number(formData.heightMm) || 0,
          widthMm: Number(formData.widthMm) || 0,
          depthMm: Number(formData.depthMm) || 0,
          material: materialValue,
          steelGauge: materialValue,
          weightKg: Number(formData.weightKg) || 0,
          vesaPattern: formData.vesa_pattern || "100x100",
          supportedScreenSizes: formData.supportedScreenSizes || "15.6\" a 23.8\"",
          printerSlot: formData.printerSlot || "80mm / 58mm",
          readerSlot: formData.readerSlot || "2D / QR Code",
          package: {
            heightCm: Number(formData.packageHeightCm) || 90,
            widthCm: Number(formData.packageWidthCm) || 48,
            depthCm: Number(formData.packageDepthCm) || 25,
            grossWeightKg: Number(formData.packageGrossWeightKg) || 16,
          },
          images: finalGallery.length > 0 ? finalGallery : [primaryImg || "/models/cabinet-floor.svg"],
          videoUrls: finalVideos,
          instagramVideos: finalVideos,
          pixPriceCents: Number(formData.pix_price_cents) || 0,
          targetNetCents: Number(formData.target_net_cents) || 0,
          customerDiscountCents: Number(formData.customer_discount_cents) || 0,
          influencerCommissionCents: Number(formData.influencer_commission_cents) || 0,
          cardFeeCents: Number(formData.card_fee_cents) || 0,
          anchorPriceCents: Number(formData.anchor_price_cents) || 0,
          maxInstallments: Number(formData.max_installments) || 10,
        };

        payload = {
          name: formData.name,
          slug: effectiveSlug,
          description: formData.description || formData.notes || "",
          base_price_cents: Number(formData.base_price_cents) || 0,
          active: Boolean(formData.active),
          sort_order: Number(formData.sort_order) || 1,
          main_image: primaryImg || "/models/cabinet-floor.svg",
          dimensions_json: JSON.stringify(dimensionsObj),
        };
      } else if (collectionType === "colors") {
        if (!formData.name) throw new Error("O nome do acabamento/cor é obrigatório.");
        payload = {
          name: formData.name,
          slug: effectiveSlug,
          hex_reference: formData.hex_reference || "#0f172a",
          price_adjustment_cents: Number(formData.price_adjustment_cents) || 0,
          active: Boolean(formData.active),
          sort_order: Number(formData.sort_order) || 1,
          description: formData.description || formData.notes || "",
          image: primaryImg || "",
        };
      } else if (collectionType === "monitors") {
        const brand = formData.brand || "Generico";
        const model = formData.model || formData.name || "Display Padrão";
        const sizeInches = Number(formData.sizeInches) || Number(formData.size) || 21.5;
        const displayName = formData.display_name || formData.name || `${brand} ${model} ${sizeInches}"`;

        const plainDesc = String(formData.description || formData.notes || "").trim();
        let effectiveMonitorPriceCents = Number(formData.price_adjustment_cents) || 0;
        let existingKitPayload: { isKit?: boolean; kitItems?: any[]; kitTotalCents?: number } | null = null;

        if (isKitEnabled || kitSubItems.length > 0) {
          const kitTotal = kitSubItems
            .filter((it) => it.selected !== false && !it.paused)
            .reduce((acc, it) => acc + (it.priceCents || 0), 0);
          const cleanKitItems = kitSubItems.map(({ _uid, ...rest }) => ({
            ...rest,
            paused: Boolean(rest.paused),
            selected: rest.paused ? false : rest.selected !== false,
          }));
          existingKitPayload = {
            isKit: true,
            kitItems: cleanKitItems,
            kitTotalCents: kitTotal,
          };
          if (isKitEnabled) {
            effectiveMonitorPriceCents = kitTotal;
          }
        }

        const cabinetImpact = isKitEnabled
          ? null
          : normalizeMonitorCabinetImpact(
              {
                modifiesCabinetStructure: Boolean(formData.monModifiesStructure),
                feeMode:
                  formData.monFeeMode ||
                  (effectiveMonitorPriceCents > 0 ? "enlarged_cabinet" : "none"),
                deltaHeightMm: Number(formData.monDeltaHeightMm) || 0,
                deltaWidthMm: Number(formData.monDeltaWidthMm) || 0,
                deltaDepthMm: Number(formData.monDeltaDepthMm) || 0,
                deltaWeightKg: Number(formData.monDeltaWeightKg) || 0,
                packageDeltaHeightCm: Number(formData.monPkgDeltaHeightCm) || 0,
                packageDeltaWidthCm: Number(formData.monPkgDeltaWidthCm) || 0,
                packageDeltaDepthCm: Number(formData.monPkgDeltaDepthCm) || 0,
                structuralNotes: String(formData.monStructuralNotes || "").trim(),
              },
              effectiveMonitorPriceCents
            );

        const salePriceVal = Math.max(0, Math.round(Number(formData.salePriceCents) || 0));
        if (!isKitEnabled && formData.saleEnabled && salePriceVal <= 0) {
          throw new Error(
            "Para habilitar a venda avulsa deste monitor, informe um valor maior que R$ 0,00."
          );
        }

        const saleConfig =
          !isKitEnabled && formData.saleEnabled
            ? {
                enabled: true,
                salePriceCents: salePriceVal,
                paused: Boolean(formData.salePaused),
                pausedReason: String(formData.salePausedReason || "").trim() || undefined,
              }
            : null;

        const notesValue = serializeMonitorNotesEnvelope({
          plainDescription: plainDesc,
          cabinetImpact,
          saleConfig,
          existingKitPayload,
        });

        payload = {
          brand,
          model,
          display_name: displayName,
          slug: effectiveSlug,
          size: String(sizeInches),
          vesa_pattern: formData.vesa_pattern || "100x100",
          technical_code:
            formData.technical_code ||
            `${brand.substring(0, 3).toUpperCase()}-${model.replace(/[^a-zA-Z0-9]/g, "").substring(0, 5).toUpperCase() || "MON"}-V100`,
          notes: notesValue,
          price_adjustment_cents: effectiveMonitorPriceCents,
          active: Boolean(formData.active),
          sort_order: Number(formData.sort_order) || 1,
          image: primaryImg || "",
        };
      } else if (collectionType === "printers") {
        const brand = formData.brand || "Generico";
        const model = formData.model || formData.name || "Térmica Padrão";
        const displayName = formData.display_name || formData.name || `${brand} ${model}`;
        const plainDesc = String(formData.description || formData.notes || "").trim();
        const salePriceVal = Math.max(0, Math.round(Number(formData.salePriceCents) || 0));
        if (formData.saleEnabled && salePriceVal <= 0) {
          throw new Error(
            "Para habilitar a venda avulsa desta impressora, informe um valor maior que R$ 0,00."
          );
        }
        const saleConfig = formData.saleEnabled
          ? {
              enabled: true,
              salePriceCents: salePriceVal,
              paused: Boolean(formData.salePaused),
              pausedReason: String(formData.salePausedReason || "").trim() || undefined,
            }
          : null;

        payload = {
          brand,
          model,
          display_name: displayName,
          slug: effectiveSlug,
          paper_width_mm: Number(formData.paper_width_mm) || 80,
          technical_code: formData.technical_code || "",
          notes: serializeMonitorNotesEnvelope({ plainDescription: plainDesc, saleConfig }),
          price_adjustment_cents: Number(formData.price_adjustment_cents) || 0,
          active: Boolean(formData.active),
          sort_order: Number(formData.sort_order) || 1,
          image: primaryImg || "",
        };
      } else if (collectionType === "readers") {
        const brand = formData.brand || "Generico";
        const model = formData.model || formData.name || "Leitor 2D";
        const displayName = formData.display_name || formData.name || `${brand} ${model}`;
        const plainDesc = String(formData.description || formData.notes || "").trim();
        const salePriceVal = Math.max(0, Math.round(Number(formData.salePriceCents) || 0));
        if (formData.saleEnabled && salePriceVal <= 0) {
          throw new Error(
            "Para habilitar a venda avulsa deste leitor, informe um valor maior que R$ 0,00."
          );
        }
        const saleConfig = formData.saleEnabled
          ? {
              enabled: true,
              salePriceCents: salePriceVal,
              paused: Boolean(formData.salePaused),
              pausedReason: String(formData.salePausedReason || "").trim() || undefined,
            }
          : null;

        payload = {
          brand,
          model,
          display_name: displayName,
          slug: effectiveSlug,
          is_2d: Boolean(formData.is_2d),
          technical_code: formData.technical_code || "",
          notes: serializeMonitorNotesEnvelope({ plainDescription: plainDesc, saleConfig }),
          price_adjustment_cents: Number(formData.price_adjustment_cents) || 0,
          active: Boolean(formData.active),
          sort_order: Number(formData.sort_order) || 1,
          image: primaryImg || "",
        };
      }

      const success = await onSave(
        collectionType,
        isEditing ? initialItem.$id : null,
        payload
      );

      if (success) {
        onClose();
      }
    } catch (err: any) {
      setErrorMessage(err.message || "Erro ao salvar item.");
    } finally {
      setIsSaving(false);
    }
  };

  // Excluir Item
  const handleDelete = async () => {
    if (!initialItem?.$id || !onDelete) return;
    setIsDeleting(true);
    try {
      const success = await onDelete(collectionType, initialItem.$id);
      if (success) {
        onClose();
      }
    } catch (err: any) {
      setErrorMessage(err.message || "Erro ao excluir.");
    } finally {
      setIsDeleting(false);
    }
  };

  const getTitle = () => {
    const typeLabel =
      collectionType === "models"
        ? "Modelo de Gabinete"
        : collectionType === "colors"
        ? "Cor & Acabamento"
        : collectionType === "monitors"
        ? "Monitor Homologado"
        : collectionType === "printers"
        ? "Impressora Homologada"
        : "Leitor Homologado";

    return isEditing ? `Editar ${typeLabel}` : `Novo ${typeLabel}`;
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/75 backdrop-blur-md p-0 sm:p-5 overflow-hidden">
      <div className="relative w-full max-w-4xl bg-slate-900 border border-slate-800 rounded-t-3xl sm:rounded-3xl shadow-2xl flex flex-col max-h-[94vh] sm:max-h-[90vh] overflow-hidden animate-in zoom-in-95 duration-200">
        {/* Cabeçalho do Modal Fixo */}
        <div className="shrink-0 px-5 sm:px-6 py-4 border-b border-slate-800 flex items-center justify-between gap-3 bg-slate-900">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-2xl bg-gradient-to-tr from-indigo-600 to-cyan-500 flex items-center justify-center shadow-lg shadow-indigo-600/20 shrink-0">
              <Layers className="w-5 h-5 text-white" />
            </div>
            <div className="min-w-0">
              <h2 className="text-base sm:text-lg font-black text-white tracking-tight truncate">{getTitle()}</h2>
              <span className="text-[11px] text-slate-400 font-medium block truncate">
                {isEditing ? `ID: ${initialItem.$id}` : "Preencha os dados técnicos e comerciais"}
              </span>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar modal"
            className="w-9 h-9 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-400 hover:text-white flex items-center justify-center transition-all active:scale-95 shrink-0 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Abas Internas Fixas */}
        <div className="shrink-0 flex items-center gap-2 px-5 sm:px-6 py-3 border-b border-slate-800 bg-slate-950 overflow-x-auto no-scrollbar">
          <button
            type="button"
            onClick={() => setActiveTab("general")}
            className={`min-h-[38px] px-3.5 py-2 rounded-xl text-xs font-bold transition-all flex items-center gap-2 shrink-0 whitespace-nowrap cursor-pointer active:scale-[0.98] ${
              activeTab === "general"
                ? "bg-indigo-600 text-white shadow-md shadow-indigo-600/25"
                : "text-slate-400 hover:text-white hover:bg-slate-800/50"
            }`}
          >
            <Sparkles className="w-3.5 h-3.5 shrink-0" />
            <span>Dados Comerciais</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab("media")}
            className={`min-h-[38px] px-3.5 py-2 rounded-xl text-xs font-bold transition-all flex items-center gap-2 shrink-0 whitespace-nowrap cursor-pointer active:scale-[0.98] ${
              activeTab === "media"
                ? "bg-indigo-600 text-white shadow-md shadow-indigo-600/25"
                : "text-slate-400 hover:text-white hover:bg-slate-800/50"
            }`}
          >
            <ImageIcon className="w-3.5 h-3.5 shrink-0" />
            <span>Fotos & Mídia</span>
            <div className="flex items-center gap-1">
              <span className="admin-tab-pill px-2 py-0.5 rounded-full text-[10px] font-bold border" title="Fotos">
                {galleryImages.length}
              </span>
              {instagramVideos.length > 0 && (
                <span className="px-2 py-0.5 rounded-full text-[10px] bg-gradient-to-r from-amber-500 to-rose-500 text-white font-bold" title="Vídeos Instagram">
                  {instagramVideos.length}
                </span>
              )}
            </div>
          </button>

          {collectionType === "models" && (
            <button
              type="button"
              onClick={() => setActiveTab("engineering")}
              className={`min-h-[38px] px-3.5 py-2 rounded-xl text-xs font-bold transition-all flex items-center gap-2 shrink-0 whitespace-nowrap cursor-pointer active:scale-[0.98] ${
                activeTab === "engineering"
                  ? "bg-indigo-600 text-white shadow-md shadow-indigo-600/25"
                  : "text-slate-400 hover:text-white hover:bg-slate-800/50"
              }`}
            >
              <Wrench className="w-3.5 h-3.5 shrink-0" />
              <span>Engenharia CNC & Dimensões</span>
            </button>
          )}

          {collectionType === "monitors" && (
            <button
              type="button"
              onClick={() => setActiveTab("kitItems")}
              className={`min-h-[38px] px-3.5 py-2 rounded-xl text-xs font-bold transition-all flex items-center gap-2 shrink-0 whitespace-nowrap cursor-pointer active:scale-[0.98] ${
                activeTab === "kitItems"
                  ? "bg-indigo-600 text-white shadow-md shadow-indigo-600/25"
                  : "text-slate-400 hover:text-white hover:bg-slate-800/50"
              }`}
            >
              <Boxes className="w-3.5 h-3.5 shrink-0" />
              <span>Sub-Itens do Kit</span>
              <span
                className={`admin-tab-pill ${isKitEnabled ? "admin-tab-pill-active-kit" : ""} px-2 py-0.5 rounded-full text-[10px] font-bold border`}
                title="Componentes inclusos no Kit de Montagem"
              >
                {kitSubItems.length}
              </span>
            </button>
          )}
        </div>

        {/* Mensagem de Erro */}
        {errorMessage && (
          <div className="shrink-0 mx-5 sm:mx-6 mt-3 p-3 bg-rose-500/10 border border-rose-500/30 rounded-xl text-rose-400 text-xs flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{errorMessage}</span>
          </div>
        )}

        {/* Formulário com Corpo Rolável e Rodapé Fixo */}
        <form onSubmit={handleSave} className="flex-1 min-h-0 flex flex-col overflow-hidden">
          <div className="flex-1 min-h-0 overflow-y-auto p-5 sm:p-6 space-y-5">
          {/* ======================================================== */}
          {/* ABA 1: DADOS COMERCIAIS */}
          {/* ======================================================== */}
          {activeTab === "general" && (
            <div className="space-y-4">
              {/* Nome e Slug */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-bold text-slate-300 uppercase tracking-wider mb-1.5">
                    Nome do Produto / Elemento *
                  </label>
                  <input
                    type="text"
                    required
                    value={formData.name || formData.display_name || ""}
                    onChange={(e) => {
                      setFormData({
                        ...formData,
                        name: e.target.value,
                        display_name: e.target.value,
                      });
                    }}
                    placeholder="Ex: Gabinete Pedestal Totem Floor Max"
                    className="w-full px-3.5 py-2.5 bg-slate-950 border border-slate-800 rounded-xl text-white text-sm focus:border-indigo-500 focus:outline-none"
                  />
                </div>

                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <label className="text-xs font-bold text-slate-300 uppercase tracking-wider">
                      Slug Identificador
                    </label>
                    <button
                      type="button"
                      onClick={generateSlug}
                      className="text-[10px] text-indigo-400 hover:text-indigo-300 font-semibold"
                    >
                      Gerar Automático
                    </button>
                  </div>
                  <input
                    type="text"
                    value={formData.slug || ""}
                    onChange={(e) => setFormData({ ...formData, slug: e.target.value })}
                    placeholder="ex: totem-floor-max"
                    className="w-full px-3.5 py-2.5 bg-slate-950 border border-slate-800 rounded-xl text-white font-mono text-xs focus:border-indigo-500 focus:outline-none"
                  />
                </div>
              </div>

              {/* Assistente Inteligente de Formação de Preço Reversa */}
              {collectionType === "models" && (
                <SmartPricingAssistant
                  initialTargetNetCents={
                    formData.target_net_cents ||
                    formData.pix_price_cents ||
                    formData.base_price_cents ||
                    99000
                  }
                  initialCustomerDiscountCents={formData.customer_discount_cents}
                  initialInfluencerCommissionCents={formData.influencer_commission_cents}
                  initialCardFeeCents={formData.card_fee_cents}
                  onApplyPrices={(prices) => {
                    setFormData((prev) => ({
                      ...prev,
                      base_price_cents: prices.basePriceCents,
                      pix_price_cents: prices.pixPriceCents,
                      target_net_cents: prices.targetNetCents,
                      customer_discount_cents: prices.customerDiscountCents,
                      influencer_commission_cents: prices.influencerCommissionCents,
                      card_fee_cents: prices.cardFeeCents,
                      anchor_price_cents: prices.anchorPriceCents,
                      max_installments: prices.maxInstallments,
                    }));
                  }}
                />
              )}

              {/* Preço e Ordem */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                {collectionType === "models" && (
                  <>
                    <div>
                      <div className="flex items-center justify-between mb-1.5">
                        <label className="text-xs font-bold text-indigo-300 uppercase tracking-wider">
                          Preço Cartão (10x) *
                        </label>
                        <span className="text-[10px] text-indigo-400 font-bold bg-indigo-950/60 px-1.5 py-0.5 rounded border border-indigo-500/30">
                          Tabela 10x
                        </span>
                      </div>
                      <input
                        type="number"
                        step="0.01"
                        required
                        value={((formData.base_price_cents || 0) / 100).toFixed(2)}
                        onChange={(e) =>
                          setFormData({
                            ...formData,
                            base_price_cents: Math.round(parseFloat(e.target.value || "0") * 100),
                          })
                        }
                        className="w-full px-3.5 py-2.5 bg-slate-950 border border-indigo-500/50 rounded-xl text-indigo-300 font-extrabold text-sm focus:border-indigo-400 focus:outline-none"
                      />
                      <span className="text-[10px] text-slate-400 mt-1 block">
                        Ex: R$ 1.200,00 (10x de R$ 120,00)
                      </span>
                    </div>

                    <div>
                      <div className="flex items-center justify-between mb-1.5">
                        <label className="text-xs font-bold text-emerald-400 uppercase tracking-wider">
                          Preço no PIX *
                        </label>
                        <span className="text-[10px] text-emerald-400 font-bold bg-emerald-950/60 px-1.5 py-0.5 rounded border border-emerald-500/30">
                          À Vista
                        </span>
                      </div>
                      <input
                        type="number"
                        step="0.01"
                        required
                        value={((formData.pix_price_cents || 0) / 100).toFixed(2)}
                        onChange={(e) =>
                          setFormData({
                            ...formData,
                            pix_price_cents: Math.round(parseFloat(e.target.value || "0") * 100),
                          })
                        }
                        className="w-full px-3.5 py-2.5 bg-slate-950 border border-emerald-500/50 rounded-xl text-emerald-400 font-extrabold text-sm focus:border-emerald-400 focus:outline-none"
                      />
                      <span className="text-[10px] text-slate-400 mt-1 block">
                        Ex: R$ 990,00 com desconto à vista
                      </span>
                    </div>

                    <div>
                      <div className="flex items-center justify-between mb-1.5">
                        <label className="text-xs font-bold text-cyan-400 uppercase tracking-wider">
                          Margem no Bolso
                        </label>
                        <span className="text-[10px] text-cyan-400 font-bold bg-cyan-950/60 px-1.5 py-0.5 rounded border border-cyan-500/30">
                          Líquido Alvo
                        </span>
                      </div>
                      <input
                        type="number"
                        step="0.01"
                        value={((formData.target_net_cents || 0) / 100).toFixed(2)}
                        onChange={(e) =>
                          setFormData({
                            ...formData,
                            target_net_cents: Math.round(parseFloat(e.target.value || "0") * 100),
                          })
                        }
                        className="w-full px-3.5 py-2.5 bg-slate-950 border border-cyan-500/40 rounded-xl text-cyan-300 font-extrabold text-sm focus:border-cyan-400 focus:outline-none"
                      />
                      <span className="text-[10px] text-slate-400 mt-1 block">
                        Meta limpa no bolso por venda
                      </span>
                    </div>
                  </>
                )}

                {(collectionType === "colors" ||
                  collectionType === "monitors" ||
                  collectionType === "printers" ||
                  collectionType === "readers") && (
                  <div>
                    <div className="flex items-center justify-between mb-1.5">
                      <label className="text-xs font-bold text-emerald-400 uppercase tracking-wider">
                        {collectionType === "colors"
                          ? "Acréscimo Comercial (R$)"
                          : "Valor do Item (R$) — Opcional"}
                      </label>
                      <span
                        className={`text-[10px] font-bold px-1.5 py-0.5 rounded border ${
                          (formData.price_adjustment_cents || 0) > 0
                            ? "text-amber-300 bg-amber-950/60 border-amber-500/30"
                            : "text-emerald-400 bg-emerald-950/60 border-emerald-500/30"
                        }`}
                      >
                        {(formData.price_adjustment_cents || 0) > 0
                          ? "Item Cobrado"
                          : "Opcional (+ R$ 0)"}
                      </span>
                    </div>
                    <div className="relative">
                      <span className="absolute left-3 top-1/2 -translate-y-1/2 text-xs font-bold text-slate-400">
                        R$
                      </span>
                      <input
                        type="number"
                        step="0.01"
                        min="0"
                        disabled={collectionType === "monitors" && isKitEnabled}
                        value={
                          collectionType === "monitors" && isKitEnabled
                            ? (
                                kitSubItems
                                  .filter((it) => it.selected !== false)
                                  .reduce((acc, it) => acc + (it.priceCents || 0), 0) / 100
                              ).toFixed(2)
                            : formData.price_adjustment_cents
                            ? formData.price_adjustment_cents / 100
                            : ""
                        }
                        onChange={(e) =>
                          setFormData({
                            ...formData,
                            price_adjustment_cents: Math.max(
                              0,
                              Math.round(parseFloat(e.target.value || "0") * 100)
                            ),
                          })
                        }
                        placeholder="0,00 (Opcional - Sem custo)"
                        className="w-full pl-9 pr-3.5 py-2.5 bg-slate-950 border border-emerald-500/50 rounded-xl text-emerald-400 font-extrabold text-sm placeholder:text-slate-500 placeholder:font-normal focus:border-emerald-400 focus:outline-none disabled:opacity-60"
                      />
                    </div>
                    <span className="text-[10px] text-slate-400 mt-1 block">
                      {collectionType === "monitors" && isKitEnabled
                        ? "Calculado pela soma dos Sub-Itens do Kit"
                        : (formData.price_adjustment_cents || 0) > 0
                        ? `Será somado + ${formatBRL(formData.price_adjustment_cents || 0)} ao pedido`
                        : "Deixe em branco ou 0 para apenas furação gratuita (+ R$ 0,00)"}
                    </span>
                  </div>
                )}

                <div>
                  <label className="block text-xs font-bold text-slate-300 uppercase tracking-wider mb-1.5">
                    Ordem de Exibição
                  </label>
                  <input
                    type="number"
                    value={formData.sort_order || 1}
                    onChange={(e) =>
                      setFormData({
                        ...formData,
                        sort_order: parseInt(e.target.value || "1", 10),
                      })
                    }
                    className="w-full px-3.5 py-2.5 bg-slate-950 border border-slate-800 rounded-xl text-white font-mono text-sm focus:border-indigo-500 focus:outline-none"
                  />
                  <span className="text-[10px] text-slate-500 mt-1 block">
                    Menor número aparece primeiro na loja (ex: 1, 2, 3...)
                  </span>
                </div>

                <div className="flex flex-col justify-center">
                  <label className="block text-xs font-bold text-slate-300 uppercase tracking-wider mb-2">
                    Visibilidade na Vitrine
                  </label>
                  <label className="inline-flex items-center gap-3 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={Boolean(formData.active)}
                      onChange={(e) => setFormData({ ...formData, active: e.target.checked })}
                      className="sr-only peer"
                    />
                    <div className="w-11 h-6 bg-slate-800 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-slate-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-emerald-500 relative"></div>
                    <span className="text-xs font-bold text-white">
                      {formData.active ? "Ativo no Site" : "Inativo / Oculto"}
                    </span>
                  </label>
                </div>
              </div>

              {/* ======================================================== */}
              {/* CAMPOS ESPECÍFICOS: MONITORES HOMOLOGADOS */}
              {/* ======================================================== */}
              {collectionType === "monitors" && (
                <div className="p-4 bg-slate-950/90 rounded-2xl border border-indigo-500/40 space-y-4 shadow-inner">
                  <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-slate-800">
                    <div className="flex items-center gap-2">
                      <div className="w-8 h-8 rounded-xl bg-indigo-500/20 text-indigo-400 flex items-center justify-center shadow-sm">
                        <Monitor className="w-4 h-4" />
                      </div>
                      <div>
                        <span className="text-xs font-bold text-white uppercase tracking-wider block">
                          Especificações Técnicas do Display (Usinagem CNC)
                        </span>
                        <span className="text-[10px] text-slate-400">
                          Medidas, furação VESA e definição de valor caso o monitor seja fornecido junto
                        </span>
                      </div>
                    </div>
                    {isKitEnabled ? (
                      <span className="text-[10px] text-indigo-300 font-bold bg-indigo-500/15 px-2.5 py-1 rounded-lg border border-indigo-500/30">
                        Kit Completo (+{" "}
                        {formatBRL(
                          kitSubItems
                            .filter((it) => it.selected !== false)
                            .reduce((acc, it) => acc + (it.priceCents || 0), 0)
                        )}
                        )
                      </span>
                    ) : (formData.price_adjustment_cents || 0) > 0 ? (
                      <span className="text-[10px] text-amber-300 font-bold bg-amber-500/15 px-2.5 py-1 rounded-lg border border-amber-500/30">
                        Item Cobrado (+ {formatBRL(formData.price_adjustment_cents || 0)})
                      </span>
                    ) : (
                      <span className="text-[10px] text-emerald-400 font-bold bg-emerald-500/10 px-2.5 py-1 rounded-lg border border-emerald-500/20">
                        Furação Homologada (+ R$ 0)
                      </span>
                    )}
                  </div>

                  {/* Operação de Cobrança e Impacto Estrutural no Gabinete */}
                  {!isKitEnabled && (
                    <div className="space-y-3">
                      <div className="p-3.5 bg-slate-900/90 rounded-xl border border-emerald-500/30 space-y-3">
                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                          <div className="flex items-center gap-2">
                            <DollarSign className="w-4 h-4 text-emerald-400 shrink-0" />
                            <div>
                              <span className="text-xs font-extrabold text-white block">
                                Operação de Cobrança e Enquadramento do Gabinete
                              </span>
                              <span className="text-[10px] text-slate-400">
                                Defina se é furação padrão grátis, adicional estrutural p/ tela grande (27&quot;/32&quot;) ou monitor incluso
                              </span>
                            </div>
                          </div>

                          <div className="flex flex-wrap items-center gap-1 bg-slate-950 p-1 rounded-xl border border-slate-800 shrink-0">
                            <button
                              type="button"
                              onClick={() =>
                                setFormData({
                                  ...formData,
                                  price_adjustment_cents: 0,
                                  monFeeMode: "none",
                                  monModifiesStructure: false,
                                  monDeltaHeightMm: 0,
                                  monDeltaWidthMm: 0,
                                  monDeltaDepthMm: 0,
                                  monDeltaWeightKg: 0,
                                  monPkgDeltaHeightCm: 0,
                                  monPkgDeltaWidthCm: 0,
                                  monPkgDeltaDepthCm: 0,
                                  monStructuralNotes: "",
                                })
                              }
                              className={`px-2.5 py-1.5 rounded-lg text-[11px] font-bold transition-all cursor-pointer ${
                                (formData.price_adjustment_cents || 0) === 0 &&
                                !formData.monModifiesStructure
                                  ? "bg-emerald-600 text-white shadow"
                                  : "text-slate-400 hover:text-white"
                              }`}
                            >
                              Apenas Furação (+ R$ 0)
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                const sz = Number(formData.sizeInches) || 27;
                                const presetId = sz >= 30 ? "screen_32" : "screen_27";
                                const preset = MONITOR_IMPACT_PRESETS.find((p) => p.id === presetId)!;
                                const keepPrice =
                                  (formData.price_adjustment_cents || 0) > 0
                                    ? formData.price_adjustment_cents
                                    : preset.recommendedFeeCents;
                                setFormData({
                                  ...formData,
                                  price_adjustment_cents: keepPrice,
                                  monFeeMode: "enlarged_cabinet",
                                  monModifiesStructure: true,
                                  monDeltaHeightMm:
                                    Number(formData.monDeltaHeightMm) || preset.impact.deltaHeightMm,
                                  monDeltaWidthMm:
                                    Number(formData.monDeltaWidthMm) || preset.impact.deltaWidthMm,
                                  monDeltaDepthMm:
                                    Number(formData.monDeltaDepthMm) || preset.impact.deltaDepthMm,
                                  monDeltaWeightKg:
                                    Number(formData.monDeltaWeightKg) || preset.impact.deltaWeightKg,
                                  monPkgDeltaHeightCm:
                                    Number(formData.monPkgDeltaHeightCm) ||
                                    preset.impact.packageDeltaHeightCm,
                                  monPkgDeltaWidthCm:
                                    Number(formData.monPkgDeltaWidthCm) ||
                                    preset.impact.packageDeltaWidthCm,
                                  monPkgDeltaDepthCm:
                                    Number(formData.monPkgDeltaDepthCm) ||
                                    preset.impact.packageDeltaDepthCm,
                                  monStructuralNotes:
                                    formData.monStructuralNotes || preset.impact.structuralNotes,
                                });
                              }}
                              className={`px-2.5 py-1.5 rounded-lg text-[11px] font-bold transition-all cursor-pointer ${
                                formData.monFeeMode === "enlarged_cabinet" ||
                                (Boolean(formData.monModifiesStructure) &&
                                  formData.monFeeMode !== "physical_monitor")
                                  ? "bg-amber-500 text-slate-950 shadow font-extrabold"
                                  : "text-slate-400 hover:text-white"
                              }`}
                            >
                              Gabinete Ampliado (+ R$)
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                setFormData({
                                  ...formData,
                                  monFeeMode: "physical_monitor",
                                  price_adjustment_cents:
                                    (formData.price_adjustment_cents || 0) > 0
                                      ? formData.price_adjustment_cents
                                      : 89000,
                                })
                              }
                              className={`px-2.5 py-1.5 rounded-lg text-[11px] font-bold transition-all cursor-pointer ${
                                formData.monFeeMode === "physical_monitor"
                                  ? "bg-indigo-500 text-white shadow font-extrabold"
                                  : "text-slate-400 hover:text-white"
                              }`}
                            >
                              Monitor Físico Incluso (+ R$)
                            </button>
                          </div>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-center pt-1">
                          <div className="sm:col-span-5">
                            <label className="block text-[10px] font-bold text-slate-300 uppercase tracking-wider mb-1">
                              {formData.monFeeMode === "physical_monitor"
                                ? "Valor do Monitor Incluso (R$)"
                                : "Adicional no Gabinete / Chassi (R$)"}
                            </label>
                            <div className="relative">
                              <span className="absolute left-3 top-1/2 -translate-y-1/2 text-xs font-bold text-emerald-400">
                                R$
                              </span>
                              <input
                                type="number"
                                step="0.01"
                                min="0"
                                value={
                                  formData.price_adjustment_cents
                                    ? formData.price_adjustment_cents / 100
                                    : ""
                                }
                                onChange={(e) => {
                                  const nextCents = Math.max(
                                    0,
                                    Math.round(parseFloat(e.target.value || "0") * 100)
                                  );
                                  setFormData({
                                    ...formData,
                                    price_adjustment_cents: nextCents,
                                    monFeeMode:
                                      nextCents > 0
                                        ? formData.monFeeMode === "physical_monitor"
                                          ? "physical_monitor"
                                          : "enlarged_cabinet"
                                        : formData.monModifiesStructure
                                        ? "enlarged_cabinet"
                                        : "none",
                                  });
                                }}
                                placeholder="0,00 (Opcional)"
                                className="w-full pl-9 pr-3 py-2 bg-slate-950 border border-emerald-500/40 rounded-xl text-emerald-400 font-extrabold text-sm placeholder:text-slate-500 placeholder:font-normal focus:border-emerald-400 focus:outline-none"
                              />
                            </div>
                          </div>

                          <div className="sm:col-span-7">
                            <span className="block text-[10px] font-bold text-slate-400 uppercase tracking-wider mb-1">
                              Sugestões Rápidas de Adicional:
                            </span>
                            <div className="flex flex-wrap gap-1.5">
                              {[
                                { label: "Grátis (R$ 0)", cents: 0 },
                                { label: "+ R$ 300 (27\")", cents: 30000 },
                                { label: "+ R$ 450", cents: 45000 },
                                { label: "+ R$ 550 (32\")", cents: 55000 },
                                { label: "R$ 890", cents: 89000 },
                                { label: "R$ 1.490", cents: 149000 },
                              ].map((preset) => (
                                <button
                                  key={preset.cents}
                                  type="button"
                                  onClick={() =>
                                    setFormData({
                                      ...formData,
                                      price_adjustment_cents: preset.cents,
                                      monFeeMode:
                                        preset.cents === 0
                                          ? "none"
                                          : formData.monFeeMode === "physical_monitor"
                                          ? "physical_monitor"
                                          : "enlarged_cabinet",
                                    })
                                  }
                                  className={`px-2 py-1 rounded-lg text-[10px] font-bold border transition-all cursor-pointer ${
                                    (formData.price_adjustment_cents || 0) === preset.cents
                                      ? "bg-emerald-500/20 text-emerald-300 border-emerald-500/50"
                                      : "bg-slate-950 text-slate-400 hover:text-white border-slate-800"
                                  }`}
                                >
                                  {preset.label}
                                </button>
                              ))}
                            </div>
                          </div>
                        </div>
                      </div>

                      {/* Painel Dimensional & Peso do Gabinete + Embalagem de Frete */}
                      <div className="p-3.5 bg-slate-900/90 rounded-xl border border-amber-500/35 space-y-3">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div>
                            <span className="text-xs font-extrabold text-amber-200 flex items-center gap-1.5">
                              <Package className="w-4 h-4 text-amber-400 shrink-0" />
                              <span>Impacto Dimensional e de Peso no Gabinete & Frete</span>
                            </span>
                            <span className="text-[10px] text-slate-400 block">
                              Telas até 24&quot; mantêm +0mm/+0kg. Para telas maiores (ex: 27&quot; e 32&quot;), defina quanto o gabinete aumenta.
                            </span>
                          </div>

                          <label className="inline-flex items-center gap-2 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={Boolean(formData.monModifiesStructure)}
                              onChange={(e) =>
                                setFormData({
                                  ...formData,
                                  monModifiesStructure: e.target.checked,
                                })
                              }
                              className="sr-only peer"
                            />
                            <div className="w-10 h-5 bg-slate-800 rounded-full peer peer-checked:after:translate-x-full after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:rounded-full after:h-4 after:w-4 after:transition-all peer-checked:bg-amber-500 relative"></div>
                            <span className="text-[11px] font-bold text-white">
                              {formData.monModifiesStructure ? "Altera Medidas/Peso" : "Medida Padrão"}
                            </span>
                          </label>
                        </div>

                        {/* Presets Rápidos de Engenharia */}
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="text-[10px] font-bold text-slate-400 mr-1">
                            Modelos Prontos:
                          </span>
                          {MONITOR_IMPACT_PRESETS.map((p) => (
                            <button
                              key={p.id}
                              type="button"
                              onClick={() =>
                                setFormData({
                                  ...formData,
                                  price_adjustment_cents: p.recommendedFeeCents,
                                  monModifiesStructure: p.impact.modifiesCabinetStructure,
                                  monFeeMode: p.impact.feeMode,
                                  monDeltaHeightMm: p.impact.deltaHeightMm,
                                  monDeltaWidthMm: p.impact.deltaWidthMm,
                                  monDeltaDepthMm: p.impact.deltaDepthMm,
                                  monDeltaWeightKg: p.impact.deltaWeightKg,
                                  monPkgDeltaHeightCm: p.impact.packageDeltaHeightCm,
                                  monPkgDeltaWidthCm: p.impact.packageDeltaWidthCm,
                                  monPkgDeltaDepthCm: p.impact.packageDeltaDepthCm,
                                  monStructuralNotes: p.impact.structuralNotes || "",
                                })
                              }
                              className="px-2.5 py-1 rounded-lg bg-slate-950 hover:bg-slate-800 border border-amber-500/30 text-[10px] font-bold text-amber-200 cursor-pointer transition-all"
                              title={p.description}
                            >
                              {p.label}
                            </button>
                          ))}
                        </div>

                        {formData.monModifiesStructure && (
                          <div className="space-y-3 pt-1 border-t border-slate-800">
                            {/* Acréscimos no Gabinete Montado CNC */}
                            <div>
                              <span className="block text-[10px] font-black uppercase text-cyan-300 mb-1.5">
                                1. Acréscimo Físico no Gabinete Montado (Ficha Técnica CNC & Vitrine)
                              </span>
                              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                                <div>
                                  <label className="block text-[10px] text-slate-400 font-bold mb-1">
                                    + Altura (mm)
                                  </label>
                                  <input
                                    type="number"
                                    min="0"
                                    step="5"
                                    value={formData.monDeltaHeightMm ?? 0}
                                    onChange={(e) => {
                                      const v = Math.max(0, Number(e.target.value) || 0);
                                      setFormData({
                                        ...formData,
                                        monDeltaHeightMm: v,
                                        monPkgDeltaHeightCm: Math.round(v / 10),
                                      });
                                    }}
                                    className="w-full px-3 py-1.5 bg-slate-950 border border-slate-700 rounded-xl text-white font-mono text-xs"
                                  />
                                </div>
                                <div>
                                  <label className="block text-[10px] text-slate-400 font-bold mb-1">
                                    + Largura (mm)
                                  </label>
                                  <input
                                    type="number"
                                    min="0"
                                    step="5"
                                    value={formData.monDeltaWidthMm ?? 0}
                                    onChange={(e) => {
                                      const v = Math.max(0, Number(e.target.value) || 0);
                                      setFormData({
                                        ...formData,
                                        monDeltaWidthMm: v,
                                        monPkgDeltaWidthCm: Math.round(v / 10),
                                      });
                                    }}
                                    className="w-full px-3 py-1.5 bg-slate-950 border border-slate-700 rounded-xl text-white font-mono text-xs"
                                  />
                                </div>
                                <div>
                                  <label className="block text-[10px] text-slate-400 font-bold mb-1">
                                    + Profund. (mm)
                                  </label>
                                  <input
                                    type="number"
                                    min="0"
                                    step="5"
                                    value={formData.monDeltaDepthMm ?? 0}
                                    onChange={(e) => {
                                      const v = Math.max(0, Number(e.target.value) || 0);
                                      setFormData({
                                        ...formData,
                                        monDeltaDepthMm: v,
                                        monPkgDeltaDepthCm: Math.round(v / 10),
                                      });
                                    }}
                                    className="w-full px-3 py-1.5 bg-slate-950 border border-slate-700 rounded-xl text-white font-mono text-xs"
                                  />
                                </div>
                                <div>
                                  <label className="block text-[10px] text-slate-400 font-bold mb-1">
                                    + Peso Real (kg)
                                  </label>
                                  <input
                                    type="number"
                                    min="0"
                                    step="0.5"
                                    value={formData.monDeltaWeightKg ?? 0}
                                    onChange={(e) =>
                                      setFormData({
                                        ...formData,
                                        monDeltaWeightKg: Math.max(0, Number(e.target.value) || 0),
                                      })
                                    }
                                    className="w-full px-3 py-1.5 bg-slate-950 border border-amber-500/40 rounded-xl text-amber-300 font-mono font-bold text-xs"
                                  />
                                </div>
                              </div>
                            </div>

                            {/* Acréscimos na Caixa de Expedição (Frete) */}
                            <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-end">
                              <div className="sm:col-span-6">
                                <span className="block text-[10px] font-black uppercase text-emerald-300 mb-1.5">
                                  2. Acréscimo na Caixa p/ Frete (cm)
                                </span>
                                <div className="grid grid-cols-3 gap-2">
                                  <div>
                                    <label className="block text-[9px] text-slate-400 font-bold mb-0.5">
                                      + Alt (cm)
                                    </label>
                                    <input
                                      type="number"
                                      min="0"
                                      step="1"
                                      value={formData.monPkgDeltaHeightCm ?? 0}
                                      onChange={(e) =>
                                        setFormData({
                                          ...formData,
                                          monPkgDeltaHeightCm: Math.max(0, Number(e.target.value) || 0),
                                        })
                                      }
                                      className="w-full px-2.5 py-1.5 bg-slate-950 border border-slate-700 rounded-xl text-white font-mono text-xs"
                                    />
                                  </div>
                                  <div>
                                    <label className="block text-[9px] text-slate-400 font-bold mb-0.5">
                                      + Larg (cm)
                                    </label>
                                    <input
                                      type="number"
                                      min="0"
                                      step="1"
                                      value={formData.monPkgDeltaWidthCm ?? 0}
                                      onChange={(e) =>
                                        setFormData({
                                          ...formData,
                                          monPkgDeltaWidthCm: Math.max(0, Number(e.target.value) || 0),
                                        })
                                      }
                                      className="w-full px-2.5 py-1.5 bg-slate-950 border border-slate-700 rounded-xl text-white font-mono text-xs"
                                    />
                                  </div>
                                  <div>
                                    <label className="block text-[9px] text-slate-400 font-bold mb-0.5">
                                      + Prof (cm)
                                    </label>
                                    <input
                                      type="number"
                                      min="0"
                                      step="1"
                                      value={formData.monPkgDeltaDepthCm ?? 0}
                                      onChange={(e) =>
                                        setFormData({
                                          ...formData,
                                          monPkgDeltaDepthCm: Math.max(0, Number(e.target.value) || 0),
                                        })
                                      }
                                      className="w-full px-2.5 py-1.5 bg-slate-950 border border-slate-700 rounded-xl text-white font-mono text-xs"
                                    />
                                  </div>
                                </div>
                              </div>

                              <div className="sm:col-span-6">
                                <label className="block text-[10px] font-bold text-slate-400 uppercase mb-1">
                                  Nota Técnica de Enquadramento (Vitrine & O.P.)
                                </label>
                                <input
                                  type="text"
                                  value={formData.monStructuralNotes || ""}
                                  onChange={(e) =>
                                    setFormData({
                                      ...formData,
                                      monStructuralNotes: e.target.value,
                                    })
                                  }
                                  placeholder='Ex: Chassi ampliado e reforçado para tela 27"'
                                  className="w-full px-3 py-1.5 bg-slate-950 border border-slate-700 rounded-xl text-white text-xs"
                                />
                              </div>
                            </div>

                            {/* Prévia ao vivo de impacto na caixa Parede (90x48x25cm / 16kg) */}
                            {(() => {
                              const prevH = 90 + (Number(formData.monPkgDeltaHeightCm) || 0);
                              const prevW = 48 + (Number(formData.monPkgDeltaWidthCm) || 0);
                              const prevD = 25 + (Number(formData.monPkgDeltaDepthCm) || 0);
                              const prevKg = Number((16 + (Number(formData.monDeltaWeightKg) || 0)).toFixed(1));
                              const sumCm = prevH + prevW + prevD;
                              const maxCm = Math.max(prevH, prevW, prevD);
                              const exceedsCorreios = maxCm > 100 || sumCm > 200 || prevKg > 30;
                              return (
                                <div className="px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 flex flex-wrap items-center justify-between gap-2 text-[10px]">
                                  <span className="text-slate-300">
                                    <strong>Simulação Caixa Parede:</strong>{" "}
                                    <span className="font-mono text-cyan-300">
                                      {prevH}×{prevW}×{prevD} cm • {prevKg} kg
                                    </span>{" "}
                                    (Soma: {sumCm} cm)
                                  </span>
                                  <span
                                    className={`font-black px-2 py-0.5 rounded-md ${
                                      exceedsCorreios
                                        ? "bg-amber-500/20 text-amber-300 border border-amber-500/40"
                                        : "bg-emerald-500/15 text-emerald-300 border border-emerald-500/30"
                                    }`}
                                  >
                                    {exceedsCorreios
                                      ? "⚠️ Excede limite Correios → Vai via Transportadora"
                                      : "✓ Compatível c/ Correios + Transportadora"}
                                  </span>
                                </div>
                              );
                            })()}
                          </div>
                        )}
                      </div>
                    </div>
                  )}

                  {/* Marca e Modelo */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label className="block text-xs font-bold text-slate-300 uppercase tracking-wider mb-1.5">
                        Marca do Fabricante *
                      </label>
                      <input
                        type="text"
                        required
                        value={formData.brand || ""}
                        onChange={(e) =>
                          setFormData({ ...formData, brand: e.target.value })
                        }
                        placeholder="Ex: Elgin, Gertec, Bematech, Prolan, Samsung, LG..."
                        className="w-full px-3.5 py-2.5 bg-slate-900 border border-slate-800 rounded-xl text-white text-xs focus:border-indigo-500 focus:outline-none"
                      />
                      <div className="flex flex-wrap gap-1.5 mt-2">
                        {["Elgin", "Gertec", "Bematech", "Prolan", "Samsung", "LG", "AOC", "Dell"].map((b) => (
                          <button
                            key={b}
                            type="button"
                            onClick={() => setFormData({ ...formData, brand: b })}
                            className={`px-2 py-0.5 rounded-md text-[10px] font-semibold border transition-all ${
                              formData.brand === b
                                ? "bg-indigo-600/30 text-indigo-300 border-indigo-500"
                                : "bg-slate-900 text-slate-400 hover:text-white border-slate-800"
                            }`}
                          >
                            {b}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div>
                      <label className="block text-xs font-bold text-slate-300 uppercase tracking-wider mb-1.5">
                        Modelo do Display *
                      </label>
                      <input
                        type="text"
                        required
                        value={formData.model || ""}
                        onChange={(e) =>
                          setFormData({ ...formData, model: e.target.value })
                        }
                        placeholder="Ex: Aytek AIO-T5214, TS-150, Flatron..."
                        className="w-full px-3.5 py-2.5 bg-slate-900 border border-slate-800 rounded-xl text-white text-xs focus:border-indigo-500 focus:outline-none"
                      />
                      <span className="text-[10px] text-slate-500 mt-1 block">
                        Modelo comercial completo do aparelho
                      </span>
                    </div>
                  </div>

                  {/* Polegadas e Padrão VESA */}
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                    <div>
                      <label className="block text-xs font-bold text-slate-300 uppercase tracking-wider mb-1.5">
                        Tamanho da Tela (Polegadas) *
                      </label>
                      <input
                        type="number"
                        step="0.1"
                        required
                        value={formData.sizeInches || 21.5}
                        onChange={(e) =>
                          setFormData({
                            ...formData,
                            sizeInches: parseFloat(e.target.value || "21.5"),
                          })
                        }
                        className="w-full px-3.5 py-2.5 bg-slate-900 border border-indigo-500/50 rounded-xl text-indigo-300 font-extrabold text-sm focus:border-indigo-400 focus:outline-none"
                      />
                      <div className="flex flex-wrap gap-1.5 mt-2">
                        {[15.6, 18.5, 21.5, 23.8, 27.0, 32.0].map((sz) => (
                          <button
                            key={sz}
                            type="button"
                            onClick={() => setFormData({ ...formData, sizeInches: sz })}
                            className={`px-1.5 py-0.5 rounded-md text-[10px] font-semibold border transition-all ${
                              formData.sizeInches === sz
                                ? "bg-indigo-600/30 text-indigo-300 border-indigo-500"
                                : "bg-slate-900 text-slate-400 hover:text-white border-slate-800"
                            }`}
                          >
                            {sz}"
                          </button>
                        ))}
                      </div>
                    </div>

                    <div>
                      <label className="block text-xs font-bold text-slate-300 uppercase tracking-wider mb-1.5">
                        Padrão VESA (Furação) *
                      </label>
                      <input
                        type="text"
                        required
                        value={formData.vesa_pattern || "100x100"}
                        onChange={(e) =>
                          setFormData({ ...formData, vesa_pattern: e.target.value })
                        }
                        placeholder="Ex: 75x75, 100x100..."
                        className="w-full px-3.5 py-2.5 bg-slate-900 border border-slate-800 rounded-xl text-white font-mono text-xs focus:border-indigo-500 focus:outline-none"
                      />
                      <div className="flex flex-wrap gap-1.5 mt-2">
                        {["75x75", "100x100", "200x100", "200x200"].map((v) => (
                          <button
                            key={v}
                            type="button"
                            onClick={() => setFormData({ ...formData, vesa_pattern: v })}
                            className={`px-1.5 py-0.5 rounded-md text-[10px] font-semibold border transition-all ${
                              formData.vesa_pattern === v
                                ? "bg-indigo-600/30 text-indigo-300 border-indigo-500"
                                : "bg-slate-900 text-slate-400 hover:text-white border-slate-800"
                            }`}
                          >
                            {v}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div>
                      <label className="block text-xs font-bold text-slate-300 uppercase tracking-wider mb-1.5">
                        Código Técnico CNC
                      </label>
                      <input
                        type="text"
                        value={formData.technical_code || ""}
                        onChange={(e) =>
                          setFormData({ ...formData, technical_code: e.target.value })
                        }
                        placeholder="Ex: ELG-M215-V100"
                        className="w-full px-3.5 py-2.5 bg-slate-900 border border-slate-800 rounded-xl text-white font-mono text-xs focus:border-indigo-500 focus:outline-none"
                      />
                      <span className="text-[10px] text-slate-500 mt-1 block">
                        Identificador da furação CNC
                      </span>
                    </div>
                  </div>

                  {/* CONFIGURADOR DE KIT / COMBO DE HARDWARE */}
                  <div className="p-4 bg-gradient-to-br from-indigo-950/40 via-slate-900 to-slate-950 rounded-2xl border border-indigo-500/40 space-y-3">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2.5">
                        <div className="w-8 h-8 rounded-xl bg-indigo-600/20 text-indigo-400 flex items-center justify-center border border-indigo-500/30">
                          <Boxes className="w-4 h-4" />
                        </div>
                        <div>
                          <span className="text-xs font-extrabold text-white tracking-wide block">
                            Modo Combo / Kit de Hardware Completo
                          </span>
                          <span className="text-[10px] text-slate-400">
                            Habilita personalização de sub-itens no configurador com recálculo em tempo real
                          </span>
                        </div>
                      </div>

                      <label className="relative inline-flex items-center cursor-pointer">
                        <input
                          type="checkbox"
                          checked={isKitEnabled}
                          onChange={(e) => {
                            const val = e.target.checked;
                            setIsKitEnabled(val);
                            if (val && kitSubItems.length === 0) {
                              setKitSubItems(ensureKitUid(DEFAULT_KIT_SUB_ITEMS));
                            }
                          }}
                          className="sr-only peer"
                        />
                        <div className="w-11 h-6 bg-slate-800 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-slate-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-indigo-600 relative"></div>
                      </label>
                    </div>

                    {isKitEnabled && (
                      <div className="pt-3 border-t border-slate-800/80 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
                        <div className="flex items-center gap-3">
                          <div className="flex -space-x-2 overflow-hidden py-1">
                            {kitSubItems.slice(0, 4).map((sub, i) => (
                              <div
                                key={i}
                                className="w-8 h-8 rounded-lg bg-slate-900 border border-slate-700 overflow-hidden flex items-center justify-center p-0.5"
                                title={sub.name}
                              >
                                {sub.image ? (
                                  <img src={sub.image} alt={sub.name} className="w-full h-full object-contain" />
                                ) : (
                                  <Package className="w-3.5 h-3.5 text-indigo-400" />
                                )}
                              </div>
                            ))}
                          </div>
                          <div>
                            <span className="text-xs font-bold text-white block">
                              {kitSubItems.length} componente{kitSubItems.length !== 1 ? "s" : ""} vinculado{kitSubItems.length !== 1 ? "s" : ""}
                            </span>
                            <span className="text-[11px] text-emerald-400 font-extrabold">
                              Total do Kit:{" "}
                              {formatBRL(
                                kitSubItems
                                  .filter((it) => it.selected !== false && !it.paused)
                                  .reduce((acc, it) => acc + (it.priceCents || 0), 0)
                              )}
                            </span>
                          </div>
                        </div>

                        <button
                          type="button"
                          onClick={() => setActiveTab("kitItems")}
                          className="px-3 py-1.5 bg-indigo-600 hover:bg-indigo-500 text-white rounded-xl text-xs font-bold flex items-center gap-1.5 transition-all shadow-md shadow-indigo-600/30"
                        >
                          <Boxes className="w-3.5 h-3.5" />
                          <span>Gerenciar Sub-Itens ({kitSubItems.length})</span>
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              )}

              {/* CAMPOS ESPECÍFICOS: IMPRESSORAS */}
              {collectionType === "printers" && (
                <div className="p-4 bg-slate-950/90 rounded-2xl border border-emerald-500/30 space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-slate-800">
                    <div className="flex items-center gap-2">
                      <div className="w-8 h-8 rounded-xl bg-emerald-500/20 text-emerald-400 flex items-center justify-center shadow-sm">
                        <PrinterIcon className="w-4 h-4" />
                      </div>
                      <div>
                        <span className="text-xs font-bold text-white uppercase tracking-wider block">
                          Especificações da Impressora Térmica
                        </span>
                        <span className="text-[10px] text-slate-400">
                          Berço técnico CNC e definição de valor caso a impressora seja fornecida
                        </span>
                      </div>
                    </div>
                    {(formData.price_adjustment_cents || 0) > 0 ? (
                      <span className="text-[10px] text-amber-300 font-bold bg-amber-500/15 px-2.5 py-1 rounded-lg border border-amber-500/30">
                        Item Cobrado (+ {formatBRL(formData.price_adjustment_cents || 0)})
                      </span>
                    ) : (
                      <span className="text-[10px] text-emerald-400 font-bold bg-emerald-500/10 px-2.5 py-1 rounded-lg border border-emerald-500/20">
                        Berço Homologado (+ R$ 0)
                      </span>
                    )}
                  </div>

                  {/* Operação de Cobrança da Impressora */}
                  <div className="p-3.5 bg-slate-900/90 rounded-xl border border-emerald-500/30 space-y-3">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <DollarSign className="w-4 h-4 text-emerald-400 shrink-0" />
                        <div>
                          <span className="text-xs font-extrabold text-white block">
                            Operação de Cobrança desta Impressora
                          </span>
                          <span className="text-[10px] text-slate-400">
                            Defina se é apenas o rasgo/berço gratuito ou se a impressora será cobrada no pedido
                          </span>
                        </div>
                      </div>

                      <div className="flex items-center gap-1.5 bg-slate-950 p-1 rounded-xl border border-slate-800 shrink-0">
                        <button
                          type="button"
                          onClick={() =>
                            setFormData({ ...formData, price_adjustment_cents: 0 })
                          }
                          className={`px-2.5 py-1.5 rounded-lg text-[11px] font-bold transition-all ${
                            (formData.price_adjustment_cents || 0) === 0
                              ? "bg-emerald-600 text-white shadow"
                              : "text-slate-400 hover:text-white"
                          }`}
                        >
                          Apenas Berço (+ R$ 0)
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            if (!formData.price_adjustment_cents || formData.price_adjustment_cents <= 0) {
                              setFormData({ ...formData, price_adjustment_cents: 69000 });
                            }
                          }}
                          className={`px-2.5 py-1.5 rounded-lg text-[11px] font-bold transition-all ${
                            (formData.price_adjustment_cents || 0) > 0
                              ? "bg-amber-500 text-slate-950 shadow font-extrabold"
                              : "text-slate-400 hover:text-white"
                          }`}
                        >
                          Item a ser Cobrado (+ R$)
                        </button>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-center pt-1">
                      <div className="sm:col-span-5">
                        <label className="block text-[10px] font-bold text-slate-300 uppercase tracking-wider mb-1">
                          Valor a Cobrar pela Impressora (R$) — Opcional
                        </label>
                        <div className="relative">
                          <span className="absolute left-3 top-1/2 -translate-y-1/2 text-xs font-bold text-emerald-400">
                            R$
                          </span>
                          <input
                            type="number"
                            step="0.01"
                            min="0"
                            value={formData.price_adjustment_cents ? formData.price_adjustment_cents / 100 : ""}
                            onChange={(e) =>
                              setFormData({
                                ...formData,
                                price_adjustment_cents: Math.max(
                                  0,
                                  Math.round(parseFloat(e.target.value || "0") * 100)
                                ),
                              })
                            }
                            placeholder="0,00 (Opcional)"
                            className="w-full pl-9 pr-3 py-2 bg-slate-950 border border-emerald-500/40 rounded-xl text-emerald-400 font-extrabold text-sm placeholder:text-slate-500 placeholder:font-normal focus:border-emerald-400 focus:outline-none"
                          />
                        </div>
                      </div>

                      <div className="sm:col-span-7">
                        <span className="block text-[10px] font-bold text-slate-400 uppercase tracking-wider mb-1">
                          Sugestões Rápidas de Valor:
                        </span>
                        <div className="flex flex-wrap gap-1.5">
                          {[
                            { label: "Grátis (R$ 0)", cents: 0 },
                            { label: "R$ 590", cents: 59000 },
                            { label: "R$ 690", cents: 69000 },
                            { label: "R$ 790", cents: 79000 },
                            { label: "R$ 950", cents: 95000 },
                          ].map((preset) => (
                            <button
                              key={preset.cents}
                              type="button"
                              onClick={() =>
                                setFormData({
                                  ...formData,
                                  price_adjustment_cents: preset.cents,
                                })
                              }
                              className={`px-2 py-1 rounded-lg text-[10px] font-bold border transition-all ${
                                (formData.price_adjustment_cents || 0) === preset.cents
                                  ? "bg-emerald-500/20 text-emerald-300 border-emerald-500/50"
                                  : "bg-slate-950 text-slate-400 hover:text-white border-slate-800"
                              }`}
                            >
                              {preset.label}
                            </button>
                          ))}
                        </div>
                      </div>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                    <div>
                      <label className="block text-xs font-bold text-slate-300 uppercase tracking-wider mb-1.5">
                        Marca
                      </label>
                      <input
                        type="text"
                        value={formData.brand || ""}
                        onChange={(e) => setFormData({ ...formData, brand: e.target.value })}
                        placeholder="Ex: EPSON, Elgin, Bematech..."
                        className="w-full px-3 py-2 bg-slate-900 border border-slate-800 rounded-xl text-white text-xs"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-bold text-slate-300 uppercase tracking-wider mb-1.5">
                        Largura da Bobina (mm)
                      </label>
                      <select
                        value={formData.paper_width_mm || 80}
                        onChange={(e) =>
                          setFormData({ ...formData, paper_width_mm: Number(e.target.value) })
                        }
                        className="w-full px-3 py-2 bg-slate-900 border border-slate-800 rounded-xl text-white text-xs"
                      >
                        <option value={80}>80mm (Padrão Guilhotina)</option>
                        <option value={58}>58mm (Compacta)</option>
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs font-bold text-slate-300 uppercase tracking-wider mb-1.5">
                        Código Técnico CNC
                      </label>
                      <input
                        type="text"
                        value={formData.technical_code || ""}
                        onChange={(e) => setFormData({ ...formData, technical_code: e.target.value })}
                        placeholder="Ex: EPS-T20X-CUT80"
                        className="w-full px-3 py-2 bg-slate-900 border border-slate-800 rounded-xl text-white font-mono text-xs"
                      />
                    </div>
                  </div>
                </div>
              )}

              {/* CAMPOS ESPECÍFICOS: LEITORES ÓPTICOS */}
              {collectionType === "readers" && (
                <div className="p-4 bg-slate-950/90 rounded-2xl border border-cyan-500/30 space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-slate-800">
                    <div className="flex items-center gap-2">
                      <div className="w-8 h-8 rounded-xl bg-cyan-500/20 text-cyan-400 flex items-center justify-center shadow-sm">
                        <QrCode className="w-4 h-4" />
                      </div>
                      <div>
                        <span className="text-xs font-bold text-white uppercase tracking-wider block">
                          Especificações do Leitor Óptico (1D / 2D / QR Code)
                        </span>
                        <span className="text-[10px] text-slate-400">
                          Janela óptica CNC e definição de valor caso o leitor seja fornecido
                        </span>
                      </div>
                    </div>
                    {(formData.price_adjustment_cents || 0) > 0 ? (
                      <span className="text-[10px] text-amber-300 font-bold bg-amber-500/15 px-2.5 py-1 rounded-lg border border-amber-500/30">
                        Item Cobrado (+ {formatBRL(formData.price_adjustment_cents || 0)})
                      </span>
                    ) : (
                      <span className="text-[10px] text-emerald-400 font-bold bg-emerald-500/10 px-2.5 py-1 rounded-lg border border-emerald-500/20">
                        Janela Homologada (+ R$ 0)
                      </span>
                    )}
                  </div>

                  {/* Operação de Cobrança do Leitor */}
                  <div className="p-3.5 bg-slate-900/90 rounded-xl border border-emerald-500/30 space-y-3">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <DollarSign className="w-4 h-4 text-emerald-400 shrink-0" />
                        <div>
                          <span className="text-xs font-extrabold text-white block">
                            Operação de Cobrança deste Leitor
                          </span>
                          <span className="text-[10px] text-slate-400">
                            Defina se é apenas a janela de leitura gratuita ou se o leitor será cobrado no pedido
                          </span>
                        </div>
                      </div>

                      <div className="flex items-center gap-1.5 bg-slate-950 p-1 rounded-xl border border-slate-800 shrink-0">
                        <button
                          type="button"
                          onClick={() =>
                            setFormData({ ...formData, price_adjustment_cents: 0 })
                          }
                          className={`px-2.5 py-1.5 rounded-lg text-[11px] font-bold transition-all ${
                            (formData.price_adjustment_cents || 0) === 0
                              ? "bg-emerald-600 text-white shadow"
                              : "text-slate-400 hover:text-white"
                          }`}
                        >
                          Apenas Janela (+ R$ 0)
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            if (!formData.price_adjustment_cents || formData.price_adjustment_cents <= 0) {
                              setFormData({ ...formData, price_adjustment_cents: 29000 });
                            }
                          }}
                          className={`px-2.5 py-1.5 rounded-lg text-[11px] font-bold transition-all ${
                            (formData.price_adjustment_cents || 0) > 0
                              ? "bg-amber-500 text-slate-950 shadow font-extrabold"
                              : "text-slate-400 hover:text-white"
                          }`}
                        >
                          Item a ser Cobrado (+ R$)
                        </button>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-center pt-1">
                      <div className="sm:col-span-5">
                        <label className="block text-[10px] font-bold text-slate-300 uppercase tracking-wider mb-1">
                          Valor a Cobrar pelo Leitor (R$) — Opcional
                        </label>
                        <div className="relative">
                          <span className="absolute left-3 top-1/2 -translate-y-1/2 text-xs font-bold text-emerald-400">
                            R$
                          </span>
                          <input
                            type="number"
                            step="0.01"
                            min="0"
                            value={formData.price_adjustment_cents ? formData.price_adjustment_cents / 100 : ""}
                            onChange={(e) =>
                              setFormData({
                                ...formData,
                                price_adjustment_cents: Math.max(
                                  0,
                                  Math.round(parseFloat(e.target.value || "0") * 100)
                                ),
                              })
                            }
                            placeholder="0,00 (Opcional)"
                            className="w-full pl-9 pr-3 py-2 bg-slate-950 border border-emerald-500/40 rounded-xl text-emerald-400 font-extrabold text-sm placeholder:text-slate-500 placeholder:font-normal focus:border-emerald-400 focus:outline-none"
                          />
                        </div>
                      </div>

                      <div className="sm:col-span-7">
                        <span className="block text-[10px] font-bold text-slate-400 uppercase tracking-wider mb-1">
                          Sugestões Rápidas de Valor:
                        </span>
                        <div className="flex flex-wrap gap-1.5">
                          {[
                            { label: "Grátis (R$ 0)", cents: 0 },
                            { label: "R$ 190", cents: 19000 },
                            { label: "R$ 290", cents: 29000 },
                            { label: "R$ 390", cents: 39000 },
                            { label: "R$ 490", cents: 49000 },
                          ].map((preset) => (
                            <button
                              key={preset.cents}
                              type="button"
                              onClick={() =>
                                setFormData({
                                  ...formData,
                                  price_adjustment_cents: preset.cents,
                                })
                              }
                              className={`px-2 py-1 rounded-lg text-[10px] font-bold border transition-all ${
                                (formData.price_adjustment_cents || 0) === preset.cents
                                  ? "bg-emerald-500/20 text-emerald-300 border-emerald-500/50"
                                  : "bg-slate-950 text-slate-400 hover:text-white border-slate-800"
                              }`}
                            >
                              {preset.label}
                            </button>
                          ))}
                        </div>
                      </div>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                    <div>
                      <label className="block text-xs font-bold text-slate-300 uppercase tracking-wider mb-1.5">
                        Marca
                      </label>
                      <input
                        type="text"
                        value={formData.brand || ""}
                        onChange={(e) => setFormData({ ...formData, brand: e.target.value })}
                        placeholder="Ex: Elgin, Honeywell, Zebra..."
                        className="w-full px-3 py-2 bg-slate-900 border border-slate-800 rounded-xl text-white text-xs"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-bold text-slate-300 uppercase tracking-wider mb-1.5">
                        Tecnologia de Leitura
                      </label>
                      <select
                        value={formData.is_2d ? "2d" : "1d"}
                        onChange={(e) =>
                          setFormData({ ...formData, is_2d: e.target.value === "2d" })
                        }
                        className="w-full px-3 py-2 bg-slate-900 border border-slate-800 rounded-xl text-white text-xs"
                      >
                        <option value="2d">2D Imager (QR Code, PIX & Barras)</option>
                        <option value="1d">1D Laser (Apenas Código de Barras)</option>
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs font-bold text-slate-300 uppercase tracking-wider mb-1.5">
                        Código Técnico CNC
                      </label>
                      <input
                        type="text"
                        value={formData.technical_code || ""}
                        onChange={(e) => setFormData({ ...formData, technical_code: e.target.value })}
                        placeholder="Ex: ELG-2DFX-WIN"
                        className="w-full px-3 py-2 bg-slate-900 border border-slate-800 rounded-xl text-white font-mono text-xs"
                      />
                    </div>
                  </div>
                </div>
              )}

              {/* CONTROLE DE VENDA AVULSA E ESTOQUE (MODO DUPLO: REFERÊNCIA R$ 0 + COMPRA NO FINAL) */}
              {((collectionType === "monitors" && !isKitEnabled) ||
                collectionType === "printers" ||
                collectionType === "readers") && (
                <div className="p-4 bg-slate-950/90 rounded-2xl border border-violet-500/40 space-y-3.5 shadow-inner">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-start gap-2.5">
                      <div className="w-8 h-8 rounded-xl bg-violet-500/20 text-violet-300 flex items-center justify-center shrink-0 mt-0.5">
                        <ShoppingCart className="w-4 h-4" />
                      </div>
                      <div>
                        <span className="text-xs font-extrabold text-white block">
                          Modo Duplo: Vender este Item também como Equipamento Avulso no Final
                        </span>
                        <span className="text-[10px] text-slate-400 leading-snug block">
                          Na rota &quot;Quero APENAS o Gabinete&quot;, o cliente continua informando este modelo de graça (+ R$ 0) para recorte.
                          Se você habilitar abaixo, ele também aparecerá na 4ª opção (Personalizado) no final para quem quiser comprar o equipamento junto.
                        </span>
                      </div>
                    </div>

                    <label className="inline-flex items-center gap-2.5 cursor-pointer shrink-0">
                      <input
                        type="checkbox"
                        checked={Boolean(formData.saleEnabled)}
                        onChange={(e) => {
                          const enabled = e.target.checked;
                          setFormData({
                            ...formData,
                            saleEnabled: enabled,
                            salePriceCents:
                              enabled && (Number(formData.salePriceCents) || 0) <= 0
                                ? collectionType === "printers"
                                  ? 45000
                                  : collectionType === "readers"
                                  ? 29000
                                  : 129000
                                : formData.salePriceCents || 0,
                          });
                        }}
                        className="sr-only peer"
                      />
                      <div className="w-11 h-6 bg-slate-800 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-slate-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-violet-600 relative"></div>
                      <span className="text-xs font-bold text-white">
                        {formData.saleEnabled ? "Venda Avulsa Ativa" : "Só Referência CNC"}
                      </span>
                    </label>
                  </div>

                  {formData.saleEnabled && (
                    <div className="pt-3 border-t border-slate-800 grid grid-cols-1 sm:grid-cols-12 gap-3.5 items-start">
                      {/* Preço de Venda Obrigatório > 0 */}
                      <div className="sm:col-span-5 space-y-1.5">
                        <div className="flex items-center justify-between gap-2">
                          <label className="text-[10px] font-bold text-violet-300 uppercase tracking-wider">
                            Valor de Venda (R$) *
                          </label>
                          <span className="text-[9px] font-black uppercase px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">
                            &gt; R$ 0 obrigatório
                          </span>
                        </div>
                        <div className="relative">
                          <span className="absolute left-3 top-1/2 -translate-y-1/2 text-xs font-bold text-violet-300">
                            R$
                          </span>
                          <input
                            type="number"
                            step="0.01"
                            min="1"
                            value={
                              formData.salePriceCents
                                ? formData.salePriceCents / 100
                                : ""
                            }
                            onChange={(e) =>
                              setFormData({
                                ...formData,
                                salePriceCents: Math.max(
                                  0,
                                  Math.round(parseFloat(e.target.value || "0") * 100)
                                ),
                              })
                            }
                            placeholder="Ex: 1490.00"
                            className="w-full pl-9 pr-3 py-2 bg-slate-900 border border-violet-500/40 rounded-xl text-violet-200 font-extrabold text-sm focus:border-violet-400 focus:outline-none"
                          />
                        </div>
                        <div className="flex flex-wrap gap-1">
                          {[45000, 89000, 129000, 149000, 189000].map((presetCents) => (
                            <button
                              key={presetCents}
                              type="button"
                              onClick={() =>
                                setFormData({ ...formData, salePriceCents: presetCents })
                              }
                              className={`px-1.5 py-0.5 rounded text-[9px] font-bold border cursor-pointer transition-colors ${
                                (formData.salePriceCents || 0) === presetCents
                                  ? "bg-violet-600/30 text-violet-200 border-violet-400"
                                  : "bg-slate-900 text-slate-400 border-slate-800 hover:text-white"
                              }`}
                            >
                              {formatBRL(presetCents)}
                            </button>
                          ))}
                        </div>
                      </div>

                      {/* Controle de Estoque / Pausa para Compra */}
                      <div className="sm:col-span-7 space-y-2">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="text-[10px] font-bold text-slate-300 uppercase tracking-wider">
                            Disponibilidade em Estoque (Para Venda)
                          </span>
                          <div className="flex items-center gap-1 bg-slate-900 p-1 rounded-xl border border-slate-800">
                            <button
                              type="button"
                              onClick={() =>
                                setFormData({ ...formData, salePaused: false })
                              }
                              className={`px-2.5 py-1 rounded-lg text-[10px] font-bold cursor-pointer transition-all ${
                                !formData.salePaused
                                  ? "bg-emerald-600 text-white shadow"
                                  : "text-slate-400 hover:text-white"
                              }`}
                            >
                              Em Estoque (Liberado)
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                setFormData({
                                  ...formData,
                                  salePaused: true,
                                  salePausedReason:
                                    formData.salePausedReason || "Sem estoque no momento",
                                })
                              }
                              className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[10px] font-bold cursor-pointer transition-all ${
                                formData.salePaused
                                  ? "bg-amber-500 text-slate-950 font-extrabold shadow"
                                  : "text-slate-400 hover:text-white"
                              }`}
                            >
                              <PauseCircle className="w-3 h-3" />
                              Pausar (Sem Estoque)
                            </button>
                          </div>
                        </div>

                        {formData.salePaused ? (
                          <div>
                            <input
                              type="text"
                              value={formData.salePausedReason || ""}
                              onChange={(e) =>
                                setFormData({
                                  ...formData,
                                  salePausedReason: e.target.value,
                                })
                              }
                              placeholder="Motivo da pausa (ex: Sem estoque no momento — previsão 7 dias)"
                              className="w-full px-3 py-1.5 bg-slate-900 border border-amber-500/40 rounded-xl text-amber-200 text-xs focus:border-amber-400 focus:outline-none"
                            />
                            <span className="text-[10px] text-amber-300/90 mt-1 block">
                              ⏸ Pausado para venda: clientes continuam escolhendo este modelo de graça para furação CNC, mas o botão de compra fica bloqueado até você retomar o estoque.
                            </span>
                          </div>
                        ) : (
                          <div className="px-3 py-2 rounded-xl bg-emerald-950/35 border border-emerald-500/25 text-[10px] text-emerald-300 leading-snug">
                            ✓ Disponível em estoque: cliente escolhe grátis na rota &quot;Apenas Gabinete&quot; para recorte CNC e pode optar por comprar no final por{" "}
                            <strong>+ {formatBRL(formData.salePriceCents || 0)}</strong>.
                          </div>
                        )}
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* Seletor de Cores Hexadecimal (Para Cores) */}
              {collectionType === "colors" && (
                <div className="p-4 bg-slate-950/80 rounded-2xl border border-slate-800 space-y-3">
                  <label className="block text-xs font-bold text-slate-300 uppercase tracking-wider">
                    Referência de Cor (Pintura Eletrostática Epóxi)
                  </label>
                  <div className="flex items-center gap-4">
                    <input
                      type="color"
                      value={
                        formData.hex_reference?.startsWith("#")
                          ? formData.hex_reference
                          : "#0f172a"
                      }
                      onChange={(e) =>
                        setFormData({ ...formData, hex_reference: e.target.value })
                      }
                      className="w-12 h-12 rounded-xl bg-transparent border-0 cursor-pointer"
                    />
                    <input
                      type="text"
                      value={formData.hex_reference || ""}
                      onChange={(e) =>
                        setFormData({ ...formData, hex_reference: e.target.value })
                      }
                      placeholder="#0f172a ou linear-gradient(...)"
                      className="flex-1 px-3.5 py-2.5 bg-slate-900 border border-slate-800 rounded-xl text-white font-mono text-xs focus:border-indigo-500 focus:outline-none"
                    />
                  </div>

                  <div>
                    <span className="text-[11px] text-slate-400 block mb-2 font-medium">
                      Cores Industriais Rápidas:
                    </span>
                    <div className="flex flex-wrap gap-2">
                      {PRESET_EPOXY_COLORS.map((c) => (
                        <button
                          key={c.name}
                          type="button"
                          onClick={() =>
                            setFormData({
                              ...formData,
                              name: formData.name ? formData.name : c.name,
                              hex_reference: c.hex,
                            })
                          }
                          className="px-2.5 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-800 text-[11px] text-slate-300 flex items-center gap-1.5 transition-all"
                        >
                          <span
                            className="w-3.5 h-3.5 rounded-full border border-slate-600 shrink-0"
                            style={{ background: c.hex }}
                          />
                          <span>{c.name}</span>
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              )}

              {/* Descrição Comercial */}
              <div>
                <label className="block text-xs font-bold text-slate-300 uppercase tracking-wider mb-1.5">
                  Descrição Comercial / Apelo de Venda
                </label>
                <textarea
                  rows={3}
                  value={formData.description || formData.notes || ""}
                  onChange={(e) =>
                    setFormData({
                      ...formData,
                      description: e.target.value,
                      notes: e.target.value,
                    })
                  }
                  placeholder="Descreva as características de acabamento, ergonomia, fechaduras de segurança e diferenciais..."
                  className="w-full px-3.5 py-2.5 bg-slate-950 border border-slate-800 rounded-xl text-white text-xs focus:border-indigo-500 focus:outline-none leading-relaxed"
                />
              </div>
            </div>
          )}

          {/* ======================================================== */}
          {/* ABA 2: GALERIA DE MÚLTIPLAS IMAGENS */}
          {/* ======================================================== */}
          {activeTab === "media" && (
            <div className="space-y-5">
              {/* Adicionar Foto por URL */}
              <div className="p-4 bg-slate-950/80 rounded-2xl border border-slate-800 space-y-3">
                <label className="block text-xs font-bold text-slate-300 uppercase tracking-wider">
                  Adicionar Foto à Galeria (URL de Imagem, Render 3D ou SVG)
                </label>
                <div className="flex gap-2">
                  <input
                    type="url"
                    value={newImageUrl}
                    onChange={(e) => setNewImageUrl(e.target.value)}
                    placeholder="https://exemplo.com/fotos/totem-angulo-frontal.jpg ou /models/cabinet-floor.svg"
                    className="flex-1 px-3.5 py-2 bg-slate-900 border border-slate-800 rounded-xl text-white text-xs focus:border-indigo-500 focus:outline-none font-mono"
                  />
                  <button
                    type="button"
                    onClick={handleAddImage}
                    className="px-4 py-2 bg-indigo-600 hover:bg-indigo-500 text-white rounded-xl text-xs font-bold flex items-center gap-1.5 transition-all shadow-md shadow-indigo-600/20 shrink-0"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Adicionar</span>
                  </button>
                </div>
                <div className="flex flex-wrap gap-2 pt-1 text-[11px] text-slate-400">
                  <span className="font-semibold text-slate-300">Sugestões rápidas:</span>
                  <button
                    type="button"
                    onClick={() => setNewImageUrl("/models/cabinet-floor.svg")}
                    className="hover:text-indigo-400 underline"
                  >
                    Pedestal Floor SVG
                  </button>
                  <span>•</span>
                  <button
                    type="button"
                    onClick={() => setNewImageUrl("/models/cabinet-wall.svg")}
                    className="hover:text-indigo-400 underline"
                  >
                    Parede Wall SVG
                  </button>
                  <span>•</span>
                  <button
                    type="button"
                    onClick={() => setNewImageUrl("/models/cabinet-countertop.svg")}
                    className="hover:text-indigo-400 underline"
                  >
                    Balcão Countertop SVG
                  </button>
                </div>
              </div>

              {/* Grid de Imagens Cadastradas */}
              <div>
                <div className="flex items-center justify-between mb-2">
                  <span className="text-xs font-bold text-slate-300 uppercase tracking-wider">
                    Fotos Cadastradas ({galleryImages.length})
                  </span>
                  <span className="text-[11px] text-slate-500">
                    Clique em "Definir Capa" para escolher a imagem principal da vitrine
                  </span>
                </div>

                {galleryImages.length === 0 ? (
                  <div className="py-12 border-2 border-dashed border-slate-800 rounded-2xl flex flex-col items-center justify-center text-slate-500 gap-2">
                    <ImageIcon className="w-8 h-8 opacity-40" />
                    <span className="text-xs">Nenhuma foto adicionada à galeria deste item ainda.</span>
                  </div>
                ) : (
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                    {galleryImages.map((url, idx) => {
                      const isMain =
                        url === formData.main_image ||
                        url === formData.image ||
                        (!formData.main_image && !formData.image && idx === 0);
                      return (
                        <div
                          key={idx}
                          className={`relative group bg-slate-950 rounded-2xl border overflow-hidden p-2 flex flex-col justify-between transition-all ${
                            isMain
                              ? "border-indigo-500 ring-2 ring-indigo-500/20 shadow-lg shadow-indigo-500/10"
                              : "border-slate-800 hover:border-slate-700"
                          }`}
                        >
                          {/* Miniatura */}
                          <div className="w-full h-32 bg-slate-900 rounded-xl overflow-hidden flex items-center justify-center p-2 mb-2">
                            <img
                              src={url}
                              alt={`Foto ${idx + 1}`}
                              className="max-h-full max-w-full object-contain filter drop-shadow-md"
                              onError={(e) => {
                                (e.target as any).src =
                                  "https://placehold.co/400x400/0f172a/ffffff?text=Sem+Foto";
                              }}
                            />
                          </div>

                          {/* Badges e Ações */}
                          <div className="space-y-1.5">
                            {isMain ? (
                              <div className="w-full py-1 bg-indigo-600/20 text-indigo-400 border border-indigo-500/30 rounded-lg text-[10px] font-bold text-center flex items-center justify-center gap-1">
                                <Check className="w-3 h-3" />
                                <span>Foto de Capa</span>
                              </div>
                            ) : (
                              <button
                                type="button"
                                onClick={() => handleSetAsMainImage(url)}
                                className="w-full py-1 bg-slate-800 hover:bg-slate-700 text-slate-300 rounded-lg text-[10px] font-semibold transition-all"
                              >
                                Definir Capa
                              </button>
                            )}

                            <button
                              type="button"
                              onClick={() => handleRemoveImage(idx)}
                              className="w-full py-1 bg-rose-500/10 hover:bg-rose-500/20 text-rose-400 border border-rose-500/20 rounded-lg text-[10px] font-bold flex items-center justify-center gap-1 transition-all"
                            >
                              <Trash2 className="w-3 h-3" />
                              <span>Remover</span>
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* ======================================================== */}
              {/* SEÇÃO EXCLUSIVA: VÍDEOS DO INSTAGRAM & DEMONSTRAÇÕES */}
              {/* ======================================================== */}
              <div className="pt-4 border-t border-slate-800/80 space-y-4">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2.5">
                    <div className="w-7 h-7 rounded-xl bg-gradient-to-tr from-amber-500 via-rose-500 to-purple-600 flex items-center justify-center shadow-md shadow-rose-500/20 text-white">
                      <InstagramGlyph className="w-4 h-4" />
                    </div>
                    <div>
                      <span className="text-xs font-bold text-white uppercase tracking-wider block">
                        Vídeos do Instagram & Demonstrações Reais
                      </span>
                      <span className="text-[11px] text-slate-400">
                        Carregue e reproduza Reels ou publicações diretamente no site ou com redirecionamento ao app
                      </span>
                    </div>
                  </div>
                  <span className="text-[10px] font-bold text-rose-400 bg-rose-500/10 px-2.5 py-1 rounded-lg border border-rose-500/20">
                    Instagram Reels
                  </span>
                </div>

                {/* Campo de Inclusão de Vídeo */}
                <div className="p-4 bg-slate-950/80 rounded-2xl border border-rose-500/30 space-y-3 shadow-inner">
                  <label className="block text-xs font-bold text-slate-300 uppercase tracking-wider">
                    Adicionar Link de Vídeo do Instagram (Reels, Post ou Vídeo)
                  </label>
                  <div className="flex gap-2">
                    <input
                      type="url"
                      value={newVideoUrl}
                      onChange={(e) => {
                        setNewVideoUrl(e.target.value);
                        if (videoInputError) setVideoInputError("");
                      }}
                      placeholder="https://www.instagram.com/reel/C-exemplo/ ou link do post"
                      className="flex-1 px-3.5 py-2.5 bg-slate-900 border border-slate-800 rounded-xl text-white text-xs focus:border-rose-500 focus:outline-none font-mono"
                    />
                    <button
                      type="button"
                      onClick={handleAddInstagramVideo}
                      className="px-4 py-2.5 bg-gradient-to-r from-amber-500 via-rose-500 to-purple-600 hover:brightness-110 text-white rounded-xl text-xs font-bold flex items-center gap-1.5 transition-all shadow-md shadow-rose-500/20 shrink-0 cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>Adicionar Vídeo</span>
                    </button>
                  </div>

                  {videoInputError && (
                    <div className="text-rose-400 text-xs flex items-center gap-1.5 pt-1">
                      <AlertCircle className="w-3.5 h-3.5" />
                      <span>{videoInputError}</span>
                    </div>
                  )}

                  {/* Sugestões Rápidas de Vídeo */}
                  <div className="flex flex-wrap gap-2 pt-1 text-[11px] text-slate-400 items-center">
                    <span className="font-semibold text-slate-300">Sugestão de Reels Oficial:</span>
                    <button
                      type="button"
                      onClick={() => setNewVideoUrl("https://www.instagram.com/p/Dct5wckmKlZ/")}
                      className="hover:text-rose-400 underline font-medium text-rose-300/90"
                    >
                      Totem X-Point Oficial (Reels)
                    </button>
                  </div>
                </div>

                {/* Grid de Vídeos do Instagram Cadastrados */}
                <div>
                  <div className="flex items-center justify-between mb-2">
                    <span className="text-xs font-bold text-slate-300 uppercase tracking-wider">
                      Vídeos Vinculados ({instagramVideos.length})
                    </span>
                    <span className="text-[11px] text-slate-500">
                      Disponíveis no visualizador do configurador e na vitrine
                    </span>
                  </div>

                  {instagramVideos.length === 0 ? (
                    <div className="py-8 border-2 border-dashed border-slate-800 rounded-2xl flex flex-col items-center justify-center text-slate-500 gap-2">
                      <Film className="w-7 h-7 opacity-40 text-rose-400" />
                      <span className="text-xs">Nenhum vídeo do Instagram vinculado a este modelo ainda.</span>
                      <span className="text-[10px] text-slate-600">Adicione links de Reels acima para exibir vídeos em alta conversão.</span>
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      {instagramVideos.map((videoUrl, vIdx) => {
                        const parsed = parseInstagramUrl(videoUrl);
                        return (
                          <div
                            key={vIdx}
                            className="bg-slate-950 rounded-2xl border border-slate-800 hover:border-slate-700 p-3 flex flex-col justify-between space-y-3 transition-all shadow-md group"
                          >
                            <div className="h-44 w-full rounded-xl overflow-hidden bg-slate-900 border border-slate-800/80">
                              <InstagramVideoPlayer
                                url={videoUrl}
                                compact={true}
                                showDirectButton={false}
                                className="h-full w-full"
                              />
                            </div>

                            <div className="space-y-1">
                              <div className="flex items-center justify-between text-xs">
                                <span className="font-bold text-white flex items-center gap-1.5">
                                  <InstagramGlyph className="w-3.5 h-3.5 text-rose-400" />
                                  <span>Vídeo #{vIdx + 1}</span>
                                </span>
                                <span className="text-[10px] font-mono text-slate-400 bg-slate-900 px-2 py-0.5 rounded-md border border-slate-800">
                                  {parsed.shortcode ? `ID: ${parsed.shortcode}` : "Vídeo Externo"}
                                </span>
                              </div>
                              <p className="text-[11px] font-mono text-slate-500 truncate" title={videoUrl}>
                                {videoUrl}
                              </p>
                            </div>

                            <div className="flex items-center gap-2 pt-1">
                              <a
                                href={parsed.canonicalUrl || videoUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="flex-1 py-1.5 px-2 bg-slate-900 hover:bg-slate-800 text-slate-300 hover:text-white border border-slate-700 rounded-lg text-[10px] font-bold flex items-center justify-center gap-1 transition-all"
                              >
                                <span>Testar no Instagram</span>
                                <ExternalLink className="w-3 h-3 opacity-70" />
                              </a>
                              <button
                                type="button"
                                onClick={() => handleRemoveInstagramVideo(vIdx)}
                                className="py-1.5 px-3 bg-rose-500/10 hover:bg-rose-500/20 text-rose-400 border border-rose-500/20 rounded-lg text-[10px] font-bold flex items-center gap-1 transition-all"
                              >
                                <Trash2 className="w-3 h-3" />
                                <span>Remover</span>
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}

          {/* ======================================================== */}
          {/* ABA 3: ENGENHARIA CNC & DIMENSÕES */}
          {/* ======================================================== */}
          {activeTab === "engineering" && collectionType === "models" && (
            <div className="space-y-4">
              {/* Material Estrutural */}
              <div className="p-4 bg-slate-950/80 rounded-2xl border border-indigo-500/30 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-white uppercase tracking-wider block">
                    Material Estrutural do Gabinete (CNC Router)
                  </span>
                  <span className="text-[10px] text-indigo-400 font-bold bg-indigo-500/10 px-2 py-0.5 rounded-md border border-indigo-500/20">
                    Sustentável & Leve
                  </span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="text-[11px] text-slate-400 block mb-1">
                      Material Base de Usinagem
                    </label>
                    <select
                      value={formData.material || "MaDeFibra (MDF) BP 15mm"}
                      onChange={(e) =>
                        setFormData({
                          ...formData,
                          material: e.target.value,
                          steelGauge: e.target.value,
                        })
                      }
                      className="w-full px-3 py-2 bg-slate-900 border border-slate-800 rounded-xl text-white text-xs font-semibold focus:border-indigo-500 focus:outline-none"
                    >
                      <option value="MaDeFibra (MDF) BP 15mm">MaDeFibra (MDF) BP 15mm (Padrão de Fábrica)</option>
                      <option value="MDF Ultra Hidrófugo 15mm">MDF Ultra Hidrófugo 15mm (Anti-umidade)</option>
                      <option value="Compensado Naval 15mm">Compensado Naval Calibrado 15mm</option>
                      <option value="Aço Carbono / Inox Especial">Aço Carbono / Inox Especial</option>
                    </select>
                  </div>
                  <div>
                    <label className="text-[11px] text-slate-400 block mb-1">
                      Peso Líquido do Totem (kg)
                    </label>
                    <input
                      type="number"
                      step="0.1"
                      value={formData.weightKg || 14.5}
                      onChange={(e) =>
                        setFormData({ ...formData, weightKg: Number(e.target.value) })
                      }
                      className="w-full px-3 py-2 bg-slate-900 border border-slate-800 rounded-xl text-white font-mono text-sm focus:border-indigo-500 focus:outline-none"
                    />
                  </div>
                </div>
              </div>

              {/* Cotas Milimétricas CNC */}
              <div className="p-4 bg-slate-950/80 rounded-2xl border border-slate-800 space-y-3">
                <span className="text-xs font-bold text-slate-300 uppercase tracking-wider block">
                  Cotas Milimétricas de Fabricação (Router CNC de Precisão)
                </span>

                <div className="grid grid-cols-3 gap-3">
                  <div>
                    <label className="text-[11px] text-slate-400 block mb-1">Altura (mm)</label>
                    <input
                      type="number"
                      value={formData.heightMm || 900}
                      onChange={(e) =>
                        setFormData({ ...formData, heightMm: Number(e.target.value) })
                      }
                      className="w-full px-3 py-2 bg-slate-900 border border-slate-800 rounded-xl text-white font-mono text-sm focus:border-indigo-500 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="text-[11px] text-slate-400 block mb-1">Largura (mm)</label>
                    <input
                      type="number"
                      value={formData.widthMm || 420}
                      onChange={(e) =>
                        setFormData({ ...formData, widthMm: Number(e.target.value) })
                      }
                      className="w-full px-3 py-2 bg-slate-900 border border-slate-800 rounded-xl text-white font-mono text-sm focus:border-indigo-500 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="text-[11px] text-slate-400 block mb-1">Profundidade (mm)</label>
                    <input
                      type="number"
                      value={formData.depthMm || 210}
                      onChange={(e) =>
                        setFormData({ ...formData, depthMm: Number(e.target.value) })
                      }
                      className="w-full px-3 py-2 bg-slate-900 border border-slate-800 rounded-xl text-white font-mono text-sm focus:border-indigo-500 focus:outline-none"
                    />
                  </div>
                </div>
              </div>

              {/* Embalagem & Logística para Frete */}
              <div className="p-4 bg-slate-950/80 rounded-2xl border border-slate-800 space-y-3">
                <div className="flex items-center gap-2">
                  <Package className="w-4 h-4 text-amber-400" />
                  <span className="text-xs font-bold text-slate-300 uppercase tracking-wider block">
                    Embalagem & Logística (Cálculo Autoritativo de Frete Correios / Transportadora)
                  </span>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  <div>
                    <label className="text-[10px] text-slate-400 block mb-1">Alt. Caixa (cm)</label>
                    <input
                      type="number"
                      value={formData.packageHeightCm || 90}
                      onChange={(e) =>
                        setFormData({ ...formData, packageHeightCm: Number(e.target.value) })
                      }
                      className="w-full px-3 py-2 bg-slate-900 border border-slate-800 rounded-xl text-white font-mono text-xs focus:border-indigo-500 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="text-[10px] text-slate-400 block mb-1">Larg. Caixa (cm)</label>
                    <input
                      type="number"
                      value={formData.packageWidthCm || 48}
                      onChange={(e) =>
                        setFormData({ ...formData, packageWidthCm: Number(e.target.value) })
                      }
                      className="w-full px-3 py-2 bg-slate-900 border border-slate-800 rounded-xl text-white font-mono text-xs focus:border-indigo-500 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="text-[10px] text-slate-400 block mb-1">Prof. Caixa (cm)</label>
                    <input
                      type="number"
                      value={formData.packageDepthCm || 25}
                      onChange={(e) =>
                        setFormData({ ...formData, packageDepthCm: Number(e.target.value) })
                      }
                      className="w-full px-3 py-2 bg-slate-900 border border-slate-800 rounded-xl text-white font-mono text-xs focus:border-indigo-500 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="text-[10px] text-slate-400 block mb-1">Peso Bruto (kg)</label>
                    <input
                      type="number"
                      step="0.1"
                      value={formData.packageGrossWeightKg || 16.0}
                      onChange={(e) =>
                        setFormData({ ...formData, packageGrossWeightKg: Number(e.target.value) })
                      }
                      className="w-full px-3 py-2 bg-slate-900 border border-amber-500/40 rounded-xl text-amber-300 font-mono text-xs focus:border-amber-400 focus:outline-none"
                    />
                  </div>
                </div>
              </div>

              {/* Compatibilidade de Periféricos & Furação */}
              <div className="p-4 bg-slate-950/80 rounded-2xl border border-slate-800 space-y-3">
                <span className="text-xs font-bold text-slate-300 uppercase tracking-wider block">
                  Compatibilidade de Periféricos & Furação VESA
                </span>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-bold text-slate-300 uppercase tracking-wider mb-1.5">
                      Telas Suportadas
                    </label>
                    <input
                      type="text"
                      value={formData.supportedScreenSizes || "15.6\" a 23.8\""}
                      onChange={(e) =>
                        setFormData({ ...formData, supportedScreenSizes: e.target.value })
                      }
                      placeholder="15.6 a 23.8"
                      className="w-full px-3.5 py-2.5 bg-slate-900 border border-slate-800 rounded-xl text-white text-xs focus:border-indigo-500 focus:outline-none"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-slate-300 uppercase tracking-wider mb-1.5">
                      Furação Padrão VESA
                    </label>
                    <input
                      type="text"
                      value={formData.vesa_pattern || "75x75 e 100x100"}
                      onChange={(e) =>
                        setFormData({ ...formData, vesa_pattern: e.target.value })
                      }
                      placeholder="75x75 e 100x100"
                      className="w-full px-3.5 py-2.5 bg-slate-900 border border-slate-800 rounded-xl text-white font-mono text-xs focus:border-indigo-500 focus:outline-none"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-slate-300 uppercase tracking-wider mb-1.5">
                      Gaveta de Impressora Térmica
                    </label>
                    <input
                      type="text"
                      value={formData.printerSlot || "80mm / 58mm com guilhotina"}
                      onChange={(e) =>
                        setFormData({ ...formData, printerSlot: e.target.value })
                      }
                      placeholder="80mm / 58mm"
                      className="w-full px-3.5 py-2.5 bg-slate-900 border border-slate-800 rounded-xl text-white text-xs focus:border-indigo-500 focus:outline-none"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-slate-300 uppercase tracking-wider mb-1.5">
                      Berço de Leitor 2D / QR Code
                    </label>
                    <input
                      type="text"
                      value={formData.readerSlot || "2D / QR Code / Boletos"}
                      onChange={(e) =>
                        setFormData({ ...formData, readerSlot: e.target.value })
                      }
                      placeholder="2D / QR Code"
                      className="w-full px-3.5 py-2.5 bg-slate-900 border border-slate-800 rounded-xl text-white text-xs focus:border-indigo-500 focus:outline-none"
                    />
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* ======================================================== */}
          {/* ABA 4: SUB-ITENS DO KIT DE MONTAGEM */}
          {/* ======================================================== */}
          {activeTab === "kitItems" && collectionType === "monitors" && (
            <div className="space-y-5">
              {/* Cabeçalho da Aba de Sub-Itens */}
              <div className="p-4 sm:p-5 bg-slate-950 rounded-2xl border border-indigo-500/30 shadow-sm space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="flex items-start sm:items-center gap-3 min-w-0">
                    <div className="w-11 h-11 rounded-2xl bg-gradient-to-tr from-indigo-600 to-cyan-500 flex items-center justify-center text-white shadow-md shadow-indigo-600/25 shrink-0">
                      <Boxes className="w-5 h-5" />
                    </div>
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <h3 className="text-sm sm:text-base font-black text-white tracking-tight">
                          Componentes e Sub-Itens do Kit de Montagem
                        </h3>
                        <span className="text-[10px] px-2 py-0.5 rounded-full bg-indigo-500/15 text-indigo-300 font-mono font-bold border border-indigo-500/30 whitespace-nowrap">
                          COMBO HARDWARE
                        </span>
                      </div>
                      <p className="text-xs text-slate-400 mt-0.5 leading-relaxed">
                        Adicione, pause, edite fotos, descrições e valores individuais de cada equipamento do kit.
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center self-start sm:self-center shrink-0">
                    <label className="min-h-[38px] flex items-center gap-2 px-3 py-1.5 rounded-xl bg-slate-900 border border-slate-700 cursor-pointer hover:border-indigo-500/50 transition-all text-xs font-bold text-white whitespace-nowrap select-none">
                      <input
                        type="checkbox"
                        checked={isKitEnabled}
                        onChange={(e) => {
                          const val = e.target.checked;
                          setIsKitEnabled(val);
                          if (val && kitSubItems.length === 0) {
                            setKitSubItems(ensureKitUid(DEFAULT_KIT_SUB_ITEMS));
                          }
                        }}
                        className="w-4 h-4 text-indigo-600 rounded bg-slate-950 border-slate-700 focus:ring-indigo-500 shrink-0"
                      />
                      <span>Modo Kit Ativo</span>
                    </label>
                  </div>
                </div>

                {/* Métricas e Botões de Ação */}
                <div className="pt-3.5 border-t border-slate-800 flex flex-col md:flex-row md:items-center justify-between gap-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <div className="px-3 py-1.5 rounded-xl bg-slate-900 border border-slate-800 flex items-center gap-1.5 text-xs whitespace-nowrap">
                      <Package className="w-3.5 h-3.5 text-indigo-400 shrink-0" />
                      <span className="text-slate-400">Total:</span>
                      <strong className="text-white font-mono">{kitSubItems.length} itens</strong>
                    </div>

                    <div className="px-3 py-1.5 rounded-xl bg-slate-900 border border-slate-800 flex items-center gap-1.5 text-xs whitespace-nowrap">
                      <PackageCheck className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
                      <span className="text-slate-400">Inclusos:</span>
                      <strong className="text-white font-mono">
                        {kitSubItems.filter((i) => i.selected !== false && !i.paused).length} ativos
                      </strong>
                    </div>

                    {kitSubItems.some((i) => i.paused) && (
                      <div className="px-3 py-1.5 rounded-xl bg-amber-500/15 border border-amber-500/35 flex items-center gap-1.5 text-xs whitespace-nowrap">
                        <span className="text-amber-300 font-bold">
                          Pausados: {kitSubItems.filter((i) => i.paused).length}
                        </span>
                      </div>
                    )}

                    <div className="px-3 py-1.5 rounded-xl bg-emerald-500/10 border border-emerald-500/30 flex items-center gap-1.5 text-xs whitespace-nowrap">
                      <DollarSign className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                      <span className="text-emerald-300">Valor Total do Kit:</span>
                      <strong className="text-emerald-400 font-extrabold text-sm font-mono">
                        {formatBRL(
                          kitSubItems
                            .filter((it) => it.selected !== false && !it.paused)
                            .reduce((acc, it) => acc + (it.priceCents || 0), 0)
                        )}
                      </strong>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 w-full md:w-auto shrink-0">
                    <button
                      type="button"
                      onClick={handleResetKitDefaults}
                      className="flex-1 md:flex-none min-h-[40px] px-3.5 py-2 bg-slate-900 hover:bg-slate-800 text-slate-300 hover:text-white border border-slate-700 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 transition-all whitespace-nowrap cursor-pointer active:scale-[0.98]"
                      title="Restaurar lista com os componentes padrão"
                    >
                      <RefreshCw className="w-3.5 h-3.5 shrink-0" />
                      <span>Restaurar Padrões</span>
                    </button>

                    <button
                      type="button"
                      onClick={handleAddKitItem}
                      className="flex-1 md:flex-none min-h-[40px] px-4 py-2 bg-gradient-to-r from-indigo-600 to-indigo-500 hover:from-indigo-500 hover:to-indigo-400 text-white rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 transition-all shadow-md shadow-indigo-600/25 active:scale-[0.98] whitespace-nowrap cursor-pointer"
                    >
                      <Plus className="w-4 h-4 shrink-0" />
                      <span>Adicionar Componente</span>
                    </button>
                  </div>
                </div>
              </div>

              {/* Lista dos Sub-Itens Cadastrados */}
              <div className="space-y-4">
                {kitSubItems.length === 0 ? (
                  <div className="py-12 border-2 border-dashed border-slate-800 rounded-2xl flex flex-col items-center justify-center text-center p-6 space-y-3 bg-slate-950">
                    <div className="w-14 h-14 rounded-2xl bg-indigo-500/10 border border-indigo-500/25 text-indigo-400 flex items-center justify-center shadow-sm">
                      <Boxes className="w-7 h-7" />
                    </div>
                    <div className="max-w-md">
                      <h4 className="text-sm font-bold text-white">Nenhum componente vinculado a este kit</h4>
                      <p className="text-xs text-slate-400 mt-1">
                        Você pode carregar automaticamente os componentes homologados da fábrica ou adicionar itens personalizados com foto e valor.
                      </p>
                    </div>
                    <div className="flex items-center gap-2 pt-2">
                      <button
                        type="button"
                        onClick={handleResetKitDefaults}
                        className="px-4 py-2 bg-indigo-600 hover:bg-indigo-500 text-white rounded-xl text-xs font-bold flex items-center gap-1.5 transition-all shadow-md shadow-indigo-600/25 cursor-pointer"
                      >
                        <RefreshCw className="w-3.5 h-3.5" />
                        <span>Carregar Componentes Padrão</span>
                      </button>
                      <button
                        type="button"
                        onClick={handleAddKitItem}
                        className="px-4 py-2 bg-slate-800 hover:bg-slate-700 text-slate-200 rounded-xl text-xs font-bold flex items-center gap-1.5 transition-all cursor-pointer"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        <span>Criar Item Vazio</span>
                      </button>
                    </div>
                  </div>
                ) : (
                  kitSubItems.map((subItem, sIdx) => (
                    <KitSubItemCard
                      key={subItem._uid}
                      subItem={subItem}
                      index={sIdx}
                      totalCount={kitSubItems.length}
                      onUpdate={handleUpdateKitItem}
                      onRemove={handleRemoveKitItem}
                      onMoveUp={handleMoveUpKitItem}
                      onMoveDown={handleMoveDownKitItem}
                      onDuplicate={handleDuplicateKitItem}
                    />
                  ))
                )}
              </div>

              {/* Box Informativo / Lembrete */}
              <div className="p-4 bg-indigo-500/10 border border-indigo-500/25 rounded-2xl flex items-start gap-3 text-xs text-indigo-300">
                <Sparkles className="w-4 h-4 text-indigo-400 shrink-0 mt-0.5" />
                <p className="leading-relaxed">
                  <strong>Integração em Tempo Real:</strong> Ao clicar em <em>Salvar no Appwrite</em>, toda esta estrutura de sub-itens é gravada no banco de dados e refletida imediatamente no configurador público do cliente (<code>/monte-seu-totem</code>), com suporte à seleção e exclusão dinâmica de cada componente.
                </p>
              </div>
            </div>
          )}
          </div>

          {/* Rodapé Fixo de Ações */}
          <div className="shrink-0 px-5 sm:px-6 py-3.5 border-t border-slate-800 bg-slate-950 flex flex-col sm:flex-row items-center justify-between gap-3">
            <div>
              {isEditing && onDelete && (
                <div>
                  {confirmDelete ? (
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={handleDelete}
                        disabled={isDeleting}
                        className="min-h-[38px] px-3 py-1.5 bg-rose-600 hover:bg-rose-500 text-white rounded-xl text-xs font-bold transition-all cursor-pointer"
                      >
                        {isDeleting ? "Excluindo..." : "Confirmar Exclusão"}
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDelete(false)}
                        className="min-h-[38px] px-3 py-1.5 bg-slate-800 hover:bg-slate-700 text-slate-300 rounded-xl text-xs font-bold cursor-pointer"
                      >
                        Cancelar
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmDelete(true)}
                      className="min-h-[38px] px-3 py-1.5 bg-rose-500/10 hover:bg-rose-500/20 text-rose-400 border border-rose-500/30 rounded-xl text-xs font-bold flex items-center gap-1.5 transition-all cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>Excluir Item</span>
                    </button>
                  )}
                </div>
              )}
            </div>

            <div className="flex items-center gap-2 w-full sm:w-auto">
              <button
                type="button"
                onClick={onClose}
                className="flex-1 sm:flex-none min-h-[40px] px-4 py-2 bg-slate-800 hover:bg-slate-700 text-slate-300 rounded-xl text-xs font-bold transition-all cursor-pointer active:scale-[0.98]"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={isSaving}
                className="flex-1 sm:flex-none min-h-[40px] px-6 py-2 bg-gradient-to-r from-indigo-600 to-indigo-500 hover:from-indigo-500 hover:to-indigo-400 text-white rounded-xl text-xs font-bold flex items-center justify-center gap-2 transition-all shadow-md shadow-indigo-600/25 disabled:opacity-50 cursor-pointer active:scale-[0.98]"
              >
                {isSaving ? (
                  <>
                    <RefreshCw className="w-4 h-4 animate-spin" />
                    <span>Salvando...</span>
                  </>
                ) : (
                  <>
                    <Save className="w-4 h-4" />
                    <span>Salvar no Appwrite</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}
