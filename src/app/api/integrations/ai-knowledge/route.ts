import { NextResponse } from "next/server";
import { buildTotemKnowledgePayload } from "@/lib/integrations/aiConcierge";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  try {
    const { searchParams } = new URL(req.url);
    const format = (searchParams.get("format") || "json").toLowerCase();
    const payload = await buildTotemKnowledgePayload();

    if (format === "markdown" || format === "md" || format === "text") {
      return new NextResponse(payload.markdown, {
        status: 200,
        headers: {
          "Content-Type": "text/markdown; charset=utf-8",
          "Cache-Control": "no-store",
        },
      });
    }

    return NextResponse.json(payload, {
      status: 200,
      headers: {
        "Cache-Control": "no-store",
      },
    });
  } catch (err: any) {
    console.error("[GET /api/integrations/ai-knowledge] Erro:", err);
    return NextResponse.json(
      { ok: false, error: err?.message || "Erro ao gerar conhecimento oficial Totem Pro." },
      { status: 500 }
    );
  }
}
