from __future__ import annotations

from typing import Any, Literal

import numpy as np

CaptureBand = Literal["ideal", "above", "moderate", "leak", "reversal", "loss"]


def compute_trade_capture_metrics(
    r_multiple: float,
    intra_mfe_r: float,
    post_exit_mfe_r: float = 0.0,
    potential_mfe_r: float | None = None,
) -> dict[str, Any]:
    """Compute effective MFE (R), Capture Ratio %, Capture Band, and Left on Table (R)."""
    intra = max(0.0, float(intra_mfe_r or 0.0))
    post = max(0.0, float(post_exit_mfe_r or 0.0))
    if potential_mfe_r is not None and float(potential_mfe_r) > 0.0:
        eff_mfe_r = round(float(potential_mfe_r), 2)
    else:
        eff_mfe_r = round(max(intra, post), 2)

    r_val = float(r_multiple or 0.0)
    if eff_mfe_r <= 0.0:
        return {
            "effective_mfe_r": 0.0,
            "capture_ratio_pct": None,
            "capture_band": None,
            "left_on_table_r": 0.0,
        }

    capture_pct = round((r_val / eff_mfe_r) * 100.0, 1)
    band: CaptureBand
    if r_val <= 0.0 and eff_mfe_r >= 1.0:
        band = "reversal"
    elif r_val < 0.0:
        band = "loss"
    elif capture_pct < 40.0:
        band = "leak"
    elif capture_pct < 65.0:
        band = "moderate"
    elif capture_pct <= 85.0:
        band = "ideal"
    else:
        band = "above"

    left_r = round(max(0.0, eff_mfe_r - r_val), 2)
    return {
        "effective_mfe_r": eff_mfe_r,
        "capture_ratio_pct": capture_pct,
        "capture_band": band,
        "left_on_table_r": left_r,
    }


