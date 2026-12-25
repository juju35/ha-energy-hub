"""Appliances recognised on the main meter, on synthetic days whose answer is known."""

from __future__ import annotations

import random

import pytest

from custom_components.energy_hub.analytics.loads import (
    DAY,
    Load,
    Pairing,
    Run,
    Step,
    StepDetector,
    assign,
    explaining_entity,
    readings_quality,
)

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
    detector, pairing, loads = StepDetector(), Pairing(), []
    for t, kw in readings:
        if (step := detector.feed(t, kw)) and (run := pairing.feed(step)):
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


def test_a_step_two_meters_disagree_on_for_seconds_is_no_use():
    pairing = Pairing()
    pairing.feed(Step(0, 2.0))
    assert pairing.feed(Step(12, -2.0)) is None
    assert pairing.feed(Step(400, -2.0)) is None
