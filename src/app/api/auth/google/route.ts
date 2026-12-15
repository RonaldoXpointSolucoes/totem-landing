import { NextResponse } from "next/server";
import { findUserByEmail, updateWhitelistUser } from "@/lib/auth/whitelistStore";
import { clearProductionSession, setAuthSession } from "@/lib/auth/session";
import { getGoogleOAuthCapabilities } from "@/lib/customers/googleOAuthServer";

interface VerifiedGoogleTokenInfo {
  email: string;
  name?: string;
  avatarUrl?: string;
}

async function verifyGoogleIdToken(idToken: string): Promise<VerifiedGoogleTokenInfo | null> {
  const token = String(idToken || "").trim();
  const { directClientId } = getGoogleOAuthCapabilities();
  if (!token || !directClientId) return null;

  try {
    const res = await fetch(
      `https://oauth2.googleapis.com/tokeninfo?id_token=${encodeURIComponent(token)}`,
      { cache: "no-store" }
    );
    if (!res.ok) return null;
    const payload: any = await res.json().catch(() => null);
    if (!payload) return null;

    const audienceOk = payload.aud === directClientId;
    const emailVerified = payload.email_verified === true || payload.email_verified === "true";
    const expOk = typeof payload.exp === "string" || typeof payload.exp === "number"
      ? Number(payload.exp) * 1000 > Date.now()
      : true;
    const email = String(payload.email || "").trim().toLowerCase();

    if (!audienceOk || !emailVerified || !expOk || !email.includes("@")) {
      return null;
    }

    return {
      email,
      name: String(payload.name || "").trim() || undefined,
      avatarUrl: typeof payload.picture === "string" ? payload.picture : undefined,
    };
  } catch {
    return null;
  }
}

export async function POST(req: Request) {
  try {
    const body = await req.json().catch(() => ({}));

    if (!body?.credential || typeof body.credential !== "string") {
      return NextResponse.json(
        {
          ok: false,
          error:
            "Autenticação Google direta requer token criptográfico válido. Use o fluxo OAuth em 1 clique.",
        },
        { status: 400 }
      );
    }

    const verified = await verifyGoogleIdToken(body.credential);
    if (!verified) {
      return NextResponse.json(
        { ok: false, error: "Credencial Google inválida, expirada ou não verificada." },
        { status: 401 }
      );
    }

    const normalizedEmail = verified.email;
    const user = await findUserByEmail(normalizedEmail);

    if (!user) {
      return NextResponse.json(
        {
          ok: false,
          error: `A conta Google (${normalizedEmail}) não possui autorização. Solicite ao administrador a inclusão do seu e-mail na Whitelist de acessos.`,
        },
        { status: 403 }
      );
    }

    if (user.status !== "active") {
      return NextResponse.json(
        {
          ok: false,
          error: `O acesso para a conta (${normalizedEmail}) está inativo ou suspenso.`,
        },
        { status: 403 }
      );
    }

    if (
      (verified.name && verified.name !== user.name) ||
      (verified.avatarUrl && verified.avatarUrl !== user.avatarUrl)
    ) {
      await updateWhitelistUser(user.id, {
        name: verified.name || user.name,
        avatarUrl: verified.avatarUrl || user.avatarUrl,
      });
    }

    await setAuthSession(user);

    if (user.role === "production") {
      await clearProductionSession({ setManualGate: false });
    }

    return NextResponse.json({
      ok: true,
      message: "Autenticação com Google bem-sucedida!",
      user: {
        id: user.id,
        email: user.email,
        name: verified.name || user.name,
        avatarUrl: verified.avatarUrl || user.avatarUrl,
        role: user.role,
        linkedWorkshopUsername: user.linkedWorkshopUsername,
        couponCode: user.couponCode,
        discountPercent: user.discountPercent,
        commissionPercent: user.commissionPercent,
      },
      redirectTo:
        user.role === "seller"
          ? "/vendedor"
          : user.role === "production"
          ? "/producao"
          : "/admin",
    });
  } catch (error: any) {
    console.error("Erro na autenticação com Google:", error);
    return NextResponse.json(
      { ok: false, error: error?.message || "Erro interno ao processar login com Google." },
      { status: 500 }
    );
  }
}
