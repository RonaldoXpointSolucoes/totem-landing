"use client";

import React, { useState, useEffect } from "react";
import Link from "next/link";
import { useUrlParamState } from "@/lib/navigation/useUrlParamState";
import { WhitelistUser, WhitelistUserRole } from "@/lib/auth/whitelistStore";
import { ProductionWorkshopUserPublic } from "@/lib/production/productionUsers";
import {
  Users,
  UserPlus,
  Shield,
  Tag,
  CheckCircle2,
  XCircle,
  Trash2,
  RefreshCw,
  Copy,
  Check,
  ExternalLink,
  Search,
  AlertCircle,
  X,
  CreditCard,
  Share2,
  Wrench,
  Link2,
  Pencil,
  ArrowLeft,
  MessageCircle,
  KeyRound,
} from "lucide-react";

interface TeamManagerProps {
  standalone?: boolean;
  embedded?: boolean;
}

export const TeamManager: React.FC<TeamManagerProps> = ({
  standalone = false,
  embedded = false,
}) => {
  const [users, setUsers] = useState<WhitelistUser[]>([]);
  const [workshopProfiles, setWorkshopProfiles] = useState<ProductionWorkshopUserPublic[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [originUrl, setOriginUrl] = useState("https://totem.xpointsolucoes.com.br");
  const [urlSearch, setUrlSearch] = useUrlParamState<string>("teamSearch", "");
  const [urlRoleFilter, setUrlRoleFilter] = useUrlParamState<
    "all" | "production" | "admin" | "seller"
  >("teamRole", "all", {
    validValues: ["all", "production", "admin", "seller"] as const,
    writeDefaultToUrl: !embedded,
  });
  const [localSearch, setLocalSearch] = useState("");
  const [localRoleFilter, setLocalRoleFilter] = useState<
    "all" | "production" | "admin" | "seller"
  >("all");
  const search = embedded ? localSearch : urlSearch;
  const setSearch = embedded ? setLocalSearch : setUrlSearch;
  const roleFilter = embedded ? localRoleFilter : urlRoleFilter;
  const setRoleFilter = embedded ? setLocalRoleFilter : setUrlRoleFilter;
  const [showAddModal, setShowAddModal] = useState(false);
  const [editingUser, setEditingUser] = useState<WhitelistUser | null>(null);
  const [copiedCoupon, setCopiedCoupon] = useState<string | null>(null);
  const [copiedLinkKey, setCopiedLinkKey] = useState<string | null>(null);

  // Form State (usado tanto para criação quanto edição de Login Google)
  const [formEmail, setFormEmail] = useState("");
  const [formName, setFormName] = useState("");
  const [formRole, setFormRole] = useState<WhitelistUserRole>("production");
  const [formLinkedWorkshop, setFormLinkedWorkshop] = useState("");
  const [formCoupon, setFormCoupon] = useState("");
  const [formDiscount, setFormDiscount] = useState("10");
  const [formCommission, setFormCommission] = useState("8");
  const [formPix, setFormPix] = useState("");
  const [formPhone, setFormPhone] = useState("");
  const [formError, setFormError] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);

  const marcenariaUrl = `${originUrl}/producao`;
  const acessosUrl = `${originUrl}/admin/acessos`;

  const loadUsers = async () => {
    setIsLoading(true);
    try {
      const res = await fetch("/api/admin/users");
      const json = await res.json();
      if (json.ok) {
        setUsers(json.data || []);
        if (Array.isArray(json.workshopProfiles)) {
          setWorkshopProfiles(json.workshopProfiles);
        }
      }
    } catch (err) {
      console.error("Erro ao carregar equipe:", err);
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    if (typeof window !== "undefined" && window.location?.origin) {
      setOriginUrl(window.location.origin.replace(/\/$/, ""));
    }
    loadUsers();
  }, []);

  const handleToggleStatus = async (user: WhitelistUser) => {
    const newStatus = user.status === "active" ? "inactive" : "active";
    try {
      const res = await fetch("/api/admin/users", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: user.id, status: newStatus }),
      });
      const json = await res.json();
      if (json.ok) {
        setUsers((prev) =>
          prev.map((u) => (u.id === user.id ? { ...u, status: newStatus } : u))
        );
      }
    } catch (err) {
      console.error("Erro ao alternar status:", err);
    }
  };

  const handleDeleteUser = async (id: string, name: string) => {
    if (!confirm(`Tem certeza que deseja remover o acesso de "${name}"?`)) return;

    try {
      const res = await fetch(`/api/admin/users?id=${id}`, { method: "DELETE" });
      const json = await res.json();
      if (json.ok) {
        setUsers((prev) => prev.filter((u) => u.id !== id));
      }
    } catch (err) {
      console.error("Erro ao excluir usuário:", err);
    }
  };

  const openCreateModal = (defaultRole: WhitelistUserRole = "production") => {
    resetForm(defaultRole);
    setEditingUser(null);
    setShowAddModal(true);
  };

  const openEditModal = (user: WhitelistUser) => {
    setEditingUser(user);
    setFormEmail(user.email || "");
    setFormName(user.name || "");
    setFormRole(user.role || "production");
    setFormLinkedWorkshop(user.linkedWorkshopUsername || "");
    setFormCoupon(user.couponCode || "");
    setFormDiscount(String(user.discountPercent ?? 10));
    setFormCommission(String(user.commissionPercent ?? 8));
    setFormPix(user.pixKey || "");
    setFormPhone(user.phone || "");
    setFormError("");
    setShowAddModal(true);
  };

  const handleSaveUser = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError("");
    setIsSubmitting(true);

    try {
      const payload: Record<string, any> = {
        ...(editingUser ? { id: editingUser.id } : {}),
        email: formEmail.trim().toLowerCase(),
        name: formName.trim(),
        role: formRole,
        linkedWorkshopUsername:
          formRole === "production" || formRole === "admin"
            ? formLinkedWorkshop.trim().toLowerCase()
            : "",
        ...(editingUser ? {} : { status: "active" }),
      };

      if (formRole === "seller") {
        if (!formCoupon.trim()) {
          setFormError("Informe o código do cupom de desconto para o vendedor.");
          setIsSubmitting(false);
          return;
        }
        payload.couponCode = formCoupon.trim().toUpperCase();
        payload.discountPercent = Number(formDiscount) || 10;
        payload.commissionPercent = Number(formCommission) || 8;
        payload.pixKey = formPix.trim();
        payload.phone = formPhone.trim();
      }

      const res = await fetch("/api/admin/users", {
        method: editingUser ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const json = await res.json();

      if (json.ok) {
        setShowAddModal(false);
        setEditingUser(null);
        resetForm();
        loadUsers();
      } else {
        setFormError(json.error || "Erro ao salvar usuário.");
      }
    } catch (err: any) {
      setFormError("Erro de comunicação: " + err.message);
    } finally {
      setIsSubmitting(false);
    }
  };

  const resetForm = (defaultRole: WhitelistUserRole = "production") => {
    setFormEmail("");
    setFormName("");
    setFormRole(defaultRole);
    setFormLinkedWorkshop("");
    setFormCoupon("");
    setFormDiscount("10");
    setFormCommission("8");
    setFormPix("");
    setFormPhone("");
    setFormError("");
  };

  const handleCopyLink = async (key: string, url: string) => {
    try {
      await navigator.clipboard.writeText(url);
      setCopiedLinkKey(key);
      setTimeout(() => setCopiedLinkKey(null), 2600);
    } catch {}
  };

  const copyAffiliateLink = (couponCode: string) => {
    const link = `${originUrl}/monte-seu-totem?cupom=${couponCode}`;
    navigator.clipboard.writeText(link);
    setCopiedCoupon(couponCode);
    setTimeout(() => setCopiedCoupon(null), 2500);
  };

  const filteredUsers = users.filter((u) => {
    const matchesSearch =
      u.name.toLowerCase().includes(search.toLowerCase()) ||
      u.email.toLowerCase().includes(search.toLowerCase()) ||
      (u.linkedWorkshopUsername &&
        u.linkedWorkshopUsername.toLowerCase().includes(search.toLowerCase())) ||
      (u.couponCode && u.couponCode.toLowerCase().includes(search.toLowerCase()));

    const matchesRole = roleFilter === "all" || u.role === roleFilter;
    return matchesSearch && matchesRole;
  });

  const totalProduction = users.filter((u) => u.role === "production" || u.role === "admin").length;
  const activeProduction = users.filter(
    (u) => (u.role === "production" || u.role === "admin") && u.status === "active"
  ).length;
  const totalSellers = users.filter((u) => u.role === "seller").length;
  const activeSellers = users.filter((u) => u.role === "seller" && u.status === "active").length;

  return (
    <div
      className={
        standalone
          ? "max-w-6xl mx-auto space-y-6"
          : embedded
          ? "space-y-4"
          : "space-y-6"
      }
    >
      {standalone && (
        <div className="p-4 sm:p-5 rounded-3xl bg-slate-900/90 border border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-4 shadow-xl">
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-2xl bg-gradient-to-tr from-cyan-500 to-indigo-600 text-white flex items-center justify-center shadow-lg shrink-0">
              <KeyRound className="w-6 h-6" />
            </div>
            <div>
              <h1 className="text-lg sm:text-xl font-black text-white tracking-tight">
                Logins Google &amp; Acesso à Marcenaria
              </h1>
              <p className="text-xs text-slate-400">
                Autorize contas Google por função (`Marcenaria CNC`, `Admin` ou `Vendedor`) e compartilhe o link da fábrica.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Link
              href="/admin?tab=team"
              className="min-h-[40px] px-3.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 text-xs font-bold inline-flex items-center gap-1.5"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>Painel Admin</span>
            </Link>
            <a
              href="/producao"
              target="_blank"
              rel="noreferrer"
              className="min-h-[40px] px-3.5 py-2 rounded-xl bg-gradient-to-r from-cyan-500 to-emerald-500 hover:from-cyan-400 hover:to-emerald-400 text-slate-950 text-xs font-black inline-flex items-center gap-1.5 shadow-md"
            >
              <Wrench className="w-3.5 h-3.5" />
              <span>Abrir Marcenaria</span>
              <ExternalLink className="w-3.5 h-3.5" />
            </a>
          </div>
        </div>
      )}

      {/* Card em Destaque: Links Oficiais (Marcenaria + Tela de Acessos Google) */}
      {!embedded && (
        <div className="p-4 sm:p-5 rounded-3xl bg-gradient-to-br from-slate-900 via-[#0d1d2b] to-slate-900 border border-cyan-500/35 shadow-xl space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-cyan-500/15 border border-cyan-400/35 text-cyan-300 text-[10px] font-black uppercase tracking-wider">
              <Link2 className="w-3 h-3" />
              <span>Link Direto da Página da Marcenaria CNC</span>
            </div>
            <div className="text-sm font-bold text-white">
              Envie este link para os marceneiros/operadores entrarem com Conta Google ou PIN individual:
            </div>
            <div className="font-mono text-xs sm:text-sm text-cyan-300 break-all select-all">
              {marcenariaUrl}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => handleCopyLink("marcenaria", marcenariaUrl)}
              className="min-h-[42px] px-4 py-2 rounded-xl bg-cyan-500 hover:bg-cyan-400 text-slate-950 text-xs font-black inline-flex items-center gap-1.5 cursor-pointer shadow-md active:scale-95 transition-all"
            >
              {copiedLinkKey === "marcenaria" ? (
                <>
                  <Check className="w-4 h-4" />
                  <span>Link Copiado!</span>
                </>
              ) : (
                <>
                  <Copy className="w-4 h-4" />
                  <span>Copiar Link Marcenaria</span>
                </>
              )}
            </button>

            <a
              href={`https://wa.me/?text=${encodeURIComponent(
                `Acesse a Linha de Produção da Marcenaria CNC Totem Pro com seu login Google:\n${marcenariaUrl}`
              )}`}
              target="_blank"
              rel="noreferrer"
              className="min-h-[42px] px-3.5 py-2 rounded-xl bg-emerald-600/25 hover:bg-emerald-600/40 border border-emerald-400/45 text-emerald-200 text-xs font-bold inline-flex items-center gap-1.5"
            >
              <MessageCircle className="w-4 h-4" />
              <span>Enviar WhatsApp</span>
            </a>

            <a
              href="/producao"
              target="_blank"
              rel="noreferrer"
              className="min-h-[42px] px-3.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 text-xs font-bold inline-flex items-center gap-1.5"
            >
              <span>Abrir</span>
              <ExternalLink className="w-3.5 h-3.5" />
            </a>
          </div>
        </div>

        <div className="pt-3 border-t border-cyan-500/20 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
          <div className="text-slate-300 flex items-center gap-2 flex-wrap">
            <span className="font-semibold text-slate-400">Tela dedicada de Logins Google:</span>
            <span className="font-mono text-indigo-300 select-all">{acessosUrl}</span>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => handleCopyLink("acessos", acessosUrl)}
              className="px-3 py-1.5 rounded-lg bg-slate-800/90 hover:bg-slate-700 border border-slate-700 text-slate-200 text-[11px] font-bold inline-flex items-center gap-1.5 cursor-pointer"
            >
              {copiedLinkKey === "acessos" ? (
                <>
                  <Check className="w-3.5 h-3.5 text-emerald-400" />
                  <span className="text-emerald-300">Copiado!</span>
                </>
              ) : (
                <>
                  <Copy className="w-3.5 h-3.5" />
                  <span>Copiar Link Acessos</span>
                </>
              )}
            </button>
            {!standalone && (
              <Link
                href="/admin/acessos"
                target="_blank"
                className="px-3 py-1.5 rounded-lg bg-indigo-600/30 hover:bg-indigo-600/45 border border-indigo-400/40 text-indigo-200 text-[11px] font-bold inline-flex items-center gap-1.5"
              >
                <span>Abrir em Aba Própria</span>
                <ExternalLink className="w-3 h-3" />
              </Link>
            )}
          </div>
        </div>
      </div>
      )}

      {/* Top Banner & KPI Cards */}
      {!embedded && (
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="p-4 rounded-2xl bg-slate-900/80 border border-slate-800 flex items-center gap-3.5">
          <div className="w-12 h-12 rounded-xl bg-indigo-600/20 text-indigo-400 flex items-center justify-center shrink-0">
            <Users className="w-6 h-6" />
          </div>
          <div>
            <div className="text-xs text-slate-400 font-semibold uppercase tracking-wider">
              Contas Google Autorizadas
            </div>
            <div className="text-2xl font-black text-white">{users.length}</div>
          </div>
        </div>

        <div className="p-4 rounded-2xl bg-slate-900/80 border border-slate-800 flex items-center gap-3.5">
          <div className="w-12 h-12 rounded-xl bg-cyan-600/20 text-cyan-400 flex items-center justify-center shrink-0">
            <Wrench className="w-6 h-6" />
          </div>
          <div>
            <div className="text-xs text-slate-400 font-semibold uppercase tracking-wider">
              Acessos Google Marcenaria
            </div>
            <div className="text-2xl font-black text-white">
              {activeProduction}{" "}
              <span className="text-xs font-normal text-slate-400">de {totalProduction}</span>
            </div>
          </div>
        </div>

        <div className="p-4 rounded-2xl bg-slate-900/80 border border-slate-800 flex items-center justify-between gap-2">
          <div>
            <div className="text-xs text-slate-400 font-semibold uppercase tracking-wider">
              Vendedores &amp; Cupons
            </div>
            <div className="text-2xl font-black text-white">
              {activeSellers}{" "}
              <span className="text-xs font-normal text-slate-400">de {totalSellers}</span>
            </div>
          </div>
          <a
            href="/vendedor"
            target="_blank"
            className="px-3 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-xs font-bold text-indigo-300 flex items-center gap-1.5 transition-colors border border-slate-700 shrink-0"
          >
            <span>Portal Vendedor</span>
            <ExternalLink className="w-3.5 h-3.5" />
          </a>
        </div>
      </div>
      )}

      {/* Barra de Ações: Filtro + Busca + Botão Adicionar */}
      <div className="flex flex-col md:flex-row items-stretch md:items-center justify-between gap-3">
        <div className="flex items-center gap-2 flex-1 max-w-md">
          <div className="relative w-full">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              placeholder="Buscar por nome, e-mail Google, perfil ou cupom..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="w-full pl-9 pr-4 py-2.5 bg-slate-900 border border-slate-800 rounded-xl text-xs text-white placeholder-slate-500 focus:outline-none focus:border-indigo-500 transition-colors"
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Filtros de Papel */}
          <div className="inline-flex p-1 bg-slate-900 rounded-xl border border-slate-800 text-xs font-semibold">
            <button
              type="button"
              onClick={() => setRoleFilter("all")}
              className={`px-3 py-1.5 rounded-lg transition-colors cursor-pointer ${
                roleFilter === "all" ? "bg-indigo-600 text-white" : "text-slate-400 hover:text-white"
              }`}
            >
              Todos
            </button>
            <button
              type="button"
              onClick={() => setRoleFilter("production")}
              className={`px-3 py-1.5 rounded-lg transition-colors cursor-pointer ${
                roleFilter === "production"
                  ? "bg-cyan-600 text-white"
                  : "text-slate-400 hover:text-white"
              }`}
            >
              Marcenaria
            </button>
            <button
              type="button"
              onClick={() => setRoleFilter("admin")}
              className={`px-3 py-1.5 rounded-lg transition-colors cursor-pointer ${
                roleFilter === "admin"
                  ? "bg-indigo-600 text-white"
                  : "text-slate-400 hover:text-white"
              }`}
            >
              Admins
            </button>
            <button
              type="button"
              onClick={() => setRoleFilter("seller")}
              className={`px-3 py-1.5 rounded-lg transition-colors cursor-pointer ${
                roleFilter === "seller"
                  ? "bg-indigo-600 text-white"
                  : "text-slate-400 hover:text-white"
              }`}
            >
              Vendedores
            </button>
          </div>

          <button
            type="button"
            onClick={() => openCreateModal("production")}
            className="min-h-[40px] px-4 py-2 bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-bold rounded-xl transition-all shadow-md shadow-indigo-600/20 flex items-center gap-2 shrink-0 cursor-pointer"
          >
            <UserPlus className="w-4 h-4" />
            <span>Criar Login Google</span>
          </button>
        </div>
      </div>

      {/* Tabela de Usuários da Whitelist */}
      <div className="bg-slate-900/90 border border-slate-800 rounded-2xl overflow-hidden shadow-xl">
        {isLoading ? (
          <div className="p-12 text-center text-slate-400 flex flex-col items-center justify-center gap-2">
            <RefreshCw className="w-6 h-6 animate-spin text-indigo-400" />
            <span className="text-xs">Carregando contas da Whitelist...</span>
          </div>
        ) : filteredUsers.length === 0 ? (
          <div className="p-12 text-center text-slate-400 space-y-2">
            <Users className="w-8 h-8 text-slate-600 mx-auto" />
            <div className="text-sm font-bold text-white">Nenhum usuário encontrado</div>
            <p className="text-xs text-slate-500 max-w-sm mx-auto">
              Nenhuma conta Google corresponde aos filtros aplicados.
            </p>
          </div>
        ) : (
          <>
            {/* Visão em Cartões no Mobile (< md): leitura sem scroll lateral */}
            <div className="md:hidden divide-y divide-slate-800/70">
              {filteredUsers.map((user) => (
                <div key={user.id} className="p-4 space-y-3">
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <div className="w-9 h-9 rounded-full bg-slate-800 border border-slate-700 flex items-center justify-center text-white font-bold text-xs shrink-0">
                        {user.name.substring(0, 2).toUpperCase()}
                      </div>
                      <div className="min-w-0">
                        <div className="font-bold text-white text-sm truncate">{user.name}</div>
                        <div className="text-slate-400 text-[11px] font-mono truncate">{user.email}</div>
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => handleToggleStatus(user)}
                      className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-bold shrink-0 cursor-pointer ${
                        user.status === "active"
                          ? "bg-emerald-500/10 text-emerald-400 border border-emerald-500/20"
                          : "bg-slate-800 text-slate-400 border border-slate-700"
                      }`}
                    >
                      {user.status === "active" ? (
                        <>
                          <CheckCircle2 className="w-3 h-3 text-emerald-400" />
                          <span>Ativo</span>
                        </>
                      ) : (
                        <>
                          <XCircle className="w-3 h-3 text-slate-500" />
                          <span>Inativo</span>
                        </>
                      )}
                    </button>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 text-[11px]">
                    {user.role === "admin" ? (
                      <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-indigo-500/10 text-indigo-400 border border-indigo-500/20 font-bold">
                        <Shield className="w-3 h-3" />
                        <span>Admin Geral</span>
                      </span>
                    ) : user.role === "production" ? (
                      <>
                        <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-emerald-500/10 text-emerald-400 border border-emerald-500/25 font-bold">
                          <Wrench className="w-3 h-3" />
                          <span>Marcenaria CNC</span>
                        </span>
                        {user.linkedWorkshopUsername && (
                          <span className="px-2 py-0.5 rounded-lg bg-cyan-500/10 text-cyan-300 font-mono">
                            @{user.linkedWorkshopUsername}
                          </span>
                        )}
                      </>
                    ) : (
                      <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-cyan-500/10 text-cyan-400 border border-cyan-500/20 font-bold">
                        <Tag className="w-3 h-3" />
                        <span>Vendedor ({user.couponCode || "Sem cupom"})</span>
                      </span>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
                    {(user.role === "production" || user.role === "admin") && (
                      <button
                        type="button"
                        onClick={() => handleCopyLink(`mob_${user.id}`, marcenariaUrl)}
                        className="min-h-[38px] px-3 py-1.5 rounded-xl bg-slate-800/90 hover:bg-cyan-500/20 text-slate-300 hover:text-cyan-200 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        {copiedLinkKey === `mob_${user.id}` ? (
                          <Check className="w-3.5 h-3.5 text-emerald-400" />
                        ) : (
                          <Link2 className="w-3.5 h-3.5" />
                        )}
                        <span>{copiedLinkKey === `mob_${user.id}` ? "Copiado!" : "Link Fábrica"}</span>
                      </button>
                    )}
                    {user.couponCode && (
                      <button
                        type="button"
                        onClick={() => copyAffiliateLink(user.couponCode!)}
                        className="min-h-[38px] px-3 py-1.5 rounded-xl bg-slate-800/90 text-indigo-300 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        <Share2 className="w-3.5 h-3.5" />
                        <span>Cupom</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => openEditModal(user)}
                      className="min-h-[38px] px-3 py-1.5 rounded-xl bg-slate-800/90 hover:bg-indigo-500/20 text-slate-200 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <Pencil className="w-3.5 h-3.5" />
                      <span>Editar</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDeleteUser(user.id, user.name)}
                      className="min-h-[38px] px-3 py-1.5 rounded-xl bg-rose-500/10 hover:bg-rose-500/20 text-rose-400 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>Excluir</span>
                    </button>
                  </div>
                </div>
              ))}
            </div>

            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-800 bg-slate-950/60 text-slate-400 uppercase tracking-wider font-semibold text-[11px]">
                  <th className="py-3.5 px-4">Usuário / Google</th>
                  <th className="py-3.5 px-4">Papel & Acesso</th>
                  <th className="py-3.5 px-4">Cupom & Desconto</th>
                  <th className="py-3.5 px-4">Comissão & PIX</th>
                  <th className="py-3.5 px-4">Status</th>
                  <th className="py-3.5 px-4 text-right">Ações</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60">
                {filteredUsers.map((user) => (
                  <tr key={user.id} className="hover:bg-slate-800/40 transition-colors">
                    {/* Usuário / Google */}
                    <td className="py-4 px-4">
                      <div className="flex items-center gap-3">
                        <div className="w-9 h-9 rounded-full bg-slate-800 border border-slate-700 flex items-center justify-center text-white font-bold text-xs shrink-0">
                          {user.name.substring(0, 2).toUpperCase()}
                        </div>
                        <div>
                          <div className="font-bold text-white text-sm">{user.name}</div>
                          <div className="text-slate-400 text-[11px] font-mono flex items-center gap-1">
                            <span>{user.email}</span>
                          </div>
                        </div>
                      </div>
                    </td>

                    {/* Papel */}
                    <td className="py-4 px-4">
                      {user.role === "admin" ? (
                        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-indigo-500/10 text-indigo-400 border border-indigo-500/20 font-bold text-[11px]">
                          <Shield className="w-3.5 h-3.5" />
                          <span>Admin Geral</span>
                        </span>
                      ) : user.role === "production" ? (
                        <div className="space-y-1">
                          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-emerald-500/10 text-emerald-400 border border-emerald-500/25 font-bold text-[11px]">
                            <Wrench className="w-3.5 h-3.5" />
                            <span>Marcenaria CNC</span>
                          </span>
                          {user.linkedWorkshopUsername && (
                            <div className="text-[10px] text-cyan-300 font-mono">
                              Perfil: @{user.linkedWorkshopUsername}
                            </div>
                          )}
                        </div>
                      ) : (
                        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-cyan-500/10 text-cyan-400 border border-cyan-500/20 font-bold text-[11px]">
                          <Tag className="w-3.5 h-3.5" />
                          <span>Vendedor / Afiliado</span>
                        </span>
                      )}
                    </td>

                    {/* Cupom & Desconto */}
                    <td className="py-4 px-4">
                      {user.couponCode ? (
                        <div className="space-y-1">
                          <div className="flex items-center gap-2">
                            <span className="px-2.5 py-0.5 rounded-lg bg-emerald-500/10 border border-emerald-500/20 text-emerald-400 font-mono font-black text-xs tracking-wider">
                              {user.couponCode}
                            </span>
                            <button
                              onClick={() => copyAffiliateLink(user.couponCode!)}
                              title="Copiar link de divulgação deste vendedor"
                              className="p-1 rounded hover:bg-slate-800 text-slate-400 hover:text-emerald-400 transition-colors"
                            >
                              <Copy className="w-3.5 h-3.5" />
                            </button>
                            {copiedCoupon === user.couponCode && (
                              <span className="text-[10px] text-emerald-400 font-bold animate-in fade-in">
                                Copiado!
                              </span>
                            )}
                          </div>
                          <div className="text-[11px] text-slate-400">
                            Desconto cliente:{" "}
                            <span className="font-bold text-white">{user.discountPercent || 10}%</span> (no gabinete)
                          </div>
                        </div>
                      ) : (
                        <span className="text-slate-500 italic">Sem cupom</span>
                      )}
                    </td>

                    {/* Comissão & PIX */}
                    <td className="py-4 px-4">
                      {user.role === "seller" ? (
                        <div className="space-y-0.5">
                          <div className="text-slate-300 font-semibold">
                            Comissão:{" "}
                            <span className="text-cyan-400 font-bold">{user.commissionPercent || 8}%</span>
                          </div>
                          {user.pixKey && (
                            <div className="text-[11px] text-slate-400 flex items-center gap-1 font-mono">
                              <CreditCard className="w-3 h-3 text-slate-500" />
                              <span>PIX: {user.pixKey}</span>
                            </div>
                          )}
                        </div>
                      ) : (
                        <span className="text-slate-500">—</span>
                      )}
                    </td>

                    {/* Status */}
                    <td className="py-4 px-4">
                      <button
                        onClick={() => handleToggleStatus(user)}
                        className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-bold transition-all cursor-pointer ${
                          user.status === "active"
                            ? "bg-emerald-500/10 text-emerald-400 border border-emerald-500/20 hover:bg-emerald-500/20"
                            : "bg-slate-800 text-slate-400 border border-slate-700 hover:bg-slate-700"
                        }`}
                      >
                        {user.status === "active" ? (
                          <>
                            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
                            <span>Ativo</span>
                          </>
                        ) : (
                          <>
                            <XCircle className="w-3.5 h-3.5 text-slate-500" />
                            <span>Inativo</span>
                          </>
                        )}
                      </button>
                    </td>

                    {/* Ações */}
                    <td className="py-4 px-4 text-right">
                      <div className="flex items-center justify-end gap-1.5">
                        {(user.role === "production" || user.role === "admin") && (
                          <button
                            type="button"
                            onClick={() => handleCopyLink(`row_${user.id}`, marcenariaUrl)}
                            title="Copiar Link da Marcenaria para enviar ao usuário"
                            className="p-1.5 rounded-lg bg-slate-800/80 hover:bg-cyan-500/20 text-slate-400 hover:text-cyan-300 transition-colors cursor-pointer"
                          >
                            {copiedLinkKey === `row_${user.id}` ? (
                              <Check className="w-4 h-4 text-emerald-400" />
                            ) : (
                              <Link2 className="w-4 h-4" />
                            )}
                          </button>
                        )}
                        {user.couponCode && (
                          <button
                            type="button"
                            onClick={() => copyAffiliateLink(user.couponCode!)}
                            title="Copiar Link de Afiliado"
                            className="p-1.5 rounded-lg bg-slate-800/80 hover:bg-indigo-600/20 text-slate-400 hover:text-indigo-400 transition-colors cursor-pointer"
                          >
                            <Share2 className="w-4 h-4" />
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => openEditModal(user)}
                          title="Editar dados, função ou perfil vinculado"
                          className="p-1.5 rounded-lg bg-slate-800/80 hover:bg-indigo-500/20 text-slate-400 hover:text-indigo-300 transition-colors cursor-pointer"
                        >
                          <Pencil className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteUser(user.id, user.name)}
                          title="Excluir acesso da Whitelist"
                          className="p-1.5 rounded-lg bg-slate-800/80 hover:bg-rose-500/20 text-slate-400 hover:text-rose-400 transition-colors cursor-pointer"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          </>
        )}
      </div>

      {/* Modal de Criação / Edição de Login Google */}
      {showAddModal && (
        <div className="fixed inset-0 z-[70] bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-lg bg-slate-900 border border-slate-800 rounded-3xl p-6 shadow-2xl relative space-y-5 animate-in zoom-in-95 duration-200 max-h-[90vh] overflow-y-auto">
            <button
              type="button"
              onClick={() => {
                setShowAddModal(false);
                setEditingUser(null);
              }}
              className="absolute top-5 right-5 p-1.5 rounded-full text-slate-400 hover:text-white hover:bg-slate-800 transition-colors cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>

            <div className="flex items-center gap-3">
              <div className="w-11 h-11 rounded-2xl bg-indigo-600/20 text-indigo-400 flex items-center justify-center shrink-0">
                <UserPlus className="w-6 h-6" />
              </div>
              <div>
                <h3 className="text-base font-bold text-white">
                  {editingUser ? "Editar Login Google" : "Criar Login de Acesso com Google"}
                </h3>
                <p className="text-xs text-slate-400">
                  Autorize o e-mail Google para entrar com 1 clique na Marcenaria, Admin ou Vendedor
                </p>
              </div>
            </div>

            <form onSubmit={handleSaveUser} className="space-y-4 pt-2">
              {/* E-mail do Google */}
              <div>
                <label className="block text-xs font-bold text-slate-300 mb-1.5">
                  E-mail da Conta Google <span className="text-rose-400">*</span>
                </label>
                <input
                  type="email"
                  required
                  placeholder="operador@gmail.com"
                  value={formEmail}
                  onChange={(e) => setFormEmail(e.target.value)}
                  className="w-full px-3.5 py-2.5 bg-slate-950 border border-slate-800 rounded-xl text-xs text-white placeholder-slate-500 focus:outline-none focus:border-indigo-500"
                />
                <span className="text-[11px] text-slate-500 mt-1 block">
                  A pessoa clicará em &quot;Entrar com Conta Google&quot; e escolherá esta conta sem digitar senha.
                </span>
              </div>

              {/* Nome Completo */}
              <div>
                <label className="block text-xs font-bold text-slate-300 mb-1.5">Nome de Exibição</label>
                <input
                  type="text"
                  placeholder="Ex: Paulo Marceneiro"
                  value={formName}
                  onChange={(e) => setFormName(e.target.value)}
                  className="w-full px-3.5 py-2.5 bg-slate-950 border border-slate-800 rounded-xl text-xs text-white placeholder-slate-500 focus:outline-none focus:border-indigo-500"
                />
              </div>

              {/* Cargo / Role */}
              <div>
                <label className="block text-xs font-bold text-slate-300 mb-1.5">Nível / Área de Acesso</label>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  <label
                    className={`p-3 rounded-xl border flex items-center gap-2.5 cursor-pointer transition-all ${
                      formRole === "production"
                        ? "bg-emerald-500/15 border-emerald-400/60 text-emerald-200"
                        : "bg-slate-950 border-slate-800 text-slate-400 hover:border-slate-700"
                    }`}
                  >
                    <input
                      type="radio"
                      name="role"
                      value="production"
                      checked={formRole === "production"}
                      onChange={() => setFormRole("production")}
                      className="hidden"
                    />
                    <Wrench className="w-4 h-4 shrink-0 text-emerald-400" />
                    <div>
                      <div className="text-xs font-bold">Marcenaria CNC</div>
                      <div className="text-[10px] opacity-80">Só /producao (dobras próprias)</div>
                    </div>
                  </label>

                  <label
                    className={`p-3 rounded-xl border flex items-center gap-2.5 cursor-pointer transition-all ${
                      formRole === "admin"
                        ? "bg-indigo-500/15 border-indigo-400/60 text-indigo-200"
                        : "bg-slate-950 border-slate-800 text-slate-400 hover:border-slate-700"
                    }`}
                  >
                    <input
                      type="radio"
                      name="role"
                      value="admin"
                      checked={formRole === "admin"}
                      onChange={() => setFormRole("admin")}
                      className="hidden"
                    />
                    <Shield className="w-4 h-4 shrink-0 text-indigo-400" />
                    <div>
                      <div className="text-xs font-bold">Admin Geral</div>
                      <div className="text-[10px] opacity-80">Acessa /admin e /producao</div>
                    </div>
                  </label>

                  <label
                    className={`p-3 rounded-xl border flex items-center gap-2.5 cursor-pointer transition-all ${
                      formRole === "seller"
                        ? "bg-cyan-500/15 border-cyan-400/60 text-cyan-200"
                        : "bg-slate-950 border-slate-800 text-slate-400 hover:border-slate-700"
                    }`}
                  >
                    <input
                      type="radio"
                      name="role"
                      value="seller"
                      checked={formRole === "seller"}
                      onChange={() => setFormRole("seller")}
                      className="hidden"
                    />
                    <Tag className="w-4 h-4 shrink-0 text-cyan-400" />
                    <div>
                      <div className="text-xs font-bold">Vendedor</div>
                      <div className="text-[10px] opacity-80">Portal /vendedor + cupom</div>
                    </div>
                  </label>
                </div>
              </div>

              {(formRole === "production" || formRole === "admin") && workshopProfiles.length > 0 && (
                <div className="p-3.5 rounded-2xl bg-slate-950/70 border border-slate-800 space-y-2">
                  <label className="block text-xs font-bold text-cyan-300">
                    Vincular Dobras Pessoais a um Login da Bancada (Opcional)
                  </label>
                  <select
                    value={formLinkedWorkshop}
                    onChange={(e) => setFormLinkedWorkshop(e.target.value)}
                    className="w-full px-3 py-2 bg-slate-900 border border-slate-700 rounded-xl text-xs text-white focus:outline-none focus:border-cyan-500"
                  >
                    <option value="">Sem vínculo — usar dobras exclusivas deste e-mail Google</option>
                    {workshopProfiles.map((wp) => (
                      <option key={wp.id} value={wp.username}>
                        {wp.displayName} (@{wp.username})
                      </option>
                    ))}
                  </select>
                  <p className="text-[10px] text-slate-400">
                    Útil se o mesmo operador entrar às vezes pelo Google no celular e às vezes pelo usuário na bancada.
                  </p>
                </div>
              )}

              {/* Configurações de Vendedor */}
              {formRole === "seller" && (
                <div className="p-4 rounded-2xl bg-slate-950/60 border border-slate-800/80 space-y-3">
                  <div className="text-xs font-bold text-cyan-400 flex items-center gap-1.5">
                    <Tag className="w-3.5 h-3.5" />
                    <span>Configurações do Cupom & Repasse</span>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-300 mb-1">
                      Código do Cupom de Desconto <span className="text-rose-400">*</span>
                    </label>
                    <input
                      type="text"
                      required
                      placeholder="Ex: CARLOS10"
                      value={formCoupon}
                      onChange={(e) => setFormCoupon(e.target.value.toUpperCase())}
                      className="w-full px-3.5 py-2 bg-slate-900 border border-slate-800 rounded-xl text-xs font-mono font-bold text-emerald-400 placeholder-slate-600 uppercase focus:outline-none focus:border-cyan-500"
                    />
                  </div>

                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-semibold text-slate-300 mb-1">
                        % Desconto no Gabinete
                      </label>
                      <div className="relative">
                        <input
                          type="number"
                          min="1"
                          max="50"
                          value={formDiscount}
                          onChange={(e) => setFormDiscount(e.target.value)}
                          className="w-full px-3.5 py-2 bg-slate-900 border border-slate-800 rounded-xl text-xs text-white focus:outline-none focus:border-cyan-500"
                        />
                        <span className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-500 text-xs font-bold">
                          %
                        </span>
                      </div>
                    </div>

                    <div>
                      <label className="block text-xs font-semibold text-slate-300 mb-1">
                        % Comissão do Vendedor
                      </label>
                      <div className="relative">
                        <input
                          type="number"
                          min="1"
                          max="50"
                          value={formCommission}
                          onChange={(e) => setFormCommission(e.target.value)}
                          className="w-full px-3.5 py-2 bg-slate-900 border border-slate-800 rounded-xl text-xs text-white focus:outline-none focus:border-cyan-500"
                        />
                        <span className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-500 text-xs font-bold">
                          %
                        </span>
                      </div>
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-300 mb-1">
                      Chave PIX do Vendedor (para repasses)
                    </label>
                    <input
                      type="text"
                      placeholder="CPF, CNPJ, Telefone ou E-mail PIX"
                      value={formPix}
                      onChange={(e) => setFormPix(e.target.value)}
                      className="w-full px-3.5 py-2 bg-slate-900 border border-slate-800 rounded-xl text-xs text-white placeholder-slate-600 focus:outline-none focus:border-cyan-500"
                    />
                  </div>
                </div>
              )}

              {formError && (
                <div className="p-3 bg-rose-500/10 border border-rose-500/30 rounded-xl text-rose-400 text-xs flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>{formError}</span>
                </div>
              )}

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => {
                    setShowAddModal(false);
                    setEditingUser(null);
                  }}
                  className="px-4 py-2.5 rounded-xl text-slate-400 hover:text-white text-xs font-semibold hover:bg-slate-800 transition-colors cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={isSubmitting}
                  className="px-5 py-2.5 bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-bold rounded-xl transition-all shadow-md shadow-indigo-600/20 flex items-center gap-2 cursor-pointer disabled:opacity-50"
                >
                  {isSubmitting ? (
                    <>
                      <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                      <span>Salvando...</span>
                    </>
                  ) : (
                    <span>{editingUser ? "Salvar Alterações" : "Salvar Login Google"}</span>
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
