"""Water, gas and electricity together: detection, prices, budgets, alerts, sensors and the best time."""

from __future__ import annotations

from datetime import datetime, timedelta, timezone

import pytest
import voluptuous as vol
from homeassistant.core import HomeAssistant
from homeassistant.exceptions import ServiceValidationError
from pytest_homeassistant_custom_component.common import MockConfigEntry

from custom_components.energy_hub import settings_yaml
from custom_components.energy_hub.config import YAML_SCHEMA, parse
from custom_components.energy_hub.const import DOMAIN
from custom_components.energy_hub.engine import build_snapshot
from custom_components.energy_hub.history import History, Reading, meter_used
from custom_components.energy_hub.sources import Installation, discover

TZ = timezone(timedelta(hours=1))
NOW = datetime(2026, 12, 17, 14, 0, tzinfo=TZ)


def _day(n: int) -> str:
    return (NOW.date() - timedelta(days=n)).isoformat()


def _history(days: int = 400, **values) -> History:
    history = History()
    for n in range(days, -1, -1):
        record = history.day(NOW.date() - timedelta(days=n))
        record.update({k: v(n) if callable(v) else v for k, v in values.items()})
    return history


def _snap(history: History, yaml: dict | None = None, reading: Reading | None = None, **roles) -> dict:
    inst = Installation(roles={"grid_power": "sensor.linky", **roles})
    return build_snapshot(history, inst, parse(yaml), reading, NOW, latitude=48.0, longitude=0.0)


def _alerts(snap: dict) -> dict:
    return {a["kind"]: a for a in snap["alerts"]}


async def test_every_meter_of_the_energy_dashboard_is_read(hass: HomeAssistant):
    prefs = {
        "energy_sources": [
            {"type": "water", "stat_energy_from": "sensor.house"},
            {"type": "water", "stat_energy_from": "sensor.garden"},
            {"type": "water", "stat_energy_from": "supplier:meter"},
            {"type": "gas", "stat_energy_from": "supplier:gas"},
        ]
    }
    inst = discover(hass, parse({}), prefs, [])
    assert inst.roles["water_meter"] == "sensor.house"
    assert inst.more_meters == {"water": ["sensor.garden"]}
    assert inst.meter_statistics == {"water": ["supplier:meter"], "gas": ["supplier:gas"]}
    assert "sensor.garden" in inst.entity_ids()
    # A meter chosen by the user replaces them all
    inst = discover(hass, parse({"entities": {"water_meter": "sensor.mine"}}), prefs, [])
    assert inst.roles["water_meter"] == "sensor.mine"
    assert not inst.more_meters.get("water")
    assert "water" not in inst.meter_statistics


def test_two_meters_and_a_supplier_add_up():
    history = History()
    second = ("water", "sensor.garden")
    for minutes, house, garden in ((0, 10.0, 5.0), (30, 10.1, 5.0), (60, 10.1, 5.3)):
        at = NOW + timedelta(minutes=minutes)
        history.add(
            Reading(t=at.timestamp(), meters={"water": (house, "m³")}, more_meters={second: garden}),
            at,
        )
    history.meter_days = {"water": {_day(0): 0.2, _day(1): 0.6}}
    assert meter_used(history, "water", _day(0)) == pytest.approx(0.6)
    assert meter_used(history, "water", _day(1)) == 0.6
    assert meter_used(history, "water", _day(2)) is None
    assert history.days[_day(0)]["water24"][14:16] == [pytest.approx(0.1), pytest.approx(0.3)]
    assert History.from_json(history.to_json()).meter_days == history.meter_days


def test_statistics_alone_show_the_meter():
    history = _history(0)
    history.meter_days = {"water": {_day(n): 0.5 for n in range(1, 40)}}
    inst = Installation(roles={"grid_power": "sensor.linky"}, meter_statistics={"water": ["supplier:meter"]})
    snap = build_snapshot(history, inst, parse({"tariff": {"water": 4}}), None, NOW)
    water = next(m for m in snap["home"]["meters"] if m["kind"] == "water")
    assert (water["index"], water["unit"], water["month"], water["month_eur"]) == (None, None, 8.0, 32.0)
    assert snap["utilities"]["items"][0]["projected"] == pytest.approx(8 + 0.5 * 15)


