from __future__ import annotations

from unittest.mock import patch

import numpy as np

from backend.infrastructure.mt5.gateway import LiveMT5Gateway


def test_post_exit_mfe_buy_stops_when_initial_sl_crossed() -> None:
    gw = LiveMT5Gateway()
    close_t = 1795547100
    rate_dtype = np.dtype([("time", "i8"), ("high", "f8"), ("low", "f8")])
    mock_m1 = np.array(
        [
            # Pre-close minute (ignored)
            (close_t - 60, 1.1200, 1.0900),
            # Bar 1 after close: reaches 1.1060 (+60 pips from 1.1000), low 1.0980 > SL 1.0950
            (close_t, 1.1060, 1.0980),
            # Bar 2: crosses initial SL 1.0950 (low 1.0940) -> scan MUST stop here!
            (close_t + 60, 1.1150, 1.0940),
            # Bar 3: huge rally AFTER SL was hit (MUST NOT count)
            (close_t + 120, 1.1300, 1.1000),
        ],
        dtype=rate_dtype,
    )

    with (
        patch.object(gw, "is_connected", return_value=True),
        patch("backend.infrastructure.mt5.gateway.mt5.copy_rates_range", return_value=mock_m1),
        patch("backend.infrastructure.mt5.gateway.mt5.order_calc_profit", return_value=60.0),
    ):
        px, pips, amt = gw.calculate_post_exit_mfe(
            symbol="EURUSD",
            deal_type=0,
            open_price=1.1000,
            close_time=close_t,
            volume=0.10,
            initial_sl=1.0950,
            lookahead_minutes=60,
        )

    assert px == 0.006
    assert pips == 60.0
    assert amt == 60.0


def test_post_exit_mfe_sell_falls_back_to_m5_and_counts_when_sl_survives() -> None:
    gw = LiveMT5Gateway()
    close_t = 1795547100
    rate_dtype = np.dtype([("time", "i8"), ("high", "f8"), ("low", "f8")])
    mock_m5 = np.array(
        [
            # Bar 1: low 1.0920 (+80 pips from 1.1000), high 1.1030 < SL 1.1050
            (close_t, 1.1030, 1.0920),
            # Bar 2: low 1.0880 (+120 pips), high 1.1010 < SL 1.1050
            (close_t + 300, 1.1010, 1.0880),
            # Beyond 60m window (ignored)
            (close_t + 3660, 1.0900, 1.0500),
        ],
        dtype=rate_dtype,
    )

    def copy_rates_side_effect(_sym: str, tf: int, _from: object, _to: object) -> object:
        # Return empty on M1, mock_m5 on M5
        if tf == 1:  # mt5.TIMEFRAME_M1
            return None
        return mock_m5

    with (
        patch.object(gw, "is_connected", return_value=True),
        patch(
            "backend.infrastructure.mt5.gateway.mt5.copy_rates_range",
            side_effect=copy_rates_side_effect,
        ),
        patch("backend.infrastructure.mt5.gateway.mt5.order_calc_profit", return_value=120.0),
    ):
        px, pips, amt = gw.calculate_post_exit_mfe(
            symbol="EURUSD",
            deal_type=1,
            open_price=1.1000,
            close_time=close_t,
            volume=0.10,
            initial_sl=1.1050,
            lookahead_minutes=60,
        )

    assert px == 0.012
    assert pips == 120.0
    assert amt == 120.0


def test_post_exit_mfe_without_sl_scans_full_window() -> None:
    gw = LiveMT5Gateway()
    close_t = 1795547100
    rate_dtype = np.dtype([("time", "i8"), ("high", "f8"), ("low", "f8")])
    mock_m1 = np.array(
        [
            (close_t, 1.1050, 1.0900),
            (close_t + 1800, 1.1140, 1.0990),
        ],
        dtype=rate_dtype,
    )

    with (
        patch.object(gw, "is_connected", return_value=True),
        patch("backend.infrastructure.mt5.gateway.mt5.copy_rates_range", return_value=mock_m1),
        patch("backend.infrastructure.mt5.gateway.mt5.order_calc_profit", return_value=140.0),
    ):
        px, pips, amt = gw.calculate_post_exit_mfe(
            symbol="EURUSD",
            deal_type=0,
            open_price=1.1000,
            close_time=close_t,
            volume=0.10,
            initial_sl=0.0,
            lookahead_minutes=60,
        )

    assert px == 0.014
    assert pips == 140.0
    assert amt == 140.0
