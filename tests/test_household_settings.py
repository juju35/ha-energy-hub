"""The prices, budgets and alerts chosen in the Settings tab, what the YAML keeps, and the tank in the budget."""

from __future__ import annotations

from datetime import datetime, timedelta

import pytest
import yaml as pyyaml
from homeassistant.setup import async_setup_component
from homeassistant.util import dt as dt_util
from pytest_homeassistant_custom_component.common import MockConfigEntry

from custom_components.energy_hub import settings_payload, settings_yaml
from custom_components.energy_hub.config import follow_gas_unit, parse
from custom_components.energy_hub.const import ALERT_KINDS, DOMAIN
from custom_components.energy_hub.engine import build_snapshot
from custom_components.energy_hub.history import History
from custom_components.energy_hub.sources import Installation

NOW = datetime(2026, 12, 18, 12, tzinfo=dt_util.UTC)
WATER = {"price": 4.2, "subscription": 55.0, "tiers": [{"up_to": 120.0, "price": 3.6}]}


def test_the_yaml_wins_and_the_panel_completes() -> None:
    options = {"household": {"water": WATER, "gas": {"price": 1.0}, "budget": {"water": 30, "gas": 50}, "occupants": 2}}
    cfg = parse({"tariff": {"gas": 1.2}, "budget": {"gas": 60}}, options)
    assert cfg.meter_prices == {"water": 4.2, "gas": 1.2}
    assert cfg.meter_contracts["water"] == {"subscription": 55.0, "tiers": WATER["tiers"]}
    assert (cfg.budgets, cfg.budget, cfg.occupants) == ({"water": 30, "gas": 60}, None, 2)
    assert cfg.locked == {"gas", "budget.gas"}
    assert parse({"occupants": 4}, options).occupants == 4
    assert parse({}, {}).locked == set()
    shown = settings_payload(cfg, Installation(), yaml_configured=True, show_panel=True)
    assert shown["contracts"] == {"water": WATER, "gas": {"price": 1.2}}


def test_the_gas_billed_per_kwh_follows_its_meter() -> None:
    cfg = parse({"tariff": {"gas": {"price_kwh": 0.1, "kwh_per_m3": 11}}})
    assert cfg.meter_prices["gas"] == pytest.approx(1.1)
    follow_gas_unit(cfg, "kWh")
    assert cfg.meter_prices["gas"] == pytest.approx(0.1)
    follow_gas_unit(cfg, "m³")
    assert cfg.meter_prices["gas"] == pytest.approx(1.1)
    fixed = parse({"tariff": {"gas": 0.9}})
    follow_gas_unit(fixed, "kWh")
    assert fixed.meter_prices["gas"] == 0.9


def test_the_muted_alerts_in_the_yaml_to_copy() -> None:
    cfg = parse({"mute_alerts": ["standby", "budget"]})
    assert "mute_alerts" in cfg.locked
    again = pyyaml.safe_load(settings_yaml(cfg, Installation()))["energy_hub"]
    assert again["mute_alerts"] == ["budget", "standby"]


def test_the_tank_counts_in_the_budget() -> None:
    history, level = History(), 1500.0
    for n in range(430, 0, -1):
        day = (NOW - timedelta(days=n)).date()
        history.day(day)
        level += 900 if n in (300, 100) else 0
        level -= 5
        history.days[day.isoformat()]["tank"] = level
    tank = {"fuel": "oil", "level": "sensor.tank", "capacity": 4000, "price": 1.2}
    snap = build_snapshot(history, Installation(), parse({"tank": tank, "budget": {"tank": 150}}), None, NOW)
    found = snap["utilities"]["tank"]
    # 17 days of December so far, then 13 more at the same pace
    assert found["eur"] == pytest.approx(17 * 5 * 1.2)
    assert found["projected_eur"] == pytest.approx(30 * 5 * 1.2)
    assert found["over"] == pytest.approx(30)
    assert "budget" in [a["kind"] for a in snap["alerts"]]
    rows = {row["m"]: row for row in snap["months"]["rows"]}
    # The delivery of September left out of its month
    assert rows["2026-09"]["tank"] == [pytest.approx(150, abs=6), pytest.approx(180, abs=7)]
    assert rows["2026-11"]["tank"] == [150, 180]
    free = {k: v for k, v in tank.items() if k != "price"}
    assert build_snapshot(history, Installation(), parse({"tank": free}), None, NOW)["utilities"]["tank"] is None


