"""The demo's journal of uses: a fortnight of an invented household, the same at each start."""

from __future__ import annotations

import random
from datetime import datetime, timedelta
from typing import Any

from .analytics.loads import Load, Run
from .analytics.programmes import PARTS
from .analytics.usages import Cycle, Draw
from .journal import Journal

DAYS = 14
# What the appliance to name is said to switch with.
# (up to that share of the cycle, kW) of each machine.
POWERS = {
    "washing": ((0.04, 0.1), (0.24, 1.9), (0.78, 0.16), (0.86, 0.3), (0.98, 0.55), (1, 0.05)),
    "dryer": ((0.06, 0.6), (0.7, 1.55), (0.9, 1.1), (1, 0.25)),
    "dishwasher": ((0.08, 0.07), (0.3, 1.9), (0.62, 0.08), (0.76, 1.7), (1, 0.03)),
}
RUNNING_SHARE = 0.72
EXPLAINED = {"entity": "switch.towel_rail", "entity_name": "Towel rail"}


def curve(kind: str, kwh: float, minutes: float) -> list[float]:
    """The power of a cycle of ``kwh``, over its equal parts."""
    steps = POWERS[kind]
    shape = [next(kw for up_to, kw in steps if (i + 0.5) / PARTS <= up_to) for i in range(PARTS)]
    scale = kwh / (sum(shape) / PARTS * minutes / 60)
    return [round(kw * scale, 3) for kw in shape]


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
                shape = curve(kind, kwh, minutes) if kind in POWERS else None
                level = "cheap" if hour >= 22 or hour < 6 else "normal"
                out.add_cycle(kind, f"demo_{kind}", name, cycle, litres, litres * 0.0036, shape, level)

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
        machine("dishwasher", "Dishwasher", 20.7 if back % 4 == 0 else 22.1, 124, 1.1, 11)
        if back == 0:
            draw(12.9, 95, 9, None)
        for hour, minutes, kw, runs in ((7.1, 3.2, 2.2, kettle), (16.2, 3.1, 2.2, kettle), (19.3, 51, 0.9, towel)):
            start = at(hour)
            if start + minutes * 60 < end:
                runs.append(Run(start, start + minutes * 60, kw))
    for programme in out.programmes:
        programme.name = {"demo_washing": "Cotton 40 °C", "demo_dryer": "Cupboard dry"}.get(programme.key)
    # One run in ten of the plugs missed by the main meter.
    out.checks = [[1.1, None if n % 10 == 0 else 1.14] for n in range(30)]
    out.loads = [Load(kettle, "Kettle", id=out._id()), Load(towel, id=out._id())]
    return out


def shown(payload: dict[str, Any]) -> dict[str, Any]:
    """The answer to the panel, with what a real home's entities would add."""
    unknown = {"entity": None, "entity_name": None}
    loads = [load | (EXPLAINED if load["name"] is None else unknown) for load in payload["loads"]]
    minutes, kwh = 112, 0.96
    whole = curve("washing", kwh, minutes)
    done = int(PARTS * RUNNING_SHARE)
    # The same parts of the cycle so far, stretched over as many points.
    so_far = [whole[int(i * done / PARTS)] for i in range(PARTS)]
    washing = {
        "key": "demo_washing",
        "kind": "washing",
        "name": "Washing machine",
        "minutes": round(minutes * RUNNING_SHARE, 1),
        "kwh": round(sum(whole[:done]) / sum(whole) * kwh, 2),
        "curve": so_far,
        "programme": {"name": "Cotton 40 °C", "times": 8, "minutes": minutes, "curve": whole, "eur": 0.36},
    }
    seen = {
        "at_work": [washing],
        "enabled": True,
        "quality": "good",
        "humidity": "sensor.bathroom_humidity",
        "water": True,
    }
    return {**payload, **seen, "loads": loads}
