"""Appliances recognised on the main meter alone, without a metering plug.

Event-based non-intrusive load monitoring (Hart, Proc. IEEE 1992): a lasting step of the household's power is an
appliance switched on or off; each step down is paired with the step up it closes; runs that look alike, day after
day, become an appliance the user is asked to name. What metering plugs already measure is taken off beforehand by the
caller, with the solar panels and the batteries.

These are estimates: an appliance that varies its power (heat pump, car) or draws less than the smallest step is left
in the unexplained part, and two appliances of the same power and duration cannot be told apart.
"""

from __future__ import annotations

import math
from bisect import bisect_left
from collections.abc import Iterable, Mapping, Sequence
from dataclasses import dataclass, field
from itertools import pairwise
from statistics import median

SMALLEST_STEP_KW = 0.15
# Two powers are the same within 40 W or 8 %, whichever is larger.
SAME_KW = 0.04
SAME_SHARE = 0.08
LONGEST_RUN = 6 * 3600
# Two meters that do not report together show a step on one before the other: gone within seconds, it is no use.
SHORTEST_RUN = 30
# A thermostat (oven, hob, iron) goes on and off: the same power again this soon is the same use.
SAME_USE_SECONDS = 180
# Cycles that short make a use when there are this many.
SHORT_CYCLES = 3
# An appliance is proposed once seen this often, on this many days.
PROPOSED_RUNS = 5
PROPOSED_DAYS = 3
KEPT_RUNS = 60
# A run of a plug is found when the main meter shows one at the same times, within this share of its power.
CHECK_SECONDS = 90
CHECK_SHARE = 0.2
CHECK_WAIT = 300
# An entity explains an appliance when it changes with its starts and stops.
ENTITY_SECONDS = 20
ENTITY_SHARE = 0.8
ENTITY_OWN_SHARE = 0.3
# Seconds between two readings of the meter: steps are clear, then short runs are missed, then nothing can be told.
GOOD_READINGS = 10
USABLE_READINGS = 45
DAY = 86400


def same_power(a: float, b: float) -> bool:
    return abs(a - b) <= max(SAME_KW, SAME_SHARE * max(abs(a), abs(b)))


def readings_quality(times: Sequence[float]) -> str | None:
    """What the pace of the meter allows: ``good``, ``fair`` or ``poor``."""
    gaps = [b - a for a, b in pairwise(times) if b > a]
    if len(gaps) < 10:
        return None
    pace = median(gaps)
    return "good" if pace <= GOOD_READINGS else "fair" if pace <= USABLE_READINGS else "poor"


@dataclass(slots=True)
class Step:
    t: float
    kw: float


@dataclass(slots=True)
class StepDetector:
    """The lasting steps of a power. A step counts once a second reading confirms it, so the inrush of a motor or a
    lone wrong reading is none."""

    smallest: float = SMALLEST_STEP_KW
    _level: float | None = None
    _pending: Step | None = None
    _last: float | None = None

    def feed(self, t: float, kw: float) -> Step | None:
        last, self._last = self._last, t
        if self._level is None or (last is not None and t - last > 300):
            # First reading, or a gap: what happened meanwhile is unknown.
            self._level, self._pending = kw, None
            return None
        if abs(kw - self._level) < self.smallest:
            self._pending = None
            # Follows what drifts slowly (dimmed lights, the electronics).
            self._level += (kw - self._level) * 0.3
            return None
        if self._pending is None or not same_power(self._pending.kw, kw):
            self._pending = Step(t, kw)
            return None
        step = Step(self._pending.t, kw - self._level)
        self._level, self._pending = kw, None
        return step

    @property
    def level(self) -> float | None:
        """The power between two steps."""
        return self._level


@dataclass(slots=True)
class Run:
    """One use of an appliance. ``on``: the seconds it drew its power, when a thermostat cut it in between."""

    start: float
    end: float
    kw: float
    on: float | None = None

    @property
    def seconds(self) -> float:
        return max(self.end - self.start, 1.0)

    @property
    def kwh(self) -> float:
        return self.kw * (self.seconds if self.on is None else self.on) / 3600


