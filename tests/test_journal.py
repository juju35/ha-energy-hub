"""The journal of uses: what it records, what the user corrects, and who may read it."""

from __future__ import annotations

from datetime import UTC, datetime, timedelta

import pytest
from homeassistant.core import HomeAssistant
from homeassistant.helpers import entity_registry as er
from homeassistant.setup import async_setup_component
from homeassistant.util import dt as dt_util
from pytest_homeassistant_custom_component.common import MockConfigEntry

from custom_components.energy_hub.analytics.loads import Run
from custom_components.energy_hub.analytics.usages import Cycle, Draw
from custom_components.energy_hub.const import DOMAIN
from custom_components.energy_hub.demo_usages import journal as demo_journal
from custom_components.energy_hub.journal import DAY, Journal
from custom_components.energy_hub.usage_tracker import appliance_kind

HOUR = 3600


def _payload(journal: Journal, now: float, days: int = 7, before: float | None = None) -> dict:
    return journal.payload(now, now // DAY * DAY, "2026-12-01", 0, days, before)


def test_small_draws_are_counted_and_the_others_listed():
    journal = Journal()
    journal.add_draw(Draw(0, 80, 6.5), "2026-12-17", None, None, 0.02)
    journal.add_draw(Draw(500, 580, 6.4), "2026-12-17", None, None, 0.02)
    journal.add_draw(Draw(1000, 1420, 52), "2026-12-17", 12, 1.9, 0.34)
    assert journal.counts == {"2026-12-17": {"toilet": [2, 12.9, 0.04]}}
    (shower,) = journal.events
    assert (shower["kind"], shower["steam"], shower["gas_kwh"]) == ("shower", True, 1.9)
    month = {m["kind"]: m for m in _payload(journal, 2000)["month"]}
    assert month["toilet"] == {"kind": "toilet", "times": 2, "eur": 0.02}
    assert month["shower"]["eur"] == 0.34


def test_an_unsure_draw_is_asked_then_learnt():
    journal = Journal()
    journal.add_draw(Draw(0, 540, 92), "2026-12-17")
    (asked,) = _payload(journal, 1000)["pending"]
    assert len(asked["maybe"]) == 2
    assert journal.correct(asked["id"], "bath")
    assert _payload(journal, 1000)["pending"] == []
    assert journal.learned.seen == {"bath": [[92, 9.0]]}
    assert not journal.correct(99, "bath")


def test_the_hob_and_the_oven_make_one_meal():
    journal = Journal()
    journal.add_cycle("cooking", "hob", "Hob", Cycle(0, 1800, 0.8, 0.16), 0, 0)
    journal.add_cycle("cooking", "oven", "Oven", Cycle(600, 3000, 1.0, 0.2), 0, 0)
    journal.add_cycle("cooking", "hob", "Hob", Cycle(6 * HOUR, 6.5 * HOUR, 0.5, 0.1), 0, 0)
    first, second = journal.events
    assert (first["kind"], first["name"], first["kwh"], first["eur"]) == ("meal", "Hob, Oven", 1.8, 0.36)
    assert (first["start"], first["end"]) == (0, 3000)
    assert second["kwh"] == 0.5


def test_everything_survives_a_restart_without_a_time_limit():
    journal = demo_journal(datetime(2026, 12, 17, 14, 5, tzinfo=UTC))
    journal.add("shower", 0, 400, litres=50)
    back = Journal.from_json(journal.to_json())
    assert back.to_json() == journal.to_json()
    assert back.events[-1]["start"] == 0
    assert back.add("bath", 0, 1)["id"] == journal.last_id + 1


def test_older_days_on_demand():
    journal = Journal()
    for day in range(30):
        journal.add("shower", day * DAY + HOUR, day * DAY + HOUR + 400)
    first = _payload(journal, 29.5 * DAY)
    assert [len(first["events"]), first["older"]] == [7, True]
    older = _payload(journal, 29.5 * DAY, 14, first["since"])
    assert len(older["events"]) == 14
    assert older["events"][0]["start"] < first["events"][-1]["start"]


def test_the_demo_asks_what_it_does_not_know():
    now = datetime(2026, 12, 17, 14, 5, tzinfo=UTC)
    shown = demo_journal(now).payload(now.timestamp(), now.timestamp() - 14 * HOUR, "2026-12-01", 0, 7, None)
    assert shown["pending"]
    assert [x["name"] for x in shown["loads"]] == ["Kettle", None]
    assert {"shower", "meal", "washing", "toilet"} <= {m["kind"] for m in shown["month"]}


def test_stray_runs_are_forgotten():
    journal = Journal()
    journal.add_run(Run(0, 600, 1.0))
    named = journal.add_run(Run(0, 60, 2.0))
    assert journal.name_load(named.id, "Kettle")
    journal.add_run(Run(40 * DAY, 40 * DAY + 5000, 3.0))
    assert [x.name for x in journal.loads] == ["Kettle", None]


@pytest.mark.parametrize(
    ("name", "kind"),
    [
        ("sensor.prise_lave_linge_power", "washing"),
        ("Lave-vaisselle", "dishwasher"),
        ("Sèche-linge", "dryer"),
        ("sensor.waschmaschine_leistung", "washing"),
        ("Four", "cooking"),
        ("sensor.hair_dryer_power", None),
        ("sensor.fridge_power", None),
    ],
)
def test_the_kind_of_an_appliance(name: str, kind: str | None):
    assert appliance_kind(name) == kind


# ---- in Home Assistant
@pytest.fixture
async def entry(hass: HomeAssistant):
    """A home with a meter, a washing machine on a plug and its door."""
    registry = er.async_get(hass)
    door = registry.async_get_or_create(
        "binary_sensor", "zha", "door", suggested_object_id="lave_linge_porte", original_device_class="door"
    ).entity_id
    hass.states.async_set(door, "off")
    hass.states.async_set("light.lamp", "off")
    hass.states.async_set("sensor.meter", "300", {"unit_of_measurement": "W"})
    hass.states.async_set("sensor.lave_linge", "1", {"unit_of_measurement": "W"})
    hass.states.async_set("sensor.water", "10.0", {"unit_of_measurement": "m³"})
    yaml = {
        "entities": {"grid_power": ["sensor.meter"], "water_meter": ["sensor.water"]},
        "consumers": {"washer": {"name": "Lave-linge", "power": "sensor.lave_linge"}},
        "tariff": {"import": 0.2, "water": 4.0},
    }
    entry = MockConfigEntry(domain=DOMAIN, options={"usages": True})
    entry.add_to_hass(hass)
    assert await async_setup_component(hass, DOMAIN, {DOMAIN: yaml})
    await hass.async_block_till_done()
    return entry


async def _at(hass: HomeAssistant, freezer, when: datetime, **states: float) -> None:
    freezer.move_to(when)
    units = {"water": "m³"}
    for name, value in states.items():
        hass.states.async_set(f"sensor.{name}", str(value), {"unit_of_measurement": units.get(name, "W")})
    await hass.async_block_till_done()


async def test_a_wash_its_water_and_the_laundry_left_inside(hass: HomeAssistant, freezer, entry) -> None:
    tracker = entry.runtime_data.tracker
    start = dt_util.utcnow()
    door = "binary_sensor.lave_linge_porte"
    assert tracker.appliances["washer"].door == door
    for minute in range(41):
        # 12 L taken at the tenth minute, while the machine runs
        water = 10.0 if minute < 10 else 10.012
        await _at(hass, freezer, start + timedelta(minutes=minute), lave_linge=500 + minute % 2, water=water)
        tracker.tick(dt_util.utcnow().timestamp())
    assert tracker.running(dt_util.utcnow().timestamp())[0]["running"]
    (work,) = tracker.payload(7, None)["at_work"]
    assert (work["name"], work["programme"], work["minutes"]) == ("Lave-linge", None, 40)
    assert work["kwh"] == pytest.approx(0.33, abs=0.02)
    for minute in range(41, 90):
        await _at(hass, freezer, start + timedelta(minutes=minute), lave_linge=1)
        tracker.tick(dt_util.utcnow().timestamp())
    (wash,) = tracker.journal.events
    assert (wash["kind"], wash["litres"]) == ("washing", 12)
    (programme,) = tracker.journal.programmes
    assert (programme.id, programme.key, programme.count) == (wash["programme"], "washer", 1)
    assert max(programme.curve) == pytest.approx(0.5, abs=0.02)
    assert tracker.payload(7, None)["at_work"] == []
    assert wash["kwh"] == pytest.approx(0.33, abs=0.02)
    now = dt_util.utcnow().timestamp()
    assert [a["kind"] for a in tracker.alerts(now)] == ["laundry"]
    hass.states.async_set(door, "on")
    await hass.async_block_till_done()
    assert tracker.alerts(now) == []
    assert tracker.running(now) == []


async def test_an_appliance_seen_on_the_main_meter(hass: HomeAssistant, freezer, entry) -> None:
    tracker = entry.runtime_data.tracker
    start = dt_util.utcnow()
    for day in range(5):
        for step in range(50):
            on = 5 <= step < 25
            when = start + timedelta(days=day, seconds=10 * step)
            await _at(hass, freezer, when, meter=(1200 if on else 300) + step % 2)
            if step in (5, 25):
                hass.states.async_set("light.lamp", "on" if on else "off")
                await hass.async_block_till_done()
    (load,) = tracker.payload(7, None)["loads"]
    assert load["kw"] == pytest.approx(0.9, abs=0.02)
    assert load["minutes"] == pytest.approx(3.3, abs=0.4)
    assert (load["name"], load["entity"]) == (None, "light.lamp")
    # Turned off, nothing more is recorded.
    tracker.set_enabled(False)
    before = tracker.journal.to_json()
    await _at(hass, freezer, start + timedelta(days=6), meter=2000)
    tracker.tick(dt_util.utcnow().timestamp())
    assert tracker.journal.to_json() == before


async def test_only_administrators_read_and_edit_the_journal(hass, hass_ws_client, hass_admin_user, entry) -> None:
    client = await hass_ws_client(hass)
    journal = entry.runtime_data.tracker.journal
    kept = journal.add("shower", dt_util.utcnow().timestamp() - 60, dt_util.utcnow().timestamp(), litres=50, sure=0.6)

    async def ask(**message):
        await client.send_json_auto_id(message)
        return await client.receive_json()

    shown = (await ask(type="energy_hub/usages"))["result"]
    assert shown["enabled"]
    assert [e["id"] for e in shown["events"]] == [kept["id"]]
    assert "appliances" in entry.runtime_data.data
    assert "shower" not in str(entry.runtime_data.data)
    assert (await ask(type="energy_hub/edit_usages", correct={"id": kept["id"], "kind": "bath"}))["success"]
    assert kept["kind"] == "bath"
    assert not (await ask(type="energy_hub/edit_usages", delete=999))["success"]
    assert (await ask(type="energy_hub/set_usages", enabled=False))["result"] == {"enabled": False}
    assert entry.runtime_data.tracker.enabled is False
    assert entry.options["usages"] is False
    assert (await ask(type="energy_hub/edit_usages", clear=True))["success"]
    assert (await ask(type="energy_hub/usages"))["result"]["events"] == []

    hass_admin_user.groups = []
    for message in (
        {"type": "energy_hub/usages"},
        {"type": "energy_hub/set_usages", "enabled": True},
        {"type": "energy_hub/edit_usages", "clear": True},
    ):
        assert (await ask(**message))["error"]["code"] == "unauthorized"
