"use client";

import React, { useEffect, useMemo, useState } from "react";
import { KitSubItem } from "@/types/catalog";
import { Modal, Button } from "@/components/ui";
import {
  formatBRL,
  simulateMercadoPagoCardBreakdown,
} from "@/modules/pricing/pricingEngine";
import {
  Check,
  PackageCheck,
  PauseCircle,
  SlidersHorizontal,
  Tv,
  Printer,
  QrCode,
  Zap,
  ShieldCheck,
  AlertTriangle,
} from "lucide-react";

interface CustomUpsellModalProps {
  isOpen: boolean;
  onClose: () => void;
  cabinetName: string;
  cabinetBasePixCents: number;
  availableItems: KitSubItem[];
  initialSelectedIds?: string[];
  cutoutMonitorName?: string | null;
  cutoutPrinterName?: string | null;
  cutoutReaderName?: string | null;
  onConfirm: (selectedItemIds: string[]) => void;
}

const SINGLE_SLOT_CATEGORIES = new Set(["monitor", "pc", "printer", "reader"]);

export const CustomUpsellModal: React.FC<CustomUpsellModalProps> = ({
  isOpen,
  onClose,
  cabinetName,
  cabinetBasePixCents,
  availableItems,
  initialSelectedIds = [],
  cutoutMonitorName,
  cutoutPrinterName,
  cutoutReaderName,
  onConfirm,
}) => {
  // Regra estrita: apenas itens com valor > R$ 0,00 podem existir no fluxo personalizado
  const paidItems = useMemo(
    () =>
      (availableItems || []).filter(
        (item) => Math.round(Number(item.priceCents) || 0) > 0
      ),
    [availableItems]
  );

  const [selectedIds, setSelectedIds] = useState<string[]>([]);

  useEffect(() => {
    if (!isOpen) return;
    const validSet = new Set(
      paidItems.filter((i) => !i.paused && i.priceCents > 0).map((i) => i.id)
    );
    const cleaned = (initialSelectedIds || []).filter((id) => validSet.has(id));
    setSelectedIds(cleaned);
  }, [isOpen, initialSelectedIds, paidItems]);

  const groups = useMemo(() => {
    const monitors = paidItems.filter(
      (i) => i.category === "monitor" || i.category === "pc"
    );
    const printers = paidItems.filter((i) => i.category === "printer");
    const readers = paidItems.filter((i) => i.category === "reader");
    const accessories = paidItems.filter(
      (i) =>
        i.category !== "monitor" &&
        i.category !== "pc" &&
        i.category !== "printer" &&
        i.category !== "reader"
    );
    return [
      {
        key: "monitors",
        title: "Monitores / PCs All-in-One Touch",
        subtitle: "Escolha no máximo 1 modelo para receber junto com o gabinete",
        icon: Tv,
        items: monitors,
        singleSlot: true,
      },
      {
        key: "printers",
        title: "Impressoras Térmicas 80mm",
        subtitle: "Opcional • compatível com recorte CNC",
        icon: Printer,
        items: printers,
        singleSlot: true,
      },
      {
        key: "readers",
        title: "Leitores Ópticos 2D / QR Code",
        subtitle: "Opcional • janela frontal homologada",
        icon: QrCode,
        items: readers,
        singleSlot: true,
      },
      {
        key: "accessories",
        title: "Acessórios Elétricos & Montagem",
        subtitle: "Marque apenas os acessórios pagos que deseja incluir",
        icon: Zap,
        items: accessories,
        singleSlot: false,
      },
    ].filter((g) => g.items.length > 0);
  }, [paidItems]);

  const handleToggleItem = (item: KitSubItem) => {
    if (item.paused || item.priceCents <= 0) return;

    setSelectedIds((prev) => {
      const exists = prev.includes(item.id);
      if (exists) {
        return prev.filter((id) => id !== item.id);
      }

      const normCat = item.category === "pc" ? "monitor" : item.category;
      if (SINGLE_SLOT_CATEGORIES.has(item.category)) {
        // Remove qualquer outro item selecionado da mesma categoria física
        const sameCategoryIds = new Set(
          paidItems
            .filter((x) => {
              const xCat = x.category === "pc" ? "monitor" : x.category;
              return xCat === normCat;
            })
            .map((x) => x.id)
        );
        return [...prev.filter((id) => !sameCategoryIds.has(id)), item.id];
      }

      return [...prev, item.id];
    });
  };

  const selectedItems = useMemo(() => {
    const idSet = new Set(selectedIds);
    return paidItems.filter(
      (i) => idSet.has(i.id) && !i.paused && (i.priceCents || 0) > 0
    );
  }, [paidItems, selectedIds]);

  const selectedTotalCents = useMemo(
    () =>
      selectedItems.reduce((acc, item) => acc + Math.max(0, item.priceCents || 0), 0),
    [selectedItems]
  );

  const hasMonitorSelected = selectedItems.some(
    (i) => i.category === "monitor" || i.category === "pc"
  );
  const hasPrinterSelected = selectedItems.some((i) => i.category === "printer");
  const hasReaderSelected = selectedItems.some((i) => i.category === "reader");

  const activeAccessories = useMemo(
    () =>
      paidItems.filter(
        (i) =>
          !i.paused &&
          i.priceCents > 0 &&
          i.category !== "monitor" &&
          i.category !== "pc" &&
          i.category !== "printer" &&
          i.category !== "reader"
      ),
    [paidItems]
  );

  const allAccessoriesChecked =
    activeAccessories.length > 0 &&
    activeAccessories.every((acc) => selectedIds.includes(acc.id));

  const handleToggleAllAccessories = () => {
    const accIds = activeAccessories.map((a) => a.id);
    if (allAccessoriesChecked) {
      setSelectedIds((prev) => prev.filter((id) => !accIds.includes(id)));
    } else {
      setSelectedIds((prev) => Array.from(new Set([...prev, ...accIds])));
    }
  };

  const canConfirm = selectedItems.length > 0 && selectedTotalCents > 0;
  const finalPixTotalCents = cabinetBasePixCents + selectedTotalCents;
  const cardSim = simulateMercadoPagoCardBreakdown(finalPixTotalCents);

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      className="max-w-3xl"
      title="Personalizar Itens Avulsos do Pedido"
      description="Selecione apenas os equipamentos ou acessórios com valor real que deseja receber junto com seu gabinete."
    >
      <div className="space-y-4">
        {/* Garantia de cobrança > 0 e preservação de furação */}
        <div className="p-3 rounded-xl bg-indigo-50/90 dark:bg-indigo-950/35 border border-indigo-200 dark:border-indigo-800/70 flex items-start gap-2.5 text-xs text-indigo-950 dark:text-indigo-200">
          <SlidersHorizontal className="w-4 h-4 text-indigo-600 dark:text-indigo-400 shrink-0 mt-0.5" />
          <div className="space-y-0.5 leading-snug">
            <strong className="block text-[11px] uppercase tracking-wider text-indigo-700 dark:text-indigo-300">
              Opção Personalizada • Somente Itens Pagos (Sem itens R$ 0,00)
            </strong>
            <p className="text-[11px] text-slate-700 dark:text-slate-300">
              Itens gratuitos de embalagem ou equipamentos sem estoque pausados ficam bloqueados. O que você já informou para{" "}
              <strong>recorte CNC grátis no gabinete</strong> continua preservado automaticamente caso não compre o periférico correspondente.
            </p>
          </div>
        </div>

        {/* Lista Agrupada de Itens Pagos */}
        <div className="space-y-4 max-h-[46vh] overflow-y-auto pr-1">
          {groups.length === 0 ? (
            <div className="p-5 rounded-2xl border border-dashed border-black/15 dark:border-slate-700 text-center text-xs text-slate-500">
              Nenhum equipamento ou acessório avulso pago disponível no catálogo neste momento.
            </div>
          ) : (
            groups.map((group) => {
              const GroupIcon = group.icon;
              return (
                <div key={group.key} className="space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2 px-1">
                    <div className="flex items-center gap-2">
                      <GroupIcon className="w-4 h-4 text-[#0071e3] dark:text-cyan-400 shrink-0" />
                      <div>
                        <h4 className="text-xs font-black text-[#1d1d1f] dark:text-white leading-none">
                          {group.title}
                        </h4>
                        <span className="text-[10px] text-slate-500 dark:text-slate-400">
                          {group.subtitle}
                        </span>
                      </div>
                    </div>

                    {group.key === "accessories" && activeAccessories.length > 1 && (
                      <button
                        type="button"
                        onClick={handleToggleAllAccessories}
                        className="px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-[10px] font-bold text-[#0071e3] dark:text-cyan-300 transition-colors cursor-pointer"
                      >
                        {allAccessoriesChecked
                          ? "Desmarcar acessórios"
                          : `Selecionar todos (${activeAccessories.length})`}
                      </button>
                    )}
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {group.items.map((item) => {
                      const isPaused = Boolean(item.paused);
                      const isChecked = !isPaused && selectedIds.includes(item.id);
                      return (
                        <button
                          key={item.id}
                          type="button"
                          disabled={isPaused}
                          onClick={() => handleToggleItem(item)}
                          aria-pressed={isChecked}
                          className={`text-left p-2.5 sm:p-3 rounded-xl border transition-all flex items-center justify-between gap-2.5 min-h-[60px] ${
                            isPaused
                              ? "border-amber-300/70 dark:border-amber-800/60 bg-amber-50/40 dark:bg-amber-950/20 opacity-70 cursor-not-allowed"
                              : isChecked
                              ? "border-[#0071e3] bg-blue-50/75 dark:bg-indigo-950/40 ring-2 ring-[#0071e3]/20 shadow-xs cursor-pointer active:scale-[0.985]"
                              : "border-black/10 dark:border-slate-800 bg-white dark:bg-slate-950 hover:border-[#0071e3]/50 cursor-pointer active:scale-[0.985]"
                          }`}
                        >
                          <div className="flex items-center gap-2.5 min-w-0">
                            {item.image && item.image !== ".webp" ? (
                              <div className="w-10 h-10 rounded-lg border border-black/10 dark:border-slate-700 bg-white p-1 shrink-0 flex items-center justify-center overflow-hidden">
                                <img
                                  src={item.image}
                                  alt={item.name}
                                  className={`w-full h-full object-contain ${
                                    isPaused ? "grayscale opacity-60" : ""
                                  }`}
                                  loading="lazy"
                                />
                              </div>
                            ) : (
                              <div className="w-10 h-10 rounded-lg border border-black/10 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 flex items-center justify-center shrink-0">
                                <GroupIcon className="w-4 h-4 text-slate-400" />
                              </div>
                            )}

                            <div className="min-w-0">
                              <p className="text-xs font-bold text-[#1d1d1f] dark:text-white leading-tight line-clamp-2">
                                {item.name}
                              </p>
                              {isPaused ? (
                                <span className="inline-flex items-center gap-1 mt-0.5 text-[10px] font-bold text-amber-800 dark:text-amber-300">
                                  <PauseCircle className="w-3 h-3 shrink-0" />
                                  {item.pausedReason || "Pausado / Sem estoque"}
                                </span>
                              ) : (
                                <span className="block text-[10px] font-black text-emerald-600 dark:text-emerald-400 mt-0.5">
                                  + {formatBRL(item.priceCents)}
                                </span>
                              )}
                            </div>
                          </div>

                          <div
                            className={`w-5 h-5 rounded-md border flex items-center justify-center shrink-0 transition-colors ${
                              isPaused
                                ? "border-amber-400/60 bg-amber-100 dark:bg-amber-950/60 text-amber-700"
                                : isChecked
                                ? "border-[#0071e3] bg-[#0071e3] text-white"
                                : "border-black/20 dark:border-slate-700 bg-black/5 dark:bg-slate-800"
                            }`}
                          >
                            {isPaused ? (
                              <PauseCircle className="w-3 h-3" />
                            ) : (
                              isChecked && <Check className="w-3.5 h-3.5 stroke-[3]" />
                            )}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>
              );
            })
          )}
        </div>

        {/* Status dos recortes CNC mantidos para itens do cliente */}
        {(cutoutMonitorName || cutoutPrinterName || cutoutReaderName) && (
          <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-950/70 border border-black/10 dark:border-slate-800 text-[11px] space-y-1">
            <div className="font-bold text-slate-600 dark:text-slate-300 flex items-center gap-1.5">
              <ShieldCheck className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
              <span>Recortes CNC mantidos no seu {cabinetName}:</span>
            </div>
            <div className="flex flex-wrap gap-1.5 text-[10px]">
              {!hasMonitorSelected && cutoutMonitorName && (
                <span className="px-2 py-0.5 rounded-md bg-white dark:bg-slate-900 border border-black/10 dark:border-slate-800 text-slate-700 dark:text-slate-300">
                  Tela (cliente): <strong>{cutoutMonitorName}</strong> (Grátis)
                </span>
              )}
              {!hasPrinterSelected && cutoutPrinterName && (
                <span className="px-2 py-0.5 rounded-md bg-white dark:bg-slate-900 border border-black/10 dark:border-slate-800 text-slate-700 dark:text-slate-300">
                  Impressora (cliente): <strong>{cutoutPrinterName}</strong> (Grátis)
                </span>
              )}
              {!hasReaderSelected && cutoutReaderName && (
                <span className="px-2 py-0.5 rounded-md bg-white dark:bg-slate-900 border border-black/10 dark:border-slate-800 text-slate-700 dark:text-slate-300">
                  Leitor (cliente): <strong>{cutoutReaderName}</strong> (Grátis)
                </span>
              )}
            </div>
          </div>
        )}

        {/* Resumo Financeiro Dinâmico */}
        <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-950 border border-black/10 dark:border-slate-800 space-y-1.5 text-xs">
          {!canConfirm ? (
            <div className="flex items-center gap-2 text-amber-700 dark:text-amber-300 font-semibold">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              <span>
                Marque pelo menos 1 item pago acima (valor maior que R$ 0,00) para incluir ao pedido.
              </span>
            </div>
          ) : (
            <>
              <div className="flex items-center justify-between text-slate-600 dark:text-slate-400">
                <span>Gabinete ({cabinetName}):</span>
                <strong className="text-[#1d1d1f] dark:text-white">
                  {formatBRL(cabinetBasePixCents)} no PIX
                </strong>
              </div>
              <div className="flex items-center justify-between text-[#0071e3] dark:text-cyan-400">
                <span>
                  + Itens personalizados ({selectedItems.length}{" "}
                  {selectedItems.length === 1 ? "item" : "itens"}):
                </span>
                <strong>+ {formatBRL(selectedTotalCents)}</strong>
              </div>
              <div className="pt-1.5 border-t border-black/10 dark:border-slate-800 flex items-center justify-between gap-2">
                <span className="font-extrabold text-[#1d1d1f] dark:text-white">
                  Novo Total do Pedido:
                </span>
                <div className="text-right">
                  <span className="text-base sm:text-lg font-black text-emerald-600 dark:text-emerald-400">
                    {formatBRL(finalPixTotalCents)} no PIX
                  </span>
                  <span className="block text-[10px] text-slate-500">
                    Cartão: 1x {formatBRL(cardSim.safeCardChargeCents)} · até 10x de ~
                    {formatBRL(cardSim.buyer10xInstallmentCents)}
                  </span>
                </div>
              </div>
            </>
          )}
        </div>

        {/* Rodapé */}
        <div className="pt-1 flex flex-col-reverse sm:flex-row items-stretch sm:items-center justify-end gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={onClose}
            className="text-xs font-semibold min-h-[44px]"
          >
            Cancelar
          </Button>
          <Button
            variant="primary"
            size="md"
            disabled={!canConfirm}
            onClick={() => {
              if (!canConfirm) return;
              onConfirm(selectedItems.map((i) => i.id));
              onClose();
            }}
            className="text-xs sm:text-sm font-bold min-h-[46px] shadow-lg shadow-blue-500/25 disabled:opacity-50"
          >
            <PackageCheck className="w-4 h-4 mr-1.5 shrink-0" />
            {canConfirm
              ? `Incluir ${selectedItems.length} ${
                  selectedItems.length === 1 ? "Item" : "Itens"
                } (+ ${formatBRL(selectedTotalCents)})`
              : "Selecione ao menos 1 item pago"}
          </Button>
        </div>
      </div>
    </Modal>
  );
};
