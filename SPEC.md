# Process Score, Exit Score, Capture Ratio & Behavioral Tags — Specification

> **Source context**: Adapted from the *"Критика 1R підходу Тома Хугарда"* Gemini conversation (Turns 5–6) and finalized via `/grill-me` design interview.

---

## 1. Core Design Decisions

1. **Scoring Transition (Replacing A/B/C in UI)**
   - Replace the A/B/C trade grading pickers (`Entry` / `Execution` / `Position Mgmt`) in the UI with binary **Process Score** and **Exit Score** checklists.
   - Keep legacy `entry_grade`, `execution_grade`, and `management_grade` columns in SQLite for backward-compatible fallback on historical trades.

2. **Customizable Checklists with Percentage Thresholds**
   - Store checklist criteria in SQLite (manageable via API and UI, similar to `review_tags`), seeded by default with the **5 Process** and **3 Exit** criteria from the framework.
   - Snapshot `process_score` / `process_max` and `exit_score` / `exit_max` on `trade_notes` at save time and soft-archive deleted criteria (`is_active = 0`) so editing or removing criteria never distorts historical scores.
   - **Pass / Leak thresholds**:
     - **Clean Process**: `process_score / process_max >= 0.80` (e.g., `4/5` or `5/5`).
     - **Violation**: `process_score / process_max < 0.80` (e.g., `0–3/5`).
     - **Clean Exit**: `exit_score / exit_max == 1.00` (e.g., `3/3`).
     - **Exit Leak**: `exit_score / exit_max < 1.00` (e.g., `0–2/3`).

3. **Auto Post-Exit MFE (60m + SL Invalidation) & Manual Structural MFE Override**
   - During MT5 deal sync, automatically scan M1 (fallback M5) bars for **60 minutes after trade close**, stopping early if price crosses the trade's initial SL (so post-exit continuation only counts if the original stop would have survived).
   - Provide an optional manual **Structural MFE (R)** override (`potential_mfe_r`) in the Journal Modal (similar to `initial_sl`).
   - **Effective MFE (R)** precedence:
     1. Manual `potential_mfe_r` (when set)
     2. `max(intra_mfe_r, post_exit_mfe_r)`
     3. Fallback to `intra_mfe_r`
   - **Formulas**:
     - `Capture Ratio (%) = (r_multiple / effective_mfe_r) * 100` (when `effective_mfe_r > 0`)
       - `65–85%`: Ideal intraday capture
       - `< 40%`: Red-flag early exit / tight BE leak
       - `r_multiple <= 0` with high `effective_mfe_r` (`>= 1.0R`): Overheld target / reversal
     - `Left on Table (R) = max(0, effective_mfe_r - r_multiple)` (displayed per trade and aggregated specifically for Exit Leak trades).

4. **Tags Taxonomy & Language**
   - Keep **English** across the app and tag presets.
   - Retain existing technical exit tags (`TP`, `SL`, `BE+`, `BE-`, `Trailing`, `Manual`, `Partial TP`, `Time Exit`) and seed the new behavioral tags:
     - `exit`: `Clean Exit`
     - `mistake` (`entry`): `FOMO Reaction`, `Counter-Impulse`, `Mid-Range`, `Bad Timing`
     - `mistake` (`exit_mgmt`): `Tight BE`, `Fear Exit`, `Overheld Target`

5. **Process × Outcome Matrix, 3-Number R Summary & Global `System Only` Filter**
   - Track unreviewed trades in a separate **`unscored`** bucket so `Clean Process R` only reflects verified clean trades.
   - **Classification**:
     - **Scored trades** (have `process_score` / `process_max > 0`): use Process Score alone — `clean` if `process_score / process_max >= 0.80`, else `violation`.
     - **Unscored legacy trades**: `violation` if any mistake tag is present or legacy `C` grade; `clean` if legacy `A`/`B` with no mistake tags; otherwise `unscored`.
   - **Global `System Only` Filter (`GlobalFilterBar.tsx` + `filters.py`)**: upgrade `exclude_mistakes` / `System Only` to exclude **Violations** (`Process Score < 80%` or unscored legacy mistake tags / `C` grades) so the entire dashboard recalculates on verified disciplined trades.
   - **3-Number Summary**: `Total P&L (R)`, `Clean Process (R)`, `Cost of Violations (R)` (+ `Unscored` count & R).
   - **Entry × Exit Diagnostic**: Highlight `Clean Entry + Exit Leak` trades and total `Left on Table (R)` across exit-leak trades.

6. **Breakeven (`0R`) & Tight-BE Auto-Detector**
   - Separate `0R` / scratch trades (`|r_multiple| <= 0.15`) in `audit_stats.exit_audit` so scratch exits are visible apart from full losses.
   - Auto-flag **Tight-BE Leaks** when a scratch/BE trade (`|r_multiple| <= 0.15`) subsequently reaches `post_exit_mfe_r >= 2.0` (with initial SL intact during the 60m post-exit scan), exposing count, %, and total missed R.

