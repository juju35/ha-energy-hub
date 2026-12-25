"""What the heating's tank gave, in the unit of its fuel, read from the level kept in each day's record."""

from __future__ import annotations

from datetime import date, timedelta

from .analytics.heating import tank_used
from .config import HubConfig
from .history import History

# A gauge silent for a few days still says what was left before.
SILENT_DAYS = 4


def levels(history: History, first: date, last: date) -> dict[date, float]:
    """The level at the end of each day known between ``first`` and ``last``."""
    out = {}
    for n in range((last - first).days + 1):
        day = first + timedelta(days=n)
        if (level := (history.days.get(day.isoformat()) or {}).get("tank")) is not None:
            out[day] = level
    return out


def burnt(history: History, cfg: HubConfig, first: date, last: date) -> tuple[float, int] | None:
    """What was drawn from ``first`` to ``last``, and over how many days it is known; None without two levels."""
    if not cfg.tank:
        return None
    known = levels(history, first - timedelta(days=SILENT_DAYS), last)
    before = [day for day in known if day < first]
    # From the evening before the first day, as far as it is known.
    known = {day: level for day, level in known.items() if day >= (max(before) if before else first)}
    if len(known) < 2:
        return None
    used = tank_used(known, min(known), max(known), cfg.tank["capacity"])
    return (used, (max(known) - max(min(known), first - timedelta(days=1))).days) if used is not None else None
