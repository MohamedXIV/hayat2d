import { NextRequest, NextResponse } from 'next/server';
import {
  IncomingMcpCommandSchema,
  dispatchCommandToStudio,
  getAuthorizedSessionForMcp,
} from '@/lib/mcpBridgeStore';

export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  const sessionId = req.headers.get('x-session-id');
  const auth = req.headers.get('authorization');
  const session = getAuthorizedSessionForMcp(sessionId, auth);

  if (!session) {
    return NextResponse.json(
      {
        ok: false,
        error: {
          code: 'UNAUTHORIZED',
          message: 'Unauthorized MCP command: invalid, missing, or disconnected session token.',
        },
      },
      { status: 401 }
    );
  }

  let rawBody: unknown;
  try {
    rawBody = await req.json();
  } catch {
    return NextResponse.json(
      {
        ok: false,
        rejection: {
          code: 'validation_error',
          message: 'Invalid JSON request body.',
          expectedRevision: null,
          actualRevision: null,
        },
      },
      { status: 400 }
    );
  }

  const parsed = IncomingMcpCommandSchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json(
      {
        ok: false,
        rejection: {
          code: 'validation_error',
          message: parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; '),
          expectedRevision: null,
          actualRevision: null,
        },
      },
      { status: 400 }
    );
  }

  const outcome = await dispatchCommandToStudio(session, {
    version: parsed.data.version,
    command_id: parsed.data.command_id,
    project_id: parsed.data.project_id,
    base_revision: parsed.data.base_revision,
    actor: {
      kind: 'mcp_agent',
      label: parsed.data.actor?.label || 'MCP Agent',
    },
    payload: parsed.data.payload,
  });

  if (!outcome.ok) {
    const status = outcome.rejection?.code === 'revision_conflict' ? 409 : 400;
    return NextResponse.json(
      { ok: false, rejection: outcome.rejection },
      { status }
    );
  }

  return NextResponse.json({
    ok: true,
    result: outcome.result,
  });
}
