from __future__ import annotations

from backend.analytics import process_portfolio_analytics
from backend.services.analytics.excursions import compute_trade_capture_metrics


def test_trade_capture_metrics_precedence_and_bands() -> None:
    # 1. Manual potential_mfe_r overrides both intra and post_exit
    m1 = compute_trade_capture_metrics(
        r_multiple=1.5,
        intra_mfe_r=1.8,
        post_exit_mfe_r=2.5,
        potential_mfe_r=3.0,
    )
    assert m1["effective_mfe_r"] == 3.0
    assert m1["capture_ratio_pct"] == 50.0
    assert m1["capture_band"] == "moderate"
    assert m1["left_on_table_r"] == 1.5

    # 2. Without manual override, takes max(intra, post_exit) -> ideal band 65-85%
    m2 = compute_trade_capture_metrics(
        r_multiple=1.5,
        intra_mfe_r=1.6,
        post_exit_mfe_r=2.0,
        potential_mfe_r=None,
    )
    assert m2["effective_mfe_r"] == 2.0
    assert m2["capture_ratio_pct"] == 75.0
    assert m2["capture_band"] == "ideal"
    assert m2["left_on_table_r"] == 0.5

    # 3. Leak band (<40% positive win)
    m3 = compute_trade_capture_metrics(
        r_multiple=0.5,
        intra_mfe_r=0.6,
        post_exit_mfe_r=2.0,
        potential_mfe_r=None,
    )
    assert m3["effective_mfe_r"] == 2.0
    assert m3["capture_ratio_pct"] == 25.0
    assert m3["capture_band"] == "leak"
    assert m3["left_on_table_r"] == 1.5

    # 4. Reversal band (r_multiple <= 0 with effective_mfe_r >= 1.0)
    m4 = compute_trade_capture_metrics(
        r_multiple=-0.5,
        intra_mfe_r=1.5,
        post_exit_mfe_r=0.0,
        potential_mfe_r=None,
    )
    assert m4["capture_band"] == "reversal"
    assert m4["left_on_table_r"] == 2.0

    # 5. Zero MFE losing trade -> left_on_table_r is 0.0, band is None
    m5 = compute_trade_capture_metrics(
        r_multiple=-1.0,
        intra_mfe_r=0.0,
        post_exit_mfe_r=0.0,
        potential_mfe_r=None,
    )
    assert m5["effective_mfe_r"] == 0.0
    assert m5["capture_ratio_pct"] is None
    assert m5["capture_band"] is None
    assert m5["left_on_table_r"] == 0.0


def test_pipeline_excursion_stats_aggregates_effective_capture_and_left_on_table() -> None:
    deals = [
        {
            "ticket": 1,
            "account_id": 1,
            "time": 1700003600,
            "open_time": 1700000000,
            "type": 0,
            "entry": 1,
            "symbol": "EURUSD",
            "volume": 0.1,
            "open_price": 1.1000,
            "price": 1.1075,
            "sl": 1.0950,
            "tp": 1.1100,
            "profit": 75.0,
            "swap": 0.0,
            "commission": 0.0,
            "risk_r": 50.0,
            "mae_amount": 10.0,
            "mfe_amount": 80.0,
            "mae_pips": 10.0,
            "mfe_pips": 80.0,
            "mae_r": 0.2,
            "mfe_r": 1.6,
            "post_exit_mfe_amount": 100.0,
            "post_exit_mfe_r": 2.0,
        },
        {
            "ticket": 2,
            "account_id": 1,
            "time": 1700010000,
            "open_time": 1700007000,
            "type": 0,
            "entry": 1,
            "symbol": "EURUSD",
            "volume": 0.1,
            "open_price": 1.1000,
            "price": 1.1000,
            "sl": 1.0950,
            "tp": 1.1100,
            "profit": 0.0,
            "swap": 0.0,
            "commission": 0.0,
            "risk_r": 50.0,
            "mae_amount": 5.0,
            "mfe_amount": 25.0,
            "mae_pips": 5.0,
            "mfe_pips": 25.0,
            "mae_r": 0.1,
            "mfe_r": 0.5,
            "post_exit_mfe_amount": 125.0,
            "post_exit_mfe_r": 2.5,
        },
    ]
    notes_map = {
        1: {"potential_mfe_r": 2.5},  # 1.5R / 2.5R = 60%, left 1.0R
        2: {},  # 0.0R / 2.5R = 0%, left 2.5R
    }
    res = process_portfolio_analytics(
        deals=deals,
        current_account={"balance": 1075.0, "equity": 1075.0},
        notes_map=notes_map,
    )
    ex = res["excursion_stats"]
    assert ex["total_left_on_table_r"] == 3.5
    assert ex["effective_capture_ratio_pct"] == 30.0
    assert ex["trades"][0]["effective_mfe_r"] == 2.5
    assert ex["trades"][0]["capture_ratio_pct"] == 60.0
    assert ex["trades"][1]["capture_band"] == "reversal"
