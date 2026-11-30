import test from 'node:test';
import assert from 'node:assert/strict';
import {
  parseHexColor,
  relativeLuminance,
  contrastRatio,
  evaluateWcag,
  evaluateTokenPairs,
} from './contrast';

test('parseHexColor parses 6-digit hex codes and rejects invalid inputs', () => {
  assert.deepEqual(parseHexColor('#0B1534'), { r: 11, g: 21, b: 52 });
  assert.deepEqual(parseHexColor('F2F7FC'), { r: 242, g: 247, b: 252 });
  assert.throws(() => parseHexColor('#FFF'), /Invalid 6-digit hex color/);
  assert.throws(() => parseHexColor('not-a-color'), /Invalid 6-digit hex color/);
});

test('relativeLuminance matches black=0 and white=1 reference endpoints', () => {
  assert.equal(relativeLuminance('#000000'), 0);
  assert.equal(relativeLuminance('#FFFFFF'), 1);
});

test('contrastRatio is symmetric and computes exact Living Coral pairings', () => {
  assert.equal(Math.round(contrastRatio('#000000', '#FFFFFF') * 100) / 100, 21);
  assert.equal(
    contrastRatio('#0B1534', '#F2F7FC'),
    contrastRatio('#F2F7FC', '#0B1534')
  );

  // Sea Foam on Deep Ocean should comfortably pass AAA (>= 7:1)
  const darkPrimary = evaluateWcag('#F2F7FC', '#0B1534');
  assert.equal(darkPrimary.aaaNormal, true);
  assert.equal(darkPrimary.gradeLabel, 'AAA');

  // Ink on Sea Foam should comfortably pass AAA (>= 7:1)
  const lightPrimary = evaluateWcag('#16213D', '#F2F7FC');
  assert.equal(lightPrimary.aaaNormal, true);
  assert.equal(lightPrimary.gradeLabel, 'AAA');

  // Raw brand Coral on Sea Foam fails AA normal text (< 4.5:1)
  const rawCoralOnLight = evaluateWcag('#FF6B78', '#F2F7FC');
  assert.equal(rawCoralOnLight.aaNormal, false);
});

test('evaluateTokenPairs flags pass/fail according to normal vs large requirement', () => {
  const evaluated = evaluateTokenPairs([
    {
      id: 'dark-body',
      label: 'Primary text on Deep Ocean',
      usage: 'Body copy',
      foregroundName: 'Sea Foam',
      foregroundHex: '#F2F7FC',
      backgroundName: 'Deep Ocean',
      backgroundHex: '#0B1534',
      requirement: 'normal',
    },
    {
      id: 'bad-pair',
      label: 'Low contrast test',
      usage: 'Body copy',
      foregroundName: 'Sunlight',
      foregroundHex: '#FFD166',
      backgroundName: 'Sea Foam',
      backgroundHex: '#F2F7FC',
      requirement: 'normal',
    },
  ]);

  assert.equal(evaluated[0].passesRequirement, true);
  assert.equal(evaluated[1].passesRequirement, false);
});
