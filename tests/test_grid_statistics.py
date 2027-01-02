"""The grid's meter known by its statistics only: an integration imports them a day or two late, without an entity."""

from __future__ import annotations

from datetime import UTC, date, datetime, timedelta
from unittest.mock import MagicMock, patch

import pytest
from homeassistant.core import HomeAssistant
from homeassistant.util import dt as dt_util

from custom_components.energy_hub import recorder_history
from custom_components.energy_hub.config import parse
from custom_components.energy_hub.coordinator import EnergyHubCoordinator
from custom_components.energy_hub.engine import build_snapshot
from custom_components.energy_hub.history import ConsumerReading, History, Reading
from custom_components.energy_hub.home_view import is_home_view
from custom_components.energy_hub.sources import (
    ConsumerSource,
    Installation,
    discover,
    settle_grid_statistics,
)

METER, COST = "supplier:meter", "supplier:meter_cost"
GRID = {"type": "grid", "stat_energy_from": METER, "stat_cost": COST}
NOW = datetime(2026, 12, 17, 14, 0, tzinfo=UTC)
OVEN = ConsumerSource("oven", "Oven", None, None)


def _day(ago: int) -> str:
    return (NOW.date() - timedelta(days=ago)).isoformat()


def _found(hass: HomeAssistant, source: dict, yaml: dict | None = None) -> Installation:
    cfg = parse(yaml or {})
    inst = discover(hass, cfg, {"energy_sources": [source]}, [])
    settle_grid_statistics(cfg, inst)
    return inst


def _live(history: History, ago: int, hours: int = 3) -> None:
    """A day recorded by Energy Hub itself, without a meter of the grid: only an oven of 1 kW is measured."""
    start = NOW.replace(hour=8) - timedelta(days=ago)
    for n in range(hours * 12 + 1):
        at = start + timedelta(minutes=5 * n)
        oven = {"oven": ConsumerReading(1.0)}
        history.add(Reading(t=at.timestamp(), consumers=oven, import_price=0.2), at)


def _published(first: int, last: int, kwh: float = 10.0, eur: float = 2.0) -> dict:
    return {_day(n): {"import": kwh, "import_eur": eur, "seconds": 86400} for n in range(first, last - 1, -1)}


async def _read(hass: HomeAssistant, history: History, inst: Installation, stats: dict, days=None, yaml=None) -> int:
    class _Recorder:
        async def async_add_executor_job(self, func, _hass, start, end, ids, period, units, types):
            assert (func.__name__, period, units["energy"]) == ("statistics_during_period", "hour", "kWh")
            assert set(inst.grid_statistics) <= ids
            inside = lambda row: start.timestamp() <= row["start"] < end.timestamp()  # noqa: E731
            return {k: [row for row in rows if inside(row)] for k, rows in stats.items()}

    with (
        patch("homeassistant.components.recorder.get_instance", return_value=_Recorder()),
        patch.object(dt_util, "now", return_value=NOW),
    ):
        return await recorder_history.async_read_grid(hass, history, inst, parse(yaml or {}), days)


def _hours(ago: int, values: list[float]) -> list[dict]:
    midnight = dt_util.start_of_local_day(date.fromisoformat(_day(ago)))
    return [{"start": (midnight + timedelta(hours=h)).timestamp(), "change": v} for h, v in enumerate(values)]


