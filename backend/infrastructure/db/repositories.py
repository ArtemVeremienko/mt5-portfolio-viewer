from __future__ import annotations

import json
import sqlite3
import time
import zlib
from typing import Any

from backend.infrastructure.db.migrations import (
    VALID_CRITERIA_KINDS,
    VALID_TAG_KINDS,
    normalize_tag_category,
    parse_tag_list,
    register_tag_cursor,
)


class AccountRepository:
    def __init__(self, conn: sqlite3.Connection) -> None:
        self._conn = conn

    def upsert(self, account_data: dict[str, Any]) -> None:
        self._conn.execute(
            """
            INSERT INTO accounts (
                login, broker, name, server, currency, leverage,
                balance, equity, margin, free_margin, margin_level, is_demo, last_synced_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            ON CONFLICT(login) DO UPDATE SET
                broker=excluded.broker,
                name=excluded.name,
                server=excluded.server,
                currency=excluded.currency,
                leverage=excluded.leverage,
                balance=excluded.balance,
                equity=excluded.equity,
                margin=excluded.margin,
                free_margin=excluded.free_margin,
                margin_level=excluded.margin_level,
                is_demo=excluded.is_demo,
                last_synced_at=excluded.last_synced_at
            """,
            (
                account_data.get("login"),
                account_data.get("broker", ""),
                account_data.get("name", ""),
                account_data.get("server", ""),
                account_data.get("currency", "USD"),
                account_data.get("leverage", 100),
                account_data.get("balance", 0.0),
                account_data.get("equity", 0.0),
                account_data.get("margin", 0.0),
                account_data.get("free_margin", 0.0),
                account_data.get("margin_level", 0.0),
                account_data.get("is_demo", 1),
                account_data.get("last_synced_at", int(time.time())),
            ),
        )

    def get_all(self) -> list[dict[str, Any]]:
        rows = self._conn.execute(
            "SELECT * FROM accounts ORDER BY last_synced_at DESC"
        ).fetchall()
        return [dict(r) for r in rows]

    def get_by_login(self, login: int) -> dict[str, Any] | None:
        row = self._conn.execute(
            "SELECT * FROM accounts WHERE login = ?", (login,)
        ).fetchone()
        return dict(row) if row else None


