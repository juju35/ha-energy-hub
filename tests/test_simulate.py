"""The simulator and the sharing of the surplus, on homes whose answer is known."""

from __future__ import annotations

from datetime import UTC, date, datetime, timedelta

import pytest
from homeassistant.setup import async_setup_component
from homeassistant.util import dt as dt_util
from pytest_homeassistant_custom_component.common import MockConfigEntry

from custom_components.energy_hub.analytics.planning import levels, slot_price
from custom_components.energy_hub.analytics.simulate import (
    ONE_WAY,
    Day,
    clearness,
    shapes,
    simulate,
    whole_year,
)
from custom_components.energy_hub.analytics.surplus import MANUAL_SECONDS, READINGS, Device, Sharing
from custom_components.energy_hub.analytics.tariffs import Offer
from custom_components.energy_hub.const import DOMAIN
from custom_components.energy_hub.history import History, Reading

TODAY = date(2026, 12, 17)
FLAT = Offer("flat", "Flat", "base", False, 120.0, {"base": 0.2})
HPHC = Offer("hphc", "Off-peak", "hphc", False, 140.0, {"hp": 0.25, "hc": 0.15})


def _year(kwh_per_slot: float = 0.1, sent: list[float] | None = None) -> list[Day]:
    return [Day(TODAY - timedelta(days=n), [kwh_per_slot] * 48, sent) for n in range(365, 0, -1)]


def test_nothing_added_is_the_bill():
    result = simulate(_year(), FLAT, {}, 0.04)
    assert result.eur == pytest.approx(120 + 365 * 4.8 * 0.2)
    assert (result.production, result.battery, result.sold) == (0, 0, 0)


def test_the_yield_of_western_france():
    shape, sky = shapes(48.1, -1.7, 30, 180), clearness(48.1)
    result = simulate(_year(), FLAT, {}, 0.0, kwp=1, shape=shape, sky=sky)
    # PVGIS gives about 1100 kWh for 1 kWp facing south there
    assert 1000 < result.production < 1220
    assert clearness(40)[6] > clearness(48)[6] > clearness(56)[6]
    assert clearness(-47)[0] == clearness(47)[6]
    assert clearness(48, {7: 0.9})[6] == 0.9


def test_every_kwh_is_accounted_for():
    shape, sky = shapes(48.1, -1.7, 30, 180), clearness(48.1)
    result = simulate(_year(), HPHC, {}, 0.04, kwp=3, battery_kwh=5, shape=shape, sky=sky)
    bought = sum(m[0] for m in result.months)
    assert bought + result.battery + result.direct == pytest.approx(result.load)
    # What the battery took is what it gave, its losses, and what it still holds
    taken = result.production - result.direct - result.sold
    assert 0 <= taken * ONE_WAY**2 - result.battery < 5
    without = simulate(_year(), HPHC, {}, 0.04)
    gained = result.direct_eur + result.battery_eur + result.sold_eur
    assert without.eur - result.eur == pytest.approx(gained)
    smaller = simulate(_year(), HPHC, {}, 0.04, kwp=3, shape=shape, sky=sky)
    assert smaller.direct == pytest.approx(result.direct)
    assert smaller.eur > result.eur


def test_a_battery_alone_buys_when_it_is_cheap():
    # 3.2 kWh drawn from 6:00 to 22:00, less than the battery holds
    result = simulate(_year(), HPHC, {}, 0.0, battery_kwh=5)
    assert result.battery == pytest.approx(365 * 3.2, rel=0.02)
    assert result.battery_eur == pytest.approx(365 * 3.2 * (0.25 - 0.15 / ONE_WAY**2), rel=0.02)
    # One price: nothing to gain
    assert simulate(_year(), FLAT, {}, 0.0, battery_kwh=5).battery == 0


