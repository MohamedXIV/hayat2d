import { NextRequest, NextResponse } from 'next/server';
import { getAuthorizedSessionForMcp } from '@/lib/mcpBridgeStore';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const sessionId = req.headers.get('x-session-id');
  const auth = req.headers.get('authorization');
  const session = getAuthorizedSessionForMcp(sessionId, auth);

  if (!session) {
    return NextResponse.json(
      {
        ok: false,
        error: {
          code: 'UNAUTHORIZED',
          message: 'Unauthorized MCP request: invalid, missing, or disconnected session token.',
        },
      },
      { status: 401 }
    );
  }

  return NextResponse.json({
    ok: true,
    snapshot: session.snapshot,
  });
}