def test_prices_with_subscription_tiers_and_the_gas_per_kwh():
    yaml = {
        "tariff": {
            "water": {"price": 5, "subscription": 60, "tiers": [{"up_to": 100, "price": 2}]},
            "gas": {"price_kwh": 0.1, "kwh_per_m3": 11},
        },
        "budget": {"water": 40, "gas": 20, "total": 100},
        "occupants": 2,
    }
    snap = _snap(_history(water=0.3, gas=1.0), yaml, water_meter="sensor.w", gas_meter="sensor.g")
    water, gas = snap["utilities"]["items"]
    # 334 days before December: the year's first 100 m³ are gone early in the month (0.3 × 334 = 100.2)
    assert water["eur"] == pytest.approx(17 * 0.3 * 5 + 5, abs=0.01)
    assert water["subscription"] == 5
    assert water["per_person"] == 150
    assert water["last_year"] == water["month"] == pytest.approx(5.1)
    assert gas["eur"] == pytest.approx(17 * 1.1)
    assert gas["kwh"] == {"month": 187, "projected": 341}
    assert (gas["kwh_per_m3"], gas["kwh_assumed"]) == (11, False)
    assert gas["over"] == pytest.approx(31 * 1.1 - 20)
    assert snap["utilities"]["total"]["eur"] == pytest.approx(water["eur"] + gas["eur"])
    assert _alerts(snap)["budget"]["eur"] == pytest.approx(gas["over"], abs=0.02)


def test_yaml_shapes():
    assert parse({"budget": 170}).budget == 170
    assert parse({"tariff": {"water": 4.3}}).meter_prices == {"water": 4.3}
    for wrong in (
        {"budget": {"oil": 3}},
        {"tariff": {"water": {"subscription": 60}}},
        {"tariff": {"water": {"price": 1, "tiers": [{"up_to": 9, "price": 1}, {"up_to": 3, "price": 2}]}}},
        {"tariff": {"water": {"price_kwh": 1}}},
    ):
        with pytest.raises(vol.Invalid):
            YAML_SCHEMA(wrong)


def test_the_yaml_to_copy_gives_the_same_configuration():
    import yaml  # noqa: PLC0415

    raw = {
        "budget": {"electricity": 90.0, "water": 40.0, "total": 200.0},
        "occupants": 4,
        "tariff": {
            "water": {"price": 5.0, "subscription": 60.0, "tiers": [{"up_to": 15.0, "price": 1.0}]},
            "gas": {"price_kwh": 0.1, "kwh_per_m3": 11.0},
        },
    }
    cfg = parse(raw)
    again = parse(yaml.safe_load(settings_yaml(cfg, Installation()))["energy_hub"])
    for name in ("budget", "budgets", "occupants", "meter_prices", "meter_contracts"):
        assert getattr(again, name) == getattr(cfg, name), name


def test_leak_and_unusual_day():
    history = _history(40, water=lambda n: 0.9 if n == 1 else 0.3, gas=1.0)
    snap = _snap(history, water_meter="sensor.w")
    assert _alerts(snap)["unusual_water"]["use"] == "0.9 m³"
    assert "leak" not in _alerts(snap)
    history.days[_day(1)]["water24"] = [0.012] * 24
    history.days[_day(0)]["water24"] = [0.012] * 14 + [None] * 10
    found = _alerts(_snap(history, water_meter="sensor.w"))
    assert (found["leak"]["use"], found["leak"]["hours"]) == ("12 L", 38)
    assert "unusual_water" not in found
    # An hour without a drop
    history.days[_day(1)]["water24"][23] = 0.0
    assert "leak" not in _alerts(_snap(history, water_meter="sensor.w"))


def test_heating_follows_the_weather():
    def cold(n: int) -> float:
        return 6 + (n % 11)

    history = _history(
        120, gas=lambda n: (1.25 if n <= 14 else 1) * (1 + 0.4 * (18 - cold(n))), temp=lambda n: [cold(n) * 4, 4]
    )
    snap = _snap(history, gas_meter="sensor.g")
    gas = snap["utilities"]["items"][0]
    assert gas["kwh_assumed"]
    assert gas["heating"]["share"] > 0.6
    assert gas["drift"] == pytest.approx(0.25, abs=0.01)
    assert _alerts(snap)["heating_drift"]["ratio"] == gas["drift"]


