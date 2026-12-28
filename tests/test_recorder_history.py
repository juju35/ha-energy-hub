"""The past days rebuilt from the recorder's long-term statistics (#71)."""

from __future__ import annotations

from datetime import date, datetime, timedelta
from typing import Any
from unittest.mock import patch

import pytest
from homeassistant.core import HomeAssistant
from homeassistant.util import dt as dt_util

from custom_components.energy_hub import recorder_history
from custom_components.energy_hub.config import parse
from custom_components.energy_hub.engine import build_snapshot
from custom_components.energy_hub.history import RECORDER_SOURCE, History, HourTotals, recorder_days
from custom_components.energy_hub.sources import BatterySource, ConsumerSource, Installation

TZ = dt_util.get_time_zone("Europe/Paris")


def _hour(day: date, hour: int) -> datetime:
    return datetime(day.year, day.month, day.day, hour, tzinfo=TZ)


def _ts(day: date, hour: int) -> float:
    return _hour(day, hour).timestamp()


def test_recorder_days_totals_load_and_prices():
    day = date(2025, 6, 1)
    hours = {
        _ts(day, 8): HourTotals(pv=1.0, grid_import=0.5, grid_export=0.0, import_price=0.2),
        _ts(day, 12): HourTotals(
            pv=3.0, grid_import=0.0, grid_export=1.5, batt_in={"b": 0.5}, import_price=0.2, export_price=0.1
        ),
        _ts(day, 20): HourTotals(pv=0.0, grid_import=0.2, grid_export=0.0, batt_out={"b": 0.4}, import_price=0.3),
    }
    rec = recorder_days(hours, TZ, grid_expected=True)["2025-06-01"]
    assert rec["source"] == RECORDER_SOURCE
    assert (rec["pv"], rec["import"], rec["export"]) == (4.0, 0.7, 1.5)
    # load = pv + import − export − charge + discharge, hour by hour
    assert rec["load"] == round(1.5 + 1.0 + 0.6, 4)
    assert rec["batt_in"] == {"b": 0.5} and rec["batt_out"] == {"b": 0.4}
    assert rec["self_eur"] == round(1.0 * 0.2 + 1.5 * 0.2, 4)
    assert rec["import_eur"] == round(0.5 * 0.2 + 0.2 * 0.3, 4)
    assert rec["export_eur"] == 0.15 and rec["export_priced"] == 1.5
    assert rec["imp48"][16] == rec["imp48"][17] == 0.25
    # No 5-minute detail: the trend analyses leave the day out.
    assert rec["clearsky"] == 0 and rec["expected"] == 0 and rec["peak"] == 0


def test_recorder_days_without_solar_or_price():
    day = date(2025, 6, 2)
    days = recorder_days(
        {
            _ts(day, 10): HourTotals(grid_import=1.0),  # no solar statistic at all that day: skipped
            _ts(day + timedelta(days=1), 10): HourTotals(pv=2.0, grid_import=0.1, import_price=0.2),
            _ts(day + timedelta(days=1), 11): HourTotals(pv=2.0, grid_import=0.1),
        },
        TZ,
    )
    assert list(days) == ["2025-06-03"]
    # An hour without a price: the day is valued at the flat price (no self_eur), like an older recorded day.
    assert "self_eur" not in days["2025-06-03"] and "import_eur" not in days["2025-06-03"]


def test_merge_never_replaces_recorded_days():
    h = History()
    h.day(date(2025, 6, 2))["pv"] = 9.0  # recorded by Energy Hub
    h.days["2025-05-30"] = {"date": "2025-05-30", "source": RECORDER_SOURCE, "pv": 1.0}
    h.cache["comparator_key"] = "x"
    records = {
        k: {"date": k, "source": RECORDER_SOURCE, "pv": 5.0, "imp48": [0.0] * 48}
        for k in ("2025-05-30", "2025-06-01", "2025-06-02", "2025-06-03")
    }
    old = h.days
    assert h.merge_recorder_days(records, before="2025-06-03") == 2
    assert h.days is not old  # swapped in: the snapshot's thread may be reading the old dict
    assert h.days["2025-06-02"]["pv"] == 9.0
    assert h.days["2025-05-30"]["pv"] == 5.0  # an earlier rebuild is replaced
    assert "2025-06-03" not in h.days  # today stays Energy Hub's
    assert "comparator_key" not in h.cache