async def test_the_meter_is_found_unless_the_draw_is_read_live(hass: HomeAssistant):
    inst = _found(hass, GRID)
    assert (inst.grid_statistics, inst.grid_costs) == ([METER], [COST])
    assert not inst.roles.get("grid_import_energy") and METER not in inst.entity_ids()
    assert is_home_view(parse({}), inst)
    # The dashboard of older versions lists the flows
    old = {"type": "grid", "flow_from": [{"stat_energy_from": METER, "stat_cost": COST}], "flow_to": []}
    assert _found(hass, old).grid_statistics == [METER]
    # A cost known for one meter of two says nothing of the total
    two = {"type": "grid", "flow_from": [*old["flow_from"], {"stat_energy_from": "supplier:second"}]}
    assert (_found(hass, two).grid_statistics, _found(hass, two).grid_costs) == ([METER, "supplier:second"], [])
    # A meter read live, and a home with solar panels, are left as they were
    for role in ("grid_power", "grid_import_energy", "load_power"):
        assert not _found(hass, GRID, {"entities": {role: "sensor.mine"}}).grid_statistics
    solar = _found(hass, GRID, {"planes": [{"kwp": 3}]})
    assert not solar.grid_statistics and not solar.grid_costs
    assert not solar.roles.get("grid_import_energy")
    # ... the flows listed by older versions included: the past of a solar home is rebuilt from them
    sold = {**old, "flow_to": [{"stat_energy_to": "supplier:sold"}]}
    solar = _found(hass, sold, {"planes": [{"kwp": 3}]})
    assert not solar.grid_statistics
    ids = recorder_history.statistic_ids(solar)
    assert (ids["import"], ids["export"]) == ([METER], ["supplier:sold"])


async def test_the_days_published_are_read(hass: HomeAssistant):
    await hass.config.async_set_time_zone("Europe/Paris")
    history = History()
    _live(history, 1)
    before = dict(history.days[_day(1)])
    inst = _found(hass, GRID)
    inst.consumers = [OVEN]
    stats = {
        METER: _hours(3, [12.0]) + _hours(2, [0.5] * 24) + _hours(1, [0.25] * 24) + _hours(0, [9.0]),
        COST: _hours(3, [3.0]) + _hours(2, [0.1] * 24) + _hours(1, [0.05] * 24),
    }
    assert await _read(hass, history, inst, stats) == 3
    yesterday = history.days[_day(1)]
    assert (yesterday["import"], yesterday["load"], yesterday["import_eur"]) == (6.0, 6.0, pytest.approx(1.2))
    assert yesterday["consumers"] == before["consumers"]
    assert yesterday["imp48"] == [0.125] * 48
    # A total a day, at its first hour: known, but not when it was drawn
    assert (history.days[_day(3)]["import"], history.days[_day(3)]["import_eur"]) == (12.0, 3.0)
    assert "imp48" not in history.days[_day(3)]
    # Today is not told, even when its first hours are there
    assert not history.days.get(_day(0), {}).get("published")
    # Read again: nothing changes, nothing adds up; a correction replaces the day
    assert await _read(hass, history, inst, stats, 30) == 0
    stats[METER] = _hours(1, [0.5] * 24)
    history.cache["comparator_key"] = "x"
    assert await _read(hass, history, inst, stats, 1) == 1
    assert history.days[_day(1)]["import"] == 12.0 and "comparator_key" not in history.cache
    assert History.from_json(history.to_json()).days == history.days


