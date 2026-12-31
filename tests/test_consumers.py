"""Large consumers: the YAML, the detection from the Energy dashboard, and what a day records for them."""

from __future__ import annotations

from datetime import datetime, timedelta

import pytest
import voluptuous as vol

from custom_components.energy_hub import settings_yaml
from custom_components.energy_hub.config import parse
from custom_components.energy_hub.history import ConsumerReading, History, Reading
from custom_components.energy_hub.household import machines
from custom_components.energy_hub.sources import ConsumerSource, Installation, _apply_yaml, consumer_kind

NOW = datetime(2026, 7, 17, 12, 0)


def test_yaml_consumers_are_parsed() -> None:
    cfg = parse(
        {
            "consumers": {
                "wallbox": {"power": "sensor.wallbox_power", "kind": "ev_charger"},
                "heat_pump": {"energy": "sensor.hp_energy", "import_price": 0.24, "separate_meter": True},
            }
        }
    )
    wallbox, heat_pump = cfg.consumers
    assert (wallbox.name, wallbox.kind, wallbox.import_price, wallbox.separate_meter) == (
        "Wallbox",
        "ev_charger",
        None,
        False,
    )
    assert (heat_pump.name, heat_pump.import_price, heat_pump.separate_meter) == ("Heat pump", 0.24, True)


def test_a_consumer_needs_an_entity() -> None:
    with pytest.raises(vol.Invalid):
        parse({"consumers": {"wallbox": {"name": "Wallbox"}}})


def test_kind_guessed_from_the_entity_id() -> None:
    assert consumer_kind("sensor.easee_home_power") == "ev_charger"
    assert consumer_kind("sensor.heat_pump_energy") == "heat_pump"
    assert consumer_kind("sensor.chauffe_eau_power") == "water_heater"
    assert consumer_kind("sensor.fridge_power") == "other"
    # Short words inside the id, between underscores (``\b`` would miss them: ``_`` is a word character)
    assert consumer_kind("sensor.salon_ac_power") == "climate"
    assert consumer_kind("sensor.garage_ev_energy") == "ev_charger"
    assert consumer_kind("sensor.maison_pac_power") == "heat_pump"
    # ... and not inside a longer word; a phone charger is not an EV charger
    assert consumer_kind("sensor.space_heater_power") == "other"
    assert consumer_kind("sensor.phone_charger_power") == "other"


def test_detected_consumers_are_keyed_by_their_entity() -> None:
    from types import SimpleNamespace

    from custom_components.energy_hub.sources import _consumers_from_prefs

    hass = SimpleNamespace(states=SimpleNamespace(get=lambda _e: None))
    devices = [{"stat_consumption": "sensor.wallbox_energy"}, {"stat_consumption": "sensor.heat_pump_energy"}]
    first, reordered = Installation(), Installation()
    _consumers_from_prefs({"device_consumption": devices}, first, hass)
    _consumers_from_prefs({"device_consumption": devices[::-1]}, reordered, hass)
    keys = {c.energy: c.key for c in first.consumers}
    assert keys == {"sensor.wallbox_energy": "wallbox_energy", "sensor.heat_pump_energy": "heat_pump_energy"}
    assert {c.energy: c.key for c in reordered.consumers} == keys


def test_a_consumer_is_ignored_by_any_of_its_entities() -> None:
    from custom_components.energy_hub.sources import ConsumerSource

    inst = Installation(
        consumers=[ConsumerSource("hp", "Heat pump", "yaml", power="sensor.hp_power", energy="sensor.hp_energy")]
    )
    _apply_yaml(parse({"ignore": ["sensor.hp_energy"]}), inst, [])
    assert inst.consumers == []


def test_yaml_completes_a_detected_consumer() -> None:
    from custom_components.energy_hub.sources import ConsumerSource

    inst = Installation(consumers=[ConsumerSource("device_0", "Wallbox", "energy", energy="sensor.wb_energy")])
    cfg = parse({"consumers": {"car": {"energy": "sensor.wb_energy", "import_price": 0.2}}})
    _apply_yaml(cfg, inst, [])
    assert len(inst.consumers) == 1
    car = inst.consumers[0]
    assert (car.key, car.import_price, car.platform) == ("car", 0.2, "energy")


def _feed(consumers: dict[str, ConsumerReading], load: float, grid: float, pv: float) -> dict:
    history = History()
    for minute in (0, 15, 30, 45, 60):  # readings 15 minutes apart: one hour integrated
        t = NOW.replace(minute=0).timestamp() + minute * 60
        history.add(
            Reading(t=t, pv_kw=pv, load_kw=load, grid_kw=grid, consumers=consumers, import_price=0.20),
            datetime.fromtimestamp(t),
        )
    return history.day(NOW.date())