def test_needs_rebuild_and_start():
    today = date(2026, 12, 9)
    cfg = parse({"installation": {"commissioned": "2024-12-01"}})
    assert recorder_history.rebuild_start(cfg, today) == date(2024, 12, 1)
    h = History()
    assert recorder_history.needs_rebuild(h, cfg, today)
    h.rebuilt = {"start": "2024-12-01"}
    assert not recorder_history.needs_rebuild(h, cfg, today)
    cfg.commissioned = date(2024, 6, 1)
    assert recorder_history.needs_rebuild(h, cfg, today)
    # Without a commissioning date: as far back as the history keeps days.
    assert recorder_history.rebuild_start(parse({}), today) == today - timedelta(days=799)


def test_statistic_ids_and_hours():
    inst = Installation()
    inst.roles = {"pv_energy": "sensor.pv", "grid_power": "sensor.grid", "tariff_price": "sensor.price"}
    inst.batteries = [
        BatterySource(key="b", name="B", platform="x", charge_energy="sensor.in", discharge_energy="sensor.out")
    ]
    ids = recorder_history.statistic_ids(inst)
    assert ids == {
        "pv": ["sensor.pv"],
        "grid_power": ["sensor.grid"],
        "in:b": ["sensor.in"],
        "out:b": ["sensor.out"],
        "import_price": ["sensor.price"],
    }
    t0 = _hour(date(2025, 6, 1), 12)
    t1 = t0 + timedelta(hours=1)
    stats: dict[str, list[dict[str, Any]]] = {
        "sensor.pv": [{"start": t0.timestamp(), "change": 2.0}, {"start": t1.timestamp(), "change": 1.0}],
        "sensor.grid": [{"start": t0.timestamp(), "mean": 1.5}, {"start": t1.timestamp(), "mean": -0.5}],
        "sensor.in": [{"start": t0.timestamp(), "change": 0.3}],
        "sensor.out": [{"start": t1.timestamp(), "change": 0.2}],
        "sensor.price": [{"start": t0.timestamp(), "mean": 0.25}],
    }
    hours = recorder_history.hours_from_statistics(ids, stats, grid_export_positive=True, price_at=lambda _t: 0.1)
    a, b = hours[t0.timestamp()], hours[t1.timestamp()]
    assert (a.pv, a.grid_import, a.grid_export) == (2.0, 0.0, 1.5)  # export positive: 1.5 kW sold
    assert (b.grid_import, b.grid_export) == (0.5, 0.0)
    assert a.batt_in == {"b": 0.3} and b.batt_out == {"b": 0.2}
    assert a.import_price == 0.25 and b.import_price == 0.1  # the entity's mean, else the contract's price
    # An entity in cents: its hours are converted, not those the contract fills.
    cents = recorder_history.hours_from_statistics(
        ids, stats, price_at=lambda _t: 0.1, price_factors={"import_price": 0.01}
    )
    assert (cents[t0.timestamp()].import_price, cents[t1.timestamp()].import_price) == (0.0025, 0.1)


def test_pv_power_mean_fallback():
    inst = Installation()
    inst.roles = {"pv_power": "sensor.a", "grid_import_energy": "sensor.i", "grid_export_energy": "sensor.e"}
    inst.alternatives = {"pv_power": ["sensor.b"]}
    ids = recorder_history.statistic_ids(inst)
    assert ids["pv_power"] == ["sensor.a", "sensor.b"] and "grid_power" not in ids
    t0 = _hour(date(2025, 6, 1), 12)
    stats = {"sensor.a": [{"start": t0, "mean": 1.0}], "sensor.b": [{"start": t0, "mean": 0.5}]}
    assert recorder_history.hours_from_statistics(ids, stats)[t0.timestamp()].pv == 1.5


