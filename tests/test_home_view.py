"""The view of a home without solar panels: detection, tariff, budget, standby, EcoWatt, meters and rebuild."""

from __future__ import annotations

from datetime import date, datetime, timedelta, timezone
from unittest.mock import patch

import pytest
import yaml
from homeassistant.core import HomeAssistant, State
from homeassistant.util import dt as dt_util
from pytest_homeassistant_custom_component.common import MockConfigEntry

from custom_components.energy_hub import demo, settings_yaml
from custom_components.energy_hub.config import parse
from custom_components.energy_hub.const import DOMAIN
from custom_components.energy_hub.coordinator import EnergyHubCoordinator, power_kw
from custom_components.energy_hub.ecowatt import ecowatt_days, level_of
from custom_components.energy_hub.engine import build_snapshot
from custom_components.energy_hub.history import (
    ConsumerReading,
    History,
    HourTotals,
    Reading,
    _empty_day,
    recorder_days,
)
from custom_components.energy_hub.home_view import is_home_view, standby_rise
from custom_components.energy_hub.recorder_history import async_rebuild, needs_rebuild, statistic_ids
from custom_components.energy_hub.sources import ConsumerSource, Installation, discover, has_solar

TZ = timezone(timedelta(hours=1))
NOW = datetime(2026, 12, 17, 14, 0, tzinfo=TZ)
HPHC = {"contract": "hphc", "kva": 6, "offpeak": "22:00-06:00"}


def _home() -> Installation:
    return Installation(roles={"grid_power": "sensor.linky_papp"})


def _run(history: History, start: datetime, end: datetime, kw, minutes: int = 5, **reading) -> Reading:
    """Feed the history with readings of ``kw(t)`` from ``start`` to ``end``."""
    t = start
    last = None
    while t <= end:
        last = Reading(t=t.timestamp(), grid_kw=kw(t), load_kw=kw(t), **reading)
        history.add(last, t)
        t += timedelta(minutes=minutes)
    return last


def test_view_follows_the_detection_and_the_yaml():
    inst = _home()
    assert is_home_view(parse({}), inst)
    assert not is_home_view(parse({"view": "solar"}), inst)
    # Planes declared: a solar home whose production is not found yet
    assert not is_home_view(parse({"planes": [{"kwp": 3}]}), inst)
    # Nothing found at all: the usual view and its empty state
    assert not is_home_view(parse({}), Installation())
    solar = Installation(roles={"grid_power": "sensor.a", "pv_power": "sensor.b"})
    assert has_solar(parse({}), solar)
    assert not is_home_view(parse({}), solar)
    assert is_home_view(parse({"view": "home"}), solar)


def test_solar_home_has_no_home_section():
    inst = Installation(roles={"grid_power": "sensor.a", "pv_power": "sensor.b"})
    snap = build_snapshot(History(), inst, parse({}), None, NOW)
    assert snap["home"] is None
    assert "household" not in snap


def test_solar_meters_keep_the_solar_overview():
    inst = Installation(roles={"pv_power": "sensor.pv", "water_meter": "sensor.water"})
    reading = Reading(t=NOW.timestamp(), meters={"water": (123.45, "m³")})
    snap = build_snapshot(History(), inst, parse({}), reading, NOW, panel_modules=["production", "meters"])
    assert snap["home"] is None
    assert snap["panel_modules"] == ["production", "meters"]
    meter = snap["household"]["meters"][0]
    assert (meter["kind"], meter["index"]) == ("water", 123.45)


def test_solar_meters_show_by_themselves_once_found():
    inst = Installation(roles={"pv_power": "sensor.pv", "gas_meter": "sensor.gas"})
    snap = build_snapshot(History(), inst, parse({}), None, NOW)
    assert snap["utility_meters"] is True
    assert [m["kind"] for m in snap["household"]["meters"]] == ["gas"]
    # Turned off: still detected, nothing computed for it
    snap = build_snapshot(History(), inst, parse({}), None, NOW, panel_modules=["production"])
    assert snap["utility_meters"] is True
    assert "household" not in snap
    # A home without solar panels has its own tabs
    home = build_snapshot(History(), _home(), parse({}), None, NOW)
    assert "utility_meters" not in home and "household" not in home


