// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render } from 'solid-js/web';
import type { AuditStats } from '../types';

vi.mock('../api/portfolio', () => ({
  runStrategyBenchmark: vi.fn(async () => ({
    eligible_trades: 0,
    total_trades: 0,
    iterations: 100,
    horizon_bars: 30,
    timeframe: 'm5',
    mode: 'coin_flip_direction',
    include_costs: true,
    sample_size_warning: true,
    actual: {
      win_rate: 0,
      net_r: 0,
      expectancy_r: 0,
      in_trade_edge_ratio: 0,
      horizon_edge_ratio: 0,
      horizon_avg_mfe_r: 0,
      horizon_avg_mae_r: 0,
      avg_rr: 0,
      breakeven_win_rate: 0,
    },
    random_baseline: {
      win_rate_p5: 0,
      win_rate_p50: 0,
      win_rate_p95: 0,
      net_r_p5: 0,
      net_r_p50: 0,
      net_r_p95: 0,
      edge_ratio_p50: 0,
      edge_ratio_p95: 0,
    },
    percentiles: {
      win_rate_pct: 0,
      net_r_pct: 0,
      edge_ratio_pct: 0,
      p_value_net_r: 1,
    },
    sizing: {
      full_kelly_pct: 0,
      half_kelly_pct: 0,
      quarter_kelly_pct: 0,
      optimal_f_pct: 0,
      optimal_f_risk_pct: 0,
      quarter_optimal_f_risk_pct: 0,
      current_risk_pct: 1,
      max_twr: 1,
      twr_curve: [],
    },
    histogram: [],
    verdict: 'no_candle_data',
  })),
}));

import { BenchmarkPanel } from './BenchmarkPanel';

describe('BenchmarkPanel 3-number R summary & Exit Audit', () => {
  let container: HTMLDivElement;
  let dispose: (() => void) | undefined;

  beforeEach(() => {
    container = document.createElement('div');
    document.body.appendChild(container);
  });

  afterEach(() => {
    dispose?.();
    container.remove();
  });

  it('renders 3-number R summary, unscored bucket, and Entry x Exit Leak + Tight-BE card', async () => {
    const audit: AuditStats = {
      system_classification: 'poker',
      oos_survival: {
        eligible: false,
        min_trades_required: 20,
        in_sample: { count: 0, win_rate: 0, net_r: 0, expectancy_r: 0, profit_factor: 0 },
        out_of_sample: { count: 0, win_rate: 0, net_r: 0, expectancy_r: 0, profit_factor: 0 },
        oos_survived: false,
        degradation_pct: null,
        rolling_window_size: 30,
        rolling_positive_pct: 0,
        rolling_windows_count: 0,
      },
      execution_drift: {
        sl_widened_count: 0,
        sl_widened_pct: 0,
        sl_widened_extra_r: 0,
        sl_widened_tickets: [],
        revenge_count: 0,
        revenge_pct: 0,
        revenge_net_r: 0,
        revenge_tickets: [],
        revenge_window_min: 30,
      },
      process_matrix: {
        disciplined_win: { count: 10, pct: 50, net_r: 18.5, avg_r: 1.85 },
        disciplined_loss: { count: 4, pct: 20, net_r: -4.0, avg_r: -1.0 },
        lucky_gamble: { count: 1, pct: 5, net_r: 0.8, avg_r: 0.8 },
        self_inflicted_loss: { count: 3, pct: 15, net_r: -4.5, avg_r: -1.5 },
        unscored: { count: 2, pct: 10, net_r: 1.2, avg_r: 0.6 },
        summary: {
          total_r: 12.0,
          clean_process_r: 14.5,
          violation_cost_r: -3.7,
          unscored_r: 1.2,
          reviewed_count: 18,
          total_count: 20,
        },
      },
      exit_audit: {
        clean_exit: { count: 12, pct: 60, net_r: 13.0, avg_capture_pct: 74.2 },
        exit_leak: { count: 6, pct: 30, net_r: -1.0, left_on_table_r: 8.4, avg_capture_pct: 32.5 },
        unscored: { count: 2, pct: 10, net_r: 0.0 },
        clean_entry_exit_leak: { count: 4, pct: 20, net_r: 1.5, left_on_table_r: 6.1 },
        scratch_be: { count: 3, pct: 15, net_r: 0.05 },
        tight_be_leaks: { count: 2, pct: 10, scratch_pct: 66.7, missed_r: 4.8, tickets: [101, 102] },
        red_flag_capture_count: 5,
      },
    };

    dispose = render(
      () => (
        <BenchmarkPanel
          excursionStats={null}
          auditStats={audit}
          activeLogin={1}
          allAccounts={false}
          symbol=""
          direction=""
          comment=""
          magic=""
          setupTag=""
          excludeMistakes={false}
          revengeWindowMin={30}
          onRevengeWindowChange={() => {}}
          scope="all"
        />
      ),
      container
    );
    await Promise.resolve();

    const text = container.textContent || '';
    expect(text).toContain('+12.00R');
    expect(text).toContain('+14.50R');
    expect(text).toContain('-3.70R');
    expect(text).toContain('2 unreviewed trades');
    expect(text).toContain('Clean Entry + Exit Leak');
    expect(text).toContain('6.10R');
    expect(text).toContain('2 Tight-BE');
    expect(text).toContain('Missed 4.80R');
    expect(text).toContain('5 Capture Red Flags');
  });
});