def test_a_consumer_on_the_main_meter_gets_the_home_solar_share() -> None:
    # 4 kW at home, 1 kW from the grid: 75 % solar; the 2 kW wallbox is priced at its own 0.10 for its grid part.
    day = _feed({"wb": ConsumerReading(2.0, 0.10)}, load=4.0, grid=1.0, pv=3.0)
    kwh, solar, eur = day["consumers"]["wb"]
    assert kwh == pytest.approx(2.0)
    assert solar == pytest.approx(1.5)
    assert eur == pytest.approx(0.5 * 0.10)
    # The main bill: 1 kWh at 0.20, of which the wallbox's 0.5 kWh at 0.10 instead
    assert day["import_eur"] == pytest.approx(0.20 - 0.5 * 0.10)


def test_a_consumer_on_its_own_meter_is_bought_apart() -> None:
    # The home is all solar, the heat pump (1 kW, own meter) is outside the main meter but counted in the load.
    day = _feed({"hp": ConsumerReading(1.0, 0.18, separate_meter=True)}, load=3.0, grid=0.0, pv=2.0)
    kwh, solar, eur = day["consumers"]["hp"]
    assert (kwh, solar) == (pytest.approx(1.0), 0.0)
    assert eur == pytest.approx(0.18)
    assert day["import"] == pytest.approx(1.0)
    assert day["import_eur"] == pytest.approx(0.18)
    assert "imp48" not in day or sum(day["imp48"]) == 0


@pytest.mark.parametrize(
    ("load", "grid", "pv", "home_solar", "hp_solar"),
    [
        (4.0, 1.0, 3.0, 2.0, 1.0),  # the sun covers the home, then half of the heat pump
        (4.0, 2.5, 1.5, 1.5, 0.0),  # not even the home: nothing is left for it
        (4.0, -1.0, 5.0, 2.0, 2.0),  # all of it, and some is sold
        (4.0, 5.0, 0.0, 0.0, 0.0),  # the battery charges from the grid as well
    ],
)
def test_a_consumer_between_two_meters_comes_after_the_home(
    load: float, grid: float, pv: float, home_solar: float, hp_solar: float
) -> None:
    # A home of 2 kW, 1 kW of them for the oven, and a heat pump of 2 kW with its own price (#154).
    consumers = {"hp": ConsumerReading(2.0, 0.10, after_home=True), "oven": ConsumerReading(1.0)}
    day = _feed(consumers, load=load, grid=grid, pv=pv)
    assert day["consumers"]["hp"] == pytest.approx([2.0, hp_solar, (2.0 - hp_solar) * 0.10])
    assert day["consumers"]["oven"][:2] == pytest.approx([1.0, home_solar / 2])
    # The grid's meter counts everything; the part of the heat pump is at its price, the rest at the home's.
    bought = max(grid, 0.0)
    assert day["import"] == pytest.approx(bought)
    assert day["import_eur"] == pytest.approx((bought - (2.0 - hp_solar)) * 0.20 + (2.0 - hp_solar) * 0.10)


def test_no_solar_share_at_night_when_two_sensors_disagree() -> None:
    """The home reads 17 W more than the grid, the panels and the battery are at rest: nothing is solar (#173)."""
    from custom_components.energy_hub.history import BatteryReading

    def shares(pv: float | None, battery: float | None) -> tuple[float, float]:
        history = History()
        for minute in (0, 15, 30, 45, 60):
            t = NOW.replace(minute=0).timestamp() + minute * 60
            history.add(
                Reading(
                    t=t,
                    pv_kw=pv,
                    load_kw=0.973,
                    grid_kw=0.956,
                    batteries=[BatteryReading("b", 49.0, battery)],
                    consumers={"hp": ConsumerReading(0.573, after_home=True), "panel": ConsumerReading(0.319)},
                    sub_consumers={"pump": ConsumerReading(0.064)},
                ),
                datetime.fromtimestamp(t),
            )
        day = history.day(NOW.date())
        return day["consumers"]["panel"][1] / 0.319, day["sub_consumers"]["pump"][1] / 0.064

    assert shares(0.0, 0.0) == (0.0, 0.0)
    assert shares(0.0, 0.5) == (0.0, 0.0)  # charging, from the grid
    # The battery or the panels do give these 17 W, or one of them does not tell: as before
    known = pytest.approx((0.017 / 0.4, 0.017 / 0.4))
    assert shares(0.0, -0.017) == known
    assert shares(0.017, 0.0) == known
    assert shares(None, 0.0) == known
    assert shares(0.0, None) == known


