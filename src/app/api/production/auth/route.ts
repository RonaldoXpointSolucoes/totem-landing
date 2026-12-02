import { NextResponse } from "next/server";
import {
  getProductionSessionFromCookies,
  setProductionSession,
  clearProductionSession,
} from "@/lib/auth/session";
import {
  verifyWorkshopPin,
  loadProductionWorkshopConfig,
} from "@/lib/production/productionConfig";

export async function GET() {
  const session = await getProductionSessionFromCookies();
  if (!session) {
    return NextResponse.json({ ok: false, authenticated: false });
  }

  const config = await loadProductionWorkshopConfig().catch(() => null);
  return NextResponse.json({
    ok: true,
    authenticated: true,
    role: session.role,
    operatorLabel: session.operatorLabel,
    boardTitle: config?.boardTitle || "Linha de Produção — Marcenaria CNC",
  });
}

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const candidatePin = String(body?.pin || "").trim();
    const operatorLabel = String(body?.operatorLabel || "Marcenaria CNC").trim().slice(0, 60);

    if (!candidatePin) {
      return NextResponse.json(
        { ok: false, error: "Informe o PIN da Marcenaria para acessar." },
        { status: 400 }
      );
    }

    const valid = await verifyWorkshopPin(candidatePin);
    if (!valid) {
      return NextResponse.json(
        { ok: false, error: "PIN da Marcenaria incorreto. Solicite ao escritório." },
        { status: 401 }
      );
    }

    await setProductionSession(operatorLabel || "Marcenaria CNC");
    const config = await loadProductionWorkshopConfig().catch(() => null);

    return NextResponse.json({
      ok: true,
      authenticated: true,
      role: "production",
      operatorLabel: operatorLabel || "Marcenaria CNC",
      boardTitle: config?.boardTitle || "Linha de Produção — Marcenaria CNC",
    });
  } catch (error: any) {
    return NextResponse.json(
      { ok: false, error: error?.message || "Erro ao autenticar na Marcenaria." },
      { status: 500 }
    );
  }
}

export async function DELETE() {
  await clearProductionSession();
  return NextResponse.json({ ok: true, message: "Sessão da Marcenaria encerrada." });
}
