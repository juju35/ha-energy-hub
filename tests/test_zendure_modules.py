"""Zendure packs belong to their parent, even with translated or renamed sensors."""

from homeassistant.core import HomeAssistant
from homeassistant.helpers import device_registry as dr
from homeassistant.helpers import entity_registry as er
from homeassistant.util import dt as dt_util
from pytest_homeassistant_custom_component.common import MockConfigEntry

from custom_components.energy_hub.config import parse
from custom_components.energy_hub.const import DOMAIN
from custom_components.energy_hub.coordinator import EnergyHubCoordinator
from custom_components.energy_hub.sources import discover, load_profiles

PLATFORM = "zendure_ha"


async def test_zendure_children(hass: HomeAssistant) -> None:
    entry = MockConfigEntry(domain=PLATFORM)
    entry.add_to_hass(hass)
    devices = dr.async_get(hass)
    registry = er.async_get(hass)

    def sensor(device, key, value, unit, suffix=None):
        name = f"{device.name}_{suffix or key}"
        entity = registry.async_get_or_create(
            "sensor", PLATFORM, name, device_id=device.id, suggested_object_id=name, translation_key=key
        )
        hass.states.async_set(entity.entity_id, str(value), {"unit_of_measurement": unit})
        return entity.entity_id

    for name in ("east", "west"):
        parent = devices.async_get_or_create(config_entry_id=entry.entry_id, identifiers={(PLATFORM, name)}, name=name)
        sensor(parent, "electric_level", 60, "%")
        sensor(parent, "pack_input_power", 500, "W")
        pack = devices.async_get_or_create(
            config_entry_id=entry.entry_id,
            identifiers={(PLATFORM, f"pack_{name}")},
            name=f"pack_{name}",
        )
        devices.async_update_device(pack.id, via_device_id=parent.id)
        sensor(pack, "soc_level", 0, "%", "renamed")
        sensor(pack, "power", -125, "W")
        sensor(pack, "max_temp", 68, "°F")
        sensor(pack, "min_vol", 3320, "mV")
        sensor(pack, "max_vol", 3.34, "V")
        sensor(pack, "total_vol", "unavailable", "V")
        sensor(pack, "delta_voltage", 0.02, "V")

    cfg = parse({"ignore": ["sensor.pack_west_power"]}, {})
    inst = discover(hass, cfg, None, load_profiles())
    assert len(inst.batteries) == 2
    assert "sensor.pack_east_renamed" in inst.entity_ids()
    assert "sensor.pack_west_power" not in inst.entity_ids()
    hub = MockConfigEntry(domain=DOMAIN)
    hub.add_to_hass(hass)
    coordinator = EnergyHubCoordinator(hass, hub, cfg)
    coordinator.installation = inst
    reading, _ = coordinator._read(dt_util.now())
    assert len(reading.batteries) == 2
    for source, battery in zip(inst.batteries, reading.batteries, strict=True):
        assert battery.power_kw == 0.5
        assert not battery.cells
        assert battery.modules == [
            {
                "name": f"pack_{source.name}",
                "soc": 0,
                "temperature": 20,
                "voltage": None,
                "min_v": 3.32,
                "max_v": 3.34,
                "spread_mv": 20,
                "power_kw": -0.125 if source.name == "east" else None,
            }
        ]
