"""Leaks, weather-corrected heating, price tiers, subscribed power and the best time to run an appliance."""

from __future__ import annotations

import math
from datetime import datetime, timedelta, timezone

import pytest

from custom_components.energy_hub.analytics import planning, utilities

TZ = timezone(timedelta(hours=1))
NOON = datetime(2026, 12, 17, 12, 0, tzinfo=TZ)


def test_leak_needs_a_whole_day_without_a_stop():
    found = utilities.leak([0.0, *[0.012] * 23, 0.08])
    assert found == utilities.Leak(0.012, 24)
    assert utilities.leak([0.012] * 23) is None
    assert utilities.leak([0.012] * 30 + [0.0]) is None
    # A meter read once a day: hours without a reading
    assert utilities.leak(([None] * 23 + [0.4]) * 3) is None


def test_unusual_day():
    assert utilities.unusual_day([0.3, 0.4] * 7, 1.2) == pytest.approx(0.35)
    assert utilities.unusual_day([0.3, 0.4] * 7, 0.6) is None
    assert utilities.unusual_day([0.3, 0.4] * 3, 1.2) is None
    assert utilities.unusual_day([0.0] * 20, 0.5) is None
    # Every Saturday is that high: usual
    assert utilities.unusual_day([0.3] * 13 + [1.3], 1.2) is None


def _winter(n: int, base: float = 9.0, slope: float = 4.0, noise: float = 0.0) -> list[tuple[float, float]]:
    temps = [8 + 7 * math.sin(i / 5) for i in range(n)]
    return [(base + slope * max(18 - t, 0) + noise * (-1) ** i, t) for i, t in enumerate(temps)]


def test_heating_model_finds_the_base_and_the_slope():
    model = utilities.heating_model(_winter(60, noise=2))
    assert model.base == pytest.approx(9, abs=0.5)
    assert model.slope == pytest.approx(4, abs=0.05)
    assert utilities.heating_model(_winter(20)) is None
    assert utilities.heating_model([(20.0, 5.0)] * 40) is None  # always the same weather
    assert utilities.heating_model([(10.0 + (i * 7) % 5, 8 + 7 * math.sin(i / 5)) for i in range(60)]) is None


def test_heating_drift_ignores_the_cold_but_not_a_real_rise():
    days = _winter(50) + [(9 + 4 * 25, -7.0)] * 14
    assert utilities.heating_drift(days) == pytest.approx(0, abs=0.01)
    days = _winter(50) + [(1.2 * (9 + 4 * 10), 8.0)] * 14
    assert utilities.heating_drift(days) == pytest.approx(0.2, abs=0.01)
    assert utilities.heating_drift(_winter(30)) is None


def test_tiers():
    tiers = [(15.0, 1.0), (100.0, 3.0)]
    assert utilities.tiered_cost(0, 10, 5, tiers) == 10
    assert utilities.tiered_cost(10, 10, 5, tiers) == 5 + 15
    assert utilities.tiered_cost(95, 10, 5, tiers) == 15 + 25
    assert utilities.tiered_cost(200, 2, 5, tiers) == 10
    assert utilities.tiered_cost(0, 3, 4.2) == pytest.approx(12.6)


def test_subscribed_power():
    year = [(1 + i // 31 % 12, 4.0 + (i % 10) / 10) for i in range(360)]
    advice = utilities.subscribed_power(year, 9)
    assert (advice.verdict, advice.kva, advice.peak) == ("lower", 6, 4.9)
    # Summer only: the winter's peaks are not known yet
    assert utilities.subscribed_power([(7, 4.0)] * 90, 9).verdict == "right"
    assert utilities.subscribed_power([*year, (1, 8.8)], 9) == utilities.PowerAdvice("tight", 12, 8.8)
    assert utilities.subscribed_power(year[:30], 9) is None


def _slots(prices: list[float], **changes) -> list[planning.Slot]:
    return [
        planning.Slot(NOON + i * planning.SLOT, p, **{k: v[i] for k, v in changes.items()})
        for i, p in enumerate(prices)
    ]


def test_cheapest_window_then_earliest():
    best = planning.windows(_slots([0.2, 0.2, 0.1, 0.1, 0.1, 0.2]), 60, 2)[0]
    assert (best.start, best.cost) == (NOON + timedelta(hours=1), 0.2)
    assert planning.windows(_slots([0.2]), 60, 2) == []
    # 45 minutes take two half hours
    assert planning.windows(_slots([0.2, 0.1, 0.1]), 45, 1)[0].end == NOON + timedelta(minutes=75)


def test_surplus_beats_a_lower_price_and_tense_hours_come_last():
    slots = _slots([0.2, 0.2, 0.15, 0.15], surplus_kwh=[1, 1, 0, 0])
    best = planning.windows(slots, 60, 2, export_price=0.04)[0]
    assert (best.start, best.solar_kwh, best.cost) == (NOON, 2, 0.08)
    slots = _slots([0.1, 0.1, 0.2, 0.2], tense=[True, True, False, False])
    assert planning.windows(slots, 60, 1)[0].start == NOON + timedelta(hours=1)
    assert planning.windows(slots[:2], 60, 1)[0].tense


def test_a_gap_in_the_prices_is_not_crossed():
    slots = _slots([0.1, 0.1, 0.1])
    assert len(planning.windows([slots[0], slots[2]], 60, 1)) == 0


def test_slot_start():
    assert planning.slot_start(NOON + timedelta(seconds=30)) == NOON
    assert planning.slot_start(NOON + timedelta(minutes=5)) == NOON + planning.SLOT


@pytest.mark.parametrize(
    ("attributes", "unit"),
    [
        ({"raw_today": [{"start": NOON, "end": NOON + timedelta(hours=1), "value": 0.12}]}, "EUR/kWh"),
        ({"prices": [{"from": NOON.isoformat(), "price": 12}]}, "ct/kWh"),
        ({"data": [{"start_time": NOON.isoformat(), "price_per_kwh": 120}]}, "EUR/MWh"),
    ],
)
def test_price_series(attributes, unit):
    series = planning.price_series(attributes, unit)
    assert planning.price_at(series, NOON + timedelta(minutes=30)) == pytest.approx(0.12)
    assert planning.price_at(series, NOON + timedelta(minutes=60)) is None


def test_price_series_skips_what_it_cannot_read():
    rows = [{"start": "soon", "value": 1}, {"start": "2026-12-17T12:00:00", "value": 1}, 3, {"start": NOON}]
    assert planning.price_series({"prices": rows}) == {}


def test_share_out():
    assert planning.share_out(10, [0, 1, 3, 1]) == [0, 2, 6, 2]
    assert planning.share_out(10, [0, 0]) == [0, 0]
