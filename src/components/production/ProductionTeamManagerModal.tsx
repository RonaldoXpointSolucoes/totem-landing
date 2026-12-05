"use client";

import React, { useMemo, useState } from "react";
import {
  Check,
  Clock,
  PauseCircle,
  PlayCircle,
  Plus,
  Save,
  Trash2,
  UserCheck,
  UserPlus,
  Users,
  X,
} from "lucide-react";
import { ProductionStageColumnDef } from "@/lib/production/productionStages";
import {
  ProductionTeamMember,
  TEAM_AVATAR_PALETTES,
  TeamAvatarColorId,
  buildTeamMemberFromInput,
} from "@/lib/production/productionTeam";
import { SanitizedProductionOrder } from "@/lib/production/sanitizeOrderForProduction";
import { TeamMemberProductivityStat } from "@/lib/production/productionForecasting";

export interface ProductionTeamManagerModalProps {
  teamMembers: ProductionTeamMember[];
  memberStats?: TeamMemberProductivityStat[];
  columns: ProductionStageColumnDef[];
  orders?: SanitizedProductionOrder[];
  onClose: () => void;
  onSaveTeamMembers: (nextMembers: ProductionTeamMember[]) => Promise<void>;
}

const SUGGESTED_ROLES = [
  "Operador Router CNC",
  "Marceneiro / Acabamento",
  "Projeto / Gabarito CAM",
  "Elétrica & Kit Periféricos",
  "Embalagem & Expedição",
  "Engenharia / Supervisor",
];

