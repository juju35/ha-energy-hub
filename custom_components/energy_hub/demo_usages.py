"""The demo's journal of uses: a fortnight of an invented household, the same at each start."""

from __future__ import annotations

import random
from datetime import datetime, timedelta
from typing import Any

from .analytics.loads import Load, Run
from .analytics.usages import Cycle, Draw
from .journal import Journal

DAYS = 14
# What the appliance to name is said to switch with.
EXPLAINED = {"entity": "switch.towel_rail", "entity_name": "Towel rail"}


def journal(now: datetime) -> Journal:
    """Showers, meals and machines up to ``now``, a draw to confirm and an appliance to name."""
    out = Journal()
    midnight = now.replace(hour=0, minute=0, second=0, microsecond=0)
    end = now.timestamp()
    kettle, towel = [], []
    for back in range(DAYS, -1, -1):
        day = midnight - timedelta(days=back)
        rng = random.Random(day.toordinal())
        date = day.date().isoformat()

        def at(hour: float, start: datetime = day, rng: random.Random = rng) -> float:
            return (start + timedelta(hours=hour, minutes=rng.randint(0, 20))).timestamp()

        def machine(kind: str, name: str, hour: float, minutes: int, kwh: float, litres: float, at=at) -> None:
            start = at(hour)
            if start + minutes * 60 < end:
                cycle = Cycle(start, start + minutes * 60, kwh, kwh * 0.192)
                out.add_cycle(kind, f"demo_{kind}", name, cycle, litres, litres * 0.0036)

        def draw(hour: float, litres: float, minutes: float, rise: float | None, gas: float = 0.0, at=at) -> None:
            start = at(hour)
            if start + minutes * 60 < end:
                one = Draw(start, start + minutes * 60, litres)
                out.add_draw(one, date, rise, gas or None, litres * 0.0036 + gas * 0.081)  # noqa: B023

        for hour in (6.8, 7.6):
            litres = rng.randint(42, 58)
            draw(hour, litres, litres / 7.4, 14, litres * 0.036)
        if day.weekday() == 6:
            draw(18, 134, 13, 18, 4.7)
        for hour in (7.2, 12.8, 19.5, 22.1):
            draw(hour, 6.3, 1.2, None)
        if back % 2 == 0:
            machine("washing", "Washing machine", 9.1, 112, 0.96, 49)
            machine("dryer", "Dryer", 11.3, 88, 1.9, 0)
        machine("cooking", "Hob", 12.1, 34, 1.3, 0)
        machine("cooking", "Oven", 19.1, 45, 1.7, 0)
        machine("dishwasher", "Dishwasher", 20.7, 124, 1.1, 11)
        if back == 0:
            draw(12.9, 95, 9, None)
        for hour, minutes, kw, runs in ((7.1, 3.2, 2.2, kettle), (16.2, 3.1, 2.2, kettle), (19.3, 51, 0.9, towel)):
            start = at(hour)
            if start + minutes * 60 < end:
                runs.append(Run(start, start + minutes * 60, kw))
    out.loads = [Load(kettle, "Kettle", id=out._id()), Load(towel, id=out._id())]
    return out


def shown(payload: dict[str, Any]) -> dict[str, Any]:
    """The answer to the panel, with what a real home's entities would add."""
    unknown = {"entity": None, "entity_name": None}
    loads = [load | (EXPLAINED if load["name"] is None else unknown) for load in payload["loads"]]
    seen = {"enabled": True, "quality": "good", "humidity": "sensor.bathroom_humidity", "water": True}
    return {**payload, **seen, "loads": loads}
