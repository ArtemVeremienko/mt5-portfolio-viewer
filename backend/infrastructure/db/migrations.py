from __future__ import annotations

import sqlite3
import time
from collections.abc import Callable

LATEST_SCHEMA_VERSION = 7

VALID_TAG_KINDS = frozenset({"setup", "exit", "mistake"})
VALID_MISTAKE_CATEGORIES = frozenset({"entry", "exit_mgmt"})
VALID_CRITERIA_KINDS = frozenset({"process", "exit"})

DEFAULT_PROCESS_CRITERIA: tuple[tuple[str, str, int], ...] = (
    (
        "Working Space (Exit-First)",
        "Opposing target level identified with enough room before entry?",
        1,
    ),
    (
        "Entry, Not Reaction",
        "Waited for pullback, base hold, and active initiative instead of chasing first impulse?",
        2,
    ),
    (
        "50% Impulse Rule",
        "Entered with active vector (20-30% pullback) or after confirmed >50% break of prior impulse?",
        3,
    ),
    (
        "Clean Location",
        "Outside mid-range and outside two-sided overlapping chop?",
        4,
    ),
    (
        "Session Timing",
        "Opened in active window (after first 10-15m open, outside lunch chop & thin evening)?",
        5,
    ),
)

DEFAULT_EXIT_CRITERIA: tuple[tuple[str, str, int], ...] = (
    (
        "Stop Outside Base Buffer",
        "Kept stop beyond M5 structural extreme (+ buffer) until a new base formed?",
        1,
    ),
    (
        "Structure-Based Exit",
        "Exited at marked opposing level or confirmed initiative break (>50%), not P&L fear?",
        2,
    ),
    (
        "Volume Discipline",
        "Held planned size to target without panic partial cuts at +0.8R-1R?",
        3,
    ),
)

DEFAULT_V7_EXIT_TAGS: tuple[str, ...] = ("Clean Exit",)
DEFAULT_V7_ENTRY_MISTAKES: tuple[str, ...] = (
    "FOMO Reaction",
    "Counter-Impulse",
    "Mid-Range",
    "Bad Timing",
)
DEFAULT_V7_EXIT_MISTAKES: tuple[str, ...] = (
    "Tight BE",
    "Fear Exit",
    "Overheld Target",
)

DEFAULT_EXIT_TAG_PRESETS = (
    "TP",
    "SL",
    "BE+",
    "BE-",
    "Trailing",
    "Manual",
    "Partial TP",
    "Time Exit",
)
DEFAULT_ENTRY_MISTAKE_PRESETS = (
    "FOMO",
    "Chased",
    "Early Entry",
    "Counter-Trend",
    "No Setup",
)
DEFAULT_EXIT_MISTAKE_PRESETS = (
    "Moved SL",
    "Early Exit",
    "Hesitated",
    "Oversized",
    "Revenge",
)


def parse_tag_list(raw: str | None) -> list[str]:
    """Parse a comma-separated tag list preserving order and deduplicating case-insensitively."""
    if not raw:
        return []
    seen: set[str] = set()
    out: list[str] = []
    for part in str(raw).split(","):
        trimmed = part.strip()
        if not trimmed:
            continue
        key = trimmed.lower()
        if key not in seen:
            seen.add(key)
            out.append(trimmed)
    return out


def normalize_tag_category(kind: str, category: str | None) -> str:
    """Normalize category for mistake tags; non-mistake tags always have an empty category."""
    if kind != "mistake":
        return ""
    cat = (category or "").strip().lower()
    return cat if cat in VALID_MISTAKE_CATEGORIES else "entry"