def test_today_offpeak_share_and_next_change():
    history = History()
    reading = _run(history, NOW.replace(hour=0), NOW, lambda t: 2.0 if t.hour < 6 else 1.0, import_price=0.2142)
    home = build_snapshot(history, _home(), parse({"tariff": HPHC}), reading, NOW)["home"]
    # 6 h at 2 kW off-peak, 8 h at 1 kW in peak hours
    assert home["today"]["kwh"] == pytest.approx(20, abs=0.1)
    assert home["today"]["off_share"] == pytest.approx(0.6, abs=0.01)
    assert home["today"]["hours"][3] == pytest.approx(2, abs=0.05)
    assert home["today"]["hours"][15] is None
    assert home["tariff"]["off"] is False
    assert home["tariff"]["next_off"]["minutes"] == 480
    assert [(b["start"], b["off"]) for b in home["tariff"]["bands"]] == [(0, True), (360, False), (1320, True)]
    assert home["advice"]["kind"] == "wait"
    assert (home["advice"]["from"], home["advice"]["to"]) == (0.2142, 0.1589)


def test_without_tariff_everything_is_in_kwh():
    history = History()
    reading = _run(history, NOW.replace(hour=0), NOW, lambda _t: 1.0, import_price=0.2016)
    home = build_snapshot(history, _home(), parse({}), reading, NOW)["home"]
    assert home["tariff"]["known"] is False
    assert home["today"]["eur"] is None
    assert home["month"] is None
    assert home["advice"] is None
    assert home["savings"] == []
    assert all(r["eur"] is None for r in home["ranking"]["today"])
    # A flat price written in YAML is a tariff
    known = build_snapshot(history, _home(), parse({"tariff": {"import": 0.2}}), reading, NOW)["home"]
    assert known["month"]["spent"] == pytest.approx(14 * 0.2016, abs=0.02)
    assert known["month"]["subscription"] is None


def test_month_projection_and_budget():
    history = History()
    for n in range(1, 17):
        d = history.day(date(2026, 12, n))
        d["import"], d["import_eur"] = 20.0, 4.0
    today = history.day(date(2026, 12, 17))
    today["import"], today["import_eur"] = 10.0, 2.0
    home = build_snapshot(history, _home(), parse({"budget": 150, "tariff": HPHC}), None, NOW)["home"]
    month = home["month"]
    sub = 190.32 / 12
    assert month["spent"] == pytest.approx(66 + sub, abs=0.01)
    # The rest of today, then 14 days at the average of the last 14
    assert month["projected"] == pytest.approx(66 + sub + 2 + 14 * 4, abs=0.01)
    assert month["over"] == pytest.approx(month["projected"] - 150, abs=0.01)
    assert month["left_per_day"] == pytest.approx((150 - 66 - sub) / 15, abs=0.01)


def test_standby_is_the_lowest_night_power():
    history = History()
    inst = _home()
    inst.consumers = [ConsumerSource("box", "Internet box", "energy", power="sensor.box")]
    reading = _run(
        history,
        NOW.replace(hour=0),
        NOW,
        lambda t: 0.1 if t.hour == 3 else 0.02 if t.hour == 8 else 0.5,
        consumers={"box": ConsumerReading(0.03)},
    )
    standby = build_snapshot(history, inst, parse({}), reading, NOW)["home"]["standby"]
    # 8:00 is lower but outside the night
    assert standby["w"] == 100
    assert standby["items"] == [{"key": "box", "name": "Internet box", "w": 30}]
    assert standby["rest_w"] == 70


def test_standby_rise():
    nights = [(f"2026-12-{n:02d}", 95.0 if n < 12 else 120.0) for n in range(1, 18)]
    assert standby_rise(nights) == (11, 95.0, 120.0)
    assert standby_rise([(k, 95.0) for k, _w in nights]) is None
    assert standby_rise(nights[:13]) is None  # two nights are not enough


