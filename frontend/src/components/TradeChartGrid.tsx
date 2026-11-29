import { type Component, createEffect, createSignal, onCleanup, Show } from 'solid-js';
import {
  createChart,
  createSeriesMarkers,
  AreaSeries,
  CandlestickSeries,
  HistogramSeries,
  ColorType,
  LineStyle,
  type IChartApi,
  type UTCTimestamp,
  type SeriesMarker,
  type Time,
} from 'lightweight-charts';
import type { TradeDeal } from '../types';
import { getTradeCandles, type TradeCandlesResponse } from '../api/trades';
import { Loader2, CandlestickChart, Database, RefreshCw, WifiOff } from 'lucide-solid';

export interface OhlcBar {
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
}

interface CandlesResponse {
  ticket: number;
  h1: OhlcBar[];
  m5: OhlcBar[];
  m1: OhlcBar[];
  cached: boolean;
  mt5_connected: boolean;
}

interface TradeChartGridProps {
  trade: TradeDeal;
}

interface CandlePaneProps {
  title: string;
  tfSeconds: number;
  bars: OhlcBar[];
  trade: TradeDeal;
  heightClass: string;
  spanClass?: string;
}

function getNetProfit(t: TradeDeal): number {
  return t.net_profit !== undefined ? t.net_profit : t.profit + (t.swap || 0) + (t.commission || 0);
}

function countDecimals(val: number): number {
  if (!Number.isFinite(val) || val <= 0) return 0;
  const s = val.toFixed(6).replace(/0+$/, '').replace(/\.$/, '');
  const dot = s.indexOf('.');
  return dot === -1 ? 0 : s.length - dot - 1;
}

function detectPriceFormat(bars: OhlcBar[], trade: TradeDeal): { type: 'price'; precision: number; minMove: number } {
  let maxDecimals = 0;
  let refPrice = trade.open_price || trade.price || 0;

  const check = (v: number) => {
    if (v > 0) {
      if (!refPrice) refPrice = v;
      const d = countDecimals(v);
      if (d > maxDecimals) maxDecimals = d;
    }
  };

  check(trade.open_price);
  check(trade.price);
  check(trade.sl);
  check(trade.initial_sl || 0);
  check(trade.tp);
  for (const b of bars) {
    check(b.open);
    check(b.high);
    check(b.low);
    check(b.close);
  }

  // Ensure at least 4 decimal places for FX-range prices (< 20), and at least 2 otherwise
  const minPrecision = refPrice > 0 && refPrice < 20 ? 4 : 2;
  const precision = Math.min(6, Math.max(minPrecision, maxDecimals));
  const minMove = Number((1 / Math.pow(10, precision)).toFixed(precision));
  return { type: 'price', precision, minMove };
}

function findBarTime(bars: OhlcBar[], targetTs: number, tfSeconds: number): UTCTimestamp | null {
  const first = bars[0];
  const last = bars[bars.length - 1];
  if (!first || !last || !targetTs) return null;
  if (targetTs < first.time) {
    return first.time - targetTs <= tfSeconds * 2 ? (first.time as UTCTimestamp) : null;
  }
  if (targetTs > last.time + tfSeconds * 2) {
    return null;
  }
  let best = first.time;
  for (const b of bars) {
    if (b.time <= targetTs) {
      best = b.time;
    } else {
      break;
    }
  }
  return best as UTCTimestamp;
}