export function ProductionTeamManagerModal({
  teamMembers,
  memberStats = [],
  columns,
  onClose,
  onSaveTeamMembers,
}: ProductionTeamManagerModalProps) {
  const [draft, setDraft] = useState<ProductionTeamMember[]>(() =>
    teamMembers.map((m) => ({ ...m }))
  );

  // Novo membro
  const [newName, setNewName] = useState("");
  const [newRole, setNewRole] = useState("Operador Router CNC");
  const [newColor, setNewColor] = useState<TeamAvatarColorId>("cyan");
  const [newDailyHours, setNewDailyHours] = useState<number>(8);
  const [newEfficiencyPct, setNewEfficiencyPct] = useState<number>(100);
  const [newStages, setNewStages] = useState<string[]>(["in_production"]);

  const [isSaving, setIsSaving] = useState(false);
  const [feedback, setFeedback] = useState<{ type: "ok" | "err"; text: string } | null>(null);

  const statByMemberId = useMemo(() => {
    const map = new Map<string, TeamMemberProductivityStat>();
    memberStats.forEach((ms) => map.set(ms.member.id, ms));
    return map;
  }, [memberStats]);

  const handleCreateMember = () => {
    const clean = newName.trim();
    if (!clean) {
      setFeedback({ type: "err", text: "Informe o nome do membro para cadastrar." });
      return;
    }

    const built = buildTeamMemberFromInput({
      name: clean,
      role: newRole,
      avatarColor: newColor,
      dailyHours: newDailyHours,
      efficiencyFactor: Math.max(0.5, Math.min(2.0, newEfficiencyPct / 100)),
      defaultStages: newStages,
      active: true,
    });

    let uniqueId = built.id;
    let suffix = 2;
    while (draft.some((m) => m.id === uniqueId)) {
      uniqueId = `${built.id.slice(0, 26)}_${suffix++}`;
    }

    setDraft((prev) => [...prev, { ...built, id: uniqueId }]);
    setNewName("");
    setFeedback({
      type: "ok",
      text: `Membro "${built.name}" adicionado à lista. Clique em Salvar Equipe para confirmar.`,
    });
  };

  const handleUpdateMember = (idx: number, patch: Partial<ProductionTeamMember>) => {
    setDraft((prev) => {
      const next = [...prev];
      const merged = buildTeamMemberFromInput({
        ...next[idx],
        ...patch,
        id: next[idx].id,
        createdAt: next[idx].createdAt,
        name: String(patch.name ?? next[idx].name),
      });
      next[idx] = merged;
      return next;
    });
  };

  const handleToggleStageForMember = (idx: number, stageKey: string) => {
    const current = draft[idx]?.defaultStages || [];
    const nextStages = current.includes(stageKey)
      ? current.filter((s) => s !== stageKey)
      : [...current, stageKey];
    handleUpdateMember(idx, { defaultStages: nextStages });
  };

  const handleDeleteMember = (idx: number) => {
    const removed = draft[idx];
    setDraft((prev) => prev.filter((_, i) => i !== idx));
    setFeedback({
      type: "ok",
      text: `"${removed.name}" removido da fila de rascunho. Salve para aplicar.`,
    });
  };

  const handleSave = async () => {
    setIsSaving(true);
    setFeedback(null);
    try {
      await onSaveTeamMembers(draft);
      setFeedback({
        type: "ok",
        text: "✅ Equipe de produção salva! Agora já é possível vincular os membros aos cartões.",
      });
    } catch (err: any) {
      setFeedback({ type: "err", text: err?.message || "Erro ao salvar equipe." });
    } finally {
      setIsSaving(false);
    }
  };

  const activeTotalHours = draft
    .filter((m) => m.active)
    .reduce((acc, m) => acc + (m.dailyHours || 8), 0);

  return (
    <div
      className="fixed inset-0 z-[85] bg-black/80 backdrop-blur-md flex items-end sm:items-center justify-center p-0 sm:p-4 overflow-y-auto"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full sm:max-w-5xl bg-slate-900 border-t-2 sm:border-2 border-cyan-500/40 rounded-t-[28px] sm:rounded-3xl max-h-[92dvh] flex flex-col overflow-hidden shadow-2xl"
      >
        {/* Header */}
        <div className="px-4 sm:px-6 py-4 border-b border-slate-800 bg-slate-950 flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-cyan-500/20 border border-cyan-400/45 flex items-center justify-center text-cyan-300 shrink-0">
              <Users className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h2 className="text-base sm:text-lg font-black text-white truncate">
                Equipe da Produção & Capacidade do Time
              </h2>
              <p className="text-[11px] text-slate-400 truncate">
                {draft.filter((m) => m.active).length} membro(s) ativo(s) • Capacidade nominal:{" "}
                {activeTotalHours}h úteis/dia
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="w-10 h-10 rounded-xl bg-slate-800 hover:bg-rose-500/20 text-slate-300 hover:text-rose-300 flex items-center justify-center cursor-pointer shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-5 text-xs">
          {feedback && (
            <div
              className={`px-3.5 py-2.5 rounded-xl font-bold border ${
                feedback.type === "ok"
                  ? "bg-emerald-500/15 text-emerald-300 border-emerald-500/40"
                  : "bg-rose-500/15 text-rose-300 border-rose-500/40"
              }`}
            >
              {feedback.text}
            </div>
          )}

          {/* Formulário Novo Membro */}
          <div className="p-4 rounded-2xl bg-slate-950 border border-emerald-500/35 space-y-3">
            <div className="font-black text-emerald-300 uppercase text-[11px] flex items-center gap-1.5">
              <UserPlus className="w-4 h-4" />
              <span>Cadastrar Novo Membro do Time</span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5">
              <div className="lg:col-span-2">
                <label className="block text-[10px] font-bold text-slate-400 mb-1">
                  Nome / Apelido na Bancada
                </label>
                <input
                  type="text"
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      handleCreateMember();
                    }
                  }}
                  placeholder="Ex: Carlos (CNC) ou Lucas..."
                  className="w-full min-h-[38px] px-3 py-1.5 rounded-xl bg-slate-900 border border-slate-700 text-white font-bold"
                />
              </div>

              <div>
                <label className="block text-[10px] font-bold text-slate-400 mb-1">
                  Função Principal
                </label>
                <input
                  list="team-roles-suggestions"
                  value={newRole}
                  onChange={(e) => setNewRole(e.target.value)}
                  className="w-full min-h-[38px] px-2.5 py-1.5 rounded-xl bg-slate-900 border border-slate-700 text-white"
                />
                <datalist id="team-roles-suggestions">
                  {SUGGESTED_ROLES.map((r) => (
                    <option key={r} value={r} />
                  ))}
                </datalist>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-[10px] font-bold text-slate-400 mb-1">
                    Horas/Dia
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={16}
                    step={0.5}
                    value={newDailyHours}
                    onChange={(e) => setNewDailyHours(Math.max(1, Number(e.target.value) || 8))}
                    className="w-full min-h-[38px] px-2.5 py-1.5 rounded-xl bg-slate-900 border border-slate-700 text-white font-mono text-center"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-bold text-slate-400 mb-1">
                    Ritmo (%)
                  </label>
                  <input
                    type="number"
                    min={50}
                    max={200}
                    step={5}
                    value={newEfficiencyPct}
                    onChange={(e) =>
                      setNewEfficiencyPct(Math.max(50, Math.min(200, Number(e.target.value) || 100)))
                    }
                    className="w-full min-h-[38px] px-2.5 py-1.5 rounded-xl bg-slate-900 border border-slate-700 text-white font-mono text-center"
                    title="100% = padrão da oficina; >100% = especialista sênior"
                  />
                </div>
              </div>

              <div>
                <label className="block text-[10px] font-bold text-slate-400 mb-1">
                  Cor do Crachá
                </label>
                <select
                  value={newColor}
                  onChange={(e) => setNewColor(e.target.value as TeamAvatarColorId)}
                  className="w-full min-h-[38px] px-2.5 py-1.5 rounded-xl bg-slate-900 border border-slate-700 text-white font-bold"
                >
                  {TEAM_AVATAR_PALETTES.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-[10px] font-black uppercase text-slate-400 mr-1">
                  Listas de Atuação:
                </span>
                {columns
                  .filter((c) => c.key !== "dispatched")
                  .map((col) => {
                    const checked = newStages.includes(col.key);
                    return (
                      <button
                        key={col.key}
                        type="button"
                        onClick={() =>
                          setNewStages((prev) =>
                            checked ? prev.filter((s) => s !== col.key) : [...prev, col.key]
                          )
                        }
                        className={`px-2 py-1 rounded-lg text-[10px] font-bold border cursor-pointer transition-all ${
                          checked
                            ? "bg-cyan-600/30 text-cyan-200 border-cyan-400/60"
                            : "bg-slate-900 text-slate-400 border-slate-800 hover:text-white"
                        }`}
                      >
                        {checked && "✓ "}
                        {col.shortTitle}
                      </button>
                    );
                  })}
              </div>

              <button
                type="button"
                onClick={handleCreateMember}
                className="min-h-[38px] px-4 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-black inline-flex items-center gap-1.5 cursor-pointer shrink-0"
              >
                <Plus className="w-4 h-4" />
                <span>Adicionar Membro</span>
              </button>
            </div>
          </div>

          {/* Lista de Membros Cadastrados */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-black uppercase text-slate-400">
                Membros Cadastrados ({draft.length})
              </span>
              <span className="text-[10px] text-slate-500">
                Edite horas úteis, fator de produtividade e áreas de atuação para calibrar as previsões P50/P80.
              </span>
            </div>

            {draft.length === 0 ? (
              <div className="p-8 rounded-2xl border-2 border-dashed border-slate-800 text-center text-slate-400 space-y-1">
                <p className="font-bold text-sm text-slate-300">
                  Nenhum membro cadastrado na equipe ainda.
                </p>
                <p className="text-xs">
                  Cadastre seus operadores acima para vinculá-los aos cards, iniciar cronômetros individuais e desbloquear a matriz de produtividade do time.
                </p>
              </div>
            ) : (
              draft.map((member, idx) => {
                const stat = statByMemberId.get(member.id);
                const effPct = Math.round((member.efficiencyFactor || 1) * 100);
                return (
                  <div
                    key={member.id}
                    className={`p-3.5 rounded-2xl border transition-all space-y-2.5 ${
                      member.active
                        ? "bg-slate-950 border-slate-800"
                        : "bg-slate-950/40 border-slate-800/50 opacity-65"
                    }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <div
                          className="w-9 h-9 rounded-xl font-black text-xs text-slate-950 flex items-center justify-center shrink-0 shadow"
                          style={{ backgroundColor: member.accentHex }}
                        >
                          {member.shortName}
                        </div>
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span className="font-black text-white text-sm">{member.name}</span>
                            <span className="px-2 py-0.5 rounded-md bg-slate-900 border border-slate-700 text-[10px] font-bold text-slate-300">
                              {member.role}
                            </span>
                            {!member.active && (
                              <span className="px-2 py-0.5 rounded-md bg-slate-800 text-slate-400 text-[9px] font-black uppercase">
                                Inativo
                              </span>
                            )}
                          </div>
                          {stat && (
                            <div className="flex items-center gap-2 text-[10px] text-slate-400 mt-0.5 flex-wrap">
                              <span className="inline-flex items-center gap-1 text-cyan-300 font-bold">
                                <UserCheck className="w-3 h-3" />
                                {stat.activeOrdersCount} card(s) • {stat.activeUnitsCount} un.
                              </span>
                              <span className="inline-flex items-center gap-1 text-emerald-300 font-mono">
                                <Clock className="w-3 h-3" />
                                {stat.loggedHoursTotal}h apontadas
                              </span>
                            </div>
                          )}
                        </div>
                      </div>

                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => handleUpdateMember(idx, { active: !member.active })}
                          className={`min-h-[32px] px-2.5 py-1 rounded-xl text-[10px] font-black border inline-flex items-center gap-1 cursor-pointer ${
                            member.active
                              ? "bg-emerald-500/15 text-emerald-300 border-emerald-500/40"
                              : "bg-slate-900 text-slate-400 border-slate-700"
                          }`}
                          title={member.active ? "Pausar membro (afastamento/férias)" : "Reativar membro"}
                        >
                          {member.active ? (
                            <>
                              <PlayCircle className="w-3.5 h-3.5" />
                              <span>Ativo</span>
                            </>
                          ) : (
                            <>
                              <PauseCircle className="w-3.5 h-3.5" />
                              <span>Pausado</span>
                            </>
                          )}
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteMember(idx)}
                          className="p-2 rounded-xl bg-slate-900 hover:bg-rose-600/20 text-slate-400 hover:text-rose-300 cursor-pointer"
                          title="Excluir membro"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>

                    <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
                      <div>
                        <label className="block text-[9px] font-bold uppercase text-slate-500 mb-0.5">
                          Nome
                        </label>
                        <input
                          type="text"
                          value={member.name}
                          onChange={(e) => handleUpdateMember(idx, { name: e.target.value })}
                          className="w-full min-h-[34px] px-2.5 py-1 rounded-xl bg-slate-900 border border-slate-700 text-white font-bold"
                        />
                      </div>
                      <div>
                        <label className="block text-[9px] font-bold uppercase text-slate-500 mb-0.5">
                          Sigla
                        </label>
                        <input
                          type="text"
                          maxLength={4}
                          value={member.shortName}
                          onChange={(e) =>
                            handleUpdateMember(idx, { shortName: e.target.value.toUpperCase() })
                          }
                          className="w-full min-h-[34px] px-2.5 py-1 rounded-xl bg-slate-900 border border-slate-700 text-white font-mono font-black uppercase text-center"
                        />
                      </div>
                      <div>
                        <label className="block text-[9px] font-bold uppercase text-slate-500 mb-0.5">
                          Função
                        </label>
                        <input
                          type="text"
                          value={member.role}
                          onChange={(e) => handleUpdateMember(idx, { role: e.target.value })}
                          className="w-full min-h-[34px] px-2.5 py-1 rounded-xl bg-slate-900 border border-slate-700 text-white"
                        />
                      </div>
                      <div>
                        <label className="block text-[9px] font-bold uppercase text-slate-500 mb-0.5">
                          Horas/Dia
                        </label>
                        <input
                          type="number"
                          min={1}
                          max={16}
                          step={0.5}
                          value={member.dailyHours}
                          onChange={(e) =>
                            handleUpdateMember(idx, {
                              dailyHours: Math.max(1, Number(e.target.value) || 8),
                            })
                          }
                          className="w-full min-h-[34px] px-2.5 py-1 rounded-xl bg-slate-900 border border-slate-700 text-white font-mono text-center"
                        />
                      </div>
                      <div>
                        <label className="block text-[9px] font-bold uppercase text-slate-500 mb-0.5">
                          Ritmo ({effPct}%)
                        </label>
                        <input
                          type="number"
                          min={50}
                          max={200}
                          step={5}
                          value={effPct}
                          onChange={(e) =>
                            handleUpdateMember(idx, {
                              efficiencyFactor:
                                Math.max(50, Math.min(200, Number(e.target.value) || 100)) / 100,
                            })
                          }
                          className="w-full min-h-[34px] px-2.5 py-1 rounded-xl bg-slate-900 border border-slate-700 text-white font-mono text-center"
                        />
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                      <div className="flex flex-wrap items-center gap-1">
                        {columns
                          .filter((c) => c.key !== "dispatched")
                          .map((col) => {
                            const has = (member.defaultStages || []).includes(col.key);
                            return (
                              <button
                                key={col.key}
                                type="button"
                                onClick={() => handleToggleStageForMember(idx, col.key)}
                                className={`px-2 py-0.5 rounded-lg text-[10px] font-bold border cursor-pointer ${
                                  has
                                    ? "bg-cyan-500/20 text-cyan-200 border-cyan-500/50"
                                    : "bg-slate-900 text-slate-500 border-slate-800 hover:text-slate-300"
                                }`}
                              >
                                {has && <Check className="w-2.5 h-2.5 inline mr-0.5" />}
                                {col.shortTitle}
                              </button>
                            );
                          })}
                      </div>

                      <div className="flex items-center gap-1">
                        {TEAM_AVATAR_PALETTES.map((p) => (
                          <button
                            key={p.id}
                            type="button"
                            onClick={() => handleUpdateMember(idx, { avatarColor: p.id })}
                            className={`w-4 h-4 rounded-full cursor-pointer border ${
                              member.avatarColor === p.id
                                ? "border-white scale-125 ring-2 ring-white/40"
                                : "border-slate-700 opacity-70 hover:opacity-100"
                            }`}
                            style={{ backgroundColor: p.hex }}
                            title={p.label}
                          />
                        ))}
                      </div>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>

        {/* Footer */}
        <div className="px-4 sm:px-6 py-3.5 border-t border-slate-800 bg-slate-950 flex items-center justify-end gap-2 shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="min-h-[40px] px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 font-bold text-xs cursor-pointer"
          >
            Fechar
          </button>
          <button
            type="button"
            disabled={isSaving}
            onClick={handleSave}
            className="min-h-[40px] px-5 py-2 rounded-xl bg-cyan-600 hover:bg-cyan-500 disabled:opacity-50 text-white font-black text-xs inline-flex items-center gap-1.5 cursor-pointer shadow-lg"
          >
            <Save className="w-4 h-4" />
            <span>{isSaving ? "Salvando..." : "Salvar Equipe no Sistema"}</span>
          </button>
        </div>
      </div>
    </div>
  );
}