def test_ranking_adds_up_to_the_draw():
    history = History()
    inst = _home()
    inst.consumers = [ConsumerSource("wh", "Water heater", "energy", power="sensor.wh")]
    reading = _run(history, NOW.replace(hour=0), NOW, lambda _t: 1.0, consumers={"wh": ConsumerReading(0.4)})
    rows = build_snapshot(history, inst, parse({}), reading, NOW)["home"]["ranking"]["today"]
    assert {r["key"] for r in rows} == {"wh", "standby"}
    assert sum(r["kwh"] for r in rows) == pytest.approx(14, abs=0.1)


def _day(**more):
    return {**_empty_day(NOW.date().isoformat()), "import": 10.0, "import_eur": 2.0, "export": 4.0, **more}


def test_ranking_tells_the_solar_share_and_the_devices_inside():
    history, inst = History(), _home()
    inst.consumers = [ConsumerSource("kitchen", "Kitchen", "energy", power="sensor.k")]
    inst.sub_consumers = [
        ConsumerSource(key, name, "energy", power=f"sensor.{key}", parent=parent)
        for key, name, parent in (("tap", "Tap", "kitchen"), ("oven", "Oven", "kitchen"), ("tv", "TV", "lounge"))
    ]
    subs = {"oven": [2.0, 1.0], "tap": [0.5, 0.5], "tv": [1.0, 0.0]}
    # The day before this version kept no device: the row still adds its own energy.
    history.days[NOW.date().isoformat()] = _day(consumers={"kitchen": [4.0, 1.0, 0.6]}, sub_consumers=subs)
    history.days[(NOW.date() - timedelta(days=1)).isoformat()] = _day(consumers={"kitchen": [4.0, 1.0, 0.6]})
    ranking = build_snapshot(history, inst, parse({"tariff": {"import": 0.2}}), None, NOW)["home"]["ranking"]
    row = next(r for r in ranking["today"] if r["key"] == "kitchen")
    assert row["solar_share"] == 0.25
    # 3 kWh bought for 0.60: 0.20 per kWh, for the oven's part from the grid.
    assert row["inside"] == [
        {"name": "Oven", "kwh": 2.0, "solar_share": 0.5, "eur": 0.2},
        {"name": "Tap", "kwh": 0.5, "solar_share": 1.0, "eur": 0.0},
    ]
    assert next(r for r in ranking["7d"] if r["key"] == "kitchen")["kwh"] == 8.0
    # Without a price, no cost; without a device inside, nothing to open.
    free = build_snapshot(history, inst, parse({}), None, NOW)["home"]["ranking"]["today"]
    assert next(r for r in free if r["key"] == "kitchen")["inside"][0]["eur"] is None
    inst.sub_consumers = []
    rows = build_snapshot(history, inst, parse({}), None, NOW)["home"]["ranking"]["today"]
    assert all("inside" not in r for r in rows)


