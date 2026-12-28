"""Water, gas and electricity together: detection, prices, budgets, alerts, sensors and the best time."""

from __future__ import annotations

import asyncio
from datetime import date, datetime, timedelta, timezone
from types import SimpleNamespace
from unittest.mock import AsyncMock, patch

import pytest
import voluptuous as vol
from homeassistant.core import HomeAssistant
from homeassistant.exceptions import ServiceValidationError
from homeassistant.helpers import entity_registry as er
from homeassistant.util import dt as dt_util
from homeassistant.util import slugify
from pytest_homeassistant_custom_component.common import MockConfigEntry

from custom_components.energy_hub import _meters_payload, invoices, meter_days, recorder_history, settings_yaml
from custom_components.energy_hub.config import YAML_SCHEMA, parse
from custom_components.energy_hub.const import DOMAIN
from custom_components.energy_hub.coordinator import EnergyHubCoordinator
from custom_components.energy_hub.engine import build_snapshot
from custom_components.energy_hub.history import History, Reading, meter_used
from custom_components.energy_hub.sources import Installation, discover, load_profiles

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


def _late(lag: int, today: datetime = NOW, spike: float = 0.3, cost: bool = True):
    """A water meter known by a supplier's statistics, published ``lag`` days late: 0.3 m³ and 1.40 a day."""
    day = [(today.date() - timedelta(days=n)).isoformat() for n in range(420)]
    history = History()
    history.meter_days = {"water": dict.fromkeys(day[lag:], 0.3) | {day[lag]: spike}}
    history.meter_costs = {"water": dict.fromkeys(day[lag:], 1.4)} if cost else {}
    inst = Installation(roles={"grid_power": "sensor.linky"}, meter_statistics={"water": ["supplier:meter"]})
    inst.meter_costs = {"water": ["supplier:cost"]} if cost else {}

    def snap(yaml: dict | None = None) -> dict:
        return build_snapshot(history, inst, parse(yaml), None, today)

    return history, inst, snap


@pytest.mark.parametrize(("day", "lag"), [(5, 3), (17, 4), (31, 3), (2, 3)])
def test_late_readings_are_compared_with_the_same_days(day: int, lag: int):
    _, _, snap = _late(lag, NOW.replace(day=day))
    water = snap()["utilities"]["items"][0]
    published = max(day - lag, 0)
    assert water["month"] == pytest.approx(0.3 * published)
    expected = pytest.approx(0.3 * published) if published else None
    assert (water["last_month"], water["last_year"]) == (expected, expected)
    assert water["projected"] == pytest.approx(9.3)


def test_the_last_reading_is_shown_and_judged_whatever_its_delay():
    _, _, snap = _late(6, spike=0.9)
    data = snap()
    water = next(m for m in data["home"]["meters"] if m["kind"] == "water")
    assert (water["today"], water["last"]) == (None, [_day(6), 0.9])
    assert _alerts(data)["unusual_water"]["use"] == "0.9 m³"
    assert "unusual_water" not in _alerts(_late(11, spike=0.9)[2]())
    # A meter read live has no such reading.
    live = _snap(_history(water=0.3), water_meter="sensor.w")["home"]["meters"]
    assert next(m for m in live if m["kind"] == "water")["last"] is None


