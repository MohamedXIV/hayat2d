import { NextRequest } from 'next/server';
import {
  getAuthorizedSessionForStudio,
  subscribeStudioEvents,
} from '@/lib/mcpBridgeStore';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const sessionId = req.nextUrl.searchParams.get('sessionId');
  const studioSecret = req.nextUrl.searchParams.get('studioSecret');
  const session = getAuthorizedSessionForStudio(sessionId, studioSecret);

  if (!session) {
    return new Response(
      JSON.stringify({ ok: false, error: { code: 'UNAUTHORIZED', message: 'Invalid or disconnected session.' } }),
      { status: 401, headers: { 'content-type': 'application/json' } }
    );
  }

  const encoder = new TextEncoder();
  let unsubscribe: (() => void) | null = null;
  let keepalive: ReturnType<typeof setInterval> | null = null;

  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      const send = (event: string, data: unknown) => {
        try {
          controller.enqueue(
            encoder.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`)
          );
        } catch {
          // stream already closed
        }
      };

      send('connected', { sessionId: session.sessionId });
      unsubscribe = subscribeStudioEvents(session, (event, data) => {
        send(event, data);
        if (event === 'disconnected') {
          try {
            controller.close();
          } catch {
            // ignore
          }
        }
      });

      keepalive = setInterval(() => {
        try {
          controller.enqueue(encoder.encode(': keepalive\n\n'));
        } catch {
          // ignore
        }
      }, 15_000);
    },
    cancel() {
      if (keepalive) clearInterval(keepalive);
      if (unsubscribe) unsubscribe();
    },
  });

  return new Response(stream, {
    headers: {
      'content-type': 'text/event-stream; charset=utf-8',
      'cache-control': 'no-cache, no-transform',
      connection: 'keep-alive',
    },
  });
}
