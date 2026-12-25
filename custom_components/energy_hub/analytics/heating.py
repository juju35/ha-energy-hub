"""What the weather makes the heating use, and how long a tank lasts.

- The use of a day is a base plus a slope times the degrees missing below 18 °C (the degree-day model of
  ``utilities.heating_model``), with the wind and the sun on top: both change what a house loses on a day it is heated
  (the air the wind lets in, the heat the sun brings through the windows). Each one is kept only when the days seen say
  so: the right way round, and twice its standard error away from zero.
- A tank's gauge moves by steps: its use is read over whole weeks, where what it rounds cancels out.
"""

from __future__ import annotations

from collections.abc import Callable, Mapping, Sequence
from dataclasses import dataclass
from datetime import date, timedelta
from math import sqrt
from statistics import mean

from .utilities import HEATING_BASE_C, Heating, degree_days, heating_model

EFFECT_MIN_DAYS = 45
SIGNIFICANT = 2.0
# A rise of the gauge above this share of the tank is a delivery, less is its noise.
REFILL_SHARE = 0.04
WEEK = 7
TANK_WEEKS = 8


@dataclass(frozen=True, slots=True)
class Weather:
    """A day: mean °C, strongest wind (km/h) and share of sun (0 to 1), None when unknown."""

    temp: float
    wind: float | None = None
    sun: float | None = None


@dataclass(frozen=True, slots=True)
class Model:
    """kWh a day: ``base`` whatever the weather, ``slope`` per degree day, and on a day of heating ``wind`` per km/h
    and ``sun`` for a full sun, both counted from the usual day (``mean_wind``, ``mean_sun``)."""

    base: float
    slope: float
    wind: float = 0.0
    sun: float = 0.0
    mean_wind: float = 0.0
    mean_sun: float = 0.0

    def effects(self, w: Weather) -> tuple[float, float]:
        """What the wind and the sun of the day add, kWh."""
        if degree_days(w.temp) <= 0:
            return 0.0, 0.0
        wind = self.wind * (w.wind - self.mean_wind) if w.wind is not None else 0.0
        sun = self.sun * (w.sun - self.mean_sun) if w.sun is not None else 0.0
        return wind, sun

    def expected(self, w: Weather) -> float:
        return max(self.base + self.slope * degree_days(w.temp) + sum(self.effects(w)), 0.0)


def _solve(rows: Sequence[Sequence[float]], ys: Sequence[float]) -> tuple[list[float], list[float]] | None:
    """Least squares: the coefficients and their standard errors (None: the columns are too alike)."""
    n = len(rows[0])
    # The normal equations, with the identity beside them to come out as the inverse.
    m = [[sum(r[i] * r[j] for r in rows) for j in range(n)] + [float(i == j) for j in range(n)] for i in range(n)]
    for i in range(n):
        pivot = max(range(i, n), key=lambda k: abs(m[k][i]))
        if abs(m[pivot][i]) < 1e-9:
            return None
        m[i], m[pivot] = m[pivot], m[i]
        m[i] = [v / m[i][i] for v in m[i]]
        for k in range(n):
            if k != i:
                m[k] = [a - m[k][i] * b for a, b in zip(m[k], m[i], strict=True)]
    inverse = [row[n:] for row in m]
    xy = [sum(r[i] * y for r, y in zip(rows, ys, strict=True)) for i in range(n)]
    found = [sum(a * b for a, b in zip(row, xy, strict=True)) for row in inverse]
    left = sum((y - sum(c * x for c, x in zip(found, r, strict=True))) ** 2 for r, y in zip(rows, ys, strict=True))
    variance = left / max(len(rows) - n, 1)
    return found, [sqrt(max(variance * inverse[i][i], 0.0)) for i in range(n)]


