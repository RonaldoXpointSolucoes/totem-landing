import React from "react";
import { verifyAdminAuthFromCookies } from "@/lib/auth/session";
import { TeamManager } from "@/components/admin/TeamManager";
import { CorreiosStandaloneAuthGate } from "@/components/admin/CorreiosStandaloneAuthGate";

export const dynamic = "force-dynamic";

export default async function AdminGoogleAccessPage() {
  const isAuthenticated = await verifyAdminAuthFromCookies();

  if (!isAuthenticated) {
    return (
      <CorreiosStandaloneAuthGate
        title="Acessos Google &amp; Link da Marcenaria"
        subtitle="Autentique-se como Administrador para criar logins Google da Marcenaria, Admin e Vendedores."
        returnTo="/admin/acessos"
        submitLabel="Entrar em Acessos Google"
        altLoginHref="/admin?tab=team"
        altLoginLabel="Ir para Aba Equipe no Admin"
        accentScheme="indigo"
      />
    );
  }

  return (
    <div className="min-h-screen bg-[#090d16] text-slate-100 py-6 px-3 sm:px-6 lg:px-8">
      <TeamManager standalone />
    </div>
  );
}