def register_tag_cursor(
    cursor: sqlite3.Cursor,
    kind: str,
    name: str,
    category: str = "",
    is_default: int = 0,
) -> int | None:
    """Insert a review tag if absent and return its tag ID."""
    trimmed = (name or "").strip()
    if not trimmed or kind not in VALID_TAG_KINDS:
        return None
    cat = normalize_tag_category(kind, category)
    name_lower = trimmed.lower()
    cursor.execute(
        """
        INSERT OR IGNORE INTO review_tags (kind, name, name_lower, category, is_default, created_at)
        VALUES (?, ?, ?, ?, ?, ?)
        """,
        (kind, trimmed, name_lower, cat, is_default, int(time.time())),
    )
    row = cursor.execute(
        "SELECT id FROM review_tags WHERE kind = ? AND name_lower = ?",
        (kind, name_lower),
    ).fetchone()
    return int(row["id"]) if row else None


def _migrate_v1(cursor: sqlite3.Cursor) -> None:
    """Initial schema creation + legacy column backfills."""
    cursor.execute(
        """
        CREATE TABLE IF NOT EXISTS accounts (
            login INTEGER PRIMARY KEY,
            broker TEXT,
            name TEXT,
            server TEXT,
            currency TEXT DEFAULT 'USD',
            leverage INTEGER DEFAULT 100,
            balance REAL DEFAULT 0.0,
            equity REAL DEFAULT 0.0,
            margin REAL DEFAULT 0.0,
            free_margin REAL DEFAULT 0.0,
            margin_level REAL DEFAULT 0.0,
            is_demo INTEGER DEFAULT 1,
            last_synced_at INTEGER
        )
        """
    )
    cursor.execute(
        """
        CREATE TABLE IF NOT EXISTS deals (
            ticket INTEGER PRIMARY KEY,
            order_id INTEGER,
            account_id INTEGER,
            time INTEGER,
            time_msc INTEGER,
            type INTEGER,
            entry INTEGER,
            symbol TEXT,
            volume REAL,
            price REAL,
            profit REAL,
            swap REAL,
            commission REAL,
            sl REAL,
            tp REAL,
            open_time INTEGER,
            open_price REAL,
            comment TEXT,
            magic INTEGER DEFAULT 0,
            risk_r REAL,
            r_multiple REAL,
            mae_price REAL DEFAULT 0.0,
            mfe_price REAL DEFAULT 0.0,
            mae_pips REAL DEFAULT 0.0,
            mfe_pips REAL DEFAULT 0.0,
            mae_amount REAL DEFAULT 0.0,
            mfe_amount REAL DEFAULT 0.0,
            mae_r REAL DEFAULT 0.0,
            mfe_r REAL DEFAULT 0.0,
            FOREIGN KEY(account_id) REFERENCES accounts(login)
        )
        """
    )

    existing_deal_cols = {
        row[1] for row in cursor.execute("PRAGMA table_info(deals)").fetchall()
    }
    legacy_deal_cols = (
        ("mae_price", "REAL DEFAULT 0.0"),
        ("mfe_price", "REAL DEFAULT 0.0"),
        ("mae_pips", "REAL DEFAULT 0.0"),
        ("mfe_pips", "REAL DEFAULT 0.0"),
        ("mae_amount", "REAL DEFAULT 0.0"),
        ("mfe_amount", "REAL DEFAULT 0.0"),
        ("mae_r", "REAL DEFAULT 0.0"),
        ("mfe_r", "REAL DEFAULT 0.0"),
        ("magic", "INTEGER DEFAULT 0"),
    )
    for col_name, col_def in legacy_deal_cols:
        if col_name not in existing_deal_cols:
            cursor.execute(f"ALTER TABLE deals ADD COLUMN {col_name} {col_def}")

    cursor.execute(
        """
        CREATE TABLE IF NOT EXISTS equity_snapshots (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            account_id INTEGER,
            timestamp INTEGER,
            balance REAL,
            equity REAL,
            growth_pct REAL,
            drawdown_pct REAL,
            cumulative_r REAL,
            FOREIGN KEY(account_id) REFERENCES accounts(login)
        )
        """
    )
    cursor.execute(
        """
        CREATE TABLE IF NOT EXISTS trade_notes (
            ticket INTEGER PRIMARY KEY,
            account_id INTEGER,
            note TEXT DEFAULT '',
            setup_tag TEXT DEFAULT '',
            mistake_tag TEXT DEFAULT '',
            exit_tag TEXT DEFAULT '',
            entry_grade TEXT DEFAULT '',
            execution_grade TEXT DEFAULT '',
            management_grade TEXT DEFAULT '',
            updated_at INTEGER DEFAULT 0
        )
        """
    )
    existing_note_cols = {
        row[1] for row in cursor.execute("PRAGMA table_info(trade_notes)").fetchall()
    }
    for col_name, col_def in (
        ("exit_tag", "TEXT DEFAULT ''"),
        ("entry_grade", "TEXT DEFAULT ''"),
        ("execution_grade", "TEXT DEFAULT ''"),
        ("management_grade", "TEXT DEFAULT ''"),
    ):
        if col_name not in existing_note_cols:
            cursor.execute(f"ALTER TABLE trade_notes ADD COLUMN {col_name} {col_def}")

    cursor.execute(
        """
        CREATE TABLE IF NOT EXISTS trade_candles (
            ticket INTEGER NOT NULL,
            timeframe TEXT NOT NULL,
            candles_json TEXT NOT NULL,
            cached_at INTEGER DEFAULT 0,
            PRIMARY KEY (ticket, timeframe)
        )
        """
    )
    cursor.execute(
        """
        CREATE TABLE IF NOT EXISTS review_tags (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            kind TEXT NOT NULL,
            name TEXT NOT NULL,
            name_lower TEXT NOT NULL,
            category TEXT DEFAULT '',
            is_default INTEGER DEFAULT 0,
            created_at INTEGER DEFAULT 0,
            UNIQUE(kind, name_lower)
        )
        """
    )