class DealRepository:
    def __init__(self, conn: sqlite3.Connection) -> None:
        self._conn = conn

    def upsert_many(self, deals: list[dict[str, Any]]) -> None:
        if not deals:
            return
        self._conn.executemany(
            """
            INSERT INTO deals (
                ticket, order_id, account_id, time, time_msc, type, entry, symbol,
                volume, price, profit, swap, commission, sl, tp, open_time, open_price,
                comment, magic, risk_r, r_multiple,
                mae_price, mfe_price, mae_pips, mfe_pips, mae_amount, mfe_amount, mae_r, mfe_r,
                post_exit_mfe_price, post_exit_mfe_pips, post_exit_mfe_amount, post_exit_mfe_r
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            ON CONFLICT(account_id, ticket) DO UPDATE SET
                profit=excluded.profit,
                swap=excluded.swap,
                commission=excluded.commission,
                sl=excluded.sl,
                tp=excluded.tp,
                open_time=excluded.open_time,
                open_price=excluded.open_price,
                magic=excluded.magic,
                risk_r=excluded.risk_r,
                r_multiple=excluded.r_multiple,
                mae_price=excluded.mae_price,
                mfe_price=excluded.mfe_price,
                mae_pips=excluded.mae_pips,
                mfe_pips=excluded.mfe_pips,
                mae_amount=excluded.mae_amount,
                mfe_amount=excluded.mfe_amount,
                mae_r=excluded.mae_r,
                mfe_r=excluded.mfe_r,
                post_exit_mfe_price=excluded.post_exit_mfe_price,
                post_exit_mfe_pips=excluded.post_exit_mfe_pips,
                post_exit_mfe_amount=excluded.post_exit_mfe_amount,
                post_exit_mfe_r=excluded.post_exit_mfe_r
            """,
            [
                (
                    d.get("ticket"),
                    d.get("order_id", 0),
                    d.get("account_id"),
                    d.get("time", 0),
                    d.get("time_msc", 0),
                    d.get("type", 0),
                    d.get("entry", 0),
                    d.get("symbol", ""),
                    d.get("volume", 0.0),
                    d.get("price", 0.0),
                    d.get("profit", 0.0),
                    d.get("swap", 0.0),
                    d.get("commission", 0.0),
                    d.get("sl", 0.0),
                    d.get("tp", 0.0),
                    d.get("open_time", 0),
                    d.get("open_price", 0.0),
                    d.get("comment", ""),
                    d.get("magic", 0),
                    d.get("risk_r", 0.0),
                    d.get("r_multiple", 0.0),
                    d.get("mae_price", 0.0),
                    d.get("mfe_price", 0.0),
                    d.get("mae_pips", 0.0),
                    d.get("mfe_pips", 0.0),
                    d.get("mae_amount", 0.0),
                    d.get("mfe_amount", 0.0),
                    d.get("mae_r", 0.0),
                    d.get("mfe_r", 0.0),
                    d.get("post_exit_mfe_price", 0.0),
                    d.get("post_exit_mfe_pips", 0.0),
                    d.get("post_exit_mfe_amount", 0.0),
                    d.get("post_exit_mfe_r", 0.0),
                )
                for d in deals
            ],
        )

    def get_by_account(self, account_id: int) -> list[dict[str, Any]]:
        rows = self._conn.execute(
            "SELECT * FROM deals WHERE account_id = ? ORDER BY time ASC",
            (account_id,),
        ).fetchall()
        return [dict(r) for r in rows]

    def get_for_accounts(self, account_ids: list[int]) -> list[dict[str, Any]]:
        if not account_ids:
            return []
        placeholders = ",".join("?" for _ in account_ids)
        rows = self._conn.execute(
            f"SELECT * FROM deals WHERE account_id IN ({placeholders}) ORDER BY time ASC",
            tuple(account_ids),
        ).fetchall()
        return [dict(r) for r in rows]

    def get_by_ticket(self, ticket: int) -> dict[str, Any] | None:
        row = self._conn.execute(
            "SELECT * FROM deals WHERE ticket = ? LIMIT 1", (ticket,)
        ).fetchone()
        return dict(row) if row else None


class SnapshotRepository:
    def __init__(self, conn: sqlite3.Connection) -> None:
        self._conn = conn

    def replace_for_account(self, account_id: int, snapshots: list[dict[str, Any]]) -> None:
        self._conn.execute("DELETE FROM equity_snapshots WHERE account_id = ?", (account_id,))
        self._conn.executemany(
            """
            INSERT INTO equity_snapshots (
                account_id, timestamp, balance, equity, growth_pct, drawdown_pct, cumulative_r
            ) VALUES (?, ?, ?, ?, ?, ?, ?)
            """,
            [
                (
                    account_id,
                    s.get("timestamp", 0),
                    s.get("balance", 0.0),
                    s.get("equity", 0.0),
                    s.get("growth_pct", 0.0),
                    s.get("drawdown_pct", 0.0),
                    s.get("cumulative_r", 0.0),
                )
                for s in snapshots
            ],
        )

    def get_by_account(self, account_id: int) -> list[dict[str, Any]]:
        rows = self._conn.execute(
            "SELECT * FROM equity_snapshots WHERE account_id = ? ORDER BY timestamp ASC",
            (account_id,),
        ).fetchall()
        return [dict(r) for r in rows]

    def append(self, account_id: int, snapshot: dict[str, Any]) -> None:
        self._conn.execute(
            """
            INSERT INTO equity_snapshots (
                account_id, timestamp, balance, equity, growth_pct, drawdown_pct, cumulative_r
            ) VALUES (?, ?, ?, ?, ?, ?, ?)
            """,
            (
                account_id,
                snapshot.get("timestamp", 0),
                snapshot.get("balance", 0.0),
                snapshot.get("equity", 0.0),
                snapshot.get("growth_pct", 0.0),
                snapshot.get("drawdown_pct", 0.0),
                snapshot.get("cumulative_r", 0.0),
            ),
        )

    def prune_older_than(self, cutoff_ts: int) -> int:
        cur = self._conn.execute(
            "DELETE FROM equity_snapshots WHERE timestamp < ?", (cutoff_ts,)
        )
        return cur.rowcount


