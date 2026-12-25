"""The ``heating`` section of the snapshot: what each heating used with the weather, the week ahead, this winter against
the last one, and the tank of a home without town gas.

A heating is the gas meter, the tank, or the measured heat pumps and electric radiators together. Nothing is
persisted: everything is read from the History, like the engine does.
"""

from __future__ import annotations

from collections.abc import Sequence
from datetime import date, timedelta
from statistics import quantiles
from typing import Any

from .analytics import heating, utilities
from .analytics.heating import Model, Weather
from .config import TANK_FUELS, HubConfig
from .history import History, meter_used
from .household import DRIFT_ALERT, gas_factor
from .sources import Installation

ELECTRIC_KINDS = ("heat_pump", "heating")
DAYS = 730
LEARN_DAYS = 365
SEASON_DAYS = 14
SEASON_START_MONTH = {True: 10, False: 4}
AHEAD = 7
# Beyond what this many days hold, the weather to come is only guessed from last year's.
UNSEEN_DAYS = 45
ORDER_DAYS = 21


def _r(value: float | None, digits: int = 2) -> float | None:
    return None if value is None else round(value, digits)


def day_weather(record: dict[str, Any] | None) -> Weather | None:
    temp, sun = (record or {}).get("temp"), (record or {}).get("sun")
    if not temp or not temp[1]:
        return None
    return Weather(temp[0] / temp[1], record.get("wind"), sun[0] / sun[1] if sun and sun[1] else None)


def _past(history: History, today: date) -> dict[date, tuple[dict[str, Any], Weather]]:
    out = {}
    for n in range(DAYS, 0, -1):
        day = today - timedelta(days=n)
        record = history.days.get(day.isoformat())
        if record and (weather := day_weather(record)):
            out[day] = (record, weather)
    return out


def _electric(inst: Installation, record: dict[str, Any]) -> tuple[float, float] | None:
    """The (kWh, EUR) of the measured heatings of a day."""
    rows = [
        row for c in inst.consumers if c.kind in ELECTRIC_KINDS and (row := (record.get("consumers") or {}).get(c.key))
    ]
    return (sum(r[0] for r in rows), sum(r[2] for r in rows)) if rows else None


def _effects(model: Model, days: Sequence[Weather]) -> dict[str, float | None]:
    """What a degree less, a day of strong wind and a sunny day change, kWh."""

    def strong(name: str) -> float | None:
        values = [v for w in days if utilities.degree_days(w.temp) > 0 and (v := getattr(w, name)) is not None]
        return quantiles(values, n=10)[-1] if len(values) >= 10 else None

    wind, sun = strong("wind"), strong("sun")
    return {
        "degree": _r(model.slope),
        "wind": _r(model.wind * (wind - model.mean_wind), 1) if model.wind and wind else None,
        "sun": _r(model.sun * (sun - model.mean_sun), 1) if model.sun and sun else None,
    }


def _item(
    kind: str, days: dict[date, tuple[float, Weather]], today: date, eur_kwh: float | None, northern: bool
) -> tuple[dict[str, Any], Model | None]:
    learnt = [seen for day, seen in days.items() if (today - day).days <= LEARN_DAYS]
    model = heating.fit(learnt)
    out: dict[str, Any] = {"kind": kind, "days": len(learnt), "needed": utilities.HEATING_MIN_DAYS}
    if model is None:
        return out | {"known": False}, None
    first = today.replace(month=SEASON_START_MONTH[northern], day=1)
    if first > today:
        first = first.replace(year=first.year - 1)
    now = {d: seen for d, seen in days.items() if d >= first}
    found = heating.season(model, now, days, SEASON_DAYS)
    drift = utilities.heating_drift([(kwh, w.temp) for kwh, w in learnt])
    season = found and {
        "since": first.isoformat(),
        "used": _r(found.used, 3),
        "weather": _r(found.weather, 3),
        "same_weather": _r(found.same_weather, 3),
    }
    return out | {
        "known": True,
        "eur_kwh": _r(eur_kwh, 4),
        "base": _r(model.base, 1),
        "season": season,
        "drift": _r(drift, 3),
        "effects": _effects(model, [w for _, w in learnt]),
    }, model


def _ahead(models: list[tuple[str, Model, float | None]], forecast: dict[date, Weather], today: date) -> list[Any]:
    week = []
    for day in sorted(d for d in forecast if today <= d < today + timedelta(days=AHEAD)):
        w = forecast[day]
        wind = sum(m.effects(w)[0] for _, m, _ in models)
        sun = sum(m.effects(w)[1] for _, m, _ in models)
        kwh = {kind: _r(m.expected(w), 1) for kind, m, _ in models}
        priced = all(price is not None for *_, price in models)
        total = sum(kwh.values())
        week.append(
            {
                "day": day.isoformat(),
                "temp": _r(w.temp, 1),
                "kwh": kwh,
                "eur": _r(sum(m.expected(w) * price for _, m, price in models)) if priced else None,
                # Said when it changes the day by a twentieth at least.
                "why": "wind" if wind > 0.05 * total and wind > -sun else "sun" if -sun > 0.05 * total else None,
            }
        )
    return week