def test_subscribed_power_and_its_alert():
    yaml = {"tariff": {"contract": "base", "kva": 9}}
    history = _history(grid_peak=4.2)
    power = _snap(history, yaml)["utilities"]["power"]
    assert (power["verdict"], power["advised"]) == ("lower", 6)
    assert power["saving"] > 0
    snap = _snap(history, yaml, Reading(t=NOW.timestamp(), grid_kw=8.7, load_kw=8.7))
    assert _alerts(snap)["power"]["kva"] == 9
    # The power is assumed: nothing to say about it
    snap = _snap(history, None, Reading(t=NOW.timestamp(), grid_kw=8.7, load_kw=8.7))
    assert snap["utilities"]["power"] is None
    assert "power" not in _alerts(snap)


def test_red_day_tomorrow():
    reading = Reading(
        t=NOW.timestamp(), grid_kw=1, load_kw=1, next_color=((NOW + timedelta(days=1)).date().isoformat(), "red")
    )
    snap = _snap(_history(3), {"tariff": {"contract": "tempo", "kva": 9}}, reading)
    assert _alerts(snap)["scarce_day"]["price"] == pytest.approx(0.7295)


def test_gains_split_adds_up_whatever_the_price():
    history = _history(
        30, pv=10.0, export=2.0, load=8.0, batt_in={"b": 3.0}, batt_out={"b": 2.5}, self_eur=0.9, export_eur=0.08
    )
    snap = _snap(history, pv_power="sensor.pv")
    parts = snap["finances"]["breakdown"]
    assert sum(parts.values()) == pytest.approx(snap["finances"]["year"], abs=0.02)
    assert parts["direct"] / parts["battery"] == pytest.approx(5 / 2.5, abs=0.01)


def test_planner_reads_the_contract_the_prices_and_the_sun():
    yaml = {"tariff": {"contract": "hphc", "kva": 6}, "planes": [{"kwp": 6}]}
    planner = _snap(_history(3), yaml)["planner"]
    assert (planner["source"], len(planner["slots"]), planner["tomorrow"]) == ("contract", 48, None)
    assert planner["slots"][0][0] == NOW.isoformat()
    ahead = {NOW + timedelta(hours=h): 0.1 + h / 100 for h in range(6)}
    reading = Reading(
        t=NOW.timestamp(), grid_kw=1, load_kw=1, price_ahead=ahead, forecast_kwh={_day(-1): 12.0}, import_price=0.1
    )
    planner = _snap(_history(3, load=4.8), yaml, reading, price_forecast="sensor.p")["planner"]
    assert (planner["source"], len(planner["slots"])) == ("prices", 12)
    assert planner["tomorrow"]["pv_kwh"] == 12
    assert 9 < planner["tomorrow"]["surplus_kwh"] < 12
    assert _snap(_history(3))["planner"]["slots"] == []


async def _setup(hass: HomeAssistant, **options) -> MockConfigEntry:
    entry = MockConfigEntry(domain=DOMAIN, title="Energy Hub", options=options, unique_id=DOMAIN)
    entry.add_to_hass(hass)
    assert await hass.config_entries.async_setup(entry.entry_id)
    await hass.async_block_till_done()
    return entry


async def _best(hass: HomeAssistant, **data) -> dict:
    return await hass.services.async_call(DOMAIN, "best_time", data, blocking=True, return_response=True)


async def test_action_and_sensors(hass: HomeAssistant):
    hass.config.components.add("frontend")
    entry = await _setup(hass)
    with pytest.raises(ServiceValidationError):
        await _best(hass, duration="02:00:00")
    # Nothing bought is known: no sensor about it
    assert hass.states.get("sensor.energy_hub_electricity_price") is None

    coordinator = entry.runtime_data
    coordinator.cfg.contract, coordinator.cfg.kva = "hphc", 6
    coordinator.installation.roles.update({"grid_power": "sensor.linky", "water_meter": "sensor.water"})
    hass.states.async_set("sensor.linky", "800", {"unit_of_measurement": "W"})
    hass.states.async_set("sensor.water", "812.5", {"unit_of_measurement": "m³"})
    await coordinator.async_refresh()
    await hass.async_block_till_done()
    price = hass.states.get("sensor.energy_hub_electricity_price")
    assert price.attributes["unit_of_measurement"] == "EUR/kWh"
    assert hass.states.get("sensor.energy_hub_water_today").attributes["unit_of_measurement"] == "m³"
    assert hass.states.get("binary_sensor.energy_hub_water_leak").state == "off"
    assert hass.states.get("binary_sensor.energy_hub_off_peak_hours") is not None
    found = await _best(hass, duration={"hours": 2}, energy=2)
    assert found["cost"] <= found["cost_now"]
    assert datetime.fromisoformat(found["end"]) - datetime.fromisoformat(found["start"]) == timedelta(hours=2)
