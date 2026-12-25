"""Month by month: costs, comparisons and the report of the month that ended."""

from __future__ import annotations

from datetime import timedelta

import pytest

from custom_components.energy_hub.config import parse
from custom_components.energy_hub.engine import build_snapshot
from custom_components.energy_hub.history import History, Reading
from custom_components.energy_hub.sources import ConsumerSource, Installation

from .test_household import NOW, _history, _snap

YAML = {
    "tariff": {
        "contract": "hphc",
        "kva": 6,
        "offpeak": "22:00-06:00",
        "water": {"price": 4, "subscription": 60},
        "gas": {"price_kwh": 0.1, "kwh_per_m3": 10},
    },
    "budget": {"electricity": 100, "total": 150},
}


def _rows(snap: dict) -> dict:
    return {r["m"]: r for r in snap["months"]["rows"]}


def test_each_month_with_its_subscriptions():
    history = _history(420, **{"import": 10.0, "import_eur": 2.0, "water": 0.3, "gas": 1.0})
    snap = _snap(history, YAML, water_meter="sensor.w", gas_meter="sensor.g")
    rows = _rows(snap)
    november = rows["2026-11"]
    assert november["water"] == [9.0, pytest.approx(9 * 4 + 5)]
    assert november["gas"] == [30.0, pytest.approx(30.0)]
    assert november["electricity"][0] == 300
    assert november["electricity"][1] > 60
    assert november["eur"] == pytest.approx(sum(november[k][1] for k in ("electricity", "water", "gas")), abs=0.02)
    # Recording began on 23 October 2025: too few days of it to compare with
    assert "2025-10" not in rows
    assert "2025-11" in rows
    report = snap["months"]["report"]
    assert report["m"] == "2026-11"
    assert report["change"] == pytest.approx(0, abs=0.005)
    assert report["over"] == pytest.approx(november["eur"] - 150, abs=0.02)


def test_an_energy_added_since_is_no_rise():
    history = _history(420, **{"import": 10.0, "import_eur": 2.0, "gas": 1.0})
    for key, day in history.days.items():
        if key < "2026-06":
            del day["gas"]
    report = _snap(history, YAML, gas_meter="sensor.g")["months"]["report"]
    assert report["change"] is None
    assert [k["change"] for k in report["kinds"]] == [0.0, None]


def test_the_gas_at_the_same_weather():
    def temp(n: int) -> list[float]:
        # A year ago was 4 °C colder
        day = NOW.date() - timedelta(days=n)
        return [(3 if n > 200 else 7) + day.toordinal() % 9, 1]

    def gas(n: int) -> float:
        return (2 + 0.5 * max(18 - temp(n)[0], 0)) * (0.9 if n < 60 else 1.0)

    history = _history(420, **{"import": 1.0, "gas": gas, "temp": temp})
    (_power, item) = _snap(history, YAML, gas_meter="sensor.g")["months"]["report"]["kinds"]
    assert item["change"] < -0.25
    assert item["same_weather"] == pytest.approx(-0.1, abs=0.03)


def test_what_was_gained_off_peak():
    history = _history(60, **{"import": 10.0, "import_eur": 2.0})
    for day in history.days.values():
        # 2 kWh a day at night by the car, 1 kWh at noon by the hob
        day["consumers"] = {"car": [2.0, 0.0, 2.0 * 0.15], "hob": [1.0, 0.0, 0.2], "tv": [1.0, 0.0, 0.1]}
    inst = Installation(
        roles={"grid_power": "sensor.linky"},
        consumers=[
            ConsumerSource("car", "Car", "yaml", kind="ev_charger"),
            ConsumerSource("hob", "Hob", "yaml"),
            ConsumerSource("tv", "TV", "yaml"),
        ],
    )
    report = build_snapshot(history, inst, parse(YAML), None, NOW)["months"]["report"]
    (car,) = report["shifts"]
    assert (car["name"], car["kwh"]) == ("Car", 60)
    assert 0 < report["shifted_eur"] < 60 * 0.15
    flat = parse({"tariff": {"import": 0.2}})
    assert build_snapshot(history, inst, flat, None, NOW)["months"]["report"]["shifts"] == []


def test_each_meter_apart():
    history = History()
    garden = "sensor.garden"
    for minutes, house, other in ((0, 10.0, 5.0), (10, 10.4, 5.1)):
        at = NOW + timedelta(minutes=minutes)
        reading = Reading(t=at.timestamp(), meters={"water": (house, "m³")}, more_meters={("water", garden): other})
        history.add(reading, at)
    inst = Installation(roles={"grid_power": "sensor.l", "water_meter": "sensor.w"}, more_meters={"water": [garden]})
    inst.meter_names = {"sensor.w": "House", garden: "Garden"}
    (water,) = build_snapshot(history, inst, parse({}), None, NOW)["utilities"]["items"]
    assert water["by_meter"] == [{"name": "House", "used": 0.4}, {"name": "Garden", "used": 0.1}]


def test_nothing_recorded_no_report():
    snap = _snap(History(), YAML)
    assert snap["months"]["report"] is None
