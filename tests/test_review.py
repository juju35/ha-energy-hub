"""What a code review found: days without use, Home Assistant off, the change of time, the alerts that last."""

from __future__ import annotations

from datetime import datetime, timedelta
from zoneinfo import ZoneInfo

import pytest
from homeassistant.setup import async_setup_component
from pytest_homeassistant_custom_component.common import MockConfigEntry, async_capture_events

from custom_components.energy_hub import household
from custom_components.energy_hub.analytics import planning
from custom_components.energy_hub.config import parse
from custom_components.energy_hub.const import DOMAIN, EVENT_ALERT
from custom_components.energy_hub.history import History, Reading, meter_used
from custom_components.energy_hub.sources import Installation

PARIS = ZoneInfo("Europe/Paris")


def _read(history: History, at: datetime, index: float) -> None:
    history.add(Reading(t=at.timestamp(), grid_kw=0.3, meters={"water": (index, "m³")}), at)


def test_the_days_without_use_count_in_the_forecast():
    history, now = History(), datetime(2026, 12, 15, 12, tzinfo=PARIS)
    for n in range(1, 15):
        history.day((now - timedelta(days=n)).date())["water"] = 0.7 if n in (1, 8) else 0.0
    inst = Installation(roles={"water_meter": "sensor.water"})
    built = household.build(history, inst, parse({}), None, now, {"month": None})
    # 1.4 m³ in 14 days: 0.1 a day for the 17 days left, not 0.7
    assert built["items"][0]["projected"] == pytest.approx(built["items"][0]["month"] + 0.1 * 17, abs=0.02)


def test_the_use_of_the_days_off_is_shared_between_them():
    history, at, index = History(), datetime(2026, 11, 1, 12, tzinfo=PARIS), 100.0
    for n in range(20 * 24):
        index += 0.0125
        _read(history, at + timedelta(hours=n), index)
    back = at + timedelta(days=25)
    _read(history, back, index + 1.5)
    used = [meter_used(history, "water", (at + timedelta(days=n)).date().isoformat()) for n in range(19, 26)]
    assert sum(used[1:6]) == pytest.approx(1.5, abs=0.2) and max(used) < 0.4
    assert household._unusual(history, Installation(), "water", (back + timedelta(days=1)).date()) is None
    # Kept across a restart
    again = History.from_json(history.to_json())
    assert meter_used(again, "water", "2026-11-23") == meter_used(history, "water", "2026-11-23")


@pytest.mark.parametrize(
    ("first", "hours"),
    [
        (datetime(2027, 3, 28, 1, 0, tzinfo=PARIS), ["01:00", "01:30", "03:00", "03:30"]),
        (datetime(2026, 10, 25, 2, 0, tzinfo=PARIS), ["02:00", "02:30", "02:00", "02:30", "03:00"]),
    ],
)
def test_the_half_hours_of_a_change_of_time(first, hours):
    slots = planning.half_hours(first, len(hours))
    assert [f"{s:%H:%M}" for s in slots] == hours
    found = planning.windows([planning.Slot(s, 0.2) for s in slots], 60, 1.0)
    assert len(found) == len(hours) - 1


async def test_an_alert_that_lasts_is_told_once(hass, freezer) -> None:
    freezer.move_to("2026-12-15 11:00:00+00:00")
    hass.states.async_set("sensor.grid", "500", {"unit_of_measurement": "W"})
    entry = MockConfigEntry(domain=DOMAIN)
    entry.add_to_hass(hass)
    assert await async_setup_component(hass, DOMAIN, {DOMAIN: {"entities": {"grid_power": "sensor.grid"}}})
    await hass.async_block_till_done()
    coordinator, events = entry.runtime_data, async_capture_events(hass, EVENT_ALERT)
    budget = {"kind": "budget", "severity": "warning", "eur": 12.0}
    drifts = [
        {"kind": "heating_drift", "severity": "warning", "ratio": 0.2, "energy": e} for e in ("gas", "electricity")
    ]
    leak = {"kind": "leak", "severity": "error", "use": "5 L", "hours": 24}

    async def told(*alerts, minutes: int = 30) -> list[str]:
        events.clear()
        freezer.tick(timedelta(minutes=minutes))
        await coordinator._async_alerts({"alerts": list(alerts)})
        await hass.async_block_till_done()
        return [e.data["kind"] for e in events]

    assert await told(budget, *drifts, leak) == ["budget", "heating_drift", "heating_drift", "leak"]
    # Two days on: only the error is told again, a day later
    later = [kind for _ in range(2 * 48) for kind in await told(budget, *drifts, leak)]
    assert later == ["leak", "leak"]
    # Gone, then back another day
    for _ in range(48):
        assert await told() == []
    assert await told(budget) == ["budget"]
    assert (await coordinator._async_alert_text(drifts[0])).startswith("Gas: ")
