export interface RgbColor {
  r: number;
  g: number;
  b: number;
}

export interface WcagEvaluation {
  ratio: number;
  formattedRatio: string;
  aaNormal: boolean;
  aaLarge: boolean;
  aaaNormal: boolean;
  gradeLabel: 'AAA' | 'AA' | 'AA Large' | 'Fail';
}

export interface SemanticTokenPair {
  id: string;
  label: string;
  usage: string;
  foregroundName: string;
  foregroundHex: string;
  backgroundName: string;
  backgroundHex: string;
  requirement: 'normal' | 'large';
}

export interface EvaluatedTokenPair extends SemanticTokenPair {
  evaluation: WcagEvaluation;
  passesRequirement: boolean;
}

export function parseHexColor(hex: string): RgbColor {
  const cleaned = hex.trim().replace(/^#/, '');
  if (!/^[0-9a-fA-F]{6}$/.test(cleaned)) {
    throw new Error(`Invalid 6-digit hex color: "${hex}"`);
  }
  return {
    r: parseInt(cleaned.slice(0, 2), 16),
    g: parseInt(cleaned.slice(2, 4), 16),
    b: parseInt(cleaned.slice(4, 6), 16),
  };
}

function linearizeChannel(channel255: number): number {
  const srgb = channel255 / 255;
  return srgb <= 0.03928 ? srgb / 12.92 : Math.pow((srgb + 0.055) / 1.055, 2.4);
}

export function relativeLuminance(hex: string): number {
  const { r, g, b } = parseHexColor(hex);
  const rLin = linearizeChannel(r);
  const gLin = linearizeChannel(g);
  const bLin = linearizeChannel(b);
  return 0.2126 * rLin + 0.7152 * gLin + 0.0722 * bLin;
}

export function contrastRatio(hexA: string, hexB: string): number {
  const lumA = relativeLuminance(hexA);
  const lumB = relativeLuminance(hexB);
  const lighter = Math.max(lumA, lumB);
  const darker = Math.min(lumA, lumB);
  return (lighter + 0.05) / (darker + 0.05);
}

export function evaluateWcag(foregroundHex: string, backgroundHex: string): WcagEvaluation {
  const ratio = contrastRatio(foregroundHex, backgroundHex);
  const rounded = Math.round(ratio * 100) / 100;
  const aaNormal = ratio >= 4.5;
  const aaLarge = ratio >= 3.0;
  const aaaNormal = ratio >= 7.0;

  let gradeLabel: WcagEvaluation['gradeLabel'] = 'Fail';
  if (aaaNormal) {
    gradeLabel = 'AAA';
  } else if (aaNormal) {
    gradeLabel = 'AA';
  } else if (aaLarge) {
    gradeLabel = 'AA Large';
  }

  return {
    ratio: rounded,
    formattedRatio: `${rounded.toFixed(2)}:1`,
    aaNormal,
    aaLarge,
    aaaNormal,
    gradeLabel,
  };
}

export function evaluateTokenPairs(pairs: SemanticTokenPair[]): EvaluatedTokenPair[] {
  return pairs.map((pair) => {
    const evaluation = evaluateWcag(pair.foregroundHex, pair.backgroundHex);
    const passesRequirement =
      pair.requirement === 'normal' ? evaluation.aaNormal : evaluation.aaLarge;
    return {
      ...pair,
      evaluation,
      passesRequirement,
    };
  });
}
