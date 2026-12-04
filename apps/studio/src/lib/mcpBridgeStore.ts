import crypto from 'node:crypto';
import { z } from 'zod';
import {
  COMMAND_SCHEMA_VERSION,
  type CommandApplyResult,
  type CommandEnvelope,
  type CommandRejection,
  type SceneInspectionSnapshot,
} from '@hayat2d/sdk';

const FiniteNumber = z.number().refine((v) => Number.isFinite(v), {
  message: 'must be a finite number',
});

const WarpBindingTargetSchema = z.object({
  kind: z.enum(['param_1d', 'param_2d']),
  param_id: z.number().int().positive(),
});

export const BridgeCommandPayloadSchema = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('set_parameter_default'),
    param_id: z.number().int().positive(),
    default_value: FiniteNumber,
  }),
  z.object({
    type: z.literal('commit_parameter_default'),
    param_id: z.number().int().positive(),
  }),
  z.object({
    type: z.literal('commit_parameter_keyform'),
    param_id: z.number().int().positive(),
  }),
  z.object({
    type: z.literal('set_node_transform'),
    node_id: z.number().int().positive(),
    transform: z.object({
      translation: z.tuple([FiniteNumber, FiniteNumber]),
      rotation: FiniteNumber,
      scale: z.tuple([FiniteNumber, FiniteNumber]),
    }),
  }),
  z.object({
    type: z.literal('set_node_opacity'),
    node_id: z.number().int().positive(),
    opacity: FiniteNumber,
  }),
  z.object({
    type: z.literal('set_node_visibility'),
    node_id: z.number().int().positive(),
    visible: z.boolean(),
  }),
  z.object({
    type: z.literal('set_node_draw_order'),
    node_id: z.number().int().positive(),
    draw_order: z.number().int(),
  }),
  z.object({
    type: z.literal('set_node_blend_mode'),
    node_id: z.number().int().positive(),
    blend_mode: z.enum(['normal', 'multiply', 'screen', 'additive']),
  }),
  z.object({
    type: z.literal('set_node_masking'),
    node_id: z.number().int().positive(),
    mask_mode: z.enum(['none', 'mask', 'dodge_mask']),
    mask_threshold: FiniteNumber,
    mask_source_ids: z.array(z.number().int().positive()),
  }),
  z.object({
    type: z.literal('reparent_node'),
    node_id: z.number().int().positive(),
    parent_id: z.number().int().positive().nullable(),
  }),
  z.object({
    type: z.literal('rename_node'),
    node_id: z.number().int().positive(),
    name: z.string().trim().min(1).max(64),
  }),
  z.object({
    type: z.literal('auto_mesh_node'),
    node_id: z.number().int().positive(),
    density: z.number().int().min(2).max(12),
    alpha_threshold: z.number().int().min(0).max(255).optional(),
    padding_px: z.number().int().min(0).max(32).optional(),
  }),
  z.object({
    type: z.literal('set_parameter_2d_default'),
    param_id: z.number().int().positive(),
    default_x: FiniteNumber,
    default_y: FiniteNumber,
  }),
  z.object({
    type: z.literal('commit_parameter_2d_default'),
    param_id: z.number().int().positive(),
  }),
  z.object({
    type: z.literal('sculpt_mesh_vertices'),
    node_id: z.number().int().positive(),
    param_id: z.number().int().positive().nullable(),
    edits: z
      .array(
        z.object({
          vertex_index: z.number().int().min(0),
          world_position: z.tuple([FiniteNumber, FiniteNumber]),
        })
      )
      .min(1),
    brush_radius: FiniteNumber.min(0).optional(),
  }),
  z.object({
    type: z.literal('set_physics_rig_config'),
    rig_id: z.number().int().positive(),
    enabled: z.boolean(),
    stiffness: FiniteNumber,
    damping: FiniteNumber,
    input_gain: FiniteNumber,
    velocity_gain: FiniteNumber,
  }),
  z.object({
    type: z.literal('upsert_timeline_keyframe'),
    clip_id: z.number().int().positive(),
    track_id: z.string().trim().min(1).max(64),
    time: FiniteNumber,
    value: FiniteNumber,
    easing: z.enum(['linear', 'ease_in_out', 'step', 'cubic_bezier']),
    out_handle: z.tuple([FiniteNumber, FiniteNumber]).nullable().optional(),
    in_handle: z.tuple([FiniteNumber, FiniteNumber]).nullable().optional(),
  }),
  z.object({
    type: z.literal('delete_timeline_keyframe'),
    clip_id: z.number().int().positive(),
    track_id: z.string().trim().min(1).max(64),
    time: FiniteNumber,
  }),
  z.object({
    type: z.literal('create_animation_clip'),
    name: z.string().trim().min(1).max(64),
    duration: FiniteNumber.min(0.1).max(600),
    fps: FiniteNumber.min(1).max(120),
    looping: z.boolean(),
  }),
  z.object({
    type: z.literal('update_animation_clip'),
    clip_id: z.number().int().positive(),
    name: z.string().trim().min(1).max(64),
    duration: FiniteNumber.min(0.1).max(600),
    fps: FiniteNumber.min(1).max(120),
    looping: z.boolean(),
  }),
  z.object({
    type: z.literal('delete_animation_clip'),
    clip_id: z.number().int().positive(),
  }),
  z.object({
    type: z.literal('create_warp_deformer'),
    name: z.string().trim().min(1).max(64),
    parent_node_id: z.number().int().positive().nullable().optional(),
    target_node_ids: z.array(z.number().int().positive()),
    cols: z.number().int().min(2).max(8),
    rows: z.number().int().min(2).max(8),
    bounds: z.tuple([FiniteNumber, FiniteNumber, FiniteNumber, FiniteNumber]).nullable().optional(),
  }),
  z.object({
    type: z.literal('set_warp_deformer_handles'),
    deformer_id: z.number().int().positive(),
    edits: z
      .array(
        z.object({
          handle_index: z.number().int().min(0),
          world_position: z.tuple([FiniteNumber, FiniteNumber]),
        })
      )
      .min(1),
    binding_target: WarpBindingTargetSchema.nullable().optional(),
    brush_radius: FiniteNumber.min(0).optional(),
  }),
  z.object({
    type: z.literal('set_warp_deformer_config'),
    deformer_id: z.number().int().positive(),
    enabled: z.boolean(),
    target_node_ids: z.array(z.number().int().positive()),
  }),
  z.object({
    type: z.literal('reset_warp_deformer'),
    deformer_id: z.number().int().positive(),
    binding_target: WarpBindingTargetSchema.nullable().optional(),
  }),
  z.object({
    type: z.literal('bind_warp_deformer_parameter'),
    deformer_id: z.number().int().positive(),
    target: WarpBindingTargetSchema,
  }),
  z.object({
    type: z.literal('unbind_warp_deformer_parameter'),
    deformer_id: z.number().int().positive(),
    target: WarpBindingTargetSchema,
  }),
  z.object({
    type: z.literal('synthesize_warp_2d_corners'),
    deformer_id: z.number().int().positive(),
    param_id: z.number().int().positive(),
  }),
  z.object({
    type: z.literal('mirror_warp_keyform'),
    deformer_id: z.number().int().positive(),
    binding_target: WarpBindingTargetSchema.nullable().optional(),
    axis: z.enum(['horizontal', 'vertical']).optional(),
  }),
  z.object({
    type: z.literal('delete_warp_deformer'),
    deformer_id: z.number().int().positive(),
  }),
  z.object({
    type: z.literal('create_expression'),
    name: z.string().trim().min(1).max(64),
    fade_in_sec: FiniteNumber.min(0).max(5).optional(),
    fade_out_sec: FiniteNumber.min(0).max(5).optional(),
    param_1d_entries: z
      .array(
        z.object({
          param_id: z.number().int().positive(),
          value: FiniteNumber,
          blend_mode: z.enum(['add', 'multiply', 'override']).default('add'),
        })
      )
      .optional(),
    param_2d_entries: z
      .array(
        z.object({
          param_id: z.number().int().positive(),
          x: FiniteNumber,
          y: FiniteNumber,
          blend_mode: z.enum(['add', 'multiply', 'override']).default('add'),
        })
      )
      .optional(),
    node_opacity_entries: z
      .array(
        z.object({
          node_id: z.number().int().positive(),
          opacity: FiniteNumber.min(-1).max(1),
          blend_mode: z.enum(['add', 'multiply', 'override']).default('override'),
        })
      )
      .optional(),
  }),
  z.object({
    type: z.literal('update_expression'),
    expression_id: z.number().int().positive(),
    name: z.string().trim().min(1).max(64),
    fade_in_sec: FiniteNumber.min(0).max(5).optional(),
    fade_out_sec: FiniteNumber.min(0).max(5).optional(),
    param_1d_entries: z
      .array(
        z.object({
          param_id: z.number().int().positive(),
          value: FiniteNumber,
          blend_mode: z.enum(['add', 'multiply', 'override']).default('add'),
        })
      )
      .optional(),
    param_2d_entries: z
      .array(
        z.object({
          param_id: z.number().int().positive(),
          x: FiniteNumber,
          y: FiniteNumber,
          blend_mode: z.enum(['add', 'multiply', 'override']).default('add'),
        })
      )
      .optional(),
    node_opacity_entries: z
      .array(
        z.object({
          node_id: z.number().int().positive(),
          opacity: FiniteNumber.min(-1).max(1),
          blend_mode: z.enum(['add', 'multiply', 'override']).default('override'),
        })
      )
      .optional(),
  }),
  z.object({
    type: z.literal('delete_expression'),
    expression_id: z.number().int().positive(),
  }),
  z.object({
    type: z.literal('upsert_tracking_binding'),
    binding_id: z.number().int().positive().nullable().optional(),
    name: z.string().trim().min(1).max(64),
    enabled: z.boolean().optional(),
    channel: z.enum([
      'audio_volume',
      'audio_vowel_open',
      'head_yaw',
      'head_pitch',
      'eye_blink_left',
      'eye_blink_right',
      'eye_blink_average',
      'smile',
    ]),
    target: z.object({
      kind: z.enum(['param_1d', 'param_2d_x', 'param_2d_y']),
      param_id: z.number().int().positive(),
    }),
    input_min: FiniteNumber,
    input_max: FiniteNumber,
    output_min: FiniteNumber,
    output_max: FiniteNumber,
    attack_sec: FiniteNumber.min(0).max(3).optional(),
    release_sec: FiniteNumber.min(0).max(3).optional(),
    curve: FiniteNumber.min(0.2).max(4).optional(),
    blend_mode: z.enum(['add', 'multiply', 'override']).optional(),
  }),
  z.object({
    type: z.literal('delete_tracking_binding'),
    binding_id: z.number().int().positive(),
  }),
  z.object({
    type: z.literal('undo'),
  }),
  z.object({
    type: z.literal('redo'),
  }),
]);