@pytest.mark.parametrize("own", [None, 0.10])
@pytest.mark.parametrize("kind", [{}, {"after_home": True}, {"separate_meter": True}])
def test_a_price_known_late_gives_the_same_day(own: float | None, kind: dict) -> None:
    """What was counted before the first price costs what it would have with it, own prices included (#151)."""
    days = []
    for first in (0, 3):
        history = History()
        for i in range(6):
            t = NOW.replace(minute=0).timestamp() + i * 600
            history.add(
                Reading(
                    t=t,
                    pv_kw=2.0,
                    load_kw=4.0,
                    grid_kw=1.0 if "separate_meter" in kind else 2.0,
                    import_price=0.3 if i >= first else None,
                    consumers={"hp": ConsumerReading(1.0, own, **kind)},
                ),
                datetime.fromtimestamp(t),
            )
        days.append(history.day(NOW.date()))
    known, late = days
    assert "unpriced" not in late
    for name in ("import", "import_eur", "load_eur", "self_eur"):
        assert late[name] == pytest.approx(known[name]), name
    assert late["consumers"]["hp"] == pytest.approx(known["consumers"]["hp"])


def test_a_consumer_the_grid_meter_does_not_see_is_suggested() -> None:
    from custom_components.energy_hub import views

    inst = Installation()
    hp = {"name": "Heat pump", "power": "sensor.hp_power", "solar_after_home": True}
    _apply_yaml(parse({"consumers": {"hp": hp, "oven": {"power": "sensor.oven"}}}), inst, [])

    def told(over: int, load: float = 0.4) -> list[str]:
        buckets = [{"t": i * 300, "load": 3.0, "c:hp": 2.0, "c:oven": 1.0} for i in range(300)]
        buckets += [{"t": i * 300, "load": load, "c:hp": 2.0} for i in range(300, 300 + over)]
        return [s["name"] for s in views.suggestions(inst, False, [], buckets, False) if s["kind"] == "grid_side"]

    assert told(6) == ["Heat pump"]
    assert told(5) == []  # a few minutes: two sensors read at different moments
    assert told(20, load=2.0) == []  # the heat pump alone is running
    inst.consumers[0].solar_after_home = False
    assert told(20) == []


def test_solar_after_home_in_the_yaml() -> None:
    consumer = {"power": "sensor.hp_power", "import_price": 0.24, "solar_after_home": True}
    inst = Installation()
    cfg = parse({"consumers": {"hp": consumer}})
    _apply_yaml(cfg, inst, [])
    assert inst.consumers[0].solar_after_home
    assert "solar_after_home: true" in settings_yaml(cfg, inst)
    with pytest.raises(vol.Invalid, match="exclude each other"):
        parse({"consumers": {"hp": {**consumer, "separate_meter": True}}})


def _energy_reader(states: dict):
    from types import SimpleNamespace

    from custom_components.energy_hub.coordinator import EnergyHubCoordinator
    from custom_components.energy_hub.sources import ConsumerSource

    fake = SimpleNamespace(
        hass=SimpleNamespace(states=SimpleNamespace(get=states.get)),
        installation=Installation(consumers=[ConsumerSource("hp", "Heat pump", "yaml", energy="sensor.hp_energy")]),
        _energy_seen={},
    )
    fake._energy_slope = lambda *a, **k: EnergyHubCoordinator._energy_slope(fake, *a, **k)
    return lambda t: EnergyHubCoordinator._consumers(fake, fake.installation.consumers, t)["hp"].kw


def _energy(value: str, changed: float, unit: str = "Wh"):
    from datetime import UTC

    from homeassistant.core import State

    when = datetime.fromtimestamp(changed, UTC)
    return State("sensor.hp_energy", value, {"unit_of_measurement": unit}, last_changed=when, last_reported=when)


def test_power_derived_from_the_energy_when_no_power_entity() -> None:
    t0 = 1_800_000_000.0
    states = {"sensor.hp_energy": _energy("1000", t0)}
    read = _energy_reader(states)
    assert read(t0 + 180) is None  # first value: no slope yet
    states["sensor.hp_energy"] = _energy("1500", t0 + 1800)
    # Timed by the state's changes (30 min apart), not by the reads (27 min apart): 0.5 kWh in half an hour
    assert read(t0 + 1830) == pytest.approx(1.0)
    assert read(t0 + 1860) == pytest.approx(1.0)  # unchanged: the last slope holds
    assert read(t0 + 1800 + 2 * 1800 + 1) == 0.0  # still for twice its last interval: idle