const CandlePane: Component<CandlePaneProps> = (props) => {
  let containerRef: HTMLDivElement | undefined;
  let chart: IChartApi | undefined;
  let ro: ResizeObserver | undefined;
  let rafId = 0;
  let disposed = false;

  const cleanupChart = () => {
    if (rafId) {
      cancelAnimationFrame(rafId);
      rafId = 0;
    }
    ro?.disconnect();
    ro = undefined;
    if (chart) {
      chart.remove();
      chart = undefined;
    }
  };

  const renderChart = () => {
    if (disposed || !containerRef) return;
    cleanupChart();

    const bars = props.bars;
    if (!bars || bars.length === 0) return;

    const width = containerRef.clientWidth || 320;
    const height = containerRef.clientHeight || 220;

    ro = new ResizeObserver(() => {
      if (rafId) cancelAnimationFrame(rafId);
      rafId = requestAnimationFrame(() => {
        if (chart && containerRef && containerRef.clientWidth > 0 && containerRef.clientHeight > 0) {
          chart.applyOptions({
            width: containerRef.clientWidth,
            height: containerRef.clientHeight,
          });
        }
      });
    });
    ro.observe(containerRef);

    chart = createChart(containerRef, {
      width,
      height,
      layout: {
        background: { type: ColorType.Solid, color: '#020617' },
        textColor: '#94a3b8',
        fontSize: 10,
      },
      grid: {
        vertLines: { color: 'rgba(30, 41, 59, 0.5)' },
        horzLines: { color: 'rgba(30, 41, 59, 0.5)' },
      },
      crosshair: {
        vertLine: { color: 'rgba(148, 163, 184, 0.35)', width: 1, style: LineStyle.Dashed },
        horzLine: { color: 'rgba(148, 163, 184, 0.35)', width: 1, style: LineStyle.Dashed },
      },
      timeScale: {
        borderColor: '#1e293b',
        timeVisible: true,
        secondsVisible: false,
      },
      rightPriceScale: {
        borderColor: '#1e293b',
        scaleMargins: { top: 0.04, bottom: 0.04 },
      },
    });

    const t = props.trade;
    const openTs = t.open_time || t.time;
    const closeTs = t.time;
    const entryBarTime = findBarTime(bars, openTs, props.tfSeconds);
    const exitBarTime = findBarTime(bars, closeTs, props.tfSeconds);

    // Subtle open-to-close range highlight (solid rectangle via AreaSeries, or 1-bar Histogram fallback)
    if (entryBarTime !== null && exitBarTime !== null) {
      const minT = Math.min(entryBarTime as number, exitBarTime as number);
      const maxT = Math.max(entryBarTime as number, exitBarTime as number);
      const bandColor = getNetProfit(t) >= 0 ? 'rgba(16, 185, 129, 0.10)' : 'rgba(244, 63, 94, 0.10)';
      const inRangeBars = bars.filter((b) => b.time >= minT && b.time <= maxT);

      if (inRangeBars.length >= 2) {
        const areaSeries = chart.addSeries(AreaSeries, {
          priceScaleId: 'band',
          lineVisible: false,
          priceLineVisible: false,
          lastValueVisible: false,
          crosshairMarkerVisible: false,
          topColor: bandColor,
          bottomColor: bandColor,
          autoscaleInfoProvider: () => ({
            priceRange: { minValue: 0, maxValue: 1 },
          }),
        });
        areaSeries.setData(
          inRangeBars.map((b) => ({
            time: b.time as UTCTimestamp,
            value: 1,
          }))
        );
      } else if (inRangeBars.length === 1) {
        const bandSeries = chart.addSeries(HistogramSeries, {
          priceScaleId: 'band',
          priceLineVisible: false,
          lastValueVisible: false,
          base: 0,
          autoscaleInfoProvider: () => ({
            priceRange: { minValue: 0, maxValue: 1 },
          }),
        });
        bandSeries.setData([
          { time: inRangeBars[0]!.time as UTCTimestamp, value: 1, color: bandColor },
        ]);
      }

      chart.priceScale('band').applyOptions({
        visible: false,
        scaleMargins: { top: 0, bottom: 0 },
      });
    }

    const candleSeries = chart.addSeries(CandlestickSeries, {
      upColor: '#10b981',
      downColor: '#f43f5e',
      borderVisible: false,
      wickUpColor: '#10b981',
      wickDownColor: '#f43f5e',
      priceLineVisible: false,
      lastValueVisible: false,
      priceFormat: detectPriceFormat(bars, t),
    });

    candleSeries.setData(
      bars.map((b) => ({
        time: b.time as UTCTimestamp,
        open: b.open,
        high: b.high,
        low: b.low,
        close: b.close,
      }))
    );

    // Horizontal price lines: Entry, Exit, SL, TP (clean lines without overlapping axis boxes)
    if (t.open_price > 0) {
      candleSeries.createPriceLine({
        price: t.open_price,
        color: '#3b82f6',
        lineWidth: 1,
        lineStyle: LineStyle.Dashed,
        axisLabelVisible: false,
      });
    }

    if (t.price > 0) {
      candleSeries.createPriceLine({
        price: t.price,
        color: getNetProfit(t) >= 0 ? '#10b981' : '#f43f5e',
        lineWidth: 1,
        lineStyle: LineStyle.Dashed,
        axisLabelVisible: false,
      });
    }

    const hasInitialSl = t.initial_sl != null && t.initial_sl > 0;
    if (hasInitialSl) {
      candleSeries.createPriceLine({
        price: t.initial_sl as number,
        color: '#f59e0b',
        lineWidth: 1,
        lineStyle: LineStyle.Dashed,
        axisLabelVisible: false,
        title: 'Init SL',
      });
      if (t.sl > 0 && Math.abs(t.sl - (t.initial_sl as number)) > 1e-6) {
        candleSeries.createPriceLine({
          price: t.sl,
          color: '#fb7185',
          lineWidth: 1,
          lineStyle: LineStyle.Dotted,
          axisLabelVisible: false,
          title: 'Final SL',
        });
      }
    } else if (t.sl > 0) {
      candleSeries.createPriceLine({
        price: t.sl,
        color: '#fb7185',
        lineWidth: 1,
        lineStyle: LineStyle.Dotted,
        axisLabelVisible: false,
      });
    }

    if (t.tp > 0) {
      candleSeries.createPriceLine({
        price: t.tp,
        color: '#34d399',
        lineWidth: 1,
        lineStyle: LineStyle.Dotted,
        axisLabelVisible: false,
      });
    }

    // Entry & Exit markers
    const markers: SeriesMarker<Time>[] = [];
    const isBuy = t.type === 0;
    if (entryBarTime !== null) {
      markers.push({
        time: entryBarTime,
        position: isBuy ? 'belowBar' : 'aboveBar',
        color: '#3b82f6',
        shape: isBuy ? 'arrowUp' : 'arrowDown',
        text: isBuy ? 'BUY' : 'SELL',
      });
    }
    if (exitBarTime !== null) {
      markers.push({
        time: exitBarTime,
        position: isBuy ? 'aboveBar' : 'belowBar',
        color: '#f59e0b',
        shape: isBuy ? 'arrowDown' : 'arrowUp',
        text: 'EXIT',
      });
    }
    markers.sort((a, b) => (a.time as number) - (b.time as number));
    if (markers.length > 0) {
      createSeriesMarkers(candleSeries, markers);
    }

    if (entryBarTime !== null && exitBarTime !== null && props.tfSeconds <= 300) {
      const entryIdx = bars.findIndex((b) => b.time === (entryBarTime as number));
      const exitIdx = bars.findIndex((b) => b.time === (exitBarTime as number));
      if (entryIdx >= 0 && exitIdx >= 0) {
        const padBefore = props.tfSeconds === 300 ? 40 : 30;
        const padAfter = props.tfSeconds === 300 ? 20 : 15;
        const fromIdx = Math.max(0, Math.min(entryIdx, exitIdx) - padBefore);
        const toIdx = Math.min(bars.length - 1, Math.max(entryIdx, exitIdx) + padAfter);
        chart.timeScale().setVisibleLogicalRange({ from: fromIdx, to: toIdx });
        return;
      }
    }

    chart.timeScale().fitContent();
  };

  onCleanup(() => {
    disposed = true;
    cleanupChart();
  });

  createEffect(() => {
    // Track bars, ticket, and manual initial_sl override
    void props.bars;
    void props.trade.ticket;
    void props.trade.initial_sl;
    queueMicrotask(() => renderChart());
  });

  return (
    <div class={`bg-slate-950 border border-slate-800 rounded-xl overflow-hidden flex flex-col ${props.spanClass || ''}`}>
      <div class="flex items-center justify-between px-3 py-1.5 border-b border-slate-800/80 bg-slate-900/50 text-[11px]">
        <span class="font-bold tracking-wider text-slate-200">{props.title}</span>
        <span class="font-mono text-slate-500">{props.bars.length} bars</span>
      </div>
      <Show
        when={props.bars.length > 0}
        fallback={
          <div class={`${props.heightClass} flex items-center justify-center text-[11px] text-slate-500 px-4 text-center`}>
            No {props.title} candle data available for this range.
          </div>
        }
      >
        <div ref={(el) => { containerRef = el; }} class={`w-full ${props.heightClass}`} />
      </Show>
    </div>
  );
};

