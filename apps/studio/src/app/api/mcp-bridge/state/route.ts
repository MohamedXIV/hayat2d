import { NextRequest, NextResponse } from 'next/server';
import {
  getAuthorizedSessionForStudio,
  updateStudioSessionState,
  type RelayCommandOutcome,
} from '@/lib/mcpBridgeStore';
import type { SceneInspectionSnapshot } from '@hayat2d/sdk';

export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  const sessionId = req.headers.get('x-session-id');
  const studioSecret = req.headers.get('x-studio-secret');
  const session = getAuthorizedSessionForStudio(sessionId, studioSecret);

  if (!session) {
    return NextResponse.json(
      { ok: false, error: { code: 'UNAUTHORIZED', message: 'Invalid or disconnected session.' } },
      { status: 401 }
    );
  }

  try {
    const body = (await req.json()) as {
      snapshot?: SceneInspectionSnapshot;
      ack?: { requestId: string; outcome: RelayCommandOutcome };
    };
    if (!body?.snapshot) {
      return NextResponse.json(
        { ok: false, error: { code: 'INVALID_REQUEST', message: 'Missing scene snapshot.' } },
        { status: 400 }
      );
    }

    updateStudioSessionState(session, body.snapshot, body.ack);
    return NextResponse.json({ ok: true });
  } catch (err) {
    return NextResponse.json(
      {
        ok: false,
        error: {
          code: 'STATE_SYNC_FAILED',
          message: err instanceof Error ? err.message : 'Failed to sync state',
        },
      },
      { status: 400 }
    );
  }
}
