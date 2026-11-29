import type { CaptureBand, TradeDeal } from '../types';

export type ProcessClassification = 'clean' | 'violation' | 'unscored';
export type ExitClassification = 'clean_exit' | 'exit_leak' | 'unscored';

export function parseTagList(raw?: string): string[] {
  if (!raw) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const part of raw.split(',')) {
    const trimmed = part.trim();
    if (!trimmed) continue;
    const key = trimmed.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      out.push(trimmed);
    }
  }
  return out;
}

export function classifyTradeProcess(
  t: Pick<
    TradeDeal,
    | 'process_score'
    | 'process_max'
    | 'mistake_tag'
    | 'entry_grade'
    | 'execution_grade'
    | 'management_grade'
  >
): ProcessClassification {
  if (t.process_score != null && t.process_max != null && t.process_max > 0) {
    return t.process_score * 5 >= t.process_max * 4 ? 'clean' : 'violation';
  }
  if (parseTagList(t.mistake_tag).length > 0) {
    return 'violation';
  }
  const grades = [t.entry_grade, t.execution_grade, t.management_grade]
    .map((g) => (g || '').trim().toUpperCase())
    .filter((g) => g === 'A' || g === 'B' || g === 'C');
  if (grades.length > 0) {
    const cCount = grades.filter((g) => g === 'C').length;
    if (cCount >= 2 || (cCount === 1 && grades.length === 1)) {
      return 'violation';
    }
    return 'clean';
  }
  return 'unscored';
}

export function classifyTradeExit(
  t: Pick<TradeDeal, 'exit_score' | 'exit_max'>
): ExitClassification {
  if (t.exit_score != null && t.exit_max != null && t.exit_max > 0) {
    return t.exit_score >= t.exit_max ? 'clean_exit' : 'exit_leak';
  }
  return 'unscored';
}

export function isTradeReviewed(
  t: Partial<
    Pick<
      TradeDeal,
      | 'note'
      | 'setup_tag'
      | 'mistake_tag'
      | 'exit_tag'
      | 'entry_grade'
      | 'execution_grade'
      | 'management_grade'
      | 'process_score'
      | 'process_max'
      | 'exit_score'
      | 'exit_max'
      | 'potential_mfe_r'
    >
  >
): boolean {
  return Boolean(
    t.note ||
      t.setup_tag ||
      t.mistake_tag ||
      t.exit_tag ||
      t.entry_grade ||
      t.execution_grade ||
      t.management_grade ||
      t.process_score != null ||
      t.exit_score != null ||
      t.potential_mfe_r != null
  );
}

export function computeCapturePreview(
  rMultiple: number,
  intraMfeR: number,
  postExitMfeR: number,
  potentialMfeR: number | null
): {
  effectiveMfeR: number;
  captureRatioPct: number | null;
  captureBand: CaptureBand;
  leftOnTableR: number;
} {
  const intra = Math.max(0, intraMfeR || 0);
  const post = Math.max(0, postExitMfeR || 0);
  const effMfe =
    potentialMfeR !== null && potentialMfeR > 0
      ? Math.round(potentialMfeR * 100) / 100
      : Math.round(Math.max(intra, post) * 100) / 100;

  if (effMfe <= 0) {
    return {
      effectiveMfeR: 0,
      captureRatioPct: null,
      captureBand: null,
      leftOnTableR: 0,
    };
  }

  const rVal = rMultiple || 0;
  const capturePct = Math.round((rVal / effMfe) * 1000) / 10;
  let band: CaptureBand;
  if (rVal <= 0 && effMfe >= 1.0) {
    band = 'reversal';
  } else if (rVal < 0) {
    band = 'loss';
  } else if (capturePct < 40) {
    band = 'leak';
  } else if (capturePct < 65) {
    band = 'moderate';
  } else if (capturePct <= 85) {
    band = 'ideal';
  } else {
    band = 'above';
  }

  const leftR = Math.round(Math.max(0, effMfe - rVal) * 100) / 100;
  return {
    effectiveMfeR: effMfe,
    captureRatioPct: capturePct,
    captureBand: band,
    leftOnTableR: leftR,
  };
}
