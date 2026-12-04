import { NextResponse } from "next/server";
import { verifyAdminAuthFromCookies } from "@/lib/auth/session";
import {
  hydrateCorreiosContractConfig,
  saveCorreiosContractConfigAsync,
  sanitizeContractConfigForClient,
} from "@/modules/shipping/correiosPrepostagemService";
import { logEcosystemEvent } from "@/lib/logging/ecosystemLogger";

/**
 * Rota exclusiva para consulta e manutenção segura da configuração CWS dos Correios.
 * Nunca expõe a chave API real em texto claro para o cliente.
 */
export async function GET() {
  const isAuth = await verifyAdminAuthFromCookies();
  if (!isAuth) {
    return NextResponse.json({ ok: false, error: "Acesso não autorizado." }, { status: 401 });
  }

  try {
    const cfg = await hydrateCorreiosContractConfig(true);
    return NextResponse.json({
      ok: true,
      contractConfig: sanitizeContractConfigForClient(cfg),
    });
  } catch (error: any) {
    return NextResponse.json(
      { ok: false, error: error?.message || "Falha ao carregar configuração Correios CWS." },
      { status: 500 }
    );
  }
}

export async function POST(req: Request) {
  const isAuth = await verifyAdminAuthFromCookies();
  if (!isAuth) {
    return NextResponse.json({ ok: false, error: "Acesso não autorizado." }, { status: 401 });
  }

  try {
    const body = await req.json().catch(() => ({}));

    if (body?.action === "clear_key") {
      const { config, persistedToAppwrite } = await saveCorreiosContractConfigAsync({
        clearCwsPassword: true,
      });

      logEcosystemEvent({
        category: "shipping",
        level: "warn",
        action: "clear_cws_key",
        target: "Correios CWS Config",
        details: "Chave API (Token CWS) dos Correios removida manualmente para substituição.",
        actor: "Admin",
        metadata: { persistedToAppwrite },
      });

      return NextResponse.json({
        ok: true,
        persistedToAppwrite,
        message: "Chave API removida. Informe e valide a nova chave CWS abaixo.",
        contractConfig: sanitizeContractConfigForClient(config),
      });
    }

    // Não permite gravar cwsPassword nem marcar cwsIsVerified sem passar pela rota /validate
    const {
      cwsPassword: _ignoredPassword,
      cwsIsVerified: _ignoredVerified,
      cwsLastVerifiedAt: _ignoredVerifiedAt,
      cwsCanonicalIdCorreios: _ignoredCanonical,
      ...safeConfigUpdates
    } = body?.config || {};

    const { config, persistedToAppwrite } = await saveCorreiosContractConfigAsync(safeConfigUpdates);
    return NextResponse.json({
      ok: true,
      persistedToAppwrite,
      message: "Dados contratuais atualizados.",
      contractConfig: sanitizeContractConfigForClient(config),
    });
  } catch (error: any) {
    return NextResponse.json(
      { ok: false, error: error?.message || "Erro ao atualizar configuração Correios." },
      { status: 500 }
    );
  }
}
