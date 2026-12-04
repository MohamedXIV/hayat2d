import type { LiveTrackingFrame } from '@hayat2d/sdk';

export type LiveInputMode = 'off' | 'mic' | 'sim';

export interface AudioLipSyncMetrics {
  /** Normalized instantaneous RMS loudness in [0, 1] (raw signal before Rust gating/envelope). */
  volume: number;
  /** Normalized vocal mid-band vowel openness energy in [0, 1]. */
  vowelOpen: number;
}

function clamp01(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(1, value));
}

/**
 * Pure, deterministic audio signal extractor converting WebAudio time-domain PCM samples
 * (and optional FFT magnitude bins) into normalized [0, 1] lip-sync channels.
 *
 * Notice: No noise gating, gamma shaping, or attack/release smoothing happens here —
 * `crates/hayat-core` owns 100% of envelope & parameter evaluation math.
 */
export function extractAudioLipSyncMetrics(
  timeDomain: ArrayLike<number>,
  freqBins?: ArrayLike<number>,
  sampleRate = 48000
): AudioLipSyncMetrics {
  const len = timeDomain.length;
  if (len === 0) {
    return { volume: 0, vowelOpen: 0 };
  }

  let sumSq = 0;
  for (let i = 0; i < len; i++) {
    const s = timeDomain[i];
    if (Number.isFinite(s)) {
      sumSq += s * s;
    }
  }
  const rms = Math.sqrt(sumSq / len);
  // Typical conversational mic RMS sits around 0.04..0.32; scale cleanly into [0, 1]
  const volume = clamp01(rms * 2.8);

  if (!freqBins || freqBins.length === 0 || !Number.isFinite(sampleRate) || sampleRate <= 0) {
    return { volume, vowelOpen: volume };
  }

  // Average vocal F1/F2 formant band (~280 Hz .. 2400 Hz) for vowel openness
  const nyquist = sampleRate * 0.5;
  const binHz = nyquist / freqBins.length;
  const startBin = Math.max(0, Math.floor(280 / Math.max(1, binHz)));
  const endBin = Math.min(freqBins.length - 1, Math.ceil(2400 / Math.max(1, binHz)));

  if (endBin < startBin) {
    return { volume, vowelOpen: volume };
  }

  let bandSum = 0;
  let bandCount = 0;
  for (let i = startBin; i <= endBin; i++) {
    const mag = freqBins[i];
    if (Number.isFinite(mag)) {
      bandSum += Math.max(0, Math.min(255, mag)) / 255;
      bandCount += 1;
    }
  }

  const bandEnergy = bandCount > 0 ? bandSum / bandCount : 0;
  const vowelOpen = clamp01(bandEnergy * 1.45 + volume * 0.35);

  return { volume, vowelOpen };
}

/**
 * Deterministic speech + natural head-nod + periodic blink frame synthesizer
 * for microphone-free live lip-sync testing in Studio and Web Player.
 */
export function synthesizeSpeechTestFrame(elapsedSec: number): LiveTrackingFrame {
  const t = Number.isFinite(elapsedSec) ? Math.max(0, elapsedSec) : 0;

  // Phrase cadence: 2.2s active speaking phrase followed by a 0.45s breath pause
  const phrasePos = t % 2.65;
  const inPhrase = phrasePos < 2.2;

  // Multi-harmonic syllable envelope (approx 3.6 syllables/sec with natural amplitude accents)
  const syllablePrimary = Math.max(0, Math.sin(t * 11.4));
  const syllableAccent = 0.55 + 0.45 * Math.sin(t * 4.3 + 0.6);
  const rawVoice = inPhrase ? (0.24 + 0.58 * syllablePrimary * syllableAccent) : 0.015;
  const audio_volume = clamp01(rawVoice);

  const vowelMod = 0.5 + 0.5 * Math.sin(t * 7.8 + 0.9);
  const audio_vowel_open = clamp01(inPhrase ? audio_volume * (0.72 + 0.38 * vowelMod) : 0.01);

  // Subtle expressive head movement while talking (excites Hair Inertia Spring!)
  const head_yaw = Math.max(-1, Math.min(1, 0.38 * Math.sin(t * 1.65) + 0.12 * Math.sin(t * 3.7)));
  const head_pitch = Math.max(
    -1,
    Math.min(1, 0.16 * Math.sin(t * 2.4 + 0.4) + (inPhrase ? 0.06 * syllablePrimary : -0.04))
  );

  // Crisp periodic natural eye blink every 3.4s (~180ms blink duration)
  const blinkCycle = t % 3.4;
  let blink = 0;
  if (blinkCycle > 2.85 && blinkCycle < 3.05) {
    const phase = (blinkCycle - 2.85) / 0.2;
    blink = Math.sin(phase * Math.PI);
  }

  const smile = clamp01(0.28 + 0.18 * Math.sin(t * 0.9));

  return {
    audio_volume,
    audio_vowel_open,
    head_yaw,
    head_pitch,
    eye_blink_left: blink,
    eye_blink_right: blink,
    smile,
  };
}

export interface MicrophoneAnalyserHandle {
  sample: () => AudioLipSyncMetrics;
  stop: () => void;
}

/**
 * Acquires live browser microphone audio via WebAudio AnalyserNode with guaranteed
 * MediaStream + AudioContext teardown via `handle.stop()`.
 */
export async function startMicrophoneAnalyser(): Promise<MicrophoneAnalyserHandle> {
  if (
    typeof navigator === 'undefined' ||
    !navigator.mediaDevices ||
    typeof navigator.mediaDevices.getUserMedia !== 'function'
  ) {
    throw new Error('Microphone input is not supported in this browser environment.');
  }

  const AudioCtx =
    typeof window !== 'undefined'
      ? (window.AudioContext ??
          (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext)
      : undefined;

  if (!AudioCtx) {
    throw new Error('WebAudio AudioContext is unavailable in this browser.');
  }

  const stream = await navigator.mediaDevices.getUserMedia({
    audio: {
      echoCancellation: true,
      noiseSuppression: true,
      autoGainControl: true,
    },
    video: false,
  });

  const ctx = new AudioCtx();
  if (ctx.state === 'suspended') {
    await ctx.resume();
  }
  const source = ctx.createMediaStreamSource(stream);
  const analyser = ctx.createAnalyser();
  analyser.fftSize = 512;
  analyser.smoothingTimeConstant = 0.2;
  source.connect(analyser);

  const timeDomain = new Float32Array(analyser.fftSize);
  const freqBins = new Uint8Array(analyser.frequencyBinCount);
  let stopped = false;

  return {
    sample: () => {
      if (stopped) return { volume: 0, vowelOpen: 0 };
      analyser.getFloatTimeDomainData(timeDomain);
      analyser.getByteFrequencyData(freqBins);
      return extractAudioLipSyncMetrics(timeDomain, freqBins, ctx.sampleRate);
    },
    stop: () => {
      if (stopped) return;
      stopped = true;
      try {
        source.disconnect();
      } catch {
        // ignore disconnect errors
      }
      for (const track of stream.getTracks()) {
        track.stop();
      }
      void ctx.close().catch(() => {
        // ignore close errors
      });
    },
  };
}