class JournalRepository:
    def __init__(self, conn: sqlite3.Connection) -> None:
        self._conn = conn

    def _attach_checks(self, notes: dict[int, dict[str, Any]]) -> dict[int, dict[str, Any]]:
        if not notes:
            return notes
        for note in notes.values():
            note["process_checks"] = {}
            note["exit_checks"] = {}
        tickets = list(notes.keys())
        for i in range(0, len(tickets), 500):
            chunk = tickets[i : i + 500]
            placeholders = ",".join("?" for _ in chunk)
            rows = self._conn.execute(
                f"""
                SELECT tnc.ticket, tnc.criterion_id, tnc.passed, rc.kind
                FROM trade_note_checks tnc
                JOIN review_criteria rc ON rc.id = tnc.criterion_id
                WHERE tnc.ticket IN ({placeholders})
                """,
                tuple(chunk),
            ).fetchall()
            for r in rows:
                t_id = int(r["ticket"])
                c_id = int(r["criterion_id"])
                passed = bool(r["passed"])
                note_obj = notes.get(t_id)
                if note_obj is None:
                    continue
                if r["kind"] == "process":
                    note_obj["process_checks"][c_id] = passed
                elif r["kind"] == "exit":
                    note_obj["exit_checks"][c_id] = passed
        return notes

    def get_notes_by_account(self, account_id: int) -> dict[int, dict[str, Any]]:
        rows = self._conn.execute(
            """
            SELECT ticket, note, setup_tag, mistake_tag, exit_tag,
                   entry_grade, execution_grade, management_grade,
                   initial_sl, initial_risk_r,
                   process_score, process_max, exit_score, exit_max,
                   potential_mfe_r, updated_at
            FROM trade_notes
            WHERE account_id = ?
            """,
            (account_id,),
        ).fetchall()
        return self._attach_checks({int(r["ticket"]): dict(r) for r in rows})

    def get_all_notes(self) -> dict[int, dict[str, Any]]:
        rows = self._conn.execute(
            """
            SELECT ticket, note, setup_tag, mistake_tag, exit_tag,
                   entry_grade, execution_grade, management_grade,
                   initial_sl, initial_risk_r,
                   process_score, process_max, exit_score, exit_max,
                   potential_mfe_r, updated_at
            FROM trade_notes
            """
        ).fetchall()
        return self._attach_checks({int(r["ticket"]): dict(r) for r in rows})

    def get_notes_for_accounts(self, account_ids: list[int]) -> dict[int, dict[str, Any]]:
        if not account_ids:
            return {}
        placeholders = ",".join("?" for _ in account_ids)
        rows = self._conn.execute(
            f"""
            SELECT ticket, note, setup_tag, mistake_tag, exit_tag,
                   entry_grade, execution_grade, management_grade,
                   initial_sl, initial_risk_r,
                   process_score, process_max, exit_score, exit_max,
                   potential_mfe_r, updated_at
            FROM trade_notes
            WHERE account_id IN ({placeholders})
            """,
            tuple(account_ids),
        ).fetchall()
        return self._attach_checks({int(r["ticket"]): dict(r) for r in rows})

    def _sync_axis_checks(
        self,
        cursor: sqlite3.Cursor,
        ticket: int,
        kind: str,
        checks: dict[int, bool] | None,
    ) -> tuple[int | None, int | None]:
        cursor.execute(
            """
            DELETE FROM trade_note_checks
            WHERE ticket = ?
              AND criterion_id IN (SELECT id FROM review_criteria WHERE kind = ?)
            """,
            (ticket, kind),
        )
        if not checks:
            return None, None

        crit_rows = cursor.execute(
            "SELECT id, is_active FROM review_criteria WHERE kind = ?",
            (kind,),
        ).fetchall()
        all_ids = {int(r["id"]) for r in crit_rows}
        active_ids = {int(r["id"]) for r in crit_rows if int(r["is_active"] or 0) == 1}

        valid_checks = {int(k): bool(v) for k, v in checks.items() if int(k) in all_ids}
        if not valid_checks:
            return None, None

        cursor.executemany(
            "INSERT INTO trade_note_checks (ticket, criterion_id, passed) VALUES (?, ?, ?)",
            [(ticket, cid, 1 if passed else 0) for cid, passed in valid_checks.items()],
        )
        score = sum(1 for passed in valid_checks.values() if passed)
        max_score = max(len(active_ids), len(valid_checks)) if active_ids else len(valid_checks)
        return score, max_score

    def upsert_note(
        self,
        ticket: int,
        account_id: int,
        note: str,
        setup_tag: str,
        mistake_tag: str,
        exit_tag: str = "",
        entry_grade: str = "",
        execution_grade: str = "",
        management_grade: str = "",
        initial_sl: float | None = None,
        initial_risk_r: float | None = None,
        updated_at: int = 0,
        process_checks: dict[int, bool] | None = None,
        exit_checks: dict[int, bool] | None = None,
        potential_mfe_r: float | None = None,
        update_process_checks: bool = True,
        update_exit_checks: bool = True,
    ) -> None:
        cursor = self._conn.cursor()
        parsed_mistakes = parse_tag_list(mistake_tag)
        normalized_mistake = ", ".join(parsed_mistakes)
        trimmed_setup = (setup_tag or "").strip()
        trimmed_exit = (exit_tag or "").strip()

        cursor.execute(
            """
            INSERT INTO trade_notes (
                ticket, account_id, note, setup_tag, mistake_tag, exit_tag,
                entry_grade, execution_grade, management_grade,
                initial_sl, initial_risk_r, potential_mfe_r, updated_at
            )
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            ON CONFLICT(ticket) DO UPDATE SET
                account_id=excluded.account_id,
                note=excluded.note,
                setup_tag=excluded.setup_tag,
                mistake_tag=excluded.mistake_tag,
                exit_tag=excluded.exit_tag,
                entry_grade=excluded.entry_grade,
                execution_grade=excluded.execution_grade,
                management_grade=excluded.management_grade,
                initial_sl=excluded.initial_sl,
                initial_risk_r=excluded.initial_risk_r,
                potential_mfe_r=excluded.potential_mfe_r,
                updated_at=excluded.updated_at
            """,
            (
                ticket,
                account_id,
                note,
                trimmed_setup,
                normalized_mistake,
                trimmed_exit,
                entry_grade,
                execution_grade,
                management_grade,
                initial_sl,
                initial_risk_r,
                potential_mfe_r,
                updated_at,
            ),
        )

        if update_process_checks:
            proc_score, proc_max = self._sync_axis_checks(cursor, ticket, "process", process_checks)
            cursor.execute(
                """
                UPDATE trade_notes
                SET process_score = ?, process_max = ?
                WHERE ticket = ?
                """,
                (proc_score, proc_max, ticket),
            )
        if update_exit_checks:
            exit_score, exit_max = self._sync_axis_checks(cursor, ticket, "exit", exit_checks)
            cursor.execute(
                """
                UPDATE trade_notes
                SET exit_score = ?, exit_max = ?
                WHERE ticket = ?
                """,
                (exit_score, exit_max, ticket),
            )

        # Sync normalized trade_note_tags join table across setup, exit, and mistake tags
        cursor.execute("DELETE FROM trade_note_tags WHERE ticket = ?", (ticket,))
        if trimmed_setup:
            setup_id = register_tag_cursor(cursor, "setup", trimmed_setup, "", is_default=0)
            if setup_id is not None:
                cursor.execute(
                    "INSERT OR IGNORE INTO trade_note_tags (ticket, tag_id) VALUES (?, ?)",
                    (ticket, setup_id),
                )
        if trimmed_exit:
            exit_id = register_tag_cursor(cursor, "exit", trimmed_exit, "", is_default=0)
            if exit_id is not None:
                cursor.execute(
                    "INSERT OR IGNORE INTO trade_note_tags (ticket, tag_id) VALUES (?, ?)",
                    (ticket, exit_id),
                )
        for m_val in parsed_mistakes:
            tag_id = register_tag_cursor(cursor, "mistake", m_val, "entry", is_default=0)
            if tag_id is not None:
                cursor.execute(
                    "INSERT OR IGNORE INTO trade_note_tags (ticket, tag_id) VALUES (?, ?)",
                    (ticket, tag_id),
                )

    def _compute_usage_counts(self) -> dict[tuple[str, str], int]:
        rows = self._conn.execute(
            """
            SELECT rt.kind, rt.name_lower, COUNT(tnt.ticket) AS cnt
            FROM trade_note_tags tnt
            JOIN review_tags rt ON rt.id = tnt.tag_id
            GROUP BY rt.kind, rt.name_lower
            """
        ).fetchall()
        return {(str(r["kind"]), str(r["name_lower"])): int(r["cnt"]) for r in rows}

    def get_review_tags(self, kind: str | None = None) -> list[dict[str, Any]]:
        if kind and kind in VALID_TAG_KINDS:
            rows = self._conn.execute(
                "SELECT id, kind, name, name_lower, category, is_default, created_at FROM review_tags WHERE kind = ? ORDER BY is_default DESC, name_lower ASC",
                (kind,),
            ).fetchall()
        else:
            rows = self._conn.execute(
                "SELECT id, kind, name, name_lower, category, is_default, created_at FROM review_tags ORDER BY kind ASC, is_default DESC, name_lower ASC"
            ).fetchall()
        counts = self._compute_usage_counts()
        return [
            {
                "id": int(r["id"]),
                "kind": r["kind"],
                "name": r["name"],
                "category": r["category"] or "",
                "is_default": int(r["is_default"] or 0),
                "created_at": int(r["created_at"] or 0),
                "usage_count": counts.get((str(r["kind"]), str(r["name_lower"])), 0),
            }
            for r in rows
        ]

    def create_review_tag(self, kind: str, name: str, category: str = "") -> dict[str, Any]:
        clean_kind = (kind or "").strip().lower()
        clean_name = (name or "").strip()
        if clean_kind not in VALID_TAG_KINDS:
            raise ValueError(f"Invalid tag kind: {kind}")
        if not clean_name:
            raise ValueError("Tag name cannot be empty")
        clean_cat = normalize_tag_category(clean_kind, category)
        name_lower = clean_name.lower()

        existing = self._conn.execute(
            "SELECT id FROM review_tags WHERE kind = ? AND name_lower = ?",
            (clean_kind, name_lower),
        ).fetchone()
        if existing:
            raise ValueError(f"Tag '{clean_name}' already exists for {clean_kind}")

        now_ts = int(time.time())
        cur = self._conn.execute(
            """
            INSERT INTO review_tags (kind, name, name_lower, category, is_default, created_at)
            VALUES (?, ?, ?, ?, 0, ?)
            """,
            (clean_kind, clean_name, name_lower, clean_cat, now_ts),
        )
        new_id = cur.lastrowid
        counts = self._compute_usage_counts()
        return {
            "id": int(new_id or 0),
            "kind": clean_kind,
            "name": clean_name,
            "category": clean_cat,
            "is_default": 0,
            "created_at": now_ts,
            "usage_count": counts.get((clean_kind, name_lower), 0),
        }

    def _sync_tag_text_for_tickets(self, kind: str, tickets: list[int]) -> None:
        """Rebuild denormalized tag text column on trade_notes from normalized trade_note_tags."""
        for ticket in tickets:
            rows = self._conn.execute(
                """
                SELECT rt.name
                FROM trade_note_tags tnt
                JOIN review_tags rt ON rt.id = tnt.tag_id
                WHERE tnt.ticket = ? AND rt.kind = ?
                ORDER BY rt.name_lower ASC
                """,
                (ticket, kind),
            ).fetchall()
            joined = ", ".join(str(r["name"]) for r in rows)
            if kind == "setup":
                self._conn.execute(
                    "UPDATE trade_notes SET setup_tag = ? WHERE ticket = ?",
                    (joined, ticket),
                )
            elif kind == "exit":
                self._conn.execute(
                    "UPDATE trade_notes SET exit_tag = ? WHERE ticket = ?",
                    (joined, ticket),
                )
            else:
                self._conn.execute(
                    "UPDATE trade_notes SET mistake_tag = ? WHERE ticket = ?",
                    (joined, ticket),
                )

    def update_review_tag(
        self,
        tag_id: int,
        name: str | None = None,
        category: str | None = None,
    ) -> dict[str, Any]:
        row = self._conn.execute(
            "SELECT id, kind, name, name_lower, category, is_default, created_at FROM review_tags WHERE id = ?",
            (tag_id,),
        ).fetchone()
        if not row:
            raise ValueError("Tag not found")

        kind = str(row["kind"])
        old_name = str(row["name"])
        new_name = (name if name is not None else old_name).strip()
        if not new_name:
            raise ValueError("Tag name cannot be empty")
        new_lower = new_name.lower()
        new_cat = (
            normalize_tag_category(kind, category)
            if category is not None
            else str(row["category"] or "")
        )

        conflict = self._conn.execute(
            "SELECT id, name, category, is_default, created_at FROM review_tags WHERE kind = ? AND name_lower = ? AND id != ?",
            (kind, new_lower, tag_id),
        ).fetchone()
        if conflict:
            target_id = int(conflict["id"])
            affected = [
                int(r["ticket"])
                for r in self._conn.execute(
                    "SELECT ticket FROM trade_note_tags WHERE tag_id = ?", (tag_id,)
                ).fetchall()
            ]
            for ticket in affected:
                self._conn.execute(
                    "INSERT OR IGNORE INTO trade_note_tags (ticket, tag_id) VALUES (?, ?)",
                    (ticket, target_id),
                )
            self._conn.execute("DELETE FROM review_tags WHERE id = ?", (tag_id,))
            self._sync_tag_text_for_tickets(kind, affected)

            counts = self._compute_usage_counts()
            return {
                "id": target_id,
                "kind": kind,
                "name": str(conflict["name"]),
                "category": str(conflict["category"] or ""),
                "is_default": int(conflict["is_default"] or 0),
                "created_at": int(conflict["created_at"] or 0),
                "usage_count": counts.get((kind, new_lower), 0),
                "merged": True,
            }

        self._conn.execute(
            "UPDATE review_tags SET name = ?, name_lower = ?, category = ? WHERE id = ?",
            (new_name, new_lower, new_cat, tag_id),
        )
        if new_name != old_name:
            affected = [
                int(r["ticket"])
                for r in self._conn.execute(
                    "SELECT ticket FROM trade_note_tags WHERE tag_id = ?", (tag_id,)
                ).fetchall()
            ]
            self._sync_tag_text_for_tickets(kind, affected)

        counts = self._compute_usage_counts()
        return {
            "id": int(row["id"]),
            "kind": kind,
            "name": new_name,
            "category": new_cat,
            "is_default": int(row["is_default"] or 0),
            "created_at": int(row["created_at"] or 0),
            "usage_count": counts.get((kind, new_lower), 0),
            "merged": False,
        }

    def delete_review_tag(self, tag_id: int) -> dict[str, Any]:
        row = self._conn.execute(
            "SELECT id, kind, name FROM review_tags WHERE id = ?", (tag_id,)
        ).fetchone()
        if not row:
            raise ValueError("Tag not found")

        kind = str(row["kind"])
        name = str(row["name"])
        affected = [
            int(r["ticket"])
            for r in self._conn.execute(
                "SELECT ticket FROM trade_note_tags WHERE tag_id = ?", (tag_id,)
            ).fetchall()
        ]
        self._conn.execute("DELETE FROM review_tags WHERE id = ?", (tag_id,))
        self._sync_tag_text_for_tickets(kind, affected)
        return {
            "deleted_id": tag_id,
            "kind": kind,
            "name": name,
            "affected_trades": len(affected),
        }

    def get_review_criteria(
        self, kind: str | None = None, include_inactive: bool = False
    ) -> list[dict[str, Any]]:
        clauses: list[str] = []
        params: list[Any] = []
        if kind:
            clean_kind = kind.strip().lower()
            if clean_kind not in VALID_CRITERIA_KINDS:
                raise ValueError(f"Invalid criterion kind: {kind}")
            clauses.append("kind = ?")
            params.append(clean_kind)
        if not include_inactive:
            clauses.append("is_active = 1")
        where_sql = f"WHERE {' AND '.join(clauses)}" if clauses else ""
        rows = self._conn.execute(
            f"""
            SELECT id, kind, name, description, sort_order, is_active, is_default, created_at
            FROM review_criteria
            {where_sql}
            ORDER BY kind ASC, sort_order ASC, id ASC
            """,
            tuple(params),
        ).fetchall()
        return [
            {
                "id": int(r["id"]),
                "kind": str(r["kind"]),
                "name": str(r["name"]),
                "description": str(r["description"] or ""),
                "sort_order": int(r["sort_order"] or 0),
                "is_active": bool(r["is_active"]),
                "is_default": bool(r["is_default"]),
                "created_at": int(r["created_at"] or 0),
            }
            for r in rows
        ]

    def create_review_criterion(
        self,
        kind: str,
        name: str,
        description: str = "",
        sort_order: int | None = None,
    ) -> dict[str, Any]:
        clean_kind = (kind or "").strip().lower()
        clean_name = (name or "").strip()
        clean_desc = (description or "").strip()
        if clean_kind not in VALID_CRITERIA_KINDS:
            raise ValueError(f"Invalid criterion kind: {kind}")
        if not clean_name:
            raise ValueError("Criterion name cannot be empty")
        name_lower = clean_name.lower()

        if sort_order is None:
            max_row = self._conn.execute(
                "SELECT COALESCE(MAX(sort_order), 0) AS m FROM review_criteria WHERE kind = ?",
                (clean_kind,),
            ).fetchone()
            resolved_order = int(max_row["m"] if max_row else 0) + 1
        else:
            resolved_order = int(sort_order)

        existing = self._conn.execute(
            "SELECT id, is_active, is_default, created_at FROM review_criteria WHERE kind = ? AND name_lower = ?",
            (clean_kind, name_lower),
        ).fetchone()
        if existing:
            if int(existing["is_active"] or 0) == 1:
                raise ValueError(f"Criterion '{clean_name}' already exists for {clean_kind}")
            cid = int(existing["id"])
            self._conn.execute(
                """
                UPDATE review_criteria
                SET name = ?, description = ?, sort_order = ?, is_active = 1
                WHERE id = ?
                """,
                (clean_name, clean_desc, resolved_order, cid),
            )
            return {
                "id": cid,
                "kind": clean_kind,
                "name": clean_name,
                "description": clean_desc,
                "sort_order": resolved_order,
                "is_active": True,
                "is_default": bool(existing["is_default"]),
                "created_at": int(existing["created_at"] or 0),
            }

        now_ts = int(time.time())
        cur = self._conn.execute(
            """
            INSERT INTO review_criteria (
                kind, name, name_lower, description, sort_order, is_active, is_default, created_at
            ) VALUES (?, ?, ?, ?, ?, 1, 0, ?)
            """,
            (clean_kind, clean_name, name_lower, clean_desc, resolved_order, now_ts),
        )
        return {
            "id": int(cur.lastrowid or 0),
            "kind": clean_kind,
            "name": clean_name,
            "description": clean_desc,
            "sort_order": resolved_order,
            "is_active": True,
            "is_default": False,
            "created_at": now_ts,
        }

    def update_review_criterion(
        self,
        criterion_id: int,
        name: str | None = None,
        description: str | None = None,
        sort_order: int | None = None,
    ) -> dict[str, Any]:
        row = self._conn.execute(
            """
            SELECT id, kind, name, description, sort_order, is_active, is_default, created_at
            FROM review_criteria
            WHERE id = ?
            """,
            (criterion_id,),
        ).fetchone()
        if not row:
            raise ValueError("Criterion not found")

        kind = str(row["kind"])
        new_name = (name if name is not None else str(row["name"])).strip()
        if not new_name:
            raise ValueError("Criterion name cannot be empty")
        new_lower = new_name.lower()

        conflict = self._conn.execute(
            "SELECT id FROM review_criteria WHERE kind = ? AND name_lower = ? AND id != ?",
            (kind, new_lower, criterion_id),
        ).fetchone()
        if conflict:
            raise ValueError(f"Criterion '{new_name}' already exists for {kind}")

        new_desc = (
            description.strip() if description is not None else str(row["description"] or "")
        )
        new_order = int(sort_order) if sort_order is not None else int(row["sort_order"] or 0)

        self._conn.execute(
            """
            UPDATE review_criteria
            SET name = ?, name_lower = ?, description = ?, sort_order = ?
            WHERE id = ?
            """,
            (new_name, new_lower, new_desc, new_order, criterion_id),
        )
        return {
            "id": int(row["id"]),
            "kind": kind,
            "name": new_name,
            "description": new_desc,
            "sort_order": new_order,
            "is_active": bool(row["is_active"]),
            "is_default": bool(row["is_default"]),
            "created_at": int(row["created_at"] or 0),
        }

    def delete_review_criterion(self, criterion_id: int) -> dict[str, Any]:
        row = self._conn.execute(
            "SELECT id, kind, name FROM review_criteria WHERE id = ?",
            (criterion_id,),
        ).fetchone()
        if not row:
            raise ValueError("Criterion not found")
        self._conn.execute(
            "UPDATE review_criteria SET is_active = 0 WHERE id = ?",
            (criterion_id,),
        )
        return {
            "archived_id": int(row["id"]),
            "kind": str(row["kind"]),
            "name": str(row["name"]),
        }


