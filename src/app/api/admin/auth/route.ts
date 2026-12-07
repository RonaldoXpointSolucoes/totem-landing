import crypto from "node:crypto";
import { NextResponse } from "next/server";
import {
  clearAuthSession,
  setAdminPasswordSession,
  verifyAdminAuthFromCookies,
} from "@/lib/auth/session";

function isValidConfiguredAdminPassword(candidate: string): boolean {
  const configured = String(process.env.ADMIN_PASSWORD || "").trim();
  const provided = String(candidate || "");
  if (!configured || !provided) return false;
  const a = Buffer.from(provided, "utf-8");
  const b = Buffer.from(configured, "utf-8");
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

export async function POST(req: Request) {
  try {
    const configuredPassword = String(process.env.ADMIN_PASSWORD || "").trim();
    if (!configuredPassword) {
      return NextResponse.json(
        {
          ok: false,
          error:
            "Senha mestra não configurada no servidor. Entre com sua Conta Google autorizada ou configure ADMIN_PASSWORD.",
        },
        { status: 503 }
      );
    }

    const { password } = await req.json();

    if (!password || !isValidConfiguredAdminPassword(password)) {
      return NextResponse.json(
        { ok: false, error: "Senha de acesso administrativo inválida." },
        { status: 401 }
      );
    }

    await setAdminPasswordSession();

    return NextResponse.json({
      ok: true,
      message: "Autenticação administrativa bem-sucedida.",
    });
  } catch (error: any) {
    return NextResponse.json(
      { ok: false, error: error?.message || "Erro de autenticação." },
      { status: 500 }
    );
  }
}

export async function GET() {
  const isAdmin = await verifyAdminAuthFromCookies();
  if (isAdmin) {
    return NextResponse.json({ ok: true, authenticated: true });
  }

  return NextResponse.json({ ok: false, authenticated: false });
}

export async function DELETE() {
  await clearAuthSession();
  return NextResponse.json({ ok: true, message: "Sessão encerrada com sucesso." });
}
