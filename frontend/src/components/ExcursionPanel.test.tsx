// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { render } from 'solid-js/web';
import type { ExcursionStats } from '../types';
import { ExcursionPanel } from './ExcursionPanel';

describe('ExcursionPanel Capture Ratio & Left on Table', () => {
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

  it('displays Effective Capture Ratio %, Target 65-85% band, and Left on Table R', async () => {
    const stats: ExcursionStats = {
      optimal_sl_pips: 15,
      optimal_sl_amount: 75,
      optimal_sl_r: 0.75,
      mfe_capture_efficiency_pct: 80.0,
      effective_capture_ratio_pct: 72.5,
      total_left_on_table_r: 2.35,
      avg_mae_pips: 8,
      avg_mae_amount: 40,
      avg_mae_r: 0.4,
      avg_mfe_pips: 35,
      avg_mfe_amount: 175,
      avg_mfe_r: 1.75,
      trades: [
        {
          ticket: 5001,
          symbol: 'EURUSD',
          time: 1700003600,
          type: 0,
          volume: 0.5,
          net_profit: 150,
          r_multiple: 1.5,
          mae_pips: 5,
          mfe_pips: 32,
          mae_amount: 25,
          mfe_amount: 160,
          mae_r: 0.25,
          mfe_r: 1.6,
          post_exit_mfe_r: 2.0,
          potential_mfe_r: 2.5,
          effective_mfe_r: 2.5,
          capture_ratio_pct: 60.0,
          capture_band: 'moderate',
          left_on_table_r: 1.0,
        },
      ],
    };

    dispose = render(() => <ExcursionPanel excursionStats={stats} mode="r" />, container);
    await Promise.resolve();

    const text = container.textContent || '';
    expect(text).toContain('72.5%');
    expect(text).toContain('Target 65–85%');
    expect(text).toContain('2.35R');
    expect(text).toContain('2.50R');
    expect(text).toContain('60.0%');
    expect(text).toContain('1.00R');
  });
});
