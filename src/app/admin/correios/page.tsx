import React from "react";
import { verifyAdminAuthFromCookies } from "@/lib/auth/session";
import { CorreiosIntegrationManager } from "@/components/admin/CorreiosIntegrationManager";
import { CorreiosStandaloneAuthGate } from "@/components/admin/CorreiosStandaloneAuthGate";

export const dynamic = "force-dynamic";

export default async function AdminCorreiosPage() {
  const isAuthenticated = await verifyAdminAuthFromCookies();

  if (!isAuthenticated) {
    return <CorreiosStandaloneAuthGate />;
  }

  return (
    <div className="min-h-screen bg-slate-50 py-6 px-3 sm:px-6 lg:px-8">
      <CorreiosIntegrationManager standalone />
    </div>
  );
}
