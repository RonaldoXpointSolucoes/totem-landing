import { NextResponse } from "next/server";
import { getGoogleOAuthCapabilities } from "@/lib/customers/googleOAuthServer";

export async function GET() {
  const { directClientId, hasDirectCodeFlow, appwriteEndpoint, appwriteProjectId } =
    getGoogleOAuthCapabilities();

  return NextResponse.json({
    ok: true,
    configured: true,
    clientId: directClientId,
    hasDirectCodeFlow,
    hasAppwriteOAuth: Boolean(appwriteEndpoint && appwriteProjectId),
    oauthStartUrl: "/api/auth/customer/google-start",
  });
}
