# TODO

## Closed History Table Improvements (`frontend/src/components/TradesTable.tsx`)

### 1. Canonical Trader-First Column Order
Reorder columns in `Closed History` so core trade identity and review/outcome columns are in a clean, scannable sequence ending with `Net Profit`, `R-Multiple`, `Comment`, and `Journal`:

1. `Symbol` *(visible by default)*
2. `Type` *(visible by default)*
3. `Lots` *(visible by default)*
4. `Open Time` *(visible by default)*
5. `Close Time` *(hidden by default)*
6. `Dur.` *(visible by default)*
7. `Open` *(hidden by default)*
8. `Close` *(hidden by default)*
9. `SL` *(hidden by default)*
10. `TP` *(hidden by default)*
11. `Pips` *(hidden by default)*
12. `Swap` *(hidden by default)*
13. `Comm.` *(hidden by default)*
14. `MAE` *(hidden by default)*
15. `MFE` *(hidden by default)*
16. `Ticket` *(hidden by default)*
17. `Net Profit` *(visible by default)*
18. `R-Multiple` *(visible by default)*
19. `Comment` *(visible by default)*
20. `Journal` *(visible by default)*

### 2. Configurable Column Visibility (`localStorage`)
- Add a **Columns** popover button in the `Closed History` toolbar with per-column visibility checkboxes and a **Reset to Default** action.
- Persist visible column keys in `localStorage` (e.g., `tradesTable.visibleColumns`).
- **CSV Export** (`exportCsv`) continues to export all fields regardless of UI column visibility.
- Ensure the empty-state `<td colspan={...}>` dynamically matches the count of currently visible columns.

---

## Process, Exit & Asymmetric Management — Next Iteration Ideas

Deferred from the `/grill-me` design session ([SPEC.md](./SPEC.md)):

### 1. Journal Metadata: Pre-Entry Plan & Market Regime
- **Pre-Entry Plan**: Dedicated 1-line field on `trade_notes` (*"Where is the opposing level & who holds initiative?"*) separate from post-trade review notes.
- **Market Regime**: `Trend / Impulse` vs. `Range / Balance` toggle on `trade_notes` so Playbook and Exit Audit can compare Capture Ratio and Left-on-Table separately for trend days (e.g., DAX40) vs. mean-reverting ranges (e.g., EUR/USD).

### 2. Pyramiding / Scaling-In Cluster Analytics
- Detect overlapping same-symbol, same-direction positions and group them into a **Trade Campaign / Cluster**.
- Flag **Averaging Down** (adding while in drawdown — hard rule violation) vs. **Valid Pyramiding** (adding in profit).
- Compare **Equal (`1 + 1`)** vs. **Reduced (`1 + 0.5`)** add-on geometry and combined campaign R.

### 3. Fat-Tail Contribution & Fixed `+1R` Cap Counterfactual
- Show what percentage of total R comes from the top 10–15% of winning trades/days.
- Overlay a counterfactual **"What if capped at +1R?"** equity curve/expectancy comparison against actual uncapped exits.

### 4. 30-Trade Block Audit View
- Group trade history into sequential **30-trade blocks** (or weekly blocks) plotting Process Score %, Violation Cost R, Exit Leak %, and Left-on-Table R block-over-block for a fast 15-minute weekly audit.
