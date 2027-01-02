"""Home Assistant 2027.1 energy preferences v2 schema (``sources`` and ``devices``)."""

from __future__ import annotations

from typing import Any

from homeassistant.core import HomeAssistant

from custom_components.energy_hub.config import parse
from custom_components.energy_hub.sources import discover, load_profiles


async def test_v2_sources_and_energy_dashboard_source(hass: HomeAssistant) -> None:
    """Every v2 source maps to the matching Energy Hub role and registers the Energy dashboard source."""
    prefs = {
        "sources": [
            {
                "resource": "electricity",
                "type": "production",
                "stat_energy_from": "sensor.pv_energy",
                "stat_rate": "sensor.pv_power",
            },
            {
                "resource": "electricity",
                "type": "meter",
                "stat_energy_from": "sensor.grid_in",
                "stat_energy_to": "sensor.grid_out",
                "stat_rate": "sensor.grid_power",
            },
            {
                "resource": "electricity",
                "type": "storage",
                "name": "House battery",
                "stat_energy_from": "sensor.bat_out",
                "stat_energy_to": "sensor.bat_in",
                "stat_soc": "sensor.bat_soc",
                "capacity": 10.0,
            },
            {
                "resource": "electricity",
                "type": "home",
                "stat_energy_to": "sensor.home_energy",
                "stat_rate": "sensor.home_power",
            },
            {
                "resource": "water",
                "type": "meter",
                "stat_energy_from": "veolia:water_consumption",
                "stat_cost": "veolia:water_cost",
            },
            {
                "resource": "gas",
                "type": "meter",
                "stat_energy_from": "sensor.gas_energy",
                "number_energy_price": 0.12,
            },
            {
                "resource": "heat",
                "type": "meter",
                "stat_energy_from": "sensor.heat_energy",
            },
        ],
        "devices": [],
    }
    inst = discover(hass, parse({}, {}), prefs, load_profiles())
    assert inst.roles["pv_energy"] == "sensor.pv_energy"
    assert inst.roles["pv_power"] == "sensor.pv_power"
    assert inst.solar_energy == ["sensor.pv_energy"]
    assert inst.roles["grid_import_energy"] == "sensor.grid_in"
    assert inst.roles["grid_export_energy"] == "sensor.grid_out"
    assert inst.roles["grid_power"] == "sensor.grid_power"
    assert inst.roles["load_power"] == "sensor.home_power"
    assert inst.roles["gas_meter"] == "sensor.gas_energy"
    assert inst.meter_statistics == {"water": ["veolia:water_consumption"]}
    assert inst.meter_costs == {"water": ["veolia:water_cost"]}
    assert inst.meter_prices == {"gas": 0.12}
    (battery,) = inst.batteries
    assert battery.name == "House battery"
    assert battery.soc == "sensor.bat_soc"
    assert battery.capacity_kwh == 10.0
    assert any(s.key == "energy" and s.name == "Energy dashboard" for s in inst.sources)


async def test_v2_devices_filter_electricity_and_nest(hass: HomeAssistant) -> None:
    """Only electricity devices become consumers; nested devices attach to their parent."""
    prefs = {
        "sources": [],
        "devices": [
            {
                "resource": "electricity",
                "stat_consumption": "sensor.ballon_ecs_energy",
                "stat_rate": "sensor.ballon_ecs_power",
                "name": "Ballon ECS",
            },
            {
                "resource": "electricity",
                "stat_consumption": "sensor.lave_linge_energy",
                "name": "Lave-linge",
            },
            {
                "resource": "electricity",
                "stat_consumption": "sensor.seche_linge_energy",
                "name": "Sèche-linge",
            },
            {
                "resource": "electricity",
                "stat_consumption": "sensor.prise_cuisine_energy",
                "included_in_stat": "sensor.lave_linge_energy",
                "name": "Prise",
            },
            {
                "resource": "water",
                "stat_consumption": "sensor.eau_jardin",
                "name": "Jardin",
            },
            {
                "resource": "gas",
                "stat_consumption": "sensor.gaz_cuisine",
                "name": "Gaz",
            },
            {
                "resource": "heat",
                "stat_consumption": "sensor.chaleur",
                "name": "Chaleur",
            },
        ],
    }
    inst = discover(hass, parse({}, {}), prefs, load_profiles())
    assert [c.name for c in inst.consumers] == ["Ballon ECS", "Lave-linge", "Sèche-linge"]
    assert inst.consumers[0].power == "sensor.ballon_ecs_power"
    (sub,) = inst.sub_consumers
    assert sub.name == "Prise"
    assert sub.parent == "lave_linge_energy"
    assert any(s.key == "energy" and s.name == "Energy dashboard" for s in inst.sources)


