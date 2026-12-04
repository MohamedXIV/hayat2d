import assert from 'node:assert/strict';
import test from 'node:test';
import { extractAudioLipSyncMetrics, synthesizeSpeechTestFrame } from './liveTrackingAudio';

test('extractAudioLipSyncMetrics returns zero on silence and bounded normalized loudness on voice', () => {
  const silence = new Float32Array(256);
  const emptyFreq = new Uint8Array(128);
  const s = extractAudioLipSyncMetrics(silence, emptyFreq, 48000);
  assert.equal(s.volume, 0);
  assert.equal(s.vowelOpen, 0);

  // Full sine wave at ~0.25 amplitude -> RMS = 0.25 / sqrt(2) ≈ 0.1768 -> volume ≈ 0.495
  const pcm = new Float32Array(256);
  for (let i = 0; i < pcm.length; i++) {
    pcm[i] = 0.25 * Math.sin((i / pcm.length) * Math.PI * 8);
  }
  const freq = new Uint8Array(128);
  // Populate vocal formant bins (approx 300-2400 Hz at 48kHz -> bins 2..13)
  for (let b = 2; b <= 13; b++) {
    freq[b] = 160;
  }
  const loud = extractAudioLipSyncMetrics(pcm, freq, 48000);
  assert.ok(loud.volume > 0.45 && loud.volume < 0.55, `unexpected volume ${loud.volume}`);
  assert.ok(loud.vowelOpen > 0.7 && loud.vowelOpen <= 1.0, `unexpected vowelOpen ${loud.vowelOpen}`);

  // Extreme clipped PCM stays strictly clamped to [0, 1]
  const clipped = new Float32Array(64).fill(5.0);
  const clamped = extractAudioLipSyncMetrics(clipped);
  assert.equal(clamped.volume, 1);
  assert.equal(clamped.vowelOpen, 1);
});

test('synthesizeSpeechTestFrame emits deterministic vocal syllables, breath pauses, head motion, and blinks', () => {
  let maxVoice = 0;
  let minVoice = 1;
  let maxHeadYaw = 0;
  let maxBlink = 0;

  for (let i = 0; i < 120; i++) {
    const t = i * 0.05; // 0..6s
    const frame = synthesizeSpeechTestFrame(t);
    assert.ok((frame.audio_volume ?? 0) >= 0 && (frame.audio_volume ?? 0) <= 1);
    assert.ok((frame.audio_vowel_open ?? 0) >= 0 && (frame.audio_vowel_open ?? 0) <= 1);
    assert.ok((frame.head_yaw ?? 0) >= -1 && (frame.head_yaw ?? 0) <= 1);
    assert.ok((frame.head_pitch ?? 0) >= -1 && (frame.head_pitch ?? 0) <= 1);
    maxVoice = Math.max(maxVoice, frame.audio_volume ?? 0);
    minVoice = Math.min(minVoice, frame.audio_volume ?? 0);
    maxHeadYaw = Math.max(maxHeadYaw, Math.abs(frame.head_yaw ?? 0));
    maxBlink = Math.max(maxBlink, frame.eye_blink_left ?? 0);
  }

  assert.ok(maxVoice > 0.55, `expected clear vocal peaks (got ${maxVoice})`);
  assert.ok(minVoice < 0.05, `expected quiet breath pauses (got ${minVoice})`);
  assert.ok(maxHeadYaw > 0.35, `expected expressive head yaw motion (got ${maxHeadYaw})`);
  assert.ok(maxBlink > 0.85, `expected periodic full blink (got ${maxBlink})`);

  // Deterministic parity
  assert.deepEqual(synthesizeSpeechTestFrame(0.42), synthesizeSpeechTestFrame(0.42));
});