def test_a_coarse_counter_keeps_its_power_between_steps() -> None:
    # 1 kWh steps at 1 kW: the energy moves once an hour; the power must not drop to 0 after 15 minutes.
    t0 = 1_800_000_000.0
    states = {"sensor.hp_energy": _energy("10", t0, "kWh")}
    read = _energy_reader(states)
    read(t0 + 10)
    states["sensor.hp_energy"] = _energy("11", t0 + 3600, "kWh")
    assert read(t0 + 3610) == pytest.approx(1.0)
    assert read(t0 + 3600 + 1800) == pytest.approx(1.0)
    assert read(t0 + 3600 + 7201) == 0.0


def _sub_panel(yaml: dict, extra: list | None = None) -> Installation:
    """A sub-panel with a dishwasher and a socket strip, itself with a kettle, as the Energy dashboard nests them."""
    from types import SimpleNamespace

    from custom_components.energy_hub.sources import _consumers_from_prefs

    devices = [
        {"stat_consumption": "sensor.kettle", "included_in_stat": "sensor.strip"},
        {"stat_consumption": "sensor.sub_panel", "name": "Sub-panel"},
        {"stat_consumption": "sensor.dishwasher", "included_in_stat": "sensor.sub_panel", "name": "Dishwasher"},
        {"stat_consumption": "sensor.strip", "included_in_stat": "sensor.sub_panel"},
        *(extra or []),
    ]
    inst = Installation()
    _consumers_from_prefs(
        {"device_consumption": devices}, inst, SimpleNamespace(states=SimpleNamespace(get=lambda _e: None))
    )
    _apply_yaml(parse(yaml), inst, [])
    return inst


def test_the_devices_inside_another_are_kept_under_it() -> None:
    inst = _sub_panel({})
    assert [c.key for c in inst.consumers] == ["sub_panel"]
    assert {c.key: c.parent for c in inst.sub_consumers} == {
        "kettle": "sub_panel",
        "dishwasher": "sub_panel",
        "strip": "sub_panel",
    }
    # Not watched: a plug switched off with its machine is not a missing reading.
    assert inst.entity_ids() == {"sensor.sub_panel"}


def test_sub_consumers_follow_the_yaml() -> None:
    renamed = _sub_panel({"consumers": {"cellar": {"energy": "sensor.sub_panel", "separate_meter": True}}})
    assert {(c.parent, c.separate_meter) for c in renamed.sub_consumers} == {("cellar", True)}
    # Declared as a consumer of its own, left out, or its parent left out: not shown twice, nor alone.
    own = _sub_panel({"consumers": {"dw": {"energy": "sensor.dishwasher"}}, "ignore": ["sensor.strip"]})
    assert [c.key for c in own.sub_consumers] == ["kettle"]
    assert _sub_panel({"ignore": ["sensor.sub_panel"]}).sub_consumers == []
    # A parent that is not a device, or devices that name one another, are left out.
    lost = [
        {"stat_consumption": "sensor.a", "included_in_stat": "sensor.gone"},
        {"stat_consumption": "sensor.b", "included_in_stat": "sensor.c"},
        {"stat_consumption": "sensor.c", "included_in_stat": "sensor.b"},
    ]
    assert len(_sub_panel({}, lost).sub_consumers) == 3


def test_a_sub_consumer_counts_in_no_total() -> None:
    history, plain = History(), History()
    for minute in (0, 15, 30, 45, 60):
        t = NOW.replace(minute=0).timestamp() + minute * 60
        reading = {"t": t, "pv_kw": 3.0, "load_kw": 4.0, "grid_kw": 1.0, "import_price": 0.20}
        consumers = {"panel": ConsumerReading(2.0), "far": ConsumerReading(1.0, 0.18, separate_meter=True)}
        subs = {"dw": ConsumerReading(1.2), "pump": ConsumerReading(0.4, separate_meter=True)}
        subs["off"] = ConsumerReading(None)
        history.add(Reading(**reading, consumers=consumers, sub_consumers=subs), datetime.fromtimestamp(t))
        plain.add(Reading(**reading, consumers=consumers), datetime.fromtimestamp(t))
    day = history.day(NOW.date())
    # 3 kW behind the main meter, 1 kW of them bought: two thirds from the sun.
    assert day.pop("sub_consumers") == {"dw": pytest.approx([1.2, 0.8]), "pump": pytest.approx([0.4, 0.0])}
    assert day == plain.day(NOW.date())