def test_a_battery_added_to_panels_uses_what_was_sold():
    sent = [0.0] * 48
    sent[24:28] = [0.5] * 4
    result = simulate(_year(0.1, sent), FLAT, {}, 0.1, battery_kwh=5)
    # The noon export also has a draw to cover in the same half hour: the meter's two sides are kept apart
    assert result.battery > 365 * 1.5
    before = simulate(_year(0.1, sent), FLAT, {}, 0.1)
    assert before.sold == pytest.approx(365 * 2)
    assert result.eur < before.eur


def test_missing_days_take_the_nearest_of_the_season():
    days = [Day(TODAY - timedelta(days=n), [float(n)] * 48) for n in range(1, 61)]
    year = whole_year(days, TODAY)
    assert len(year) == 365
    assert year[-1].drawn[0] == 1
    # Last December, just over a year away on the other side of the gap
    assert year[0].drawn[0] == 1
    assert year[100].drawn[0] in (1, 60)


# ---- sharing the surplus
HEATER = Device("switch.heater", "Water heater", 1.8)
PUMP = Device("switch.pump", "Pool pump", 0.7, 5)


def _run(sharing: Sharing, grid: float | None, on: dict, t: float, times: int = READINGS) -> tuple[float, list]:
    done = []
    for _ in range(times):
        t += 30
        if move := sharing.decide(t, grid, on):
            on[move[0]] = move[1]
            done.append(move)
    return t, done


def test_the_first_in_line_starts_first_then_the_next():
    sharing, on = Sharing([HEATER, PUMP]), {"switch.heater": False, "switch.pump": False}
    t, done = _run(sharing, -2.8, on, 0)
    assert done == [("switch.heater", True)]
    # The meter shows the heater: 1 kW left, enough for the pump
    t, done = _run(sharing, -1.0, on, t)
    assert done == [("switch.pump", True)]
    # A cloud: nothing stops before its minimum time, then the pump first
    t, done = _run(sharing, 0.5, on, t)
    assert done == []
    t, done = _run(sharing, 0.5, on, t + 300)
    assert done == [("switch.pump", False)]


def test_a_more_important_one_takes_the_place_of_the_other():
    sharing, on = Sharing([HEATER, PUMP]), {"switch.heater": False, "switch.pump": False}
    t, done = _run(sharing, -1.0, on, 0)
    assert done == [("switch.pump", True)]
    t, done = _run(sharing, -1.4, on, t + 300)
    assert done == [("switch.pump", False)]
    t, done = _run(sharing, -2.1, on, t)
    assert done == [("switch.heater", True)]


def test_what_someone_else_switches_is_left_alone():
    sharing, on = Sharing([HEATER]), {"switch.heater": True}
    # Started by hand: never stopped here
    t, done = _run(sharing, 3.0, on, 0, 40)
    assert done == []
    on["switch.heater"] = False
    t, done = _run(sharing, -3.0, on, t)
    assert done == [("switch.heater", True)]
    # Switched off by hand: not started again for an hour
    on["switch.heater"] = False
    t, done = _run(sharing, -3.0, on, t, 20)
    assert done == []
    t, done = _run(sharing, -3.0, on, t + MANUAL_SECONDS)
    assert done == [("switch.heater", True)]


def test_a_silent_meter_or_a_missing_switch():
    sharing, on = Sharing([HEATER]), {"switch.heater": False}
    t, done = _run(sharing, -3.0, on, 0)
    assert len(done) == 1
    t, done = _run(sharing, None, on, t, 10)
    assert done == [("switch.heater", False)]
    assert _run(Sharing([HEATER]), -3.0, {"switch.heater": None}, 0)[1] == []


def test_a_stop_that_does_not_get_through_is_asked_again():
    sharing, on = Sharing([HEATER]), {"switch.heater": None}
    sharing.started = {"switch.heater": 0.0}
    # Home Assistant restarts: neither the meter nor the switch answers yet, nothing is given up
    assert sharing.decide(10_000, None, on) is None
    assert sharing.decide(10_030, None, on) is None
    on["switch.heater"] = True
    asked = [t for t in range(10_060, 10_960, 30) if sharing.decide(t, 2.0, on)]
    assert len(asked) > 5 and "switch.heater" in sharing.started
    # Off at last: free again, but not at once
    on["switch.heater"] = False
    assert sharing.decide(11_000, -3.0, on) is None
    assert sharing.started == {} and sharing.stopping == {}


