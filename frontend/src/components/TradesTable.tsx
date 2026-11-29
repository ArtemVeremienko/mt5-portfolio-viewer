import { type Component, createEffect, createMemo, createSignal, createUniqueId, For, onMount, Show } from 'solid-js';
import type {
  TradeDeal,
  OpenPosition,
  MetricMode,
  TradeScope,
  CashflowItem,
  ReviewTag,
  ReviewTagKind,
  MistakeCategory,
  ReviewCriterion,
  ReviewCriterionKind,
} from '../types';
import { Search, History, Download, X, ArrowUpDown, Tag, SlidersHorizontal, RotateCcw, CandlestickChart, Pencil, Trash2, Check, Plus } from 'lucide-solid';
import { getStorageItem, setStorageItem } from '../utils/storage';
import { TradeChartGrid } from './TradeChartGrid';
import { createTag, deleteTag as deleteTagApi, getTags, updateTag } from '../api/tags';
import { createCriterion, deleteCriterion as deleteCriterionApi, getCriteria, updateCriterion } from '../api/criteria';
import { saveTradeNote } from '../api/trades';
import {
  classifyTradeExit,
  classifyTradeProcess,
  computeCapturePreview,
  isTradeReviewed,
  parseTagList,
} from '../utils/tradeReview';

type HistoryColumnKey =
  | 'symbol'
  | 'type'
  | 'volume'
  | 'open_time'
  | 'close_time'
  | 'duration'
  | 'open_price'
  | 'close_price'
  | 'sl'
  | 'tp'
  | 'pips'
  | 'swap'
  | 'commission'
  | 'mae'
  | 'mfe'
  | 'ticket'
  | 'net_profit'
  | 'r_multiple'
  | 'comment'
  | 'exit_tag'
  | 'process_score'
  | 'exit_score'
  | 'capture_ratio'
  | 'left_on_table'
  | 'journal';

interface HistoryColumnDef {
  key: HistoryColumnKey;
  label: string;
  defaultVisible: boolean;
}

const HISTORY_COLUMNS: HistoryColumnDef[] = [
  { key: 'symbol', label: 'Symbol', defaultVisible: true },
  { key: 'type', label: 'Type', defaultVisible: true },
  { key: 'volume', label: 'Lots', defaultVisible: true },
  { key: 'open_time', label: 'Open Time', defaultVisible: true },
  { key: 'close_time', label: 'Close Time', defaultVisible: false },
  { key: 'duration', label: 'Dur.', defaultVisible: true },
  { key: 'open_price', label: 'Open', defaultVisible: false },
  { key: 'close_price', label: 'Close', defaultVisible: false },
  { key: 'sl', label: 'SL', defaultVisible: false },
  { key: 'tp', label: 'TP', defaultVisible: false },
  { key: 'pips', label: 'Pips', defaultVisible: false },
  { key: 'swap', label: 'Swap', defaultVisible: false },
  { key: 'commission', label: 'Comm.', defaultVisible: false },
  { key: 'mae', label: 'MAE', defaultVisible: false },
  { key: 'mfe', label: 'MFE', defaultVisible: false },
  { key: 'ticket', label: 'Ticket', defaultVisible: false },
  { key: 'net_profit', label: 'Net Profit', defaultVisible: true },
  { key: 'r_multiple', label: 'R-Multiple', defaultVisible: true },
  { key: 'comment', label: 'Comment', defaultVisible: true },
  { key: 'exit_tag', label: 'Exit', defaultVisible: true },
  { key: 'process_score', label: 'Process', defaultVisible: true },
  { key: 'exit_score', label: 'Exit Score', defaultVisible: true },
  { key: 'capture_ratio', label: 'Capture %', defaultVisible: false },
  { key: 'left_on_table', label: 'Left (R)', defaultVisible: false },
  { key: 'journal', label: 'Journal', defaultVisible: true },
];

type ProcessFilterValue = 'all' | 'clean_process' | 'violation' | 'clean_exit' | 'exit_leak' | 'unscored';

function hasEmptyNote(t: TradeDeal): boolean {
  return !(t.note || '').trim();
}

const HISTORY_COLUMN_KEYS = new Set<HistoryColumnKey>(HISTORY_COLUMNS.map((c) => c.key));
const DEFAULT_VISIBLE_COLUMNS: HistoryColumnKey[] = HISTORY_COLUMNS
  .filter((c) => c.defaultVisible)
  .map((c) => c.key);
const VISIBLE_COLUMNS_STORAGE_KEY = 'tradesTable.visibleColumns';
const SORT_STORAGE_KEY = 'tradesTable.sort';

type SortCol = 'time' | 'open_time' | 'duration' | 'volume' | 'profit' | 'r_multiple';
type SortDir = 'asc' | 'desc';
interface SortConfig {
  sortBy: SortCol;
  sortDir: SortDir;
}
const VALID_SORT_COLS = new Set<SortCol>(['time', 'open_time', 'duration', 'volume', 'profit', 'r_multiple']);
const DEFAULT_SORT: SortConfig = { sortBy: 'time', sortDir: 'desc' };

function isValidSortConfig(val: unknown): val is SortConfig {
  if (!val || typeof val !== 'object') return false;
  const obj = val as Record<string, unknown>;
  return (
    typeof obj.sortBy === 'string' &&
    VALID_SORT_COLS.has(obj.sortBy as SortCol) &&
    (obj.sortDir === 'asc' || obj.sortDir === 'desc')
  );
}

function isValidColumnList(val: unknown): val is HistoryColumnKey[] {
  return (
    Array.isArray(val) &&
    val.length > 0 &&
    val.every((item): item is HistoryColumnKey =>
      typeof item === 'string' && HISTORY_COLUMN_KEYS.has(item as HistoryColumnKey)
    )
  );
}

interface TradesTableProps {
  openTrades: OpenPosition[];
  closedTrades: TradeDeal[];
  cashflows?: CashflowItem[];
  mode: MetricMode;
  tradeScope?: TradeScope;
  availableTrades?: number;
  onSelectTradeScope?: (scope: TradeScope) => void;
  onNoteSaved?: () => void;
}