def test_the_cost_of_the_supplier_is_used_as_it_is():
    history, inst, snap = _late(3)
    data = snap()
    water = data["utilities"]["items"][0]
    assert water["eur"] == pytest.approx(14 * 1.4)
    assert water["projected_eur"] == pytest.approx(31 * 1.4)
    assert water["subscription"] is None
    assert next(m for m in data["home"]["meters"] if m["kind"] == "water")["month_eur"] == pytest.approx(14 * 1.4)
    assert next(r for r in data["months"]["rows"] if r["m"] == "2026-11")["water"] == [9.0, pytest.approx(42)]
    assert History.from_json(history.to_json()).meter_costs == history.meter_costs
    # The user's own price wins, with its subscription.
    water = snap({"tariff": {"water": {"price": 4, "subscription": 60}}})["utilities"]["items"][0]
    assert water["eur"] == pytest.approx(14 * 0.3 * 4 + 5)
    # A fixed charge on a day without a reading counts now, and once in the projection.
    history.meter_costs["water"][_day(2)] = 0.2
    water = snap()["utilities"]["items"][0]
    assert (water["eur"], water["projected_eur"]) == (pytest.approx(14 * 1.4 + 0.2), pytest.approx(31 * 1.4))
    # Too many days without their cost: none rather than a low one.
    history.meter_costs["water"] = {_day(3): 1.4}
    water = snap()["utilities"]["items"][0]
    assert (water["eur"], water["projected_eur"]) == (None, None)
    # One meter of the two has no cost.
    inst.meter_statistics["water"].append("supplier:other")
    assert snap()["utilities"]["items"][0]["eur"] is None


def test_the_month_that_ended_waits_for_its_last_days():
    rows = {lag: _late(lag, NOW.replace(day=2))[2]()["months"]["rows"] for lag in (2, 3)}
    assert next(r for r in rows[2] if r["m"] == "2026-11")["water"][0] == 9.0
    assert all(r["m"] != "2026-11" for r in rows[3])
    assert next(r for r in rows[3] if r["m"] == "2026-10")["water"][0] == 9.3


@pytest.mark.parametrize("lag", [2, 3, 6, 10])
def test_the_total_of_the_month_waits_for_the_supplier_too(lag: int):
    history, _, snap = _late(lag, NOW.replace(day=2))
    for n in range(420):
        history.day(NOW.date() - timedelta(days=n)).update({"import": 10.0, "import_eur": 2.0, "load": 10.0})
    months = snap({"tariff": {"import": 0.2}, "budget": {"total": 90}})["months"]
    row = next(r for r in months["rows"] if r["m"] == "2026-11")
    report = months["report"]
    assert row["electricity"] == [300.0, 60.0]
    if lag == 2:
        assert (row["eur"], report["over"], report["change"]) == (102.0, 12.0, 0.0)
        return
    # 60 for the electricity alone would read as 30 under the budget.
    assert (row["eur"], report["eur"], report["over"], report["change"]) == (None, None, None, None)
    assert [k["kind"] for k in report["kinds"]] == ["electricity"]


def test_a_cost_published_after_the_use_is_not_under_the_budget():
    history, _, snap = _late(2)
    for n in range(420):
        history.day(NOW.date() - timedelta(days=n)).update({"import": 10.0, "import_eur": 2.0, "load": 10.0})
    yaml = {"tariff": {"import": 0.2}, "budget": {"total": 90}}
    assert snap(yaml)["utilities"]["total"]["over"] == pytest.approx(15.4)
    for n in range(2, 5):
        del history.meter_costs["water"][_day(n)]
    total = snap(yaml)["utilities"]["total"]
    assert (total["projected_eur"], total["over"]) == (None, None)


def test_a_cost_never_read_is_not_free():
    history, _, snap = _late(3, NOW.replace(day=1))
    assert snap()["utilities"]["items"][0]["eur"] == 0
    history.meter_costs = {}
    assert snap()["utilities"]["items"][0]["eur"] is None


VEOLIA = "veolia_compteur:eau_123456"