async def test_v2_empty_devices_and_legacy_fallback(hass: HomeAssistant) -> None:
    """An explicit empty v2 devices list stays empty; legacy v1 prefs still work."""
    empty_v2 = {
        "sources": [],
        "devices": [],
        "device_consumption": [{"stat_consumption": "sensor.legacy_energy"}],
    }
    inst_empty = discover(hass, parse({}, {}), empty_v2, load_profiles())
    assert inst_empty.consumers == []
    assert not any(s.key == "energy" for s in inst_empty.sources)

    legacy = {
        "energy_sources": [{"type": "grid", "flow_from": [{"stat_energy_from": "sensor.old_grid"}]}],
        "device_consumption": [{"stat_consumption": "sensor.old_dev"}],
    }
    inst_legacy = discover(hass, parse({}, {}), legacy, load_profiles())
    assert inst_legacy.roles["grid_import_energy"] == "sensor.old_grid"
    assert [c.energy for c in inst_legacy.consumers] == ["sensor.old_dev"]
    assert any(s.key == "energy" and s.name == "Energy dashboard" for s in inst_legacy.sources)


# What Home Assistant 2027.1 turns each source into when it migrates the preferences.
_MIGRATED = {
    "solar": ("electricity", "production"),
    "grid": ("electricity", "meter"),
    "battery": ("electricity", "storage"),
    "gas": ("gas", "meter"),
    "water": ("water", "meter"),
}


def _migrate(prefs: dict[str, Any]) -> dict[str, Any]:
    sources = []
    for source in prefs["energy_sources"]:
        resource, kind = _MIGRATED[source["type"]]
        migrated = {**source, "resource": resource, "type": kind}
        if "power_config" in migrated:
            migrated["rate_config"] = migrated.pop("power_config")
        sources.append(migrated)
    devices = [{"resource": "electricity", **d} for d in prefs["device_consumption"]]
    devices += [{"resource": "water", **d} for d in prefs["device_consumption_water"]]
    return {"sources": sources, "devices": devices, "fixed_costs": []}


async def test_same_installation_before_and_after_the_migration(hass: HomeAssistant) -> None:
    """The same dashboard gives the same installation on Home Assistant 2027.1 as on the versions before it."""
    legacy = {
        "energy_sources": [
            {"type": "solar", "stat_energy_from": "sensor.pv_energy", "stat_rate": "sensor.pv_power"},
            {"type": "solar", "stat_energy_from": "sensor.pv2_energy"},
            {
                "type": "grid",
                "stat_energy_from": "sensor.grid_in",
                "stat_energy_to": "sensor.grid_out",
                "stat_rate": "sensor.grid_power_inverted",
                "power_config": {"stat_rate_inverted": "sensor.grid_power"},
            },
            {"type": "grid", "stat_energy_from": "sensor.grid_in_offpeak", "stat_energy_to": None},
            {
                "type": "battery",
                "stat_energy_to_home": "sensor.bat_out",
                "stat_energy_from_solar": "sensor.bat_in",
                "stat_soc": "sensor.bat_soc",
                "stat_rate": "sensor.bat_power",
                "entity_capacity": "sensor.bat_capacity",
            },
            {"type": "gas", "stat_energy_from": "sensor.gas", "number_energy_price": 0.12},
            {"type": "water", "stat_energy_from": "veolia:water", "stat_cost": "veolia:water_cost"},
        ],
        "device_consumption": [
            {"stat_consumption": "sensor.kitchen", "name": "Kitchen", "stat_rate": "sensor.kitchen_power"},
            {"stat_consumption": "sensor.oven", "included_in_stat": "sensor.kitchen"},
        ],
        "device_consumption_water": [{"stat_consumption": "sensor.garden"}],
    }
    before = discover(hass, parse({}, {}), legacy, load_profiles())
    after = discover(hass, parse({}, {}), _migrate(legacy), load_profiles())
    assert before.roles["grid_power"] == "sensor.grid_power_inverted"
    assert [c.name for c in before.consumers] == ["Kitchen"]
    assert before == after
