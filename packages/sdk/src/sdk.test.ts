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