def _veolia(hass: HomeAssistant, portal: str = "") -> Installation:
    """The entities of Veolia Compteur for the subscription 123456, and another one's beside them."""
    registry = er.async_get(hass)
    entry = MockConfigEntry(domain="veolia_compteur")
    entry.add_to_hass(hass)
    for domain, key in (
        ("sensor", "index"),
        ("sensor", "billed_index"),
        ("sensor", "forecast_month"),
        ("sensor", "forecast_month_cost"),
        ("sensor", "forecast_year"),
        ("sensor", "forecast_year_cost"),
        ("sensor", "reading_delay"),
        ("binary_sensor", "suspected_leak"),
        ("binary_sensor", "high_usage"),
        ("binary_sensor", "away_usage"),
        ("sensor", "monthly"),
        ("sensor", "monthly_cost"),
        ("sensor", "yearly"),
        ("binary_sensor", "reading_overdue"),
        ("sensor", "last_sync"),
        ("sensor", "next_sync"),
        ("button", "refresh"),
    ):
        for subscription, name in ((f"{portal}123456", "veolia"), ("9123456", "other")):
            registry.async_get_or_create(
                domain,
                "veolia_compteur",
                f"{subscription}_{key}",
                suggested_object_id=f"{name}_{key}",
                config_entry=entry,
            )
    statistic = VEOLIA.replace("123456", f"{slugify(portal)}_123456" if portal else "123456")
    prefs = {"energy_sources": [{"type": "water", "stat_energy_from": statistic}]}
    return discover(hass, parse({}), prefs, load_profiles())


async def test_the_entities_beside_the_statistics_are_found(hass: HomeAssistant):
    inst = _veolia(hass)
    assert inst.suppliers[VEOLIA].entities == {
        "index": "sensor.veolia_index",
        "forecast": "sensor.veolia_forecast_month",
        "forecast_cost": "sensor.veolia_forecast_month_cost",
        "forecast_year": "sensor.veolia_forecast_year",
        "forecast_year_cost": "sensor.veolia_forecast_year_cost",
        "month": "sensor.veolia_monthly",
        "month_cost": "sensor.veolia_monthly_cost",
        "this_year": "sensor.veolia_yearly",
        "delay": "sensor.veolia_reading_delay",
        "suspected_leak": "binary_sensor.veolia_suspected_leak",
        "high_use": "binary_sensor.veolia_high_usage",
        "away_use": "binary_sensor.veolia_away_usage",
        "late_reading": "binary_sensor.veolia_reading_overdue",
    }
    sync = {"last": "sensor.veolia_last_sync", "next": "sensor.veolia_next_sync", "button": "button.veolia_refresh"}
    assert inst.suppliers[VEOLIA].sync == sync
    assert not set(sync.values()) & inst.entity_ids()
    inst.meter_names[VEOLIA] = "Water"
    history = History()
    history.meter_days = {"water": {_day(1): 0.3}}
    assert meter_days.payload(history, inst, parse({}), None, NOW)["kinds"][0]["sync"] == [{"name": "Water", **sync}]
    assert inst.supplier_ids() <= inst.entity_ids()
    source = next(s for s in inst.sources if s.key == "veolia_compteur")
    assert (source.role, source.status, len(source.entities)) == ("prefs", "beta", 13)
    # Without its statistics in the Energy dashboard, there is no meter to complete.
    assert not discover(hass, parse({}), None, load_profiles()).suppliers


async def test_a_subscription_of_another_portal_is_found(hass: HomeAssistant):
    inst = _veolia(hass, "portal.example:")
    assert inst.suppliers["veolia_compteur:eau_portal_example_123456"].entities["index"] == "sensor.veolia_index"


async def test_what_the_entities_say_is_read(hass: HomeAssistant):
    coordinator = EnergyHubCoordinator.__new__(EnergyHubCoordinator)
    coordinator.hass, coordinator.installation = hass, _veolia(hass)
    coordinator.cfg, coordinator.config_entry = parse({}), MockConfigEntry(domain="energy_hub")
    hass.states.async_set("sensor.veolia_index", "412.5", {"unit_of_measurement": "m³"})
    hass.states.async_set("sensor.veolia_forecast_month", "9500", {"unit_of_measurement": "L"})
    hass.states.async_set("sensor.veolia_forecast_month_cost", "unknown")
    hass.states.async_set("binary_sensor.veolia_suspected_leak", "on", {"seuil_l": 450, "jours_requis": 3})
    hass.states.async_set("binary_sensor.veolia_away_usage", "on", {"seuil_l": 20, "jours_depassement": 2})
    hass.states.async_set("binary_sensor.veolia_high_usage", "off", {"seuil_l": 600})
    hass.states.async_set("binary_sensor.veolia_reading_overdue", "unavailable")
    assert coordinator._suppliers() == {
        VEOLIA: {
            "index": 412.5,
            "forecast": 9.5,
            "suspected_leak": {"limit": 450, "days": 3},
            "away_use": {"limit": 20, "days": 2},
            "high_use": False,
            "high_limit": 0.6,
        }
    }