def test_rebuilt_days_count_in_finances():
    today = date(2026, 12, 9)
    cfg = parse({"installation": {"cost": 1000, "commissioned": "2024-12-01"}, "tariff": {"import": 0.2}})
    h = History()
    h.day(today - timedelta(days=1)).update({"pv": 0.5, "export": 0.0})
    before = build_snapshot(h, Installation(), cfg, None, datetime(2026, 12, 9, 12, tzinfo=TZ), {}, False)
    hours = {
        _ts(today - timedelta(days=d), 12): HourTotals(pv=10.0, grid_import=0.0, grid_export=0.0) for d in range(2, 300)
    }
    assert h.merge_recorder_days(recorder_days(hours, TZ, grid_expected=True), today.isoformat()) == 298
    after = build_snapshot(h, Installation(), cfg, None, datetime(2026, 12, 9, 12, tzinfo=TZ), {}, False)
    assert (
        after["history"]["recorder_days"] == 298 and after["history"]["days"] == 300
    )  # with today, opened by the snapshot
    assert after["finances"]["year"] > before["finances"]["year"] * 100


async def test_websocket_rebuild(hass: HomeAssistant, hass_ws_client) -> None:
    """The Settings tab's button: refused in the demo; otherwise rebuilds and answers how many days."""
    from tests.test_init import _setup_demo  # noqa: PLC0415

    await _setup_demo(hass)
    client = await hass_ws_client(hass)
    await client.send_json_auto_id({"type": "energy_hub/rebuild_history"})
    msg = await client.receive_json()
    assert not msg["success"] and msg["error"]["code"] in ("demo", "no_recorder")

    coordinator = hass.config_entries.async_entries("energy_hub")[0].runtime_data
    with (
        patch.object(coordinator.cfg, "demo", False),
        patch.object(recorder_history, "async_rebuild", return_value=12) as rebuild,
    ):
        hass.config.components.add("recorder")
        await client.send_json_auto_id({"type": "energy_hub/rebuild_history"})
        msg = await client.receive_json()
    assert msg["success"] and msg["result"] == {"days": 12}
    rebuild.assert_called_once()


async def test_async_rebuild_reads_statistics(hass: HomeAssistant) -> None:
    """From the recorder's rows to the history: the missing days written, the attempt remembered."""
    await hass.config.async_set_time_zone("Europe/Paris")
    today = dt_util.now().date()
    cfg = parse({"installation": {"commissioned": (today - timedelta(days=3)).isoformat()}})
    inst = Installation()
    inst.roles = {"pv_energy": "sensor.pv", "grid_import_energy": "sensor.imp", "grid_export_energy": "sensor.exp"}
    h = History()
    h.day(today - timedelta(days=1))["pv"] = 7.0  # recorded by Energy Hub: kept
    noon = [dt_util.start_of_local_day(today - timedelta(days=d)) + timedelta(hours=12) for d in (3, 2, 1)]
    rows = {
        "sensor.pv": [{"start": t.timestamp(), "change": 4.0} for t in noon],
        "sensor.imp": [{"start": t.timestamp(), "change": 1.0} for t in noon],
        "sensor.exp": [{"start": t.timestamp(), "change": 2.0} for t in noon],
    }

    class _Recorder:
        async def async_add_executor_job(self, func, *args):
            assert func.__name__ == "statistics_during_period"
            assert args[3] == {"sensor.pv", "sensor.imp", "sensor.exp"} and args[4] == "hour"
            return rows

    with patch("homeassistant.components.recorder.get_instance", return_value=_Recorder()):
        written = await recorder_history.async_rebuild(hass, h, inst, cfg)
    assert written == 2
    key = (today - timedelta(days=3)).isoformat()
    assert h.days[key]["pv"] == 4.0 and h.days[key]["load"] == 3.0
    assert h.days[(today - timedelta(days=1)).isoformat()]["pv"] == 7.0
    assert h.rebuilt["start"] == key and h.rebuilt["days"] == 2
    assert not recorder_history.needs_rebuild(h, cfg, today)