def fit(days: Sequence[tuple[float, Weather]]) -> Model | None:
    """The model of the (kWh, weather) of each day; None while ``heating_model`` has none."""
    simple = heating_model([(kwh, w.temp) for kwh, w in days])
    if simple is None:
        return None
    model = Model(simple.base, simple.slope)
    for names in (("wind", "sun"), ("wind",), ("sun",)):
        known = [(kwh, w) for kwh, w in days if all(getattr(w, name) is not None for name in names)]
        heated = [w for _, w in known if degree_days(w.temp) > 0]
        if len(heated) < EFFECT_MIN_DAYS:
            continue
        usual = [mean(getattr(w, name) for w in heated) for name in names]
        rows = [
            [1.0, degree_days(w.temp)]
            + [(getattr(w, name) - u) * (degree_days(w.temp) > 0) for name, u in zip(names, usual, strict=True)]
            for _, w in known
        ]
        if (solved := _solve(rows, [kwh for kwh, _ in known])) is None:
            continue
        (base, slope, *found), (_, _, *errors) = solved
        signs = [1 if name == "wind" else -1 for name in names]
        clear = all(c * s > SIGNIFICANT * e for c, s, e in zip(found, signs, errors, strict=True))
        if clear and base >= 0 and slope > 0:
            means = {f"mean_{name}": u for name, u in zip(names, usual, strict=True)}
            return Model(base, slope, **dict(zip(names, found, strict=True)), **means)
    return model


@dataclass(frozen=True, slots=True)
class Season:
    """This winter against the last one, each as a gap (0.04: 4 % more)."""

    used: float
    weather: float
    same_weather: float
    days: int


def season(
    model: Model, now: Mapping[date, tuple[float, Weather]], before: Mapping[date, tuple[float, Weather]], least: int
) -> Season | None:
    """Compares the heated days of ``now`` with those a year earlier, when both are known."""
    pairs = []
    for day, seen in now.items():
        try:
            earlier = before.get(day.replace(year=day.year - 1))
        except ValueError:  # 29 February
            continue
        # A day too mild to heat, one year or the other, says nothing of the heating.
        if earlier and min(degree_days(w.temp) for _, w in (seen, earlier)) > 0:
            pairs.append((seen, earlier))
    if len(pairs) < least:
        return None
    used, last = sum(a[0] for a, _ in pairs), sum(b[0] for _, b in pairs)
    expected, expected_last = (sum(model.expected(p[i][1]) for p in pairs) for i in (0, 1))
    if min(used, last, expected, expected_last) <= 0:
        return None
    return Season(
        used / last - 1, expected / expected_last - 1, (used / last) / (expected / expected_last) - 1, len(pairs)
    )


# ---- a tank
def tank_used(levels: Mapping[date, float], first: date, last: date, capacity: float) -> float | None:
    """What was drawn from the evening of ``first`` to that of ``last``, the deliveries left out."""
    if first not in levels or last not in levels:
        return None
    used, before = 0.0, levels[first]
    for n in range(1, (last - first).days + 1):
        level = levels.get(first + timedelta(days=n))
        if level is None:
            continue
        if level - before <= REFILL_SHARE * capacity:
            used += before - level
        before = level
    return max(used, 0.0)


def tank_model(levels: Mapping[date, float], temps: Mapping[date, float], today: date, capacity: float) -> Model | None:
    """Units a day from the weeks before ``today``; with few weeks, all the use is put down to the cold."""
    weeks = []
    for n in range(0, 52):
        last = today - timedelta(days=1 + n * WEEK)
        first = last - timedelta(days=WEEK)
        used = tank_used(levels, first, last, capacity)
        cold = [degree_days(temps[d]) for i in range(WEEK) if (d := last - timedelta(days=i)) in temps]
        if used is not None and len(cold) >= WEEK - 1:
            # The temperature whose degree days are the mean of the week's.
            weeks.append((used / WEEK, HEATING_BASE_C - mean(cold)))
    if len(weeks) < 2:
        return None
    found: Heating | None = heating_model(weeks, TANK_WEEKS)
    if found:
        return Model(found.base, found.slope)
    used, cold = sum(u for u, _ in weeks), sum(degree_days(t) for _, t in weeks)
    return Model(0.0, used / cold) if used > 0 and cold > 0 else None


def runs_out(
    level: float, model: Model, weather: Callable[[date], Weather | None], today: date, reserve: float, days: int = 365
) -> tuple[date | None, date | None]:
    """The day the tank reaches its reserve and the day it is empty, as far as the weather can be told."""
    at_reserve = today if level <= reserve else None
    for n in range(1, days + 1):
        day = today + timedelta(days=n)
        if (w := weather(day)) is None:
            return at_reserve, None
        level -= model.expected(w)
        if at_reserve is None and level <= reserve:
            at_reserve = day
        if level <= 0:
            return at_reserve, day
    return at_reserve, None
