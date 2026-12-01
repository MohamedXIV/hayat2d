import test from 'node:test';
import assert from 'node:assert/strict';
import {
  GEOMETRY_TOLERANCE,
  HayatEngine,
  HayatSdkError,
  WASM_ARTIFACT_META,
} from './index';

function assertClose(actual: number, expected: number, label: string): void {
  assert.ok(
    Math.abs(actual - expected) <= GEOMETRY_TOLERANCE,
    `${label}: expected ${expected} ± ${GEOMETRY_TOLERANCE}, got ${actual}`
  );
}

test('WASM artifact metadata records pinned build info and SHA-256 hash', () => {
  assert.equal(WASM_ARTIFACT_META.crate, 'hayat-wasm');
  assert.equal(WASM_ARTIFACT_META.target, 'wasm32-unknown-unknown');
  assert.match(WASM_ARTIFACT_META.sha256, /^[0-9a-f]{64}$/);
  assert.ok(WASM_ARTIFACT_META.sizeBytes > 10_000);
});

test('Native/WASM parity: asymmetric four-color quad matches ENGINE_CONTRACT.md exactly', async () => {
  const engine = await HayatEngine.createFixture('asymmetric-quad');
  try {
    const drawList = engine.getDrawList();
    assert.equal(drawList.conventions.coordinate_space, 'cartesian-2d-y-up');
    assert.equal(drawList.conventions.rest_winding, 'ccw');
    assert.equal(drawList.conventions.uv_origin, 'top-left');
    assert.equal(drawList.conventions.matrix_layout, 'column-major');
    assert.equal(drawList.items.length, 1);

    const item = drawList.items[0];
    assert.equal(item.nodeId, 1);
    assert.equal(item.meshId, 1);
    assert.equal(item.textureId, 1);
    assert.deepEqual(Array.from(item.positions), [-1, -1, 1, -1, 1, 1, -1, 1]);
    assert.deepEqual(Array.from(item.uvs), [0, 1, 1, 1, 1, 0, 0, 0]);
    assert.deepEqual(Array.from(item.indices), [0, 1, 2, 0, 2, 3]);
    assertClose(item.restSignedArea, 4.0, 'restSignedArea');
    assertClose(item.evaluatedSignedArea, 4.0, 'evaluatedSignedArea');

    // Verify real synthetic 64x64 4-quadrant RGBA texture copied from WASM
    const tex = engine.getTexture(item.textureId);
    assert.equal(tex.width, 64);
    assert.equal(tex.height, 64);
    assert.equal(tex.straightSrgbRgba.length, 64 * 64 * 4);
    // Top-left pixel (0,0) = Coral #FF6B78
    assert.deepEqual(Array.from(tex.straightSrgbRgba.slice(0, 4)), [255, 107, 120, 255]);
  } finally {
    engine.dispose();
  }
});

test('Native/WASM parity: T=(10,20), R=+pi/2, S=(2,3) and mirrored quad', async () => {
  const engine = await HayatEngine.createFixture('asymmetric-quad');
  try {
    engine.setNodeTransform(1, {
      translation: [10, 20],
      rotation: Math.PI / 2,
      scale: [2, 3],
    });
    const item = engine.getDrawList().items[0];
    // Vertex 1 rest=(1, -1) -> S=(2,-3) -> R(+pi/2)=(3,2) -> T=(13, 22)
    assertClose(item.positions[2], 13.0, 'v1.x');
    assertClose(item.positions[3], 22.0, 'v1.y');
    // Column-major translation column (indices 12, 13)
    assertClose(item.worldMatrix[12], 10.0, 'worldMatrix[12]');
    assertClose(item.worldMatrix[13], 20.0, 'worldMatrix[13]');

    // Mirror X=-1 preserves indices and reverses evaluated signed area
    engine.setNodeTransform(1, {
      translation: [0, 0],
      rotation: 0,
      scale: [-1, 1],
    });
    const mirrored = engine.getDrawList().items[0];
    assert.deepEqual(Array.from(mirrored.indices), [0, 1, 2, 0, 2, 3]);
    assertClose(mirrored.restSignedArea, 4.0, 'mirrored restSignedArea');
    assertClose(mirrored.evaluatedSignedArea, -4.0, 'mirrored evaluatedSignedArea');
  } finally {
    engine.dispose();
  }
});

test('Typed array ownership: returned buffers are isolated copies from WASM memory', async () => {
  const engine = await HayatEngine.createFixture('asymmetric-quad');
  try {
    const first = engine.getDrawList();
    first.items[0].positions[0] = 9999.0;
    const second = engine.getDrawList();
    assert.equal(second.items[0].positions[0], -1.0);
  } finally {
    engine.dispose();
  }
});

