import { NextResponse } from "next/server";
import { getProductionSessionFromCookies } from "@/lib/auth/session";
import { subscribeProductionRealtimeClient } from "@/lib/production/productionRealtimeHub";
import { ensureOdooAutoSyncDaemon } from "@/lib/odoo/odooAutoSync";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const session = await getProductionSessionFromCookies();
  if (!session) {
    return NextResponse.json(
      { ok: false, error: "Autenticação do Chão de Fábrica necessária." },
      { status: 401 }
    );
  }

  ensureOdooAutoSyncDaemon();

  const encoder = new TextEncoder();
  let cleanupFn: (() => void) | null = null;

  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      let closed = false;

      const sendChunk = (raw: string) => {
        if (closed) return;
        try {
          controller.enqueue(encoder.encode(raw));
        } catch {
          closed = true;
          cleanupFn?.();
        }
      };

      const sub = subscribeProductionRealtimeClient({
        userKey: session.userKey || "default",
        label: session.operatorLabel || session.username || "Marcenaria CNC",
        send: sendChunk,
      });

      const heartbeat = setInterval(() => {
        sendChunk(`: ping ${Date.now()}\n\n`);
      }, 15_000);

      cleanupFn = () => {
        if (closed) {
          clearInterval(heartbeat);
          sub.unsubscribe();
          return;
        }
        closed = true;
        clearInterval(heartbeat);
        sub.unsubscribe();
        try {
          controller.close();
        } catch {}
      };

      req.signal.addEventListener("abort", () => {
        cleanupFn?.();
      });
    },
    cancel() {
      cleanupFn?.();
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    },
  });
}