export const IncomingMcpCommandSchema = z.object({
  version: z.number().int().default(COMMAND_SCHEMA_VERSION),
  command_id: z.string().trim().min(1).max(128),
  project_id: z.string().trim().min(1).max(128),
  base_revision: z.number().int().min(1),
  actor: z
    .object({
      kind: z.enum(['human', 'mcp_agent']).optional(),
      label: z.string().trim().min(1).max(64).optional(),
    })
    .optional(),
  payload: BridgeCommandPayloadSchema,
});

export interface RelayCommandOutcome {
  ok: boolean;
  result?: CommandApplyResult;
  rejection?: CommandRejection;
}

interface PendingRelay {
  resolve: (outcome: RelayCommandOutcome) => void;
  timer: ReturnType<typeof setTimeout>;
}

type SseListener = (event: string, data: unknown) => void;

export interface BridgeSessionRecord {
  sessionId: string;
  token: string;
  studioSecret: string;
  createdAt: string;
  revoked: boolean;
  snapshot: SceneInspectionSnapshot;
  listeners: Set<SseListener>;
  pending: Map<string, PendingRelay>;
  queue: Array<{ requestId: string; envelope: CommandEnvelope }>;
}

const GLOBAL_STORE_KEY = '__hayat2d_mcp_bridge_sessions__';