export const TradeChartGrid: Component<TradeChartGridProps> = (props) => {
  const [data, setData] = createSignal<TradeCandlesResponse | CandlesResponse | null>(null);
  const [loading, setLoading] = createSignal(false);
  const [error, setError] = createSignal('');
  const [refreshNonce, setRefreshNonce] = createSignal(0);

  createEffect(() => {
    const ticket = props.trade.ticket;
    const nonce = refreshNonce();
    if (!ticket) return;

    const controller = new AbortController();
    setData(null);
    setLoading(true);
    setError('');

    getTradeCandles(ticket, nonce > 0, controller.signal)
      .then((json) => {
        if (!controller.signal.aborted) setData(json);
      })
      .catch((err: unknown) => {
        const isAbort = err instanceof Error && err.name === 'AbortError';
        if (!controller.signal.aborted && !isAbort) {
          setError(String(err));
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });

    onCleanup(() => {
      controller.abort();
    });
  });

  const hasAnyBars = () => {
    const d = data();
    return Boolean(d && (d.h1.length > 0 || d.m5.length > 0 || d.m1.length > 0));
  };

  const netProfit = () => getNetProfit(props.trade);

  return (
    <div class="h-full min-h-0 flex flex-col gap-2">
      <div class="shrink-0 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-400">
        <div class="flex items-center gap-2">
          <CandlestickChart size={14} class="text-blue-400" />
          <span class="font-semibold text-slate-200">Multi-Timeframe Context</span>
          <span class="text-slate-500 font-mono">H1 • M5 • M1</span>
        </div>
        <div class="flex flex-wrap items-center gap-2 font-mono text-[10px]">
          <Show when={props.trade.open_price > 0}>
            <span class="inline-flex items-center gap-1 text-blue-300">
              <span class="w-2.5 border-t border-dashed border-blue-400" />
              Entry {props.trade.open_price}
            </span>
          </Show>
          <Show when={props.trade.price > 0}>
            <span class={`inline-flex items-center gap-1 ${netProfit() >= 0 ? 'text-emerald-300' : 'text-rose-300'}`}>
              <span class={`w-2.5 border-t border-dashed ${netProfit() >= 0 ? 'border-emerald-400' : 'border-rose-400'}`} />
              Exit {props.trade.price}
            </span>
          </Show>
          <Show when={props.trade.sl > 0}>
            <span class="inline-flex items-center gap-1 text-rose-300">
              <span class="w-2.5 border-t border-dotted border-rose-400" />
              SL {props.trade.sl}
            </span>
          </Show>
          <Show when={props.trade.tp > 0}>
            <span class="inline-flex items-center gap-1 text-emerald-300">
              <span class="w-2.5 border-t border-dotted border-emerald-400" />
              TP {props.trade.tp}
            </span>
          </Show>
          <Show when={data()}>
            {(d) => (
              <>
                <Show when={d().cached}>
                  <span class="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-slate-800 text-slate-300 border border-slate-700">
                    <Database size={10} class="text-emerald-400" />
                    Cached
                  </span>
                </Show>
                <Show when={!d().mt5_connected && !hasAnyBars()}>
                  <span class="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-300 border border-amber-500/30">
                    <WifiOff size={10} />
                    MT5 Offline
                  </span>
                </Show>
                <button
                  type="button"
                  onClick={() => setRefreshNonce((n) => n + 1)}
                  disabled={loading()}
                  title="Re-fetch H1/M5/M1 candles from MT5"
                  class="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-slate-800 hover:bg-slate-700 text-slate-300 border border-slate-700 transition-colors disabled:opacity-50"
                >
                  <RefreshCw size={10} class={loading() ? 'animate-spin' : ''} />
                  Refresh
                </button>
              </>
            )}
          </Show>
        </div>
      </div>

      <Show when={loading()}>
        <div class="flex-1 min-h-0 bg-slate-950/70 border border-slate-800 rounded-xl flex items-center justify-center gap-2 text-xs text-slate-400">
          <Loader2 size={16} class="animate-spin text-blue-400" />
          <span>Loading H1 / M5 / M1 candles...</span>
        </div>
      </Show>

      <Show when={!loading() && error()}>
        <div class="flex-1 min-h-0 bg-slate-950/70 border border-rose-500/30 rounded-xl flex items-center justify-center text-xs text-rose-400 px-4 text-center">
          Failed to load trade candles: {error()}
        </div>
      </Show>

      <Show when={!loading() && !error() && data()}>
        {(d) => (
          <Show
            when={hasAnyBars()}
            fallback={
              <div class="flex-1 min-h-0 bg-slate-950/70 border border-slate-800 rounded-xl flex flex-col items-center justify-center gap-2 text-xs text-slate-400 px-6 text-center">
                <WifiOff size={20} class="text-slate-500" />
                <p class="font-medium text-slate-300">No chart candles available for #{props.trade.ticket}</p>
                <p class="text-[11px] text-slate-500 max-w-sm">
                  {d().mt5_connected
                    ? 'MT5 returned no historical bars for this symbol/timeframe range.'
                    : 'Connect MetaTrader 5 and open this trade once to cache its H1 / M5 / M1 candles.'}
                </p>
              </div>
            }
          >
            <div class="flex-1 min-h-0 grid grid-cols-1 md:grid-cols-3 md:grid-rows-5 gap-2">
              <CandlePane
                title="H1"
                tfSeconds={3600}
                bars={d().h1}
                trade={props.trade}
                heightClass="flex-1 min-h-[140px] lg:min-h-0"
                spanClass="md:col-span-1 md:row-span-2 min-h-0"
              />
              <CandlePane
                title="M5"
                tfSeconds={300}
                bars={d().m5}
                trade={props.trade}
                heightClass="flex-1 min-h-[140px] lg:min-h-0"
                spanClass="md:col-span-2 md:row-span-2 min-h-0"
              />
              <CandlePane
                title="M1"
                tfSeconds={60}
                bars={d().m1}
                trade={props.trade}
                heightClass="flex-1 min-h-[200px] lg:min-h-0"
                spanClass="md:col-span-3 md:row-span-3 min-h-0"
              />
            </div>
          </Show>
        )}
      </Show>
    </div>
  );
};
