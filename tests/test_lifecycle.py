"""What a reload, the options, a removal and a failing neighbour leave of Energy Hub."""

from __future__ import annotations

from datetime import timedelta

import pytest
from homeassistant.core import HomeAssistant
from homeassistant.setup import async_setup_component
from homeassistant.util import dt as dt_util
from pytest_homeassistant_custom_component.common import MockConfigEntry, async_fire_time_changed

from custom_components.energy_hub import household
from custom_components.energy_hub.const import DOMAIN
from custom_components.energy_hub.history import History
from custom_components.energy_hub.sources import Installation
from custom_components.energy_hub.surplus_sharing import _switch

ENTITIES = {"grid_power": "sensor.grid", "pv_power": "sensor.pv"}


async def _entry(hass: HomeAssistant, options: dict) -> MockConfigEntry:
    entry = MockConfigEntry(domain=DOMAIN, options={"show_panel": False, **options}, unique_id=DOMAIN)
    entry.add_to_hass(hass)
    assert await async_setup_component(hass, DOMAIN, {})
    await hass.async_block_till_done()
    return entry


async def test_the_options_screens_keep_what_the_panel_set(hass: HomeAssistant) -> None:
    panel = {
        "household": {"water": {"price": 4.2}, "budget": {"electricity": 90.0}, "billing_start_day": 15},
        "mute_alerts": ["budget"],
        "ignore": ["sensor.string_3"],
        "panel_modules": ["budget"],
    }
    entry = await _entry(hass, {"demo": True, "strings": [{"name": "South", "power": "sensor.south"}], **panel})
    result = await hass.config_entries.options.async_init(entry.entry_id)
    for answer in ({"demo": True, "show_panel": False}, {}, {"strings": ""}):
        result = await hass.config_entries.options.async_configure(result["flow_id"], answer)
    assert {k: result["data"].get(k) for k in panel} == panel
    # An emptied box still forgets its list
    assert "strings" not in result["data"]
    # The entry reloads with the new options: let it, or its timer outlives the test.
    await hass.async_block_till_done()


async def test_an_open_panel_follows_a_reload(hass: HomeAssistant, hass_ws_client) -> None:
    entry = await _entry(hass, {"demo": True})
    client = await hass_ws_client(hass)
    await client.send_json_auto_id({"type": "energy_hub/subscribe"})
    assert (await client.receive_json())["success"]
    assert (await client.receive_json())["type"] == "event"
    old = entry.runtime_data
    assert await hass.config_entries.async_reload(entry.entry_id)
    await hass.async_block_till_done()
    assert entry.runtime_data is not old
    # At once, then at each update of the new coordinator, once each
    assert (await client.receive_json())["type"] == "event"
    entry.runtime_data.data["generated"] = "marked"
    entry.runtime_data.async_update_listeners()
    assert (await client.receive_json())["event"]["generated"] == "marked"
    await client.send_json_auto_id({"type": "unsubscribe_events", "subscription": 1})
    assert (await client.receive_json())["success"]
    entry.runtime_data.async_update_listeners()
    await client.send_json_auto_id({"type": "ping"})
    assert (await client.receive_json())["type"] == "pong"


async def test_a_removal_deletes_the_history_and_the_journal(hass: HomeAssistant, hass_storage) -> None:
    entry = await _entry(hass, {"usages": True})
    journal = entry.runtime_data.tracker.journal
    journal.add("shower", 0, 400, litres=50)
    await entry.runtime_data.async_save()
    await entry.runtime_data.tracker.cycles_store.async_save({"washer": {}})
    kept = {f"{DOMAIN}.{what}.{entry.entry_id}" for what in ("history", "usages", "cycles")}
    assert kept <= set(hass_storage)
    await hass.config_entries.async_remove(entry.entry_id)
    await hass.async_block_till_done()
    assert not [k for k in hass_storage if k.startswith(DOMAIN)]


async def test_the_history_is_written_while_home_assistant_runs(hass: HomeAssistant, hass_storage, freezer) -> None:
    """A refresh every 30 seconds does not put the write off for ever."""
    entry = await _entry(hass, {})
    key = f"{DOMAIN}.history.{entry.entry_id}"
    for _ in range(2):  # and again after a first write
        hass_storage.pop(key, None)
        for _ in range(35):
            freezer.tick(30)
            async_fire_time_changed(hass)
            await entry.runtime_data.async_refresh()
            await hass.async_block_till_done()
        assert key in hass_storage


@pytest.mark.parametrize("gone", [None, "unavailable"])
async def test_a_solar_sensor_gone_for_long_is_offline(hass: HomeAssistant, gone: str | None) -> None:
    for entity_id in ENTITIES.values():
        hass.states.async_set(entity_id, "500", {"unit_of_measurement": "W"})
    entry = await _entry(hass, {"entities": {k: [v] for k, v in ENTITIES.items()}})
    if gone is None:
        hass.states.async_remove("sensor.pv")
    else:
        hass.states.async_set("sensor.pv", gone)
    now = dt_util.now()
    reading, _ = entry.runtime_data._read(now)
    assert not reading.offline
    reading, _ = entry.runtime_data._read(now + timedelta(hours=3))
    assert reading.offline and reading.down == ["sensor.pv"]


async def test_a_switch_that_fails_does_not_stop_the_hub(hass: HomeAssistant) -> None:
    async def silent(_call) -> None:
        raise TimeoutError

    hass.services.async_register("switch", "turn_on", silent)
    # It may be on all the same: still ours to stop
    assert await _switch(hass, "switch.heater", on=True) is True
    assert await _switch(hass, "switch.heater", on=False) is False  # no such action


def test_the_meters_replaced_by_a_supplier_are_not_listed() -> None:
    history = History(days={"2026-12-02": {"water": 0.5, "by_meter": {"water": {"": 0.3, "sensor.garden": 0.2}}}})
    live = Installation(roles={"water_meter": "sensor.house"}, more_meters={"water": ["sensor.garden"]})
    assert len(household._by_meter(history, live, "water", ["2026-12-02"])) == 2
    supplier = Installation(meter_statistics={"water": ["supplier:meter"]})
    assert household._by_meter(history, supplier, "water", ["2026-12-02"]) == []