def test_two_meters_in_a_row_are_told_apart():
    history, inst = History(), _home()
    inst.consumers = [
        ConsumerSource("hp", "Heat pump", "heat_pump", power="sensor.hp", solar_after_home=True),
        ConsumerSource("wb", "Wallbox", "ev_charger", power="sensor.wb", separate_meter=True),
        ConsumerSource("oven", "Oven", "energy", power="sensor.oven"),
    ]
    drawn = {"hp": [6.0, 2.0, 0.4], "wb": [1.0, 0.0, 0.3], "oven": [1.0, 0.5, 0.1]}
    history.days[NOW.date().isoformat()] = _day(consumers=drawn)
    history.days[NOW.date().replace(day=1).isoformat()] = _day(consumers=drawn)
    cfg = parse({"tariff": {"import": 0.3, "export": 0.08}})

    def parts(config):
        meters = build_snapshot(history, inst, config, None, NOW)["home"]["meters"]
        return next(m for m in meters if m["kind"] == "electricity").get("parts")

    # 10 kWh a day for 2.00: 4 for the heat pump, 1 on the wallbox's own meter, 5 for the home.
    assert parts(cfg) == [
        {"key": "home", "today": 5.0, "month": 10.0, "eur": 2.6, "price": 0.3, "average": 0.26},
        {"key": "after", "today": 4.0, "month": 8.0, "eur": 0.8, "price": 0.3, "average": 0.1},
        {"key": "export", "today": 4.0, "month": 8.0, "eur": -0.64, "price": 0.08},
    ]
    # A meter that counted less than its consumers: never below zero.
    history.days[NOW.date().isoformat()]["import"] = 2.0
    assert parts(cfg)[0]["today"] == 0.0
    # The consumers' own price, set during the month: told as it is now, beside what the month's kWh cost (#172).
    inst.consumers[0].import_price = 0.2181
    assert (parts(cfg)[1]["price"], parts(cfg)[1]["average"]) == (0.2181, 0.1)
    # Known even when the home's is not.
    unknown = parts(parse({}))
    assert (unknown[0]["price"], unknown[1]["price"], unknown[1]["eur"]) == (None, 0.2181, None)
    # The same all month: told once.
    inst.consumers[0].import_price = 0.1
    assert parts(cfg)[1] == {"key": "after", "today": 4.0, "month": 8.0, "eur": 0.8, "price": 0.1}
    # Several prices between the meters: from the lowest to the highest.
    inst.consumers.append(ConsumerSource("ac", "Air conditioning", "climate", import_price=0.25, solar_after_home=True))
    assert (parts(cfg)[1]["price"], parts(cfg)[1]["price_to"], parts(cfg)[1]["average"]) == (0.1, 0.25, 0.1)
    inst.consumers = inst.consumers[1:-1]
    assert parts(cfg) is None


def test_tempo_colour_of_tomorrow():
    history = History()
    reading = _run(
        history,
        NOW.replace(hour=6),
        NOW,
        lambda _t: 1.0,
        import_price=0.1654,
        day_color="blue",
        next_color=("2026-12-18", "red"),
    )
    home = build_snapshot(history, _home(), parse({"tariff": {"contract": "tempo", "kva": 9}}), reading, NOW)["home"]
    assert home["tariff"]["color"] == "blue"
    assert home["tariff"]["tomorrow"] == {"color": "red", "price": 0.7295}
    assert home["tariff"]["bands"][-1]["color"] == "blue"


def _ejp_home(history: History, **reading) -> dict:
    last = _run(history, NOW.replace(hour=1), NOW, lambda _t: 1.0, **reading)
    return build_snapshot(history, _home(), parse({"tariff": {"contract": "ejp", "kva": 12}}), last, NOW)["home"]


def test_ejp_day():
    home = _ejp_home(History(), import_price=0.4324, day_color="ejp", next_color=("2026-12-18", "normal"))
    tariff = home["tariff"]
    assert (tariff["color"], tariff["off"]) == ("ejp", False)
    assert [(b["start"], b["end"], b["price"], b["off"]) for b in tariff["bands"]][1:] == [
        (60, 420, 0.1789, True),
        (420, 1440, 0.4324, False),
    ]
    assert tariff["next_off"]["at"] == "2026-12-18T01:00:00+01:00"
    assert tariff["tomorrow"] == {"color": "normal", "price": 0.1789}
    assert home["today"]["off_share"] == pytest.approx(6 / 13, abs=0.01)
    assert home["offer"]["kind"] == "ejp" and home["kva"] == 12


def test_ejp_month_share_leaves_unknown_days_out():
    history = History()
    _run(history, NOW - timedelta(days=5), NOW - timedelta(days=2), lambda _t: 1.0, import_price=0.1789)
    home = _ejp_home(history, import_price=0.1789, day_color="normal")
    assert home["month_off_share"] == 1.0


def test_month_bar_keeps_the_unknown_days_apart():
    history = History()
    history.day(date(2026, 11, 20))["import"] = 9.0  # a month rebuilt from daily totals only
    history.day(date(2026, 12, 1))["import"] = 12.0  # rebuilt, no half-hour detail
    home = _ejp_home(history, import_price=0.1789, day_color="normal")
    november, december = home["periods"]["12m"]
    assert november["off"] is None and "unknown" not in november
    assert (december["kwh"], december["off"], december["unknown"]) == (25.0, 13.0, 12.0)


