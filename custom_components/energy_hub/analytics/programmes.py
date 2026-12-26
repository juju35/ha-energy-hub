"""The programmes of a machine, learnt from the power of its cycles.

A cycle is kept as its mean power over equal parts of its duration. Two cycles are the same programme when their
minutes, their energy and the way that energy builds up are close: a washing machine heats its water first, so the
moment and the size of that step tell a 40 °C from a 60 °C. While a cycle runs, it is compared with the beginning of
each programme, which says what is left of it.
"""

from __future__ import annotations

from collections.abc import Iterable, Sequence
from dataclasses import dataclass, field
from itertools import accumulate
from math import log

PARTS = 40
# How far two cycles of a programme may be: a tenth of the energy built up, and these ratios of minutes and kWh.
SHAPE_GAP = 0.10
MINUTES_RATIO = 1.18
KWH_RATIO = 1.25
# The first minutes look alike whatever the programme.
RUNNING_MIN_MINUTES = 8
RUNNING_GAP = 0.25
# A programme weighs its past cycles up to this many: it follows a machine that ages.
REMEMBERED = 10
FORGET_DAYS = 120
ASK_AFTER = 2


def profile(trace: Sequence[tuple[float, float]], start: float, end: float) -> list[float]:
    """The mean kW over each of the ``PARTS`` of the cycle, from its (time, kW) readings, each held to the next one."""
    width = (end - start) / PARTS
    if width <= 0 or not trace:
        return []
    energy = [0.0] * PARTS
    for i, (since, kw) in enumerate(trace):
        until = min(trace[i + 1][0] if i + 1 < len(trace) else end, end)
        # Counted in parts, over a known range of them: stepping from one edge to the next in epoch seconds can stay on
        # an edge for ever, as they round to 0.2 µs.
        first, last = max((since - start) / width, 0.0), min((until - start) / width, float(PARTS))
        for part in range(int(first), min(int(last) + 1, PARTS)):
            energy[part] += kw * max(min(last, part + 1) - max(first, part), 0.0)
    return [round(e, 3) for e in energy]


def _build_up(curve: Sequence[float]) -> list[float]:
    total = sum(curve) or 1.0
    return [v / total for v in accumulate(curve)]


@dataclass(slots=True)
class Programme:
    """``name`` is the user's; ``ignored`` when they do not want to be asked."""

    key: str
    minutes: float
    kwh: float
    curve: list[float]
    count: int = 1
    last: float = 0.0
    name: str | None = None
    ignored: bool = False
    id: int = 0

    @property
    def to_name(self) -> bool:
        return self.name is None and not self.ignored and self.count >= ASK_AFTER

    def distance(self, minutes: float, kwh: float, curve: Sequence[float]) -> float | None:
        """0 for the same cycle, 1 at the edge of the programme, None beyond."""
        gaps = (
            abs(log(minutes / self.minutes)) / log(MINUTES_RATIO),
            abs(log(kwh / self.kwh)) / log(KWH_RATIO),
            sum(abs(a - b) for a, b in zip(_build_up(curve), _build_up(self.curve), strict=True)) / PARTS / SHAPE_GAP,
        )
        return max(gaps) if max(gaps) <= 1 else None

    def add(self, minutes: float, kwh: float, curve: Sequence[float], at: float) -> None:
        n = min(self.count, REMEMBERED - 1)
        self.minutes = round((self.minutes * n + minutes) / (n + 1), 1)
        self.kwh = round((self.kwh * n + kwh) / (n + 1), 3)
        self.curve = [round((a * n + b) / (n + 1), 3) for a, b in zip(self.curve, curve, strict=True)]
        self.count += 1
        self.last = at

    def used_by(self, minutes: float) -> float:
        """kWh used after that many minutes, scaled so that the whole cycle uses ``kwh``."""
        at = min(max(minutes / self.minutes, 0.0), 1.0) * PARTS
        whole = int(at)
        part = sum(self.curve[:whole]) + (self.curve[whole] * (at - whole) if whole < PARTS else 0.0)
        return part / (sum(self.curve) or 1.0) * self.kwh


def assign(programmes: list[Programme], key: str, minutes: float, kwh: float, curve: list[float], at: float):
    """Adds a cycle to its programme, or starts a new one; returns it."""
    near = [(d, p) for p in programmes if p.key == key and (d := p.distance(minutes, kwh, curve)) is not None]
    if near:
        found = min(near, key=lambda x: x[0])[1]
        found.add(minutes, kwh, curve, at)
        return found
    new = Programme(key, round(minutes, 1), round(kwh, 3), list(curve), last=at)
    programmes.append(new)
    return new


def kept(programmes: Iterable[Programme], now: float) -> list[Programme]:
    """Without the ones seen once, long ago, and never named."""
    return [p for p in programmes if p.name or p.count > 1 or now - p.last < FORGET_DAYS * 86400]


def recognise(programmes: Iterable[Programme], minutes: float, used: Sequence[tuple[float, float]]) -> Programme | None:
    """The programme a running cycle follows, from its (minutes, kWh so far): the one whose beginning is the closest."""
    if minutes < RUNNING_MIN_MINUTES or not used or used[-1][1] <= 0:
        return None
    best = None
    for p in programmes:
        # Longer than this programme ever was: another one.
        if minutes > p.minutes * MINUTES_RATIO:
            continue
        scale = max(used[-1][1], p.used_by(minutes))
        gap = sum(abs(kwh - p.used_by(at)) for at, kwh in used) / len(used) / scale
        if gap <= RUNNING_GAP and (best is None or (gap, -p.count) < best[0]):
            best = ((gap, -p.count), p)
    return best[1] if best else None


@dataclass(slots=True)
class Trace:
    """The readings of the cycle going on, thinned so that a long one stays small."""

    points: list[tuple[float, float]] = field(default_factory=list)

    def add(self, t: float, kw: float) -> None:
        if self.points and self.points[-1][1] == kw:
            return
        if self.points and t <= self.points[-1][0]:
            return
        self.points.append((t, kw))
        if len(self.points) > 3000:
            self.points = self.points[::2]

    def used(self, start: float, now: float, steps: int = 24) -> list[tuple[float, float]]:
        """(minutes, kWh so far) at ``steps`` moments up to ``now``."""
        out, energy, i = [], 0.0, 0
        t = start
        for n in range(1, steps + 1):
            stop = start + (now - start) * n / steps
            while t < stop:
                while i + 1 < len(self.points) and self.points[i + 1][0] <= t:
                    i += 1
                until = min(self.points[i + 1][0] if i + 1 < len(self.points) else stop, stop)
                if self.points and self.points[i][0] <= t:
                    energy += self.points[i][1] * (until - t) / 3600
                t = max(until, t + 1e-6)
            out.append(((stop - start) / 60, energy))
        return out