test('Invalid inputs are rejected by Rust core and disposed handles throw DISPOSED', async () => {
  await assert.rejects(
    () => HayatEngine.createFixture('does-not-exist' as never),
    (err: unknown) =>
      err instanceof HayatSdkError && err.code === 'CORE_VALIDATION_ERROR'
  );

  const engine = await HayatEngine.createFixture('asymmetric-quad');
  assert.throws(
    () =>
      engine.setNodeTransform(1, {
        translation: [Number.NaN, 0],
        rotation: 0,
        scale: [1, 1],
      }),
    (err: unknown) =>
      err instanceof HayatSdkError && err.code === 'CORE_VALIDATION_ERROR'
  );

  // Clockwise rest triangle rejected
  assert.throws(
    () =>
      engine.validateMesh(
        99,
        new Float32Array([0, 0, 0, 1, 1, 0]),
        new Float32Array([0, 1, 0, 0, 1, 1]),
        new Uint32Array([0, 1, 2])
      ),
    (err: unknown) =>
      err instanceof HayatSdkError && err.code === 'CORE_VALIDATION_ERROR'
  );

  engine.dispose();
  assert.equal(engine.isDisposed(), true);
  assert.throws(
    () => engine.getDrawList(),
    (err: unknown) => err instanceof HayatSdkError && err.code === 'DISPOSED'
  );
});

test('Slice 02 Native/WASM parity: 3x3 Bend parameter endpoints, midpoint, clamping, and error handling', async () => {
  const engine = await HayatEngine.createFixture('deformable-3x3-bend');
  try {
    assert.equal(engine.getDocumentRevision(), 1);
    const params = engine.getParameters();
    assert.equal(params.length, 1);
    assert.equal(params[0].name, 'Bend');
    assert.equal(params[0].min, -1);
    assert.equal(params[0].max, 1);
    assert.equal(params[0].defaultValue, 0);
    assert.equal(params[0].isPreviewActive, false);
    assert.deepEqual(params[0].keyformValues, [-1, 0, 1]);

    const readVertex = (idx: number): [number, number] => {
      const dl = engine.getDrawList();
      return [dl.items[0].positions[idx * 2], dl.items[0].positions[idx * 2 + 1]];
    };

    // Neutral (0.0): v12=(-1,1), v15=(1,1)
    assertClose(readVertex(12)[0], -1.0, 'neutral v12.x');
    assertClose(readVertex(15)[0], 1.0, 'neutral v15.x');

    // Transient preview at +0.5 midpoint -> revision stays 1
    const midSnap = engine.setParameterPreview(1, 0.5);
    assert.equal(midSnap.isPreviewActive, true);
    assert.equal(midSnap.documentRevision, 1);
    assertClose(readVertex(12)[0], -0.775, 'mid v12.x');
    assertClose(readVertex(12)[1], 0.94, 'mid v12.y');
    assertClose(readVertex(15)[0], 1.225, 'mid v15.x');
    assertClose(readVertex(15)[1], 0.94, 'mid v15.y');

    // Endpoints (+1.0 and -1.0) and out-of-range clamping (+3.5 -> +1.0)
    const clampedHi = engine.setParameterPreview(1, 3.5);
    assertClose(clampedHi.effectiveValue, 1.0, 'clamped hi');
    assertClose(readVertex(15)[0], 1.45, '+1 v15.x');
    assertClose(readVertex(15)[1], 0.88, '+1 v15.y');

    const negSnap = engine.setParameterPreview(1, -1.0);
    assertClose(negSnap.effectiveValue, -1.0, '-1 endpoint');
    assertClose(readVertex(12)[0], -1.45, '-1 v12.x');
    assertClose(readVertex(15)[0], 0.55, '-1 v15.x');

    // Persist keyform at +0.5 -> revision becomes 2 and keyformValues includes 0.5
    engine.setParameterPreview(1, 0.5);
    const kfSnap = engine.commitParameterKeyform(1);
    assert.equal(kfSnap.documentRevision, 2);
    assert.deepEqual(kfSnap.keyformValues, [-1, 0, 0.5, 1]);
    assert.equal(kfSnap.matchedKeyformIndex, 2);

    // Discard preview -> returns to default 0.0 without changing revision
    const discarded = engine.discardParameterPreview(1);
    assert.equal(discarded.isPreviewActive, false);
    assertClose(discarded.effectiveValue, 0.0, 'discarded effective');
    assert.equal(discarded.documentRevision, 2);
    assertClose(readVertex(15)[0], 1.0, 'discarded v15.x');

    // Commit preview as persisted default -> revision becomes 3
    engine.setParameterPreview(1, 0.5);
    const committedDefault = engine.commitParameterDefault(1);
    assert.equal(committedDefault.isPreviewActive, false);
    assertClose(committedDefault.defaultValue, 0.5, 'committed default');
    assert.equal(committedDefault.documentRevision, 3);

    // Reject NaN and unknown param ID cleanly via Rust core
    assert.throws(
      () => engine.setParameterPreview(1, Number.NaN),
      (err: unknown) =>
        err instanceof HayatSdkError && err.code === 'CORE_VALIDATION_ERROR'
    );
    assert.throws(
      () => engine.setParameterPreview(999, 0.25),
      (err: unknown) =>
        err instanceof HayatSdkError && err.code === 'CORE_VALIDATION_ERROR'
    );
  } finally {
    engine.dispose();
  }
});