async def test_every_solar_source_of_the_energy_dashboard(hass: HomeAssistant) -> None:
    """Two systems, two solar meters in the Energy dashboard: both are read and added up."""
    from custom_components.energy_hub.sources import _from_energy_prefs  # noqa: PLC0415

    inst = Installation()
    prefs = {
        "energy_sources": [
            {"type": "solar", "stat_energy_from": "sensor.solarflow"},
            {"type": "solar", "stat_energy_from": "sensor.second"},
        ]
    }
    _from_energy_prefs(prefs, inst, hass)
    assert inst.roles["pv_energy"] == "sensor.solarflow"
    ids = recorder_history.statistic_ids(inst)
    assert ids["pv"] == ["sensor.solarflow", "sensor.second"]
    t0 = _hour(date(2025, 6, 1), 12)
    stats = {"sensor.solarflow": [{"start": t0, "change": 1.0}], "sensor.second": [{"start": t0, "change": 2.5}]}
    assert recorder_history.hours_from_statistics(ids, stats)[t0.timestamp()].pv == 3.5


def test_power_sensors_when_they_outnumber_the_solar_meters():
    """A second system without a meter of its own: the live total adds two power sensors, so does the rebuild."""
    inst = Installation()
    inst.roles = {"pv_energy": "sensor.pv_energy", "pv_power": "sensor.a"}
    inst.alternatives = {"pv_power": ["sensor.b"]}
    ids = recorder_history.statistic_ids(inst)
    assert ids.get("pv_power") == ["sensor.a", "sensor.b"] and "pv" not in ids
    inst.alternatives = {}
    assert recorder_history.statistic_ids(inst) == {"pv": ["sensor.pv_energy"]}


def test_day_without_export_statistic_is_left_out():
    """Produced without an export statistic: what was sold cannot be told apart, so the day is not counted."""
    day = date(2025, 6, 1)
    hours = {
        _ts(day, 12): HourTotals(pv=3.0, grid_import=0.0, import_price=0.25),
        _ts(day + timedelta(days=1), 12): HourTotals(pv=3.0, grid_import=0.0, grid_export=1.0, import_price=0.25),
    }
    assert list(recorder_days(hours, TZ, grid_expected=True)) == ["2025-06-02"]
    # No grid meter at all: nothing is exported, as for the live readings.
    assert recorder_days(hours, TZ)["2025-06-01"]["self_eur"] == 0.75


def test_draw_unknown_keeps_the_flat_price():
    day = date(2025, 6, 1)
    rec = recorder_days({_ts(day, 12): HourTotals(pv=3.0, grid_export=1.0, import_price=0.25)}, TZ, grid_expected=True)
    assert "self_eur" not in rec["2025-06-01"]


def test_autumn_clock_change_keeps_both_hours():
    """The two 2:00 hours of the last Sunday of October are two hours, not one."""
    first = datetime(2025, 10, 26, 0, tzinfo=dt_util.UTC).timestamp()  # 02:00+02:00
    second = first + 3600  # 02:00+01:00
    ids = {"pv": ["sensor.pv"], "import": ["sensor.imp"], "export": ["sensor.exp"]}
    stats = {
        "sensor.pv": [{"start": first, "change": 0.0}, {"start": second, "change": 0.0}],
        "sensor.imp": [{"start": first, "change": 0.4}, {"start": second, "change": 0.6}],
        "sensor.exp": [{"start": first, "change": 0.0}, {"start": second, "change": 0.0}],
    }
    hours = recorder_history.hours_from_statistics(ids, stats)
    assert len(hours) == 2
    rec = recorder_days(hours, TZ, grid_expected=True)["2025-10-26"]
    assert rec["import"] == 1.0 and rec["imp48"][4] + rec["imp48"][5] == 1.0