def test_day_kind_announced_the_day_before_holds_after_midnight():
    history = History()
    eve = NOW.replace(hour=20)
    _run(history, eve, eve + timedelta(hours=3), lambda _t: 1.0, day_color="normal", next_color=("2026-12-18", "ejp"))
    night = datetime(2026, 12, 18, 0, 30, tzinfo=TZ)
    last = _run(history, night, night, lambda _t: 1.0)
    cfg = parse({"tariff": {"contract": "ejp", "kva": 12}})
    tariff = build_snapshot(history, _home(), cfg, last, night)["home"]["tariff"]
    assert (tariff["off"], tariff["color"]) == (True, "normal")
    assert [(b["start"], b["off"]) for b in tariff["bands"]] == [(0, True), (60, True), (420, False)]


def test_snapshot_at_a_power_edf_does_not_sell():
    """The whole snapshot is built at 8 kVA, with and without the prices of the supplier (#194)."""
    history = History()
    last = _run(history, NOW - timedelta(days=16), NOW, lambda _t: 1.0)
    for offers in ({}, {"hphc": {"prices": {"hp": 0.21, "hc": 0.15}}}):
        cfg = parse({"tariff": {"import": 0.21, "contract": "hphc", "kva": 8, "offers": offers}})
        snap = build_snapshot(history, _home(), cfg, last, NOW)
        assert snap["finances"]["comparator"]["days"] >= 14
        assert (snap["home"]["offer"] or {}).get("key") == ("hphc" if offers else None)


def test_tariff_warnings(caplog):
    parse({"tariff": {"contract": "ejp", "kva": 6}})
    assert "no ejp price at 6 kVA" in caplog.text and "tariff: offers: ejp: prices:" in caplog.text
    caplog.clear()
    parse({"tariff": {"contract": "hphc", "kva": 8, "offers": {"hphc": {"prices": {"hp": 0.21, "hc": 0.15}}}}})
    assert not caplog.text
    parse({"tariff": {"offers": {"mine": {"kind": "ejp", "prices": {"normal": 0.17}}, "base": {"prices": {}}}}})
    assert "offer mine left out of the comparison, prices missing: peak" in caplog.text
    caplog.clear()
    parse({"tariff": {"contract": "ejp", "offers": {"mine": {"kind": "ejp", "prices": {"normal": 0.1, "peak": 0.4}}}}})
    assert not caplog.text


def test_ejp_tomorrow_is_advised_and_an_unknown_day_claims_nothing():
    home = _ejp_home(History(), import_price=0.1789, day_color="normal", next_color=("2026-12-18", "ejp"))
    assert home["tariff"]["off"] is True and home["advice"]["kind"] == "ejp" and home["advice"]["price"] == 0.4324
    unknown = _ejp_home(History(), import_price=0.1789)
    assert unknown["tariff"]["off"] is None and unknown["today"]["off_share"] is None


@pytest.mark.parametrize(
    ("value", "level"),
    [
        ("Vert", 1),
        ("Orange", 2),
        ("Rouge", 3),
        ("Risque de coupures d'électricité", 2),
        ("Coupures d'électricité en cours", 3),
        ("Pas d'alerte. Consommation normale", 1),
        (0, 0),
        ("2", 2),
        ("unknown", None),
        (None, None),
    ],
)
def test_ecowatt_levels(value, level):
    assert level_of(value) == level


def test_ecowatt_entities_of_each_integration():
    hours = {f"h{h}": "Orange" if h in (18, 19) else "Vert" for h in range(24)}
    days = ecowatt_days(
        [State("sensor.ecowatt_day_0", "Orange", hours), State("sensor.ecowatt_day_1", "Vert", {})], NOW
    )
    assert days["2026-12-17"]["hours"][17:20] == [1, 2, 2]
    assert days["2026-12-17"]["level"] == 2
    assert days["2026-12-18"] == {"level": 1, "hours": None}
    mqtt = State("sensor.myelectricaldata_ecowatt_j0", "1", {"forecast": {"00 h": 1, "08 h": 3}})
    assert ecowatt_days([mqtt], NOW)["2026-12-17"]["hours"][8] == 3
    start = dt_util.start_of_local_day(NOW.date())
    day = State(
        "sensor.rte_ecowatt_today",
        "x",
        {"level_code": 2, "period_start": start.isoformat(), "period_end": (start + timedelta(days=1)).isoformat()},
    )
    event = State(
        "calendar.rte_ecowatt",
        "off",
        {
            "start_time": (start + timedelta(hours=18)).isoformat(),
            "end_time": (start + timedelta(hours=20)).isoformat(),
        },
    )
    assert ecowatt_days([day, event], NOW)["2026-12-17"]["hours"][17:21] == [1, 2, 2, 1]