@dataclass(slots=True)
class Pairing:
    """Pairs each step down with the step up it closes: the nearest in power, the latest when several are as near.

    A step down can be missed. What is on cannot draw more than the whole: a step up that no longer fits in the power
    left is given up, or it would be closed hours later by the end of something else."""

    _on: list[Step] = field(default_factory=list)
    # The last step's time and the power it led to.
    _after: tuple[float, float] | None = None

    def feed(self, step: Step, level: float | None = None) -> Run | None:
        """One step, and the power it leads to; returns the run it closes."""
        self._on = [s for s in self._on if step.t - s.t <= LONGEST_RUN]
        # Only a power that lasted: a plug ahead of the main meter makes it dip for a few seconds.
        if self._after and step.t - self._after[0] >= SHORTEST_RUN:
            self._give_up(self._after[1])
        self._after = None if level is None else (step.t, level)
        if step.kw > 0:
            self._on.append(step)
            return None
        return self._close(step)

    def _give_up(self, level: float) -> None:
        room = level + max(SAME_KW, SAME_SHARE * level)
        self._on = [s for s in self._on if s.kw <= room]
        while self._on and sum(s.kw for s in self._on) > room:
            self._on.pop(0)

    def on_since(self, kw: float) -> float | None:
        """When something of that power was switched on, if it still is."""
        return next((s.t for s in reversed(self._on) if same_power(s.kw, kw)), None)

    def _close(self, step: Step) -> Run | None:
        off = -step.kw
        near = [s for s in self._on if same_power(s.kw, off)]
        if not near:
            return None
        best = min(near, key=lambda s: (round(abs(s.kw - off) / SAME_KW), -s.t))
        self._on.remove(best)
        return Run(best.t, step.t, (best.kw + off) / 2)


@dataclass(slots=True)
class _Use:
    run: Run
    cycles: int = 1
    longest: float = 0.0


@dataclass(slots=True)
class Recogniser:
    """The uses a power shows: its steps, paired, the cycles of a thermostat put together."""

    _steps: StepDetector = field(default_factory=StepDetector)
    _pairs: Pairing = field(default_factory=Pairing)
    _open: list[_Use] = field(default_factory=list)

    def feed(self, t: float, kw: float) -> list[Run]:
        """One reading; returns the uses that are over."""
        if (step := self._steps.feed(t, kw)) and (run := self._pairs.feed(step, self._steps.level)):
            self._add(run)
        over = [u for u in self._open if self._over(u, t)]
        self._open = [u for u in self._open if u not in over]
        # A lone blink is two meters that do not report together, not a use.
        return [u.run for u in over if u.longest >= SHORTEST_RUN or u.cycles >= SHORT_CYCLES]

    def _add(self, run: Run) -> None:
        for use in reversed(self._open):
            seen = use.run
            if same_power(seen.kw, run.kw) and 0 <= run.start - seen.end <= SAME_USE_SECONDS:
                was = seen.seconds if seen.on is None else seen.on
                seen.kw = (seen.kw * was + run.kw * run.seconds) / (was + run.seconds)
                seen.on, seen.end = was + run.seconds, run.end
                use.cycles, use.longest = use.cycles + 1, max(use.longest, run.seconds)
                return
        self._open.append(_Use(run, longest=run.seconds))

    def _over(self, use: _Use, t: float) -> bool:
        if t - use.run.end <= SAME_USE_SECONDS:
            return False
        # Switched on again in time, it goes on until that cycle ends.
        again = self._pairs.on_since(use.run.kw)
        return again is None or not 0 <= again - use.run.end <= SAME_USE_SECONDS


