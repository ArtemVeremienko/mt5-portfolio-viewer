// @vitest-environment jsdom
import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest';
import { render } from 'solid-js/web';
import type { ReviewCriterion, ReviewTag, TradeDeal } from '../types';

const mockTags: ReviewTag[] = [
  { id: 1, name: 'Breakout', kind: 'setup', category: '', is_default: false, created_at: 1700000000, usage_count: 0 },
  { id: 2, name: 'FOMO', kind: 'mistake', category: 'entry', is_default: false, created_at: 1700000000, usage_count: 0 },
];

const updateTagSpy = vi.fn(async (id: number, patch: Partial<ReviewTag>) => ({
  ...mockTags.find((t) => t.id === id)!,
  ...patch,
}));

vi.mock('../api/tags', () => ({
  getTags: vi.fn(async () => ({ tags: mockTags })),
  createTag: vi.fn(async (payload: Omit<ReviewTag, 'id'>) => ({ id: 99, ...payload })),
  updateTag: (...args: Parameters<typeof updateTagSpy>) => updateTagSpy(...args),
  deleteTag: vi.fn(async () => undefined),
}));

const mockCriteria: ReviewCriterion[] = [
  { id: 101, kind: 'process', name: 'Working Space', description: 'Room to target?', sort_order: 1, is_active: true, is_default: true, created_at: 1700000000 },
  { id: 102, kind: 'process', name: 'Entry, Not Reaction', description: 'Pullback?', sort_order: 2, is_active: true, is_default: true, created_at: 1700000000 },
  { id: 103, kind: 'process', name: '50% Impulse Rule', description: 'Vector?', sort_order: 3, is_active: true, is_default: true, created_at: 1700000000 },
  { id: 104, kind: 'process', name: 'Clean Location', description: 'Outside chop?', sort_order: 4, is_active: true, is_default: true, created_at: 1700000000 },
  { id: 105, kind: 'process', name: 'Session Timing', description: 'Active window?', sort_order: 5, is_active: true, is_default: true, created_at: 1700000000 },
  { id: 201, kind: 'exit', name: 'Stop Outside Base Buffer', description: 'M5 extreme?', sort_order: 1, is_active: true, is_default: true, created_at: 1700000000 },
  { id: 202, kind: 'exit', name: 'Structure-Based Exit', description: 'Level exit?', sort_order: 2, is_active: true, is_default: true, created_at: 1700000000 },
  { id: 203, kind: 'exit', name: 'Volume Discipline', description: 'Held size?', sort_order: 3, is_active: true, is_default: true, created_at: 1700000000 },
];

vi.mock('../api/criteria', () => ({
  getCriteria: vi.fn(async () => ({ criteria: mockCriteria })),
  createCriterion: vi.fn(async (payload: { kind: 'process' | 'exit'; name: string; description?: string }) => ({
    status: 'ok',
    criterion: { id: 999, kind: payload.kind, name: payload.name, description: payload.description || '', sort_order: 9, is_active: true, is_default: false, created_at: 1700000000 },
  })),
  updateCriterion: vi.fn(async (id: number, payload: Partial<ReviewCriterion>) => ({
    status: 'ok',
    criterion: { ...mockCriteria.find((c) => c.id === id)!, ...payload },
  })),
  deleteCriterion: vi.fn(async (id: number) => ({ status: 'ok', archived_id: id, kind: 'process', name: '' })),
}));

const saveTradeNoteSpy = vi.fn(async (_payload: unknown) => ({ status: 'ok' }));

vi.mock('../api/trades', () => ({
  saveTradeNote: (payload: unknown) => saveTradeNoteSpy(payload),
  getTradeCandles: vi.fn(async () => ({ ticket: 1, h1: [], m5: [], m1: [], cached: true, mt5_connected: false })),
}));

vi.mock('./TradeChartGrid', () => ({
  TradeChartGrid: () => <div data-testid="mock-chart-grid" />,
}));

import { TradesTable } from './TradesTable';