def test_water_index_becomes_a_daily_use():
    history = History()
    for minute, value in ((0, 100.0), (5, 100.25), (10, 100.5), (15, 2.0), (20, 2.1)):
        t = NOW + timedelta(minutes=minute)
        history.add(Reading(t=t.timestamp(), grid_kw=0.5, meters={"water": (value, "m³")}), t)
    # The lower index is a new meter: nothing counted for it, what follows is
    assert history.day(NOW.date())["water"] == pytest.approx(0.6)
    assert History.from_json(history.to_json()).indexes == {"water": 2.1, "water_before": 100.5}
    inst = _home()
    inst.roles["water_meter"] = "sensor.water"
    cfg = parse({"tariff": {"water": 4}})
    reading = Reading(t=NOW.timestamp(), grid_kw=0.5, meters={"water": (2.1, "m³")})
    water = build_snapshot(history, inst, cfg, reading, NOW)["home"]["meters"][1]
    assert (water["kind"], water["index"], water["unit"]) == ("water", 2.1, "m³")
    assert water["month_eur"] == pytest.approx(2.4)


def test_recorder_days_of_a_home_without_solar():
    start = datetime(2026, 12, 1, tzinfo=TZ).timestamp()
    hours = {start + h * 3600: HourTotals(grid_import=1.0, import_price=0.2, meters={"water": 0.01}) for h in range(24)}
    assert recorder_days(hours, TZ, grid_expected=True) == {}
    day = recorder_days(hours, TZ, grid_expected=True, solar_expected=False)["2026-12-01"]
    assert (day["import"], day["load"], day["import_eur"]) == (24.0, 24.0, 4.8)
    assert day["water"] == pytest.approx(0.24)


def test_rebuild_fills_the_water_of_recorded_days_only():
    history = History()
    own = history.day(date(2026, 12, 1))
    own["import"] = 9.0
    record = {**own, "import": 24.0, "water": 0.3, "source": "recorder"}
    history.merge_recorder_days({"2026-12-01": record}, "2026-12-17")
    assert (history.days["2026-12-01"]["import"], history.days["2026-12-01"]["water"]) == (9.0, 0.3)


async def test_rebuild_without_solar_reads_the_grid(hass: HomeAssistant):
    await hass.config.async_set_time_zone("Europe/Paris")
    inst = Installation(roles={"grid_import_energy": "sensor.linky_east", "gas_meter": "sensor.gas"})
    assert statistic_ids(inst) == {"import": ["sensor.linky_east"], "meter:gas": ["sensor.gas"]}
    day = dt_util.start_of_local_day() - timedelta(days=2)
    rows = [{"start": (day + timedelta(hours=h)).timestamp(), "change": 0.5} for h in range(24)]

    class Recorder:
        async def async_add_executor_job(self, *_args):
            return {"sensor.linky_east": rows, "sensor.gas": rows}

    history = History()
    with patch("homeassistant.components.recorder.get_instance", return_value=Recorder()):
        assert await async_rebuild(hass, history, inst, parse({})) == 1
    record = history.days[day.date().isoformat()]
    assert (record["import"], record["gas"]) == (12.0, 12.0)


