import test from 'node:test';
import assert from 'node:assert/strict';
import {
  COMMAND_SCHEMA_VERSION,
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

test('Slice 04 WASM/SDK parity: Coral Puppet multi-part hierarchy, visibility, reparenting, texture replace, and .hayat round-trip', async () => {
  const { COMMAND_SCHEMA_VERSION, HAYAT_FORMAT_MAGIC, HAYAT_FORMAT_VERSION, HayatCommandError } =
    await import('./index');
  const engine = await HayatEngine.createFixture('coral-puppet');
  try {
    const nodes = engine.getSceneNodes();
    assert.equal(nodes.length, 6);
    assert.equal(engine.getParameters().length, 4);

    const drawList = engine.getDrawList();
    assert.equal(drawList.items.length, 6);
    // Sorted ascending back-to-front by draw_order
    assert.deepEqual(
      drawList.items.map((i) => i.drawOrder),
      [6, 10, 14, 20, 25, 30]
    );

    // Rotate Head (node 4) by +30 deg -> Eyes (6) & Hair Crest (5) world translations move
    const beforeEyes = nodes.find((n) => n.nodeId === 6)!.worldTranslation;
    engine.applyCommand({
      version: COMMAND_SCHEMA_VERSION,
      command_id: 's04-rot-head',
      project_id: engine.getProjectId(),
      base_revision: engine.getDocumentRevision(),
      actor: { kind: 'human', label: 'Human' },
      payload: {
        type: 'set_node_transform',
        node_id: 4,
        transform: {
          translation: [0, 0.34],
          rotation: Math.PI / 6,
          scale: [1, 1],
        },
      },
    });
    const afterEyes = engine.getSceneNodes().find((n) => n.nodeId === 6)!.worldTranslation;
    assert.ok(
      Math.hypot(afterEyes[0] - beforeEyes[0], afterEyes[1] - beforeEyes[1]) > 0.05,
      'Eyes should inherit Head rotation'
    );

    // Cycle rejection: reparenting Torso (1) under Eyes (6) must fail cleanly
    assert.throws(
      () =>
        engine.applyCommand({
          version: COMMAND_SCHEMA_VERSION,
          command_id: 's04-cycle',
          project_id: engine.getProjectId(),
          base_revision: engine.getDocumentRevision(),
          actor: { kind: 'human', label: 'Human' },
          payload: { type: 'reparent_node', node_id: 1, parent_id: 6 },
        }),
      (err: unknown) =>
        err instanceof HayatCommandError && err.rejection.code === 'validation_error'
    );

    // Hiding Head (4) hides Head, Eyes (6), Hair Crest (5) -> 3 draw items remain
    engine.applyCommand({
      version: COMMAND_SCHEMA_VERSION,
      command_id: 's04-hide-head',
      project_id: engine.getProjectId(),
      base_revision: engine.getDocumentRevision(),
      actor: { kind: 'human', label: 'Human' },
      payload: { type: 'set_node_visibility', node_id: 4, visible: false },
    });
    assert.equal(engine.getDrawList().items.length, 3);

    // Undo restores all 6 visible parts
    engine.applyCommand({
      version: COMMAND_SCHEMA_VERSION,
      command_id: 's04-undo-hide',
      project_id: engine.getProjectId(),
      base_revision: engine.getDocumentRevision(),
      actor: { kind: 'human', label: 'Human' },
      payload: { type: 'undo' },
    });
    assert.equal(engine.getDrawList().items.length, 6);

    // Binary texture replacement + undo
    const rgba = new Uint8Array(4 * 4 * 4);
    rgba.fill(200);
    engine.replaceTextureCommand({
      commandId: 's04-tex-replace',
      baseRevision: engine.getDocumentRevision(),
      actorLabel: 'Human',
      textureId: 2,
      width: 4,
      height: 4,
      straightSrgbRgba: rgba,
    });
    assert.equal(engine.getTexture(2).width, 4);

    // Serialize to native .hayat JSON and reload cleanly into a fresh engine
    const serialized = engine.serializeDocumentJson();
    const parsed = JSON.parse(serialized) as {
      magic: string;
      format_version: number;
      document_revision: number;
    };
    assert.equal(parsed.magic, HAYAT_FORMAT_MAGIC);
    assert.equal(parsed.format_version, HAYAT_FORMAT_VERSION);
    assert.equal(parsed.document_revision, engine.getDocumentRevision());

    const reloaded = await HayatEngine.fromDocumentJson(serialized);
    try {
      assert.equal(reloaded.getProjectId(), engine.getProjectId());
      assert.equal(reloaded.getDocumentRevision(), engine.getDocumentRevision());
      assert.equal(reloaded.getSceneNodes().length, 6);
      assert.equal(reloaded.getTexture(2).width, 4);
      const reloadedEyes = reloaded.getSceneNodes().find((n) => n.nodeId === 6)!.worldTranslation;
      assertClose(reloadedEyes[0], afterEyes[0], 'reloaded eyes.x');
      assertClose(reloadedEyes[1], afterEyes[1], 'reloaded eyes.y');
    } finally {
      reloaded.dispose();
    }

    // Corrupt .hayat JSON rejected cleanly
    await assert.rejects(
      () => HayatEngine.fromDocumentJson('{"magic":"WRONG","format_version":99}'),
      (err: unknown) =>
        err instanceof HayatSdkError && err.code === 'CORE_VALIDATION_ERROR'
    );
  } finally {
    engine.dispose();
  }
});

test('Slice 05 WASM/SDK parity: Alpha-Contour Auto-Mesh, PNG part import, and binary RLE PSD import with loss report', async () => {
  const { COMMAND_SCHEMA_VERSION } = await import('./index');

  // 1. Auto-Mesh on Coral Puppet Hair Crest (node 5) + Hair Sway preservation + Undo
  const engine = await HayatEngine.createFixture('coral-puppet');
  try {
    const beforeHair = engine.getSceneNodes().find((n) => n.nodeId === 5)!;
    assert.equal(beforeHair.vertexCount, 16);

    const meshRes = engine.applyCommand({
      version: COMMAND_SCHEMA_VERSION,
      command_id: 's05-automesh-hair',
      project_id: engine.getProjectId(),
      base_revision: engine.getDocumentRevision(),
      actor: { kind: 'human', label: 'Human' },
      payload: { type: 'auto_mesh_node', node_id: 5, density: 8 },
    });
    assert.equal(meshRes.deduplicated, false);

    const afterHair = engine.getSceneNodes().find((n) => n.nodeId === 5)!;
    assert.notEqual(afterHair.vertexCount, 16);
    assert.ok(afterHair.vertexCount < 81, 'transparent corner cells should be pruned');
    assert.ok(afterHair.triangleCount >= 4, 'auto-mesh should produce valid CCW triangles');

    // Hair Sway parameter (param 1) still deforms the regenerated hair mesh
    const neutralItem = engine.getDrawList().items.find((i) => i.nodeId === 5)!;
    const neutralPos = Array.from(neutralItem.positions);
    engine.setParameterPreview(1, 1.0);
    const swayedItem = engine.getDrawList().items.find((i) => i.nodeId === 5)!;
    const maxDelta = swayedItem.positions.reduce(
      (acc, v, idx) => Math.max(acc, Math.abs(v - neutralPos[idx])),
      0
    );
    assert.ok(maxDelta > 0.05, 'Hair Sway parameter should stay smoothly bound after auto-mesh');
    engine.discardParameterPreview(1);

    // Undo restores exact original 16-vertex mesh
    engine.applyCommand({
      version: COMMAND_SCHEMA_VERSION,
      command_id: 's05-undo-automesh',
      project_id: engine.getProjectId(),
      base_revision: engine.getDocumentRevision(),
      actor: { kind: 'human', label: 'Human' },
      payload: { type: 'undo' },
    });
    assert.equal(engine.getSceneNodes().find((n) => n.nodeId === 5)!.vertexCount, 16);

    // 2. Import new PNG part layer atomically + Undo
    const w = 16;
    const h = 16;
    const rgba = new Uint8Array(w * h * 4);
    for (let y = 2; y < 14; y++) {
      for (let x = 2; x < 14; x++) {
        const off = (y * w + x) * 4;
        rgba[off] = 255;
        rgba[off + 1] = 107;
        rgba[off + 2] = 120;
        rgba[off + 3] = 255;
      }
    }
    engine.importPartLayerCommand({
      commandId: 's05-import-png',
      baseRevision: engine.getDocumentRevision(),
      actorLabel: 'Human',
      name: 'Coral Badge',
      parentId: null,
      drawOrder: 40,
      width: w,
      height: h,
      position: [0.2, 0.1],
      targetWidth: 0.7,
      opacity: 0.95,
      visible: true,
      autoMeshDensity: 5,
      straightSrgbRgba: rgba,
    });
    assert.equal(engine.getSceneNodes().length, 7);
    assert.equal(engine.getSceneNodes().find((n) => n.name === 'Coral Badge')?.drawOrder, 40);

    engine.applyCommand({
      version: COMMAND_SCHEMA_VERSION,
      command_id: 's05-undo-png',
      project_id: engine.getProjectId(),
      base_revision: engine.getDocumentRevision(),
      actor: { kind: 'human', label: 'Human' },
      payload: { type: 'undo' },
    });
    assert.equal(engine.getSceneNodes().length, 6);
  } finally {
    engine.dispose();
  }

  // 3. Real binary PackBits RLE PSD import + explicit loss report + malformed rejection
  const psdBytes = await HayatEngine.buildSamplePsdBytes();
  assert.equal(String.fromCharCode(...psdBytes.slice(0, 4)), '8BPS');

  const { engine: psdEngine, report } = await HayatEngine.fromPsdBytes(
    psdBytes,
    'living-coral-emblem.psd',
    6
  );
  try {
    assert.equal(report.sourceWidth, 256);
    assert.equal(report.sourceHeight, 256);
    assert.equal(report.importedParts, 4);
    assert.equal(report.skippedLayers, 1);
    assert.equal(report.losses.length, 2);
    assert.ok(
      report.losses.some((l) => l.kind === 'blend_mode_fallback' && l.layerName === 'Multiply Rim Shade')
    );
    assert.ok(
      report.losses.some((l) => l.kind === 'empty_layer_skipped' && l.layerName === 'Empty Guide Layer')
    );
    assert.equal(psdEngine.getSceneNodes().length, 4);
    assert.equal(psdEngine.getDrawList().items.length, 4);
  } finally {
    psdEngine.dispose();
  }

  await assert.rejects(
    () => HayatEngine.fromPsdBytes(new Uint8Array([0, 1, 2, 3]), 'broken.psd', 6),
    (err: unknown) =>
      err instanceof HayatSdkError && err.code === 'CORE_VALIDATION_ERROR'
  );
});

test('Slice 06 WASM/SDK parity: 2D bilinear pad, transform/mesh deformers, .hayat round-trip, and direct vertex sculpting', async () => {
  const { COMMAND_SCHEMA_VERSION, HayatCommandError } = await import('./index');
  const engine = await HayatEngine.createFixture('coral-puppet');
  try {
    const params2d = engine.getParameters2D();
    assert.equal(params2d.length, 1);
    assert.equal(params2d[0].name, 'Head Angle XY');
    assert.deepEqual(params2d[0].boundNodeIds, [4, 5, 6]);
    assert.equal(engine.inspectScene().parameters2D.length, 1);

    const neutralHead = engine.getSceneNodes().find((n) => n.nodeId === 4)!.worldTranslation;
    const neutralEyes = engine.getSceneNodes().find((n) => n.nodeId === 6)!.worldTranslation;

    // 1. Transient 2D preview moves Head & Eyes with 2.5D parallax without bumping revision
    const rev0 = engine.getDocumentRevision();
    const prev2d = engine.setParameter2DPreview(1, 0.75, 0.5);
    assert.equal(prev2d.isPreviewActive, true);
    assertClose(prev2d.effectiveX, 0.75, '2d preview x');
    assertClose(prev2d.effectiveY, 0.5, '2d preview y');
    assert.equal(engine.getDocumentRevision(), rev0);

    const turnedHead = engine.getSceneNodes().find((n) => n.nodeId === 4)!.worldTranslation;
    const turnedEyes = engine.getSceneNodes().find((n) => n.nodeId === 6)!.worldTranslation;
    assert.ok(turnedHead[0] > neutralHead[0] + 0.03);
    assert.ok(turnedEyes[0] - neutralEyes[0] > turnedHead[0] - neutralHead[0] + 0.03);

    // Commit 2D default & verify .hayat round-trip
    engine.applyCommand({
      version: COMMAND_SCHEMA_VERSION,
      command_id: 's06-commit-2d-sdk',
      project_id: engine.getProjectId(),
      base_revision: engine.getDocumentRevision(),
      actor: { kind: 'human', label: 'Human' },
      payload: { type: 'commit_parameter_2d_default', param_id: 1 },
    });
    const saved = engine.serializeDocumentJson();
    const reloaded = await HayatEngine.fromDocumentJson(saved);
    try {
      const r2d = reloaded.getParameters2D()[0];
      assertClose(r2d.defaultX, 0.75, 'reloaded 2d x');
      assertClose(r2d.defaultY, 0.5, 'reloaded 2d y');
    } finally {
      reloaded.dispose();
    }

    // Undo restores (0, 0)
    engine.applyCommand({
      version: COMMAND_SCHEMA_VERSION,
      command_id: 's06-undo-2d-sdk',
      project_id: engine.getProjectId(),
      base_revision: engine.getDocumentRevision(),
      actor: { kind: 'human', label: 'Human' },
      payload: { type: 'undo' },
    });
    assertClose(engine.getParameters2D()[0].defaultX, 0.0, 'undone 2d x');

    // 2. Direct canvas vertex pick + preview + keyform sculpt + undo on Hair Crest (node 5, param 1)
    const dl0 = engine.getDrawList();
    const hair0 = dl0.items.find((i) => i.nodeId === 5)!;
    const vIdx = 12;
    const origX = hair0.positions[vIdx * 2];
    const origY = hair0.positions[vIdx * 2 + 1];

    const picked = engine.pickVertexAtWorld(5, origX + 0.01, origY - 0.01, 0.08);
    assert.equal(picked, vIdx);

    engine.setParameterPreview(1, 0.5);
    const targetX = origX + 0.12;
    const targetY = origY + 0.08;
    engine.setSculptPreviewVertex(5, vIdx, targetX, targetY);
    const dlPrev = engine.getDrawList().items.find((i) => i.nodeId === 5)!;
    assertClose(dlPrev.positions[vIdx * 2], targetX, 'sculpt preview x');
    assertClose(dlPrev.positions[vIdx * 2 + 1], targetY, 'sculpt preview y');
    engine.clearSculptPreview();

    engine.applyCommand({
      version: COMMAND_SCHEMA_VERSION,
      command_id: 's06-sculpt-kf-sdk',
      project_id: engine.getProjectId(),
      base_revision: engine.getDocumentRevision(),
      actor: { kind: 'human', label: 'Human' },
      payload: {
        type: 'sculpt_mesh_vertices',
        node_id: 5,
        param_id: 1,
        edits: [{ vertex_index: vIdx, world_position: [targetX, targetY] }],
      },
    });
    const dlAfter = engine.getDrawList().items.find((i) => i.nodeId === 5)!;
    assertClose(dlAfter.positions[vIdx * 2], targetX, 'sculpted kf x');
    assertClose(dlAfter.positions[vIdx * 2 + 1], targetY, 'sculpted kf y');

    // Folding rest mesh triangle rejected atomically
    assert.throws(
      () =>
        engine.applyCommand({
          version: COMMAND_SCHEMA_VERSION,
          command_id: 's06-bad-fold-sdk',
          project_id: engine.getProjectId(),
          base_revision: engine.getDocumentRevision(),
          actor: { kind: 'human', label: 'Human' },
          payload: {
            type: 'sculpt_mesh_vertices',
            node_id: 2,
            param_id: null,
            edits: [{ vertex_index: 0, world_position: [10, 10] }],
          },
        }),
      (err: unknown) =>
        err instanceof HayatCommandError && err.rejection.code === 'validation_error'
    );
  } finally {
    engine.dispose();
  }
});

test('Slice 07 WASM/SDK parity: deterministic spring physics, timeline playback/scrubbing, keyframe authoring, and .hayat round-trip', async () => {
  const { COMMAND_SCHEMA_VERSION, HayatCommandError } = await import('./index');
  const engine = await HayatEngine.createFixture('coral-puppet');
  try {
    const rev0 = engine.getDocumentRevision();
    assert.equal(engine.isPhysicsSettled(), true);

    const rigs0 = engine.getPhysicsRigs();
    assert.equal(rigs0.length, 1);
    assert.equal(rigs0[0].name, 'Hair Inertia Spring');

    const tl0 = engine.getTimeline();
    assert.ok(tl0, 'coral-puppet should include default Idle Look & Blink clip');
    assert.equal(tl0.name, 'Idle Look & Blink');
    assert.equal(tl0.tracks.length, 4);
    assert.equal(engine.inspectScene().physicsRigs.length, 1);
    assert.equal(engine.inspectScene().timeline?.clipId, 1);

    // 1. Step playback 0.6s -> revision unchanged, Head Angle X animated, Hair Inertia Spring active
    for (let i = 0; i < 36; i++) {
      engine.stepSimulation(1 / 60, true);
    }
    assert.equal(engine.getDocumentRevision(), rev0);
    const tlMid = engine.getTimeline()!;
    assert.ok(Math.abs(tlMid.currentTime - 0.6) < 0.02);
    assert.ok(engine.getParameters2D()[0].effectiveX > 0.3);
    assert.ok(Math.abs(engine.getPhysicsRigs()[0].currentOutput) > 0.01);

    // 2. Tune spring physics via canonical command + .hayat round-trip
    engine.applyCommand({
      version: COMMAND_SCHEMA_VERSION,
      command_id: 's07-sdk-tune',
      project_id: engine.getProjectId(),
      base_revision: engine.getDocumentRevision(),
      actor: { kind: 'human', label: 'Human' },
      payload: {
        type: 'set_physics_rig_config',
        rig_id: 1,
        enabled: true,
        stiffness: 72,
        damping: 8.5,
        input_gain: 0.32,
        velocity_gain: 0.4,
      },
    });
    assertClose(engine.getPhysicsRigs()[0].stiffness, 72, 'tuned stiffness');

    // 3. Upsert timeline keyframe via canonical command, scrub to it, round-trip .hayat, delete + undo
    const beforeCount = engine.getTimeline()!.tracks.find((t) => t.id === 'head_x')!.keyframes.length;
    engine.applyCommand({
      version: COMMAND_SCHEMA_VERSION,
      command_id: 's07-sdk-kf',
      project_id: engine.getProjectId(),
      base_revision: engine.getDocumentRevision(),
      actor: { kind: 'human', label: 'Human' },
      payload: {
        type: 'upsert_timeline_keyframe',
        clip_id: 1,
        track_id: 'head_x',
        time: 2.5,
        value: 0.88,
        easing: 'ease_in_out',
      },
    });
    assert.equal(
      engine.getTimeline()!.tracks.find((t) => t.id === 'head_x')!.keyframes.length,
      beforeCount + 1
    );
    engine.scrubTimeline(2.5);
    assertClose(engine.getParameters2D()[0].effectiveX, 0.88, 'scrubbed authored keyframe');

    const saved = engine.serializeDocumentJson();
    const reloaded = await HayatEngine.fromDocumentJson(saved);
    try {
      assertClose(reloaded.getPhysicsRigs()[0].stiffness, 72, 'reloaded stiffness');
      reloaded.scrubTimeline(2.5);
      assertClose(reloaded.getParameters2D()[0].effectiveX, 0.88, 'reloaded authored keyframe');
    } finally {
      reloaded.dispose();
    }

    // Invalid physics stiffness rejected atomically
    assert.throws(
      () =>
        engine.applyCommand({
          version: COMMAND_SCHEMA_VERSION,
          command_id: 's07-sdk-bad-phys',
          project_id: engine.getProjectId(),
          base_revision: engine.getDocumentRevision(),
          actor: { kind: 'mcp_agent', label: 'MCP Agent' },
          payload: {
            type: 'set_physics_rig_config',
            rig_id: 1,
            enabled: true,
            stiffness: 999,
            damping: 5,
            input_gain: 0.2,
            velocity_gain: 0.2,
          },
        }),
      (err: unknown) =>
        err instanceof HayatCommandError && err.rejection.code === 'validation_error'
    );

    // Delete authored keyframe
    engine.applyCommand({
      version: COMMAND_SCHEMA_VERSION,
      command_id: 's07-sdk-del-kf',
      project_id: engine.getProjectId(),
      base_revision: engine.getDocumentRevision(),
      actor: { kind: 'human', label: 'Human' },
      payload: {
        type: 'delete_timeline_keyframe',
        clip_id: 1,
        track_id: 'head_x',
        time: 2.5,
      },
    });
    assert.equal(
      engine.getTimeline()!.tracks.find((t) => t.id === 'head_x')!.keyframes.length,
      beforeCount
    );
  } finally {
    engine.dispose();
  }
});

test('Live transient opacity & physics previews update DrawList and rigs without bumping revision', async () => {
  const engine = await HayatEngine.createFixture('coral-puppet');
  try {
    const rev0 = engine.getDocumentRevision();
    engine.setNodeOpacityPreview(1, 0.42);
    assert.equal(engine.getDocumentRevision(), rev0);
    const torsoItem = engine.getDrawList().items.find((i) => i.nodeId === 1)!;
    assertClose(torsoItem.opacity, 0.42, 'preview torso opacity');
    assertClose(
      engine.getSceneNodes().find((n) => n.nodeId === 1)!.opacity,
      1.0,
      'persisted opacity'
    );

    engine.clearNodeOpacityPreview(1);
    assertClose(
      engine.getDrawList().items.find((i) => i.nodeId === 1)!.opacity,
      1.0,
      'restored torso opacity'
    );

    const prevRig = engine.setPhysicsRigPreview({
      rigId: 1,
      enabled: true,
      stiffness: 88,
      damping: 4.2,
      inputGain: 0.62,
      velocityGain: 0.5,
    });
    assert.equal(engine.getDocumentRevision(), rev0);
    assertClose(prevRig.stiffness, 88, 'preview rig stiffness');
    assertClose(engine.getPhysicsRigs()[0].inputGain, 0.62, 'preview rig inputGain');

    engine.clearPhysicsRigPreview(1);
    assertClose(engine.getPhysicsRigs()[0].stiffness, 46, 'restored rig stiffness');
  } finally {
    engine.dispose();
  }
});

test('Slice 08 WASM/SDK parity: HAYAT2D_RUNTIME v1 bundle export, stats, hydration, and validation', async () => {
  const engine = await HayatEngine.createFixture('coral-puppet');
  try {
    const stats = engine.getRuntimeExportStats();
    assert.equal(stats.partCount, 6);
    assert.equal(stats.textureCount, 6);
    assert.equal(stats.meshCount, 6);
    assert.equal(stats.parameter1DCount, 4);
    assert.equal(stats.parameter2DCount, 1);
    assert.equal(stats.physicsRigCount, 1);
    assert.equal(stats.clipCount, 3);
    assert.equal(stats.prunedTextures, 0);
    assert.equal(stats.prunedMeshes, 0);

    const bundleJson = engine.exportRuntimeBundleJson();
    const parsed = JSON.parse(bundleJson) as { magic: string; format_version: number };
    assert.equal(parsed.magic, 'HAYAT2D_RUNTIME');
    assert.equal(parsed.format_version, 1);

    const player = await HayatEngine.fromRuntimeBundleJson(bundleJson);
    try {
      assert.equal(player.getProjectId(), engine.getProjectId());
      assert.equal(player.getDrawList().items.length, 6);
      assert.equal(player.getPhysicsRigs().length, 1);
      assert.equal(player.getTimeline()?.tracks.length, 4);
      player.stepSimulation(0.05, true);
      assert.ok((player.getTimeline()?.currentTime ?? 0) > 0.04);
    } finally {
      player.dispose();
    }

    await assert.rejects(
      () => HayatEngine.fromRuntimeBundleJson(bundleJson.replace('HAYAT2D_RUNTIME', 'BAD_MAGIC')),
      (err: unknown) => err instanceof HayatSdkError && err.code === 'CORE_VALIDATION_ERROR'
    );
  } finally {
    engine.dispose();
  }
});

test('Slice 09 WASM/SDK parity: stencil clipping masks, hidden maskOnlyItems, linear blend modes, and undo/roundtrip', async () => {
  const { COMMAND_SCHEMA_VERSION, HayatCommandError } = await import('./index');
  const engine = await HayatEngine.createFixture('clipping-mask-blend');
  try {
    const dl = engine.getDrawList();
    assert.equal(dl.items.length, 7);
    assert.equal(dl.maskOnlyItems.length, 1);
    assert.equal(dl.maskOnlyItems[0].nodeId, 4);

    const stripe = dl.items.find((i) => i.nodeId === 3)!;
    assert.equal(stripe.maskMode, 'mask');
    assert.deepEqual(stripe.maskSourceIds, [2]);
    assert.equal(dl.items.find((i) => i.nodeId === 5)!.maskMode, 'dodge_mask');
    assert.equal(dl.items.find((i) => i.nodeId === 6)!.blendMode, 'multiply');
    assert.equal(dl.items.find((i) => i.nodeId === 7)!.blendMode, 'screen');
    assert.equal(dl.items.find((i) => i.nodeId === 8)!.blendMode, 'additive');

    // Apply canonical blend mode & masking commands
    engine.applyCommand({
      version: COMMAND_SCHEMA_VERSION,
      command_id: 's09-sdk-blend',
      project_id: engine.getProjectId(),
      base_revision: engine.getDocumentRevision(),
      actor: { kind: 'human', label: 'Human' },
      payload: { type: 'set_node_blend_mode', node_id: 3, blend_mode: 'additive' },
    });
    assert.equal(engine.getSceneNodes().find((n) => n.nodeId === 3)!.blendMode, 'additive');

    engine.applyCommand({
      version: COMMAND_SCHEMA_VERSION,
      command_id: 's09-sdk-mask',
      project_id: engine.getProjectId(),
      base_revision: engine.getDocumentRevision(),
      actor: { kind: 'human', label: 'Human' },
      payload: {
        type: 'set_node_masking',
        node_id: 3,
        mask_mode: 'dodge_mask',
        mask_threshold: 0.4,
        mask_source_ids: [2, 4],
      },
    });
    const updated3 = engine.getSceneNodes().find((n) => n.nodeId === 3)!;
    assert.equal(updated3.maskMode, 'dodge_mask');
    assertClose(updated3.maskThreshold, 0.4, 'maskThreshold');
    assert.deepEqual(updated3.maskSourceIds, [2, 4]);

    // Self-masking rejected atomically
    assert.throws(
      () =>
        engine.applyCommand({
          version: COMMAND_SCHEMA_VERSION,
          command_id: 's09-sdk-self-mask',
          project_id: engine.getProjectId(),
          base_revision: engine.getDocumentRevision(),
          actor: { kind: 'mcp_agent', label: 'MCP Agent' },
          payload: {
            type: 'set_node_masking',
            node_id: 3,
            mask_mode: 'mask',
            mask_threshold: 0.5,
            mask_source_ids: [3],
          },
        }),
      (err: unknown) =>
        err instanceof HayatCommandError && err.rejection.code === 'validation_error'
    );

    // Runtime bundle round-trip preserves blend modes & clipping masks
    const bundleJson = engine.exportRuntimeBundleJson();
    const player = await HayatEngine.fromRuntimeBundleJson(bundleJson);
    try {
      const pdl = player.getDrawList();
      assert.equal(pdl.maskOnlyItems.length, 1);
      const p3 = pdl.items.find((i) => i.nodeId === 3)!;
      assert.equal(p3.blendMode, 'additive');
      assert.equal(p3.maskMode, 'dodge_mask');
      assert.deepEqual(p3.maskSourceIds, [2, 4]);
    } finally {
      player.dispose();
    }

    // Undo reverts masking
    engine.applyCommand({
      version: COMMAND_SCHEMA_VERSION,
      command_id: 's09-sdk-undo',
      project_id: engine.getProjectId(),
      base_revision: engine.getDocumentRevision(),
      actor: { kind: 'human', label: 'Human' },
      payload: { type: 'undo' },
    });
    assert.equal(engine.getSceneNodes().find((n) => n.nodeId === 3)!.maskMode, 'mask');
  } finally {
    engine.dispose();
  }
});

test('Slice 10 WASM/SDK parity: hierarchical Warp Deformer cages, handle picking, live preview, multi-part warp, and round-trips', async () => {
  const { COMMAND_SCHEMA_VERSION, HayatCommandError } = await import('./index');
  const engine = await HayatEngine.createFixture('coral-puppet');
  try {
    const warps0 = engine.getWarpDeformers();
    assert.equal(warps0.length, 1);
    assert.equal(warps0[0].deformerId, 1);
    assert.equal(warps0[0].cols, 3);
    assert.equal(warps0[0].rows, 3);
    assert.equal(warps0[0].evaluatedPointsWorld.length, 9);
    assert.deepEqual(warps0[0].targetNodeIds, [4, 5, 6]);
    assert.equal(engine.inspectScene().warpDeformers.length, 1);

    const beforeHead = new Float32Array(
      engine.getDrawList().items.find((i) => i.nodeId === 4)!.positions
    );
    const beforeHair = new Float32Array(
      engine.getDrawList().items.find((i) => i.nodeId === 5)!.positions
    );

    const h7 = warps0[0].evaluatedPointsWorld[7];
    const picked = engine.pickWarpHandleAtWorld(1, h7[0] + 0.01, h7[1] - 0.01, 0.08);
    assert.equal(picked, 7);

    // Transient preview moves Head & Hair without bumping revision
    const rev0 = engine.getDocumentRevision();
    const target: [number, number] = [h7[0] + 0.3, h7[1] + 0.2];
    engine.setWarpHandlePreview(1, 7, target[0], target[1]);
    assert.equal(engine.getDocumentRevision(), rev0);
    const previewHair = engine.getDrawList().items.find((i) => i.nodeId === 5)!.positions;
    let maxHairShift = 0;
    for (let i = 0; i < beforeHair.length; i += 2) {
      maxHairShift = Math.max(
        maxHairShift,
        Math.hypot(previewHair[i] - beforeHair[i], previewHair[i + 1] - beforeHair[i + 1])
      );
    }
    assert.ok(maxHairShift > 0.15, `expected warp preview to move Hair Crest (shift=${maxHairShift})`);
    engine.clearWarpPreview();

    // Commit handle warp via canonical command
    engine.applyCommand({
      version: COMMAND_SCHEMA_VERSION,
      command_id: 's10-sdk-warp-commit',
      project_id: engine.getProjectId(),
      base_revision: rev0,
      actor: { kind: 'human', label: 'Human' },
      payload: {
        type: 'set_warp_deformer_handles',
        deformer_id: 1,
        edits: [{ handle_index: 7, world_position: target }],
      },
    });
    assert.equal(engine.getDocumentRevision(), rev0 + 1);
    const afterHead = engine.getDrawList().items.find((i) => i.nodeId === 4)!.positions;
    let maxHeadShift = 0;
    for (let i = 0; i < beforeHead.length; i += 2) {
      maxHeadShift = Math.max(
        maxHeadShift,
        Math.hypot(afterHead[i] - beforeHead[i], afterHead[i + 1] - beforeHead[i + 1])
      );
    }
    assert.ok(maxHeadShift > 0.1, `expected committed warp to deform Head (shift=${maxHeadShift})`);

    // Out-of-bounds handle index rejected atomically
    assert.throws(
      () =>
        engine.applyCommand({
          version: COMMAND_SCHEMA_VERSION,
          command_id: 's10-sdk-bad-handle',
          project_id: engine.getProjectId(),
          base_revision: engine.getDocumentRevision(),
          actor: { kind: 'mcp_agent', label: 'MCP Agent' },
          payload: {
            type: 'set_warp_deformer_handles',
            deformer_id: 1,
            edits: [{ handle_index: 42, world_position: [0, 0] }],
          },
        }),
      (err: unknown) =>
        err instanceof HayatCommandError && err.rejection.code === 'validation_error'
    );

    // Runtime bundle round-trip preserves warp deformer & deformed vertices
    const stats = engine.getRuntimeExportStats();
    assert.equal(stats.warpDeformerCount, 1);
    const bundleJson = engine.exportRuntimeBundleJson();
    const player = await HayatEngine.fromRuntimeBundleJson(bundleJson);
    try {
      assert.equal(player.getWarpDeformers().length, 1);
      assertClose(player.getWarpDeformers()[0].evaluatedPointsWorld[7][0], target[0], 'rt h7 x');
      assertClose(player.getWarpDeformers()[0].evaluatedPointsWorld[7][1], target[1], 'rt h7 y');
    } finally {
      player.dispose();
    }

    // Undo restores neutral offsets cleanly
    engine.applyCommand({
      version: COMMAND_SCHEMA_VERSION,
      command_id: 's10-sdk-undo',
      project_id: engine.getProjectId(),
      base_revision: engine.getDocumentRevision(),
      actor: { kind: 'human', label: 'Human' },
      payload: { type: 'undo' },
    });
    assertClose(engine.getWarpDeformers()[0].baseOffsets[7][0], 0, 'undone offset x');
    assertClose(engine.getWarpDeformers()[0].baseOffsets[7][1], 0, 'undone offset y');
  } finally {
    engine.dispose();
  }
});

test('Slice 11: parameter-driven Warp Deformer bindings, keyform authoring, undo, and runtime round-trip', async () => {
  const engine = await HayatEngine.createFixture('coral-puppet');
  try {
    const initialCage = engine.getWarpDeformers()[0];
    assert.equal(initialCage.param2DBindings.length, 1);
    assert.equal(initialCage.param2DBindings[0].paramId, 1);
    assert.equal(initialCage.param2DBindings[0].paramName, 'Head Angle XY');
    assert.equal(initialCage.param1DBindings.length, 1);
    assert.equal(initialCage.param1DBindings[0].paramId, 3);
    assert.equal(initialCage.param1DBindings[0].paramName, 'Breathing');

    // Neutral pose leaves evaluated points equal to rest points
    const restH7 = initialCage.restPointsWorld[7];
    assertClose(initialCage.evaluatedPointsWorld[7][0], restH7[0], 'neutral h7 x');
    assertClose(initialCage.evaluatedPointsWorld[7][1], restH7[1], 'neutral h7 y');

    // Scrubbing Head Angle XY to (+1, 0) flexes the cage automatically
    engine.setParameter2DPreview(1, 1.0, 0.0);
    const rightCage = engine.getWarpDeformers()[0];
    assert.ok(rightCage.param2DBindings[0].activeDeltaNorm > 0.01, 'expected 2D cage flex at (+1, 0)');
    assert.equal(rightCage.param2DBindings[0].onExactKnot, true);

    // Author handle #7 specifically into the (+1, 0) Head Angle XY knot
    const authoredRight: [number, number] = [
      rightCage.evaluatedPointsWorld[7][0] + 0.14,
      rightCage.evaluatedPointsWorld[7][1] + 0.09,
    ];
    engine.applyCommand({
      version: COMMAND_SCHEMA_VERSION,
      command_id: 's11-sdk-author-2d',
      project_id: engine.getProjectId(),
      base_revision: engine.getDocumentRevision(),
      actor: { kind: 'human', label: 'Human' },
      payload: {
        type: 'set_warp_deformer_handles',
        deformer_id: 1,
        edits: [{ handle_index: 7, world_position: authoredRight }],
        binding_target: { kind: 'param_2d', param_id: 1 },
      },
    });
    const afterAuthorRight = engine.getWarpDeformers()[0];
    assertClose(afterAuthorRight.evaluatedPointsWorld[7][0], authoredRight[0], 'authored right x');
    assertClose(afterAuthorRight.evaluatedPointsWorld[7][1], authoredRight[1], 'authored right y');

    // Returning to center (0, 0) leaves neutral pose strictly unaffected
    engine.setParameter2DPreview(1, 0.0, 0.0);
    const centerCage = engine.getWarpDeformers()[0];
    assertClose(centerCage.evaluatedPointsWorld[7][0], restH7[0], 'center isolated x');
    assertClose(centerCage.evaluatedPointsWorld[7][1], restH7[1], 'center isolated y');

    // Halfway (+0.5, 0) interpolates smoothly between center and authored right
    engine.setParameter2DPreview(1, 0.5, 0.0);
    const midCage = engine.getWarpDeformers()[0];
    const expectedMidX = (restH7[0] + authoredRight[0]) * 0.5;
    assert.ok(
      Math.abs(midCage.evaluatedPointsWorld[7][0] - expectedMidX) <= 1e-3,
      `midpoint bilinear x: expected ${expectedMidX}, got ${midCage.evaluatedPointsWorld[7][0]}`
    );

    // Bind Hair Sway (ParamId 1) to cage, verify summary, then unbind and undo
    engine.applyCommand({
      version: COMMAND_SCHEMA_VERSION,
      command_id: 's11-sdk-bind-sway',
      project_id: engine.getProjectId(),
      base_revision: engine.getDocumentRevision(),
      actor: { kind: 'human', label: 'Human' },
      payload: {
        type: 'bind_warp_deformer_parameter',
        deformer_id: 1,
        target: { kind: 'param_1d', param_id: 1 },
      },
    });
    assert.equal(engine.getWarpDeformers()[0].param1DBindings.length, 2);

    // .hayat and HAYAT2D_RUNTIME round-trips preserve bindings and authored 2D keyform
    const docJson = engine.serializeDocumentJson();
    const reopened = await HayatEngine.fromDocumentJson(docJson);
    try {
      assert.equal(reopened.getWarpDeformers()[0].param1DBindings.length, 2);
      reopened.setParameter2DPreview(1, 1.0, 0.0);
      assertClose(
        reopened.getWarpDeformers()[0].evaluatedPointsWorld[7][0],
        authoredRight[0],
        'reopened right x'
      );
    } finally {
      reopened.dispose();
    }

    const runtimeJson = engine.exportRuntimeBundleJson();
    const player = await HayatEngine.fromRuntimeBundleJson(runtimeJson);
    try {
      player.setParameter2DPreview(1, 1.0, 0.0);
      assertClose(
        player.getWarpDeformers()[0].evaluatedPointsWorld[7][0],
        authoredRight[0],
        'runtime player right x'
      );
    } finally {
      player.dispose();
    }

    // Unbind Hair Sway & Undo restores binding cleanly
    engine.applyCommand({
      version: COMMAND_SCHEMA_VERSION,
      command_id: 's11-sdk-unbind-sway',
      project_id: engine.getProjectId(),
      base_revision: engine.getDocumentRevision(),
      actor: { kind: 'human', label: 'Human' },
      payload: {
        type: 'unbind_warp_deformer_parameter',
        deformer_id: 1,
        target: { kind: 'param_1d', param_id: 1 },
      },
    });
    assert.equal(engine.getWarpDeformers()[0].param1DBindings.length, 1);

    engine.applyCommand({
      version: COMMAND_SCHEMA_VERSION,
      command_id: 's11-sdk-undo-unbind',
      project_id: engine.getProjectId(),
      base_revision: engine.getDocumentRevision(),
      actor: { kind: 'human', label: 'Human' },
      payload: { type: 'undo' },
    });
    assert.equal(engine.getWarpDeformers()[0].param1DBindings.length, 2);
  } finally {
    engine.dispose();
  }
});

test('Slice 12 WASM/SDK parity: Soft Brush falloff preview/commit parity, horizontal keyform mirror, and 2D corner synthesis', async () => {
  const engine = await HayatEngine.createFixture('coral-puppet');
  try {
    // 1. Soft Brush warp handle edit at Head Angle XY (+1, 0): preview matches commit identically
    engine.setParameter2DPreview(1, 1.0, 0.0);
    const before = engine.getWarpDeformers()[0];
    const h7 = before.evaluatedPointsWorld[7];
    const h6 = before.evaluatedPointsWorld[6];
    const targetH7: [number, number] = [h7[0] + 0.24, h7[1] + 0.12];
    const brushRadius = 1.15;

    engine.setWarpHandlePreview(1, 7, targetH7[0], targetH7[1], brushRadius);
    const previewPts = engine.getWarpDeformers()[0].evaluatedPointsWorld;
    assertClose(previewPts[7][0], targetH7[0], 'soft brush anchor x');
    assert.ok(
      previewPts[6][0] > h6[0] + 0.01 && previewPts[6][0] < h6[0] + 0.23,
      `neighbor #6 should move smoothly inside brush radius: before=${h6[0]} preview=${previewPts[6][0]}`
    );

    engine.applyCommand({
      version: COMMAND_SCHEMA_VERSION,
      command_id: 's12-sdk-soft-warp-right',
      project_id: engine.getProjectId(),
      base_revision: engine.getDocumentRevision(),
      actor: { kind: 'human', label: 'Human' },
      payload: {
        type: 'set_warp_deformer_handles',
        deformer_id: 1,
        edits: [{ handle_index: 7, world_position: targetH7 }],
        binding_target: { kind: 'param_2d', param_id: 1 },
        brush_radius: brushRadius,
      },
    });
    const commitPts = engine.getWarpDeformers()[0].evaluatedPointsWorld;
    for (let i = 0; i < previewPts.length; i++) {
      assertClose(commitPts[i][0], previewPts[i][0], `soft brush parity x[${i}]`);
      assertClose(commitPts[i][1], previewPts[i][1], `soft brush parity y[${i}]`);
    }

    // 2. Mirror Horizontal copies (+1, 0) into (-1, 0) with exact X symmetry
    engine.applyCommand({
      version: COMMAND_SCHEMA_VERSION,
      command_id: 's12-sdk-mirror-h',
      project_id: engine.getProjectId(),
      base_revision: engine.getDocumentRevision(),
      actor: { kind: 'human', label: 'Human' },
      payload: {
        type: 'mirror_warp_keyform',
        deformer_id: 1,
        binding_target: { kind: 'param_2d', param_id: 1 },
        axis: 'horizontal',
      },
    });
    engine.setParameter2DPreview(1, 0.0, 0.0);
    const centerH7 = engine.getWarpDeformers()[0].evaluatedPointsWorld[7];
    engine.setParameter2DPreview(1, -1.0, 0.0);
    const leftH7 = engine.getWarpDeformers()[0].evaluatedPointsWorld[7];
    const rightDx = commitPts[7][0] - centerH7[0];
    const leftDx = leftH7[0] - centerH7[0];
    assert.ok(
      Math.abs(leftDx + rightDx) < 2e-3,
      `mirrored (-1,0) handle #7 dx should negate (+1,0): right=${rightDx} left=${leftDx}`
    );

    // 3. Sculpt Up (0, +1), then Synthesize 4 Corners, round-trip .hayat & runtime, and Undo
    engine.setParameter2DPreview(1, 0.0, 1.0);
    const upH7 = engine.getWarpDeformers()[0].evaluatedPointsWorld[7];
    engine.applyCommand({
      version: COMMAND_SCHEMA_VERSION,
      command_id: 's12-sdk-warp-up',
      project_id: engine.getProjectId(),
      base_revision: engine.getDocumentRevision(),
      actor: { kind: 'human', label: 'Human' },
      payload: {
        type: 'set_warp_deformer_handles',
        deformer_id: 1,
        edits: [{ handle_index: 7, world_position: [upH7[0], upH7[1] + 0.16] }],
        binding_target: { kind: 'param_2d', param_id: 1 },
        brush_radius: 0,
      },
    });
    engine.applyCommand({
      version: COMMAND_SCHEMA_VERSION,
      command_id: 's12-sdk-synth-corners',
      project_id: engine.getProjectId(),
      base_revision: engine.getDocumentRevision(),
      actor: { kind: 'human', label: 'Human' },
      payload: {
        type: 'synthesize_warp_2d_corners',
        deformer_id: 1,
        param_id: 1,
      },
    });
    engine.setParameter2DPreview(1, 1.0, 1.0);
    const trH7 = engine.getWarpDeformers()[0].evaluatedPointsWorld[7];
    assert.ok(trH7[0] > centerH7[0] + 0.15 && trH7[1] > centerH7[1] + 0.15);

    const reopened = await HayatEngine.fromDocumentJson(engine.serializeDocumentJson());
    try {
      reopened.setParameter2DPreview(1, 1.0, 1.0);
      assertClose(
        reopened.getWarpDeformers()[0].evaluatedPointsWorld[7][0],
        trH7[0],
        'synthesized corner round-trip x'
      );
      assertClose(
        reopened.getWarpDeformers()[0].evaluatedPointsWorld[7][1],
        trH7[1],
        'synthesized corner round-trip y'
      );
    } finally {
      reopened.dispose();
    }

    // Undo restores pre-synthesis state
    engine.applyCommand({
      version: COMMAND_SCHEMA_VERSION,
      command_id: 's12-sdk-undo-synth',
      project_id: engine.getProjectId(),
      base_revision: engine.getDocumentRevision(),
      actor: { kind: 'human', label: 'Human' },
      payload: { type: 'undo' },
    });
    const afterUndoH7 = engine.getWarpDeformers()[0].evaluatedPointsWorld[7];
    assert.ok(Math.abs(afterUndoH7[0] - trH7[0]) > 0.05);
  } finally {
    engine.dispose();
  }
});

test('Slice 13 WASM/SDK parity: named expressions, smoothstep fade stepping, additive mixing, persistence, and undo', async () => {
  const { COMMAND_SCHEMA_VERSION } = await import('./index');
  const engine = await HayatEngine.createFixture('coral-puppet');
  try {
    const exprs = engine.getExpressions();
    assert.equal(exprs.length, 4);
    assert.equal(engine.inspectScene().expressions.length, 4);
    assert.equal(engine.areExpressionsSettled(), true);

    // 1. Trigger Happy smoothly (0.25s fade-in)
    engine.triggerExpression(1, true, false);
    assert.equal(engine.areExpressionsSettled(), false);
    assert.equal(engine.isPhysicsSettled(), false);

    // Step halfway (0.125s) -> weight 0.50
    for (let i = 0; i < 5; i++) {
      engine.stepSimulation(0.025, false);
    }
    const mid = engine.getExpressions().find((e) => e.expressionId === 1)!;
    assertClose(mid.currentWeight, 0.5, 'mid-fade smoothstep weight');

    // Finish fade
    for (let i = 0; i < 5; i++) {
      engine.stepSimulation(0.025, false);
    }
    assert.equal(engine.areExpressionsSettled(), true);
    const fullXy = engine.getParameters2D()[0];
    assertClose(fullXy.effectiveX, 0.24, 'Happy effectiveX');
    assertClose(fullXy.effectiveY, 0.36, 'Happy effectiveY');

    // 2. Direct blend slider (instant = true)
    engine.setExpressionWeight(2, 0.5, true);
    const blink = engine.getParameters().find((p) => p.paramId === 2)!;
    assertClose(blink.effectiveValue, 0.21, 'Happy + 50% Surprised blink mix');

    // 3. Create custom expression via canonical command, round-trip runtime bundle, and undo
    engine.clearExpressions(true);
    engine.applyCommand({
      version: COMMAND_SCHEMA_VERSION,
      command_id: 's13-sdk-create-expr',
      project_id: engine.getProjectId(),
      base_revision: engine.getDocumentRevision(),
      actor: { kind: 'human', label: 'Human' },
      payload: {
        type: 'create_expression',
        name: 'Custom Spark',
        fade_in_sec: 0.2,
        fade_out_sec: 0.2,
        param_1d_entries: [{ param_id: 2, value: 0.6, blend_mode: 'override' }],
        param_2d_entries: [{ param_id: 1, x: -0.5, y: 0.4, blend_mode: 'add' }],
        node_opacity_entries: [],
      },
    });
    assert.equal(engine.getExpressions().length, 5);
    assert.equal(engine.getRuntimeExportStats().expressionCount, 5);

    const rtEngine = await HayatEngine.fromRuntimeBundleJson(engine.exportRuntimeBundleJson());
    try {
      assert.equal(rtEngine.getExpressions().length, 5);
      rtEngine.setExpressionWeight(5, 1.0, true);
      assertClose(rtEngine.getParameters2D()[0].effectiveX, -0.5, 'runtime bundle expr X');
    } finally {
      rtEngine.dispose();
    }

    engine.applyCommand({
      version: COMMAND_SCHEMA_VERSION,
      command_id: 's13-sdk-undo-expr',
      project_id: engine.getProjectId(),
      base_revision: engine.getDocumentRevision(),
      actor: { kind: 'human', label: 'Human' },
      payload: { type: 'undo' },
    });
    assert.equal(engine.getExpressions().length, 4);
  } finally {
    engine.dispose();
  }
});

test('Slice 14 WASM/SDK parity: audio lip-sync, live tracking attack/release, spring physics coupling, persistence, and undo', async () => {
  const { COMMAND_SCHEMA_VERSION } = await import('./index');
  const engine = await HayatEngine.createFixture('coral-puppet');
  try {
    const bindings = engine.getTrackingBindings();
    assert.equal(bindings.length, 5);
    assert.equal(engine.inspectScene().trackingBindings.length, 5);
    assert.equal(engine.isLiveTrackingEnabled(), false);
    assert.equal(engine.isTrackingSettled(), true);
    assertClose(
      engine.getParameters().find((p) => p.paramId === 4)!.effectiveValue,
      0.0,
      'rest mouth open'
    );

    const rev0 = engine.getDocumentRevision();
    engine.pushLiveTrackingFrame({
      audio_volume: 0.68,
      audio_vowel_open: 0.82,
      head_yaw: 0.72,
      head_pitch: 0.2,
      eye_blink_left: 0.4,
      eye_blink_right: 0.4,
      smile: 0.35,
    });
    assert.equal(engine.getDocumentRevision(), rev0);
    assert.equal(engine.isLiveTrackingEnabled(), true);
    assert.equal(engine.isTrackingSettled(), false);
    assert.equal(engine.isPhysicsSettled(), false);

    for (let i = 0; i < 14; i++) {
      engine.stepSimulation(0.025, false);
    }
    const mouthVal = engine.getParameters().find((p) => p.paramId === 4)!.effectiveValue;
    assert.ok(mouthVal > 0.92, `Mouth Open should exceed 0.92 under peak voice (got ${mouthVal})`);
    const headXY = engine.getParameters2D()[0];
    assert.ok(Math.abs(headXY.effectiveX - 0.72) < 0.05, `Head X near 0.72 (got ${headXY.effectiveX})`);
    assert.ok(
      Math.abs(engine.getPhysicsRigs()[0].currentOutput) > 0.05,
      'Live Head Yaw must excite Hair Inertia spring physics'
    );

    // Turning off live tracking releases smoothly back to 0
    engine.setLiveTrackingEnabled(false);
    assert.equal(engine.isTrackingSettled(), false);
    for (let i = 0; i < 60; i++) {
      engine.stepSimulation(0.03, false);
    }
    assert.equal(engine.isTrackingSettled(), true);
    assert.ok(
      Math.abs(engine.getParameters().find((p) => p.paramId === 4)!.effectiveValue) < 1e-3,
      'Mouth Open should release back to 0'
    );

    // Canonical upsert_tracking_binding + runtime bundle round-trip + undo
    engine.applyCommand({
      version: COMMAND_SCHEMA_VERSION,
      command_id: 's14-sdk-upsert-binding',
      project_id: engine.getProjectId(),
      base_revision: engine.getDocumentRevision(),
      actor: { kind: 'human', label: 'Human' },
      payload: {
        type: 'upsert_tracking_binding',
        name: 'Vowel Jaw Accent',
        enabled: true,
        channel: 'audio_vowel_open',
        target: { kind: 'param_1d', param_id: 4 },
        input_min: 0.05,
        input_max: 0.95,
        output_min: 0.0,
        output_max: 0.4,
        attack_sec: 0.02,
        release_sec: 0.1,
        curve: 1.0,
        blend_mode: 'add',
      },
    });
    assert.equal(engine.getTrackingBindings().length, 6);
    assert.equal(engine.getRuntimeExportStats().trackingBindingCount, 6);

    const rt = await HayatEngine.fromRuntimeBundleJson(engine.exportRuntimeBundleJson());
    try {
      assert.equal(rt.getTrackingBindings().length, 6);
      assert.equal(rt.getRuntimeExportStats().trackingBindingCount, 6);
    } finally {
      rt.dispose();
    }

    engine.applyCommand({
      version: COMMAND_SCHEMA_VERSION,
      command_id: 's14-sdk-undo-binding',
      project_id: engine.getProjectId(),
      base_revision: engine.getDocumentRevision(),
      actor: { kind: 'human', label: 'Human' },
      payload: { type: 'undo' },
    });
    assert.equal(engine.getTrackingBindings().length, 5);
  } finally {
    engine.dispose();
  }
});

test('Slice 15 WASM/SDK parity: CubicBezier/Step curve samples, multi-clip crossfade switching, and clip CRUD undo/redo', async () => {
  const engine = await HayatEngine.createFixture('coral-puppet');
  try {
    const tl0 = engine.getTimeline();
    assert.ok(tl0);
    assert.equal(tl0.clipId, 1);
    assert.equal(tl0.clips.length, 3);
    assert.equal(tl0.clips[1].name, 'Cheerful Wave & Nod');
    assert.equal(tl0.clips[2].name, 'Quick Double-Take');
    assert.ok(tl0.tracks[0].curveSamples.length >= 10);

    // Scrub clip 1 and crossfade to clip 2
    engine.scrubTimeline(1.0);
    const switched = engine.setActiveClip(2, 0.3);
    assert.equal(switched.clipId, 2);
    assert.equal(switched.blendingFromClipId, 1);
    assert.ok(switched.blendProgress < 0.05);
    assert.equal(engine.isPhysicsSettled(), false);

    // Advance past crossfade
    for (let i = 0; i < 18; i += 1) {
      engine.stepSimulation(0.02, true);
    }
    const settledTl = engine.getTimeline()!;
    assert.equal(settledTl.clipId, 2);
    assert.equal(settledTl.blendingFromClipId, null);
    assertClose(settledTl.blendProgress, 1.0, 'blendProgress');

    // Author CubicBezier handles via canonical UpsertTimelineKeyframe
    engine.applyCommand({
      version: COMMAND_SCHEMA_VERSION,
      command_id: 's15-sdk-bezier-kf',
      project_id: engine.getProjectId(),
      base_revision: engine.getDocumentRevision(),
      actor: { kind: 'human', label: 'Human' },
      payload: {
        type: 'upsert_timeline_keyframe',
        clip_id: 2,
        track_id: 'head_x',
        time: 0.7,
        value: 0.75,
        easing: 'cubic_bezier',
        out_handle: [0.22, 1.42],
        in_handle: [0.68, 0.95],
      },
    });
    const headX = engine.getTimeline()!.tracks.find((t) => t.id === 'head_x')!;
    const kf = headX.keyframes.find((k) => Math.abs(k.time - 0.7) < 0.01)!;
    assert.equal(kf.easing, 'cubic_bezier');
    assertClose(kf.out_handle[1], 1.42, 'out_handle y');

    // Create a 4th clip, round-trip runtime bundle, delete & undo
    engine.applyCommand({
      version: COMMAND_SCHEMA_VERSION,
      command_id: 's15-sdk-create-clip',
      project_id: engine.getProjectId(),
      base_revision: engine.getDocumentRevision(),
      actor: { kind: 'human', label: 'Human' },
      payload: {
        type: 'create_animation_clip',
        name: 'Custom Wave',
        duration: 2.5,
        fps: 30,
        looping: false,
      },
    });
    assert.equal(engine.getTimeline()!.clips.length, 4);
    assert.equal(engine.getTimeline()!.clipId, 4);
    assert.equal(engine.getTimeline()!.looping, false);

    const rt = await HayatEngine.fromRuntimeBundleJson(engine.exportRuntimeBundleJson());
    try {
      assert.equal(rt.getRuntimeExportStats().clipCount, 4);
      assert.equal(rt.getTimeline()!.clips.length, 4);
    } finally {
      rt.dispose();
    }

    engine.applyCommand({
      version: COMMAND_SCHEMA_VERSION,
      command_id: 's15-sdk-delete-clip',
      project_id: engine.getProjectId(),
      base_revision: engine.getDocumentRevision(),
      actor: { kind: 'human', label: 'Human' },
      payload: { type: 'delete_animation_clip', clip_id: 4 },
    });
    assert.equal(engine.getTimeline()!.clips.length, 3);

    engine.applyCommand({
      version: COMMAND_SCHEMA_VERSION,
      command_id: 's15-sdk-undo-clip',
      project_id: engine.getProjectId(),
      base_revision: engine.getDocumentRevision(),
      actor: { kind: 'human', label: 'Human' },
      payload: { type: 'undo' },
    });
    assert.equal(engine.getTimeline()!.clips.length, 4);
  } finally {
    engine.dispose();
  }
});







