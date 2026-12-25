"""Water, gas and subscribed power: leaks, weather-corrected heating and price tiers.

- A leak is a use that never stops: the minimum night flow method of the water utilities, stretched to a whole day so
  that a night shower or an irrigation cycle is not taken for one.
- Heating follows the degree-day model of PRISM (Fels, "PRISM: An Introduction", Energy and Buildings, 1986): the use
  of a day is a base (hot water, cooking) plus a slope times the degrees missing below a reference temperature.
"""

from __future__ import annotations

from collections.abc import Sequence
from dataclasses import dataclass
from statistics import mean, median

LEAK_HOURS = 24
UNUSUAL_MIN_DAYS = 14
UNUSUAL_RATIO = 2.5
HEATING_BASE_C = 18.0
HEATING_MIN_DAYS = 30
HEATING_MIN_R2 = 0.4
DRIFT_DAYS = 14
# Milder than this on average (degree days), the hot water hides what the heating does.
DRIFT_MIN_COLD = 4.0
# The subscribed powers sold, in kVA.
POWER_STEPS = (3, 6, 9, 12, 15, 18, 24, 30, 36)
POWER_MIN_DAYS = 60
POWER_MIN_WINTER_DAYS = 20
POWER_MARGIN = 1.1


@dataclass(frozen=True, slots=True)
class Leak:
    """The least drawn in an hour, and for how many hours in a row something was."""

    per_hour: float
    hours: int


def leak(hours: Sequence[float | None]) -> Leak | None:
    """A use in every closed hour of the last ``LEAK_HOURS``; an hour without a reading (None) breaks the series, so a
    meter read once a day never raises it."""
    run: list[float] = []
    for used in reversed(hours):
        if not used or used <= 0:
            break
        run.append(used)
    return Leak(min(run), len(run)) if len(run) >= LEAK_HOURS else None


def unusual_day(before: Sequence[float], value: float) -> float | None:
    """The usual use of a day (median of ``before``) when ``value`` is far above it, else None."""
    if len(before) < UNUSUAL_MIN_DAYS:
        return None
    usual = median(before)
    # A home that uses nothing most days (a second home) has no usual use to compare with.
    if usual <= 0 or value < UNUSUAL_RATIO * usual or value <= max(before):
        return None
    return usual


@dataclass(frozen=True, slots=True)
class Heating:
    """kWh a day whatever the weather, kWh per degree day, and the share of the variance explained."""

    base: float
    slope: float
    r2: float

    def expected(self, degree_days: float) -> float:
        return self.base + self.slope * degree_days


def degree_days(temperature: float) -> float:
    return max(HEATING_BASE_C - temperature, 0.0)


def heating_model(days: Sequence[tuple[float, float]], least: int = HEATING_MIN_DAYS) -> Heating | None:
    """Least squares of the (kWh, mean outdoor °C) of each day. None while the days are too few or too alike, or when
    the use does not follow the weather."""
    if len(days) < least:
        return None
    xs = [degree_days(t) for _, t in days]
    ys = [kwh for kwh, _ in days]
    mx, my = mean(xs), mean(ys)
    sxx = sum((x - mx) ** 2 for x in xs)
    syy = sum((y - my) ** 2 for y in ys)
    # Less than 1.5 °C of spread says nothing of the weather's part.
    if sxx < 1.5**2 * len(xs) or syy <= 0:
        return None
    sxy = sum((x - mx) * (y - my) for x, y in zip(xs, ys, strict=True))
    slope = sxy / sxx
    base = my - slope * mx
    r2 = sxy**2 / (sxx * syy)
    if slope <= 0 or r2 < HEATING_MIN_R2:
        return None
    if base < 0:
        # No use without heating: the line goes through zero.
        base, slope = 0.0, sum(x * y for x, y in zip(xs, ys, strict=True)) / sum(x * x for x in xs)
    return Heating(base, slope, r2)


def heating_drift(days: Sequence[tuple[float, float]]) -> float | None:
    """How far the last ``DRIFT_DAYS`` are from what the days before foretell at the same weather (0.15: 15 % more)."""
    model = heating_model(days[:-DRIFT_DAYS])
    if model is None:
        return None
    recent = days[-DRIFT_DAYS:]
    if mean(degree_days(t) for _, t in recent) < DRIFT_MIN_COLD:
        return None
    expected = sum(model.expected(degree_days(t)) for _, t in recent)
    return sum(kwh for kwh, _ in recent) / expected - 1 if expected > 0 else None


def tiered_cost(before: float, used: float, price: float, tiers: Sequence[tuple[float, float]] = ()) -> float:
    """Cost of ``used`` units after the ``before`` already drawn this year. ``tiers``: (up to, price) in ascending
    order, ``price`` applies above the last one."""
    cost, start, end = 0.0, before, before + used
    for up_to, tier_price in tiers:
        part = min(end, up_to) - start
        if part > 0:
            cost += part * tier_price
            start += part
    return cost + max(end - start, 0.0) * price


@dataclass(frozen=True, slots=True)
class PowerAdvice:
    """``verdict``: "lower" (``kva`` would be enough), "tight" (the peaks reach the subscription) or "right"."""

    verdict: str
    kva: int
    peak: float


def subscribed_power(peaks: Sequence[tuple[int, float]], kva: int) -> PowerAdvice | None:
    """What the daily peaks (month, kVA) of the last year say of a subscription of ``kva``. A lower one is advised
    only once a winter was seen, when the peaks are the highest."""
    if len(peaks) < POWER_MIN_DAYS:
        return None
    peak = max(p for _, p in peaks)
    if peak >= kva * 0.95:
        return PowerAdvice("tight", next((s for s in POWER_STEPS if s > kva), kva), peak)
    enough = next((s for s in POWER_STEPS if s >= peak * POWER_MARGIN), kva)
    winter = sum(1 for month, _ in peaks if month in (12, 1, 2))
    if enough < kva and winter >= POWER_MIN_WINTER_DAYS:
        return PowerAdvice("lower", enough, peak)
    return PowerAdvice("right", kva, peak)