async def test_the_totals_of_the_supplier_are_those_of_this_month(hass: HomeAssistant, freezer):
    freezer.move_to(NOW)
    coordinator = EnergyHubCoordinator.__new__(EnergyHubCoordinator)
    coordinator.hass, coordinator.installation = hass, _veolia(hass)
    coordinator.cfg, coordinator.config_entry = parse({}), MockConfigEntry(domain="energy_hub")
    month = {"unit_of_measurement": "m³", "mois_reference": NOW.strftime("%Y-%m")}
    hass.states.async_set("sensor.veolia_monthly", "4.2", month)
    hass.states.async_set("sensor.veolia_yearly", "98.4", {**month, "mois_reference": "2001-01"})
    hass.states.async_set("sensor.veolia_monthly_cost", "18.5", {"unit_of_measurement": "EUR"})
    said = coordinator._suppliers()[VEOLIA]
    assert said == {"month": 4.2, "month_cost": 18.5}
    meter = next(m for m in _supplied(**said)["home"]["meters"] if m["kind"] == "water")
    assert meter["supplier"] == {"name": "", "month": 4.2, "year": None, "cost": 18.5}
    assert "supplier" not in next(m for m in _supplied(month_cost=1)["home"]["meters"] if m["kind"] == "water")


async def test_an_alert_turned_off_hides_no_other_and_odd_values_are_left_out(hass: HomeAssistant):
    coordinator = EnergyHubCoordinator.__new__(EnergyHubCoordinator)
    coordinator.hass, coordinator.installation = hass, _veolia(hass)
    coordinator.cfg = parse({})
    coordinator.config_entry = MockConfigEntry(domain="energy_hub", options={"mute_alerts": ["suspected_leak"]})
    hass.states.async_set("sensor.veolia_reading_delay", "nan")
    hass.states.async_set("sensor.veolia_index", "inf")
    hass.states.async_set("binary_sensor.veolia_suspected_leak", "on", {"seuil_l": 450, "jours_requis": 3})
    hass.states.async_set("binary_sensor.veolia_high_usage", "on", {"seuil_l": "600", "jours_requis": float("nan")})
    said = coordinator._suppliers()[VEOLIA]
    assert said == {"suspected_leak": False, "high_use": {"limit": None, "days": None}}
    history, inst, _ = _late(3)
    reading = Reading(t=NOW.timestamp(), suppliers={"supplier:meter": said})
    snap = build_snapshot(history, inst, parse(None), reading, NOW)
    assert "high_use" in _alerts(snap)
    # The switch of the alert turned off stays in Settings.
    assert "suspected_leak" in snap["utilities"]["items"][0]["supplier_rules"]


def test_a_late_reading_counts_its_days_without_the_delay_entity():
    said = {"late_reading": {"limit": None, "days": None}}
    assert _alerts(_supplied(**said))["late_reading"]["days"] == 3
    assert _alerts(_supplied(**said, delay=6.0))["late_reading"]["days"] == 6


def test_a_supplier_profile_without_the_subscription_is_skipped(tmp_path, caplog):
    text = "name: Mine\nplatform: mine\nsupplier:\n  statistic: '^mine:water$'\n  entities: {index: index}\n"
    (tmp_path / "mine.yaml").write_text(text, encoding="utf-8")
    assert "mine" not in {p.key for p in load_profiles(user_directory=tmp_path)}
    assert "supplier: statistic needs a group" in caplog.text


def _supplied(yaml: dict | None = None, spike: float = 0.3, **said) -> dict:
    history, inst, _ = _late(3, spike=spike)
    reading = Reading(t=NOW.timestamp(), suppliers={"supplier:meter": said})
    return build_snapshot(history, inst, parse(yaml), reading, NOW)