async def test_coordinator_reads_a_home_without_solar(hass: HomeAssistant):
    hass.states.async_set("sensor.linky_papp", "85", {"unit_of_measurement": "VA"})
    hass.states.async_set("sensor.water", "123456", {"unit_of_measurement": "L"})
    hass.states.async_set("sensor.next_colour", "unknown")
    cfg = parse(
        {
            "entities": {
                "grid_power": "sensor.linky_papp",
                "water_meter": "sensor.water",
                "tariff_color_next": "sensor.next_colour",
            }
        }
    )
    coordinator = EnergyHubCoordinator(hass, MockConfigEntry(domain=DOMAIN), cfg)
    coordinator.installation = discover(hass, cfg, None, [])
    reading, _ages = coordinator._read(dt_util.now())
    # 85 VA are 0.085 kVA, not 85 kW; the home draws what the grid gives
    assert reading.grid_kw == reading.load_kw == pytest.approx(0.085)
    assert reading.grid_unit == "VA"
    assert reading.meters["water"] == (pytest.approx(123.456), "m³")
    # Tomorrow's colour is unknown until it is announced: no alert
    assert reading.stale == []
    hass.states.async_set("sensor.next_colour", "Rouge")
    assert coordinator._read(NOW)[0].next_color == ("2026-12-18", "red")
    assert power_kw(State("sensor.a", "1.2", {"unit_of_measurement": "kVA"})) == 1.2


async def test_water_gas_and_unified_grid_of_the_energy_dashboard(hass: HomeAssistant):
    prefs = {
        "energy_sources": [
            {"type": "grid", "stat_energy_from": "sensor.in", "stat_energy_to": None, "stat_rate": "sensor.p"},
            {"type": "water", "stat_energy_from": "sensor.water", "number_energy_price": 4.1},
            {"type": "gas", "stat_energy_from": "sensor.gas"},
        ]
    }
    inst = discover(hass, parse({}), prefs, [])
    assert inst.roles["grid_import_energy"] == "sensor.in"
    assert inst.roles["grid_power"] == "sensor.p"
    assert "grid_export_energy" not in inst.roles
    assert inst.roles["water_meter"] == "sensor.water"
    assert inst.roles["gas_meter"] == "sensor.gas"
    assert inst.meter_prices == {"water": 4.1}
    assert is_home_view(parse({}), inst)


def test_index_back_after_a_glitch():
    history = History()
    for minute, value in ((0, 1000.0), (5, 0.0), (10, 1000.2), (15, 1000.3)):
        t = NOW + timedelta(minutes=minute)
        history.add(Reading(t=t.timestamp(), grid_kw=0.5, meters={"gas": (value, "m³")}), t)
    assert history.day(NOW.date())["gas"] == pytest.approx(0.3)
    assert history.indexes == {"gas": 1000.3}


async def test_solar_home_keeps_its_view_while_its_source_is_missing(hass: HomeAssistant):
    hass.states.async_set("sensor.grid", "500", {"unit_of_measurement": "W"})
    cfg = parse({"entities": {"grid_power": "sensor.grid"}})
    coordinator = EnergyHubCoordinator(hass, MockConfigEntry(domain=DOMAIN), cfg)
    coordinator.history.day(dt_util.now().date() - timedelta(days=1))["pv"] = 8.0
    await coordinator._async_discover()
    assert not coordinator.home_view
    # The production is missing, not zero: the home's consumption stays unknown
    assert coordinator._read(dt_util.now())[0].load_kw is None
    cfg.view = "home"
    assert coordinator.home_view
    assert coordinator._read(dt_util.now())[0].load_kw == 0.5


async def test_solar_home_raises_no_alert_for_its_water_meter(hass: HomeAssistant):
    hass.states.async_set("sensor.pv", "500", {"unit_of_measurement": "W"})
    hass.states.async_set("sensor.water", "unavailable")
    roles = {"pv_power": "sensor.pv", "grid_power": "sensor.pv", "water_meter": "sensor.water"}
    cfg = parse({"entities": roles})
    coordinator = EnergyHubCoordinator(hass, MockConfigEntry(domain=DOMAIN), cfg)
    await coordinator._async_discover()
    assert coordinator._read(dt_util.now())[0].stale == []
    snap = build_snapshot(coordinator.history, coordinator.installation, cfg, None, NOW)
    assert "water_meter" not in {q["role"] for q in snap["quality"]}
    del cfg.entities["pv_power"]
    coordinator.installation = discover(hass, cfg, None, [])
    assert coordinator._read(dt_util.now())[0].stale == ["sensor.water"]