@dataclass(slots=True)
class Load:
    """An appliance: the runs that look alike."""

    runs: list[Run] = field(default_factory=list)
    name: str | None = None
    entity: str | None = None
    ignored: bool = False
    id: int = 0

    @property
    def kw(self) -> float:
        return median(r.kw for r in self.runs)

    @property
    def seconds(self) -> float:
        return median(r.seconds for r in self.runs)

    @property
    def days(self) -> int:
        return len({int(r.start // DAY) for r in self.runs})

    @property
    def to_name(self) -> bool:
        """Seen often enough to ask what it is."""
        return not (self.name or self.ignored) and len(self.runs) >= PROPOSED_RUNS and self.days >= PROPOSED_DAYS

    def distance(self, run: Run) -> float | None:
        """How far a run is from this appliance; None when it cannot be one of its runs."""
        length = abs(math.log(run.seconds / self.seconds))
        if not same_power(self.kw, run.kw) or length > math.log(2.5):
            return None
        return abs(run.kw - self.kw) / max(SAME_KW, SAME_SHARE * self.kw) + length

    def add(self, run: Run) -> None:
        # Only the last runs are kept: the appliance is followed when it ages or is replaced.
        self.runs.append(run)
        del self.runs[:-KEPT_RUNS]


def assign(loads: list[Load], run: Run) -> Load:
    """Gives a run to the appliance it looks like, a new one if none does."""
    near = [(d, i) for i, load in enumerate(loads) if (d := load.distance(run)) is not None]
    if near:
        load = loads[min(near)[1]]
    else:
        load = Load()
        loads.append(load)
    load.add(run)
    return load


@dataclass(slots=True)
class Check:
    """How far the main meter can be trusted: the runs of the appliances that do have a plug, looked for on the whole
    power of the household as if they had none."""

    _whole: Recogniser = field(default_factory=Recogniser)
    _plugs: dict[str, Recogniser] = field(default_factory=dict)
    _seen: list[Run] = field(default_factory=list)
    _waiting: list[Run] = field(default_factory=list)

    def feed(self, t: float, whole: float, plugs: Mapping[str, float]) -> list[tuple[float, float | None]]:
        """One reading; returns the (kWh of the plug, kWh found or None) of the runs that can now be told."""
        self._seen += self._whole.feed(t, whole)
        for key, kw in plugs.items():
            self._waiting += self._plugs.setdefault(key, Recogniser()).feed(t, kw)
        out: list[tuple[float, float | None]] = []
        # The main meter can show the end a little after the plug.
        for run in [r for r in self._waiting if t - r.end >= CHECK_WAIT]:
            self._waiting.remove(run)
            near = [
                s
                for s in self._seen
                if max(abs(s.start - run.start), abs(s.end - run.end)) <= CHECK_SECONDS
                and abs(s.kw - run.kw) <= CHECK_SHARE * run.kw
            ]
            found = min(near, key=lambda s: abs(s.kw - run.kw), default=None)
            if found:
                self._seen.remove(found)
            out.append((run.kwh, found.kwh if found else None))
        self._seen = [s for s in self._seen if t - s.end < 4 * CHECK_WAIT]
        return out


def explaining_entity(load: Load, changes: Mapping[str, Iterable[float]]) -> str | None:
    """The entity (light, switch, climate…) whose changes come with the starts and stops of an appliance.

    ``changes``: the times each entity changed over the days of the runs. An entity that changes all the time would
    match anything: a fair share of its own changes must fall on the runs too."""
    if len(load.runs) < PROPOSED_RUNS or load.days < PROPOSED_DAYS:
        return None
    edges = sorted(t for r in load.runs for t in (r.start, r.end))
    best: tuple[float, str] | None = None
    for entity, times in changes.items():
        own = sorted(times)
        if not own:
            continue
        hit = sum(_near(own, e) for e in edges) / len(edges)
        if hit < ENTITY_SHARE:
            continue
        back = sum(_near(edges, t) for t in own) / len(own)
        if back >= ENTITY_OWN_SHARE and (best is None or hit + back > best[0]):
            best = (hit + back, entity)
    return best[1] if best else None


def _near(times: Sequence[float], t: float) -> bool:
    """Whether one of the sorted ``times`` is within ENTITY_SECONDS of ``t``."""
    i = bisect_left(times, t - ENTITY_SECONDS)
    return i < len(times) and times[i] <= t + ENTITY_SECONDS