def test_the_index_and_the_forecasts_of_the_supplier_are_shown():
    data = _supplied(index=412.5, forecast=10.4, forecast_cost=48.2)
    water = data["utilities"]["items"][0]
    assert (water["projected"], water["projected_eur"]) == (10.4, 48.2)
    meter = next(m for m in data["home"]["meters"] if m["kind"] == "water")
    assert (meter["index"], meter["last"][0]) == (412.5, _day(3))
    # The user's own price wins, on the volume foreseen by the supplier.
    water = _supplied({"tariff": {"water": 4}}, forecast=10, forecast_cost=48.2)["utilities"]["items"][0]
    assert water["projected_eur"] == pytest.approx(40)
    # A forecast already passed says no less than what was used; none leaves the one computed here.
    assert _supplied(forecast=1)["utilities"]["items"][0]["projected"] == pytest.approx(4.2)
    assert _supplied()["utilities"]["items"][0]["projected"] == pytest.approx(9.3)


def test_the_alerts_of_the_supplier_are_raised_once():
    leak = {"limit": 450, "days": 3}
    alerts = _alerts(_supplied(spike=0.9, suspected_leak=leak, high_use=leak, away_use=False))
    assert alerts["suspected_leak"] == {
        "kind": "suspected_leak",
        "severity": "warning",
        "energy": "water",
        "days": 3,
        "usual": "450 L",
    }
    assert not {"high_use", "away_use", "unusual_water"} & set(alerts)
    data = _supplied(high_use=False, late_reading={"limit": None, "days": None}, delay=6.0)
    late = _alerts(data)["late_reading"]
    assert (late["severity"], late["days"], "usual" in late) == ("info", 6, False)
    assert data["utilities"]["items"][0]["supplier_rules"] == ["high_use", "late_reading"]


def test_two_meters_of_a_supplier_keep_their_names():
    history, inst, _ = _late(3)
    inst.meter_statistics["water"].append("supplier:garden")
    inst.meter_names["supplier:garden"] = "Garden"
    said = {"supplier:meter": {"index": 1.0, "forecast": 9.0}, "supplier:garden": {"index": 2.0, "forecast": 3.0}}
    said["supplier:garden"]["high_use"] = {"limit": 100, "days": None}
    reading = Reading(t=NOW.timestamp(), suppliers=said)
    data = build_snapshot(history, inst, parse({}), reading, NOW)
    assert _alerts(data)["high_use"]["name"] == "Garden"
    assert data["utilities"]["items"][0]["projected"] == 12
    assert next(m for m in data["home"]["meters"] if m["kind"] == "water")["index"] is None
    del said["supplier:garden"]["forecast"]
    data = build_snapshot(history, inst, parse({}), reading, NOW)
    assert data["utilities"]["items"][0]["projected"] == pytest.approx(9.3)


def test_the_days_of_a_meter_for_its_statistics():
    history, inst, _ = _late(3)
    said = {"high_limit": 0.45, "forecast_year": 110.0, "forecast_year_cost": 511.0}
    reading = Reading(t=NOW.timestamp(), suppliers={"supplier:meter": said})
    data = meter_days.payload(history, inst, parse({}), reading, NOW)
    assert data["today"] == _day(0)
    (water,) = data["kinds"]
    assert (water["kind"], water["unit"], water["late"], water["first"]) == ("water", "m³", True, _day(419))
    assert water["used"][-5:] == [0.3, 0.3, None, None, None]
    assert water["eur"][-5:] == [1.4, 1.4, None, None, None]
    assert (water["limit"], water["year"], water["spread"]) == (0.45, [110.0, 511.0], False)
    # A price given: the tiers start again in January, and the subscription is spread over the month.
    contract = {"price": 4, "subscription": 372, "tiers": [{"up_to": 0.45, "price": 2}]}
    (water,) = meter_days.payload(history, inst, parse({"tariff": {"water": contract}}), None, NOW)["kinds"]
    first = (NOW.date() - timedelta(days=419)).isoformat()
    january = (datetime(2026, 1, 1).date() - datetime.fromisoformat(first).date()).days
    assert water["eur"][january : january + 3] == [pytest.approx(v) for v in (1.6, 1.9, 2.2)]
    assert (water["limit"], water["year"], water["spread"]) == (None, None, True)
    # No price, no reading, no meter.
    history.meter_costs, inst.meter_costs = {}, {}
    assert meter_days.payload(history, inst, parse({}), None, NOW)["kinds"][0]["eur"] is None
    assert meter_days.payload(History(), inst, parse({}), None, NOW)["kinds"] == []
    assert meter_days.payload(history, Installation(), parse({}), None, NOW)["kinds"] == []


