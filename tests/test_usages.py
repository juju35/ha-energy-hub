"""Appliance cycles, draws of water, what they were and the leaks they give away."""

from __future__ import annotations

import pytest

from custom_components.energy_hub.analytics.usages import (
    SURE,
    Cycle,
    CycleDetector,
    Draw,
    DrawDetector,
    Learned,
    classify,
    refills,
)


def _cycle(powers: list[tuple[int, float]], quiet: float = 600) -> list[Cycle]:
    """Powers held for so many minutes, read every 30 s."""
    detector, t, found = CycleDetector(quiet), 0.0, []
    for minutes, kw in powers:
        for _ in range(minutes * 2):
            t += 30
            if cycle := detector.feed(t, kw, 0.2):
                found.append(cycle)
    return found


def test_a_cycle_keeps_its_pauses_and_ends_after_the_quiet_time():
    found = _cycle([(5, 0.002), (20, 2.0), (6, 0.005), (30, 0.2), (20, 0.002)])
    assert len(found) == 1
    assert (found[0].end - found[0].start) / 60 == pytest.approx(56, abs=1)
    assert found[0].kwh == pytest.approx(20 / 60 * 2 + 0.5 * 0.2, rel=0.03)
    assert found[0].eur == pytest.approx(found[0].kwh * 0.2)


def test_a_blip_or_an_idle_appliance_is_no_cycle():
    assert _cycle([(1, 2.0), (20, 0.0)]) == []
    assert _cycle([(60, 0.02), (20, 0.0)]) == []


def test_a_restart_closes_the_cycle():
    detector = CycleDetector()
    for i in range(20):
        detector.feed(i * 30, 2.0)
    assert detector.running
    assert detector.feed(9000, 2.0).kwh == pytest.approx(19 * 30 / 3600 * 2)


def _draws(steps: list[tuple[float, float]]) -> list[Draw]:
    detector, out = DrawDetector(), []
    detector.feed(0, 1000)
    index = 1000.0
    for t, litres in steps:
        index += litres
        if draw := detector.feed(t, index):
            out.append(draw)
    return out


def test_draws_are_split_by_a_pause():
    steps = [(30 * i, 4.0) for i in range(1, 15)] + [(420 + 30 * i, 0.0) for i in range(1, 8)] + [(700, 6), (900, 0)]
    first, second = _draws(steps)
    assert (first.litres, first.minutes) == (56, 7)
    assert second.litres == 6


def test_a_meter_read_now_and_then_gives_no_draw():
    assert _draws([(86400, 400), (86700, 0), (172800, 380), (173100, 0)]) == []


def test_flowing():
    detector = DrawDetector()
    detector.feed(0, 0)
    for i in range(1, 130):
        detector.feed(30 * i, i * 2)
    assert detector.flowing(3870) == pytest.approx(3870)
    assert detector.flowing(4100) is None


def test_a_cistern_that_refills_itself():
    leaking = [Draw(i * 1800, i * 1800 + 60, 6 + (i % 2) * 0.3) for i in range(8)]
    assert refills(leaking) == pytest.approx(6.15)
    # A family's flushes come at any time
    at = [0, 900, 9000, 11000, 12500, 20000]
    assert refills([Draw(t, t + 60, 6) for t in at]) is None
    assert refills(leaking[:5]) is None


def test_shower_bath_and_doubt():
    kind, sure, _ = classify(Draw(0, 420, 50), Learned(), humidity_rise=12)
    assert kind == "shower"
    assert sure > SURE
    kind, sure, _ = classify(Draw(0, 720, 140), Learned(), humidity_rise=12)
    assert kind == "bath"
    assert sure > SURE
    assert classify(Draw(0, 540, 92), Learned())[1] < SURE
    assert classify(Draw(0, 420, 50), Learned(), humidity_rise=0)[0] == "other"


def test_corrections_move_the_usual_values():
    learned = Learned()
    draw = Draw(0, 540, 92)
    before = classify(draw, learned)[2]["shower"]
    for _ in range(6):
        learned.add("shower", draw)
    kind, sure, _ = classify(draw, learned)
    assert kind == "shower"
    assert sure > max(before, 0.6)
    learned.add("meal", draw)
    assert "meal" not in learned.seen
    for _ in range(60):
        learned.add("bath", draw)
    assert len(learned.seen["bath"]) == 40


def test_toilet_tap_and_garden():
    assert classify(Draw(0, 80, 6.5), Learned())[0] == "toilet"
    assert classify(Draw(0, 30, 1), Learned())[0] == "tap"
    assert classify(Draw(0, 3000, 300), Learned())[0] == "garden"


def test_a_meter_at_zero_for_a_moment_draws_nothing():
    detector, out = DrawDetector(), []
    # At 0 while it restarts, back with 40 L drawn since, then quiet
    for t, index in ((0, 345678), (30, 0), (60, 0), (90, 345718), (120, 345718), (400, 345718)):
        if draw := detector.feed(t, index):
            out.append(draw)
    assert [d.litres for d in out] == [40]
    # A new meter starts again from its own index
    detector = DrawDetector()
    for t, index in ((0, 345678), (30, 0), (60, 10), (400, 10)):
        if draw := detector.feed(t, index):
            out.append(draw)
    assert out[-1].litres == 10
