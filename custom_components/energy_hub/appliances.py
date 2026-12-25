"""Fridges and freezers that start using more: the seal, the ice, or a door left ajar.

They run all year round, so their last fortnight is compared with the weeks before, with the part of the warmth of the
season taken off when they follow it.
"""

from __future__ import annotations

import re
from datetime import date, timedelta
from statistics import mean
from typing import Any

from homeassistant.util import slugify

from .history import History
from .sources import ConsumerSource, Installation

COLD = re.compile(
    r"frigo|refriger|fridge|freezer|congelat|kuhlschrank|gefrier|koelkast|vriezer|frigorif|combi_?frio"
    r"|lodowk|zamraz|kylskap|frys(?:_|$)|koleskab|hladnjak|frizider|hladilnik|chladnic|mraznic"
)
RECENT_DAYS = 14
BEFORE_DAYS = 75
BEFORE_MIN = 30
RECENT_MIN = 10
RISE = 0.15
# Under this many kWh a day more, the rise is not worth a word.
WORTH_KWH = 0.1
FULL_DAY = 72000


def is_cold(c: ConsumerSource) -> bool:
    return bool(COLD.search(slugify(f"{c.name} {(c.power or c.energy or '').partition('.')[2]}")))


def _days(history: History, key: str, today: date, first: int, last: int) -> list[tuple[float, float | None]]:
    out = []
    for n in range(first, last + 1):
        record = history.days.get((today - timedelta(days=n)).isoformat()) or {}
        row = (record.get("consumers") or {}).get(key)
        if row and record.get("seconds", 0) >= FULL_DAY:
            temp = record.get("temp")
            out.append((row[0], temp[0] / temp[1] if temp and temp[1] else None))
    return out


def _per_degree(days: list[tuple[float, float | None]]) -> tuple[float, float]:
    """(kWh a day more per °C outside, mean °C) when the days are known and do follow it, else (0, 0)."""
    known = [(kwh, t) for kwh, t in days if t is not None]
    if len(known) < BEFORE_MIN:
        return 0.0, 0.0
    my, mt = mean(k for k, _ in known), mean(t for _, t in known)
    spread = sum((t - mt) ** 2 for _, t in known)
    if spread < len(known):
        return 0.0, 0.0
    return max(sum((k - my) * (t - mt) for k, t in known) / spread, 0.0), mt


def drifts(history: History, inst: Installation, today: date, eur_kwh: float | None) -> list[dict[str, Any]]:
    """The cold appliances whose last fortnight is well above the weeks before."""
    out = []
    for c in inst.consumers:
        if not is_cold(c):
            continue
        recent = _days(history, c.key, today, 1, RECENT_DAYS)
        before = _days(history, c.key, today, RECENT_DAYS + 1, RECENT_DAYS + BEFORE_DAYS)
        if len(recent) < RECENT_MIN or len(before) < BEFORE_MIN:
            continue
        slope, usual_temp = _per_degree(before)
        temps = [t for _, t in recent if t is not None]
        warmth = slope * (mean(temps) - usual_temp) if temps else 0.0
        expected, now = mean(k for k, _ in before) + warmth, mean(k for k, _ in recent)
        if expected > 0 and now / expected - 1 >= RISE and now - expected >= WORTH_KWH:
            month = (now - expected) * 30
            out.append(
                {
                    "kind": "appliance_drift",
                    "severity": "warning",
                    "name": c.name,
                    "ratio": round(now / expected - 1, 3),
                    "eur": round(month * eur_kwh, 2) if eur_kwh else None,
                }
            )
    return out