async def test_the_bills_are_read_apart(hass: HomeAssistant):
    registry = er.async_get(hass)
    entry = MockConfigEntry(domain="veolia_compteur")
    entry.add_to_hass(hass)
    for key in ("next_payment", "next_payment_date", "plan_total", "invoice_price", "invoiced_year"):
        for subscription, name in (("123456", "veolia"), ("9123456", "other")):
            registry.async_get_or_create(
                "sensor",
                "veolia_compteur",
                f"{subscription}_{key}",
                suggested_object_id=f"{name}_{key}",
                config_entry=entry,
            )
    inst = _veolia(hass)
    # No user is refused the panel for them, none is read with the rest, and Settings does not list them.
    bills = set(inst.suppliers[VEOLIA].invoices.values())
    assert len(bills) == 6
    assert all(e.startswith("sensor.veolia_") for e in bills)
    assert not bills & (inst.entity_ids() | {e for s in inst.sources for e in s.entities})
    assert invoices.payload(hass, inst) == []
    hass.states.async_set("sensor.veolia_next_payment", "52.0")
    hass.states.async_set("sensor.veolia_next_payment_date", "2027-01-08")
    hass.states.async_set("sensor.veolia_invoice_price", "unknown")
    hass.states.async_set(
        "sensor.veolia_invoiced_year", "624.76", {"reliability": "estimated", "reference_total": 601.2}
    )
    rows = [
        {"date": "2027-01-08", "amount": 52, "status": "upcoming"},
        {"date": "2026-12-08", "amount": 52, "status": "paid"},
        {"date": "2026-11-08", "amount": 52, "status": "something new"},
        {"date": "not a day", "amount": 52, "status": "paid"},
        "nothing",
    ]
    hass.states.async_set("sensor.veolia_plan_total", "156", {"schedule": rows})
    (meter,) = invoices.payload(hass, inst)
    assert (meter["next_payment"], meter["next_payment_date"], meter["invoice_price"]) == (52.0, "2027-01-08", None)
    assert meter["schedule"] == [
        ["2026-11-08", 52.0, "unconfirmed"],
        ["2026-12-08", 52.0, "paid"],
        ["2027-01-08", 52.0, "upcoming"],
    ]
    assert (meter["estimated"], meter["references"]) == (["invoiced_year"], {"invoiced_year": 601.2})
    # What is not a day or a number never reaches the panel, which could not draw it.
    hass.states.async_set("sensor.veolia_next_payment_date", "soon")
    hass.states.async_set("sensor.veolia_next_payment", "nan")
    hass.states.async_set("sensor.veolia_invoiced_year", "624.76", {"reference_total": "a lot"})
    hass.states.async_set("sensor.veolia_plan_total", "156", {"schedule": [{**rows[0], "amount": "nan"}]})
    (meter,) = invoices.payload(hass, inst)
    assert (meter["next_payment"], meter["next_payment_date"]) == (None, None)
    assert (meter["references"], meter["schedule"]) == ({}, [])
    hass.states.async_set("sensor.veolia_plan_total", "156", {"schedule": None})
    assert invoices.payload(hass, inst)[0]["schedule"] == []


