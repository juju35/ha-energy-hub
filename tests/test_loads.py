"""Appliances recognised on the main meter, on synthetic days whose answer is known."""

from __future__ import annotations

import random

import pytest

from custom_components.energy_hub.analytics.loads import (
    DAY,
    Check,
    Load,
    Pairing,
    Recogniser,
    Run,
    Step,
    StepDetector,
    assign,
    explaining_entity,
    readings_quality,
)
from custom_components.energy_hub.journal import Journal

HOUR = 3600


def household(days: int, pace: int = 5, seed: int = 1):
    """A noisy base load, a kettle (2.2 kW, 3 min) and a water heater (1.8 kW, 2 h) every day."""
    rng = random.Random(seed)
    truth = {"kettle": [], "heater": []}
    for d in range(days):
        for hour in (7.2, 16.5):
            start = d * DAY + hour * HOUR + rng.randint(0, 900)
            truth["kettle"].append((start, start + 180 + rng.randint(-20, 20), 2.2))
        start = d * DAY + 2 * HOUR
        truth["heater"].append((start, start + 2 * HOUR, 1.8))
    uses = [u for rows in truth.values() for u in rows]

    def readings():
        for t in range(0, days * DAY, pace):
            yield t, 0.25 + rng.gauss(0, 0.01) + sum(kw for a, b, kw in uses if a <= t < b)

    return truth, readings()


def recognise(readings) -> list[Load]:
    meter, loads = Recogniser(), []
    for t, kw in readings:
        for run in meter.feed(t, kw):
            assign(loads, run)
    return loads


def test_a_kettle_and_a_water_heater_are_told_apart():
    truth, readings = household(4)
    loads = sorted(recognise(readings), key=lambda x: x.seconds)
    assert [len(x.runs) for x in loads] == [8, 4]
    kettle, heater = loads
    assert kettle.kw == pytest.approx(2.2, abs=0.04)
    assert kettle.seconds == pytest.approx(180, abs=25)
    assert heater.kw == pytest.approx(1.8, abs=0.04)
    assert sum(r.kwh for r in heater.runs) == pytest.approx(4 * 3.6, rel=0.03)
    # The heater was seen four times only: nothing is asked yet.
    assert [x.to_name for x in loads] == [True, False]
    assert len(truth["kettle"]) == 8


def test_two_appliances_at_once():
    pairing = Pairing()
    assert pairing.feed(Step(0, 1.8)) is None
    assert pairing.feed(Step(600, 2.2)) is None
    assert pairing.feed(Step(780, -2.21)).start == 600
    assert pairing.feed(Step(7200, -1.79)).seconds == 7200
    assert pairing.feed(Step(7300, -1.0)) is None


def test_a_spike_or_a_slow_drift_is_no_step():
    detector = StepDetector()
    for i, kw in enumerate((0.2, 0.2, 3.0, 0.2, 0.2)):
        assert detector.feed(i * 5, kw) is None
    for i in range(100):
        assert detector.feed(30 + i * 5, 0.2 + i * 0.01) is None


def test_a_gap_starts_again():
    detector = StepDetector()
    detector.feed(0, 0.2)
    assert detector.feed(1000, 2.2) is None
    assert detector.feed(1005, 2.2) is None


def test_the_entity_that_explains_an_appliance():
    load = Load([Run(d * DAY + 1000, d * DAY + 4000, 0.9) for d in range(6)])
    edges = [t for r in load.runs for t in (r.start, r.end)]
    changes = {
        "switch.pump": [t + 4 for t in edges],
        "light.hall": [d * DAY + 1005 for d in range(6)],
        "binary_sensor.motion": list(range(0, 6 * DAY, 15)),
        "fan.never": [],
    }
    assert explaining_entity(load, changes) == "switch.pump"
    del changes["switch.pump"]
    assert explaining_entity(load, changes) is None
    assert explaining_entity(Load(load.runs[:4]), {"switch.pump": edges}) is None


def test_named_or_ignored_appliances_are_not_asked_again():
    runs = [Run(d * DAY, d * DAY + 180, 2.2) for d in range(5)]
    assert Load(list(runs)).to_name
    assert not Load(list(runs), name="Kettle").to_name
    assert not Load(list(runs), ignored=True).to_name