function getSessionMap(): Map<string, BridgeSessionRecord> {
  const g = globalThis as unknown as Record<string, unknown>;
  if (!(g[GLOBAL_STORE_KEY] instanceof Map)) {
    g[GLOBAL_STORE_KEY] = new Map<string, BridgeSessionRecord>();
  }
  return g[GLOBAL_STORE_KEY] as Map<string, BridgeSessionRecord>;
}

function timingSafeMatch(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

export function createBridgeSession(initialSnapshot: SceneInspectionSnapshot): {
  sessionId: string;
  token: string;
  studioSecret: string;
  createdAt: string;
} {
  const map = getSessionMap();
  // Keep memory bounded if many sessions are created over time
  if (map.size >= 16) {
    for (const [id, rec] of map.entries()) {
      if (rec.revoked) map.delete(id);
    }
  }

  const sessionId = crypto.randomUUID();
  const token = crypto.randomBytes(24).toString('base64url');
  const studioSecret = crypto.randomBytes(24).toString('base64url');
  const createdAt = new Date().toISOString();

  map.set(sessionId, {
    sessionId,
    token,
    studioSecret,
    createdAt,
    revoked: false,
    snapshot: initialSnapshot,
    listeners: new Set(),
    pending: new Map(),
    queue: [],
  });

  return { sessionId, token, studioSecret, createdAt };
}

export function getAuthorizedSessionForMcp(
  sessionId: string | null,
  authorizationHeader: string | null
): BridgeSessionRecord | null {
  if (!sessionId || !authorizationHeader) return null;
  const match = /^Bearer\s+(.+)$/i.exec(authorizationHeader.trim());
  if (!match) return null;
  const bearerToken = match[1].trim();
  const rec = getSessionMap().get(sessionId.trim());
  if (!rec || rec.revoked) return null;
  if (!timingSafeMatch(rec.token, bearerToken)) return null;
  return rec;
}

export function getAuthorizedSessionForStudio(
  sessionId: string | null,
  studioSecret: string | null
): BridgeSessionRecord | null {
  if (!sessionId || !studioSecret) return null;
  const rec = getSessionMap().get(sessionId.trim());
  if (!rec || rec.revoked) return null;
  if (!timingSafeMatch(rec.studioSecret, studioSecret.trim())) return null;
  return rec;
}

export function revokeBridgeSession(sessionId: string, studioSecret: string): boolean {
  const rec = getAuthorizedSessionForStudio(sessionId, studioSecret);
  if (!rec) return false;
  rec.revoked = true;
  for (const [reqId, pending] of rec.pending.entries()) {
    clearTimeout(pending.timer);
    pending.resolve({
      ok: false,
      rejection: {
        code: 'validation_error',
        message: 'Studio MCP session was disconnected before command completed.',
        expectedRevision: null,
        actualRevision: null,
      },
    });
    rec.pending.delete(reqId);
  }
  rec.queue.length = 0;
  for (const listener of rec.listeners) {
    try {
      listener('disconnected', { sessionId: rec.sessionId });
    } catch {
      // ignore closed listener
    }
  }
  rec.listeners.clear();
  return true;
}

export function subscribeStudioEvents(
  session: BridgeSessionRecord,
  listener: SseListener
): () => void {
  session.listeners.add(listener);
  // Flush any commands queued right before SSE connected
  while (session.queue.length > 0) {
    const item = session.queue.shift()!;
    listener('command', item);
  }
  return () => {
    session.listeners.delete(listener);
  };
}

export function updateStudioSessionState(
  session: BridgeSessionRecord,
  snapshot: SceneInspectionSnapshot,
  ack?: { requestId: string; outcome: RelayCommandOutcome }
): void {
  session.snapshot = snapshot;
  if (ack) {
    const pending = session.pending.get(ack.requestId);
    if (pending) {
      clearTimeout(pending.timer);
      session.pending.delete(ack.requestId);
      pending.resolve(ack.outcome);
    }
  }
}

export function dispatchCommandToStudio(
  session: BridgeSessionRecord,
  envelope: CommandEnvelope,
  timeoutMs = 10_000
): Promise<RelayCommandOutcome> {
  if (session.revoked) {
    return Promise.resolve({
      ok: false,
      rejection: {
        code: 'validation_error',
        message: 'Studio MCP session is disconnected.',
        expectedRevision: null,
        actualRevision: null,
      },
    });
  }

  const requestId = crypto.randomUUID();
  // Server-assigned actor identity prevents MCP callers from spoofing Human authorship.
  const safeEnvelope: CommandEnvelope = {
    ...envelope,
    actor: {
      kind: 'mcp_agent',
      label: envelope.actor.label.trim() || 'MCP Agent',
    },
  };

  return new Promise<RelayCommandOutcome>((resolve) => {
    const timer = setTimeout(() => {
      session.pending.delete(requestId);
      resolve({
        ok: false,
        rejection: {
          code: 'validation_error',
          message: 'Timed out waiting for active Studio tab to execute command.',
          expectedRevision: null,
          actualRevision: null,
        },
      });
    }, timeoutMs);

    session.pending.set(requestId, { resolve, timer });

    const payload = { requestId, envelope: safeEnvelope };
    if (session.listeners.size > 0) {
      for (const listener of session.listeners) {
        listener('command', payload);
      }
    } else {
      session.queue.push(payload);
    }
  });
}