async def test_the_statistics_of_the_supplier_are_read(hass: HomeAssistant):
    await hass.config.async_set_time_zone("Europe/Paris")
    source = {"type": "water", "stat_energy_from": "supplier:meter", "stat_cost": "supplier:cost"}
    inst = discover(hass, parse({}), {"energy_sources": [source]}, [])
    assert inst.meter_costs == {"water": ["supplier:cost"]}
    chosen = parse({"entities": {"water_meter": "sensor.mine"}})
    assert not discover(hass, chosen, {"energy_sources": [source]}, []).meter_costs
    midnight = dt_util.start_of_local_day(dt_util.now().date() - timedelta(days=3))
    answers = {
        "get_metadata": {
            "supplier:meter": (1, {"unit_of_measurement": "L", "name": "Water of the house"}),
            "supplier:cost": (2, {"unit_of_measurement": "EUR", "name": "Its cost"}),
        },
        "statistics_during_period": {
            "supplier:meter": [{"start": midnight.timestamp(), "change": 0.3}],
            "supplier:cost": [{"start": midnight.timestamp(), "change": 1.4}],
        },
    }

    class _Recorder:
        async def async_add_executor_job(self, func, *args):
            return answers[getattr(func, "func", func).__name__]

    history = History()
    with patch("homeassistant.components.recorder.get_instance", return_value=_Recorder()):
        units = await recorder_history.async_read_meter_statistics(hass, history, inst)
    day = midnight.date().isoformat()
    assert (units, history.meter_days, history.meter_costs) == (
        {"water": "m³"},
        {"water": {day: 0.3}},
        {"water": {day: 1.4}},
    )
    assert _meters_payload(inst) == [{"kind": "water", "name": "Water of the house", "how": "daily_cost"}]
    # After switching from a live meter, use the supplier even on zero-use days.
    previous = (midnight.date() - timedelta(days=1)).isoformat()
    history.days = {day: {"water": 0.751}, previous: {"water": 0.352}}
    history.meter_gaps = {"water": {day: 0.1}}
    assert meter_used(history, "water", day) == 0.3
    assert meter_used(history, "water", previous) == 0.352
    history.meter_days["water"][day] = 0.0
    assert meter_used(history, "water", day) == 0.0

    # A separate active live meter still contributes alongside supplier readings.
    inst.roles["water_meter"] = "sensor.other"
    with patch("homeassistant.components.recorder.get_instance", return_value=_Recorder()):
        await recorder_history.async_read_meter_statistics(hass, history, inst)
    assert meter_used(history, "water", day) == pytest.approx(1.151)


async def test_the_days_before_the_history_are_read_when_asked(hass: HomeAssistant):
    await hass.config.async_set_time_zone("Europe/Paris")
    hass.states.async_set("sensor.gas", "9000", {"unit_of_measurement": "ft³"})
    inst = Installation(
        roles={"gas_meter": "sensor.gas"},
        meter_statistics={"water": ["supplier:meter"]},
        meter_costs={"water": ["supplier:cost"]},
    )
    history = _history(1, gas=2.0)
    history.meter_days = {"water": {_day(2): 0.3}}
    history.meter_costs = {"water": {_day(2): 1.4}}
    first = recorder_history.first_days(history, inst)
    assert first == {"water": _day(2), "gas": _day(1)}

    def rows(*changes):
        return [
            {"start": dt_util.start_of_local_day(datetime.fromisoformat(d).date()).timestamp(), "change": v}
            for d, v in changes
        ]

    asked = []

    class _Recorder:
        async def async_add_executor_job(self, func, hass, start, end, ids, *args):
            asked.append((start.year, ids))
            return {
                "supplier:meter": rows(("2019-03-01", 0.2), ("2019-03-03", 0.4), (_day(2), 9.0)),
                "supplier:cost": rows(("2019-03-01", 1.1), (_day(2), 9.0)),
                "sensor.gas": rows((_day(3), 1.0)),
            }

    with patch("homeassistant.components.recorder.get_instance", return_value=_Recorder()):
        older = await recorder_history.async_read_older_days(hass, history, inst, first)
        assert await recorder_history.async_read_older_days(hass, history, inst, {}) == recorder_history.OlderDays()
    assert asked == [(2000, {"supplier:meter", "supplier:cost", "sensor.gas"})]
    # What the history knows is not read again, and the gas keeps the unit it is read in.
    assert older.used == {"water": {"2019-03-01": 0.2, "2019-03-03": 0.4}, "gas": {_day(3): pytest.approx(35.3147)}}
    assert older.costs == {"water": {"2019-03-01": 1.1}, "gas": {}}
    water, gas = meter_days.payload(history, inst, parse({}), None, NOW, older)["kinds"]
    assert (water["first"], water["used"][:3], water["eur"][:3]) == ("2019-03-01", [0.2, None, 0.4], [1.1, None, None])
    assert (water["used"][-3:], len(water["used"])) == ([0.3, None, None], (NOW.date() - date(2019, 3, 1)).days + 1)
    assert (gas["first"], gas["used"]) == (_day(3), [pytest.approx(35.3147), None, 2.0, 2.0])


