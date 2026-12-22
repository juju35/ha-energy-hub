"""The rebuild against a real recorder: the units of the statistics."""

from __future__ import annotations

from datetime import timedelta

import pytest
from homeassistant.components.recorder.models import StatisticMetaData
from homeassistant.components.recorder.statistics import async_import_statistics
from homeassistant.core import HomeAssistant
from homeassistant.util import dt as dt_util
from pytest_homeassistant_custom_component.components.recorder.common import async_wait_recording_done

from custom_components.energy_hub.config import parse
from custom_components.energy_hub.history import History
from custom_components.energy_hub.recorder_history import async_rebuild
from custom_components.energy_hub.sources import Installation


@pytest.fixture(autouse=True)
def auto_enable_custom_integrations(recorder_mock, enable_custom_integrations):
    """The recorder has to start before Home Assistant's fixture."""
    yield


@pytest.mark.parametrize(
    ("unit", "loaded", "expected"),
    [("L", True, 0.24), ("L", False, 0.24), ("m³", True, 240.0), ("gal", True, 240.0)],
)
async def test_rebuild_counts_the_water_like_the_live_readings(hass: HomeAssistant, unit, loaded, expected):
    """10 a hour in the meter's unit: m³ from litres, even while the meter is not loaded yet; gallons stay gallons."""
    if loaded:
        attributes = {"unit_of_measurement": unit, "device_class": "water", "state_class": "total_increasing"}
        hass.states.async_set("sensor.water", "5000", attributes)
    day = dt_util.start_of_local_day() - timedelta(days=2)
    for entity_id, name, step in (("sensor.linky", "kWh", 0.5), ("sensor.water", unit, 10.0)):
        metadata = {
            "has_sum": True,
            "name": None,
            "source": "recorder",
            "statistic_id": entity_id,
            "unit_of_measurement": name,
        }
        # Home Assistant 2025.11 replaced ``has_mean`` and asks for the unit's class
        if "unit_class" in StatisticMetaData.__annotations__:
            from homeassistant.components.recorder.models import StatisticMeanType  # noqa: PLC0415

            metadata |= {"mean_type": StatisticMeanType.NONE, "unit_class": "energy" if name == "kWh" else "volume"}
        else:
            metadata["has_mean"] = False
        rows = [{"start": day + timedelta(hours=h), "sum": step * (h + 1)} for h in range(-1, 24)]
        async_import_statistics(hass, metadata, rows)
    await async_wait_recording_done(hass)
    history = History()
    inst = Installation(roles={"grid_import_energy": "sensor.linky", "water_meter": "sensor.water"})
    await async_rebuild(hass, history, inst, parse({}))
    record = history.days[day.date().isoformat()]
    assert (record["import"], record["water"]) == (pytest.approx(12.0), pytest.approx(expected))