def test_the_counters_of_a_machine_have_no_live_power() -> None:
    """The heating energy of a heat pump: a power worked out from its steps is not one of a device (#171)."""
    from custom_components.energy_hub import views
    from custom_components.energy_hub.sources import ConsumerSource

    def rows(kind: str, parent_kw: float | None, power: str | None = None) -> dict:
        inst = Installation(
            consumers=[ConsumerSource("top", "Top", "energy", kind=kind)],
            sub_consumers=[ConsumerSource("in", "In", "energy", power=power, energy="sensor.in", parent="top")],
        )
        reading = Reading(
            t=NOW.timestamp(),
            consumers={"top": ConsumerReading(parent_kw)},
            sub_consumers={"in": ConsumerReading(3.1)},
        )
        return views.sub_consumers(inst, {"sub_consumers": {"in": [2.9, 0.0]}}, reading)[0]

    heating = rows("heat_pump", 0.577)
    assert heating["counter"] is True
    assert heating["kwh"] == 2.9
    # A sub-panel measures several devices: shown, but not above it
    assert "counter" not in rows("other", 0.577)
    assert rows("other", 0.577)["kw"] == 0.577
    assert rows("other", None)["kw"] == 3.1
    # A power that is measured is told as it is
    measured = rows("heat_pump", 0.577, power="sensor.in_power")
    assert "counter" not in measured
    assert measured["kw"] == 3.1


def test_sub_consumers_in_the_snapshot() -> None:
    from custom_components.energy_hub import views

    inst = _sub_panel({})
    reading = Reading(t=NOW.timestamp(), sub_consumers={"dishwasher": ConsumerReading(1.234)})
    rows = {c["key"]: c for c in views.sub_consumers(inst, {"sub_consumers": {"dishwasher": [0.8, 0.6]}}, reading)}
    dishwasher = rows["dishwasher"]
    assert (dishwasher["name"], dishwasher["parent"], dishwasher["kw"]) == ("Dishwasher", "sub_panel", 1.234)
    assert (dishwasher["kwh"], dishwasher["solar_share"]) == (0.8, 0.75)
    assert (rows["strip"]["kw"], rows["strip"]["kwh"], rows["strip"]["solar_share"]) == (None, 0.0, None)
    assert views.sub_consumers(inst, {}, None)[0]["kw"] is None


def test_the_hours_a_consumer_runs_are_counted_apart_from_its_standby() -> None:
    day = _feed({"wh": ConsumerReading(0.6), "idle": ConsumerReading(0.01)}, load=1.0, grid=1.0, pv=0.0)
    assert day["running"] == {"wh": [pytest.approx(0.6), pytest.approx(1.0)]}
    assert day["consumers"]["idle"][0] == pytest.approx(0.01)


def _water_heater(running: list[float] | None, **source) -> int:
    """The minutes the planner gives a tank that uses 3.6 kWh a day."""
    history = History()
    for n in range(4):
        record = history.day(NOW.date() - timedelta(days=n))
        record["consumers"] = {"wh": [3.6, 0.0, 0.7]}
        if running:
            record["running"] = {"wh": list(running)}
    inst = Installation()
    inst.consumers = [ConsumerSource("wh", "Tank", "yaml", energy="sensor.wh", kind="water_heater", **source)]
    return next(m["minutes"] for m in machines(history, inst, NOW.date(), {}) if m["kind"] == "water_heater")


def test_the_planner_times_a_water_heater_at_the_power_it_runs_at() -> None:
    # Unknown: 2 kW. Given in YAML: that one, until the power sensor has seen an hour of heating.
    assert _water_heater(None) == 108
    assert _water_heater(None, power_kw=0.9) == 240
    assert _water_heater([0.06, 0.1], power="sensor.p", power_kw=0.9) == 240
    assert _water_heater([3.6, 6.0], power="sensor.p", power_kw=0.9) == 360
    # A power worked out from the energy counter says nothing of the hours it ran.
    assert _water_heater([3.6, 6.0], power_kw=0.9) == 240


def test_power_kw_reaches_the_detected_consumer() -> None:
    inst = Installation()
    _apply_yaml(parse({"consumers": {"wh": {"power": "sensor.p", "power_kw": 0.6}}}), inst, [])
    assert inst.consumers[0].power_kw == 0.6