async def test_the_holes_of_the_history_are_read_as_well(hass: HomeAssistant):
    """A first day months ago, then nothing until the meter was added again (#167)."""
    await hass.config.async_set_time_zone("Europe/Paris")
    inst = Installation(roles={"water_meter": "sensor.water"})
    history = _history(1, water=0.5)
    history.day(date.fromisoformat(_day(6)))["water"] = 0.0

    class _Recorder:
        async def async_add_executor_job(self, func, hass, start, end, *args):
            assert end == dt_util.start_of_local_day()
            return {
                "sensor.water": [
                    {"start": dt_util.start_of_local_day(date.fromisoformat(_day(n))).timestamp(), "change": n / 10}
                    for n in range(8, 0, -1)
                ]
            }

    with patch("homeassistant.components.recorder.get_instance", return_value=_Recorder()):
        older = await recorder_history.async_read_older_days(
            hass, history, inst, recorder_history.first_days(history, inst)
        )
    (water,) = meter_days.payload(history, inst, parse({}), None, NOW, older)["kinds"]
    # The day at 0 is completed too; yesterday and today stay as the history has them.
    assert water["used"] == [0.8, 0.7, 0.6, 0.5, 0.4, 0.3, 0.2, 0.5, 0.5]


async def test_a_synchronisation_is_read_at_once_and_the_past_once_a_day(hass: HomeAssistant):
    hub = EnergyHubCoordinator.__new__(EnergyHubCoordinator)
    hub.hass, hub.cfg, hub.installation, hub.history = hass, parse({}), _veolia(hass), History()
    hub.history.meter_days = {"water": {_day(1): 0.3}}
    hub._older_days, hub._meters_read_at = None, dt_util.utcnow()
    hub._older_lock = asyncio.Lock()
    assert await hub.async_older_meter_days() is None  # no recorder
    hass.config.components.add("recorder")
    recorder = SimpleNamespace(async_block_till_done=AsyncMock())
    older = recorder_history.OlderDays({"water": {"2019-03-01": 0.2}})
    with (
        patch("homeassistant.components.recorder.get_instance", return_value=recorder),
        patch.object(recorder_history, "async_read_meter_statistics", AsyncMock(return_value={})) as latest,
        patch.object(recorder_history, "async_read_older_days", AsyncMock(return_value=older)) as past,
    ):
        # Two panels opened together read the recorder once.
        both = await asyncio.gather(hub.async_older_meter_days(), hub.async_older_meter_days())
        assert both == [older, older]
        assert (latest.await_count, past.await_count) == (0, 1)
        hass.states.async_set("sensor.veolia_last_sync", dt_util.utcnow().isoformat())
        await hub.async_older_meter_days()
        await hub.async_older_meter_days()
        assert (latest.await_count, past.await_count, recorder.async_block_till_done.await_count) == (1, 1, 1)
        hub._older_days = None
        past.side_effect = RuntimeError
        assert await hub.async_older_meter_days() is None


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