class CandleRepository:
    def __init__(self, conn: sqlite3.Connection) -> None:
        self._conn = conn

    def get_by_ticket(self, ticket: int) -> dict[str, list[dict[str, Any]]]:
        rows = self._conn.execute(
            "SELECT timeframe, candles_json, candles_blob FROM trade_candles WHERE ticket = ?",
            (ticket,),
        ).fetchall()
        out: dict[str, list[dict[str, Any]]] = {}
        for r in rows:
            tf = str(r["timeframe"])
            try:
                blob = r["candles_blob"]
                if blob:
                    raw = zlib.decompress(bytes(blob)).decode("utf-8")
                    out[tf] = json.loads(raw)
                else:
                    out[tf] = json.loads(r["candles_json"])
            except Exception:
                out[tf] = []
        return out

    def upsert(
        self,
        ticket: int,
        timeframe: str,
        candles: list[dict[str, Any]],
        cached_at: int = 0,
    ) -> None:
        ts = cached_at or int(time.time())
        compressed = zlib.compress(json.dumps(candles).encode("utf-8"), level=6)
        self._conn.execute(
            """
            INSERT INTO trade_candles (ticket, timeframe, candles_json, candles_blob, cached_at)
            VALUES (?, ?, '', ?, ?)
            ON CONFLICT(ticket, timeframe) DO UPDATE SET
                candles_json='',
                candles_blob=excluded.candles_blob,
                cached_at=excluded.cached_at
            """,
            (ticket, timeframe, compressed, ts),
        )

    def evict_older_than(self, cutoff_ts: int) -> int:
        cur = self._conn.execute(
            "DELETE FROM trade_candles WHERE cached_at < ?", (cutoff_ts,)
        )
        return cur.rowcount


