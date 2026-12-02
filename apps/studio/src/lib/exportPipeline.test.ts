import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildExportFilename,
  buildPlayerEmbedSnippet,
  buildSpriteAtlasManifest,
  computeExportFrameSchedule,
  computeSpriteSheetLayout,
  formatByteSize,
} from './exportPipeline';

test('computeExportFrameSchedule generates deterministic timestamps and respects maxFrames', () => {
  const steps = computeExportFrameSchedule({ durationSec: 4.0, fps: 6, maxFrames: 48 });
  assert.equal(steps.length, 24);
  assert.equal(steps[0].timeSec, 0);
  assert.equal(steps[0].dtSec, 0);
  assert.ok(Math.abs(steps[1].dtSec - 4.0 / 24) < 1e-6);

  const capped = computeExportFrameSchedule({ durationSec: 10.0, fps: 30, maxFrames: 36 });
  assert.equal(capped.length, 36);
});

test('computeSpriteSheetLayout packs frames into compact non-overlapping grid cells', () => {
  const layout = computeSpriteSheetLayout({
    frameCount: 12,
    frameWidth: 256,
    frameHeight: 256,
    fps: 6,
    durationSec: 2.0,
    maxColumns: 8,
  });
  assert.equal(layout.columns, 4);
  assert.equal(layout.rows, 3);
  assert.equal(layout.sheetWidth, 1024);
  assert.equal(layout.sheetHeight, 768);
  assert.equal(layout.frames.length, 12);
  assert.deepEqual(
    { x: layout.frames[5].x, y: layout.frames[5].y, col: layout.frames[5].col, row: layout.frames[5].row },
    { x: 256, y: 256, col: 1, row: 1 }
  );

  const atlas = buildSpriteAtlasManifest({
    projectId: 'hayat-coral-puppet',
    clipName: 'Idle Look & Blink',
    fps: 6,
    durationSec: 2.0,
    layout,
  });
  assert.equal(atlas.format, 'HAYAT2D_SPRITE_ATLAS');
  assert.equal(atlas.version, 1);
  assert.equal(atlas.frames.length, 12);
});

test('buildExportFilename, formatByteSize, and buildPlayerEmbedSnippet sanitize cleanly', () => {
  assert.equal(
    buildExportFilename('Hayat Coral Puppet!!', 'spritesheet', '.png'),
    'hayat-coral-puppet-spritesheet.png'
  );
  assert.equal(formatByteSize(512), '512 B');
  assert.equal(formatByteSize(2048), '2.0 KB');
  assert.equal(formatByteSize(1.5 * 1024 * 1024), '1.50 MB');

  const iframe = buildPlayerEmbedSnippet({
    origin: 'https://hayat2d.example/',
    fixtureOrSource: 'coral-puppet',
    width: 512,
    height: 512,
    autoplay: true,
    interactive: true,
    backdrop: 'transparent',
  });
  assert.ok(iframe.includes('src="https://hayat2d.example/player?fixture=coral-puppet&embed=1&autoplay=1&track=1&backdrop=transparent"'));
  assert.ok(iframe.includes('width="512" height="512"'));
});