def _migrate_v2(cursor: sqlite3.Cursor) -> None:
    """Create performance indexes on deals, snapshots, notes, and tags."""
    cursor.execute("CREATE INDEX IF NOT EXISTS idx_deals_acc_time ON deals(account_id, time)")
    cursor.execute(
        "CREATE INDEX IF NOT EXISTS idx_deals_acc_entry_time ON deals(account_id, entry, time)"
    )
    cursor.execute("CREATE INDEX IF NOT EXISTS idx_deals_symbol ON deals(account_id, symbol)")
    cursor.execute(
        "CREATE INDEX IF NOT EXISTS idx_snapshots_acc_time ON equity_snapshots(account_id, timestamp)"
    )
    cursor.execute("CREATE INDEX IF NOT EXISTS idx_notes_acc ON trade_notes(account_id)")
    cursor.execute("CREATE INDEX IF NOT EXISTS idx_review_tags_kind ON review_tags(kind)")


def _migrate_v3(cursor: sqlite3.Cursor) -> None:
    """Normalize review_tags presets and create trade_note_tags join table."""
    cursor.execute(
        """
        CREATE TABLE IF NOT EXISTS trade_note_tags (
            ticket INTEGER NOT NULL,
            tag_id INTEGER NOT NULL,
            PRIMARY KEY (ticket, tag_id),
            FOREIGN KEY(ticket) REFERENCES trade_notes(ticket) ON DELETE CASCADE,
            FOREIGN KEY(tag_id) REFERENCES review_tags(id) ON DELETE CASCADE
        )
        """
    )
    cursor.execute("CREATE INDEX IF NOT EXISTS idx_trade_note_tags_tag ON trade_note_tags(tag_id)")

    for preset in DEFAULT_EXIT_TAG_PRESETS:
        register_tag_cursor(cursor, "exit", preset, "", is_default=1)
    for preset in DEFAULT_ENTRY_MISTAKE_PRESETS:
        register_tag_cursor(cursor, "mistake", preset, "entry", is_default=1)
    for preset in DEFAULT_EXIT_MISTAKE_PRESETS:
        register_tag_cursor(cursor, "mistake", preset, "exit_mgmt", is_default=1)

    rows = cursor.execute(
        "SELECT ticket, setup_tag, exit_tag, mistake_tag FROM trade_notes"
    ).fetchall()
    for row in rows:
        ticket = int(row["ticket"])
        setup_val = (row["setup_tag"] or "").strip()
        if setup_val:
            setup_id = register_tag_cursor(cursor, "setup", setup_val, "", is_default=0)
            if setup_id is not None:
                cursor.execute(
                    "INSERT OR IGNORE INTO trade_note_tags (ticket, tag_id) VALUES (?, ?)",
                    (ticket, setup_id),
                )
        exit_val = (row["exit_tag"] or "").strip()
        if exit_val:
            exit_id = register_tag_cursor(cursor, "exit", exit_val, "", is_default=0)
            if exit_id is not None:
                cursor.execute(
                    "INSERT OR IGNORE INTO trade_note_tags (ticket, tag_id) VALUES (?, ?)",
                    (ticket, exit_id),
                )
        for m_val in parse_tag_list(row["mistake_tag"]):
            tag_id = register_tag_cursor(cursor, "mistake", m_val, "entry", is_default=0)
            if tag_id is not None:
                cursor.execute(
                    "INSERT OR IGNORE INTO trade_note_tags (ticket, tag_id) VALUES (?, ?)",
                    (ticket, tag_id),
                )