class SymbolCandleRepository:
    def __init__(self, conn: sqlite3.Connection) -> None:
        self._conn = conn

    def get(self, symbol: str, timeframe: str) -> dict[str, Any] | None:
        row = self._conn.execute(
            """
            SELECT from_ts, to_ts, candles_blob, cached_at
            FROM symbol_candles
            WHERE symbol = ? AND timeframe = ?
            """,
            (symbol, timeframe),
        ).fetchone()
        if not row:
            return None
        try:
            raw = zlib.decompress(bytes(row["candles_blob"])).decode("utf-8")
            candles = json.loads(raw)
        except Exception:
            candles = []
        return {
            "from_ts": int(row["from_ts"]),
            "to_ts": int(row["to_ts"]),
            "candles": candles,
            "cached_at": int(row["cached_at"]),
        }

    def upsert(
        self,
        symbol: str,
        timeframe: str,
        from_ts: int,
        to_ts: int,
        candles: list[dict[str, Any]],
        cached_at: int = 0,
    ) -> None:
        ts = cached_at or int(time.time())
        compressed = zlib.compress(json.dumps(candles).encode("utf-8"), level=6)
        self._conn.execute(
            """
            INSERT INTO symbol_candles (symbol, timeframe, from_ts, to_ts, candles_blob, cached_at)
            VALUES (?, ?, ?, ?, ?, ?)
            ON CONFLICT(symbol, timeframe) DO UPDATE SET
                from_ts=excluded.from_ts,
                to_ts=excluded.to_ts,
                candles_blob=excluded.candles_blob,
                cached_at=excluded.cached_at
            """,
            (symbol, timeframe, from_ts, to_ts, compressed, ts),
        )
