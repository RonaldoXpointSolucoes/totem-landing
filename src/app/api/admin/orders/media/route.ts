import { NextResponse } from "next/server";
import { verifyAdminAuthFromCookies } from "@/lib/auth/session";
import { handleOrderExecutionMediaUpload } from "@/lib/media/orderMediaUpload";

export async function POST(req: Request) {
  const isAuth = await verifyAdminAuthFromCookies();
  if (!isAuth) {
    return NextResponse.json({ ok: false, error: "Acesso não autorizado." }, { status: 401 });
  }

  return handleOrderExecutionMediaUpload(req);
}
