import { NextResponse } from "next/server";

export async function GET() {
  const clientId = (
    process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID ||
    process.env.GOOGLE_CLIENT_ID ||
    ""
  ).trim();

  return NextResponse.json({
    ok: true,
    configured: Boolean(clientId),
    clientId,
  });
}