7. **UI Integration (Existing Views)**
   - **Journal Modal (`TradesTable.tsx`)**: Process & Exit binary checklists with tooltips + inline `Manage Checklists` editor, live `Clean`/`Violation` and `Clean Exit`/`Exit Leak` badges, `Structural MFE (R)` override showing auto intra + 60m post-exit MFE and live Capture Ratio / Left on Table, updated tag chips.
   - **Trades Table & Playbook Tab (`TradesTable.tsx`)**: Replace `Grade` column with `Process` (`4/5`) and `Exit` (`3/3`) badges; add optional `Capture %` and `Left (R)` columns; replace A/B/C filter with `All` / `Clean Process` / `Violation` / `Exit Leak` / `Unscored`; update CSV export and Playbook score breakdown.
   - **Benchmark / Audit Panel (`BenchmarkPanel.tsx`)**: Add 3-Number R Summary strip above the 2×2 Matrix, show `Unscored` bucket, and add the `Entry × Exit Leak` diagnostic card (`Clean Entry + Exit Leak`, `Left on Table R`, and `0R` / Tight-BE Auto-Detector).
   - **Excursion Panel (`ExcursionPanel.tsx`)**: Use `effective_mfe_r`, display Capture Ratio target bands (`65–85%` ideal / `< 40%` leak), and add `Left (R)` to scorecard and trade summary table.

8. **Explicitly Excluded / Deferred**
   - **Excluded**: Automatic Session Danger-Window flagging (rely on `Session Timing` checklist item + `Bad Timing` tag to avoid broker timezone/DST complexity).
   - **Deferred to `TODO.md`**: Pre-Entry Plan field, Market Regime (`Trend` vs. `Range`), Pyramiding / Averaging-Down cluster analytics, Fat-Tail & Fixed `+1R` Cap counterfactual, and 30-Trade Block Audit view.

---

## 2. Database Schema Changes (`v7` Migration)

Target file: `backend/infrastructure/db/migrations.py`

### New Tables
- **`review_criteria`**:
  - `id INTEGER PRIMARY KEY AUTOINCREMENT`
  - `kind TEXT NOT NULL` (`'process'` | `'exit'`)
  - `name TEXT NOT NULL`
  - `name_lower TEXT NOT NULL`
  - `description TEXT DEFAULT ''`
  - `sort_order INTEGER DEFAULT 0`
  - `is_active INTEGER DEFAULT 1`
  - `is_default INTEGER DEFAULT 0`
  - `created_at INTEGER DEFAULT 0`
  - `UNIQUE(kind, name_lower)`
- **`trade_note_checks`**:
  - `ticket INTEGER NOT NULL`
  - `criterion_id INTEGER NOT NULL`
  - `passed INTEGER NOT NULL DEFAULT 0`
  - `PRIMARY KEY (ticket, criterion_id)`
  - `FOREIGN KEY (ticket) REFERENCES trade_notes(ticket) ON DELETE CASCADE`
  - `FOREIGN KEY (criterion_id) REFERENCES review_criteria(id) ON DELETE CASCADE`

### Altered Tables
- **`trade_notes`**: add `process_score INTEGER`, `process_max INTEGER`, `exit_score INTEGER`, `exit_max INTEGER`, `potential_mfe_r REAL`.
- **`deals`**: add `post_exit_mfe_price REAL DEFAULT 0.0`, `post_exit_mfe_pips REAL DEFAULT 0.0`, `post_exit_mfe_amount REAL DEFAULT 0.0`, `post_exit_mfe_r REAL DEFAULT 0.0`.

### Default Seeded Criteria (`v7`)
**Process (5):**
1. `Working Space (Exit-First)` — Opposing target level identified with enough room before entry?
2. `Entry, Not Reaction` — Waited for pullback, base hold, and active initiative instead of chasing first impulse?
3. `50% Impulse Rule` — Entered with active vector (20–30% pullback) or after confirmed >50% break of prior impulse?
4. `Clean Location` — Outside mid-range and outside two-sided overlapping chop?
5. `Session Timing` — Opened in active window (after first 10–15m open, outside lunch chop & thin evening)?

**Exit (3):**
1. `Stop Outside Base Buffer` — Kept stop beyond M5 structural extreme (+ buffer) until a new base formed?
2. `Structure-Based Exit` — Exited at marked opposing level or confirmed initiative break (>50%), not P&L fear?
3. `Volume Discipline` — Held planned size to target without panic partial cuts at +0.8R–1R?

---

## 3. API & Analytics Surface

- **Criteria CRUD (`/api/criteria`)**: `GET`, `POST`, `PATCH /api/criteria/{id}`, `DELETE /api/criteria/{id}` (soft-archive).
- **Trade Notes (`POST /api/trades/note`)**: accepts `process_checks: dict[int, bool] | None`, `exit_checks: dict[int, bool] | None`, `potential_mfe_r: float | None`.
- **Portfolio (`GET /api/portfolio`)**:
  - Per-trade fields: `process_score`, `process_max`, `exit_score`, `exit_max`, `process_checks`, `exit_checks`, `post_exit_mfe_r`, `potential_mfe_r`, `effective_mfe_r`, `capture_ratio_pct`, `capture_band`, `left_on_table_r`.
  - `audit_stats.process_matrix`: 4 quadrants + `unscored` + `summary` (`total_r`, `clean_process_r`, `violation_cost_r`, `unscored_r`, `reviewed_count`, `total_count`).
  - `audit_stats.exit_audit`: `clean_exit`, `exit_leak`, `unscored`, `clean_entry_exit_leak` (count, pct, realized R, `left_on_table_r`), average capture ratios, and red-flag count (`< 40%`).
  - `excursion_stats`: `effective_capture_ratio_pct`, `total_left_on_table_r`, and per-trade effective MFE / capture fields.

---

## 4. Verification Gates

- **Backend**: `python -m pytest backend/tests`, `ruff check backend`, `mypy backend`
- **Frontend**: `npm test`, `npm run typecheck`, `npm run lint`, `npm run build`
- **Visual**: Verify Journal Modal, Trades Table, Benchmark/Audit Panel, and Excursion Panel on `http://127.0.0.1:8000`
- **Specs**: Update `specs/database.md`, `specs/backend.md`, and `specs/frontend.md` upon implementation.
