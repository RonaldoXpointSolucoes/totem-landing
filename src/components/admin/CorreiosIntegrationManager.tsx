"use client";

import React, { useEffect, useRef, useState } from "react";
import Link from "next/link";
import {
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  ExternalLink,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  PlugZap,
  RefreshCw,
  Server,
  Settings,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  XCircle,
} from "lucide-react";

const CWS_ACCESS_TOKEN_URL = "https://cws.correios.com.br/acesso-componentes";

interface ValidationStep {
  step: number;
  key: "credentials" | "token_auth" | "live_communication";
  title: string;
  status: "ok" | "error";
  durationMs: number;
  endpoint?: string;
  httpStatus?: number;
  detail: string;
}

export interface CorreiosConfigStatus {
  senderName: string;
  cnpj: string;
  contractNumber: string;
  postcardNumber: string;
  agency: string;
  cwsUser: string;
  cwsCanonicalIdCorreios?: string;
  hasCwsPassword: boolean;
  cwsPasswordLen: number;
  cwsPasswordHint: string;
  cwsIsVerified: boolean;
  cwsLastVerifiedAt?: string;
  cwsAuthorizedApis?: number[];
  senderAddress?: {
    cep: string;
    city: string;
    state: string;
  };
}

interface CorreiosIntegrationManagerProps {
  standalone?: boolean;
  onGoToOrders?: () => void;
  onValidated?: (cfg: CorreiosConfigStatus) => void;
}

