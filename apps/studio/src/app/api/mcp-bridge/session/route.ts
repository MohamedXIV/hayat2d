import { NextRequest, NextResponse } from 'next/server';
import {
  createBridgeSession,
  revokeBridgeSession,
} from '@/lib/mcpBridgeStore';
import type { SceneInspectionSnapshot } from '@hayat2d/sdk';

export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as { snapshot?: SceneInspectionSnapshot };
    if (!body?.snapshot || typeof body.snapshot.projectId !== 'string') {
      return NextResponse.json(
        { ok: false, error: { code: 'INVALID_REQUEST', message: 'Missing initial scene snapshot.' } },
        { status: 400 }
      );
    }

    const session = createBridgeSession(body.snapshot);
    const forwardedProto = req.headers.get('x-forwarded-proto') ?? req.nextUrl.protocol.replace(':', '');
    const hostHeader = req.headers.get('host') ?? req.nextUrl.host;
    const normalizedHost = hostHeader.replace(/^0\.0\.0\.0(?=:|$)/, 'localhost');
    const origin = `${forwardedProto}://${normalizedHost}`;
    return NextResponse.json({
      ok: true,
      sessionId: session.sessionId,
      token: session.token,
      studioSecret: session.studioSecret,
      bridgeUrl: `${origin}/api/mcp-bridge`,
      createdAt: session.createdAt,
    });
  } catch (err) {
    return NextResponse.json(
      {
        ok: false,
        error: {
          code: 'SESSION_CREATE_FAILED',
          message: err instanceof Error ? err.message : 'Failed to create session',
        },
      },
      { status: 400 }
    );
  }
}

export async function DELETE(req: NextRequest) {
  const sessionId = req.nextUrl.searchParams.get('sessionId');
  const studioSecret = req.headers.get('x-studio-secret');
  if (!sessionId || !studioSecret) {
    return NextResponse.json(
      { ok: false, error: { code: 'UNAUTHORIZED', message: 'Missing session credentials.' } },
      { status: 401 }
    );
  }

  const revoked = revokeBridgeSession(sessionId, studioSecret);
  if (!revoked) {
    return NextResponse.json(
      { ok: false, error: { code: 'NOT_FOUND', message: 'Session not found or already disconnected.' } },
      { status: 404 }
    );
  }

  return NextResponse.json({ ok: true, disconnected: true });
}
