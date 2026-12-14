"use client";

import React, { useState } from "react";
import {
  Check,
  KeyRound,
  Lock,
  LogIn,
  ShieldCheck,
  Trash2,
  UserCheck,
  UserPlus,
  Users,
  X,
} from "lucide-react";
import {
  TEAM_AVATAR_PALETTES,
  TeamAvatarColorId,
  computeMemberInitials,
} from "@/lib/production/productionTeam";
import { ProductionWorkshopUserPublic } from "@/lib/production/productionUsers";

export interface ProductionUsersModalProps {
  currentUserKey: string;
  currentUsername: string;
  currentDisplayName: string;
  currentRole: "production" | "admin";
  canEnterAsAdmin: boolean;
  adminDisplayName?: string | null;
  users: ProductionWorkshopUserPublic[];
  onClose: () => void;
  onSwitchToUser: (params: { username: string; pin: string }) => Promise<void>;
  onSwitchToAdmin: () => Promise<void>;
  onRefreshUsers: () => Promise<void>;
}

export function ProductionUsersModal({
  currentUserKey,
  currentUsername,
  currentDisplayName,
  currentRole,
  canEnterAsAdmin,
  adminDisplayName,
  users,
  onClose,
  onSwitchToUser,
  onSwitchToAdmin,
  onRefreshUsers,
}: ProductionUsersModalProps) {
  const [activeTab, setActiveTab] = useState<"switch" | "create" | "manage">("switch");

  // Aba Trocar Login
  const [selectedSwitchUser, setSelectedSwitchUser] = useState<string>(
    () => users.find((u) => u.username !== currentUsername)?.username || users[0]?.username || "ronaldo"
  );
  const [switchPin, setSwitchPin] = useState("");
  const [switchError, setSwitchError] = useState("");
  const [isSwitching, setIsSwitching] = useState(false);

  // Aba Criar Login
  const [newName, setNewName] = useState("");
  const [newUsername, setNewUsername] = useState("");
  const [newRole, setNewRole] = useState("Operador Router CNC");
  const [newColor, setNewColor] = useState<TeamAvatarColorId>("cyan");
  const [newPin, setNewPin] = useState("");
  const [createStatus, setCreateStatus] = useState<{ type: "ok" | "err"; text: string } | null>(null);
  const [isCreating, setIsCreating] = useState(false);

  // Aba Gerenciar / Alterar PIN
  const [editingPinUserId, setEditingPinUserId] = useState<string | null>(null);
  const [editPinValue, setEditPinValue] = useState("");
  const [manageMsg, setManageMsg] = useState<{ type: "ok" | "err"; text: string } | null>(null);
  const [busyUserId, setBusyUserId] = useState<string | null>(null);

  const selectedTargetProfile = users.find((u) => u.username === selectedSwitchUser) || null;

  const handleConfirmSwitch = async (e: React.FormEvent) => {
    e.preventDefault();
    setSwitchError("");
    if (!selectedSwitchUser.trim() || !switchPin.trim()) {
      setSwitchError("Selecione o login e informe a senha/PIN.");
      return;
    }
    setIsSwitching(true);
    try {
      await onSwitchToUser({ username: selectedSwitchUser.trim(), pin: switchPin.trim() });
      setSwitchPin("");
      onClose();
    } catch (err: any) {
      setSwitchError(err?.message || "Não foi possível trocar de login.");
    } finally {
      setIsSwitching(false);
    }
  };

  const handleCreateUser = async (e: React.FormEvent) => {
    e.preventDefault();
    setCreateStatus(null);
    if (!newName.trim()) {
      setCreateStatus({ type: "err", text: "Informe o nome da pessoa." });
      return;
    }
    setIsCreating(true);
    try {
      const res = await fetch("/api/production/users", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          displayName: newName.trim(),
          username: newUsername.trim() || newName.trim(),
          role: newRole.trim() || "Operador / Marcenaria",
          avatarColor: newColor,
          pin: newPin.trim() || undefined,
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.ok) {
        setCreateStatus({ type: "err", text: json.error || "Erro ao criar login." });
        return;
      }
      await onRefreshUsers();
      setCreateStatus({
        type: "ok",
        text: `Login "${json.user?.username}" criado para ${json.user?.displayName}! Já pode trocar para ele.`,
      });
      if (json.user?.username) {
        setSelectedSwitchUser(json.user.username);
      }
      setNewName("");
      setNewUsername("");
      setNewPin("");
    } catch (err: any) {
      setCreateStatus({ type: "err", text: err?.message || "Falha de rede." });
    } finally {
      setIsCreating(false);
    }
  };

  const handleSaveUserPin = async (userId: string, clearPersonal = false) => {
    setManageMsg(null);
    if (!clearPersonal && editPinValue.trim().length < 3) {
      setManageMsg({ type: "err", text: "A senha/PIN pessoal deve ter pelo menos 3 caracteres." });
      return;
    }
    setBusyUserId(userId);
    try {
      const res = await fetch("/api/production/users", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(
          clearPersonal
            ? { id: userId, clearPersonalPin: true }
            : { id: userId, newPin: editPinValue.trim() }
        ),
      });
      const json = await res.json();
      if (!res.ok || !json.ok) {
        setManageMsg({ type: "err", text: json.error || "Erro ao atualizar senha/PIN." });
        return;
      }
      await onRefreshUsers();
      setEditingPinUserId(null);
      setEditPinValue("");
      setManageMsg({
        type: "ok",
        text: clearPersonal
          ? "Login voltou a usar o PIN padrão da oficina."
          : `Senha/PIN pessoal de ${json.user?.displayName} atualizada!`,
      });
    } catch (err: any) {
      setManageMsg({ type: "err", text: err?.message || "Erro ao salvar." });
    } finally {
      setBusyUserId(null);
    }
  };

  const handleDeleteUser = async (user: ProductionWorkshopUserPublic) => {
    if (!confirm(`Remover o login "${user.displayName}" (@${user.username})?`)) return;
    setBusyUserId(user.id);
    setManageMsg(null);
    try {
      const res = await fetch("/api/production/users", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: user.id }),
      });
      const json = await res.json();
      if (!res.ok || !json.ok) {
        setManageMsg({ type: "err", text: json.error || "Erro ao remover login." });
        return;
      }
      await onRefreshUsers();
      setManageMsg({ type: "ok", text: `Login "${user.displayName}" removido.` });
    } catch (err: any) {
      setManageMsg({ type: "err", text: err?.message || "Falha de rede." });
    } finally {
      setBusyUserId(null);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full sm:max-w-2xl max-h-[92vh] overflow-y-auto bg-slate-900 border-t sm:border border-cyan-500/35 rounded-t-[28px] sm:rounded-3xl shadow-2xl p-5 sm:p-6 space-y-5"
      >
        {/* Cabeçalho */}
        <div className="flex items-start justify-between gap-3 border-b border-slate-800 pb-4">
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-2xl bg-gradient-to-tr from-indigo-500 to-cyan-500 flex items-center justify-center text-white shadow-lg">
              <UserCheck className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base font-black text-white leading-tight">
                Logins Individuais & Tela Pessoal
              </h2>
              <p className="text-[11px] text-slate-400 mt-0.5">
                Logado como{" "}
                <strong className="text-cyan-300">{currentDisplayName}</strong>{" "}
                <span className="font-mono text-slate-500">({currentUsername})</span> • As dobras das listas ficam salvas só no seu login.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-9 h-9 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 flex items-center justify-center cursor-pointer"
            aria-label="Fechar"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Abas */}
        <div className="grid grid-cols-3 gap-2">
          <button
            type="button"
            onClick={() => setActiveTab("switch")}
            className={`min-h-[42px] px-3 py-2 rounded-xl text-xs font-black border flex items-center justify-center gap-1.5 cursor-pointer transition-all active:scale-95 ${
              activeTab === "switch"
                ? "bg-cyan-500/20 border-cyan-400 text-cyan-200 shadow-xs"
                : "bg-slate-950 border-slate-800 text-slate-400 hover:text-white"
            }`}
          >
            <LogIn className="w-3.5 h-3.5 shrink-0" />
            <span>Trocar Login</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab("create")}
            className={`min-h-[42px] px-3 py-2 rounded-xl text-xs font-black border flex items-center justify-center gap-1.5 cursor-pointer transition-all active:scale-95 ${
              activeTab === "create"
                ? "bg-emerald-500/20 border-emerald-400 text-emerald-200 shadow-xs"
                : "bg-slate-950 border-slate-800 text-slate-400 hover:text-white"
            }`}
          >
            <UserPlus className="w-3.5 h-3.5 shrink-0" />
            <span>Criar Login</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab("manage")}
            className={`min-h-[42px] px-3 py-2 rounded-xl text-xs font-black border flex items-center justify-center gap-1.5 cursor-pointer transition-all active:scale-95 ${
              activeTab === "manage"
                ? "bg-indigo-500/20 border-indigo-400 text-indigo-200 shadow-xs"
                : "bg-slate-950 border-slate-800 text-slate-400 hover:text-white"
            }`}
          >
            <Users className="w-3.5 h-3.5 shrink-0" />
            <span>Contas ({users.length})</span>
          </button>
        </div>

        {/* ABA 1: TROCAR LOGIN */}
        {activeTab === "switch" && (
          <form onSubmit={handleConfirmSwitch} className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {users
                .filter((u) => u.active !== false)
                .map((u) => {
                  const isSelected = selectedSwitchUser === u.username;
                  const isCurrent =
                    currentRole === "production" &&
                    (currentUserKey === `user:${u.id.toLowerCase()}` ||
                      currentUsername.toLowerCase() === u.username.toLowerCase());
                  return (
                    <button
                      key={u.id}
                      type="button"
                      onClick={() => {
                        setSelectedSwitchUser(u.username);
                        setSwitchError("");
                      }}
                      className={`min-h-[54px] p-2.5 rounded-2xl border text-left flex items-center gap-2.5 cursor-pointer transition-all active:scale-95 ${
                        isSelected
                          ? "bg-cyan-500/15 border-cyan-400 ring-2 ring-cyan-400/30"
                          : "bg-slate-950 border-slate-800 hover:border-slate-700"
                      }`}
                    >
                      <span
                        className="w-9 h-9 rounded-xl flex items-center justify-center text-xs font-black text-slate-950 shrink-0 shadow"
                        style={{ backgroundColor: u.accentHex || "#06b6d4" }}
                      >
                        {computeMemberInitials(u.displayName)}
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5">
                          <span className="text-xs font-black text-white truncate">
                            {u.displayName}
                          </span>
                          {isCurrent && (
                            <span className="px-1.5 py-0.2 rounded bg-emerald-500/20 border border-emerald-400/50 text-emerald-300 text-[9px] font-black shrink-0">
                              Ativo
                            </span>
                          )}
                        </div>
                        <p className="text-[10px] text-slate-400 truncate">
                          @{u.username} • {u.hasCustomPin ? "🔒 Senha individual" : "🔑 PIN oficina"}
                        </p>
                      </div>
                    </button>
                  );
                })}
            </div>

            {selectedTargetProfile && (
              <div className="p-3.5 rounded-2xl bg-slate-950 border border-slate-800 space-y-2.5">
                <label className="block text-[11px] font-black uppercase text-slate-300">
                  <Lock className="w-3.5 h-3.5 inline mr-1 text-cyan-400" />
                  {selectedTargetProfile.hasCustomPin
                    ? `Senha / PIN pessoal de ${selectedTargetProfile.displayName}`
                    : `PIN da oficina (para ${selectedTargetProfile.displayName})`}
                </label>
                <div className="flex flex-col sm:flex-row gap-2">
                  <input
                    type="password"
                    value={switchPin}
                    onChange={(e) => setSwitchPin(e.target.value)}
                    placeholder={
                      selectedTargetProfile.hasCustomPin
                        ? "Digite a senha/PIN pessoal..."
                        : "Digite o PIN da Marcenaria..."
                    }
                    className="flex-1 min-h-[44px] px-3.5 py-2 rounded-xl bg-slate-900 border border-slate-700 text-white font-mono text-sm focus:outline-none focus:border-cyan-400"
                  />
                  <button
                    type="submit"
                    disabled={isSwitching || !switchPin.trim()}
                    className="min-h-[44px] px-4 py-2 rounded-xl bg-gradient-to-r from-cyan-600 to-emerald-600 hover:from-cyan-500 hover:to-emerald-500 text-white font-black text-xs inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
                  >
                    <LogIn className="w-4 h-4" />
                    <span>
                      {isSwitching ? "Entrando..." : `Entrar como ${selectedTargetProfile.displayName.split(" ")[0]}`}
                    </span>
                  </button>
                </div>
                {switchError && (
                  <p className="text-xs font-bold text-rose-400">{switchError}</p>
                )}
              </div>
            )}

            {canEnterAsAdmin && currentRole !== "admin" && (
              <div className="p-3 rounded-2xl bg-indigo-500/10 border border-indigo-400/35 flex items-center justify-between gap-3 flex-wrap">
                <div className="flex items-center gap-2 text-xs text-indigo-200">
                  <ShieldCheck className="w-4 h-4 text-indigo-300 shrink-0" />
                  <span>
                    Você possui sessão Admin ativa ({adminDisplayName || "Escritório"}).
                  </span>
                </div>
                <button
                  type="button"
                  onClick={async () => {
                    await onSwitchToAdmin();
                    onClose();
                  }}
                  className="min-h-[38px] px-3 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white font-black text-xs cursor-pointer"
                >
                  Usar Login Admin ({adminDisplayName?.split(" ")[0] || "Admin"})
                </button>
              </div>
            )}
          </form>
        )}

        {/* ABA 2: CRIAR NOVO LOGIN */}
        {activeTab === "create" && (
          <form onSubmit={handleCreateUser} className="space-y-3.5">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-[10px] font-black uppercase text-slate-400 mb-1">
                  Nome Completo / Exibição *
                </label>
                <input
                  type="text"
                  required
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  placeholder="Ex: Marcos Ferreira"
                  className="w-full min-h-[42px] px-3 py-2 rounded-xl bg-slate-950 border border-slate-700 text-white text-xs font-bold"
                />
              </div>
              <div>
                <label className="block text-[10px] font-black uppercase text-slate-400 mb-1">
                  Usuário (Login curto)
                </label>
                <input
                  type="text"
                  value={newUsername}
                  onChange={(e) => setNewUsername(e.target.value)}
                  placeholder="Ex: marcos (auto se vazio)"
                  className="w-full min-h-[42px] px-3 py-2 rounded-xl bg-slate-950 border border-slate-700 text-white font-mono text-xs"
                />
              </div>
              <div>
                <label className="block text-[10px] font-black uppercase text-slate-400 mb-1">
                  Cargo / Setor
                </label>
                <input
                  type="text"
                  value={newRole}
                  onChange={(e) => setNewRole(e.target.value)}
                  placeholder="Ex: Router CNC / Acabamento"
                  className="w-full min-h-[42px] px-3 py-2 rounded-xl bg-slate-950 border border-slate-700 text-white text-xs"
                />
              </div>
              <div>
                <label className="block text-[10px] font-black uppercase text-slate-400 mb-1">
                  Senha / PIN Individual (opcional)
                </label>
                <input
                  type="password"
                  value={newPin}
                  onChange={(e) => setNewPin(e.target.value)}
                  placeholder="Vazio = usa PIN da oficina"
                  className="w-full min-h-[42px] px-3 py-2 rounded-xl bg-slate-950 border border-slate-700 text-white font-mono text-xs"
                />
              </div>
            </div>

            <div>
              <label className="block text-[10px] font-black uppercase text-slate-400 mb-1.5">
                Cor do Avatar
              </label>
              <div className="flex items-center gap-2 flex-wrap">
                {TEAM_AVATAR_PALETTES.map((pal) => (
                  <button
                    key={pal.id}
                    type="button"
                    onClick={() => setNewColor(pal.id)}
                    className={`px-2.5 py-1.5 rounded-xl border text-[11px] font-bold flex items-center gap-1.5 cursor-pointer ${
                      newColor === pal.id
                        ? "border-white bg-slate-800 text-white ring-2 ring-cyan-400/40"
                        : "border-slate-800 bg-slate-950 text-slate-400"
                    }`}
                  >
                    <span
                      className="w-3 h-3 rounded-full"
                      style={{ backgroundColor: pal.hex }}
                    />
                    <span>{pal.label}</span>
                  </button>
                ))}
              </div>
            </div>

            {createStatus && (
              <div
                className={`p-3 rounded-xl border text-xs font-bold ${
                  createStatus.type === "ok"
                    ? "bg-emerald-500/15 border-emerald-500/45 text-emerald-200"
                    : "bg-rose-500/15 border-rose-500/45 text-rose-200"
                }`}
              >
                {createStatus.text}
              </div>
            )}

            <button
              type="submit"
              disabled={isCreating}
              className="w-full min-h-[44px] px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-black text-xs inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              <UserPlus className="w-4 h-4" />
              <span>{isCreating ? "Criando login..." : "Cadastrar Login Individual"}</span>
            </button>
          </form>
        )}

        {/* ABA 3: GERENCIAR CONTAS E SENHAS */}
        {activeTab === "manage" && (
          <div className="space-y-2.5">
            {manageMsg && (
              <div
                className={`p-3 rounded-xl border text-xs font-bold ${
                  manageMsg.type === "ok"
                    ? "bg-emerald-500/15 border-emerald-500/45 text-emerald-200"
                    : "bg-rose-500/15 border-rose-500/45 text-rose-200"
                }`}
              >
                {manageMsg.text}
              </div>
            )}

            {users.map((u) => {
              const isEditingThis = editingPinUserId === u.id;
              return (
                <div
                  key={u.id}
                  className="p-3 rounded-2xl bg-slate-950 border border-slate-800 space-y-2"
                >
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span
                        className="w-8 h-8 rounded-xl flex items-center justify-center text-xs font-black text-slate-950 shrink-0"
                        style={{ backgroundColor: u.accentHex || "#06b6d4" }}
                      >
                        {computeMemberInitials(u.displayName)}
                      </span>
                      <div className="min-w-0">
                        <p className="text-xs font-black text-white truncate">
                          {u.displayName}{" "}
                          <span className="font-mono text-slate-400 font-semibold">
                            (@{u.username})
                          </span>
                        </p>
                        <p className="text-[10px] text-slate-400">
                          {u.role} • {u.hasCustomPin ? "🔒 Senha/PIN próprio" : "🔑 Usa PIN geral"}
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => {
                          setEditingPinUserId(isEditingThis ? null : u.id);
                          setEditPinValue("");
                        }}
                        className="px-2.5 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-cyan-300 text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
                      >
                        <KeyRound className="w-3 h-3" />
                        <span>{isEditingThis ? "Cancelar" : u.hasCustomPin ? "Alterar PIN" : "Definir PIN"}</span>
                      </button>
                      {u.username !== "bancada" && (
                        <button
                          type="button"
                          disabled={busyUserId === u.id}
                          onClick={() => handleDeleteUser(u)}
                          className="p-1.5 rounded-xl bg-slate-800 hover:bg-rose-600/25 border border-slate-700 hover:border-rose-500/45 text-slate-400 hover:text-rose-200 cursor-pointer"
                          title="Excluir login"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>

                  {isEditingThis && (
                    <div className="pt-2 border-t border-slate-800 flex flex-col sm:flex-row gap-2">
                      <input
                        type="password"
                        value={editPinValue}
                        onChange={(e) => setEditPinValue(e.target.value)}
                        placeholder="Nova senha/PIN individual (mín. 3 dígitos)..."
                        className="flex-1 min-h-[38px] px-3 py-1.5 rounded-xl bg-slate-900 border border-slate-700 text-white font-mono text-xs"
                      />
                      <button
                        type="button"
                        disabled={busyUserId === u.id}
                        onClick={() => void handleSaveUserPin(u.id, false)}
                        className="min-h-[38px] px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-black text-xs inline-flex items-center justify-center gap-1 cursor-pointer"
                      >
                        <Check className="w-3.5 h-3.5" />
                        <span>Salvar PIN</span>
                      </button>
                      {u.hasCustomPin && (
                        <button
                          type="button"
                          disabled={busyUserId === u.id}
                          onClick={() => void handleSaveUserPin(u.id, true)}
                          className="min-h-[38px] px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 font-bold text-[11px] cursor-pointer"
                        >
                          Voltar p/ PIN Oficina
                        </button>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