export function CorreiosIntegrationManager({
  standalone = false,
  onGoToOrders,
  onValidated,
}: CorreiosIntegrationManagerProps) {
  const [loading, setLoading] = useState(true);
  const [validating, setValidating] = useState(false);
  const [clearing, setClearing] = useState(false);
  const [isEditingKey, setIsEditingKey] = useState(false);
  const [showContractFields, setShowContractFields] = useState(false);
  const [showPassword, setShowPassword] = useState(false);

  const [status, setStatus] = useState<CorreiosConfigStatus | null>(null);
  const [cwsUser, setCwsUser] = useState("11040282000177");
  const [cwsPassword, setCwsPassword] = useState("");
  const [contractNumber, setContractNumber] = useState("9912722993");
  const [postcardNumber, setPostcardNumber] = useState("0079659128");

  const [validationResult, setValidationResult] = useState<{
    ok: boolean;
    persistedToAppwrite?: boolean;
    message: string;
    error?: string;
    diagnosticHint?: string;
    statusCode?: number;
    canonicalIdCorreios?: string;
    authorizedApis?: number[];
    expiresAt?: string;
    checks: ValidationStep[];
  } | null>(null);

  const keyInputRef = useRef<HTMLInputElement | null>(null);

  const loadConfigStatus = async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/admin/correios/config", { cache: "no-store" });
      const json = await res.json();
      if (res.ok && json.ok && json.contractConfig) {
        const cfg: CorreiosConfigStatus = json.contractConfig;
        setStatus(cfg);
        setCwsUser(cfg.cwsUser || cfg.cnpj || "11040282000177");
        setContractNumber(cfg.contractNumber || "9912722993");
        setPostcardNumber(cfg.postcardNumber || "0079659128");
        setIsEditingKey(!cfg.cwsIsVerified);
      } else {
        setValidationResult({
          ok: false,
          message: json.error || "Não foi possível carregar o status da integração Correios.",
          checks: [],
        });
      }
    } catch (err: any) {
      setValidationResult({
        ok: false,
        message: "Erro de comunicação ao ler configurações: " + (err?.message || "Erro de rede"),
        checks: [],
      });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadConfigStatus();
  }, []);

  const handleValidate = async (useStoredKey: boolean) => {
    if (!useStoredKey && !cwsPassword.trim()) {
      setValidationResult({
        ok: false,
        message: "Cole o Código de Acesso à API (Token CWS) no campo destacado antes de testar.",
        checks: [
          {
            step: 1,
            key: "credentials",
            title: "1. Conferência dos Dados Informados",
            status: "error",
            durationMs: 0,
            detail: "O campo Código de Acesso à API está vazio.",
          },
        ],
      });
      setTimeout(() => keyInputRef.current?.focus(), 60);
      return;
    }

    setValidating(true);
    setValidationResult(null);
    try {
      const res = await fetch("/api/admin/correios/validate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(
          useStoredKey
            ? { useStoredKey: true }
            : {
                useStoredKey: false,
                cwsUser: cwsUser.trim(),
                cwsPassword: cwsPassword.trim(),
                contractNumber: contractNumber.trim(),
                postcardNumber: postcardNumber.trim(),
              }
        ),
      });
      const json = await res.json();

      if (json.contractConfig) {
        const cfg: CorreiosConfigStatus = json.contractConfig;
        setStatus(cfg);
        setCwsUser(cfg.cwsUser || cwsUser);
        setContractNumber(cfg.contractNumber || contractNumber);
        setPostcardNumber(cfg.postcardNumber || postcardNumber);
        if (json.ok && cfg.cwsIsVerified) {
          setCwsPassword("");
          setIsEditingKey(false);
          if (onValidated) onValidated(cfg);
        }
      }

      setValidationResult({
        ok: Boolean(json.ok),
        persistedToAppwrite: Boolean(json.persistedToAppwrite),
        message: json.message || json.error || "Validação concluída.",
        error: json.error,
        diagnosticHint: json.diagnosticHint,
        statusCode: json.statusCode,
        canonicalIdCorreios: json.canonicalIdCorreios,
        authorizedApis: Array.isArray(json.authorizedApis) ? json.authorizedApis : undefined,
        expiresAt: json.expiresAt,
        checks: Array.isArray(json.checks) ? json.checks : [],
      });
    } catch (err: any) {
      setValidationResult({
        ok: false,
        message: "Erro ao chamar a rota exclusiva de validação: " + (err?.message || "Erro de rede"),
        checks: [],
      });
    } finally {
      setValidating(false);
    }
  };

  const handleClearKey = async () => {
    setClearing(true);
    try {
      const res = await fetch("/api/admin/correios/config", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "clear_key" }),
      });
      const json = await res.json();
      if (json.ok && json.contractConfig) {
        setStatus(json.contractConfig);
        setCwsPassword("");
        setIsEditingKey(true);
        setValidationResult(null);
      }
    } finally {
      setClearing(false);
    }
  };

  const isVerifiedPermanent = Boolean(status?.cwsIsVerified && status?.hasCwsPassword);

  const formattedLastVerified = (() => {
    if (!status?.cwsLastVerifiedAt) return "Recém homologada";
    try {
      return new Date(status.cwsLastVerifiedAt).toLocaleString("pt-BR");
    } catch {
      return status.cwsLastVerifiedAt;
    }
  })();

  return (
    <div className="max-w-5xl mx-auto space-y-5 text-slate-900">
      {/* Navegação Superior (quando acessada na rota dedicada /admin/correios) */}
      {standalone && (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Link
            href="/admin?tab=orders"
            className="min-h-[42px] px-4 py-2 rounded-xl bg-white hover:bg-slate-100 border border-slate-200 text-slate-700 font-bold text-xs sm:text-sm inline-flex items-center gap-2 shadow-sm transition-colors"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Voltar ao Painel Administrativo</span>
          </Link>
          <span className="px-3 py-1.5 rounded-xl bg-slate-100 border border-slate-200 font-mono text-[11px] text-slate-600">
            Rota Exclusiva: <strong className="text-slate-900">/api/admin/correios/validate</strong>
          </span>
        </div>
      )}

      {/* Hero de Status Permanente */}
      <div
        className={`rounded-3xl border-2 p-5 sm:p-6 bg-white shadow-sm flex flex-col md:flex-row md:items-center justify-between gap-4 ${
          isVerifiedPermanent ? "border-emerald-300" : "border-amber-300"
        }`}
      >
        <div className="flex items-start gap-4">
          <div
            className={`w-12 h-12 rounded-2xl flex items-center justify-center shrink-0 shadow-sm ${
              isVerifiedPermanent
                ? "bg-emerald-600 text-white"
                : "bg-amber-400 text-slate-950"
            }`}
          >
            {isVerifiedPermanent ? (
              <ShieldCheck className="w-6 h-6" />
            ) : (
              <KeyRound className="w-6 h-6" />
            )}
          </div>
          <div className="space-y-1">
            <div className="flex items-center gap-2 flex-wrap">
              <h1 className="text-lg sm:text-xl font-black text-slate-900 tracking-tight">
                Integração Oficial Correios (CWS)
              </h1>
              {loading ? (
                <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-slate-100 text-slate-600">
                  Verificando...
                </span>
              ) : isVerifiedPermanent ? (
                <span className="px-2.5 py-0.5 rounded-full text-[11px] font-black uppercase bg-emerald-100 text-emerald-800 border border-emerald-200">
                  Validada &amp; Permanente
                </span>
              ) : (
                <span className="px-2.5 py-0.5 rounded-full text-[11px] font-black uppercase bg-amber-100 text-amber-900 border border-amber-300">
                  Aguardando Validação Única
                </span>
              )}
            </div>
            <p className="text-xs sm:text-sm text-slate-600 leading-relaxed max-w-2xl">
              {isVerifiedPermanent
                ? "Sua chave CWS já foi validada em comunicação ao vivo e gravada com segurança no banco Appwrite. Você nunca mais precisará informar esta chave nas cotações ou etiquetas."
                : "Tela exclusiva para configurar e testar sua chave dos Correios em rota dedicada. Assim que validada, ela fica salva em definitivo e não será solicitada novamente."}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {!standalone && (
            <Link
              href="/admin/correios"
              className="min-h-[42px] px-3.5 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 border border-slate-200 text-slate-700 font-bold text-xs inline-flex items-center gap-1.5"
              title="Abrir esta tela em página dedicada"
            >
              <span>Abrir em Tela Dedicada</span>
              <ExternalLink className="w-3.5 h-3.5" />
            </Link>
          )}
          {onGoToOrders ? (
            <button
              type="button"
              onClick={onGoToOrders}
              className="min-h-[42px] px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 active:scale-95 text-white font-black text-xs inline-flex items-center gap-1.5 cursor-pointer"
            >
              <span>Ir para Pedidos &amp; Etiquetas</span>
              <ArrowRight className="w-4 h-4" />
            </button>
          ) : (
            <Link
              href="/admin?tab=orders"
              className="min-h-[42px] px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-black text-xs inline-flex items-center gap-1.5"
            >
              <span>Ir para Pedidos &amp; Etiquetas</span>
              <ArrowRight className="w-4 h-4" />
            </Link>
          )}
        </div>
      </div>

      {loading ? (
        <div className="bg-white border border-slate-200 rounded-3xl p-12 text-center space-y-3 shadow-sm">
          <RefreshCw className="w-8 h-8 text-amber-500 animate-spin mx-auto" />
          <p className="text-sm font-semibold text-slate-600">
            Consultando estado salvo no servidor e Appwrite...
          </p>
        </div>
      ) : (
        <>
          {/* MODO A: CHAVE JÁ VALIDADA (TRAVADA, SEM SOLICITAR NOVAMENTE) */}
          {isVerifiedPermanent && !isEditingKey && status && (
            <div className="bg-white border border-emerald-200 rounded-3xl p-5 sm:p-6 shadow-sm space-y-5">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-200 pb-4">
                <div className="flex items-center gap-2.5">
                  <Lock className="w-5 h-5 text-emerald-600 shrink-0" />
                  <div>
                    <h2 className="text-base font-black text-slate-900">
                      Credencial Bloqueada e Pronta para Uso Contínuo
                    </h2>
                    <p className="text-xs text-slate-600">
                      Cotação ao vivo no Checkout e Pré-Postagem/Etiquetas no Admin utilizam automaticamente esta credencial.
                    </p>
                  </div>
                </div>
                <span className="px-3 py-1 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-extrabold self-start sm:self-center">
                  ✓ Não precisa informar novamente
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                <div className="p-3.5 rounded-2xl bg-slate-50 border border-slate-200 space-y-1">
                  <span className="text-[10px] font-black uppercase text-slate-500">
                    Chave API Armazenada
                  </span>
                  <div className="font-mono text-sm font-black text-slate-900">
                    {status.cwsPasswordHint || "••••••••••••"}
                  </div>
                  <div className="text-[11px] text-emerald-700 font-semibold">
                    Salva com segurança ({status.cwsPasswordLen} chars)
                  </div>
                </div>

                <div className="p-3.5 rounded-2xl bg-slate-50 border border-slate-200 space-y-1">
                  <span className="text-[10px] font-black uppercase text-slate-500">
                    Usuário Validado (idCorreios)
                  </span>
                  <div className="font-mono text-sm font-black text-slate-900 truncate">
                    {status.cwsCanonicalIdCorreios || status.cwsUser}
                  </div>
                  <div className="text-[11px] text-slate-500">Login Meu Correios ativo</div>
                </div>

                <div className="p-3.5 rounded-2xl bg-slate-50 border border-slate-200 space-y-1">
                  <span className="text-[10px] font-black uppercase text-slate-500">
                    Contrato &amp; Cartão
                  </span>
                  <div className="font-mono text-sm font-black text-slate-900">
                    {status.contractNumber}
                  </div>
                  <div className="text-[11px] font-mono text-slate-600">
                    Cartão: {status.postcardNumber}
                  </div>
                </div>

                <div className="p-3.5 rounded-2xl bg-slate-50 border border-slate-200 space-y-1">
                  <span className="text-[10px] font-black uppercase text-slate-500">
                    Última Homologação Ao Vivo
                  </span>
                  <div className="text-xs font-black text-slate-900">{formattedLastVerified}</div>
                  <div className="text-[11px] text-slate-600">
                    {status.cwsAuthorizedApis && status.cwsAuthorizedApis.length > 0
                      ? `${status.cwsAuthorizedApis.length} APIs autorizadas`
                      : "Token + Pré-Postagem OK"}
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                <button
                  type="button"
                  disabled={validating || clearing}
                  onClick={() => void handleValidate(true)}
                  className="min-h-[48px] px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 active:scale-95 text-white font-black text-xs sm:text-sm inline-flex items-center justify-center gap-2 shadow-md shadow-emerald-600/20 cursor-pointer disabled:opacity-50"
                >
                  <RefreshCw className={`w-4 h-4 ${validating ? "animate-spin" : ""}`} />
                  <span>
                    {validating
                      ? "Validando Comunicação Ao Vivo..."
                      : "Testar Comunicação Agora (Sem Digitar Chave)"}
                  </span>
                </button>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={validating || clearing}
                    onClick={() => {
                      setIsEditingKey(true);
                      setTimeout(() => keyInputRef.current?.focus(), 80);
                    }}
                    className="min-h-[44px] px-4 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 border border-slate-300 text-slate-800 font-bold text-xs inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <KeyRound className="w-4 h-4" />
                    <span>Substituir Chave API</span>
                  </button>

                  <button
                    type="button"
                    disabled={validating || clearing}
                    onClick={handleClearKey}
                    className="min-h-[44px] px-3.5 py-2 rounded-xl bg-rose-50 hover:bg-rose-100 border border-rose-200 text-rose-700 font-bold text-xs inline-flex items-center gap-1.5 cursor-pointer"
                    title="Remover chave armazenada"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>{clearing ? "Removendo..." : "Limpar Chave"}</span>
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* MODO B: TELA EXCLUSIVA DE CADASTRO & VALIDAÇÃO INICIAL DA CHAVE */}
          {(!isVerifiedPermanent || isEditingKey) && (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
              {/* Guia Direto do Portal CWS */}
              <div className="lg:col-span-5 bg-white border border-slate-200 rounded-3xl p-5 sm:p-6 shadow-sm flex flex-col justify-between space-y-5">
                <div className="space-y-4">
                  <div className="flex items-center justify-between">
                    <span className="px-2.5 py-1 rounded-lg bg-blue-50 text-blue-700 border border-blue-200 font-black text-[11px] uppercase">
                      Passo 1 • Portal Oficial
                    </span>
                    <Server className="w-4 h-4 text-blue-600" />
                  </div>

                  <div>
                    <h2 className="text-base font-black text-slate-900">
                      Onde gerar o Código de Acesso (Token CWS)
                    </h2>
                    <p className="text-xs text-slate-600 mt-1 leading-relaxed">
                      O código deve ser copiado diretamente de{" "}
                      <strong className="text-slate-900">cws.correios.com.br</strong> na aba{" "}
                      <strong className="text-slate-900">Gestão de Acesso a API&apos;s</strong>.
                    </p>
                  </div>

                  <div className="p-3.5 rounded-2xl bg-amber-50 border border-amber-300 space-y-2 text-xs text-amber-950">
                    <div className="font-black flex items-center gap-1.5 text-amber-900">
                      <ShieldAlert className="w-4 h-4 text-amber-700 shrink-0" />
                      <span>Evite Erro 401 (Leia antes de colar):</span>
                    </div>
                    <ul className="space-y-1.5 list-disc list-inside leading-relaxed text-[11px]">
                      <li>
                        <strong>Usuário (`idCorreios`):</strong> Confira no topo direito de{" "}
                        <code>cws.correios.com.br</code> qual login você usou para entrar — muitas vezes é o{" "}
                        <strong>CPF do administrador</strong> ou usuário Meu Correios, e não o CNPJ!
                      </li>
                      <li>
                        <strong>Chave API ≠ Senha do Site:</strong> Cole o{" "}
                        <strong>Código de Acesso à API</strong> gerado para APIs{" "}
                        <strong>34 (Preço)</strong>, <strong>35 (Prazo)</strong> e{" "}
                        <strong>36 (Pré-Postagem)</strong>.
                      </li>
                    </ul>
                  </div>
                </div>

                <a
                  href={CWS_ACCESS_TOKEN_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="min-h-[48px] w-full px-4 py-3 rounded-xl bg-blue-600 hover:bg-blue-700 active:scale-95 text-white font-black text-xs sm:text-sm inline-flex items-center justify-center gap-2 shadow-md shadow-blue-600/20 transition-all"
                >
                  <span>Abrir Portal CWS Correios (Gerar Chave)</span>
                  <ExternalLink className="w-4 h-4 shrink-0" />
                </a>
              </div>

              {/* Formulário Exclusivo da Chave & Validação */}
              <div className="lg:col-span-7 bg-white border-2 border-amber-300 rounded-3xl p-5 sm:p-6 shadow-sm space-y-4">
                <div className="flex items-center justify-between flex-wrap gap-2">
                  <span className="px-2.5 py-1 rounded-lg bg-amber-100 text-amber-900 border border-amber-300 font-black text-[11px] uppercase">
                    Passo 2 • Validar na Rota Exclusiva
                  </span>
                  <span className="font-mono text-[11px] text-slate-500">
                    POST /api/admin/correios/validate
                  </span>
                </div>

                <div>
                  <h2 className="text-base font-black text-slate-900">
                    Informar Credencial &amp; Testar Comunicação Real
                  </h2>
                  <p className="text-xs text-slate-600 mt-0.5">
                    A chave só será salva em definitivo depois que os Correios aprovarem a autenticação e responderem ao teste ao vivo.
                  </p>
                </div>

                <div className="space-y-4">
                  <div>
                    <label className="block text-xs font-bold text-slate-800 mb-1.5">
                      Usuário Meu Correios (idCorreios) *
                    </label>
                    <input
                      type="text"
                      value={cwsUser}
                      onChange={(e) => setCwsUser(e.target.value)}
                      placeholder="Ex: CPF, login Meu Correios ou CNPJ 11040282000177"
                      className="w-full min-h-[46px] bg-slate-50 focus:bg-white border border-slate-300 focus:border-blue-600 rounded-xl px-4 py-2.5 text-slate-900 font-mono text-sm outline-none transition-colors"
                    />
                  </div>

                  <div className="p-4 rounded-2xl bg-amber-50/70 border border-amber-300 space-y-2">
                    <label className="text-xs font-black text-slate-900 flex items-center gap-1.5">
                      <KeyRound className="w-4 h-4 text-amber-700" />
                      <span>Código de Acesso à API (Token CWS) *</span>
                    </label>
                    <div className="flex items-center gap-2">
                      <input
                        ref={keyInputRef}
                        type={showPassword ? "text" : "password"}
                        value={cwsPassword}
                        onChange={(e) => setCwsPassword(e.target.value)}
                        placeholder="Cole aqui o Código de Acesso gerado em cws.correios.com.br"
                        className="w-full min-h-[48px] bg-white border-2 border-amber-400 focus:border-blue-600 rounded-xl px-4 py-2.5 text-slate-900 font-mono text-sm outline-none shadow-sm"
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword((prev) => !prev)}
                        className="min-w-[48px] min-h-[48px] rounded-xl bg-white hover:bg-slate-100 text-slate-700 border border-slate-300 flex items-center justify-center shrink-0 cursor-pointer"
                        title={showPassword ? "Ocultar chave" : "Mostrar chave"}
                        aria-label={showPassword ? "Ocultar chave" : "Mostrar chave"}
                      >
                        {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>
                  </div>

                  {/* Contrato / Cartão recolhível */}
                  <div className="border border-slate-200 rounded-2xl overflow-hidden bg-slate-50">
                    <button
                      type="button"
                      onClick={() => setShowContractFields((prev) => !prev)}
                      className="w-full px-3.5 py-2.5 flex items-center justify-between text-xs font-bold text-slate-700 hover:bg-slate-100 cursor-pointer"
                    >
                      <span className="flex items-center gap-2">
                        <Settings className="w-3.5 h-3.5 text-slate-500" />
                        <span>
                          Contrato <strong className="font-mono text-slate-900">{contractNumber}</strong> • Cartão{" "}
                          <strong className="font-mono text-slate-900">{postcardNumber}</strong>
                        </span>
                      </span>
                      <span className="inline-flex items-center gap-1 text-slate-500">
                        <span>{showContractFields ? "Ocultar" : "Editar Contrato/Cartão"}</span>
                        {showContractFields ? (
                          <ChevronUp className="w-4 h-4" />
                        ) : (
                          <ChevronDown className="w-4 h-4" />
                        )}
                      </span>
                    </button>

                    {showContractFields && (
                      <div className="p-3.5 pt-2 border-t border-slate-200 grid grid-cols-1 sm:grid-cols-2 gap-3 bg-white">
                        <div>
                          <label className="block text-[10px] font-bold uppercase text-slate-600 mb-1">
                            Contrato AG
                          </label>
                          <input
                            type="text"
                            value={contractNumber}
                            onChange={(e) => setContractNumber(e.target.value)}
                            className="w-full min-h-[40px] bg-slate-50 border border-slate-300 rounded-xl px-3 py-2 text-slate-900 font-mono text-xs"
                          />
                        </div>
                        <div>
                          <label className="block text-[10px] font-bold uppercase text-slate-600 mb-1">
                            Cartão de Postagem
                          </label>
                          <input
                            type="text"
                            value={postcardNumber}
                            onChange={(e) => setPostcardNumber(e.target.value)}
                            className="w-full min-h-[40px] bg-slate-50 border border-slate-300 rounded-xl px-3 py-2 text-slate-900 font-mono text-xs"
                          />
                        </div>
                      </div>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-2.5 pt-1">
                    <button
                      type="button"
                      disabled={validating}
                      onClick={() => void handleValidate(false)}
                      className="flex-1 min-h-[52px] px-5 py-3 rounded-xl bg-amber-400 hover:bg-amber-300 active:scale-95 text-slate-950 font-black text-sm flex items-center justify-center gap-2 shadow-md shadow-amber-400/25 cursor-pointer disabled:opacity-50"
                    >
                      {validating ? (
                        <>
                          <RefreshCw className="w-4 h-4 animate-spin" />
                          <span>Validando Comunicação nos Correios...</span>
                        </>
                      ) : (
                        <>
                          <PlugZap className="w-4 h-4" />
                          <span>Validar Comunicação &amp; Salvar Chave em Definitivo</span>
                        </>
                      )}
                    </button>

                    {isEditingKey && isVerifiedPermanent && (
                      <button
                        type="button"
                        onClick={() => {
                          setIsEditingKey(false);
                          setCwsPassword("");
                        }}
                        className="min-h-[52px] px-4 py-3 rounded-xl bg-slate-100 hover:bg-slate-200 border border-slate-300 text-slate-800 font-bold text-xs cursor-pointer"
                      >
                        Cancelar
                      </button>
                    )}
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* RESULTADO DETALHADO DA ROTA EXCLUSIVA DE VALIDAÇÃO */}
          {validationResult && (
            <div
              className={`bg-white border-2 rounded-3xl p-5 sm:p-6 shadow-sm space-y-4 ${
                validationResult.ok ? "border-emerald-300" : "border-rose-300"
              }`}
            >
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-slate-200 pb-3">
                <div className="flex items-center gap-2.5">
                  {validationResult.ok ? (
                    <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0" />
                  ) : (
                    <XCircle className="w-5 h-5 text-rose-600 shrink-0" />
                  )}
                  <h3 className="text-sm sm:text-base font-black text-slate-900">
                    {validationResult.ok
                      ? "Comunicação Validada & Chave Salva em Definitivo!"
                      : "Falha ao Validar Comunicação com os Correios CWS"}
                  </h3>
                </div>
                {validationResult.statusCode && (
                  <span
                    className={`px-2.5 py-1 rounded-lg font-mono text-xs font-bold self-start sm:self-center ${
                      validationResult.ok
                        ? "bg-emerald-100 text-emerald-800"
                        : "bg-rose-100 text-rose-800"
                    }`}
                  >
                    HTTP {validationResult.statusCode}
                  </span>
                )}
              </div>

              <p
                className={`text-xs sm:text-sm font-semibold leading-relaxed ${
                  validationResult.ok ? "text-emerald-900" : "text-rose-900"
                }`}
              >
                {validationResult.message}
              </p>

              {validationResult.diagnosticHint && (
                <div className="p-3.5 rounded-2xl bg-amber-50 border border-amber-300 text-xs text-amber-950 leading-relaxed">
                  <strong>💡 Diagnóstico Automático:</strong> {validationResult.diagnosticHint}
                </div>
              )}

              {validationResult.checks && validationResult.checks.length > 0 && (
                <div className="space-y-2">
                  {validationResult.checks.map((c) => (
                    <div
                      key={c.step}
                      className={`p-3 rounded-2xl border flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs ${
                        c.status === "ok"
                          ? "bg-emerald-50/50 border-emerald-200 text-slate-900"
                          : "bg-rose-50/60 border-rose-200 text-rose-950"
                      }`}
                    >
                      <div className="space-y-0.5 min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          {c.status === "ok" ? (
                            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                          ) : (
                            <XCircle className="w-4 h-4 text-rose-600 shrink-0" />
                          )}
                          <span className="font-extrabold">{c.title}</span>
                          {c.httpStatus && (
                            <span className="px-1.5 py-0.5 rounded bg-white border border-slate-200 font-mono text-[10px]">
                              HTTP {c.httpStatus}
                            </span>
                          )}
                        </div>
                        <p className="text-[11px] text-slate-700 pl-6 break-words">{c.detail}</p>
                      </div>
                      <span className="text-[11px] font-mono text-slate-500 pl-6 sm:pl-0 shrink-0">
                        {c.durationMs}ms
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </>
      )}
    </div>
  );
}
