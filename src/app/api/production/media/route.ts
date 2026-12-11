import { NextResponse } from "next/server";
import { getProductionSessionFromCookies } from "@/lib/auth/session";
import { handleOrderExecutionMediaUpload } from "@/lib/media/orderMediaUpload";

export async function POST(req: Request) {
  const session = await getProductionSessionFromCookies();
  if (!session) {
    return NextResponse.json(
      { ok: false, error: "Autenticação da Marcenaria necessária para enviar anexos." },
      { status: 401 }
    );
  }

  return handleOrderExecutionMediaUpload(req, {
    actorName: session.operatorLabel || "Marcenaria CNC",
  });
}