export const TradesTable: Component<TradesTableProps> = (props) => {
  const [activeTab, setActiveTab] = createSignal<'open' | 'history' | 'playbook' | 'cashflows'>('history');
  const [searchQuery, setSearchQuery] = createSignal('');
  const [outcomeFilter, setOutcomeFilter] = createSignal<'all' | 'winners' | 'losers' | 'unreviewed'>('all');
  const [processFilter, setProcessFilter] = createSignal<ProcessFilterValue>('all');
  const [emptyNotesOnly, setEmptyNotesOnly] = createSignal(false);
  const [tagFilter, setTagFilter] = createSignal<string>('');
  const initialSort = getStorageItem(SORT_STORAGE_KEY, DEFAULT_SORT, isValidSortConfig);
  const [sortBy, setSortBy] = createSignal<SortCol>(initialSort.sortBy);
  const [sortDir, setSortDir] = createSignal<SortDir>(initialSort.sortDir);
  const [page, setPage] = createSignal(1);
  const [editingTrade, setEditingTrade] = createSignal<TradeDeal | null>(null);
  const [noteText, setNoteText] = createSignal('');
  const [setupTag, setSetupTag] = createSignal('');
  const [exitTag, setExitTag] = createSignal('');
  const [mistakeTags, setMistakeTags] = createSignal<string[]>([]);
  const [customMistakeInput, setCustomMistakeInput] = createSignal('');
  const [customMistakeCategory, setCustomMistakeCategory] = createSignal<MistakeCategory>('entry');
  const [reviewTags, setReviewTags] = createSignal<ReviewTag[]>([]);
  const [manageTagsMode, setManageTagsMode] = createSignal(false);
  const [editingTagId, setEditingTagId] = createSignal<number | null>(null);
  const [editTagName, setEditTagName] = createSignal('');
  const [editTagCategory, setEditTagCategory] = createSignal<MistakeCategory>('entry');
  const [savingTagEdit, setSavingTagEdit] = createSignal(false);
  const [reviewCriteria, setReviewCriteria] = createSignal<ReviewCriterion[]>([]);
  const [processChecks, setProcessChecks] = createSignal<Record<number, boolean> | null>(null);
  const [exitChecks, setExitChecks] = createSignal<Record<number, boolean> | null>(null);
  const [processChecksDirty, setProcessChecksDirty] = createSignal(false);
  const [exitChecksDirty, setExitChecksDirty] = createSignal(false);
  const [potentialMfeInput, setPotentialMfeInput] = createSignal('');
  const [structuralMfeOpen, setStructuralMfeOpen] = createSignal(false);
  const [manageCriteriaMode, setManageCriteriaMode] = createSignal(false);
  const [newCriterionKind, setNewCriterionKind] = createSignal<ReviewCriterionKind>('process');
  const [newCriterionName, setNewCriterionName] = createSignal('');
  const [newCriterionDesc, setNewCriterionDesc] = createSignal('');
  const [editingCriterionId, setEditingCriterionId] = createSignal<number | null>(null);
  const [editCriterionName, setEditCriterionName] = createSignal('');
  const [editCriterionDesc, setEditCriterionDesc] = createSignal('');
  const [savingCriterion, setSavingCriterion] = createSignal(false);
  const [criteriaError, setCriteriaError] = createSignal<string | null>(null);
  const [initialSlInput, setInitialSlInput] = createSignal('');
  const [initialSlOpen, setInitialSlOpen] = createSignal(false);
  const [savingNote, setSavingNote] = createSignal(false);
  const [visibleColumns, setVisibleColumns] = createSignal<HistoryColumnKey[]>(
    getStorageItem(VISIBLE_COLUMNS_STORAGE_KEY, DEFAULT_VISIBLE_COLUMNS, isValidColumnList)
  );
  const [showColumnsMenu, setShowColumnsMenu] = createSignal(false);
  const columnsPopoverId = createUniqueId();
  const tradeDialogTitleId = createUniqueId();
  let tradeDialogRef: HTMLDialogElement | undefined;
  const pageSize = 20;

  createEffect(() => {
    if (editingTrade() && tradeDialogRef && !tradeDialogRef.open) {
      tradeDialogRef.showModal();
    }
  });

  createEffect(() => {
    if (activeTab() !== 'history') {
      setShowColumnsMenu(false);
    }
  });

  const isColVisible = (key: HistoryColumnKey) => visibleColumns().includes(key);

  const toggleColumn = (key: HistoryColumnKey) => {
    const current = visibleColumns();
    let next: HistoryColumnKey[];
    if (current.includes(key)) {
      if (current.length <= 1) return; // Keep at least one column visible
      next = current.filter((k) => k !== key);
    } else {
      const set = new Set([...current, key]);
      next = HISTORY_COLUMNS.map((c) => c.key).filter((k) => set.has(k));
    }
    setVisibleColumns(next);
    setStorageItem(VISIBLE_COLUMNS_STORAGE_KEY, next);
  };

  const resetColumns = () => {
    setVisibleColumns(DEFAULT_VISIBLE_COLUMNS);
    setStorageItem(VISIBLE_COLUMNS_STORAGE_KEY, DEFAULT_VISIBLE_COLUMNS);
  };

  const fetchReviewTags = async () => {
    try {
      const data = await getTags();
      setReviewTags(data.tags || []);
    } catch (e) {
      console.error('Failed to load review tags:', e);
    }
  };

  const fetchReviewCriteria = async () => {
    try {
      const data = await getCriteria();
      setReviewCriteria(data.criteria || []);
    } catch (e) {
      console.error('Failed to load review criteria:', e);
    }
  };

  onMount(() => {
    if (props.openTrades.length > 0) {
      setActiveTab('open');
    }
    fetchReviewTags();
    fetchReviewCriteria();
  });

  const processCriteria = createMemo(() =>
    reviewCriteria().filter((c) => c.kind === 'process' && c.is_active)
  );

  const exitCriteria = createMemo(() =>
    reviewCriteria().filter((c) => c.kind === 'exit' && c.is_active)
  );

  const setupLibraryTags = createMemo(() =>
    reviewTags()
      .filter((t) => t.kind === 'setup')
      .sort((a, b) => a.name.localeCompare(b.name))
  );

  const exitLibraryTags = createMemo(() =>
    reviewTags().filter((t) => t.kind === 'exit')
  );

  const entryMistakeTags = createMemo(() =>
    reviewTags().filter((t) => t.kind === 'mistake' && t.category !== 'exit_mgmt')
  );

  const exitMistakeTags = createMemo(() =>
    reviewTags().filter((t) => t.kind === 'mistake' && t.category === 'exit_mgmt')
  );

  const findLibraryTag = (kind: ReviewTagKind, name: string): ReviewTag | undefined => {
    const key = name.trim().toLowerCase();
    return reviewTags().find((t) => t.kind === kind && t.name.toLowerCase() === key);
  };

  const toggleMistakeTag = (tag: string) => {
    const key = tag.trim().toLowerCase();
    if (!key) return;
    setMistakeTags((prev) => {
      const exists = prev.some((t) => t.toLowerCase() === key);
      return exists ? prev.filter((t) => t.toLowerCase() !== key) : [...prev, tag.trim()];
    });
  };

  const addCustomMistakeTag = async () => {
    const raw = customMistakeInput().trim();
    if (!raw) return;
    const cat = customMistakeCategory();
    for (const part of parseTagList(raw)) {
      const key = part.toLowerCase();
      setMistakeTags((prev) => (prev.some((t) => t.toLowerCase() === key) ? prev : [...prev, part]));
      try {
        await createTag({ kind: 'mistake', name: part, category: cat });
      } catch (e) {
        console.error('Failed to create custom mistake tag:', e);
      }
    }
    setCustomMistakeInput('');
    await fetchReviewTags();
  };

  const startEditingTag = (tag: ReviewTag) => {
    setEditingTagId(tag.id);
    setEditTagName(tag.name);
    setEditTagCategory(tag.category === 'exit_mgmt' ? 'exit_mgmt' : 'entry');
  };

  const cancelEditingTag = () => {
    setEditingTagId(null);
    setEditTagName('');
  };

  const saveTagEdit = async (tag: ReviewTag) => {
    const nextName = editTagName().trim();
    if (!nextName) return;
    setSavingTagEdit(true);
    try {
      const data = await updateTag(tag.id, {
        name: nextName,
        category: tag.kind === 'mistake' ? editTagCategory() : undefined,
      });
      const updatedName: string = data.tag?.name || nextName;
      const oldLower = tag.name.toLowerCase();
      // Sync currently open journal modal state if applicable
      if (tag.kind === 'setup' && setupTag().trim().toLowerCase() === oldLower) {
        setSetupTag(updatedName);
      } else if (tag.kind === 'exit' && exitTag().trim().toLowerCase() === oldLower) {
        setExitTag(updatedName);
      } else if (tag.kind === 'mistake') {
        setMistakeTags((prev) => {
          const seen = new Set<string>();
          const next: string[] = [];
          for (const m of prev) {
            const val = m.toLowerCase() === oldLower ? updatedName : m;
            if (!seen.has(val.toLowerCase())) {
              seen.add(val.toLowerCase());
              next.push(val);
            }
          }
          return next;
        });
      }
      if (tagFilter().trim().toLowerCase() === oldLower) {
        setTagFilter(updatedName);
      }
      setEditingTagId(null);
      await fetchReviewTags();
      props.onNoteSaved?.();
    } catch (e) {
      console.error('Failed to update tag:', e);
    } finally {
      setSavingTagEdit(false);
    }
  };

  const deleteTag = async (tag: ReviewTag) => {
    const msg =
      tag.usage_count > 0
        ? `Delete tag "${tag.name}"? This will also remove it from ${tag.usage_count} trade(s).`
        : `Delete unused tag "${tag.name}"?`;
    if (!window.confirm(msg)) return;
    try {
      await deleteTagApi(tag.id);
      const oldLower = tag.name.toLowerCase();
      if (tag.kind === 'setup' && setupTag().trim().toLowerCase() === oldLower) {
        setSetupTag('');
      } else if (tag.kind === 'exit' && exitTag().trim().toLowerCase() === oldLower) {
        setExitTag('');
      } else if (tag.kind === 'mistake') {
        setMistakeTags((prev) => prev.filter((m) => m.toLowerCase() !== oldLower));
      }
      if (tagFilter().trim().toLowerCase() === oldLower) {
        setTagFilter('');
      }
      if (editingTagId() === tag.id) {
        setEditingTagId(null);
      }
      await fetchReviewTags();
      props.onNoteSaved?.();
    } catch (e) {
      console.error('Failed to delete tag:', e);
    }
  };

  const toggleCriterionCheck = (kind: ReviewCriterionKind, criterionId: number) => {
    const activeList = kind === 'process' ? processCriteria() : exitCriteria();
    const getter = kind === 'process' ? processChecks : exitChecks;
    const setter = kind === 'process' ? setProcessChecks : setExitChecks;
    const setDirty = kind === 'process' ? setProcessChecksDirty : setExitChecksDirty;
    const current = getter();
    setDirty(true);
    const next: Record<number, boolean> = {};
    for (const c of activeList) {
      const base = current ? Boolean(current[c.id]) : false;
      next[c.id] = c.id === criterionId ? !base : base;
    }
    setter(next);
  };

  const markZeroChecks = (kind: ReviewCriterionKind) => {
    const activeList = kind === 'process' ? processCriteria() : exitCriteria();
    const setter = kind === 'process' ? setProcessChecks : setExitChecks;
    const setDirty = kind === 'process' ? setProcessChecksDirty : setExitChecksDirty;
    setDirty(true);
    const zero: Record<number, boolean> = {};
    for (const c of activeList) {
      zero[c.id] = false;
    }
    setter(zero);
  };

  const addCriterion = async () => {
    const name = newCriterionName().trim();
    if (!name) return;
    setSavingCriterion(true);
    setCriteriaError(null);
    try {
      const res = await createCriterion({
        kind: newCriterionKind(),
        name,
        description: newCriterionDesc().trim(),
      });
      const created = res.criterion;
      if (created.kind === 'process' && processChecksDirty() && processChecks() !== null) {
        setProcessChecks((prev) => ({ ...(prev || {}), [created.id]: false }));
      } else if (created.kind === 'exit' && exitChecksDirty() && exitChecks() !== null) {
        setExitChecks((prev) => ({ ...(prev || {}), [created.id]: false }));
      }
      setNewCriterionName('');
      setNewCriterionDesc('');
      await fetchReviewCriteria();
    } catch (e) {
      const msg = e instanceof Error ? e.message : 'Failed to create criterion';
      setCriteriaError(msg);
      console.error('Failed to create criterion:', e);
    } finally {
      setSavingCriterion(false);
    }
  };

  const startEditingCriterion = (c: ReviewCriterion) => {
    setCriteriaError(null);
    setEditingCriterionId(c.id);
    setEditCriterionName(c.name);
    setEditCriterionDesc(c.description);
  };

  const saveCriterionEdit = async (c: ReviewCriterion) => {
    const name = editCriterionName().trim();
    if (!name) return;
    setSavingCriterion(true);
    setCriteriaError(null);
    try {
      await updateCriterion(c.id, {
        name,
        description: editCriterionDesc().trim(),
      });
      setEditingCriterionId(null);
      await fetchReviewCriteria();
    } catch (e) {
      const msg = e instanceof Error ? e.message : 'Failed to update criterion';
      setCriteriaError(msg);
      console.error('Failed to update criterion:', e);
    } finally {
      setSavingCriterion(false);
    }
  };

  const archiveCriterion = async (c: ReviewCriterion) => {
    if (!window.confirm(`Archive checklist item "${c.name}"? Past trade scores remain preserved.`)) return;
    setCriteriaError(null);
    try {
      await deleteCriterionApi(c.id);
      if (c.kind === 'process' && processChecksDirty()) {
        setProcessChecks((prev) => {
          if (!prev) return null;
          const next = { ...prev };
          delete next[c.id];
          return Object.keys(next).length > 0 ? next : null;
        });
      } else if (c.kind === 'exit' && exitChecksDirty()) {
        setExitChecks((prev) => {
          if (!prev) return null;
          const next = { ...prev };
          delete next[c.id];
          return Object.keys(next).length > 0 ? next : null;
        });
      }
      if (editingCriterionId() === c.id) {
        setEditingCriterionId(null);
      }
      await fetchReviewCriteria();
    } catch (e) {
      const msg = e instanceof Error ? e.message : 'Failed to archive criterion';
      setCriteriaError(msg);
      console.error('Failed to archive criterion:', e);
    }
  };

  const openNoteEditor = (t: TradeDeal) => {
    setEditingTrade(t);
    setNoteText(t.note || '');
    setSetupTag(t.setup_tag || '');
    setExitTag(t.exit_tag || '');
    setMistakeTags(parseTagList(t.mistake_tag));
    setCustomMistakeInput('');
    setManageTagsMode(false);
    setManageCriteriaMode(false);
    setCriteriaError(null);
    setEditingCriterionId(null);
    setEditingTagId(null);
    setProcessChecksDirty(false);
    setExitChecksDirty(false);

    if (t.process_score != null && t.process_max != null && t.process_max > 0) {
      const initProc: Record<number, boolean> = {};
      for (const [k, v] of Object.entries(t.process_checks || {})) {
        const num = Number(k);
        if (Number.isFinite(num)) {
          initProc[num] = Boolean(v);
        }
      }
      setProcessChecks(initProc);
    } else {
      setProcessChecks(null);
    }

    if (t.exit_score != null && t.exit_max != null && t.exit_max > 0) {
      const initExit: Record<number, boolean> = {};
      for (const [k, v] of Object.entries(t.exit_checks || {})) {
        const num = Number(k);
        if (Number.isFinite(num)) {
          initExit[num] = Boolean(v);
        }
      }
      setExitChecks(initExit);
    } else {
      setExitChecks(null);
    }

    const hasManualMfe = t.potential_mfe_r != null && t.potential_mfe_r > 0;
    setPotentialMfeInput(hasManualMfe ? String(t.potential_mfe_r) : '');
    setStructuralMfeOpen(hasManualMfe);
    const hasManualSl = t.initial_sl != null && t.initial_sl > 0;
    setInitialSlInput(hasManualSl ? String(t.initial_sl) : '');
    setInitialSlOpen(hasManualSl);
  };

  const potentialMfeValidation = createMemo(() => {
    const raw = potentialMfeInput().trim();
    if (!raw) return { value: null as number | null, error: null as string | null };
    const parsed = Number(raw);
    if (!Number.isFinite(parsed) || parsed <= 0) {
      return { value: null, error: 'Enter a positive R value.' };
    }
    return { value: Math.round(parsed * 100) / 100, error: null };
  });

  const liveCapturePreview = createMemo(() => {
    const t = editingTrade();
    if (!t) return null;
    const pot = potentialMfeValidation().value;
    return computeCapturePreview(
      t.r_multiple || 0,
      t.mfe_r || 0,
      t.post_exit_mfe_r || 0,
      pot
    );
  });

  const processScoreSummary = createMemo(() => {
    const t = editingTrade();
    const checks = processChecks();
    const list = processCriteria();
    if (
      !processChecksDirty() &&
      t &&
      t.process_score != null &&
      t.process_max != null &&
      t.process_max > 0
    ) {
      return {
        scored: true,
        score: t.process_score,
        max: t.process_max,
        isClean: t.process_score * 5 >= t.process_max * 4,
      };
    }
    if (checks === null || list.length === 0) {
      return { scored: false, score: 0, max: list.length, isClean: false };
    }
    const score = list.reduce((acc, c) => acc + (checks[c.id] ? 1 : 0), 0);
    const max = list.length;
    return { scored: true, score, max, isClean: score * 5 >= max * 4 };
  });

  const exitScoreSummary = createMemo(() => {
    const t = editingTrade();
    const checks = exitChecks();
    const list = exitCriteria();
    if (
      !exitChecksDirty() &&
      t &&
      t.exit_score != null &&
      t.exit_max != null &&
      t.exit_max > 0
    ) {
      return {
        scored: true,
        score: t.exit_score,
        max: t.exit_max,
        isClean: t.exit_score >= t.exit_max,
      };
    }
    if (checks === null || list.length === 0) {
      return { scored: false, score: 0, max: list.length, isClean: false };
    }
    const score = list.reduce((acc, c) => acc + (checks[c.id] ? 1 : 0), 0);
    const max = list.length;
    return { scored: true, score, max, isClean: score >= max };
  });

  const initialSlValidation = createMemo(() => {
    const t = editingTrade();
    const raw = initialSlInput().trim();
    if (!t || !raw) {
      return { value: null as number | null, error: null as string | null };
    }
    const parsed = Number(raw);
    if (!Number.isFinite(parsed) || parsed <= 0) {
      return { value: null, error: 'Enter a valid positive price.' };
    }
    const entry = t.open_price || t.price;
    if (entry > 0) {
      if (t.type === 0 && parsed >= entry - 1e-5) {
        return { value: null, error: `Initial SL must be below entry (${entry}) for BUY.` };
      }
      if (t.type === 1 && parsed <= entry + 1e-5) {
        return { value: null, error: `Initial SL must be above entry (${entry}) for SELL.` };
      }
    }
    return { value: parsed, error: null };
  });

  const initialSlPreview = createMemo(() => {
    const t = editingTrade();
    const { value, error } = initialSlValidation();
    if (!t || error || value === null) return null;
    const entry = t.open_price || t.price;
    if (entry <= 0) return null;
    const newDiff = Math.abs(entry - value);
    if (newDiff <= 1e-6) return null;

    let valPerPoint = 0;
    if (t.sl_diff_pts && t.sl_diff_pts > 1e-6 && t.risk_r > 0) {
      valPerPoint = t.risk_r / t.sl_diff_pts;
    } else {
      const closeDiff = Math.abs(t.price - entry);
      const net = getNetProfit(t);
      if (closeDiff > 1e-6 && Math.abs(net) > 1e-4) {
        valPerPoint = Math.abs(net) / closeDiff;
      }
    }
    if (valPerPoint <= 0) return null;
    const est1r = Math.max(0.01, newDiff * valPerPoint);
    const estR = getNetProfit(t) / est1r;
    return { est1r, estR, pts: newDiff };
  });

  const saveNote = async () => {
    const t = editingTrade();
    if (!t) return;
    const { value: parsedInitialSl, error: slError } = initialSlValidation();
    if (slError) return;
    const { value: parsedPotentialMfe, error: mfeError } = potentialMfeValidation();
    if (mfeError) return;
    setSavingNote(true);
    try {
      await saveTradeNote({
        ticket: t.ticket,
        account_id: t.account_id,
        note: noteText(),
        setup_tag: setupTag(),
        exit_tag: exitTag().trim(),
        mistake_tag: mistakeTags().join(', '),
        entry_grade: t.entry_grade || '',
        execution_grade: t.execution_grade || '',
        management_grade: t.management_grade || '',
        initial_sl: parsedInitialSl,
        ...(processChecksDirty() ? { process_checks: processChecks() } : {}),
        ...(exitChecksDirty() ? { exit_checks: exitChecks() } : {}),
        potential_mfe_r: parsedPotentialMfe,
      });
      setEditingTrade(null);
      await fetchReviewTags();
      props.onNoteSaved?.();
    } catch (e) {
      console.error('Failed to save note:', e);
    } finally {
      setSavingNote(false);
    }
  };

  const getNetProfit = (t: TradeDeal) =>
    t.net_profit !== undefined ? t.net_profit : (t.profit + (t.swap || 0) + (t.commission || 0));

  const toggleSort = (col: SortCol) => {
    const nextDir: SortDir = sortBy() === col ? (sortDir() === 'desc' ? 'asc' : 'desc') : 'desc';
    setSortBy(col);
    setSortDir(nextDir);
    setStorageItem<SortConfig>(SORT_STORAGE_KEY, { sortBy: col, sortDir: nextDir });
    setPage(1);
  };

  const emptyNotesCount = createMemo(() =>
    props.closedTrades.filter(hasEmptyNote).length
  );

  const filteredClosed = () => {
    const q = searchQuery().trim().toUpperCase();
    const outcome = outcomeFilter();
    const onlyEmptyNotes = emptyNotesOnly();
    const tag = tagFilter().trim().toLowerCase();

    const list = props.closedTrades.filter((t) => {
      if (q) {
        const hit =
          t.symbol.toUpperCase().includes(q) ||
          String(t.ticket).includes(q) ||
          (t.comment || '').toUpperCase().includes(q) ||
          (t.setup_tag || '').toUpperCase().includes(q) ||
          (t.exit_tag || '').toUpperCase().includes(q) ||
          (t.mistake_tag || '').toUpperCase().includes(q);
        if (!hit) return false;
      }
      const net = getNetProfit(t);
      if (outcome === 'winners' && net <= 0) return false;
      if (outcome === 'losers' && net >= 0) return false;
      if (outcome === 'unreviewed' && isTradeReviewed(t)) return false;
      if (onlyEmptyNotes && !hasEmptyNote(t)) return false;
      const pFilter = processFilter();
      if (pFilter === 'clean_process' && classifyTradeProcess(t) !== 'clean') return false;
      if (pFilter === 'violation' && classifyTradeProcess(t) !== 'violation') return false;
      if (pFilter === 'clean_exit' && classifyTradeExit(t) !== 'clean_exit') return false;
      if (pFilter === 'exit_leak' && classifyTradeExit(t) !== 'exit_leak') return false;
      if (pFilter === 'unscored' && classifyTradeProcess(t) !== 'unscored') return false;
      if (tag) {
        const sTag = (t.setup_tag || '').trim().toLowerCase();
        const eTag = (t.exit_tag || '').trim().toLowerCase();
        const mTags = parseTagList(t.mistake_tag).map((m) => m.toLowerCase());
        if (sTag !== tag && eTag !== tag && !mTags.includes(tag)) return false;
      }
      return true;
    });

    const col = sortBy();
    const dir = sortDir() === 'asc' ? 1 : -1;
    return list.toSorted((a, b) => {
      let va = 0;
      let vb = 0;
      if (col === 'time') { va = a.time; vb = b.time; }
      else if (col === 'open_time') {
        va = a.open_time || a.time || 0;
        vb = b.open_time || b.time || 0;
        if (va === vb) return ((a.time || 0) - (b.time || 0)) * dir;
      } else if (col === 'duration') {
        va = (a.time || 0) - (a.open_time || a.time || 0);
        vb = (b.time || 0) - (b.open_time || b.time || 0);
      } else if (col === 'volume') { va = a.volume; vb = b.volume; }
      else if (col === 'profit') { va = getNetProfit(a); vb = getNetProfit(b); }
      else if (col === 'r_multiple') { va = a.r_multiple; vb = b.r_multiple; }
      return (va - vb) * dir;
    });
  };

  const tagAnalytics = createMemo(() => {
    type TagRow = { tag: string; kind: 'setup' | 'mistake' | 'exit'; trades: number; won: number; totalR: number; totalProfit: number };
    const map = new Map<string, TagRow>();
    const bump = (kind: TagRow['kind'], label: string, net: number, rMult: number) => {
      const key = `${kind}:${label.toLowerCase()}`;
      const cur = map.get(key) || { tag: label, kind, trades: 0, won: 0, totalR: 0, totalProfit: 0 };
      cur.trades += 1;
      if (net > 0) cur.won += 1;
      cur.totalR += rMult;
      cur.totalProfit += net;
      map.set(key, cur);
    };
    for (const t of props.closedTrades) {
      const net = getNetProfit(t);
      const rMult = t.r_multiple || 0;
      const sTag = (t.setup_tag || '').trim();
      const eTag = (t.exit_tag || '').trim();
      if (sTag) bump('setup', sTag, net, rMult);
      if (eTag) bump('exit', eTag, net, rMult);
      for (const mTag of parseTagList(t.mistake_tag)) {
        if (mTag.toLowerCase() === 'none') continue;
        bump('mistake', mTag, net, rMult);
      }
    }
    const all = Array.from(map.values()).sort((a, b) => b.trades - a.trades);
    return {
      setups: all.filter(x => x.kind === 'setup'),
      exits: all.filter(x => x.kind === 'exit'),
      mistakes: all.filter(x => x.kind === 'mistake'),
    };
  });

  const processExitAnalytics = createMemo(() => {
    type BucketRow = {
      key: ProcessFilterValue;
      label: string;
      badge: string;
      badgeClass: string;
      trades: number;
      won: number;
      totalR: number;
      totalProfit: number;
      leftOnTableR: number;
    };

    const procBuckets: Record<'clean_process' | 'violation' | 'unscored', BucketRow> = {
      clean_process: {
        key: 'clean_process',
        label: 'Clean Process (≥80%)',
        badge: 'Clean',
        badgeClass: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30',
        trades: 0,
        won: 0,
        totalR: 0,
        totalProfit: 0,
        leftOnTableR: 0,
      },
      violation: {
        key: 'violation',
        label: 'Process Violation (<80%)',
        badge: 'Violation',
        badgeClass: 'bg-rose-500/15 text-rose-400 border-rose-500/30',
        trades: 0,
        won: 0,
        totalR: 0,
        totalProfit: 0,
        leftOnTableR: 0,
      },
      unscored: {
        key: 'unscored',
        label: 'Unscored',
        badge: 'Unscored',
        badgeClass: 'bg-slate-800/70 text-slate-300 border-slate-700',
        trades: 0,
        won: 0,
        totalR: 0,
        totalProfit: 0,
        leftOnTableR: 0,
      },
    };

    const exitBuckets: Record<'clean_exit' | 'exit_leak', BucketRow> = {
      clean_exit: {
        key: 'clean_exit',
        label: 'Clean Exit (100%)',
        badge: 'Clean Exit',
        badgeClass: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30',
        trades: 0,
        won: 0,
        totalR: 0,
        totalProfit: 0,
        leftOnTableR: 0,
      },
      exit_leak: {
        key: 'exit_leak',
        label: 'Exit Leak (<100%)',
        badge: 'Exit Leak',
        badgeClass: 'bg-amber-500/15 text-amber-300 border-amber-500/30',
        trades: 0,
        won: 0,
        totalR: 0,
        totalProfit: 0,
        leftOnTableR: 0,
      },
    };

    for (const t of props.closedTrades) {
      const net = getNetProfit(t);
      const rMult = t.r_multiple || 0;
      const leftR = t.left_on_table_r || 0;

      const pStatus = classifyTradeProcess(t);
      const pKey = pStatus === 'clean' ? 'clean_process' : pStatus === 'violation' ? 'violation' : 'unscored';
      const pRow = procBuckets[pKey];
      pRow.trades += 1;
      if (net > 0) pRow.won += 1;
      pRow.totalR += rMult;
      pRow.totalProfit += net;
      pRow.leftOnTableR += leftR;

      const eStatus = classifyTradeExit(t);
      if (eStatus === 'clean_exit' || eStatus === 'exit_leak') {
        const eRow = exitBuckets[eStatus];
        eRow.trades += 1;
        if (net > 0) eRow.won += 1;
        eRow.totalR += rMult;
        eRow.totalProfit += net;
        eRow.leftOnTableR += leftR;
      }
    }

    return {
      processRows: [procBuckets.clean_process, procBuckets.violation, procBuckets.unscored].filter(
        (r) => r.trades > 0
      ),
      exitRows: [exitBuckets.clean_exit, exitBuckets.exit_leak].filter((r) => r.trades > 0),
    };
  });

  const paginatedClosed = () => {
    const list = filteredClosed();
    const start = (page() - 1) * pageSize;
    return list.slice(start, start + pageSize);
  };

  const totalPages = () => Math.max(1, Math.ceil(filteredClosed().length / pageSize));

  const formatTimestamp = (ts: number) => {
    if (!ts) return '—';
    const d = new Date(ts * 1000);
    return d.toISOString().replace('T', ' ').substring(0, 19);
  };

  const formatDuration = (openTs?: number, closeTs?: number) => {
    if (!openTs || !closeTs || closeTs < openTs) return '—';
    const secs = Math.floor(closeTs - openTs);
    if (secs < 60) return `${secs}s`;
    if (secs < 3600) return `${Math.floor(secs / 60)}m ${secs % 60}s`;
    const hrs = Math.floor(secs / 3600);
    const mins = Math.floor((secs % 3600) / 60);
    if (hrs < 24) return `${hrs}h ${mins}m`;
    const days = Math.floor(hrs / 24);
    return `${days}d ${hrs % 24}h`;
  };

  const exportCsv = () => {
    const rows = filteredClosed();
    const headers = [
      'Ticket', 'OpenTimeUTC', 'CloseTimeUTC', 'Duration', 'Type', 'Symbol',
      'Lots', 'OpenPrice', 'ClosePrice', 'SL', 'TP', 'Pips', 'GrossProfit', 'Swap',
      'Commission', 'NetProfit', 'Risk1R', 'RMultiple', 'MAE_Amt', 'MFE_Amt',
      'PostExitMFE_R', 'PotentialMFE_R', 'EffectiveMFE_R', 'CaptureRatioPct', 'LeftOnTableR',
      'ProcessScore', 'ProcessMax', 'ExitScore', 'ExitMax',
      'SetupTag', 'ExitTag', 'MistakeTag', 'Note', 'Comment'
    ];
    const escape = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const lines = [
      headers.join(','),
      ...rows.map((t) => [
        t.ticket,
        formatTimestamp(t.open_time || 0),
        formatTimestamp(t.time),
        formatDuration(t.open_time, t.time),
        t.type === 0 ? 'BUY' : 'SELL',
        t.symbol,
        t.volume.toFixed(2),
        t.open_price,
        t.price,
        t.sl > 0 ? t.sl : '',
        t.tp > 0 ? t.tp : '',
        (t.pips || 0).toFixed(1),
        t.profit.toFixed(2),
        (t.swap || 0).toFixed(2),
        (t.commission || 0).toFixed(2),
        getNetProfit(t).toFixed(2),
        (t.risk_r || 0).toFixed(2),
        t.r_multiple.toFixed(2),
        (t.mae_amount || 0).toFixed(2),
        (t.mfe_amount || 0).toFixed(2),
        (t.post_exit_mfe_r ?? 0).toFixed(2),
        t.potential_mfe_r ?? '',
        (t.effective_mfe_r ?? 0).toFixed(2),
        t.capture_ratio_pct ?? '',
        (t.left_on_table_r ?? 0).toFixed(2),
        t.process_score ?? '',
        t.process_max ?? '',
        t.exit_score ?? '',
        t.exit_max ?? '',
        t.setup_tag || '',
        t.exit_tag || '',
        t.mistake_tag || '',
        t.note || '',
        t.comment || ''
      ].map(escape).join(','))
    ];
    const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `mt5_trades_${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div class="bg-slate-900/90 border border-slate-800 rounded-2xl p-4 shadow-xl backdrop-blur-sm space-y-4">
      
      {/* Tab Switcher & Search Bar */}
      <div class="flex flex-col sm:flex-row items-center justify-between gap-3 border-b border-slate-800/80 pb-3">
        <div class="flex items-center gap-2 bg-slate-950 p-1 rounded-xl border border-slate-800">
          <button
            class={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-all flex items-center gap-1.5 ${
              activeTab() === 'open'
                ? 'bg-blue-600 text-white shadow-md'
                : 'text-slate-400 hover:text-white'
            }`}
            onClick={() => setActiveTab('open')}
          >
            <span>Open Positions</span>
            <span class="px-1.5 py-0.2 rounded-full text-[10px] bg-blue-950 text-blue-200 border border-blue-400/30">
              {props.openTrades.length}
            </span>
          </button>

          <button
            class={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-all flex items-center gap-1.5 ${
              activeTab() === 'history'
                ? 'bg-blue-600 text-white shadow-md'
                : 'text-slate-400 hover:text-white'
            }`}
            onClick={() => setActiveTab('history')}
          >
            <span>Closed History</span>
            <span class="px-1.5 py-0.2 rounded-full text-[10px] bg-slate-800 text-slate-300">
              {props.closedTrades.length}
            </span>
          </button>

          <button
            class={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-all flex items-center gap-1.5 ${
              activeTab() === 'playbook'
                ? 'bg-blue-600 text-white shadow-md'
                : 'text-slate-400 hover:text-white'
            }`}
            onClick={() => setActiveTab('playbook')}
          >
            <Tag size={12} />
            <span>Playbook & Mistakes</span>
            <span class="px-1.5 py-0.2 rounded-full text-[10px] bg-slate-800 text-slate-300">
              {tagAnalytics().setups.length + tagAnalytics().mistakes.length}
            </span>
          </button>

          <button
            class={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-all flex items-center gap-1.5 ${
              activeTab() === 'cashflows'
                ? 'bg-blue-600 text-white shadow-md'
                : 'text-slate-400 hover:text-white'
            }`}
            onClick={() => setActiveTab('cashflows')}
          >
            <span>Cashflows</span>
            <span class="px-1.5 py-0.2 rounded-full text-[10px] bg-slate-800 text-slate-300">
              {props.cashflows?.length || 0}
            </span>
          </button>
        </div>

        {/* Right Controls: Scope Toggle + Search Input */}
        <div class="flex flex-wrap items-center gap-2.5 w-full sm:w-auto justify-between sm:justify-end">
          <Show when={props.onSelectTradeScope && (activeTab() === 'history' || activeTab() === 'playbook')}>
            <div class="flex items-center bg-slate-950 p-1 rounded-xl border border-slate-800 text-xs shadow-inner">
              <button
                class={`px-2.5 py-1 rounded-lg font-semibold transition-all ${
                  props.tradeScope === 'all'
                    ? 'bg-blue-600 text-white shadow-sm'
                    : 'text-slate-400 hover:text-white'
                }`}
                onClick={() => props.onSelectTradeScope?.('all')}
                title="Analyze all historical trades"
              >
                All ({props.availableTrades || props.closedTrades.length})
              </button>
              <button
                class={`px-2.5 py-1 rounded-lg font-semibold transition-all flex items-center gap-1.5 ${
                  props.tradeScope === 'last100'
                    ? 'bg-purple-600 text-white shadow-sm'
                    : 'text-purple-300 hover:text-white'
                }`}
                onClick={() => props.onSelectTradeScope?.('last100')}
                title="Isolate performance strictly to the last 100 trades"
              >
                <History size={12} />
                <span>Last 100</span>
              </button>
            </div>
          </Show>

          {/* Filter input */}
          <div class="relative w-full sm:w-56">
            <Search size={14} class="absolute left-3 top-2.5 text-slate-500" />
            <input
              id="trades-search"
              name="trades_search"
              type="text"
              placeholder="Search symbol, ticket, tag..."
              value={searchQuery()}
              onInput={(e) => {
                setSearchQuery(e.currentTarget.value);
                setPage(1);
              }}
              class="w-full bg-slate-950 border border-slate-800 rounded-xl pl-8 pr-3 py-1.5 text-xs text-slate-200 focus:outline-none focus:border-blue-500 transition-colors"
            />
          </div>

          <Show when={activeTab() === 'history'}>
            <div>
              <button
                type="button"
                {...({ popovertarget: columnsPopoverId } as Record<string, string>)}
                class={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-medium border transition-colors ${
                  showColumnsMenu()
                    ? 'bg-blue-600/20 text-blue-300 border-blue-500/40'
                    : 'bg-slate-800 hover:bg-slate-700 text-slate-200 border-slate-700'
                }`}
                title="Configure visible Closed History columns"
              >
                <SlidersHorizontal size={13} class="text-blue-400" />
                <span>Columns</span>
                <span class="px-1.5 py-0.2 rounded-full text-[10px] bg-slate-900 text-slate-300 font-mono">
                  {visibleColumns().length}/{HISTORY_COLUMNS.length}
                </span>
              </button>

              <div
                id={columnsPopoverId}
                popover="auto"
                onToggle={(e) => setShowColumnsMenu(e.newState === 'open')}
                class="columns-popover w-56 bg-slate-900 border border-slate-700 rounded-xl shadow-2xl p-2.5 text-slate-200"
              >
                <div class="flex items-center justify-between pb-2 mb-2 border-b border-slate-800">
                  <span class="text-[11px] font-bold uppercase tracking-wider text-slate-300">
                    Columns
                  </span>
                  <button
                    type="button"
                    onClick={resetColumns}
                    class="inline-flex items-center gap-1 text-[11px] text-blue-400 hover:text-blue-300 font-medium"
                    title="Restore default visible columns"
                  >
                    <RotateCcw size={11} />
                    <span>Reset to Default</span>
                  </button>
                </div>
                <div class="max-h-64 overflow-y-auto space-y-1 pr-1">
                  <For each={HISTORY_COLUMNS}>
                    {(col) => {
                      const checked = () => isColVisible(col.key);
                      const isLastVisible = () => checked() && visibleColumns().length <= 1;
                      return (
                        <label
                          class={`flex items-center justify-between px-2 py-1 rounded-lg text-xs cursor-pointer transition-colors ${
                            isLastVisible()
                              ? 'opacity-60 cursor-not-allowed'
                              : 'hover:bg-slate-800/80 text-slate-200'
                          }`}
                        >
                          <span>{col.label}</span>
                          <input
                            type="checkbox"
                            checked={checked()}
                            disabled={isLastVisible()}
                            onChange={() => toggleColumn(col.key)}
                            class="accent-blue-500 rounded cursor-pointer"
                          />
                        </label>
                      );
                    }}
                  </For>
                </div>
              </div>
            </div>

            <button
              onClick={exportCsv}
              class="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-medium border border-slate-700 transition-colors"
              title="Export filtered closed trades to CSV"
            >
              <Download size={13} class="text-blue-400" />
              <span>CSV</span>
            </button>
          </Show>
        </div>
      </div>

      {/* Tables */}
      <div class="overflow-x-auto">
        <Show when={activeTab() === 'history'}>
          <div class="space-y-2.5">
            {/* Quick Outcome & Tag Filter Pills */}
            <div class="flex flex-wrap items-center gap-1.5 text-[11px]">
              <For each={['all', 'winners', 'losers', 'unreviewed'] as const}>
                {(o) => (
                  <button
                    onClick={() => { setOutcomeFilter(o); setPage(1); }}
                    class={`px-2.5 py-1 rounded-lg font-medium border transition-colors capitalize ${
                      outcomeFilter() === o
                        ? 'bg-blue-600/20 text-blue-300 border-blue-500/40'
                        : 'bg-slate-950 text-slate-400 border-slate-800 hover:text-white'
                    }`}
                  >
                    {o}
                  </button>
                )}
              </For>
              <span class="mx-1 text-slate-700">|</span>
              <span class="text-slate-500 font-medium mr-0.5">Process:</span>
              <For each={[
                { value: 'all' as ProcessFilterValue, label: 'All', activeClass: 'bg-blue-600/20 text-blue-300 border-blue-500/40' },
                { value: 'clean_process' as ProcessFilterValue, label: 'Clean Process', activeClass: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30' },
                { value: 'violation' as ProcessFilterValue, label: 'Violation', activeClass: 'bg-rose-500/15 text-rose-400 border-rose-500/30' },
                { value: 'clean_exit' as ProcessFilterValue, label: 'Clean Exit', activeClass: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30' },
                { value: 'exit_leak' as ProcessFilterValue, label: 'Exit Leak', activeClass: 'bg-amber-500/15 text-amber-300 border-amber-500/30' },
                { value: 'unscored' as ProcessFilterValue, label: 'Unscored', activeClass: 'bg-slate-800 text-slate-200 border-slate-600' },
              ]}>
                {(item) => (
                  <button
                    type="button"
                    onClick={() => { setProcessFilter(item.value); setPage(1); }}
                    class={`px-2 py-1 rounded-lg font-medium border transition-colors ${
                      processFilter() === item.value
                        ? item.activeClass
                        : 'bg-slate-950 text-slate-400 border-slate-800 hover:text-white'
                    }`}
                  >
                    {item.label}
                  </button>
                )}
              </For>
              <span class="mx-1 text-slate-700">|</span>
              <button
                type="button"
                aria-pressed={emptyNotesOnly()}
                onClick={() => { setEmptyNotesOnly((prev) => !prev); setPage(1); }}
                class={`px-2.5 py-1 rounded-lg font-medium border transition-colors inline-flex items-center gap-1.5 ${
                  emptyNotesOnly()
                    ? 'bg-amber-500/20 text-amber-300 border-amber-500/40'
                    : 'bg-slate-950 text-slate-400 border-slate-800 hover:text-white'
                }`}
                title="Show only trades with an empty journal note"
              >
                <span>No Note</span>
                <span
                  class={`px-1.5 py-0.2 rounded-full text-[10px] font-mono ${
                    emptyNotesOnly()
                      ? 'bg-amber-950/80 text-amber-200 border border-amber-400/30'
                      : 'bg-slate-800 text-slate-300'
                  }`}
                >
                  {emptyNotesCount()}
                </span>
              </button>
              <Show when={tagFilter()}>
                <button
                  onClick={() => { setTagFilter(''); setPage(1); }}
                  class="px-2.5 py-1 rounded-lg bg-amber-500/15 text-amber-300 border border-amber-500/30 font-medium flex items-center gap-1"
                >
                  <span>Tag: {tagFilter()}</span>
                  <X size={11} />
                </button>
              </Show>
            </div>

            <table class="w-full text-left text-xs">
              <thead>
                <tr class="text-[11px] text-slate-400 border-b border-slate-800">
                  <Show when={isColVisible('symbol')}><th class="py-2.5 px-2">Symbol</th></Show>
                  <Show when={isColVisible('type')}><th class="py-2.5 px-2">Type</th></Show>
                  <Show when={isColVisible('volume')}>
                    <th class="py-2.5 px-2">
                      <button onClick={() => toggleSort('volume')} class="inline-flex items-center gap-1 hover:text-white">
                        <span>Lots</span><ArrowUpDown size={11} class={sortBy() === 'volume' ? 'text-blue-400' : 'opacity-50'} />
                      </button>
                    </th>
                  </Show>
                  <Show when={isColVisible('open_time')}>
                    <th class="py-2.5 px-2">
                      <button onClick={() => toggleSort('open_time')} class="inline-flex items-center gap-1 hover:text-white">
                        <span>Open Time</span><ArrowUpDown size={11} class={sortBy() === 'open_time' ? 'text-blue-400' : 'opacity-50'} />
                      </button>
                    </th>
                  </Show>
                  <Show when={isColVisible('close_time')}>
                    <th class="py-2.5 px-2">
                      <button onClick={() => toggleSort('time')} class="inline-flex items-center gap-1 hover:text-white">
                        <span>Close Time</span><ArrowUpDown size={11} class={sortBy() === 'time' ? 'text-blue-400' : 'opacity-50'} />
                      </button>
                    </th>
                  </Show>
                  <Show when={isColVisible('duration')}>
                    <th class="py-2.5 px-2">
                      <button onClick={() => toggleSort('duration')} class="inline-flex items-center gap-1 hover:text-white">
                        <span>Dur.</span><ArrowUpDown size={11} class={sortBy() === 'duration' ? 'text-blue-400' : 'opacity-50'} />
                      </button>
                    </th>
                  </Show>
                  <Show when={isColVisible('open_price')}><th class="py-2.5 px-2">Open</th></Show>
                  <Show when={isColVisible('close_price')}><th class="py-2.5 px-2">Close</th></Show>
                  <Show when={isColVisible('sl')}><th class="py-2.5 px-2">SL</th></Show>
                  <Show when={isColVisible('tp')}><th class="py-2.5 px-2">TP</th></Show>
                  <Show when={isColVisible('pips')}><th class="py-2.5 px-2">Pips</th></Show>
                  <Show when={isColVisible('swap')}><th class="py-2.5 px-2">Swap</th></Show>
                  <Show when={isColVisible('commission')}><th class="py-2.5 px-2">Comm.</th></Show>
                  <Show when={isColVisible('mae')}><th class="py-2.5 px-2">MAE</th></Show>
                  <Show when={isColVisible('mfe')}><th class="py-2.5 px-2">MFE</th></Show>
                  <Show when={isColVisible('ticket')}><th class="py-2.5 px-2">Ticket</th></Show>
                  <Show when={isColVisible('net_profit')}>
                    <th class="py-2.5 px-2">
                      <button onClick={() => toggleSort('profit')} class="inline-flex items-center gap-1 hover:text-white">
                        <span>Net Profit</span><ArrowUpDown size={11} class={sortBy() === 'profit' ? 'text-blue-400' : 'opacity-50'} />
                      </button>
                    </th>
                  </Show>
                  <Show when={isColVisible('r_multiple')}>
                    <th class="py-2.5 px-2 text-right">
                      <button onClick={() => toggleSort('r_multiple')} class="inline-flex items-center gap-1 hover:text-white ml-auto">
                        <span>R-Multiple</span><ArrowUpDown size={11} class={sortBy() === 'r_multiple' ? 'text-purple-400' : 'opacity-50'} />
                      </button>
                    </th>
                  </Show>
                  <Show when={isColVisible('comment')}><th class="py-2.5 px-2">Comment</th></Show>
                  <Show when={isColVisible('exit_tag')}><th class="py-2.5 px-2">Exit</th></Show>
                  <Show when={isColVisible('process_score')}><th class="py-2.5 px-2">Process</th></Show>
                  <Show when={isColVisible('exit_score')}><th class="py-2.5 px-2">Exit Score</th></Show>
                  <Show when={isColVisible('capture_ratio')}><th class="py-2.5 px-2 text-right">Capture %</th></Show>
                  <Show when={isColVisible('left_on_table')}><th class="py-2.5 px-2 text-right">Left (R)</th></Show>
                  <Show when={isColVisible('journal')}><th class="py-2.5 px-2">Journal</th></Show>
                </tr>
              </thead>
              <tbody class="divide-y divide-slate-800/60">
                <Show
                  when={paginatedClosed().length > 0}
                  fallback={
                    <tr>
                      <td colspan={visibleColumns().length} class="py-8 text-center text-slate-500 text-xs">
                        No closed trades match your search or filters.
                      </td>
                    </tr>
                  }
                >
                <For each={paginatedClosed()}>
                  {(t) => {
                    const netVal = getNetProfit(t);
                    return (
                    <tr class="hover:bg-slate-800/30 transition-colors">
                      <Show when={isColVisible('symbol')}>
                        <td class="py-2 px-2 font-bold text-white font-mono">{t.symbol}</td>
                      </Show>
                      <Show when={isColVisible('type')}>
                        <td class="py-2 px-2 font-semibold">
                          <span class={`px-1.5 py-0.5 rounded text-[10px] ${
                            t.type === 0 ? 'bg-emerald-500/10 text-emerald-400 border border-emerald-500/20' : 'bg-rose-500/10 text-rose-400 border border-rose-500/20'
                          }`}>
                            {t.type === 0 ? 'BUY' : 'SELL'}
                          </span>
                        </td>
                      </Show>
                      <Show when={isColVisible('volume')}>
                        <td class="py-2 px-2 text-slate-300 font-mono">{t.volume.toFixed(2)}</td>
                      </Show>
                      <Show when={isColVisible('open_time')}>
                        <td class="py-2 px-2 text-slate-400 font-mono text-[11px]">{formatTimestamp(t.open_time || 0)}</td>
                      </Show>
                      <Show when={isColVisible('close_time')}>
                        <td class="py-2 px-2 text-slate-300 font-mono text-[11px]">{formatTimestamp(t.time)}</td>
                      </Show>
                      <Show when={isColVisible('duration')}>
                        <td class="py-2 px-2 text-slate-400 font-mono text-[11px]">{formatDuration(t.open_time, t.time)}</td>
                      </Show>
                      <Show when={isColVisible('open_price')}>
                        <td class="py-2 px-2 text-slate-300 font-mono">{t.open_price}</td>
                      </Show>
                      <Show when={isColVisible('close_price')}>
                        <td class="py-2 px-2 text-slate-300 font-mono">{t.price}</td>
                      </Show>
                      <Show when={isColVisible('sl')}>
                        <td class="py-2 px-2 font-mono">
                          <Show
                            when={t.initial_sl != null && t.initial_sl > 0}
                            fallback={<span class="text-slate-400">{t.sl > 0 ? t.sl : '—'}</span>}
                          >
                            <span
                              class="text-amber-300"
                              title={`Manual Initial SL: ${t.initial_sl} (MT5 Final SL: ${t.sl > 0 ? t.sl : 'None'})`}
                            >
                              {t.initial_sl}
                            </span>
                          </Show>
                        </td>
                      </Show>
                      <Show when={isColVisible('tp')}>
                        <td class="py-2 px-2 text-slate-400 font-mono">{t.tp > 0 ? t.tp : '—'}</td>
                      </Show>
                      <Show when={isColVisible('pips')}>
                        <td class="py-2 px-2 text-slate-300 font-mono">
                          {t.pips != null ? (t.pips > 0 ? `+${t.pips.toFixed(1)}` : t.pips.toFixed(1)) : '—'}
                        </td>
                      </Show>
                      <Show when={isColVisible('swap')}>
                        <td class="py-2 px-2 text-slate-400 font-mono">{(t.swap || 0).toFixed(2)}</td>
                      </Show>
                      <Show when={isColVisible('commission')}>
                        <td class="py-2 px-2 text-slate-400 font-mono">{(t.commission || 0).toFixed(2)}</td>
                      </Show>
                      <Show when={isColVisible('mae')}>
                        <td class="py-2 px-2 text-rose-400 font-mono">
                          {props.mode === 'r'
                            ? (t.mae_r != null ? `-${Math.abs(t.mae_r).toFixed(2)}R` : '—')
                            : (t.mae_amount != null ? `-$${Math.abs(t.mae_amount).toFixed(2)}` : '—')}
                        </td>
                      </Show>
                      <Show when={isColVisible('mfe')}>
                        <td class="py-2 px-2 text-emerald-400 font-mono">
                          {props.mode === 'r'
                            ? (t.mfe_r != null ? `+${Math.abs(t.mfe_r).toFixed(2)}R` : '—')
                            : (t.mfe_amount != null ? `+$${Math.abs(t.mfe_amount).toFixed(2)}` : '—')}
                        </td>
                      </Show>
                      <Show when={isColVisible('ticket')}>
                        <td class="py-2 px-2 text-slate-400 font-mono">#{t.ticket}</td>
                      </Show>
                      <Show when={isColVisible('net_profit')}>
                        <td class="py-2 px-2 font-bold">
                          <span class={netVal >= 0 ? 'text-emerald-400' : 'text-rose-400'} title={`Gross: ${t.profit.toFixed(2)}`}>
                            {netVal >= 0 ? '+$' : '-$'}{Math.abs(netVal).toFixed(2)}
                          </span>
                        </td>
                      </Show>
                      <Show when={isColVisible('r_multiple')}>
                        <td class="py-2 px-2 text-right font-bold">
                          <span
                            title={
                              t.risk_source === 'manual_sl'
                                ? `1R = $${(t.risk_r || 0.20).toFixed(2)} (Manual Initial SL: ${t.initial_sl}, ${t.sl_diff_pts || '—'} pts)`
                                : t.risk_source === 'sl'
                                  ? `1R = $${(t.risk_r || 0.20).toFixed(2)} (MT5 SL: ${t.sl_diff_pts || '—'} pts)`
                                  : `1R = $${(t.risk_r || 0.20).toFixed(2)} (1% Account Risk Model)`
                            }
                            class={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-xs font-mono cursor-help ${
                              t.r_multiple > 0
                                ? 'bg-purple-500/15 text-purple-300 border border-purple-500/30'
                                : (t.r_multiple < 0 ? 'bg-rose-500/15 text-rose-400 border border-rose-500/30' : 'text-slate-400')
                            }`}
                          >
                            <Show when={t.risk_source === 'manual_sl'}>
                              <span class="w-1.5 h-1.5 rounded-full bg-amber-400" />
                            </Show>
                            <span>{t.r_multiple > 0 ? `+${t.r_multiple.toFixed(2)}R` : `${t.r_multiple.toFixed(2)}R`}</span>
                          </span>
                        </td>
                      </Show>
                      <Show when={isColVisible('comment')}>
                        <td class="py-2 px-2 text-slate-400 text-[11px] max-w-[120px] truncate" title={t.comment}>{t.comment || '—'}</td>
                      </Show>
                      <Show when={isColVisible('exit_tag')}>
                        <td class="py-2 px-2">
                          <button
                            onClick={() => openNoteEditor(t)}
                            class={`inline-flex items-center px-2 py-0.5 rounded text-[10px] font-medium border transition-colors ${
                              t.exit_tag
                                ? 'bg-sky-500/15 text-sky-300 border-sky-500/30 hover:bg-sky-500/25'
                                : 'bg-slate-800/40 text-slate-500 border-slate-800 hover:text-slate-300'
                            }`}
                            title={t.exit_tag ? `Exit: ${t.exit_tag}` : 'Set exit tag'}
                          >
                            {t.exit_tag || '—'}
                          </button>
                        </td>
                      </Show>
                      <Show when={isColVisible('process_score')}>
                        <td class="py-2 px-2">
                          <Show
                            when={t.process_score != null && t.process_max != null && t.process_max > 0}
                            fallback={
                              <button
                                type="button"
                                onClick={() => openNoteEditor(t)}
                                class="inline-flex items-center px-2 py-0.5 rounded text-[10px] font-mono border bg-slate-800/40 text-slate-500 border-slate-800 hover:text-slate-300"
                                title={
                                  t.entry_grade || t.execution_grade || t.management_grade
                                    ? `Legacy Grade: ${t.entry_grade || '—'}/${t.execution_grade || '—'}/${t.management_grade || '—'}`
                                    : 'Score Process checklist'
                                }
                              >
                                {classifyTradeProcess(t) === 'clean'
                                  ? 'Leg. A/B'
                                  : classifyTradeProcess(t) === 'violation'
                                    ? 'Violation'
                                    : '—'}
                              </button>
                            }
                          >
                            <button
                              type="button"
                              onClick={() => openNoteEditor(t)}
                              class={`inline-flex items-center px-2 py-0.5 rounded text-[10px] font-mono font-bold border transition-colors ${
                                t.process_score! * 5 >= t.process_max! * 4
                                  ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
                                  : 'bg-rose-500/15 text-rose-400 border-rose-500/30'
                              }`}
                              title={`Process Score: ${t.process_score}/${t.process_max} (${Math.round((t.process_score! / t.process_max!) * 100)}%)`}
                            >
                              {t.process_score}/{t.process_max}
                            </button>
                          </Show>
                        </td>
                      </Show>
                      <Show when={isColVisible('exit_score')}>
                        <td class="py-2 px-2">
                          <Show
                            when={t.exit_score != null && t.exit_max != null && t.exit_max > 0}
                            fallback={
                              <button
                                type="button"
                                onClick={() => openNoteEditor(t)}
                                class="inline-flex items-center px-2 py-0.5 rounded text-[10px] font-mono border bg-slate-800/40 text-slate-500 border-slate-800 hover:text-slate-300"
                                title="Score Exit checklist"
                              >
                                —
                              </button>
                            }
                          >
                            <button
                              type="button"
                              onClick={() => openNoteEditor(t)}
                              class={`inline-flex items-center px-2 py-0.5 rounded text-[10px] font-mono font-bold border transition-colors ${
                                t.exit_score! >= t.exit_max!
                                  ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
                                  : 'bg-amber-500/15 text-amber-300 border-amber-500/30'
                              }`}
                              title={`Exit Score: ${t.exit_score}/${t.exit_max} (${t.exit_score! >= t.exit_max! ? 'Clean Exit' : 'Exit Leak'})`}
                            >
                              {t.exit_score}/{t.exit_max}
                            </button>
                          </Show>
                        </td>
                      </Show>
                      <Show when={isColVisible('capture_ratio')}>
                        <td class="py-2 px-2 text-right font-mono text-[11px] font-semibold">
                          <Show
                            when={t.capture_ratio_pct != null && t.capture_band !== 'loss'}
                            fallback={<span class="text-slate-500">—</span>}
                          >
                            <span
                              class={
                                t.capture_band === 'leak' || t.capture_band === 'reversal' || (t.capture_ratio_pct ?? 0) < 40
                                  ? 'text-rose-400'
                                  : (t.capture_ratio_pct ?? 0) >= 65
                                    ? 'text-emerald-400'
                                    : 'text-amber-300'
                              }
                            >
                              {t.capture_ratio_pct!.toFixed(0)}%
                            </span>
                          </Show>
                        </td>
                      </Show>
                      <Show when={isColVisible('left_on_table')}>
                        <td class="py-2 px-2 text-right font-mono text-[11px] text-amber-300">
                          {(t.left_on_table_r ?? 0) > 0 ? `${t.left_on_table_r!.toFixed(2)}R` : '—'}
                        </td>
                      </Show>
                      <Show when={isColVisible('journal')}>
                        <td class="py-2 px-2">
                          <button
                            onClick={() => openNoteEditor(t)}
                            class={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded text-[10px] border transition-colors ${
                              isTradeReviewed(t)
                                ? 'bg-amber-500/15 text-amber-300 border-amber-500/30 hover:bg-amber-500/25'
                                : 'bg-slate-800/70 text-slate-400 border-slate-700 hover:text-white'
                            }`}
                            title={t.note || 'Inspect H1 / M5 / M1 charts & journal'}
                          >
                            <CandlestickChart size={11} class="text-blue-400" />
                            <span>{t.setup_tag || (t.note ? 'Note' : (isTradeReviewed(t) ? 'Graded' : 'Log'))}</span>
                          </button>
                        </td>
                      </Show>
                    </tr>
                  );}}
                </For>
                </Show>
              </tbody>
            </table>

            {/* Pagination Controls */}
            <div class="flex items-center justify-between border-t border-slate-800/80 pt-3 text-xs text-slate-400">
              <span>
                {filteredClosed().length === 0
                  ? 'Showing 0 of 0 deals'
                  : `Showing ${((page() - 1) * pageSize) + 1} to ${Math.min(page() * pageSize, filteredClosed().length)} of ${filteredClosed().length} deals`}
              </span>
              <div class="flex items-center gap-1">
                <button
                  disabled={page() <= 1}
                  onClick={() => setPage(p => Math.max(1, p - 1))}
                  class="px-2.5 py-1 rounded-md bg-slate-800 hover:bg-slate-700 disabled:opacity-40 transition-colors"
                >
                  Prev
                </button>
                <span class="px-2 font-mono text-slate-300">Page {page()} of {totalPages()}</span>
                <button
                  disabled={page() >= totalPages()}
                  onClick={() => setPage(p => Math.min(totalPages(), p + 1))}
                  class="px-2.5 py-1 rounded-md bg-slate-800 hover:bg-slate-700 disabled:opacity-40 transition-colors"
                >
                  Next
                </button>
              </div>
            </div>
          </div>
        </Show>

        <Show when={activeTab() === 'open'}>
          <table class="w-full text-left text-xs">
            <thead>
              <tr class="text-[11px] text-slate-400 border-b border-slate-800">
                <th class="py-2.5 px-2">Ticket</th>
                <th class="py-2.5 px-2">Symbol</th>
                <th class="py-2.5 px-2">Type</th>
                <th class="py-2.5 px-2">Lots</th>
                <th class="py-2.5 px-2">Open Price</th>
                <th class="py-2.5 px-2">Current Price</th>
                <th class="py-2.5 px-2">SL</th>
                <th class="py-2.5 px-2">TP</th>
                <th class="py-2.5 px-2 text-right">Floating PnL</th>
              </tr>
            </thead>
            <tbody class="divide-y divide-slate-800/60">
              <Show when={props.openTrades.length > 0} fallback={
                <tr>
                  <td colspan="9" class="py-8 text-center text-slate-500">
                    No active open trades at this moment.
                  </td>
                </tr>
              }>
                <For each={props.openTrades}>
                  {(pos) => (
                    <tr class="hover:bg-slate-800/30 transition-colors">
                      <td class="py-2.5 px-2 text-slate-400 font-mono">#{pos.ticket}</td>
                      <td class="py-2.5 px-2 font-bold text-white font-mono">{pos.symbol}</td>
                      <td class="py-2.5 px-2 font-semibold">
                        <span class={`px-1.5 py-0.5 rounded text-[10px] ${
                          pos.type === 0 ? 'bg-emerald-500/10 text-emerald-400 border border-emerald-500/20' : 'bg-rose-500/10 text-rose-400 border border-rose-500/20'
                        }`}>
                          {pos.type_str}
                        </span>
                      </td>
                      <td class="py-2.5 px-2 text-slate-300 font-mono">{pos.volume.toFixed(2)}</td>
                      <td class="py-2.5 px-2 text-slate-300 font-mono">{pos.open_price}</td>
                      <td class="py-2.5 px-2 text-white font-mono font-semibold">{pos.current_price}</td>
                      <td class="py-2.5 px-2 text-slate-400 font-mono">{pos.sl > 0 ? pos.sl : '—'}</td>
                      <td class="py-2.5 px-2 text-slate-400 font-mono">{pos.tp > 0 ? pos.tp : '—'}</td>
                      <td class="py-2.5 px-2 text-right font-bold">
                        <span class={`px-2 py-0.5 rounded text-xs ${
                          pos.profit >= 0 ? 'bg-emerald-500/15 text-emerald-400 border border-emerald-500/30' : 'bg-rose-500/15 text-rose-400 border border-rose-500/30'
                        }`}>
                          {pos.profit >= 0 ? '+$' : '-$'}{Math.abs(pos.profit).toFixed(2)}
                        </span>
                      </td>
                    </tr>
                  )}
                </For>
              </Show>
            </tbody>
          </table>
        </Show>

        <Show when={activeTab() === 'cashflows'}>
          <table class="w-full text-left text-xs">
            <thead>
              <tr class="text-[11px] text-slate-400 border-b border-slate-800">
                <th class="py-2.5 px-2">Ticket</th>
                <th class="py-2.5 px-2">Time (UTC)</th>
                <th class="py-2.5 px-2">Type</th>
                <th class="py-2.5 px-2">Amount ($)</th>
                <th class="py-2.5 px-2">Balance After</th>
                <th class="py-2.5 px-2">Comment</th>
              </tr>
            </thead>
            <tbody class="divide-y divide-slate-800/60">
              <Show when={(props.cashflows?.length || 0) > 0} fallback={
                <tr>
                  <td colspan="6" class="py-8 text-center text-slate-500">
                    No deposit or withdrawal records found.
                  </td>
                </tr>
              }>
                <For each={props.cashflows || []}>
                  {(cf) => (
                    <tr class="hover:bg-slate-800/30 transition-colors">
                      <td class="py-2 px-2 text-slate-400 font-mono">#{cf.ticket}</td>
                      <td class="py-2 px-2 text-slate-300 font-mono text-[11px]">{formatTimestamp(cf.time)}</td>
                      <td class="py-2 px-2 font-semibold">
                        <span class={`px-1.5 py-0.5 rounded text-[10px] ${
                          cf.amount >= 0 ? 'bg-emerald-500/10 text-emerald-400 border border-emerald-500/20' : 'bg-amber-500/10 text-amber-400 border border-amber-500/20'
                        }`}>
                          {cf.type}
                        </span>
                      </td>
                      <td class={`py-2 px-2 font-bold font-mono ${cf.amount >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
                        {cf.amount >= 0 ? '+$' : '-$'}{Math.abs(cf.amount).toFixed(2)}
                      </td>
                      <td class="py-2 px-2 text-slate-200 font-mono">${cf.balance_after.toFixed(2)}</td>
                      <td class="py-2 px-2 text-slate-400 text-[11px]">{cf.comment || '—'}</td>
                    </tr>
                  )}
                </For>
              </Show>
            </tbody>
          </table>
        </Show>
      </div>

      {/* Playbook & Mistakes Tab */}
      <Show when={activeTab() === 'playbook'}>
        <div class="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div class="bg-slate-950/60 border border-slate-800 rounded-xl p-4 space-y-3">
            <h4 class="text-xs font-bold uppercase tracking-wider text-blue-400">
              Process &amp; Exit Score Breakdown
            </h4>
            <Show
              when={processExitAnalytics().processRows.length > 0 || processExitAnalytics().exitRows.length > 0}
              fallback={<p class="text-xs text-slate-500 py-4 text-center">No scored trades yet. Complete Process &amp; Exit checklists in Journal.</p>}
            >
              <div class="space-y-1.5">
                <For each={processExitAnalytics().processRows}>
                  {(row) => {
                    const wr = (row.won / Math.max(1, row.trades)) * 100;
                    const expR = row.totalR / Math.max(1, row.trades);
                    return (
                      <button
                        type="button"
                        onClick={() => { setProcessFilter(row.key); setActiveTab('history'); setPage(1); }}
                        class="w-full flex items-center justify-between px-3 py-2 rounded-lg bg-slate-900/80 hover:bg-slate-800 border border-slate-800 text-xs transition-colors"
                      >
                        <div class="text-left flex items-center gap-2.5">
                          <span class={`px-2 py-0.5 rounded font-mono font-bold border text-[10px] ${row.badgeClass}`}>
                            {row.badge}
                          </span>
                          <div class="text-[10px] text-slate-400 font-mono">
                            {row.trades} {row.trades === 1 ? 'trade' : 'trades'} • WR {wr.toFixed(0)}% • Exp {expR >= 0 ? '+' : ''}{expR.toFixed(2)}R
                          </div>
                        </div>
                        <div class="text-right font-mono">
                          <div class={`font-bold ${row.totalR >= 0 ? 'text-purple-300' : 'text-rose-400'}`}>{row.totalR >= 0 ? '+' : ''}{row.totalR.toFixed(2)}R</div>
                          <div class={`text-[10px] ${row.totalProfit >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>{row.totalProfit >= 0 ? '+$' : '-$'}{Math.abs(row.totalProfit).toFixed(2)}</div>
                        </div>
                      </button>
                    );
                  }}
                </For>

                <Show when={processExitAnalytics().exitRows.length > 0}>
                  <div class="pt-2 mt-2 border-t border-slate-800/80 space-y-1.5">
                    <div class="text-[10px] uppercase tracking-wider text-slate-500 font-semibold">
                      Exit Execution
                    </div>
                    <For each={processExitAnalytics().exitRows}>
                      {(row) => {
                        const wr = (row.won / Math.max(1, row.trades)) * 100;
                        return (
                          <button
                            type="button"
                            onClick={() => { setProcessFilter(row.key); setActiveTab('history'); setPage(1); }}
                            class="w-full flex items-center justify-between px-3 py-2 rounded-lg bg-slate-900/80 hover:bg-slate-800 border border-slate-800 text-xs transition-colors"
                          >
                            <div class="text-left flex items-center gap-2.5">
                              <span class={`px-2 py-0.5 rounded font-mono font-bold border text-[10px] ${row.badgeClass}`}>
                                {row.badge}
                              </span>
                              <div class="text-[10px] text-slate-400 font-mono">
                                {row.trades} {row.trades === 1 ? 'trade' : 'trades'} • WR {wr.toFixed(0)}% • Left {row.leftOnTableR.toFixed(2)}R
                              </div>
                            </div>
                            <div class="text-right font-mono">
                              <div class={`font-bold ${row.totalR >= 0 ? 'text-purple-300' : 'text-rose-400'}`}>{row.totalR >= 0 ? '+' : ''}{row.totalR.toFixed(2)}R</div>
                              <div class={`text-[10px] ${row.totalProfit >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>{row.totalProfit >= 0 ? '+$' : '-$'}{Math.abs(row.totalProfit).toFixed(2)}</div>
                            </div>
                          </button>
                        );
                      }}
                    </For>
                  </div>
                </Show>
              </div>
            </Show>
          </div>

          {(() => {
            const renderTagSection = (
              title: string,
              titleClass: string,
              rows: Array<{ tag: string; kind: ReviewTagKind; trades: number; won: number; totalR: number; totalProfit: number }>,
              emptyMsg: string
            ) => (
              <div class="bg-slate-950/60 border border-slate-800 rounded-xl p-4 space-y-3">
                <h4 class={`text-xs font-bold uppercase tracking-wider ${titleClass}`}>{title}</h4>
                <Show
                  when={rows.length > 0}
                  fallback={<p class="text-xs text-slate-500 py-4 text-center">{emptyMsg}</p>}
                >
                  <div class="space-y-1.5">
                    <For each={rows}>
                      {(row) => {
                        const wr = (row.won / Math.max(1, row.trades)) * 100;
                        const expR = row.totalR / Math.max(1, row.trades);
                        const libTag = () => findLibraryTag(row.kind, row.tag);
                        const isEditing = () => {
                          const t = libTag();
                          return t !== undefined && editingTagId() === t.id;
                        };
                        return (
                          <Show
                            when={isEditing() && libTag()}
                            fallback={
                              <div class="flex items-center gap-1.5 px-3 py-2 rounded-lg bg-slate-900/80 hover:bg-slate-800 border border-slate-800 text-xs transition-colors">
                                <button
                                  type="button"
                                  onClick={() => { setTagFilter(row.tag); setActiveTab('history'); setPage(1); }}
                                  class="flex-1 flex items-center justify-between text-left min-w-0"
                                >
                                  <div class="min-w-0">
                                    <div class="flex items-center gap-1.5">
                                      <span class="font-semibold text-white truncate">{row.tag}</span>
                                      <Show when={row.kind === 'mistake' && libTag()}>
                                        {(lt) => (
                                          <span class="px-1.5 py-0.2 rounded text-[9px] uppercase tracking-wider bg-slate-800 text-slate-400 border border-slate-700 shrink-0">
                                            {lt().category === 'exit_mgmt' ? 'Exit/Mgmt' : 'Entry'}
                                          </span>
                                        )}
                                      </Show>
                                    </div>
                                    <div class="text-[10px] text-slate-400 font-mono">{row.trades} {row.trades === 1 ? 'trade' : 'trades'} • WR {wr.toFixed(0)}% • Exp {expR >= 0 ? '+' : ''}{expR.toFixed(2)}R</div>
                                  </div>
                                  <div class="text-right font-mono shrink-0 ml-2">
                                    <div class={`font-bold ${row.totalR >= 0 ? 'text-purple-300' : 'text-rose-400'}`}>{row.totalR >= 0 ? '+' : ''}{row.totalR.toFixed(2)}R</div>
                                    <div class={`text-[10px] ${row.totalProfit >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>{row.totalProfit >= 0 ? '+$' : '-$'}{Math.abs(row.totalProfit).toFixed(2)}</div>
                                  </div>
                                </button>
                                <Show when={libTag()}>
                                  {(lt) => (
                                    <div class="flex items-center gap-0.5 pl-1 border-l border-slate-800 shrink-0">
                                      <button
                                        type="button"
                                        title={`Edit "${row.tag}"`}
                                        onClick={() => startEditingTag(lt())}
                                        class="p-1 rounded text-slate-500 hover:text-blue-400 hover:bg-slate-800"
                                      >
                                        <Pencil size={12} />
                                      </button>
                                      <button
                                        type="button"
                                        title={`Delete "${row.tag}"`}
                                        onClick={() => deleteTag(lt())}
                                        class="p-1 rounded text-slate-500 hover:text-rose-400 hover:bg-slate-800"
                                      >
                                        <Trash2 size={12} />
                                      </button>
                                    </div>
                                  )}
                                </Show>
                              </div>
                            }
                          >
                            {(lt) => (
                              <div class="p-2.5 rounded-lg bg-slate-900 border border-blue-500/40 space-y-2 text-xs">
                                <div class="flex items-center gap-1.5">
                                  <input
                                    type="text"
                                    value={editTagName()}
                                    onInput={(e) => setEditTagName(e.currentTarget.value)}
                                    onKeyDown={(e) => {
                                      if (e.key === 'Enter') {
                                        if (e.isComposing || e.keyCode === 229) return;
                                        e.preventDefault();
                                        saveTagEdit(lt());
                                      } else if (e.key === 'Escape') {
                                        cancelEditingTag();
                                      }
                                    }}
                                    class="flex-1 bg-slate-950 border border-slate-700 rounded px-2 py-1 text-white text-xs focus:outline-none focus:border-blue-500"
                                  />
                                  <button
                                    type="button"
                                    disabled={savingTagEdit() || !editTagName().trim()}
                                    onClick={() => saveTagEdit(lt())}
                                    class="p-1.5 rounded bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-white"
                                    title="Save tag"
                                  >
                                    <Check size={12} />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={cancelEditingTag}
                                    class="p-1.5 rounded bg-slate-800 hover:bg-slate-700 text-slate-300"
                                    title="Cancel"
                                  >
                                    <X size={12} />
                                  </button>
                                </div>
                                <Show when={lt().kind === 'mistake'}>
                                  <div class="flex items-center gap-1.5 text-[10px]">
                                    <span class="text-slate-400">Category:</span>
                                    <button
                                      type="button"
                                      onClick={() => setEditTagCategory('entry')}
                                      class={`px-2 py-0.5 rounded border ${editTagCategory() === 'entry' ? 'bg-rose-500/20 text-rose-300 border-rose-500/40' : 'bg-slate-950 text-slate-400 border-slate-800'}`}
                                    >
                                      Entry
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => setEditTagCategory('exit_mgmt')}
                                      class={`px-2 py-0.5 rounded border ${editTagCategory() === 'exit_mgmt' ? 'bg-rose-500/20 text-rose-300 border-rose-500/40' : 'bg-slate-950 text-slate-400 border-slate-800'}`}
                                    >
                                      Exit / Mgmt
                                    </button>
                                  </div>
                                </Show>
                              </div>
                            )}
                          </Show>
                        );
                      }}
                    </For>
                  </div>
                </Show>
              </div>
            );

            return (
              <>
                {renderTagSection(
                  'Exit Breakdown',
                  'text-sky-400',
                  tagAnalytics().exits,
                  'No exit tags logged yet. Set Exit (TP, SL, BE, Trailing, Manual) in Journal.'
                )}
                {renderTagSection(
                  'Setup Playbook',
                  'text-emerald-400',
                  tagAnalytics().setups,
                  'No setup tags logged yet. Use Journal → Log on closed trades.'
                )}
                {renderTagSection(
                  'Mistake & Execution Leaks',
                  'text-rose-400',
                  tagAnalytics().mistakes,
                  'No mistake tags logged yet.'
                )}
              </>
            );
          })()}
        </div>
      </Show>

      {/* Trade Journal & MTF Chart Modal */}
      <Show when={editingTrade()}>
        {(t) => (
          <dialog
            ref={(el) => { tradeDialogRef = el; }}
            aria-labelledby={tradeDialogTitleId}
            {...({ closedby: 'any' } as Record<string, string>)}
            onClose={() => setEditingTrade(null)}
            class="m-auto p-0 bg-transparent border-0 w-[calc(100%-2rem)] max-w-[1440px] backdrop:bg-black/75 backdrop:backdrop-blur-sm"
          >
            <div class="bg-slate-900 border border-slate-700 rounded-2xl p-4 w-full h-[92vh] max-h-[92vh] flex flex-col overflow-y-auto lg:overflow-hidden shadow-2xl gap-3">
              <div class="shrink-0 flex items-center justify-between border-b border-slate-800 pb-2.5">
                <div class="flex flex-wrap items-baseline gap-x-3 gap-y-0.5">
                  <h1 id={tradeDialogTitleId} class="text-sm font-bold text-white">Trade Review &amp; Journal — #{t().ticket}</h1>
                  <p class="text-[11px] text-slate-400 font-mono">
                    {t().symbol} • {t().type === 0 ? 'BUY' : 'SELL'} • {t().volume.toFixed(2)} lots • Entry {t().open_price} → Exit {t().price} • {t().r_multiple >= 0 ? '+' : ''}{t().r_multiple.toFixed(2)}R
                  </p>
                </div>
                <button type="button" onClick={() => tradeDialogRef?.close()} aria-label="Close" class="text-slate-400 hover:text-white p-1">
                  <X size={16} />
                </button>
              </div>
              <div class="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-12 gap-4 lg:overflow-hidden">
                <div class="lg:col-span-8 min-h-0 flex flex-col">
                  <TradeChartGrid trade={t()} />
                </div>
                <div class="lg:col-span-4 min-h-0 flex flex-col text-xs">
                  <div class="flex-1 min-h-0 lg:overflow-y-auto lg:pr-1.5 space-y-2.5">
                <div class="bg-slate-950/70 border border-slate-800 rounded-xl p-2.5 space-y-2">
                  <div class="flex items-center justify-between gap-2">
                    <span class="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                      Process &amp; Exit Checklists
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        setManageCriteriaMode(!manageCriteriaMode());
                        setEditingCriterionId(null);
                      }}
                      class={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-medium border transition-colors ${
                        manageCriteriaMode()
                          ? 'bg-blue-500/20 text-blue-300 border-blue-500/40'
                          : 'bg-slate-900 text-slate-400 border-slate-800 hover:text-white'
                      }`}
                    >
                      <Pencil size={10} />
                      <span>{manageCriteriaMode() ? 'Done' : 'Manage Checklists'}</span>
                    </button>
                  </div>

                  {/* Process Score Checklist (compact toggle pills) */}
                  <div class="space-y-1">
                    <div class="flex items-center justify-between gap-2">
                      <span class="text-[10px] uppercase tracking-wider text-slate-400 font-semibold">
                        Process (&ge;80% Clean)
                      </span>
                      <div class="flex items-center gap-1.5">
                        <Show
                          when={processScoreSummary().scored}
                          fallback={
                            <>
                              <button
                                type="button"
                                onClick={() => markZeroChecks('process')}
                                class="text-[10px] text-slate-500 hover:text-slate-300"
                                title="Explicitly mark 0 passed"
                              >
                                Mark 0/{processCriteria().length}
                              </button>
                              <span class="px-1.5 py-0.5 rounded text-[10px] font-mono border bg-slate-800/70 text-slate-400 border-slate-700">
                                Unscored
                              </span>
                            </>
                          }
                        >
                          <button
                            type="button"
                            onClick={() => {
                              setProcessChecks(null);
                              setProcessChecksDirty(true);
                            }}
                            class="text-[10px] text-slate-500 hover:text-rose-300"
                          >
                            Clear
                          </button>
                          <span
                            class={`px-1.5 py-0.5 rounded text-[10px] font-mono font-bold border ${
                              processScoreSummary().isClean
                                ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
                                : 'bg-rose-500/15 text-rose-400 border-rose-500/30'
                            }`}
                          >
                            {processScoreSummary().score}/{processScoreSummary().max}{' '}
                            {processScoreSummary().isClean ? 'Clean' : 'Violation'}
                          </span>
                        </Show>
                      </div>
                    </div>

                    <div class="flex flex-wrap gap-1">
                      <For each={processCriteria()}>
                        {(c) => {
                          const checked = () => Boolean(processChecks()?.[c.id]);
                          return (
                            <Show
                              when={editingCriterionId() === c.id}
                              fallback={
                                <div
                                  class={`inline-flex items-center rounded-md border text-[11px] transition-colors ${
                                    checked()
                                      ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-200'
                                      : 'bg-slate-900/80 border-slate-800 text-slate-400 hover:text-slate-200 hover:border-slate-700'
                                  }`}
                                >
                                  <button
                                    type="button"
                                    onClick={() => toggleCriterionCheck('process', c.id)}
                                    title={c.description || c.name}
                                    aria-pressed={checked()}
                                    class="inline-flex items-center gap-1 px-2 py-0.5 font-medium"
                                  >
                                    <span
                                      class={`w-3 h-3 rounded-sm flex items-center justify-center border shrink-0 ${
                                        checked()
                                          ? 'bg-emerald-500 border-emerald-400 text-slate-950'
                                          : 'bg-slate-950 border-slate-700 text-transparent'
                                      }`}
                                    >
                                      <Check size={9} />
                                    </span>
                                    <span>{c.name}</span>
                                  </button>
                                  <Show when={manageCriteriaMode()}>
                                    <button
                                      type="button"
                                      onClick={() => startEditingCriterion(c)}
                                      class="px-1 py-0.5 text-slate-400 hover:text-blue-400 border-l border-slate-800/80"
                                      title="Edit criterion"
                                    >
                                      <Pencil size={10} />
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => archiveCriterion(c)}
                                      class="px-1 py-0.5 text-slate-400 hover:text-rose-400 border-l border-slate-800/80"
                                      title="Archive criterion"
                                    >
                                      <Trash2 size={10} />
                                    </button>
                                  </Show>
                                </div>
                              }
                            >
                              <div class="w-full p-2 rounded-lg bg-slate-900 border border-blue-500/40 space-y-1.5">
                                <input
                                  type="text"
                                  value={editCriterionName()}
                                  onInput={(e) => setEditCriterionName(e.currentTarget.value)}
                                  class="w-full bg-slate-950 border border-slate-700 rounded px-2 py-1 text-xs text-white"
                                />
                                <input
                                  type="text"
                                  placeholder="Tooltip question..."
                                  value={editCriterionDesc()}
                                  onInput={(e) => setEditCriterionDesc(e.currentTarget.value)}
                                  class="w-full bg-slate-950 border border-slate-700 rounded px-2 py-1 text-[11px] text-slate-300"
                                />
                                <div class="flex justify-end gap-1.5">
                                  <button
                                    type="button"
                                    onClick={() => setEditingCriterionId(null)}
                                    class="px-2 py-1 rounded bg-slate-800 text-slate-300 text-[10px]"
                                  >
                                    Cancel
                                  </button>
                                  <button
                                    type="button"
                                    disabled={savingCriterion() || !editCriterionName().trim()}
                                    onClick={() => saveCriterionEdit(c)}
                                    class="px-2 py-1 rounded bg-blue-600 text-white text-[10px] font-semibold disabled:opacity-50"
                                  >
                                    Save
                                  </button>
                                </div>
                              </div>
                            </Show>
                          );
                        }}
                      </For>
                    </div>
                  </div>

                  {/* Exit Score Checklist (compact toggle pills) */}
                  <div class="pt-1.5 border-t border-slate-800/80 space-y-1">
                    <div class="flex items-center justify-between gap-2">
                      <span class="text-[10px] uppercase tracking-wider text-slate-400 font-semibold">
                        Exit (100% Clean Exit)
                      </span>
                      <div class="flex items-center gap-1.5">
                        <Show
                          when={exitScoreSummary().scored}
                          fallback={
                            <>
                              <button
                                type="button"
                                onClick={() => markZeroChecks('exit')}
                                class="text-[10px] text-slate-500 hover:text-slate-300"
                                title="Explicitly mark 0 passed"
                              >
                                Mark 0/{exitCriteria().length}
                              </button>
                              <span class="px-1.5 py-0.5 rounded text-[10px] font-mono border bg-slate-800/70 text-slate-400 border-slate-700">
                                Unscored
                              </span>
                            </>
                          }
                        >
                          <button
                            type="button"
                            onClick={() => {
                              setExitChecks(null);
                              setExitChecksDirty(true);
                            }}
                            class="text-[10px] text-slate-500 hover:text-rose-300"
                          >
                            Clear
                          </button>
                          <span
                            class={`px-1.5 py-0.5 rounded text-[10px] font-mono font-bold border ${
                              exitScoreSummary().isClean
                                ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
                                : 'bg-amber-500/15 text-amber-300 border-amber-500/30'
                            }`}
                          >
                            {exitScoreSummary().score}/{exitScoreSummary().max}{' '}
                            {exitScoreSummary().isClean ? 'Clean Exit' : 'Exit Leak'}
                          </span>
                        </Show>
                      </div>
                    </div>

                    <div class="flex flex-wrap gap-1">
                      <For each={exitCriteria()}>
                        {(c) => {
                          const checked = () => Boolean(exitChecks()?.[c.id]);
                          return (
                            <Show
                              when={editingCriterionId() === c.id}
                              fallback={
                                <div
                                  class={`inline-flex items-center rounded-md border text-[11px] transition-colors ${
                                    checked()
                                      ? 'bg-sky-500/15 border-sky-500/40 text-sky-200'
                                      : 'bg-slate-900/80 border-slate-800 text-slate-400 hover:text-slate-200 hover:border-slate-700'
                                  }`}
                                >
                                  <button
                                    type="button"
                                    onClick={() => toggleCriterionCheck('exit', c.id)}
                                    title={c.description || c.name}
                                    aria-pressed={checked()}
                                    class="inline-flex items-center gap-1 px-2 py-0.5 font-medium"
                                  >
                                    <span
                                      class={`w-3 h-3 rounded-sm flex items-center justify-center border shrink-0 ${
                                        checked()
                                          ? 'bg-sky-500 border-sky-400 text-slate-950'
                                          : 'bg-slate-950 border-slate-700 text-transparent'
                                      }`}
                                    >
                                      <Check size={9} />
                                    </span>
                                    <span>{c.name}</span>
                                  </button>
                                  <Show when={manageCriteriaMode()}>
                                    <button
                                      type="button"
                                      onClick={() => startEditingCriterion(c)}
                                      class="px-1 py-0.5 text-slate-400 hover:text-blue-400 border-l border-slate-800/80"
                                      title="Edit criterion"
                                    >
                                      <Pencil size={10} />
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => archiveCriterion(c)}
                                      class="px-1 py-0.5 text-slate-400 hover:text-rose-400 border-l border-slate-800/80"
                                      title="Archive criterion"
                                    >
                                      <Trash2 size={10} />
                                    </button>
                                  </Show>
                                </div>
                              }
                            >
                              <div class="w-full p-2 rounded-lg bg-slate-900 border border-blue-500/40 space-y-1.5">
                                <input
                                  type="text"
                                  value={editCriterionName()}
                                  onInput={(e) => setEditCriterionName(e.currentTarget.value)}
                                  class="w-full bg-slate-950 border border-slate-700 rounded px-2 py-1 text-xs text-white"
                                />
                                <input
                                  type="text"
                                  placeholder="Tooltip question..."
                                  value={editCriterionDesc()}
                                  onInput={(e) => setEditCriterionDesc(e.currentTarget.value)}
                                  class="w-full bg-slate-950 border border-slate-700 rounded px-2 py-1 text-[11px] text-slate-300"
                                />
                                <div class="flex justify-end gap-1.5">
                                  <button
                                    type="button"
                                    onClick={() => setEditingCriterionId(null)}
                                    class="px-2 py-1 rounded bg-slate-800 text-slate-300 text-[10px]"
                                  >
                                    Cancel
                                  </button>
                                  <button
                                    type="button"
                                    disabled={savingCriterion() || !editCriterionName().trim()}
                                    onClick={() => saveCriterionEdit(c)}
                                    class="px-2 py-1 rounded bg-blue-600 text-white text-[10px] font-semibold disabled:opacity-50"
                                  >
                                    Save
                                  </button>
                                </div>
                              </div>
                            </Show>
                          );
                        }}
                      </For>
                    </div>
                  </div>

                  {/* Inline Add New Criterion in Manage Mode */}
                  <Show when={manageCriteriaMode()}>
                    <div class="pt-2 border-t border-slate-800/80 space-y-1.5">
                      <Show when={criteriaError()}>
                        {(err) => (
                          <p class="text-[10px] text-rose-400 bg-rose-500/10 border border-rose-500/25 rounded px-2 py-1">
                            {err()}
                          </p>
                        )}
                      </Show>
                      <div class="flex items-center gap-1.5 text-[10px]">
                        <span class="text-slate-400 font-semibold">Add Item:</span>
                        <button
                          type="button"
                          onClick={() => setNewCriterionKind('process')}
                          class={`px-2 py-0.5 rounded border ${
                            newCriterionKind() === 'process'
                              ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40'
                              : 'bg-slate-900 text-slate-400 border-slate-800'
                          }`}
                        >
                          Process
                        </button>
                        <button
                          type="button"
                          onClick={() => setNewCriterionKind('exit')}
                          class={`px-2 py-0.5 rounded border ${
                            newCriterionKind() === 'exit'
                              ? 'bg-sky-500/20 text-sky-300 border-sky-500/40'
                              : 'bg-slate-900 text-slate-400 border-slate-800'
                          }`}
                        >
                          Exit
                        </button>
                      </div>
                      <input
                        type="text"
                        placeholder="Criterion label..."
                        value={newCriterionName()}
                        onInput={(e) => setNewCriterionName(e.currentTarget.value)}
                        class="w-full bg-slate-900 border border-slate-800 rounded px-2.5 py-1 text-xs text-white focus:outline-none focus:border-blue-500"
                      />
                      <div class="flex gap-1.5">
                        <input
                          type="text"
                          placeholder="Tooltip question (optional)..."
                          value={newCriterionDesc()}
                          onInput={(e) => setNewCriterionDesc(e.currentTarget.value)}
                          class="flex-1 bg-slate-900 border border-slate-800 rounded px-2.5 py-1 text-[11px] text-slate-300 focus:outline-none focus:border-blue-500"
                        />
                        <button
                          type="button"
                          disabled={savingCriterion() || !newCriterionName().trim()}
                          onClick={addCriterion}
                          class="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-white text-[11px] font-semibold"
                        >
                          <Plus size={12} />
                          <span>Add</span>
                        </button>
                      </div>
                    </div>
                  </Show>
                </div>
                {(() => {
                  const renderInlineTagEditor = (kind: ReviewTagKind) => {
                    const editing = () => {
                      const id = editingTagId();
                      if (id === null) return undefined;
                      return reviewTags().find((rt) => rt.id === id && rt.kind === kind);
                    };
                    return (
                      <Show when={editing()}>
                        {(lt) => (
                          <div class="mt-2 p-2.5 rounded-lg bg-slate-900 border border-blue-500/40 space-y-2">
                            <div class="flex items-center gap-1.5">
                              <input
                                type="text"
                                value={editTagName()}
                                onInput={(e) => setEditTagName(e.currentTarget.value)}
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter') {
                                    if (e.isComposing || e.keyCode === 229) return;
                                    e.preventDefault();
                                    saveTagEdit(lt());
                                  } else if (e.key === 'Escape') {
                                    e.preventDefault();
                                    cancelEditingTag();
                                  }
                                }}
                                class="flex-1 bg-slate-950 border border-slate-700 rounded px-2 py-1 text-white text-xs focus:outline-none focus:border-blue-500"
                              />
                              <button
                                type="button"
                                disabled={savingTagEdit() || !editTagName().trim()}
                                onClick={() => saveTagEdit(lt())}
                                class="px-2 py-1 rounded bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-white text-[11px] font-medium"
                              >
                                Save
                              </button>
                              <button
                                type="button"
                                onClick={cancelEditingTag}
                                class="px-2 py-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-300 text-[11px]"
                              >
                                Cancel
                              </button>
                            </div>
                            <Show when={kind === 'mistake'}>
                              <div class="flex items-center gap-1.5 text-[10px]">
                                <span class="text-slate-400">Category:</span>
                                <button
                                  type="button"
                                  onClick={() => setEditTagCategory('entry')}
                                  class={`px-2 py-0.5 rounded border ${editTagCategory() === 'entry' ? 'bg-rose-500/20 text-rose-300 border-rose-500/40' : 'bg-slate-950 text-slate-400 border-slate-800'}`}
                                >
                                  Entry
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setEditTagCategory('exit_mgmt')}
                                  class={`px-2 py-0.5 rounded border ${editTagCategory() === 'exit_mgmt' ? 'bg-rose-500/20 text-rose-300 border-rose-500/40' : 'bg-slate-950 text-slate-400 border-slate-800'}`}
                                >
                                  Exit / Mgmt
                                </button>
                              </div>
                            </Show>
                          </div>
                        )}
                      </Show>
                    );
                  };

                  const renderLibraryChip = (
                    tag: ReviewTag,
                    isActive: () => boolean,
                    activeClass: string,
                    onSelect: () => void
                  ) => (
                    <div
                      class={`inline-flex items-center rounded-md text-[11px] border transition-colors ${
                        isActive()
                          ? activeClass
                          : 'bg-slate-950 text-slate-400 border-slate-800 hover:text-white'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={onSelect}
                        class="px-2 py-0.5 font-medium"
                      >
                        {tag.name}
                      </button>
                      <Show when={manageTagsMode()}>
                        <button
                          type="button"
                          title={`Edit "${tag.name}"`}
                          onClick={() => startEditingTag(tag)}
                          class="px-1 py-0.5 text-slate-400 hover:text-blue-400 border-l border-slate-800/80"
                        >
                          <Pencil size={10} />
                        </button>
                        <button
                          type="button"
                          title={`Delete "${tag.name}"`}
                          onClick={() => deleteTag(tag)}
                          class="px-1 py-0.5 text-slate-400 hover:text-rose-400 border-l border-slate-800/80"
                        >
                          <Trash2 size={10} />
                        </button>
                      </Show>
                    </div>
                  );

                  return (
                    <>
                      <div class="space-y-1">
                        <div class="flex items-center justify-between gap-2">
                          <label class="text-[10px] font-semibold uppercase tracking-wider text-slate-400">Setup</label>
                          <div class="flex items-center gap-1.5 flex-1 justify-end">
                            <input
                              type="text"
                              placeholder="Custom setup..."
                              value={setupTag()}
                              onInput={(e) => setSetupTag(e.currentTarget.value)}
                              class="w-36 bg-slate-950 border border-slate-800 rounded px-2 py-0.5 text-[11px] text-slate-200 focus:outline-none focus:border-blue-500"
                            />
                            <button
                              type="button"
                              onClick={() => {
                                setManageTagsMode(!manageTagsMode());
                                setEditingTagId(null);
                              }}
                              class={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-medium border transition-colors shrink-0 ${
                                manageTagsMode()
                                  ? 'bg-blue-500/20 text-blue-300 border-blue-500/40'
                                  : 'bg-slate-950 text-slate-400 border-slate-800 hover:text-white'
                              }`}
                            >
                              <Pencil size={10} />
                              <span>{manageTagsMode() ? 'Done' : 'Manage'}</span>
                            </button>
                          </div>
                        </div>
                        <Show when={setupLibraryTags().length > 0}>
                          <div class="flex flex-wrap gap-1">
                            <For each={setupLibraryTags()}>
                              {(tag) =>
                                renderLibraryChip(
                                  tag,
                                  () => setupTag().trim().toLowerCase() === tag.name.toLowerCase(),
                                  'bg-emerald-500/20 text-emerald-300 border-emerald-500/40',
                                  () => setSetupTag(setupTag().trim().toLowerCase() === tag.name.toLowerCase() ? '' : tag.name)
                                )
                              }
                            </For>
                          </div>
                        </Show>
                        {renderInlineTagEditor('setup')}
                      </div>

                      <div class="space-y-1">
                        <div class="flex items-center justify-between gap-2">
                          <label class="text-[10px] font-semibold uppercase tracking-wider text-slate-400">Exit</label>
                          <input
                            type="text"
                            placeholder="Custom exit..."
                            value={exitTag()}
                            onInput={(e) => setExitTag(e.currentTarget.value)}
                            class="w-36 bg-slate-950 border border-slate-800 rounded px-2 py-0.5 text-[11px] text-slate-200 focus:outline-none focus:border-blue-500"
                          />
                        </div>
                        <div class="flex flex-wrap gap-1">
                          <For each={exitLibraryTags()}>
                            {(tag) =>
                              renderLibraryChip(
                                tag,
                                () => exitTag().trim().toLowerCase() === tag.name.toLowerCase(),
                                'bg-sky-500/20 text-sky-300 border-sky-500/40',
                                () => setExitTag(exitTag().trim().toLowerCase() === tag.name.toLowerCase() ? '' : tag.name)
                              )
                            }
                          </For>
                        </div>
                        {renderInlineTagEditor('exit')}
                      </div>

                      <div class="space-y-1.5">
                        <div class="flex items-center justify-between">
                          <label class="text-[10px] font-semibold uppercase tracking-wider text-slate-400">Mistake Tags</label>
                          <Show when={mistakeTags().length > 0}>
                            <button
                              type="button"
                              onClick={() => setMistakeTags([])}
                              class="text-[10px] text-slate-500 hover:text-rose-400"
                            >
                              Clear ({mistakeTags().length})
                            </button>
                          </Show>
                        </div>

                        <For each={[
                          { group: 'Entry', tags: entryMistakeTags },
                          { group: 'Exit / Mgmt', tags: exitMistakeTags },
                        ]}>
                          {(g) => (
                            <div class="space-y-1">
                              <span class="block text-[9px] uppercase tracking-wider text-slate-500">{g.group}</span>
                              <div class="flex flex-wrap gap-1">
                                <For each={g.tags()}>
                                  {(tag) =>
                                    renderLibraryChip(
                                      tag,
                                      () => mistakeTags().some((m) => m.toLowerCase() === tag.name.toLowerCase()),
                                      'bg-rose-500/20 text-rose-300 border-rose-500/40',
                                      () => toggleMistakeTag(tag.name)
                                    )
                                  }
                                </For>
                              </div>
                            </div>
                          )}
                        </For>

                        <Show when={mistakeTags().some((t) => !reviewTags().some((rt) => rt.kind === 'mistake' && rt.name.toLowerCase() === t.toLowerCase()))}>
                          <div class="flex flex-wrap gap-1 pt-0.5">
                            <For each={mistakeTags().filter((t) => !reviewTags().some((rt) => rt.kind === 'mistake' && rt.name.toLowerCase() === t.toLowerCase()))}>
                              {(customTag) => (
                                <button
                                  type="button"
                                  onClick={() => toggleMistakeTag(customTag)}
                                  class="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] bg-rose-500/20 text-rose-300 border border-rose-500/40"
                                >
                                  <span>{customTag}</span>
                                  <X size={10} />
                                </button>
                              )}
                            </For>
                          </div>
                        </Show>

                        {renderInlineTagEditor('mistake')}

                        <div class="flex flex-wrap items-center gap-1">
                          <input
                            type="text"
                            placeholder="Add custom mistake tag..."
                            value={customMistakeInput()}
                            onInput={(e) => setCustomMistakeInput(e.currentTarget.value)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') {
                                if (e.isComposing || e.keyCode === 229) return;
                                e.preventDefault();
                                addCustomMistakeTag();
                              }
                            }}
                            class="flex-1 min-w-[120px] bg-slate-950 border border-slate-800 rounded px-2 py-1 text-[11px] text-slate-200 focus:outline-none focus:border-blue-500"
                          />
                          <div class="inline-flex rounded bg-slate-950 border border-slate-800 p-0.5 text-[10px]">
                            <button
                              type="button"
                              onClick={() => setCustomMistakeCategory('entry')}
                              class={`px-1.5 py-0.5 rounded font-medium transition-colors ${
                                customMistakeCategory() === 'entry'
                                  ? 'bg-rose-500/20 text-rose-300'
                                  : 'text-slate-400 hover:text-white'
                              }`}
                            >
                              Entry
                            </button>
                            <button
                              type="button"
                              onClick={() => setCustomMistakeCategory('exit_mgmt')}
                              class={`px-1.5 py-0.5 rounded font-medium transition-colors ${
                                customMistakeCategory() === 'exit_mgmt'
                                  ? 'bg-rose-500/20 text-rose-300'
                                  : 'text-slate-400 hover:text-white'
                              }`}
                            >
                              Exit
                            </button>
                          </div>
                          <button
                            type="button"
                            onClick={addCustomMistakeTag}
                            class="px-2 py-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-200 text-[10px] font-medium border border-slate-700"
                          >
                            + Add
                          </button>
                        </div>
                      </div>
                    </>
                  );
                })()}
                <div>
                  <label class="block text-[10px] font-semibold uppercase tracking-wider text-slate-400 mb-1">Journal Notes</label>
                  <textarea
                    rows={2}
                    placeholder="Why did I enter? What did I learn?"
                    value={noteText()}
                    onInput={(e) => setNoteText(e.currentTarget.value)}
                    class="w-full bg-slate-950 border border-slate-800 rounded-lg px-2.5 py-1.5 text-slate-200 text-xs focus:outline-none focus:border-blue-500"
                  />
                </div>
                <div class="bg-slate-950/70 border border-slate-800 rounded-xl overflow-hidden">
                  <button
                    type="button"
                    aria-expanded={structuralMfeOpen()}
                    onClick={() => setStructuralMfeOpen(!structuralMfeOpen())}
                    class="w-full flex items-center justify-between gap-2 px-2.5 py-2 text-left hover:bg-slate-900/60 transition-colors"
                  >
                    <span class="inline-flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wider text-slate-400 shrink-0">
                      <Show when={potentialMfeInput().trim().length > 0}>
                        <span class="w-1.5 h-1.5 rounded-full bg-cyan-400" />
                      </Show>
                      <span>Structural MFE</span>
                    </span>
                    <Show when={liveCapturePreview()}>
                      {(cap) => (
                        <span class="inline-flex items-center gap-1.5 text-[10px] font-mono truncate">
                          <span class="text-cyan-300">Eff {cap().effectiveMfeR.toFixed(2)}R</span>
                          <span class="text-slate-600">·</span>
                          <span
                            class={
                              cap().captureBand === 'ideal' || cap().captureBand === 'above'
                                ? 'text-emerald-300 font-bold'
                                : cap().captureBand === 'leak' || cap().captureBand === 'reversal'
                                  ? 'text-rose-400 font-bold'
                                  : 'text-slate-300'
                            }
                          >
                            {cap().captureRatioPct !== null && cap().captureBand !== 'loss'
                              ? `Capture ${cap().captureRatioPct!.toFixed(0)}%`
                              : 'Capture —'}
                          </span>
                          <span class="text-slate-600">·</span>
                          <span class="text-amber-300">Left {cap().leftOnTableR.toFixed(2)}R</span>
                          <span class="text-slate-500 ml-0.5">{structuralMfeOpen() ? '▴' : '▾'}</span>
                        </span>
                      )}
                    </Show>
                  </button>

                  <Show when={structuralMfeOpen()}>
                    <div class="px-2.5 pb-2.5 pt-1.5 space-y-2 border-t border-slate-800/70">
                      <div class="grid grid-cols-3 gap-1.5 text-[10px] font-mono">
                        <div class="bg-slate-900/70 border border-slate-800 rounded-lg px-2 py-1">
                          <div class="text-slate-500">Intra MFE</div>
                          <div class="text-cyan-300 font-semibold">+{(t().mfe_r ?? 0).toFixed(2)}R</div>
                        </div>
                        <div class="bg-slate-900/70 border border-slate-800 rounded-lg px-2 py-1" title="60m post-exit M1/M5 scan with initial SL intact">
                          <div class="text-slate-500">Post-Exit 60m</div>
                          <div class="text-sky-300 font-semibold">+{(t().post_exit_mfe_r ?? 0).toFixed(2)}R</div>
                        </div>
                        <div class="bg-slate-900/70 border border-slate-800 rounded-lg px-2 py-1">
                          <div class="text-slate-500">Left on Table</div>
                          <div class="text-amber-300 font-semibold">
                            {(liveCapturePreview()?.leftOnTableR ?? 0).toFixed(2)}R
                          </div>
                        </div>
                      </div>

                      <div class="space-y-1">
                        <div class="flex items-center justify-between">
                          <label for="potential-mfe-input" class="text-[10px] text-slate-400">
                            Manual Structural MFE (R)
                          </label>
                          <Show when={potentialMfeInput().trim().length > 0}>
                            <button
                              type="button"
                              onClick={() => setPotentialMfeInput('')}
                              class="text-[10px] text-amber-400 hover:text-amber-300"
                            >
                              Reset to Auto
                            </button>
                          </Show>
                        </div>
                        <input
                          id="potential-mfe-input"
                          type="number"
                          step="any"
                          min="0"
                          placeholder={`Auto: ${Math.max(t().mfe_r ?? 0, t().post_exit_mfe_r ?? 0).toFixed(2)}R`}
                          value={potentialMfeInput()}
                          onInput={(e) => setPotentialMfeInput(e.currentTarget.value)}
                          class={`w-full bg-slate-900 border rounded-lg px-2.5 py-1 text-slate-200 font-mono text-xs focus:outline-none ${
                            potentialMfeValidation().error
                              ? 'border-rose-500 focus:border-rose-400'
                              : 'border-slate-800 focus:border-cyan-500'
                          }`}
                        />
                        <Show when={potentialMfeValidation().error}>
                          {(err) => <p class="text-[10px] text-rose-400">{err()}</p>}
                        </Show>
                      </div>
                    </div>
                  </Show>
                </div>

                <div class="bg-slate-950/70 border border-slate-800 rounded-xl overflow-hidden">
                  <button
                    type="button"
                    aria-expanded={initialSlOpen()}
                    onClick={() => setInitialSlOpen(!initialSlOpen())}
                    class="w-full flex items-center justify-between px-2.5 py-2 text-left hover:bg-slate-900/60 transition-colors"
                  >
                    <span class="inline-flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                      <Show when={initialSlInput().trim().length > 0}>
                        <span class="w-1.5 h-1.5 rounded-full bg-amber-400" />
                      </Show>
                      <span>Initial SL Override (1R)</span>
                    </span>
                    <span class="text-[10px] font-mono text-slate-500">
                      {initialSlOpen() ? 'Hide ▴' : `$${(t().risk_r || 0).toFixed(2)} ▾`}
                    </span>
                  </button>
                  <Show when={initialSlOpen()}>
                    <div class="px-2.5 pb-2.5 pt-1 space-y-2 border-t border-slate-800/70">
                      <div class="flex items-center justify-between">
                        <label for="initial-sl-input" class="text-[10px] text-slate-400">
                          Initial Stop Loss Price
                        </label>
                        <Show when={initialSlInput().trim().length > 0}>
                          <button
                            type="button"
                            onClick={() => setInitialSlInput('')}
                            class="text-[10px] text-amber-400 hover:text-amber-300"
                          >
                            Reset to MT5 SL
                          </button>
                        </Show>
                      </div>
                      <input
                        id="initial-sl-input"
                        type="number"
                        step="any"
                        placeholder={t().sl > 0 ? `MT5 final SL: ${t().sl}` : 'Enter initial SL price...'}
                        value={initialSlInput()}
                        onInput={(e) => setInitialSlInput(e.currentTarget.value)}
                        class={`w-full bg-slate-900 border rounded-lg px-2.5 py-1 text-slate-200 font-mono text-xs focus:outline-none ${
                          initialSlValidation().error
                            ? 'border-rose-500 focus:border-rose-400'
                            : 'border-slate-800 focus:border-amber-500'
                        }`}
                      />
                      <Show when={initialSlValidation().error}>
                        {(err) => <p class="text-[10px] text-rose-400">{err()}</p>}
                      </Show>
                      <Show
                        when={initialSlPreview()}
                        fallback={
                          <p class="text-[10px] text-slate-500 font-mono">
                            Current 1R: ${(t().risk_r || 0).toFixed(2)} ({t().risk_source === 'manual_sl' ? 'Manual SL' : t().risk_source === 'sl' ? `MT5 SL ${t().sl}` : '1% Model'})
                          </p>
                        }
                      >
                        {(prev) => (
                          <p class="text-[10px] text-amber-300 font-mono">
                            Est. 1R: ${prev().est1r.toFixed(2)} • Est. R: {prev().estR >= 0 ? '+' : ''}{prev().estR.toFixed(2)}R
                          </p>
                        )}
                      </Show>
                    </div>
                  </Show>
                </div>
                  </div>
                  <div class="shrink-0 flex justify-end gap-2 pt-2.5 mt-2 border-t border-slate-800 bg-slate-900">
                    <button
                      type="button"
                      onClick={() => tradeDialogRef?.close()}
                      class="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-medium"
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      onClick={saveNote}
                      disabled={savingNote() || Boolean(initialSlValidation().error) || Boolean(potentialMfeValidation().error)}
                      class="px-4 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold disabled:opacity-50"
                    >
                      {savingNote() ? 'Saving...' : 'Save Note'}
                    </button>
                  </div>
                </div>
              </div>
            </div>
          </dialog>
        )}
      </Show>

    </div>
  );
};
