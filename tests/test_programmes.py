"""The programmes of the machines, the month of each one and the fridges that use more."""

import random
from datetime import date, timedelta

import pytest

from custom_components.energy_hub import appliances
from custom_components.energy_hub.analytics.programmes import (
    PARTS,
    Trace,
    assign,
    kept,
    profile,
    recognise,
)
from custom_components.energy_hub.analytics.usages import Cycle
from custom_components.energy_hub.history import History
from custom_components.energy_hub.journal import Journal
from custom_components.energy_hub.sources import ConsumerSource, Installation

DAY = 86400
# (minutes, kW): a wash at 60 °C heats for longer than one at 40 °C, a quick one hardly does.
COTTON_40 = ((5, 0.1), (20, 2.0), (60, 0.15), (15, 0.5))
COTTON_60 = ((5, 0.1), (42, 2.0), (70, 0.15), (15, 0.5))
QUICK = ((3, 0.1), (7, 2.0), (15, 0.2), (5, 0.5))


def readings(steps, seed: int = 0, noise: float = 0.05) -> list[tuple[float, float]]:
    rng = random.Random(seed)
    stretch, out, t = rng.uniform(0.96, 1.04), [], 0.0
    for minutes, kw in steps:
        for _ in range(int(minutes * 2 * stretch)):
            out.append((t, kw * rng.uniform(1 - noise, 1 + noise)))
            t += 30
    return out


def cycle_of(steps, seed: int = 0) -> tuple[float, float, list[float]]:
    trace = readings(steps, seed)
    end = trace[-1][0] + 30
    return end / 60, sum(kw for _, kw in trace) * 30 / 3600, profile(trace, 0, end)


def test_the_profile_keeps_the_energy() -> None:
    minutes, kwh, curve = cycle_of(COTTON_40, 3)
    assert len(curve) == PARTS
    assert sum(curve) / PARTS * minutes / 60 == pytest.approx(kwh, rel=0.01)
    assert max(curve) == pytest.approx(2.0, abs=0.1)
    assert profile([], 0, 60) == [] == profile([(0, 1)], 5, 5)


def test_the_profile_ends_with_epoch_times() -> None:
    """Edges of parts that fall between two floats froze Home Assistant (#121)."""
    rng = random.Random(1)
    for _ in range(2000):
        start = 1798280000 + rng.random() * 1e5
        end = start + rng.uniform(300, 7200)
        half = (start + end) / 2
        assert profile([(start, 1.0)], start, end) == [1.0] * PARTS
        # Readings from before the start and after the end only count for what is inside.
        trace = [(start - 60, 1.0), (half, 2.0), (end + 60, 9.0)]
        assert profile(trace, start, end) == pytest.approx([1.0] * (PARTS // 2) + [2.0] * (PARTS // 2), abs=0.002)
    # A cycle shorter than what a float tells apart
    assert len(profile([(start, 1.0)], start, start + 1e-6)) == PARTS


def test_programmes_are_told_apart_and_learnt() -> None:
    known = []
    for seed in range(5):
        for steps in (COTTON_40, COTTON_60, QUICK):
            assign(known, "washer", *cycle_of(steps, seed), at=seed * DAY)
    assert [p.count for p in known] == [5, 5, 5]
    assert all(p.to_name for p in known)
    # Another machine has programmes of its own
    assert assign(known, "other", *cycle_of(QUICK, 9), at=0).count == 1
    assert len(kept(known, 5 * DAY)) == 4
    assert len(kept(known, 400 * DAY)) == 3, "seen once and long ago"


def test_a_running_cycle_is_recognised_by_its_beginning() -> None:
    known = []
    for seed in range(4):
        for steps in (COTTON_40, COTTON_60, QUICK):
            assign(known, "washer", *cycle_of(steps, seed), at=seed)
    by_minutes = sorted(known, key=lambda p: p.minutes)
    for steps, programme in ((COTTON_60, by_minutes[2]), (COTTON_40, by_minutes[1])):
        trace = Trace()
        for t, kw in readings(steps, 77):
            if t <= 70 * 60:
                trace.add(t, kw)
        assert recognise(known, 70, trace.used(0, 70 * 60)) is programme
    assert recognise(known, 3, [(3, 0.1)]) is None, "too soon"
    assert recognise(known, 70, [(35, 5.0), (70, 9.0)]) is None, "nothing like it"
    assert recognise([], 70, [(70, 1.0)]) is None


def test_the_energy_so_far() -> None:
    trace = Trace()
    trace.add(0, 1.0)
    trace.add(1800, 1.0)
    trace.add(3600, 2.0)
    minutes, kwh = trace.used(0, 7200)[-1]
    assert (minutes, kwh) == (120, pytest.approx(3.0))


def test_the_month_of_a_machine_and_its_programme_to_name() -> None:
    journal = Journal()
    for n in range(4):
        minutes, kwh, curve = cycle_of(COTTON_40, n)
        cycle = Cycle(n * DAY, n * DAY + minutes * 60, kwh, 0.2)
        journal.add_cycle("washing", "w", "Washer", cycle, 40, 0.1, curve, "cheap" if n else "dear")
    journal.add_cycle("cooking", "hob", "Hob", Cycle(5 * DAY, 5 * DAY + 900, 1, 0.25), 0, 0)
    washer, meal = journal.machines(0)
    assert (washer["times"], washer["each"], washer["total"]) == (4, 0.3, 1.2)
    assert (washer["cheap"], washer["priced"], washer["last"]) == (3, 4, None)
    assert (meal["kind"], meal["name"], meal["times"]) == ("meal", None, 1)
    assert [m["times"] for m in journal.machines(2 * DAY)] == [2, 1]
    (asked,) = journal.to_name()
    assert (asked["machine"], asked["times"], asked["known"]) == ("Washer", 4, [])
    assert journal.name_programme(asked["id"], "Cotton")
    assert journal.to_name() == []
    assert journal.machines(0)[0]["last"] == "Cotton"
    assert not journal.name_programme(999, "x")
    # Kept across a restart
    again = Journal.from_json(journal.to_json())
    assert again.programmes == journal.programmes
    assert again.machines(0) == journal.machines(0)
    # A journal written before the programmes
    old = journal.to_json()
    del old["programmes"]
    assert Journal.from_json(old).programmes == []


TODAY = date(2026, 12, 18)


def fridge(recent: float, temps=lambda n: 10.0, kwh=lambda n: 0.8) -> list[dict]:
    history = History()
    for n in range(90, 0, -1):
        day = TODAY - timedelta(days=n)
        history.day(day)
        used = kwh(n) * (recent if n <= 14 else 1)
        history.days[day.isoformat()] |= {"seconds": 86400, "consumers": {"f": [used, 0, 0]}, "temp": [temps(n), 1]}
    inst = Installation()
    inst.consumers = [
        ConsumerSource("f", "Réfrigérateur", "yaml", power="sensor.plug_4"),
        ConsumerSource("tv", "TV", "yaml", power="sensor.tv"),
    ]
    return appliances.drifts(history, inst, TODAY, 0.2)


def test_a_fridge_that_uses_more() -> None:
    (found,) = fridge(1.3)
    assert (found["name"], found["ratio"]) == ("Réfrigérateur", pytest.approx(0.3, abs=0.01))
    assert found["eur"] == pytest.approx(0.24 * 30 * 0.2, abs=0.02)
    assert fridge(1.1) == []
    # Warmer weeks explain it
    warm = lambda n: 24.0 if n <= 14 else 8 + n % 12  # noqa: E731
    assert fridge(1, warm, lambda n: 0.5 + 0.03 * warm(n)) == []