async def test_failed_or_empty_attempt_is_tried_again(hass: HomeAssistant) -> None:
    """A recorder that fails, or no solar entity yet: nothing remembered, the next start tries again."""
    cfg = parse({"installation": {"commissioned": "2025-01-01"}})
    h = History()
    assert await recorder_history.async_rebuild(hass, h, Installation(), cfg) == 0
    assert h.rebuilt == {}
    inst = Installation()
    inst.roles = {"pv_energy": "sensor.pv"}

    class _Broken:
        async def async_add_executor_job(self, *_args):
            raise RuntimeError("database is migrating")

    with (
        patch("homeassistant.components.recorder.get_instance", return_value=_Broken()),
        pytest.raises(RuntimeError),
    ):
        await recorder_history.async_rebuild(hass, h, inst, cfg)
    assert h.rebuilt == {}
    assert recorder_history.needs_rebuild(h, cfg, dt_util.now().date())


async def test_unloaded_coordinator_does_not_save(hass: HomeAssistant, hass_ws_client) -> None:
    """A rebuild ending after an unload leaves the store to the new coordinator; a second click waits."""
    from tests.test_init import _setup_demo  # noqa: PLC0415

    await _setup_demo(hass)
    coordinator = hass.config_entries.async_entries("energy_hub")[0].runtime_data
    with (
        patch.object(coordinator.cfg, "demo", False),
        patch.object(recorder_history, "async_rebuild", return_value=3),
        patch.object(coordinator, "async_save") as save,
    ):
        coordinator.closed = True
        assert await coordinator.async_rebuild_history() == 3
        save.assert_not_called()
        coordinator.closed = False
        hass.config.components.add("recorder")
        client = await hass_ws_client(hass)
        async with coordinator._rebuild_lock:
            await client.send_json_auto_id({"type": "energy_hub/rebuild_history"})
            msg = await client.receive_json()
    assert not msg["success"] and msg["error"]["code"] == "in_progress"


async def test_the_past_of_the_devices_inside_a_consumer(hass: HomeAssistant) -> None:
    """Their days before 2.4.0 come from the statistics of their meter, where their consumer is known (#166)."""
    today = dt_util.now().date()
    keys = [(today - timedelta(days=n)).isoformat() for n in range(5)]
    inst = Installation(
        consumers=[ConsumerSource("panel", "Panel", "energy", energy="sensor.panel")],
        sub_consumers=[
            ConsumerSource("dw", "Dishwasher", "energy", energy="sensor.dw", parent="panel"),
            ConsumerSource("tv", "TV", "energy", power="sensor.tv_power", parent="panel"),
        ],
    )
    h = History()
    for key, row in zip(keys[:4], ([2.0, 0.5, 0.3], [4.0, 1.0, 0.6], [1.0, 1.0, 0.0], [0.0, 0.0, 0.0]), strict=True):
        h.day(date.fromisoformat(key))["consumers"] = {"panel": row}
    h.days[keys[0]]["sub_consumers"] = {"dw": [0.4, 0.4], "tv": [0.1, 0.0]}
    asked = []

    class _Recorder:
        async def async_add_executor_job(self, func, hass, start, end, ids, *args):
            asked.append(ids)
            return {
                "sensor.dw": [
                    {"start": dt_util.start_of_local_day(date.fromisoformat(k)).timestamp(), "change": kwh}
                    for k, kwh in zip(keys, (0.8, 2.0, 3.0, 1.0, 1.0), strict=True)
                ]
            }

    with patch("homeassistant.components.recorder.get_instance", return_value=_Recorder()):
        assert await recorder_history.async_fill_sub_consumers(hass, h, inst) == 3
        # Read once: the next start asks nothing.
        restored = History.from_json(h.to_json())
        assert recorder_history.missing_sub_consumers(restored, inst) == {}
        assert await recorder_history.async_fill_sub_consumers(hass, restored, inst) == 0
    assert asked == [{"sensor.dw"}]
    days = [h.days[k].get("sub_consumers", {}).get("dw") for k in keys[:4]]
    # Today: what was recorded, and the rest at the solar share of the panel; then never more than the panel drew,
    # and nothing for a day it drew nothing or that the history does not have.
    assert days == [pytest.approx([0.8, 0.5]), pytest.approx([2.0, 0.5]), pytest.approx([1.0, 1.0]), None]
    assert h.days[keys[0]]["sub_consumers"]["tv"] == [0.1, 0.0]
    assert keys[4] not in h.days