# ---- in Home Assistant
async def _setup(hass, yaml: dict):
    entry = MockConfigEntry(domain=DOMAIN)
    entry.add_to_hass(hass)
    assert await async_setup_component(hass, DOMAIN, {DOMAIN: yaml})
    await hass.async_block_till_done()
    return entry


async def test_the_surplus_switches_only_what_the_yaml_lists(hass, freezer) -> None:
    calls = []

    async def switch(call) -> None:
        calls.append((call.service, call.data["entity_id"]))
        hass.states.async_set("switch.heater", "on" if call.service == "turn_on" else "off")

    hass.services.async_register("switch", "turn_on", switch)
    hass.services.async_register("switch", "turn_off", switch)
    hass.states.async_set("switch.heater", "off")
    hass.states.async_set("sensor.grid", "-2500", {"unit_of_measurement": "W"})
    grid = {"entities": {"grid_power": "sensor.grid"}, "tariff": {"import": 0.2}}
    entry = await _setup(hass, {**grid, "surplus": [{"entity": "switch.heater", "power": 1.8, "name": "Heater"}]})
    coordinator = entry.runtime_data
    for _ in range(4):
        freezer.tick(30)
        await coordinator.async_refresh()
    assert calls == [("turn_on", "switch.heater")]
    assert coordinator.data["planner"]["sharing"]["devices"] == [{"name": "Heater", "kw": 1.8, "state": "running"}]
    # A setting saved reloads the integration: the heater goes on, still followed
    assert await hass.config_entries.async_reload(entry.entry_id)
    await hass.async_block_till_done()
    assert calls == [("turn_on", "switch.heater")]
    assert "switch.heater" in entry.runtime_data.sharing.sharing.started
    # Removed, nobody would stop it any more
    await hass.config_entries.async_remove(entry.entry_id)
    assert calls[-1] == ("turn_off", "switch.heater")


async def test_nothing_is_switched_without_the_list(hass, freezer) -> None:
    hass.states.async_set("switch.heater", "off")
    hass.states.async_set("sensor.grid", "-2500", {"unit_of_measurement": "W"})
    entry = await _setup(hass, {"entities": {"grid_power": "sensor.grid"}})
    for _ in range(6):
        freezer.tick(30)
        await entry.runtime_data.async_refresh()
    assert hass.states.get("switch.heater").state == "off"
    assert entry.runtime_data.data["planner"]["sharing"] is None


async def test_the_simulator_answers_the_panel(hass, hass_ws_client) -> None:
    hass.states.async_set("sensor.grid", "500", {"unit_of_measurement": "W"})
    yaml = {"entities": {"grid_power": "sensor.grid"}, "tariff": {"contract": "hphc", "kva": 6}}
    entry = await _setup(hass, yaml)
    client = await hass_ws_client(hass)

    async def ask(**what):
        await client.send_json_auto_id({"type": "energy_hub/simulate", **what})
        return await client.receive_json()

    assert (await ask(kwp=3))["result"]["result"] is None
    history = entry.runtime_data.history
    today = dt_util.now().date()
    for n in range(1, 60):
        record = history.day(today - timedelta(days=n))
        record.update({"import": 9.6, "imp48": [0.2] * 48})
    answer = (await ask(kwp=3, battery_kwh=5, offer="base"))["result"]
    assert answer["current"] == "hphc"
    result = answer["result"]
    assert result["before"] - result["after"] == pytest.approx(result["saving"], abs=1)
    assert sum(g["eur"] for g in result["gains"]) == pytest.approx(result["saving"], abs=3)
    assert len(result["months"]) == 12
    assert not (await ask(kwp=99))["success"]


