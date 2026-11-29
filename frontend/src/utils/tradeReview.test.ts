// @vitest-environment node
import { describe, expect, it } from 'vitest';
import {
  classifyTradeExit,
  classifyTradeProcess,
  computeCapturePreview,
  isTradeReviewed,
  parseTagList,
} from './tradeReview';

describe('utils/tradeReview', () => {
  it('classifies Process Score >= 80% as clean, < 80% as violation, and falls back for legacy trades', () => {
    expect(classifyTradeProcess({ process_score: 4, process_max: 5 })).toBe('clean');
    expect(classifyTradeProcess({ process_score: 5, process_max: 5 })).toBe('clean');
    expect(classifyTradeProcess({ process_score: 3, process_max: 5 })).toBe('violation');
    expect(classifyTradeProcess({ process_score: 0, process_max: 5 })).toBe('violation');

    // Legacy fallbacks when process_score is unset
    expect(classifyTradeProcess({ mistake_tag: 'FOMO Reaction' })).toBe('violation');
    expect(classifyTradeProcess({ entry_grade: 'A', execution_grade: 'B', management_grade: 'A' })).toBe('clean');
    expect(classifyTradeProcess({ entry_grade: 'C', execution_grade: 'C', management_grade: 'B' })).toBe('violation');
    expect(classifyTradeProcess({})).toBe('unscored');
  });

  it('classifies Exit Score 100% as clean_exit and < 100% as exit_leak', () => {
    expect(classifyTradeExit({ exit_score: 3, exit_max: 3 })).toBe('clean_exit');
    expect(classifyTradeExit({ exit_score: 2, exit_max: 3 })).toBe('exit_leak');
    expect(classifyTradeExit({ exit_score: 0, exit_max: 3 })).toBe('exit_leak');
    expect(classifyTradeExit({ exit_score: null, exit_max: null })).toBe('unscored');
  });

  it('computes live capture preview with manual potential_mfe_r precedence', () => {
    const auto = computeCapturePreview(1.5, 1.6, 2.0, null);
    expect(auto.effectiveMfeR).toBe(2.0);
    expect(auto.captureRatioPct).toBe(75.0);
    expect(auto.captureBand).toBe('ideal');
    expect(auto.leftOnTableR).toBe(0.5);

    const manual = computeCapturePreview(1.5, 1.6, 2.0, 4.0);
    expect(manual.effectiveMfeR).toBe(4.0);
    expect(manual.captureRatioPct).toBe(37.5);
    expect(manual.captureBand).toBe('leak');
    expect(manual.leftOnTableR).toBe(2.5);

    const rev = computeCapturePreview(-0.5, 1.2, 0.0, null);
    expect(rev.captureBand).toBe('reversal');
  });

  it('checks reviewed status and deduplicates tag lists', () => {
    expect(parseTagList('FOMO, fomo, Tight BE')).toEqual(['FOMO', 'Tight BE']);
    expect(isTradeReviewed({ process_score: 0, process_max: 5 })).toBe(true);
    expect(isTradeReviewed({ potential_mfe_r: 2.5 })).toBe(true);
    expect(isTradeReviewed({})).toBe(false);
  });
});