async def test_the_past_of_the_devices_is_read_with_the_meter(hass: HomeAssistant):
    await hass.config.async_set_time_zone("Europe/Paris")
    history = History()
    _live(history, 1)
    inst = _found(hass, GRID)
    inst.roles["tariff_price"] = "sensor.price"
    inst.consumers = [
        ConsumerSource("oven", "Oven", "energy", energy="sensor.oven"),
        ConsumerSource("fridge", "Fridge", "energy", energy="sensor.fridge"),
        ConsumerSource("car", "Car", "energy", energy="sensor.car", separate_meter=True),
        ConsumerSource("fan", "Fan", "energy", energy="sensor.fan", import_price=0.5),
    ]
    inst.sub_consumers = [ConsumerSource("lamp", "Lamp", "energy", energy="sensor.lamp", parent="oven")]
    history.sub_filled = ["lamp"]
    prices = [{**row, "mean": 0.1 if h < 12 else 0.3} for h, row in enumerate(_hours(2, [0.0] * 24))]
    stats = {
        # 2 days ago: 1 kWh an hour, counted twice the price of the entity
        METER: _hours(3, [12.0]) + _hours(2, [1.0] * 24) + _hours(1, [0.25] * 24) + _hours(0, [9.0]),
        COST: _hours(3, [3.0]) + _hours(2, [0.4] * 24) + _hours(1, [0.05] * 24),
        "sensor.price": prices,
        "sensor.oven": _hours(2, [2.0]) + _hours(1, [0.0, 4.0]) + _hours(0, [1.0]),
        # A counter that jumps, then hours without anything
        "sensor.fridge": _hours(3, [500.0]) + _hours(2, [0.0] * 23 + [1.0]) + _hours(1, [-3.0]),
        "sensor.car": _hours(2, [5.0]),
        "sensor.fan": _hours(2, [1.0]),
    }
    await _read(hass, history, inst, stats)
    before = history.days[_day(2)]
    assert before["import"] == 24.0 and set(before["consumers"]) == {"oven", "fridge", "fan"}
    # At the price of its hour, the day costing what the meter's integration says
    assert before["consumers"]["oven"] == [2.0, 0.0, pytest.approx(0.4)]
    assert before["consumers"]["fridge"] == [1.0, 0.0, pytest.approx(0.6)]
    assert before["consumers"]["fan"] == [1.0, 0.0, pytest.approx(0.5)]
    # Never more than the meter; at the mean price of a day told as one total
    assert history.days[_day(3)]["consumers"]["fridge"] == [12.0, 0.0, pytest.approx(3.0)]
    # A day recorded in part is completed: 3 kWh at 0.2 live, 1 more at the day's mean
    assert history.days[_day(1)]["consumers"]["oven"] == [pytest.approx(4.0), 0.0, pytest.approx(0.8)]
    assert not history.days.get(_day(0), {}).get("consumers")
    # Remembered, and nothing adds up when read again
    assert (history.filled, history.sub_filled) == (["fan", "fridge", "oven"], [])
    assert await _read(hass, history, inst, stats) == 0
    assert History.from_json(history.to_json()).filled == history.filled
    rows = {r["key"]: r["kwh"] for r in build_snapshot(history, inst, parse({}), None, NOW)["home"]["ranking"]["7d"]}
    assert (rows["oven"], rows["rest"]) == (6.0, pytest.approx(42 - 6 - 13 - 1))


async def test_all_the_days_are_read_again_for_a_new_device(hass: HomeAssistant):
    coordinator = EnergyHubCoordinator.__new__(EnergyHubCoordinator)
    coordinator.hass, coordinator.cfg, coordinator.history = hass, parse({}), History()
    coordinator.history.publish_grid(_published(5, 1), _day(0), set())
    fridge = ConsumerSource("fridge", "Fridge", "energy", energy="sensor.fridge")
    coordinator.installation = Installation(grid_statistics=[METER], consumers=[OVEN, fridge])
    with patch.object(recorder_history, "async_read_grid") as read:
        await coordinator._async_read_grid()
        coordinator.history.filled = ["fridge"]
        await coordinator._async_read_grid()
    assert [call.args[4] for call in read.call_args_list] == [None, 30]


async def test_without_a_cost_the_contract_values_the_days(hass: HomeAssistant):
    await hass.config.async_set_time_zone("Europe/Paris")
    history = History()
    inst = _found(hass, {k: v for k, v in GRID.items() if k != "stat_cost"})
    yaml = {
        "tariff": {"contract": "hphc", "kva": 6, "offpeak": "00:00-08:00"},
    }
    await _read(hass, history, inst, {METER: _hours(2, [24.0]) + _hours(1, [1.0] * 24)}, yaml=yaml)
    detailed, total = history.days[_day(1)], history.days[_day(2)]
    assert detailed["import_eur"] > 0
    # The same use, told as one total: the mean price of the day, not the night's
    assert total["import_eur"] == pytest.approx(detailed["import_eur"], abs=0.001)


def test_a_consumer_on_its_own_meter_is_added_once():
    history = History()
    history.days = {_day(1): {**_published(1, 1)[_day(1)], "consumers": {"car": [4.0, 0.0, 1.0]}}}
    history.days[_day(1)] |= {"batt_in": {}, "batt_out": {}}
    for _ in range(2):
        history.publish_grid(_published(1, 1), _day(0), {"car"})
        day = history.days[_day(1)]
        assert (day["import"], day["load"], day["import_eur"]) == (14.0, 14.0, 3.0)