def _migrate_v4(cursor: sqlite3.Cursor) -> None:
    """Account-scoped deals PK, full setup/exit tag normalization, and trade_candles compression/TTL."""
    # 1. Rebuild deals with PRIMARY KEY (account_id, ticket)
    cursor.execute(
        """
        CREATE TABLE IF NOT EXISTS deals_new (
            ticket INTEGER NOT NULL,
            order_id INTEGER,
            account_id INTEGER NOT NULL,
            time INTEGER,
            time_msc INTEGER,
            type INTEGER,
            entry INTEGER,
            symbol TEXT,
            volume REAL,
            price REAL,
            profit REAL,
            swap REAL,
            commission REAL,
            sl REAL,
            tp REAL,
            open_time INTEGER,
            open_price REAL,
            comment TEXT,
            magic INTEGER DEFAULT 0,
            risk_r REAL,
            r_multiple REAL,
            mae_price REAL DEFAULT 0.0,
            mfe_price REAL DEFAULT 0.0,
            mae_pips REAL DEFAULT 0.0,
            mfe_pips REAL DEFAULT 0.0,
            mae_amount REAL DEFAULT 0.0,
            mfe_amount REAL DEFAULT 0.0,
            mae_r REAL DEFAULT 0.0,
            mfe_r REAL DEFAULT 0.0,
            PRIMARY KEY (account_id, ticket),
            FOREIGN KEY(account_id) REFERENCES accounts(login)
        )
        """
    )
    cursor.execute(
        """
        INSERT OR IGNORE INTO deals_new (
            ticket, order_id, account_id, time, time_msc, type, entry, symbol,
            volume, price, profit, swap, commission, sl, tp, open_time, open_price,
            comment, magic, risk_r, r_multiple,
            mae_price, mfe_price, mae_pips, mfe_pips, mae_amount, mfe_amount, mae_r, mfe_r
        )
        SELECT
            ticket, order_id, COALESCE(account_id, 0), time, time_msc, type, entry, symbol,
            volume, price, profit, swap, commission, sl, tp, open_time, open_price,
            comment, magic, risk_r, r_multiple,
            mae_price, mfe_price, mae_pips, mfe_pips, mae_amount, mfe_amount, mae_r, mfe_r
        FROM deals
        """
    )
    cursor.execute("DROP TABLE deals")
    cursor.execute("ALTER TABLE deals_new RENAME TO deals")
    cursor.execute("CREATE INDEX IF NOT EXISTS idx_deals_acc_time ON deals(account_id, time)")
    cursor.execute(
        "CREATE INDEX IF NOT EXISTS idx_deals_acc_entry_time ON deals(account_id, entry, time)"
    )
    cursor.execute("CREATE INDEX IF NOT EXISTS idx_deals_symbol ON deals(account_id, symbol)")
    cursor.execute("CREATE INDEX IF NOT EXISTS idx_deals_ticket ON deals(ticket)")

    # 2. Backfill setup & exit tags from trade_notes into trade_note_tags
    rows = cursor.execute(
        "SELECT ticket, setup_tag, exit_tag FROM trade_notes"
    ).fetchall()
    for row in rows:
        ticket = int(row["ticket"])
        setup_val = (row["setup_tag"] or "").strip()
        if setup_val:
            setup_id = register_tag_cursor(cursor, "setup", setup_val, "", is_default=0)
            if setup_id is not None:
                cursor.execute(
                    "INSERT OR IGNORE INTO trade_note_tags (ticket, tag_id) VALUES (?, ?)",
                    (ticket, setup_id),
                )
        exit_val = (row["exit_tag"] or "").strip()
        if exit_val:
            exit_id = register_tag_cursor(cursor, "exit", exit_val, "", is_default=0)
            if exit_id is not None:
                cursor.execute(
                    "INSERT OR IGNORE INTO trade_note_tags (ticket, tag_id) VALUES (?, ?)",
                    (ticket, exit_id),
                )

    # 3. Add candles_blob column & cached_at index to trade_candles
    candle_cols = {
        row[1] for row in cursor.execute("PRAGMA table_info(trade_candles)").fetchall()
    }
    if "candles_blob" not in candle_cols:
        cursor.execute("ALTER TABLE trade_candles ADD COLUMN candles_blob BLOB")
    cursor.execute(
        "CREATE INDEX IF NOT EXISTS idx_trade_candles_cached_at ON trade_candles(cached_at)"
    )