test('Slice 03 #22 WASM/SDK parity: canonical commands, idempotency, revision conflicts, and undo/redo', async () => {
  const { COMMAND_SCHEMA_VERSION, HayatCommandError } = await import('./index');
  const engine = await HayatEngine.createFixture('deformable-3x3-bend');
  try {
    const projectId = engine.getProjectId();
    assert.equal(projectId, 'hayat-local-demo');
    assert.equal(engine.getSceneNodes().length, 1);
    assert.equal(engine.getHistory().undoCount, 0);

    // Invalid out-of-range edit rejected atomically
    assert.throws(
      () =>
        engine.applyCommand({
          version: COMMAND_SCHEMA_VERSION,
          command_id: 'sdk-bad-1',
          project_id: projectId,
          base_revision: 1,
          actor: { kind: 'mcp_agent', label: 'MCP Agent' },
          payload: { type: 'set_parameter_default', param_id: 1, default_value: 4.5 },
        }),
      (err: unknown) =>
        err instanceof HayatCommandError && err.rejection.code === 'validation_error'
    );
    assert.equal(engine.getDocumentRevision(), 1);
    assert.equal(engine.getHistory().undoCount, 0);

    // Valid MCP agent edit applies cleanly and updates geometry
    const applyCmd = {
      version: COMMAND_SCHEMA_VERSION,
      command_id: 'sdk-mcp-1',
      project_id: projectId,
      base_revision: 1,
      actor: { kind: 'mcp_agent' as const, label: 'MCP Agent' },
      payload: { type: 'set_parameter_default' as const, param_id: 1, default_value: 0.5 },
    };
    const res1 = engine.applyCommand(applyCmd);
    assert.equal(res1.deduplicated, false);
    assert.equal(res1.revisionAfter, 2);
    assert.equal(res1.history.undoCount, 1);
    assert.equal(res1.history.undoStack[0].actor.kind, 'mcp_agent');
    assertClose(engine.getDrawList().items[0].positions[15 * 2], 1.225, 'deformed v15.x');

    // Duplicate command_id retry returns deduplicated=true without mutating state
    const retry = engine.applyCommand(applyCmd);
    assert.equal(retry.deduplicated, true);
    assert.equal(engine.getDocumentRevision(), 2);
    assert.equal(engine.getHistory().undoCount, 1);

    // Stale base_revision rejected with structured RevisionConflict
    assert.throws(
      () =>
        engine.applyCommand({
          version: COMMAND_SCHEMA_VERSION,
          command_id: 'sdk-stale-1',
          project_id: projectId,
          base_revision: 1,
          actor: { kind: 'human', label: 'Human' },
          payload: { type: 'set_parameter_default', param_id: 1, default_value: -0.5 },
        }),
      (err: unknown) =>
        err instanceof HayatCommandError &&
        err.rejection.code === 'revision_conflict' &&
        err.rejection.expectedRevision === 1 &&
        err.rejection.actualRevision === 2
    );

    // Human undo reverts agent edit back to neutral rest geometry
    const undone = engine.applyCommand({
      version: COMMAND_SCHEMA_VERSION,
      command_id: 'sdk-undo-1',
      project_id: projectId,
      base_revision: 2,
      actor: { kind: 'human', label: 'Human' },
      payload: { type: 'undo' },
    });
    assert.equal(undone.revisionAfter, 3);
    assert.equal(undone.history.undoCount, 0);
    assert.equal(undone.history.redoCount, 1);
    assertClose(engine.getParameters()[0].defaultValue, 0.0, 'undone default');
    assertClose(engine.getDrawList().items[0].positions[15 * 2], 1.0, 'restored v15.x');
  } finally {
    engine.dispose();
  }
});