def _tank(
    cfg: HubConfig, past: dict[date, Any], history: History, forecast: dict[date, Weather], today: date
) -> tuple[dict[str, Any], Model | None] | None:
    tank = cfg.tank
    if not tank:
        return None
    unit, heat = TANK_FUELS[tank["fuel"]]
    capacity, heat = tank["capacity"], tank.get("kwh_per_unit", heat)
    reserve = tank.get("reserve", capacity / 10)
    levels = {
        date.fromisoformat(key): d["tank"]
        for key, d in history.days.items()
        if d.get("tank") is not None and (today - date.fromisoformat(key)).days <= LEARN_DAYS + 8
    }
    out: dict[str, Any] = {"fuel": tank["fuel"], "unit": unit, "capacity": capacity, "reserve": reserve, "level": None}
    if not levels:
        return out, None
    level = levels[max(levels)]
    temps = {day: w.temp for day, (_, w) in past.items()}
    model = heating.tank_model(levels, temps, today, capacity)
    month = heating.tank_used(levels, max(today - timedelta(days=30), min(levels)), max(levels), capacity)
    price = tank.get("price")
    out |= {
        "level": _r(level, 0),
        "share": _r(min(level / capacity, 1.0), 3),
        "used_30": _r(month, 0),
        "eur_30": _r(month * price) if month is not None and price else None,
        "learning": model is None,
    }
    if model is None:
        return out, None

    def coming(day: date) -> Weather | None:
        """The forecast, then the same week of last year; without one, a few weeks more at the pace of now."""
        if day in forecast:
            return forecast[day]
        around = [temps[d] for n in range(-3, 4) if (d := day - timedelta(days=365 + n)) in temps]
        if around:
            return Weather(sum(around) / len(around))
        recent = [temps[d] for n in range(1, 15) if (d := today - timedelta(days=n)) in temps]
        return Weather(sum(recent) / len(recent)) if recent and (day - today).days <= UNSEEN_DAYS else None

    order, empty = heating.runs_out(level, model, coming, today, reserve)
    out |= {"order_before": order and order.isoformat(), "empty_on": empty and empty.isoformat()}
    per_kwh = Model(model.base * heat, model.slope * heat)
    return out, per_kwh


def build(
    history: History,
    inst: Installation,
    cfg: HubConfig,
    today: date,
    forecast: dict[date, Weather],
    northern: bool = True,
) -> dict[str, Any] | None:
    """None when nothing says what the heating uses."""
    past = _past(history, today)
    items: list[dict[str, Any]] = []
    models: list[tuple[str, Model, float | None]] = []
    factor = gas_factor(cfg, inst)
    gas = {
        day: (used * factor, w)
        for day, (record, w) in past.items()
        if factor and (used := meter_used(history, "gas", day.isoformat())) is not None
    }
    electric = {day: (found[0], w) for day, (record, w) in past.items() if (found := _electric(inst, record))}
    month = [found for n in range(1, 31) if (found := _electric(inst, _day(history, today, n)))]
    drawn = sum(kwh for kwh, _ in month)
    gas_price = {**inst.meter_prices, **cfg.meter_prices}.get("gas")
    prices = {
        "gas": gas_price / factor if gas_price and factor else None,
        "electricity": sum(eur for _, eur in month) / drawn if drawn > 0 else None,
    }
    measured = {
        "gas": bool(inst.roles.get("gas_meter") or inst.meter_statistics.get("gas")),
        "electricity": any(c.kind in ELECTRIC_KINDS for c in inst.consumers),
    }
    for kind, days in (("gas", gas), ("electricity", electric)):
        if not measured[kind]:
            continue
        item, model = _item(kind, days, today, prices[kind], northern)
        items.append(item)
        if model:
            models.append((kind, model, prices[kind]))
    tank = None
    if found := _tank(cfg, past, history, forecast, today):
        tank, model = found
        if model:
            price = cfg.tank.get("price")
            heat = cfg.tank.get("kwh_per_unit", TANK_FUELS[cfg.tank["fuel"]][1])
            models.append(("tank", model, price / heat if price else None))
    if not items and tank is None:
        return None
    week = _ahead(models, forecast, today) if models else []
    return {
        "items": items,
        "tank": tank,
        "week": week,
        "week_kwh": _r(sum(sum(d["kwh"].values()) for d in week), 0) if week else None,
        "week_eur": _r(sum(d["eur"] for d in week)) if week and all(d["eur"] is not None for d in week) else None,
        # Why there is no week ahead: no weather entity with a daily forecast, or still learning.
        "forecast": bool(forecast),
    }


def _day(history: History, today: date, n: int) -> dict[str, Any]:
    return history.days.get((today - timedelta(days=n)).isoformat()) or {}


def alerts(section: dict[str, Any] | None, today: date) -> list[dict[str, Any]]:
    """An electric heating that drifts (the gas has its own alert), and a tank to fill."""
    if section is None:
        return []
    out = [
        {"kind": "heating_drift", "severity": "warning", "ratio": i["drift"], "energy": i["kind"]}
        for i in section["items"]
        if i["kind"] == "electricity" and (i.get("drift") or 0) >= DRIFT_ALERT
    ]
    order = (section["tank"] or {}).get("order_before")
    if order and (date.fromisoformat(order) - today).days <= ORDER_DAYS:
        out.append({"kind": "tank", "severity": "warning", "day": order})
    return out
