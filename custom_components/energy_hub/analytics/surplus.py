"""Shares the solar surplus between appliances, in the order of their priority.

The surplus is what the home sends to the grid once its battery, if any, took its part. An appliance starts when the
surplus covers its power for a few readings in a row, and stops when the home draws from the grid instead; it is never
switched more often than ``minutes`` allows, and only what was started here is stopped here.
"""

from __future__ import annotations

from collections import deque
from collections.abc import Mapping, Sequence
from dataclasses import dataclass, field

READINGS = 4
MARGIN_KW = 0.1
# Someone who switches an appliance off by hand does not want it back at once.
MANUAL_SECONDS = 3600
SILENT_SECONDS = 180


@dataclass(frozen=True, slots=True)
class Device:
    entity: str
    name: str
    kw: float
    minutes: float = 10


@dataclass(slots=True)
class Sharing:
    devices: Sequence[Device]
    # When each appliance started here was started, and until when the others are left alone.
    started: dict[str, float] = field(default_factory=dict)
    held: dict[str, float] = field(default_factory=dict)
    _seen: deque[tuple[float, float]] = field(default_factory=lambda: deque(maxlen=READINGS))

    @property
    def available(self) -> float | None:
        """The surplus (kW) of the last readings; negative when the home draws from the grid."""
        if len(self._seen) < READINGS:
            return None
        return -sum(kw for _t, kw in self._seen) / len(self._seen)

    def decide(self, t: float, grid_kw: float | None, on: Mapping[str, bool | None]) -> tuple[str, bool] | None:
        """The one switch to make now, (entity, on or off): the next one waits for the meter to show this one."""
        for d in self.devices:
            if d.entity in self.started and on.get(d.entity) is False:
                del self.started[d.entity]
                self.held[d.entity] = t + MANUAL_SECONDS
        if grid_kw is not None:
            self._seen.append((t, grid_kw))
        elif self.started and (not self._seen or t - self._seen[-1][0] > SILENT_SECONDS):
            # Nothing says any more whether there is a surplus.
            return self._stop(t, list(self.started)[-1])
        surplus = self.available
        if surplus is None:
            return None
        running = [d for d in self.devices if d.entity in self.started]
        if surplus < -MARGIN_KW:
            # The least important first, among those that ran long enough.
            stoppable = [d for d in running if t - self.started[d.entity] >= d.minutes * 60]
            return self._stop(t, stoppable[-1].entity) if stoppable else None
        for i, d in enumerate(self.devices):
            if d.entity in self.started or on.get(d.entity) is not False or self.held.get(d.entity, 0) > t:
                continue
            if surplus >= d.kw + MARGIN_KW:
                self.started[d.entity] = t
                self._seen.clear()
                return d.entity, True
            # A less important one makes room, when that is enough.
            lower = [x for x in self.devices[i + 1 :] if x.entity in self.started]
            lower = [x for x in lower if t - self.started[x.entity] >= x.minutes * 60]
            if lower and surplus + sum(x.kw for x in lower) >= d.kw + MARGIN_KW:
                return self._stop(t, lower[-1].entity)
        return None

    def _stop(self, t: float, entity: str) -> tuple[str, bool]:
        self.started.pop(entity, None)
        # Not started again right after: the clouds come and go.
        self.held[entity] = t + next((d.minutes * 60 for d in self.devices if d.entity == entity), 600)
        self._seen.clear()
        return entity, False