async def _setup(hass, yaml: dict) -> MockConfigEntry:
    entry = MockConfigEntry(domain=DOMAIN)
    entry.add_to_hass(hass)
    hass.states.async_set("sensor.grid", "500", {"unit_of_measurement": "W"})
    hass.states.async_set("sensor.gas", "5000", {"unit_of_measurement": "kWh"})
    entities = {"grid_power": "sensor.grid", "gas_meter": "sensor.gas"}
    assert await async_setup_component(hass, DOMAIN, {DOMAIN: {"entities": entities, **yaml}})
    await hass.async_block_till_done()
    return entry


async def test_saved_from_the_panel(hass, hass_ws_client) -> None:
    entry = await _setup(hass, {"tariff": {"gas": {"price_kwh": 0.08}}})
    client = await hass_ws_client(hass)

    async def ask(kind: str, **what):
        await client.send_json_auto_id({"type": f"energy_hub/{kind}", **what})
        answer = await client.receive_json()
        await hass.async_block_till_done()
        return answer

    assert entry.runtime_data.cfg.meter_prices["gas"] == 0.08, "a meter in kWh"
    assert (await ask("set_household", water=WATER, budget={"electricity": 120, "water": 30}, occupants=3))["success"]
    cfg = entry.runtime_data.cfg
    assert (cfg.meter_prices["water"], cfg.budget, cfg.budgets, cfg.occupants) == (4.2, 120, {"water": 30}, 3)
    assert (await ask("set_household", gas={"price": 1}))["error"]["code"] == "yaml"
    assert not (await ask("set_household", water={"subscription": 50}))["success"]
    assert (await ask("set_household", water=None, budget={}, occupants=None))["success"]
    assert "household" not in entry.options
    settings = (await ask("settings"))["result"]
    assert settings["locked"] == ["gas"]
    assert settings["meters"] == [{"kind": "gas", "name": "gas", "how": "live"}]

    coordinator = entry.runtime_data
    assert (await ask("mute_alerts", kinds=["power", "stale"]))["result"] == {"kinds": ["power", "stale"]}
    assert entry.runtime_data is coordinator, "no reload"
    assert coordinator.data["muted"] == ["power", "stale"]
    hass.states.async_set("sensor.grid", "unavailable")
    await coordinator.async_refresh()
    assert coordinator.data["alerts"] == []
    assert (await ask("mute_alerts", kinds=[]))["success"]
    assert "mute_alerts" not in entry.options
    assert not (await ask("mute_alerts", kinds=["nothing"]))["success"]


async def test_the_yaml_keeps_its_muted_alerts(hass, hass_ws_client) -> None:
    entry = await _setup(hass, {"mute_alerts": ["standby"]})
    client = await hass_ws_client(hass)
    await client.send_json_auto_id({"type": "energy_hub/mute_alerts", "kinds": []})
    assert (await client.receive_json())["error"]["code"] == "yaml"
    assert entry.runtime_data.data["muted"] == ["standby"]


def test_every_alert_can_be_muted() -> None:
    import re  # noqa: PLC0415
    from pathlib import Path  # noqa: PLC0415

    strings = (Path(__file__).parents[1] / "src/energy-hub-panel/strings.js").read_text(encoding="utf-8")
    listed = re.search(r"alert_kind: \{(.*?)\n    \}", strings, re.DOTALL)[1]
    assert set(re.findall(r"^\s+(\w+):", listed, re.MULTILINE)) == set(ALERT_KINDS)
