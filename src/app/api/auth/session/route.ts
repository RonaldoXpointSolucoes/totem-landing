import { NextResponse } from "next/server";
import { ADMIN_MASTER_USER_ID, getAuthSession } from "@/lib/auth/session";
import { findUserByEmail } from "@/lib/auth/whitelistStore";

export async function GET() {
  const session = await getAuthSession();

  if (!session) {
    return NextResponse.json({ ok: false, authenticated: false });
  }

  if (session.userId === ADMIN_MASTER_USER_ID && session.role === "admin") {
    return NextResponse.json({
      ok: true,
      authenticated: true,
      user: {
        id: session.userId,
        email: session.email,
        name: session.name,
        role: "admin",
      },
    });
  }

  // Busca dados mais recentes do usuário na Whitelist
  const liveUser = await findUserByEmail(session.email);
  if (liveUser && liveUser.status !== "active") {
    return NextResponse.json({ ok: false, authenticated: false });
  }

  return NextResponse.json({
    ok: true,
    authenticated: true,
    user: liveUser
      ? {
          id: liveUser.id,
          email: liveUser.email,
          name: liveUser.name,
          avatarUrl: liveUser.avatarUrl,
          role: liveUser.role,
          linkedWorkshopUsername: liveUser.linkedWorkshopUsername,
          couponCode: liveUser.couponCode,
          discountPercent: liveUser.discountPercent,
          commissionPercent: liveUser.commissionPercent,
          pixKey: liveUser.pixKey,
        }
      : {
          id: session.userId,
          email: session.email,
          name: session.name,
          role: session.role,
          linkedWorkshopUsername: session.linkedWorkshopUsername,
          couponCode: session.couponCode,
        },
  });
}
