import { NextResponse } from "next/server";
import { verifyAdminAuthFromCookies } from "@/lib/auth/session";
import { validateAndPersistCorreiosCwsConnection } from "@/modules/shipping/correiosPrepostagemService";
import { logEcosystemEvent } from "@/lib/logging/ecosystemLogger";

/**
 * Rota exclusiva para validar comunicação ponta a ponta com os Correios CWS:
 * 1) Conferência de credenciais/cartão
 * 2) Autenticação JWT oficial (/token/v1/autentica/cartaopostagem)
 * 3) Comunicação ao vivo em Pré-Postagem (/prepostagem/v2/prepostagens) e Preço (/preco/v1/nacional)
 * Apenas após aprovação nas 3 etapas a chave é salva em definitivo no Appwrite/servidor.
 */
export async function POST(req: Request) {
  const isAuth = await verifyAdminAuthFromCookies();
  if (!isAuth) {
    return NextResponse.json({ ok: false, error: "Acesso não autorizado." }, { status: 401 });
  }

  try {
    const body = await req.json().catch(() => ({}));
    const result = await validateAndPersistCorreiosCwsConnection({
      useStoredKey: Boolean(body?.useStoredKey),
      cwsUser: typeof body?.cwsUser === "string" ? body.cwsUser : undefined,
      cwsPassword: typeof body?.cwsPassword === "string" ? body.cwsPassword : undefined,
      contractNumber: typeof body?.contractNumber === "string" ? body.contractNumber : undefined,
      postcardNumber: typeof body?.postcardNumber === "string" ? body.postcardNumber : undefined,
    });

    logEcosystemEvent({
      category: "shipping",
      level: result.ok ? "success" : "error",
      action: "validate_cws_connection",
      target: result.contractConfig?.postcardNumber || "Correios CWS",
      details: result.message,
      actor: "Admin",
      metadata: {
        ok: result.ok,
        statusCode: result.statusCode,
        persistedToAppwrite: result.persistedToAppwrite,
        canonicalIdCorreios: result.canonicalIdCorreios,
        useStoredKey: Boolean(body?.useStoredKey),
      },
    });

    return NextResponse.json(result, { status: result.ok ? 200 : result.statusCode === 401 || result.statusCode === 403 ? 200 : 200 });
  } catch (error: any) {
    return NextResponse.json(
      {
        ok: false,
        persistedToAppwrite: false,
        message: "Erro interno ao validar comunicação com os Correios: " + (error?.message || "Erro desconhecido"),
        error: error?.message,
        checks: [],
      },
      { status: 500 }
    );
  }
}
