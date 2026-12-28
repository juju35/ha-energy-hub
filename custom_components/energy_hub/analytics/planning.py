"""When to run an appliance: the cheapest window of the hours ahead.

Each half hour has a price, the solar surplus expected and whether the grid is tense (EcoWatt). An appliance first uses
the surplus, which costs what selling it would have brought, then the grid. A window over tense hours is chosen only
when there is no other.
"""

from __future__ import annotations

from collections.abc import Iterable, Mapping, Sequence
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from typing import Any

SLOT_MINUTES = 30
SLOT = timedelta(minutes=SLOT_MINUTES)
# The attributes where the integrations of hourly prices list them, and the keys of an entry.
PRICE_LISTS = ("raw_today", "raw_tomorrow", "prices", "prices_today", "prices_tomorrow", "forecast", "data")
START_KEYS = ("start", "start_time", "start_at", "hour", "datetime", "from", "time", "startsAt")
VALUE_KEYS = ("value", "price", "total", "electricity_price", "price_per_kwh", "price_ct_per_kwh")


@dataclass(frozen=True, slots=True)
class Slot:
    start: datetime
    price: float
    surplus_kwh: float = 0.0
    tense: bool = False


@dataclass(frozen=True, slots=True)
class Window:
    start: datetime
    end: datetime
    cost: float
    solar_kwh: float
    tense: bool


def slot_start(when: datetime) -> datetime:
    """The next half hour, or this one when it just started."""
    floor = when.replace(minute=when.minute // SLOT_MINUTES * SLOT_MINUTES, second=0, microsecond=0)
    if when - floor < timedelta(minutes=1):
        return floor
    return (floor.astimezone(UTC) + SLOT).astimezone(when.tzinfo)


def half_hours(first: datetime, count: int) -> list[datetime]:
    """``count`` half hours from ``first``, real ones: none is skipped or invented when the clocks change."""
    start = first.astimezone(UTC)
    return [(start + SLOT * i).astimezone(first.tzinfo) for i in range(count)]


def windows(slots: Sequence[Slot], minutes: int, kwh: float, export_price: float = 0.0) -> list[Window]:
    """Every window of ``minutes`` in the consecutive ``slots``, ``kwh`` being spread evenly, cheapest first."""
    n = max(-(-minutes // SLOT_MINUTES), 1)
    each = kwh / n
    out = []
    for i in range(len(slots) - n + 1):
        part = slots[i : i + n]
        if part[-1].start.astimezone(UTC) - part[0].start.astimezone(UTC) != SLOT * (n - 1):
            continue  # an hour without a price in between
        solar = [min(each, max(s.surplus_kwh, 0.0)) for s in part]
        cost = sum((each - sun) * s.price + sun * export_price for s, sun in zip(part, solar, strict=True))
        start = part[0].start
        end = (start.astimezone(UTC) + timedelta(minutes=minutes)).astimezone(start.tzinfo)
        out.append(Window(start, end, round(cost, 6), sum(solar), any(s.tense for s in part)))
    # At the same cost the earliest wins.
    return sorted(out, key=lambda w: (w.tense, w.cost, w.start))


def _entry(row: Any) -> tuple[datetime, float, bool] | None:
    if not isinstance(row, Mapping):
        return None
    start = next((row[k] for k in START_KEYS if row.get(k) is not None), None)
    value_key = next((k for k in VALUE_KEYS if row.get(k) is not None), None)
    value = row[value_key] if value_key else None
    if isinstance(start, str):
        try:
            start = datetime.fromisoformat(start)
        except ValueError:
            return None
    if not isinstance(start, datetime) or start.tzinfo is None:
        return None
    try:
        return start, float(value), value_key == "price_ct_per_kwh"
    except (TypeError, ValueError):
        return None


def unit_factor(unit: str | None) -> float:
    """What a price in this unit is multiplied by to be in the currency per kWh (cents, per MWh)."""
    head, _, per = (unit or "").strip().lower().partition("/")
    factor = 0.01 if head.strip() in ("ct", "cent", "cents", "c", "c€", "¢", "p", "øre", "öre") else 1.0
    return factor / 1000 if per.strip() == "mwh" else factor


def price_series(attributes: Mapping[str, Any], unit: str | None = None) -> dict[datetime, float]:
    """The prices ahead an entity lists in its attributes, by start, per kWh (converted from cents or MWh)."""
    factor = unit_factor(unit)
    rows: list[Any] = []
    for name in PRICE_LISTS:
        if isinstance(found := attributes.get(name), list | tuple):
            rows += found
    out: dict[datetime, float] = {}
    for item in filter(None, map(_entry, rows)):
        start, value, is_cents = item
        row_factor = 0.01 if is_cents and factor == 1.0 else factor
        out[start] = value * row_factor
    return out


def price_at(series: Mapping[datetime, float], when: datetime) -> float | None:
    """The price in force at ``when``: each entry lasts until the next one, an hour at most."""
    when_utc = when.astimezone(UTC)
    known = [
        start for start in series if start.astimezone(UTC) <= when_utc < start.astimezone(UTC) + timedelta(hours=1)
    ]
    return series[max(known)] if known else None


def slot_price(series: Mapping[datetime, float], start: datetime) -> float | None:
    """The price of a half hour: the mean of its quarters when the prices change that often."""
    inside = [price for at, price in series.items() if start < at < start + SLOT]
    first = price_at(series, start)
    known = [first, *inside] if first is not None else inside
    return sum(known) / len(known) if known else None


def levels(prices: Sequence[float]) -> list[str]:
    """cheap, normal or dear: the bottom and top quarters of what the hours ahead go through. All normal when they
    hardly change."""
    if not prices:
        return []
    low, high = min(prices), max(prices)
    if high - low < 0.05 * max(abs(high), 0.01):
        return ["normal"] * len(prices)
    quarter = (high - low) / 4
    return ["cheap" if p <= low + quarter else "dear" if p >= high - quarter else "normal" for p in prices]


def share_out(total: float, shape: Iterable[float]) -> list[float]:
    """``total`` shared in proportion of ``shape`` (the day's production along its clear-sky curve)."""
    weights = list(shape)
    whole = sum(weights)
    return [total * w / whole for w in weights] if whole > 0 else [0.0] * len(weights)
