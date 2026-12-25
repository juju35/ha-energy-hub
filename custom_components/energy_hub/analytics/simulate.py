"""What panels, a battery or another contract would have changed over the last year.

The recorded draw of each half hour is replayed: the panels of the simulation cover it first, their surplus charges the
battery, which gives it back when the panels no longer suffice, and the rest is sold. The battery follows the usual
self-consumption strategy (greedy dispatch); without any panel it is charged in the cheapest hours of the day instead.

The sun of the place is the clear sky's times a monthly clearness: the one the home's own panels showed when it has
some, else a climatology of temperate Europe (clearness index of the monthly means, 45-50° N) that rises to the south.
Clear and overcast days alternate, or a battery would look better than it is.
"""

from __future__ import annotations

from collections.abc import Mapping, Sequence
from dataclasses import dataclass, field
from datetime import UTC, date, datetime, time, timedelta

from .clearsky import Plane, clearsky_power
from .tariffs import Offer

SLOTS = 48
SLOT_HOURS = 0.5
# Share of the clear-sky production left by the clouds, January to December, at 47° N.
CLEARNESS = (0.42, 0.48, 0.55, 0.60, 0.61, 0.64, 0.66, 0.65, 0.61, 0.52, 0.43, 0.38)
CLEARNESS_LATITUDE = 47.0
CLEARNESS_PER_DEGREE = 0.012
# Three days out of a week or so: a bright one, an ordinary one, a dull one.
SKIES = (1.35, 1.0, 0.65)
BRIGHTEST = 0.98
# Usable share of the battery's capacity, its efficiency one way, and how much of it can move in an hour.
USABLE = 0.9
ONE_WAY = 0.95
C_RATE = 0.5
MIN_DAYS = 30


@dataclass(slots=True)
class Day:
    """A recorded day: kWh drawn from the grid and sent to it, per half hour."""

    when: date
    drawn: Sequence[float]
    sent: Sequence[float] | None = None


@dataclass(slots=True)
class Result:
    eur: float = 0.0
    production: float = 0.0
    load: float = 0.0
    direct: float = 0.0
    battery: float = 0.0
    sold: float = 0.0
    direct_eur: float = 0.0
    battery_eur: float = 0.0
    sold_eur: float = 0.0
    # Per month: [bought, given back by the battery, straight from the roof], kWh
    months: list[list[float]] = field(default_factory=lambda: [[0.0, 0.0, 0.0] for _ in range(12)])


def clearness(latitude: float, own: Mapping[int, float] | None = None) -> list[float]:
    """The monthly share of the clear sky, the seasons turned round south of the equator."""
    gain = (CLEARNESS_LATITUDE - abs(latitude)) * CLEARNESS_PER_DEGREE
    turn = 6 if latitude < 0 else 0
    usual = [min(max(CLEARNESS[(m + turn) % 12] + gain, 0.2), 0.85) for m in range(12)]
    own = own or {}
    return [own.get(m + 1, usual[m]) for m in range(12)]


def shapes(latitude: float, longitude: float, tilt: float, azimuth: float) -> list[list[float]]:
    """The clear-sky kWh of 1 kWp in each half hour UTC of a day, for a day in the middle of each month."""
    plane = [Plane(1.0, tilt, azimuth)]
    out = []
    for month in range(1, 13):
        start = datetime.combine(date(2026, month, 15), time(), UTC)
        out.append(
            [
                clearsky_power(start + timedelta(minutes=30 * i + 15), latitude, longitude, plane) * SLOT_HOURS
                for i in range(SLOTS)
            ]
        )
    return out


def whole_year(days: Sequence[Day], today: date) -> list[Day]:
    """The 365 days before ``today``; a day that was not recorded takes the nearest one in the season."""
    known = {d.when: d for d in days}
    ordered = sorted(known)
    out = []
    for n in range(365, 0, -1):
        when = today - timedelta(days=n)
        day = known.get(when)
        if day is None:

            def far(other: date, when: date = when) -> int:
                gap = abs((other - when).days) % 365
                return min(gap, 365 - gap)

            day = known[min(ordered, key=far)]
        out.append(Day(when, day.drawn, day.sent))
    return out


def _dispatch_cheap(price: Sequence[float], needed: Sequence[float], capacity: float, step: float) -> list[float]:
    """Without panels: the kWh to charge in each half hour of a day, in its cheapest hours, for what the dearer ones
    will need; nothing when the gap does not pay for the losses."""
    low, high = min(price), max(price)
    charge = [0.0] * len(price)
    if high * ONE_WAY * ONE_WAY <= low + 0.01:
        return charge
    wanted = min(sum(n for n, p in zip(needed, price, strict=True) if p > low + 0.01) / ONE_WAY**2, capacity / ONE_WAY)
    for i, p in enumerate(price):
        if p <= low + 0.001 and wanted > 0:
            charge[i] = min(step, wanted)
            wanted -= charge[i]
    return charge


def simulate(
    year: Sequence[Day],
    offer: Offer,
    colors: Mapping[str, str],
    export_price: float,
    *,
    kwp: float = 0.0,
    battery_kwh: float = 0.0,
    shape: Sequence[Sequence[float]] | None = None,
    sky: Sequence[float] | None = None,
    utc_offsets: Sequence[int] | None = None,
) -> Result:
    """A year under ``offer`` with these panels and this battery more. ``utc_offsets``: the half hours local time is
    ahead of UTC, for each day."""
    out = Result(eur=offer.subscription or 0.0)
    capacity = battery_kwh * USABLE
    step = capacity * C_RATE * SLOT_HOURS
    stored = 0.0
    colors = dict(colors)
    for n, day in enumerate(year):
        month = day.when.month - 1
        price = [offer.slot_price(day.when, i * 30, colors) for i in range(SLOTS)]
        sun = [0.0] * SLOTS
        if kwp and shape and sky:
            part = min(sky[month] * SKIES[day.when.toordinal() % len(SKIES)], BRIGHTEST) * kwp
            ahead = utc_offsets[n] if utc_offsets else 0
            sun = [shape[month][(i - ahead) % SLOTS] * part for i in range(SLOTS)]
        cheap = _dispatch_cheap(price, day.drawn, capacity, step) if capacity and not kwp and not day.sent else None
        low = min(price)
        bars = out.months[month]
        for i in range(SLOTS):
            needed, spare = day.drawn[i], (day.sent[i] if day.sent else 0.0)
            made = sun[i]
            direct = min(made, needed)
            left, over = needed - direct, made - direct + spare
            given = bought_for = 0.0
            if capacity:
                if cheap is not None:
                    if cheap[i]:
                        bought_for = min(cheap[i], (capacity - stored) / ONE_WAY)
                        stored += bought_for * ONE_WAY
                    elif price[i] > low + 0.01:
                        given = min(left, stored * ONE_WAY, step)
                        stored -= given / ONE_WAY
                elif over > 0:
                    charge = min(over, step, (capacity - stored) / ONE_WAY)
                    stored += charge * ONE_WAY
                    over -= charge
                else:
                    given = min(left, stored * ONE_WAY, step)
                    stored -= given / ONE_WAY
            bought = left - given + bought_for
            out.production += made
            out.load += needed
            out.direct += direct
            out.battery += given
            out.sold += over
            out.direct_eur += direct * price[i]
            out.battery_eur += given * price[i] - bought_for * price[i]
            out.sold_eur += over * export_price
            out.eur += bought * price[i] - over * export_price
            bars[0] += bought
            bars[1] += given
            bars[2] += direct
    return out