def compute_excursion_stats(
    trade_deals: list[dict[str, Any]],
    winning_trades: list[dict[str, Any]],
) -> dict[str, Any]:
    """Compute MAE/MFE percentiles, capture efficiency, and per-trade excursion series."""
    winning_mae_pips = [
        t["mae_pips"]
        for t in winning_trades
        if t.get("mae_pips") is not None and t["mae_pips"] > 0
    ]
    winning_mae_amt = [
        t["mae_amount"]
        for t in winning_trades
        if t.get("mae_amount") is not None and t["mae_amount"] > 0
    ]
    winning_mae_r = [
        t["mae_r"]
        for t in winning_trades
        if t.get("mae_r") is not None and t["mae_r"] > 0
    ]

    winning_mfe_pips = [
        t["mfe_pips"]
        for t in winning_trades
        if t.get("mfe_pips") is not None and t["mfe_pips"] > 0
    ]
    winning_mfe_amt = [
        t["mfe_amount"]
        for t in winning_trades
        if t.get("mfe_amount") is not None and t["mfe_amount"] > 0
    ]
    winning_mfe_r = [
        t["mfe_r"]
        for t in winning_trades
        if t.get("mfe_r") is not None and t["mfe_r"] > 0
    ]

    efficiencies = [
        (t["net_profit"] / t["mfe_amount"] * 100.0)
        for t in winning_trades
        if t.get("mfe_amount", 0) > 0 and t["net_profit"] > 0
    ]

    effective_captures: list[float] = []
    total_left_on_table_r = 0.0
    trade_rows: list[dict[str, Any]] = []
    for t in trade_deals:
        r_mult = float(t.get("r_multiple", 0.0) or 0.0)
        intra_mfe_r = float(t.get("mfe_r", 0.0) or 0.0)
        post_exit_mfe_r = float(t.get("post_exit_mfe_r", 0.0) or 0.0)
        potential_mfe_r = t.get("potential_mfe_r")
        if "effective_mfe_r" in t and "left_on_table_r" in t:
            eff_mfe_r = float(t.get("effective_mfe_r") or 0.0)
            cap_pct = t.get("capture_ratio_pct")
            cap_band = t.get("capture_band")
            left_r = float(t.get("left_on_table_r") or 0.0)
        else:
            cap = compute_trade_capture_metrics(
                r_multiple=r_mult,
                intra_mfe_r=intra_mfe_r,
                post_exit_mfe_r=post_exit_mfe_r,
                potential_mfe_r=potential_mfe_r,
            )
            eff_mfe_r = float(cap["effective_mfe_r"])
            cap_pct = cap["capture_ratio_pct"]
            cap_band = cap["capture_band"]
            left_r = float(cap["left_on_table_r"])

        total_left_on_table_r += left_r
        if eff_mfe_r > 0.0 and cap_pct is not None:
            if r_mult > 0.0:
                effective_captures.append(float(cap_pct))
            elif eff_mfe_r >= 1.0 or abs(r_mult) <= 0.15:
                effective_captures.append(0.0)

        trade_rows.append(
            {
                "ticket": t.get("ticket"),
                "symbol": t.get("symbol"),
                "time": t.get("time"),
                "type": t.get("type"),
                "volume": t.get("volume"),
                "net_profit": t.get("net_profit"),
                "r_multiple": t.get("r_multiple"),
                "mae_pips": t.get("mae_pips"),
                "mfe_pips": t.get("mfe_pips"),
                "mae_amount": t.get("mae_amount"),
                "mfe_amount": t.get("mfe_amount"),
                "mae_r": t.get("mae_r"),
                "mfe_r": t.get("mfe_r"),
                "post_exit_mfe_r": post_exit_mfe_r,
                "potential_mfe_r": potential_mfe_r,
                "effective_mfe_r": eff_mfe_r,
                "capture_ratio_pct": cap_pct,
                "capture_band": cap_band,
                "left_on_table_r": left_r,
            }
        )

    all_mae_pips = [t["mae_pips"] for t in trade_deals if t.get("mae_pips") is not None]
    all_mae_amt = [t["mae_amount"] for t in trade_deals if t.get("mae_amount") is not None]
    all_mae_r = [t["mae_r"] for t in trade_deals if t.get("mae_r") is not None]
    all_mfe_pips = [t["mfe_pips"] for t in trade_deals if t.get("mfe_pips") is not None]
    all_mfe_amt = [t["mfe_amount"] for t in trade_deals if t.get("mfe_amount") is not None]
    all_mfe_r = [t["mfe_r"] for t in trade_deals if t.get("mfe_r") is not None]

    avg_mae_r_val = float(np.mean(all_mae_r)) if all_mae_r else 0.0
    avg_mfe_r_val = float(np.mean(all_mfe_r)) if all_mfe_r else 0.0
    edge_ratio = round(avg_mfe_r_val / avg_mae_r_val, 2) if avg_mae_r_val > 0 else 0.0

    med_mae_r = float(np.median(all_mae_r)) if all_mae_r else 0.0
    med_mfe_r = float(np.median(all_mfe_r)) if all_mfe_r else 0.0
    median_edge_ratio = round(med_mfe_r / med_mae_r, 2) if med_mae_r > 0 else 0.0

    return {
        "optimal_sl_pips": round(float(np.percentile(winning_mae_pips, 90)), 1)
        if winning_mae_pips
        else 0.0,
        "optimal_sl_amount": round(float(np.percentile(winning_mae_amt, 90)), 2)
        if winning_mae_amt
        else 0.0,
        "optimal_sl_r": round(float(np.percentile(winning_mae_r, 90)), 2)
        if winning_mae_r
        else 0.0,
        "optimal_sl_p50_pips": round(float(np.percentile(winning_mae_pips, 50)), 1)
        if winning_mae_pips
        else 0.0,
        "optimal_sl_p50_amount": round(float(np.percentile(winning_mae_amt, 50)), 2)
        if winning_mae_amt
        else 0.0,
        "optimal_sl_p50_r": round(float(np.percentile(winning_mae_r, 50)), 2)
        if winning_mae_r
        else 0.0,
        "optimal_tp_p50_pips": round(float(np.percentile(winning_mfe_pips, 50)), 1)
        if winning_mfe_pips
        else 0.0,
        "optimal_tp_p50_amount": round(float(np.percentile(winning_mfe_amt, 50)), 2)
        if winning_mfe_amt
        else 0.0,
        "optimal_tp_p50_r": round(float(np.percentile(winning_mfe_r, 50)), 2)
        if winning_mfe_r
        else 0.0,
        "optimal_tp_p90_pips": round(float(np.percentile(winning_mfe_pips, 90)), 1)
        if winning_mfe_pips
        else 0.0,
        "optimal_tp_p90_amount": round(float(np.percentile(winning_mfe_amt, 90)), 2)
        if winning_mfe_amt
        else 0.0,
        "optimal_tp_p90_r": round(float(np.percentile(winning_mfe_r, 90)), 2)
        if winning_mfe_r
        else 0.0,
        "mfe_capture_efficiency_pct": round(float(np.mean(efficiencies)), 1)
        if efficiencies
        else 0.0,
        "effective_capture_ratio_pct": round(float(np.mean(effective_captures)), 1)
        if effective_captures
        else 0.0,
        "total_left_on_table_r": round(total_left_on_table_r, 2),
        "avg_mae_pips": round(float(np.mean(all_mae_pips)), 1) if all_mae_pips else 0.0,
        "avg_mae_amount": round(float(np.mean(all_mae_amt)), 2) if all_mae_amt else 0.0,
        "avg_mae_r": round(avg_mae_r_val, 2),
        "avg_mfe_pips": round(float(np.mean(all_mfe_pips)), 1) if all_mfe_pips else 0.0,
        "avg_mfe_amount": round(float(np.mean(all_mfe_amt)), 2) if all_mfe_amt else 0.0,
        "avg_mfe_r": round(avg_mfe_r_val, 2),
        "edge_ratio": edge_ratio,
        "median_edge_ratio": median_edge_ratio,
        "trades": trade_rows,
    }