def _migrate_v5(cursor: sqlite3.Cursor) -> None:
    """Create symbol_candles table for broad historical OHLC caching."""
    cursor.execute(
        """
        CREATE TABLE IF NOT EXISTS symbol_candles (
            symbol TEXT NOT NULL,
            timeframe TEXT NOT NULL,
            from_ts INTEGER NOT NULL,
            to_ts INTEGER NOT NULL,
            candles_blob BLOB NOT NULL,
            cached_at INTEGER NOT NULL,
            PRIMARY KEY (symbol, timeframe)
        )
        """
    )


def _migrate_v6(cursor: sqlite3.Cursor) -> None:
    """Add manual initial_sl and cached initial_risk_r override columns to trade_notes."""
    note_cols = {
        row[1] for row in cursor.execute("PRAGMA table_info(trade_notes)").fetchall()
    }
    if "initial_sl" not in note_cols:
        cursor.execute("ALTER TABLE trade_notes ADD COLUMN initial_sl REAL DEFAULT NULL")
    if "initial_risk_r" not in note_cols:
        cursor.execute("ALTER TABLE trade_notes ADD COLUMN initial_risk_r REAL DEFAULT NULL")


def _migrate_v7(cursor: sqlite3.Cursor) -> None:
    """Add review_criteria, trade_note_checks, Process/Exit snapshots, potential_mfe_r, post_exit_mfe, and v7 behavioral tags."""
    cursor.execute(
        """
        CREATE TABLE IF NOT EXISTS review_criteria (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            kind TEXT NOT NULL,
            name TEXT NOT NULL,
            name_lower TEXT NOT NULL,
            description TEXT DEFAULT '',
            sort_order INTEGER DEFAULT 0,
            is_active INTEGER DEFAULT 1,
            is_default INTEGER DEFAULT 0,
            created_at INTEGER DEFAULT 0,
            UNIQUE(kind, name_lower)
        )
        """
    )
    cursor.execute(
        "CREATE INDEX IF NOT EXISTS idx_review_criteria_kind_active ON review_criteria(kind, is_active, sort_order)"
    )

    cursor.execute(
        """
        CREATE TABLE IF NOT EXISTS trade_note_checks (
            ticket INTEGER NOT NULL,
            criterion_id INTEGER NOT NULL,
            passed INTEGER NOT NULL DEFAULT 0,
            PRIMARY KEY (ticket, criterion_id),
            FOREIGN KEY (ticket) REFERENCES trade_notes(ticket) ON DELETE CASCADE,
            FOREIGN KEY (criterion_id) REFERENCES review_criteria(id) ON DELETE CASCADE
        )
        """
    )
    cursor.execute(
        "CREATE INDEX IF NOT EXISTS idx_trade_note_checks_criterion ON trade_note_checks(criterion_id)"
    )

    note_cols = {
        row[1] for row in cursor.execute("PRAGMA table_info(trade_notes)").fetchall()
    }
    for col_name, col_def in (
        ("process_score", "INTEGER DEFAULT NULL"),
        ("process_max", "INTEGER DEFAULT NULL"),
        ("exit_score", "INTEGER DEFAULT NULL"),
        ("exit_max", "INTEGER DEFAULT NULL"),
        ("potential_mfe_r", "REAL DEFAULT NULL"),
    ):
        if col_name not in note_cols:
            cursor.execute(f"ALTER TABLE trade_notes ADD COLUMN {col_name} {col_def}")

    deal_cols = {
        row[1] for row in cursor.execute("PRAGMA table_info(deals)").fetchall()
    }
    for col_name, col_def in (
        ("post_exit_mfe_price", "REAL DEFAULT 0.0"),
        ("post_exit_mfe_pips", "REAL DEFAULT 0.0"),
        ("post_exit_mfe_amount", "REAL DEFAULT 0.0"),
        ("post_exit_mfe_r", "REAL DEFAULT 0.0"),
    ):
        if col_name not in deal_cols:
            cursor.execute(f"ALTER TABLE deals ADD COLUMN {col_name} {col_def}")

    now_ts = int(time.time())
    for name, desc, sort_order in DEFAULT_PROCESS_CRITERIA:
        cursor.execute(
            """
            INSERT OR IGNORE INTO review_criteria (
                kind, name, name_lower, description, sort_order, is_active, is_default, created_at
            ) VALUES ('process', ?, ?, ?, ?, 1, 1, ?)
            """,
            (name, name.lower(), desc, sort_order, now_ts),
        )
    for name, desc, sort_order in DEFAULT_EXIT_CRITERIA:
        cursor.execute(
            """
            INSERT OR IGNORE INTO review_criteria (
                kind, name, name_lower, description, sort_order, is_active, is_default, created_at
            ) VALUES ('exit', ?, ?, ?, ?, 1, 1, ?)
            """,
            (name, name.lower(), desc, sort_order, now_ts),
        )

    for tag in DEFAULT_V7_EXIT_TAGS:
        register_tag_cursor(cursor, "exit", tag, "", is_default=1)
    for tag in DEFAULT_V7_ENTRY_MISTAKES:
        register_tag_cursor(cursor, "mistake", tag, "entry", is_default=1)
    for tag in DEFAULT_V7_EXIT_MISTAKES:
        register_tag_cursor(cursor, "mistake", tag, "exit_mgmt", is_default=1)


_MIGRATIONS: tuple[tuple[int, Callable[[sqlite3.Cursor], None]], ...] = (
    (1, _migrate_v1),
    (2, _migrate_v2),
    (3, _migrate_v3),
    (4, _migrate_v4),
    (5, _migrate_v5),
    (6, _migrate_v6),
    (7, _migrate_v7),
)


def run_migrations(conn: sqlite3.Connection) -> None:
    """Apply pending versioned SQLite migrations tracked by PRAGMA user_version."""
    current_version = int(conn.execute("PRAGMA user_version;").fetchone()[0])
    cursor = conn.cursor()
    for version, migration_fn in _MIGRATIONS:
        if current_version < version:
            migration_fn(cursor)
            cursor.execute(f"PRAGMA user_version = {version};")
            current_version = version