function installDialogPolyfill() {
  const showModalSpy = vi.fn(function (this: HTMLDialogElement) {
    this.setAttribute('open', '');
  });
  const closeSpy = vi.fn(function (this: HTMLDialogElement) {
    this.removeAttribute('open');
    this.dispatchEvent(new Event('close'));
  });
  Object.defineProperty(HTMLDialogElement.prototype, 'showModal', {
    configurable: true,
    value: showModalSpy,
  });
  Object.defineProperty(HTMLDialogElement.prototype, 'close', {
    configurable: true,
    value: closeSpy,
  });
  return { showModalSpy, closeSpy };
}

function makeTrade(overrides: Partial<TradeDeal> = {}): TradeDeal {
  return {
    ticket: 4242,
    order_id: 4242,
    account_id: 1,
    time: 1700003600,
    open_time: 1700000000,
    type: 0,
    symbol: 'EURUSD',
    volume: 0.5,
    price: 1.1025,
    open_price: 1.1,
    sl: 1.098,
    tp: 1.105,
    profit: 125,
    swap: 0,
    commission: -2,
    comment: '',
    pips: 25,
    risk_r: 100,
    r_multiple: 1.23,
    net_profit: 123,
    ...overrides,
  };
}

describe('TradesTable modern web interactions', () => {
  let container: HTMLDivElement;
  let dispose: (() => void) | undefined;

  beforeEach(() => {
    container = document.createElement('div');
    document.body.appendChild(container);
    localStorage.clear();
    updateTagSpy.mockClear();
    saveTradeNoteSpy.mockClear();
  });

  afterEach(() => {
    dispose?.();
    container.remove();
    vi.restoreAllMocks();
  });

  it('wires the Columns button to a [popover="auto"] panel and resets active state on tab switch', async () => {
    dispose = render(
      () => <TradesTable openTrades={[]} closedTrades={[makeTrade()]} mode="currency" />,
      container
    );
    await Promise.resolve();

    const columnsBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Columns')
    ) as HTMLButtonElement | undefined;
    expect(columnsBtn).toBeDefined();

    const targetId = columnsBtn!.getAttribute('popovertarget');
    expect(targetId).toBeTruthy();

    const popoverEl = container.querySelector(`[id="${targetId}"]`) as HTMLElement | null;
    expect(popoverEl).not.toBeNull();
    expect(popoverEl!.getAttribute('popover')).toBe('auto');
    expect(popoverEl!.classList.contains('columns-popover')).toBe(true);

    // Simulate browser ToggleEvent('toggle', { newState: 'open' })
    const openEvt = new Event('toggle') as Event & { newState: string };
    Object.defineProperty(openEvt, 'newState', { value: 'open' });
    popoverEl!.dispatchEvent(openEvt);
    expect(columnsBtn!.className).toContain('bg-blue-600/20');

    // Switch to Open Positions tab and back to Closed History: active state must reset
    const openTabBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Open Positions')
    ) as HTMLButtonElement;
    openTabBtn.click();
    await Promise.resolve();

    const historyTabBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Closed History')
    ) as HTMLButtonElement;
    historyTabBtn.click();
    await Promise.resolve();

    const columnsBtnAfter = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Columns')
    ) as HTMLButtonElement;
    expect(columnsBtnAfter.className).not.toContain('bg-blue-600/20');
  });

  it('opens trade review <dialog> via showModal() and blocks IME Enter in custom mistake input', async () => {
    const { showModalSpy, closeSpy } = installDialogPolyfill();

    dispose = render(
      () => <TradesTable openTrades={[]} closedTrades={[makeTrade()]} mode="currency" />,
      container
    );
    // Flush onMount async getTags()
    await Promise.resolve();
    await Promise.resolve();

    const reviewBtn = Array.from(container.querySelectorAll('button')).find(
      (b) => b.textContent?.trim() === 'Log'
    ) as HTMLButtonElement | undefined;
    expect(reviewBtn).toBeDefined();
    reviewBtn!.click();
    await Promise.resolve();

    const dialog = container.querySelector('dialog') as HTMLDialogElement | null;
    expect(dialog).not.toBeNull();
    expect(showModalSpy).toHaveBeenCalledTimes(1);
    expect(dialog!.getAttribute('closedby')).toBe('any');
    expect(dialog!.hasAttribute('role')).toBe(false);
    expect(dialog!.hasAttribute('aria-modal')).toBe(false);

    const labelledBy = dialog!.getAttribute('aria-labelledby');
    expect(labelledBy).toBeTruthy();
    const heading = dialog!.querySelector('h1');
    expect(heading).not.toBeNull();
    expect(heading!.id).toBe(labelledBy);

    // Test IME-safe Enter on custom mistake tag input
    const mistakeInput = dialog!.querySelector(
      'input[placeholder="Add custom mistake tag..."]'
    ) as HTMLInputElement | null;
    expect(mistakeInput).not.toBeNull();

    mistakeInput!.value = 'Early exit';
    mistakeInput!.dispatchEvent(new Event('input', { bubbles: true }));

    // 1. isComposing === true must NOT submit
    const composingEnter = new KeyboardEvent('keydown', {
      key: 'Enter',
      bubbles: true,
      cancelable: true,
      isComposing: true,
    });
    mistakeInput!.dispatchEvent(composingEnter);
    expect(mistakeInput!.value).toBe('Early exit');

    // 2. Safari keyCode === 229 fallback must NOT submit
    const safari229Enter = new KeyboardEvent('keydown', {
      key: 'Enter',
      bubbles: true,
      cancelable: true,
      isComposing: false,
    });
    Object.defineProperty(safari229Enter, 'keyCode', { value: 229 });
    mistakeInput!.dispatchEvent(safari229Enter);
    expect(mistakeInput!.value).toBe('Early exit');

    // 3. Normal Enter DOES submit and clears the input
    const realEnter = new KeyboardEvent('keydown', {
      key: 'Enter',
      bubbles: true,
      cancelable: true,
      isComposing: false,
    });
    mistakeInput!.dispatchEvent(realEnter);
    expect(realEnter.defaultPrevented).toBe(true);
    await Promise.resolve();
    await Promise.resolve();
    expect(mistakeInput!.value).toBe('');

    // Close dialog via Close button
    const closeBtn = dialog!.querySelector('button[aria-label="Close"]') as HTMLButtonElement;
    closeBtn.click();
    await Promise.resolve();
    expect(closeSpy).toHaveBeenCalledTimes(1);
    expect(container.querySelector('dialog')).toBeNull();
  });

  it('validates Initial SL override in the journal modal and submits initial_sl on save', async () => {
    installDialogPolyfill();
    dispose = render(
      () => (
        <TradesTable
          openTrades={[]}
          closedTrades={[makeTrade({ open_price: 1.1, sl: 1.098, sl_diff_pts: 0.002, risk_r: 100, risk_source: 'sl' })]}
          mode="currency"
        />
      ),
      container
    );
    await Promise.resolve();
    await Promise.resolve();

    const reviewBtn = Array.from(container.querySelectorAll('button')).find(
      (b) => b.textContent?.trim() === 'Log'
    ) as HTMLButtonElement;
    reviewBtn.click();
    await Promise.resolve();

    const dialog = container.querySelector('dialog') as HTMLDialogElement;
    // Collapsed by default when no manual initial_sl is set
    expect(dialog.querySelector('#initial-sl-input')).toBeNull();
    const toggleBtn = Array.from(dialog.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Initial SL Override (1R)')
    ) as HTMLButtonElement;
    expect(toggleBtn).toBeDefined();
    expect(toggleBtn.getAttribute('aria-expanded')).toBe('false');

    // Expand section
    toggleBtn.click();
    await Promise.resolve();
    expect(toggleBtn.getAttribute('aria-expanded')).toBe('true');

    const slInput = dialog.querySelector('#initial-sl-input') as HTMLInputElement;
    const saveBtn = Array.from(dialog.querySelectorAll('button')).find(
      (b) => b.textContent?.trim() === 'Save Note'
    ) as HTMLButtonElement;

    // Wrong-side SL for BUY (above open_price 1.1) -> shows error & disables Save
    slInput.value = '1.105';
    slInput.dispatchEvent(new Event('input', { bubbles: true }));
    await Promise.resolve();
    expect(dialog.textContent).toContain('must be below entry');
    expect(saveBtn.disabled).toBe(true);

    // Valid wider SL (1.096 = 2x risk) -> enables Save and submits initial_sl
    slInput.value = '1.096';
    slInput.dispatchEvent(new Event('input', { bubbles: true }));
    await Promise.resolve();
    expect(saveBtn.disabled).toBe(false);
    expect(dialog.textContent).toContain('Est. 1R: $200.00');

    saveBtn.click();
    await Promise.resolve();
    expect(saveTradeNoteSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        ticket: 4242,
        initial_sl: 1.096,
      })
    );
  });

  it('filters trades with empty or whitespace-only journal notes via the No Note toggle and composes with other filters', async () => {
    const trades: TradeDeal[] = [
      // Winner with a real note
      makeTrade({ ticket: 1001, symbol: 'EURUSD', net_profit: 100, note: 'Clean breakout entry', entry_grade: 'A', execution_grade: 'A', management_grade: 'A' }),
      // Winner with empty note, but tagged & graded (reviewed, yet missing note)
      makeTrade({ ticket: 1002, symbol: 'GBPUSD', net_profit: 80, note: '', setup_tag: 'Breakout', entry_grade: 'A', execution_grade: 'A', management_grade: 'A' }),
      // Loser with whitespace-only note
      makeTrade({ ticket: 1003, symbol: 'USDJPY', net_profit: -50, note: '   \n\t  ', entry_grade: 'C', execution_grade: 'C', management_grade: 'C' }),
      // Loser with undefined note (unreviewed)
      makeTrade({ ticket: 1004, symbol: 'AUDUSD', net_profit: -30, note: undefined }),
    ];

    dispose = render(
      () => <TradesTable openTrades={[]} closedTrades={trades} mode="currency" />,
      container
    );
    await Promise.resolve();

    const getVisibleSymbols = () =>
      Array.from(container.querySelectorAll('tbody tr td:first-child')).map((td) => td.textContent?.trim());

    expect(getVisibleSymbols()).toEqual(['EURUSD', 'GBPUSD', 'USDJPY', 'AUDUSD']);

    // Find the "No Note" toggle button and verify live count badge (3 empty-note trades: 1002, 1003, 1004)
    const noNoteBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('No Note')
    ) as HTMLButtonElement | undefined;
    expect(noNoteBtn).toBeDefined();
    expect(noNoteBtn!.getAttribute('aria-pressed')).toBe('false');
    expect(noNoteBtn!.textContent).toContain('3');

    // Toggle "No Note" on -> includes tagged/graded GBPUSD, whitespace USDJPY, undefined AUDUSD; excludes EURUSD
    noNoteBtn!.click();
    await Promise.resolve();
    expect(noNoteBtn!.getAttribute('aria-pressed')).toBe('true');
    expect(getVisibleSymbols()).toEqual(['GBPUSD', 'USDJPY', 'AUDUSD']);

    // Compose with "winners" outcome filter -> only GBPUSD
    const winnersBtn = Array.from(container.querySelectorAll('button')).find(
      (b) => b.textContent?.trim().toLowerCase() === 'winners'
    ) as HTMLButtonElement;
    winnersBtn.click();
    await Promise.resolve();
    expect(getVisibleSymbols()).toEqual(['GBPUSD']);

    // Compose with "losers" + Process "Violation" -> only USDJPY
    const losersBtn = Array.from(container.querySelectorAll('button')).find(
      (b) => b.textContent?.trim().toLowerCase() === 'losers'
    ) as HTMLButtonElement;
    losersBtn.click();
    await Promise.resolve();
    expect(getVisibleSymbols()).toEqual(['USDJPY', 'AUDUSD']);

    const violationBtn = Array.from(container.querySelectorAll('button')).find(
      (b) => b.textContent?.trim() === 'Violation'
    ) as HTMLButtonElement;
    violationBtn.click();
    await Promise.resolve();
    expect(getVisibleSymbols()).toEqual(['USDJPY']);

    // Reset process/outcome and toggle "No Note" off -> all 4 trades visible again
    const allOutcomeBtn = Array.from(container.querySelectorAll('button')).find(
      (b) => b.textContent?.trim().toLowerCase() === 'all'
    ) as HTMLButtonElement;
    allOutcomeBtn.click();
    const allProcessBtns = Array.from(container.querySelectorAll('button')).filter(
      (b) => b.textContent?.trim() === 'All'
    ) as HTMLButtonElement[];
    allProcessBtns[allProcessBtns.length - 1]?.click();
    noNoteBtn!.click();
    await Promise.resolve();
    expect(noNoteBtn!.getAttribute('aria-pressed')).toBe('false');
    expect(getVisibleSymbols()).toEqual(['EURUSD', 'GBPUSD', 'USDJPY', 'AUDUSD']);

    // Verify existing "Unreviewed" pill still excludes tagged/graded GBPUSD and graded USDJPY
    const unreviewedBtn = Array.from(container.querySelectorAll('button')).find(
      (b) => b.textContent?.trim().toLowerCase() === 'unreviewed'
    ) as HTMLButtonElement;
    unreviewedBtn.click();
    await Promise.resolve();
    expect(getVisibleSymbols()).toEqual(['AUDUSD']);
  });

  it('scores Process/Exit checklists and Structural MFE override in the journal modal', async () => {
    installDialogPolyfill();
    dispose = render(
      () => (
        <TradesTable
          openTrades={[]}
          closedTrades={[makeTrade({ r_multiple: 1.5, mfe_r: 1.6, post_exit_mfe_r: 2.0 })]}
          mode="r"
        />
      ),
      container
    );
    await Promise.resolve();
    await Promise.resolve();

    const reviewBtn = Array.from(container.querySelectorAll('button')).find(
      (b) => b.textContent?.trim() === 'Log'
    ) as HTMLButtonElement;
    reviewBtn.click();
    await Promise.resolve();

    const dialog = container.querySelector('dialog') as HTMLDialogElement;
    expect(dialog.textContent).toContain('Process & Exit Checklists');
    expect(dialog.textContent).toContain('Unscored');

    // Toggle 4 of 5 process checks -> 4/5 Clean
    for (const label of ['Working Space', 'Entry, Not Reaction', '50% Impulse Rule', 'Clean Location']) {
      const btn = Array.from(dialog.querySelectorAll('button')).find((b) =>
        b.textContent?.includes(label)
      ) as HTMLButtonElement;
      btn.click();
    }
    // Toggle 2 of 3 exit checks -> 2/3 Exit Leak
    for (const label of ['Stop Outside Base Buffer', 'Structure-Based Exit']) {
      const btn = Array.from(dialog.querySelectorAll('button')).find((b) =>
        b.textContent?.includes(label)
      ) as HTMLButtonElement;
      btn.click();
    }
    await Promise.resolve();

    expect(dialog.textContent).toContain('4/5 Clean');
    expect(dialog.textContent).toContain('2/3 Exit Leak');

    // Auto Capture shown in 1-line collapsed Structural MFE summary: 1.5 / 2.0 = 75%
    expect(dialog.textContent).toContain('Eff 2.00R');
    expect(dialog.textContent).toContain('Capture 75%');
    expect(dialog.querySelector('#potential-mfe-input')).toBeNull();

    // Expand Structural MFE section
    const mfeToggleBtn = Array.from(dialog.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Structural MFE')
    ) as HTMLButtonElement;
    expect(mfeToggleBtn).toBeDefined();
    expect(mfeToggleBtn.getAttribute('aria-expanded')).toBe('false');
    mfeToggleBtn.click();
    await Promise.resolve();
    expect(mfeToggleBtn.getAttribute('aria-expanded')).toBe('true');

    // Set manual Structural MFE (R) = 3.0 -> Capture becomes 50% and Left on Table = 1.50R
    const mfeInput = dialog.querySelector('#potential-mfe-input') as HTMLInputElement;
    mfeInput.value = '3';
    mfeInput.dispatchEvent(new Event('input', { bubbles: true }));
    await Promise.resolve();

    expect(dialog.textContent).toContain('Capture 50%');
    expect(dialog.textContent).toContain('1.50R');

    const saveBtn = Array.from(dialog.querySelectorAll('button')).find(
      (b) => b.textContent?.trim() === 'Save Note'
    ) as HTMLButtonElement;
    saveBtn.click();
    await Promise.resolve();

    expect(saveTradeNoteSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        ticket: 4242,
        potential_mfe_r: 3,
        process_checks: { 101: true, 102: true, 103: true, 104: true, 105: false },
        exit_checks: { 201: true, 202: true, 203: false },
      })
    );
  });

  it('preserves historical Process/Exit score snapshot when editing note after criteria changes and filters Clean Exit from Playbook', async () => {
    installDialogPolyfill();
    const trades: TradeDeal[] = [
      makeTrade({
        ticket: 7001,
        symbol: 'EURUSD',
        process_score: 4,
        process_max: 5,
        // Criterion 9999 was archived; 101..104 are active (only 3 active checked, 1 archived checked)
        process_checks: { '9999': true, '101': true, '102': true, '103': true, '104': false },
        exit_score: 3,
        exit_max: 3,
        exit_checks: { '201': true, '202': true, '203': true },
      }),
      makeTrade({
        ticket: 7002,
        symbol: 'GBPUSD',
        process_score: 3,
        process_max: 5,
        exit_score: 1,
        exit_max: 3,
      }),
    ];

    dispose = render(
      () => <TradesTable openTrades={[]} closedTrades={trades} mode="r" />,
      container
    );
    await Promise.resolve();
    await Promise.resolve();

    // Open Playbook & Mistakes tab and click Clean Exit (100%)
    const playbookTab = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Playbook & Mistakes')
    ) as HTMLButtonElement;
    playbookTab.click();
    await Promise.resolve();

    const cleanExitCard = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Clean Exit')
    ) as HTMLButtonElement;
    expect(cleanExitCard).toBeDefined();
    cleanExitCard.click();
    await Promise.resolve();

    const visibleSymbols = Array.from(container.querySelectorAll('tbody tr td:first-child')).map((td) =>
      td.textContent?.trim()
    );
    expect(visibleSymbols).toEqual(['EURUSD']);

    // Open Journal Modal for EURUSD (4/5 Clean despite archived criterion)
    const journalBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.trim() === 'Graded'
    ) as HTMLButtonElement;
    journalBtn.click();
    await Promise.resolve();

    const dialog = container.querySelector('dialog') as HTMLDialogElement;
    expect(dialog.textContent).toContain('4/5 Clean');
    expect(dialog.textContent).toContain('3/3 Clean Exit');

    // Edit only note text and save -> must NOT send process_checks / exit_checks
    const textarea = dialog.querySelector('textarea') as HTMLTextAreaElement;
    textarea.value = 'Updated journal note without touching checklists';
    textarea.dispatchEvent(new Event('input', { bubbles: true }));
    await Promise.resolve();

    const saveBtn = Array.from(dialog.querySelectorAll('button')).find(
      (b) => b.textContent?.trim() === 'Save Note'
    ) as HTMLButtonElement;
    saveBtn.click();
    await Promise.resolve();

    expect(saveTradeNoteSpy).toHaveBeenCalledTimes(1);
    const submitted = saveTradeNoteSpy.mock.calls[0]?.[0] as Record<string, unknown>;
    expect(submitted.note).toBe('Updated journal note without touching checklists');
    expect('process_checks' in submitted).toBe(false);
    expect('exit_checks' in submitted).toBe(false);
  });
});
