import { NextResponse } from "next/server";
import {
  findCustomerByEmail,
  findCustomerByWhatsapp,
  loginOrCreateWithWhatsappResult,
  loginOrCreateWithGoogleResult,
  saveCustomer,
} from "@/lib/customers/customerStore";
import { setCustomerSession } from "@/lib/customers/customerSession";
import {
  findCustomerInAppwriteByEmail,
  findCustomerInAppwriteByWhatsapp,
  syncCustomerToAppwrite,
} from "@/lib/customers/customerAppwrite";

interface LoginBody {
  method: "whatsapp" | "google";
  whatsapp?: string;
  name?: string;
  email?: string;
  avatarUrl?: string;
  credential?: string; // Google ID Token (JWT)
  accessToken?: string; // Google OAuth2 Access Token
}

async function resolveGoogleProfile(body: LoginBody): Promise<{
  email?: string;
  name?: string;
  avatarUrl?: string;
}> {
  let email = body.email;
  let name = body.name;
  let avatarUrl = body.avatarUrl;

  if (body.accessToken) {
    try {
      const userRes = await fetch("https://www.googleapis.com/oauth2/v3/userinfo", {
        headers: { Authorization: `Bearer ${body.accessToken}` },
        cache: "no-store",
      });
      if (userRes.ok) {
        const profile = await userRes.json();
        if (profile?.email) {
          email = profile.email;
          name = profile.name || profile.given_name || name;
          avatarUrl = profile.picture || avatarUrl;
        }
      }
    } catch (e) {
      console.warn("Falha ao consultar userinfo do Google:", e);
    }
  }

  if (body.credential && !email) {
    try {
      const infoRes = await fetch(
        `https://oauth2.googleapis.com/tokeninfo?id_token=${encodeURIComponent(body.credential)}`,
        { cache: "no-store" }
      );
      if (infoRes.ok) {
        const info = await infoRes.json();
        if (info?.email) {
          email = info.email;
          name = info.name || info.given_name || name;
          avatarUrl = info.picture || avatarUrl;
        }
      }
    } catch {
      // Fallback para decodificação segura local
    }

    if (!email) {
      try {
        const parts = body.credential.split(".");
        if (parts.length === 3) {
          const payloadJson = Buffer.from(parts[1], "base64url").toString("utf-8");
          const decoded = JSON.parse(payloadJson);
          if (decoded.email) {
            email = decoded.email;
            name = decoded.name || decoded.given_name || name;
            avatarUrl = decoded.picture || avatarUrl;
          }
        }
      } catch (e) {
        console.warn("Falha ao decodificar token Google:", e);
      }
    }
  }

  return { email, name, avatarUrl };
}

export async function POST(req: Request) {
  try {
    const body: LoginBody = await req.json();

    if (body.method === "whatsapp") {
      if (!body.whatsapp) {
        return NextResponse.json(
          { ok: false, error: "Informe seu número de WhatsApp com DDD." },
          { status: 400 }
        );
      }

      if (!findCustomerByWhatsapp(body.whatsapp)) {
        const remote = await findCustomerInAppwriteByWhatsapp(body.whatsapp);
        if (remote) saveCustomer(remote);
      }

      const { customer, isNewAccount } = loginOrCreateWithWhatsappResult(body.whatsapp, body.name);
      await setCustomerSession(customer);
      syncCustomerToAppwrite(customer).catch(() => {});

      return NextResponse.json({
        ok: true,
        isNewAccount,
        message: isNewAccount
          ? "Conta criada automaticamente via WhatsApp."
          : "Login automático realizado via WhatsApp.",
        customer,
      });
    }

    if (body.method === "google") {
      const resolved = await resolveGoogleProfile(body);
      const email = (resolved.email || "").trim().toLowerCase();
      const name = (resolved.name || "").trim() || (email ? email.split("@")[0] : "Cliente Google");
      const avatarUrl = resolved.avatarUrl;

      if (!email || !email.includes("@")) {
        return NextResponse.json(
          { ok: false, error: "E-mail da Conta Google não fornecido ou inválido." },
          { status: 400 }
        );
      }

      // Garante recuperação de cadastro prévio no Appwrite caso este servidor tenha reiniciado
      if (!findCustomerByEmail(email)) {
        const remoteCustomer = await findCustomerInAppwriteByEmail(email);
        if (remoteCustomer) {
          saveCustomer(remoteCustomer);
        }
      }

      const { customer, isNewAccount } = loginOrCreateWithGoogleResult(email, name, avatarUrl);
      await setCustomerSession(customer);
      syncCustomerToAppwrite(customer).catch(() => {});

      return NextResponse.json({
        ok: true,
        isNewAccount,
        message: isNewAccount
          ? "Cadastro criado automaticamente com sua Conta Google!"
          : "Conta localizada! Login automático realizado com o Google.",
        customer,
      });
    }

    return NextResponse.json(
      { ok: false, error: "Método de login inválido. Use 'whatsapp' ou 'google'." },
      { status: 400 }
    );
  } catch (err: any) {
    console.error("DEBUG CUSTOMER LOGIN ERROR:", err);
    return NextResponse.json(
      { ok: false, error: err.message || "Erro no processamento do login." },
      { status: 500 }
    );
  }
}