async def test_a_missing_base_price_is_not_a_gain(hass, hass_ws_client) -> None:
    """The prices of a supplier without its subscription (#194), against an offer that has one."""
    hass.states.async_set("sensor.grid", "500", {"unit_of_measurement": "W"})
    offers = {
        "hphc": {"prices": {"hp": 0.2, "hc": 0.2}},
        "other": {"kind": "base", "subscription": 240, "prices": {"base": 0.2}},
    }
    tariff = {"contract": "hphc", "kva": 8, "offers": offers}
    entry = await _setup(hass, {"entities": {"grid_power": "sensor.grid"}, "tariff": tariff})
    today = dt_util.now().date()
    for n in range(1, 60):
        entry.runtime_data.history.day(today - timedelta(days=n)).update({"import": 9.6, "imp48": [0.2] * 48})
    client = await hass_ws_client(hass)
    await client.send_json_auto_id({"type": "energy_hub/simulate", "offer": "other"})
    result = (await client.receive_json())["result"]["result"]
    assert result["saving"] == 0 and result["before"] == result["after"] == pytest.approx(9.6 * 365 * 0.2, abs=1)


def test_what_was_sold_is_kept_by_half_hour():
    history = History()
    at = datetime(2026, 7, 1, 12, 0, tzinfo=UTC)
    for minute, grid in ((0, -2.0), (10, -2.0), (20, 1.0), (30, 1.0)):
        when = at + timedelta(minutes=minute)
        history.add(Reading(t=when.timestamp(), grid_kw=grid), when)
    day = history.days["2026-07-01"]
    assert day["exp48"][24] == pytest.approx(day["export"])
    assert day["imp48"][24] == pytest.approx(day["import"])


def test_the_levels_of_the_prices():
    assert levels([]) == []
    assert set(levels([0.2, 0.2, 0.201])) == {"normal"}
    assert levels([0.10, 0.15, 0.20]) == ["cheap", "normal", "dear"]
    at = datetime(2026, 7, 1, 12, 0, tzinfo=UTC)
    quarters = {at + timedelta(minutes=15 * i): 0.1 * (i + 1) for i in range(4)}
    assert slot_price(quarters, at) == pytest.approx(0.15)
    assert slot_price(quarters, at + timedelta(hours=3)) is None


async def test_the_days_of_the_meters_are_given_to_the_panel(hass, hass_ws_client) -> None:
    entry = await _setup(hass, {"demo": True, "view": "home"})
    client = await hass_ws_client(hass)
    await client.send_json_auto_id({"type": "energy_hub/meter_days"})
    kinds = (await client.receive_json())["result"]["kinds"]
    assert [k["kind"] for k in kinds] == ["water", "gas"]
    assert all(len(k["used"]) > 400 for k in kinds)
    assert await hass.config_entries.async_unload(entry.entry_id)
    await client.send_json_auto_id({"type": "energy_hub/meter_days"})
    assert (await client.receive_json())["error"]["code"] == "not_loaded"


async def test_only_an_administrator_receives_the_bills(hass, hass_ws_client, hass_read_only_access_token) -> None:
    entry = await _setup(hass, {"demo": True, "view": "home"})
    client = await hass_ws_client(hass)
    await client.send_json_auto_id({"type": "energy_hub/invoices"})
    (meter,) = (await client.receive_json())["result"]["meters"]
    assert meter["plan_paid"] + meter["plan_future"] == meter["plan_total"]
    assert "invoice" not in str(entry.runtime_data.data["utilities"])
    other = await hass_ws_client(hass, hass_read_only_access_token)
    await other.send_json_auto_id({"type": "energy_hub/invoices"})
    assert (await other.receive_json())["error"]["code"] == "unauthorized"
    assert await hass.config_entries.async_unload(entry.entry_id)
    await client.send_json_auto_id({"type": "energy_hub/invoices"})
    assert (await client.receive_json())["error"]["code"] == "not_loaded"
