"""Prices held by an entity (a number helper, a sensor) instead of a number (#151)."""

from __future__ import annotations

from datetime import UTC, datetime, timedelta

import pytest
import voluptuous as vol
from homeassistant.core import HomeAssistant
from homeassistant.util import dt as dt_util
from pytest_homeassistant_custom_component.common import MockConfigEntry

from custom_components.energy_hub import settings_payload, settings_yaml
from custom_components.energy_hub.config import parse
from custom_components.energy_hub.const import DOMAIN
from custom_components.energy_hub.coordinator import EnergyHubCoordinator
from custom_components.energy_hub.engine import build_snapshot
from custom_components.energy_hub.history import ConsumerReading, History, Reading
from custom_components.energy_hub.sources import Installation, _apply_yaml

HOUSE, FEED_IN, HEAT_PUMP = "input_number.house_price", "input_number.feed_in_price", "input_number.heat_pump_price"
YAML = {
    "consumers": {
        "heat_pump": {"power": "sensor.hp_power", "kind": "heat_pump", "import_price": HEAT_PUMP},
        "wallbox": {"power": "sensor.wallbox_power", "import_price": 0.3},
    },
    "tariff": {"import": HOUSE, "export": FEED_IN},
}


def _coordinator(hass: HomeAssistant, raw: dict) -> EnergyHubCoordinator:
    entry = MockConfigEntry(domain=DOMAIN, options={})
    entry.add_to_hass(hass)
    coordinator = EnergyHubCoordinator(hass, entry, parse(raw))
    coordinator.installation = Installation()
    _apply_yaml(coordinator.cfg, coordinator.installation, [HOUSE, FEED_IN, HEAT_PUMP])
    return coordinator


def test_a_price_is_a_number_or_an_entity() -> None:
    cfg = parse(YAML)
    assert (cfg.import_entity, cfg.export_entity) == (HOUSE, FEED_IN)
    assert [(c.import_price, c.price_entity) for c in cfg.consumers] == [(None, HEAT_PUMP), (0.3, None)]
    flat = parse({"tariff": {"import": "0.25", "export": 0.08}})
    assert (flat.import_price, flat.import_price_set, flat.import_entity) == (0.25, True, None)
    assert (flat.export_price, flat.export_entity) == (0.08, None)


@pytest.mark.parametrize("price", [-0.1, "cheap", "light.kitchen", "input_number.", None])
def test_a_wrong_price_is_refused(price: object) -> None:
    for raw in (
        {"tariff": {"import": price}},
        {"tariff": {"export": price}},
        {"consumers": {"hp": {"power": "sensor.hp_power", "import_price": price}}},
    ):
        with pytest.raises(vol.Invalid):
            parse(raw)


async def test_the_reading_follows_the_entities(hass: HomeAssistant) -> None:
    coordinator = _coordinator(hass, YAML)
    # Nothing read yet: the price is unknown, not the default one.
    reading, _ = coordinator._read(dt_util.now())
    assert reading.import_price is None
    assert not coordinator.cfg.import_price_set
    assert HOUSE in reading.stale

    for entity_id, price in ((HOUSE, "0.32"), (FEED_IN, "0.08"), (HEAT_PUMP, "0.24")):
        hass.states.async_set(entity_id, price)
    reading, _ = coordinator._read(dt_util.now())
    assert (reading.import_price, reading.export_price) == (0.32, 0.08)
    assert coordinator.cfg.import_price_set
    assert {k: c.price for k, c in reading.consumers.items()} == {"heat_pump": 0.24, "wallbox": 0.3}

    hass.states.async_set(HOUSE, "0.35")
    hass.states.async_set(HEAT_PUMP, "0.26")
    reading, _ = coordinator._read(dt_util.now())
    assert (reading.import_price, reading.consumers["heat_pump"].price) == (0.35, 0.26)


async def test_the_last_price_stays_while_the_entity_is_down(hass: HomeAssistant) -> None:
    coordinator = _coordinator(hass, YAML)
    for entity_id in (HOUSE, FEED_IN, HEAT_PUMP):
        hass.states.async_set(entity_id, "0.3")
    coordinator._read(dt_util.now())
    # A new detection builds the consumers again.
    coordinator.installation = Installation()
    _apply_yaml(coordinator.cfg, coordinator.installation, [HOUSE, FEED_IN, HEAT_PUMP])
    for entity_id in (HOUSE, FEED_IN, HEAT_PUMP):
        hass.states.async_set(entity_id, "unavailable")
    reading, _ = coordinator._read(dt_util.now())
    assert (reading.import_price, reading.export_price, reading.consumers["heat_pump"].price) == (0.3, 0.3, 0.3)


async def test_the_contract_still_comes_before_the_flat_price(hass: HomeAssistant) -> None:
    hass.states.async_set(HOUSE, "0.32")
    known = _coordinator(hass, {"tariff": {"import": HOUSE, "contract": "base", "kva": 6}})
    assert known._read(dt_util.now())[0].import_price != 0.32
    # No such contract at 35 kVA (the YAML of the issue): the flat price applies.
    unknown = _coordinator(hass, {"tariff": {"import": HOUSE, "contract": "base", "kva": 35}})
    assert unknown._read(dt_util.now())[0].import_price == 0.32


async def test_the_yaml_to_copy_keeps_the_entities(hass: HomeAssistant) -> None:
    coordinator = _coordinator(hass, YAML)
    text = settings_yaml(coordinator.cfg, coordinator.installation)
    for line in (f"import: {HOUSE}", f"export: {FEED_IN}", f"import_price: {HEAT_PUMP}", "import_price: 0.3"):
        assert line in text