def test_the_pace_of_the_meter():
    assert readings_quality(range(0, 100, 5)) == "good"
    assert readings_quality(range(0, 900, 30)) == "fair"
    assert readings_quality(range(0, 3000, 60)) == "poor"
    assert readings_quality([0, 5]) is None


def _uses(powers: list[tuple[float, float]], pace: int = 7) -> list[Run]:
    """What is recognised over (seconds, kW) stretches."""
    meter, t, out = Recogniser(), 0.0, []
    for seconds, kw in powers:
        for _ in range(int(seconds // pace)):
            t += pace
            out += meter.feed(t, kw)
    return out


def test_a_step_two_meters_disagree_on_for_seconds_is_no_use():
    assert _uses([(300, 0.3), (14, 2.3), (900, 0.3)]) == []


def test_the_cycles_of_a_thermostat_are_one_use():
    # An oven: ten minutes to heat, then twenty seconds every minute
    (oven,) = _uses([(300, 0.3), (600, 2.4), *[(63, 0.3), (21, 2.4)] * 12, (900, 0.3)])
    assert oven.kw == pytest.approx(2.1, abs=0.03)
    assert oven.seconds == pytest.approx(600 + 12 * 84, abs=30)
    assert oven.kwh == pytest.approx(2.1 * (600 + 12 * 21) / 3600, rel=0.05)
    # A long cycle after a pause goes on with the same use; the next evening's is another one
    assert len(_uses([(300, 0.3), (120, 2.4), (90, 0.3), (600, 2.4), (900, 0.3), (120, 2.4), (900, 0.3)])) == 2


def test_an_end_that_was_missed_does_not_last_for_hours():
    # Two appliances stop together with a third one: a single step down, that closes none of them
    powers = [(300, 0.3), (600, 2.3), (600, 3.5), (3 * HOUR, 0.3), (120, 2.3), (900, 0.3)]
    uses = _uses(powers)
    assert [round(u.seconds, -1) for u in uses] == [120]
    drawn = sum(seconds * kw for seconds, kw in powers) / 3600
    assert sum(u.kwh for u in uses) < drawn


def test_a_plug_ahead_of_the_main_meter_gives_nothing_up():
    # The plug's 2 kW are taken off a few seconds before the main meter shows them
    (heater,) = _uses([(300, 0.3), (1800, 1.8), (21, -0.2), (1800, 1.8), (900, 0.3)])
    assert heater.seconds == pytest.approx(3621, abs=30)


def test_the_plugs_check_the_main_meter():
    check, told = Check(), []
    for n in range(2400):
        t = n * 10.0
        washer = 1.8 if 300 <= n % 1200 < 500 else 0.0
        # A heater without a plug, on at other times, and a hob that starts with the washer the second time.
        heater = 0.9 if 700 <= n % 1200 < 800 else 0.0
        hob = 1.0 if 1500 <= n < 1530 else 0.0
        told += check.feed(t, 0.25 + washer + heater + hob + 0.002 * (n % 3), {"washer": washer})
    assert len(told) == 2
    real, found = told[0]
    assert real == pytest.approx(1.0, abs=0.01)
    assert found == pytest.approx(real, rel=0.05)
    # Started within the same reading: one step on the meter, the run is not told apart.
    assert told[1] == (pytest.approx(1.0, abs=0.01), None)


def test_the_reliability_kept_in_the_journal():
    journal = Journal()
    assert journal.reliability() is None
    for n in range(10):
        journal.add_check(1.0, None if n == 0 else 1.04)
    again = Journal.from_json(journal.to_json())
    assert again.reliability() == {"runs": 10, "found": 9, "gap": 0.04}


def test_a_use_cut_by_a_thermostat_is_kept_with_what_it_used():
    journal = Journal()
    journal.add_run(Run(0, 1800, 2.0, 600))
    (load,) = Journal.from_json(journal.to_json()).loads
    assert load.runs == [Run(0, 1800, 2.0, 600)]
    assert load.runs[0].kwh == pytest.approx(1 / 3)