def test_rebuild_again_once_the_panels_are_found():
    history = History(rebuilt={"start": "2020-01-01", "solar": False})
    grid = Installation(roles={"grid_import_energy": "sensor.in"})
    solar = Installation(roles={"grid_import_energy": "sensor.in", "pv_energy": "sensor.pv"})
    assert not needs_rebuild(history, parse({}), NOW.date(), grid)
    assert needs_rebuild(history, parse({}), NOW.date(), solar)
    history.rebuilt["solar"] = True
    assert not needs_rebuild(history, parse({}), NOW.date(), solar)
    # Rebuilt before 1.23.0: with panels, always
    assert not needs_rebuild(History(rebuilt={"start": "2020-01-01"}), parse({}), NOW.date(), solar)


async def test_statistics_without_an_entity_are_left_out(hass: HomeAssistant):
    prefs = {
        "energy_sources": [
            {"type": "grid", "flow_from": [{"stat_energy_from": "sensor.in"}], "flow_to": []},
            {"type": "water", "stat_energy_from": "supplier:meter_1"},
        ]
    }
    inst = discover(hass, parse({}), prefs, [])
    assert "water_meter" not in inst.roles
    assert "grid_export_energy" not in inst.roles


def test_price_entity_silent_for_a_while():
    history = History()
    inst = _home()
    inst.roles["tariff_price"] = "sensor.price"
    reading = _run(history, NOW.replace(hour=0), NOW, lambda _t: 1.0, import_price=0.2, priced=True)
    assert build_snapshot(history, inst, parse({}), reading, NOW)["home"]["tariff"]["price"] == 0.2
    reading.priced = False
    home = build_snapshot(history, inst, parse({}), reading, NOW)["home"]
    assert (home["tariff"]["known"], home["tariff"]["price"]) == (True, None)
    assert home["today"]["eur"] == pytest.approx(2.8, abs=0.02)


async def test_settings_yaml_of_a_home_reads_back(hass: HomeAssistant):
    cfg = parse({"view": "home", "budget": 170, "tariff": {**HPHC, "water": 4.2}})
    back = parse(yaml.safe_load(settings_yaml(cfg, demo.home_installation()))["energy_hub"])
    assert (back.view, back.budget, back.meter_prices, back.contract) == ("home", 170, {"water": 4.2}, "hphc")
    assert back.entities["water_meter"] == ["sensor.demo_water_meter"]


def _home_section(cfg, history: History, inst: Installation, reading: Reading, now: datetime) -> dict:
    return build_snapshot(history, inst, cfg, reading, now)["home"]


def test_ranking_while_the_meter_is_silent():
    """An appliance measured since midnight without any reading of the grid: it is all that is known of the day."""
    inst = _home()
    inst.consumers = [ConsumerSource("heater", "Heater", "energy", power="sensor.heater", kind="other")]
    history = History()
    start = NOW.replace(hour=0)
    for minute in range(0, 61, 5):
        t = start + timedelta(minutes=minute)
        reading = Reading(t=t.timestamp(), consumers={"heater": ConsumerReading(2.0)})
        history.add(reading, t)
    rows = _home_section(parse({}), history, inst, reading, t)["ranking"]["today"]
    assert [(r["key"], r["kwh"], r["share"]) for r in rows] == [("heater", 2.0, 1.0)]


def test_projection_counts_the_days_without_a_record():
    """Installed on the 10th, one euro a day: 31 euros at the end of December, though 10 were seen."""
    history = History()
    for n in range(10, 20):
        history.day(date(2026, 12, n)).update({"import": 5.0, "import_eur": 1.0})
    now = datetime(2026, 12, 20, 0, 5, tzinfo=TZ)
    cfg = parse({"tariff": {"import": 0.2}})
    month = _home_section(cfg, history, _home(), Reading(t=now.timestamp(), grid_kw=0.1), now)["month"]
    assert (month["spent"], month["projected"]) == (10.0, 31.0)
