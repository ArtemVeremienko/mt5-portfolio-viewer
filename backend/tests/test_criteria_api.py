from __future__ import annotations

from pathlib import Path

from fastapi.testclient import TestClient

from backend.api.deps import get_mt5_gateway, get_settings
from backend.app import create_app
from backend.config import Settings
from backend.infrastructure.mt5.simulator import SimulatedMT5Gateway


def _make_client(tmp_path: Path) -> TestClient:
    db_path = tmp_path / "criteria_test.db"
    settings = Settings(db_path=db_path)
    sim = SimulatedMT5Gateway()
    app = create_app(settings=settings, gateway=sim)
    app.dependency_overrides[get_settings] = lambda: settings
    app.dependency_overrides[get_mt5_gateway] = lambda: sim
    return TestClient(app)


def test_criteria_crud_and_soft_archive_preserves_trade_snapshots(tmp_path: Path) -> None:
    with _make_client(tmp_path) as client:
        # 1. List seeded criteria
        res = client.get("/api/criteria")
        assert res.status_code == 200
        criteria = res.json()["criteria"]
        proc = [c for c in criteria if c["kind"] == "process"]
        exits = [c for c in criteria if c["kind"] == "exit"]
        assert len(proc) == 5
        assert len(exits) == 3

        # 2. Score a trade using all 5 process (4/5 = Clean) and 3 exit (2/3 = Exit Leak)
        portfolio = client.get("/api/portfolio").json()
        trade = portfolio["closed_trades"][0]
        ticket = int(trade["ticket"])
        account_id = int(trade["account_id"])

        proc_checks = {str(c["id"]): (idx < 4) for idx, c in enumerate(proc)}
        exit_checks = {str(c["id"]): (idx < 2) for idx, c in enumerate(exits)}

        note_res = client.post(
            "/api/trades/note",
            json={
                "ticket": ticket,
                "account_id": account_id,
                "note": "Good entry, early exit",
                "process_checks": proc_checks,
                "exit_checks": exit_checks,
                "potential_mfe_r": 3.5,
            },
        )
        assert note_res.status_code == 200

        updated_trade = next(
            t for t in client.get("/api/portfolio").json()["closed_trades"] if t["ticket"] == ticket
        )
        assert updated_trade["process_score"] == 4
        assert updated_trade["process_max"] == 5
        assert updated_trade["exit_score"] == 2
        assert updated_trade["exit_max"] == 3
        assert updated_trade["potential_mfe_r"] == 3.5
        assert updated_trade["effective_mfe_r"] == 3.5

        # 3. Create custom criterion, rename it, then soft-archive an existing process criterion
        create_res = client.post(
            "/api/criteria",
            json={
                "kind": "process",
                "name": "HTF Bias Aligned",
                "description": "H1 trend aligned with entry?",
            },
        )
        assert create_res.status_code == 200
        created = create_res.json()["criterion"]
        assert created["name"] == "HTF Bias Aligned"

        patch_res = client.patch(
            f"/api/criteria/{created['id']}",
            json={"name": "HTF Structure Aligned", "description": "H1 structure clear?"},
        )
        assert patch_res.status_code == 200
        assert patch_res.json()["criterion"]["name"] == "HTF Structure Aligned"

        # Soft-archive one of the original process criteria
        arch_res = client.delete(f"/api/criteria/{proc[0]['id']}")
        assert arch_res.status_code == 200
        assert arch_res.json()["archived_id"] == proc[0]["id"]

        # Active list now excludes archived criterion, includes created one (still 5 active)
        proc_after = client.get("/api/criteria?kind=process").json()["criteria"]
        assert all(c["id"] != proc[0]["id"] for c in proc_after)
        assert any(c["id"] == created["id"] for c in proc_after)

        # Historical snapshot on trade MUST remain 4/5 (unchanged!)
        after_trade = next(
            t for t in client.get("/api/portfolio").json()["closed_trades"] if t["ticket"] == ticket
        )
        assert after_trade["process_score"] == 4
        assert after_trade["process_max"] == 5

        # Duplicate name rejected with 400
        dup_res = client.post(
            "/api/criteria",
            json={"kind": "process", "name": "htf structure aligned"},
        )
        assert dup_res.status_code == 400

        # Non-existent criterion returns 404
        assert client.delete("/api/criteria/999999").status_code == 404

        # Re-creating an archived criterion reactivates it
        react_res = client.post(
            "/api/criteria",
            json={"kind": "process", "name": proc[0]["name"], "description": "Restored"},
        )
        assert react_res.status_code == 200
        assert react_res.json()["criterion"]["id"] == proc[0]["id"]

        # Scoring 0/N explicitly keeps score = 0 (violation, NOT unscored),
        # and omitting exit_checks preserves existing exit_score = 2 / exit_max = 3!
        zero_checks = {str(c["id"]): False for c in proc_after}
        zero_res = client.post(
            "/api/trades/note",
            json={
                "ticket": ticket,
                "account_id": account_id,
                "note": "Updated note only",
                "process_checks": zero_checks,
                "potential_mfe_r": None,
            },
        )
        assert zero_res.status_code == 200
        zero_trade = next(
            t for t in client.get("/api/portfolio").json()["closed_trades"] if t["ticket"] == ticket
        )
        assert zero_trade["process_score"] == 0
        assert zero_trade["process_max"] > 0
        assert zero_trade["exit_score"] == 2
        assert zero_trade["exit_max"] == 3
        assert zero_trade["potential_mfe_r"] is None
        assert zero_trade["effective_mfe_r"] == round(
            max(float(zero_trade["mfe_r"]), float(zero_trade["post_exit_mfe_r"])), 2
        )

        # Updating only note/MFE without process_checks/exit_checks preserves both snapshots
        partial_res = client.post(
            "/api/trades/note",
            json={
                "ticket": ticket,
                "account_id": account_id,
                "note": "Edited journal text",
                "potential_mfe_r": 2.75,
            },
        )
        assert partial_res.status_code == 200
        partial_trade = next(
            t for t in client.get("/api/portfolio").json()["closed_trades"] if t["ticket"] == ticket
        )
        assert partial_trade["process_score"] == 0
        assert partial_trade["process_max"] == zero_trade["process_max"]
        assert partial_trade["exit_score"] == 2
        assert partial_trade["exit_max"] == 3
        assert partial_trade["potential_mfe_r"] == 2.75

        # Clearing process_checks resets to unscored (None)
        clr_res = client.post(
            "/api/trades/note",
            json={
                "ticket": ticket,
                "account_id": account_id,
                "process_checks": None,
                "exit_checks": None,
            },
        )
        assert clr_res.status_code == 200
        clr_trade = next(
            t for t in client.get("/api/portfolio").json()["closed_trades"] if t["ticket"] == ticket
        )
        assert clr_trade["process_score"] is None
        assert clr_trade["process_max"] is None
        assert clr_trade["exit_score"] is None
        assert clr_trade["exit_max"] is None
