"use client";

import React, { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { KeyRound, Lock, ShieldCheck, ArrowLeft } from "lucide-react";
import { GoogleLoginButton } from "@/components/auth/GoogleLoginButton";

export interface StandaloneAdminAuthGateProps {
  title?: string;
  subtitle?: string;
  returnTo?: string;
  submitLabel?: string;
  altLoginHref?: string;
  altLoginLabel?: string;
  accentScheme?: "amber" | "indigo";
}

export function CorreiosStandaloneAuthGate({
  title = "Acesso Administrativo — Correios CWS",
  subtitle = "Autentique-se para gerenciar e validar a chave API dos Correios.",
  returnTo = "/admin/correios",
  submitLabel = "Entrar na Configuração Correios",
  altLoginHref = "/admin?tab=correios",
  altLoginLabel = "Entrar com Google no Admin",
  accentScheme = "amber",
}: StandaloneAdminAuthGateProps) {
  const router = useRouter();
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const isIndigo = accentScheme === "indigo";

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError("");
    try {
      const res = await fetch("/api/admin/auth", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ password }),
      });
      const json = await res.json();
      if (res.ok && json.ok) {
        router.refresh();
      } else {
        setError(json.error || "Senha administrativa inválida.");
      }
    } catch {
      setError("Erro ao autenticar.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 flex items-center justify-center p-4 text-slate-900">
      <div className="w-full max-w-md bg-white border border-slate-200 rounded-3xl p-6 shadow-xl space-y-5">
        <div className="flex items-center gap-3">
          <div
            className={`w-11 h-11 rounded-2xl flex items-center justify-center shrink-0 shadow-sm ${
              isIndigo
                ? "bg-indigo-600 text-white"
                : "bg-amber-400 text-slate-950"
            }`}
          >
            {isIndigo ? (
              <ShieldCheck className="w-6 h-6" />
            ) : (
              <KeyRound className="w-6 h-6" />
            )}
          </div>
          <div>
            <h1 className="text-lg font-black text-slate-900">{title}</h1>
            <p className="text-xs text-slate-600">{subtitle}</p>
          </div>
        </div>

        <div className="space-y-3">
          <GoogleLoginButton
            buttonText="Entrar com Conta Google"
            returnTo={returnTo}
            onSuccess={() => router.refresh()}
            onError={(err) => setError(err)}
          />

          <div className="relative flex items-center justify-center my-1">
            <div className="border-t border-slate-200 w-full" />
            <span className="bg-white px-3 text-[11px] text-slate-400 font-semibold uppercase tracking-wider shrink-0">
              ou com senha mestra
            </span>
            <div className="border-t border-slate-200 w-full" />
          </div>
        </div>

        <form onSubmit={handleLogin} className="space-y-3">
          <div>
            <label
              htmlFor="correios-admin-password"
              className="block text-xs font-bold text-slate-700 mb-1"
            >
              Senha Administrativa
            </label>
            <input
              id="correios-admin-password"
              name="password"
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Digite a senha do painel admin"
              className="w-full min-h-[44px] bg-slate-50 border border-slate-300 rounded-xl px-3.5 py-2 text-sm text-slate-900"
              required
            />
          </div>

          {error && (
            <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs font-semibold text-rose-800">
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={loading}
            className={`w-full min-h-[46px] rounded-xl font-black text-sm flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50 ${
              isIndigo
                ? "bg-indigo-600 hover:bg-indigo-500 text-white"
                : "bg-amber-400 hover:bg-amber-300 text-slate-950"
            }`}
          >
            <Lock className="w-4 h-4" />
            <span>{loading ? "Entrando..." : submitLabel}</span>
          </button>
        </form>

        <div className="pt-3 border-t border-slate-200 flex items-center justify-between gap-2 text-xs">
          <Link
            href={altLoginHref}
            className="text-indigo-700 hover:text-indigo-900 font-bold inline-flex items-center gap-1"
          >
            <ShieldCheck className="w-4 h-4" />
            <span>{altLoginLabel}</span>
          </Link>
          <Link
            href="/admin"
            className="text-slate-500 hover:text-slate-800 inline-flex items-center gap-1"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Voltar</span>
          </Link>
        </div>
      </div>
    </div>
  );
}