@pytest.mark.parametrize("late", [1, 3])
def test_a_day_not_published_is_not_a_day_without_use(late: int):
    history = History()
    for ago in range(late, -1, -1):
        _live(history, ago)
    history.publish_grid(_published(40, late), _day(0), set())
    inst = Installation(grid_statistics=[METER], grid_costs=[COST], consumers=[OVEN])
    home = build_snapshot(history, inst, parse({"budget": 80}), None, NOW)["home"]
    assert (home["today"]["kwh"], home["today"]["eur"]) == (None, None)
    assert home["published"] == {"d": _day(late), "kwh": 10.0, "eur": 2.0}
    assert home["avg_day_kwh"] == 10.0
    # 2 a day, all the 31 days of the month: those waited for are counted at the mean
    assert home["month"]["projected"] == pytest.approx(62.0)
    assert home["month"]["spent"] == pytest.approx(2.0 * (17 - late))
    # What is left excludes what the days waited for will have cost, today aside
    left = 80 - 2.0 * (17 - late) - 2.0 * (late - 1)
    assert home["month"]["left_per_day"] == pytest.approx(left / 15, abs=0.01)
    week = {row["d"]: row["kwh"] for row in home["periods"]["7d"]}
    assert (week[_day(0)], week[_day(late)]) == (None, 10.0)
    meter = next(m for m in home["meters"] if m["kind"] == "electricity")
    assert (meter["today"], meter["last"], meter["unit"]) == (None, [_day(late), 10.0], "kWh")
    # The oven is weighed against the days whose total is known
    rows = {row["key"]: row["kwh"] for row in home["ranking"]["7d"]}
    assert rows["oven"] == pytest.approx(3.0) and sum(rows.values()) == pytest.approx(10.0 * (7 - late))


def test_the_subscribed_power_waits_for_no_peak():
    history = History()
    history.publish_grid(_published(40, 1), _day(0), set())
    cfg = parse({"tariff": {"contract": "base", "kva": 9}})
    late = Installation(grid_statistics=[METER], grid_costs=[COST])
    assert build_snapshot(history, late, cfg, None, NOW)["utilities"]["power"] is None
    live = Installation(roles={"grid_power": "sensor.grid"})
    assert build_snapshot(history, live, cfg, None, NOW)["utilities"]["power"]["verdict"] is None


def test_the_month_that_just_ended_waits_for_its_last_days():
    history = History()
    inst = Installation(grid_statistics=[METER], grid_costs=[COST])
    now = NOW.replace(month=12, day=1)
    ended = {(date(2026, 11, 1) + timedelta(days=n)).isoformat(): _published(1, 1)[_day(1)] for n in range(30)}
    late = {k: v for k, v in ended.items() if k < "2026-11-30"}
    history.publish_grid(late, "2026-12-01", set())
    rows = {r["m"]: r for r in build_snapshot(history, inst, parse({}), None, now)["months"]["rows"]}
    assert "electricity" not in rows.get("2026-11", {})
    history.publish_grid(ended, "2026-12-01", set())
    rows = {r["m"]: r for r in build_snapshot(history, inst, parse({}), None, now)["months"]["rows"]}
    assert rows["2026-11"]["electricity"][:1] == [300.0]


def test_without_a_tariff_the_devices_cost_the_mean_price_published():
    coordinator = EnergyHubCoordinator.__new__(EnergyHubCoordinator)
    coordinator.cfg, coordinator.history = parse({}), History()
    coordinator.installation = Installation(grid_statistics=[METER], grid_costs=[COST])
    coordinator.hass = MagicMock()
    default = coordinator._price(NOW, None)
    coordinator.history.publish_grid(_published(5, 1, 10.0, 3.0), _day(0), set())
    assert (default, coordinator._price(NOW, None)) == (0.2016, pytest.approx(0.3))
    coordinator.cfg = parse({"tariff": {"import": 0.25}})
    assert coordinator._price(NOW, None) == 0.25