async def test_a_negative_price_and_a_price_in_cents(hass: HomeAssistant) -> None:
    coordinator = _coordinator(hass, YAML)
    for entity_id in (HOUSE, FEED_IN, HEAT_PUMP):
        hass.states.async_set(entity_id, "-0.05")
    reading, _ = coordinator._read(dt_util.now())
    assert (reading.import_price, reading.export_price, reading.consumers["heat_pump"].price) == (-0.05, -0.05, -0.05)
    for entity_id, price, unit in (
        (HOUSE, "32.5", "ct/kWh"),
        (FEED_IN, "80", "EUR/MWh"),
        (HEAT_PUMP, "0.24", "EUR/kWh"),
    ):
        hass.states.async_set(entity_id, price, {"unit_of_measurement": unit})
    reading, _ = coordinator._read(dt_util.now())
    assert (reading.import_price, reading.export_price, reading.consumers["heat_pump"].price) == (0.325, 0.08, 0.24)


async def test_the_price_entity_in_cents(hass: HomeAssistant) -> None:
    coordinator = _coordinator(hass, {"tariff": {"price": "sensor.spot"}})
    hass.states.async_set("sensor.spot", "18.5", {"unit_of_measurement": "ct/kWh"})
    assert coordinator._read(dt_util.now())[0].import_price == 0.185
    assert coordinator.cycle_price(dt_util.utcnow().timestamp(), None)[0] == 0.185


async def test_the_price_shown_when_free_or_not_known_yet(hass: HomeAssistant) -> None:
    def shown(raw: dict) -> float | None:
        coordinator = _coordinator(hass, raw)
        now = dt_util.now()
        reading, _ = coordinator._read(now)
        snapshot = build_snapshot(coordinator.history, coordinator.installation, coordinator.cfg, reading, now)
        return snapshot["finances"]["import_price"]

    assert shown({"tariff": {"import": HOUSE}}) is None
    hass.states.async_set("sensor.spot", "0")
    assert shown({"tariff": {"price": "sensor.spot", "import": 0.3}}) == 0


async def test_the_last_price_survives_a_restart(hass: HomeAssistant) -> None:
    before = _coordinator(hass, YAML)
    hass.states.async_set(HOUSE, "0.32")
    hass.states.async_set(HEAT_PUMP, "0.24")
    before._read(dt_util.now())
    after = _coordinator(hass, YAML)
    after.history = History.from_json(before.history.to_json())
    hass.states.async_set(HOUSE, "unavailable")
    hass.states.async_set(HEAT_PUMP, "unavailable")
    reading, _ = after._read(dt_util.now())
    assert (reading.import_price, reading.consumers["heat_pump"].price) == (0.32, 0.24)


def test_the_energy_counted_before_the_first_price_is_valued_by_it() -> None:
    history, start = History(), datetime(2026, 7, 17, 12, tzinfo=UTC)
    for i in range(121):
        now = start + timedelta(seconds=30 * i)
        price = None if i < 60 else 0.3
        history.add(
            Reading(
                t=now.timestamp(),
                pv_kw=1,
                load_kw=3,
                grid_kw=2,
                import_price=price,
                consumers={"hp": ConsumerReading(1.0, 0.3)},
            ),
            now,
        )
        if i == 30:
            # No amount yet: such a day is not taken for one that cost nothing.
            assert "import_eur" not in history.days["2026-07-17"]
    day = history.days["2026-07-17"]
    assert (day["import_eur"], day["load_eur"], day["self_eur"]) == pytest.approx((0.6, 0.9, 0.3))
    assert "unpriced" not in day


async def test_the_settings_say_when_the_flat_price_applies(hass: HomeAssistant) -> None:
    def tariff(raw: dict) -> dict:
        coordinator = _coordinator(hass, {"tariff": raw})
        payload = settings_payload(coordinator.cfg, coordinator.installation, yaml_configured=True, show_panel=True)
        return payload["tariff"]

    assert tariff({"import": HOUSE, "contract": "base", "kva": 35})["flat"] is True
    assert "flat" not in tariff({"import": 0.3, "contract": "base", "kva": 6})
    assert "flat" not in tariff({"import": 0.3})
    # A price of one's own: given as a number or an entity, without a contract (#168)
    assert tariff({"import": 0.3})["own_price"] is True
    assert tariff({"import": HOUSE})["own_price"] is True
    assert tariff({"price": HOUSE})["own_price"] is True
    assert "own_price" not in tariff({})
    assert "own_price" not in tariff({"import": 0.3, "contract": "base", "kva": 6})


@pytest.mark.parametrize(
    ("tariff", "own"),
    [({"import": 0.3}, True), ({}, None), ({"import": 0.3, "contract": "base", "kva": 6}, None)],
)
def test_the_snapshot_says_when_the_price_is_one_s_own(tariff: dict, own: bool | None) -> None:
    """The Consumption and Meters tabs then show no subscribed power (#174)."""
    now = datetime(2026, 12, 29, 9, 0, tzinfo=UTC)
    reading = Reading(t=now.timestamp(), load_kw=1.0, grid_kw=1.0, import_price=0.3)
    inst = Installation(roles={"grid_power": "sensor.grid"})
    snapshot = build_snapshot(History(), inst, parse({"tariff": tariff}), reading, now)
    assert snapshot["home"].get("own_price") is own
