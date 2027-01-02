"""Water, gas and electricity together: what each costs this month, against its budget and last year, what looks wrong
(a leak, an unusual day, a heating that drifts), whether the subscribed power fits, and the hours ahead for the best
time to run an appliance.

Like the engine, everything here reads the History and the Installation; nothing is persisted.
"""

from __future__ import annotations

from datetime import UTC, date, datetime, timedelta
from statistics import mean
from typing import Any

from . import billing, views
from .analytics import planning, tariffs, utilities
from .analytics.clearsky import Plane, clearsky_power
from .billing import Month
from .config import KWH_PER_M3, HubConfig
from .history import METERS, History, Reading, meter_used
from .sources import ConsumerSource, Installation, appliance_kind
from .tank import burnt

KINDS = ("water", "gas")
PROJECTION_DAYS = 14
PROJECTION_MIN_DAYS = 3
SLOTS_AHEAD = 48
HEATING_DAYS = 730
HEATING_POINTS = 90
# An unusual day is looked for in the last three; a supplier's statistics may come later than that.
UNUSUAL_LOOKBACK = 3
SUPPLIER_LOOKBACK = 10
# A month's cost is said when the supplier gives it for this share of the days with a use.
COST_SHARE = 0.9
# The heating is said to drift from this gap with the weather's part taken off.
DRIFT_ALERT = 0.15
BUDGET_ALERT_DAY = 5
POWER_ALERT_SHARE = 0.95
SCARCE = ("red", "sobriety", "ejp")


def _r(value: float | None, digits: int = 2) -> float | None:
    return None if value is None else round(value, digits)


def _iso(day: date) -> str:
    return day.isoformat()


def month_days(today: date) -> int:
    first = today.replace(day=1)
    return ((first + timedelta(days=32)).replace(day=1) - first).days


def has_meter(inst: Installation, kind: str) -> bool:
    return bool(inst.roles.get(METERS[kind]) or inst.meter_statistics.get(kind))


def by_supplier(inst: Installation, kind: str) -> bool:
    """Whether a kind is known only by a supplier's statistics, published days late."""
    return bool(inst.meter_statistics.get(kind)) and not inst.roles.get(METERS[kind])


def supplier_costs(inst: Installation, kind: str) -> bool:
    """Whether the Energy dashboard follows the costs of every meter of a kind the supplier reads."""
    return by_supplier(inst, kind) and len(inst.meter_costs.get(kind, [])) == len(inst.meter_statistics[kind])


def last_reading(history: History, inst: Installation, kind: str) -> str | None:
    """The last day the supplier published; None for a meter read live."""
    return max(history.meter_days.get(kind) or {}, default=None) if by_supplier(inst, kind) else None


SUPPLIER_ALERTS = ("suspected_leak", "high_use", "away_use", "late_reading")


def _said(inst: Installation, reading: Reading | None, kind: str) -> list[dict[str, Any]]:
    """What the integration of each meter of a kind says of it; empty for a meter read live."""
    if reading is None or not by_supplier(inst, kind):
        return []
    return [reading.suppliers.get(s, {}) for s in inst.meter_statistics[kind]]


def _supplier_sum(inst: Installation, reading: Reading | None, kind: str, what: str) -> float | None:
    """A figure added up over the meters; None as soon as one does not give it."""
    values = [s.get(what) for s in _said(inst, reading, kind)]
    return sum(values) if values and None not in values else None


def supplier_index(inst: Installation, reading: Reading | None, kind: str) -> float | None:
    """The index of the only meter of a kind: two indexes do not add up to one."""
    said = _said(inst, reading, kind)
    return said[0].get("index") if len(said) == 1 else None


def supplier_totals(inst: Installation, reading: Reading | None, kind: str) -> dict[str, Any] | None:
    """What the supplier of the only meter counted itself since the first of the month and of the year, beside the sum
    of the days it published; None without its month."""
    said = _said(inst, reading, kind)
    if len(said) != 1 or (month := said[0].get("month")) is None:
        return None
    source = inst.suppliers.get(inst.meter_statistics[kind][0])
    return {
        "name": source.name if source else "",
        "month": _r(month, 3),
        "year": _r(said[0].get("this_year"), 3),
        "cost": _r(said[0].get("month_cost")),
    }


def supplier_year(inst: Installation, reading: Reading | None, kind: str) -> dict[str, Any]:
    """The volume over which a day of the only meter counts as a high use, and the year foreseen: [used, cost]."""
    said = _said(inst, reading, kind)
    foreseen = _supplier_sum(inst, reading, kind, "forecast_year")
    return {
        "limit": _r(said[0].get("high_limit"), 4) if len(said) == 1 else None,
        "year": [_r(foreseen), _r(_supplier_sum(inst, reading, kind, "forecast_year_cost"))]
        if foreseen is not None
        else None,
    }


def _supplier_alerts(
    history: History, inst: Installation, reading: Reading | None, kind: str, today: date
) -> list[dict[str, Any]]:
    """The alerts the supplier's integration raises, with its own thresholds."""
    out = []
    said = _said(inst, reading, kind)
    for statistic_id, values in zip(inst.meter_statistics.get(kind, []), said, strict=False):
        raised = [k for k in SUPPLIER_ALERTS if values.get(k)]
        if "suspected_leak" in raised and "high_use" in raised:
            # The same days, told once.
            raised.remove("high_use")
        for key in raised:
            told = values[key]
            alert = {"kind": key, "severity": "info" if key == "late_reading" else "warning", "energy": kind}
            alert["days"] = told.get("days")
            if key == "late_reading":
                # Its delay entity may be turned off: the last day published tells it too.
                delay, last = values.get("delay"), last_reading(history, inst, kind)
                if delay is not None:
                    alert["days"] = round(delay)
                elif last:
                    alert["days"] = (today - date.fromisoformat(last)).days
            if (limit := told.get("limit")) is not None:
                alert["usual"] = f"{limit:.0f} L"
            if len(said) > 1:
                alert["name"] = inst.meter_names.get(statistic_id, statistic_id)
            out.append(alert)
    return out


def _supplier_cost(
    history: History, inst: Installation, cfg: HubConfig, kind: str, keys: list[str]
) -> tuple[float | None] | None:
    """What the supplier's integration counts for ``keys``, subscription included or not as it chose: (cost,), the
    cost None when it misses too many days. None altogether when it gives no cost or the user gave a price."""
    if kind in cfg.meter_prices or not supplier_costs(inst, kind):
        return None
    costs = history.meter_costs.get(kind, {})
    used = [k for k in keys if meter_used(history, kind, k) is not None]
    if not costs or sum(k in costs for k in used) < COST_SHARE * len(used):
        return (None,)
    return (sum(costs.get(k, 0.0) for k in keys),)


def _projected(values: dict[str, float], month: Month) -> float | None:
    """The whole month from its known days and the mean of the last ones; None while too few are known."""
    past = [
        v for n in range(1, PROJECTION_DAYS + 1) if (v := values.get(_iso(month.today - timedelta(days=n)))) is not None
    ]
    if len(past) < PROJECTION_MIN_DAYS:
        return None
    daily = mean(past)
    keys = month.keys
    # Days of the month without a reading (Home Assistant off, statistics late) cost something too.
    missing = sum(k not in values for k in keys[:-1])
    now = values.get(keys[-1], 0.0)
    return sum(values.get(k, 0.0) for k in keys) + max(daily - now, 0.0) + daily * (month.length - month.day + missing)


def _total(history: History, kind: str, keys: list[str]) -> float | None:
    """The use over ``keys``; None when fewer than nine days out of ten are known (nothing to compare with)."""
    used = [v for k in keys if (v := meter_used(history, kind, k)) is not None]
    return sum(used) if used and len(used) >= 0.9 * len(keys) else None


def month_cost(history: History, inst: Installation, cfg: HubConfig, kind: str, today: date) -> float | None:
    """Cost of the water or gas of this month, without the subscription unless the supplier's cost has it (None: no
    price)."""
    month = billing.month(today, cfg.billing_start_day)
    if billed := _supplier_cost(history, inst, cfg, kind, month.keys):
        return billed[0]
    used = sum(meter_used(history, kind, k) or 0.0 for k in month.keys)
    return cost(history, inst, cfg, kind, month.first, used)


def paid(history: History, inst: Installation, cfg: HubConfig, kind: str, keys: list[str]) -> float | None:
    """What the water or gas of the days ``keys`` of one month cost, with its share of the subscription."""
    if billed := _supplier_cost(history, inst, cfg, kind, keys):
        return billed[0]
    used = sum(meter_used(history, kind, k) or 0.0 for k in keys)
    spent = cost(history, inst, cfg, kind, date.fromisoformat(keys[0]), used)
    return spent + cfg.meter_contracts.get(kind, {}).get("subscription", 0.0) / 12 if spent is not None else None


def cost(
    history: History, inst: Installation, cfg: HubConfig, kind: str, first: date, month_used: float
) -> float | None:
    """What the use of the month starting on ``first`` costs, after the tiers already used since January (a month
    over the new year stays in the tiers of the year it started in)."""
    price = {**inst.meter_prices, **cfg.meter_prices}.get(kind)
    if price is None:
        return None
    tiers = [(t["up_to"], t["price"]) for t in cfg.meter_contracts.get(kind, {}).get("tiers", [])]
    before = 0.0
    if tiers:
        year = date(first.year, 1, 1)
        before = sum(
            meter_used(history, kind, _iso(year + timedelta(days=n))) or 0.0 for n in range((first - year).days)
        )
    return utilities.tiered_cost(before, month_used, price, tiers)


def gas_days(history: History, today: date, factor: float) -> list[tuple[str, float, float]]:
    """The past days whose gas (kWh) and outdoor temperature are both known, over two years."""
    days = []
    for n in range(HEATING_DAYS, 0, -1):
        key = _iso(today - timedelta(days=n))
        used, temp = meter_used(history, "gas", key), (history.days.get(key) or {}).get("temp")
        if used is not None and temp and temp[1]:
            days.append((key, used * factor, temp[0] / temp[1]))
    return days


def gas_factor(cfg: HubConfig, inst: Installation) -> float | None:
    """The kWh of a unit of the gas meter; None for a unit that is neither kWh nor m³."""
    unit = inst.meter_units.get("gas") or "m³"
    if unit == "kWh":
        return 1.0
    return cfg.meter_contracts.get("gas", {}).get("kwh_per_m3", KWH_PER_M3) if unit == "m³" else None


def _heating(history: History, today: date, factor: float) -> tuple[list[tuple[float, float]], dict[str, Any] | None]:
    """The (kWh, °C) of the gas's past days of a year, and what the degree-day model makes of them."""
    first = _iso(today - timedelta(days=365))
    days = [(kwh, temp) for key, kwh, temp in gas_days(history, today, factor) if key >= first]
    model = utilities.heating_model(days)
    if model is None:
        return days, None
    month = days[-30:]
    total = sum(kwh for kwh, _ in month)
    heating = sum(model.slope * utilities.degree_days(t) for _, t in month)
    return days, {
        "base": _r(model.base, 1),
        "per_degree": _r(model.slope),
        "share": _r(min(heating / total, 1.0), 3) if total > 0 else None,
        # The last days as points, the newest last: [°C, kWh].
        "points": [[_r(temp, 1), _r(kwh, 1)] for kwh, temp in days[-HEATING_POINTS:]],
        "recent": utilities.DRIFT_DAYS,
        "from_c": utilities.HEATING_BASE_C,
    }


def _water_hours(history: History, now: datetime) -> list[float | None]:
    """The water of each hour since the day before yesterday, up to this one, which is not over."""
    hours: list[float | None] = []
    for n in (2, 1, 0):
        day = history.days.get(_iso(now.date() - timedelta(days=n))) or {}
        hours += day.get("water24") or [None] * 24
    return hours[: 49 + now.hour]


def _by_meter(history: History, inst: Installation, kind: str, month: list[str]) -> list[dict[str, Any]]:
    """The month of each meter, when the home has several."""
    if by_supplier(inst, kind):
        # Read live before the supplier took over: the days both know are counted from the supplier alone.
        return []
    totals: dict[str, float] = {}
    for key in month:
        for name, used in ((history.days.get(key) or {}).get("by_meter") or {}).get(kind, {}).items():
            totals[name] = totals.get(name, 0.0) + used
    if len(totals) < 2:
        return []
    entities = {name: name or inst.roles.get(METERS[kind]) or "" for name in totals}
    rows = [{"name": inst.meter_names.get(e, e), "used": _r(totals[n], 2)} for n, e in entities.items()]
    return sorted(rows, key=lambda x: -x["used"])


def _leak(hours: list[float | None]) -> dict[str, Any] | None:
    found = utilities.leak(hours[:-1])
    return {"per_hour": _r(found.per_hour, 4), "hours": found.hours} if found else None


def _unusual(history: History, inst: Installation, kind: str, today: date) -> dict[str, Any] | None:
    """The last day read, when it is far above the usual."""
    for n in range(1, (SUPPLIER_LOOKBACK if by_supplier(inst, kind) else UNUSUAL_LOOKBACK) + 1):
        day = today - timedelta(days=n)
        value = meter_used(history, kind, _iso(day))
        if value is None:
            continue
        before = [
            v for i in range(1, 29) if (v := meter_used(history, kind, _iso(day - timedelta(days=i)))) is not None
        ]
        usual = utilities.unusual_day(before, value)
        return {"day": _iso(day), "used": _r(value, 3), "usual": _r(usual, 3)} if usual is not None else None
    return None


def _utility(
    history: History, inst: Installation, cfg: HubConfig, reading: Reading | None, now: datetime, kind: str
) -> dict[str, Any]:
    today = now.date()
    unit = (reading.meters.get(kind) if reading else None) or (None, inst.meter_units.get(kind))
    contract = cfg.meter_contracts.get(kind, {})
    span = billing.month(today, cfg.billing_start_day)
    month = span.keys
    used = sum(meter_used(history, kind, k) or 0.0 for k in month)
    past = [
        v
        for n in range(1, PROJECTION_DAYS + 1)
        if (v := meter_used(history, kind, _iso(today - timedelta(days=n)))) is not None
    ]
    today_used = meter_used(history, kind, _iso(today))
    known = {
        k: v
        for n in range(max(PROJECTION_DAYS, span.day) + 1)
        if (v := meter_used(history, kind, k := _iso(today - timedelta(days=n)))) is not None
    }
    projected = _projected(known, span)
    # The supplier's own forecast, the one its integration shows, as long as it has one for this month: the calendar's.
    calendar = cfg.billing_start_day == 1
    if calendar and (foreseen := _supplier_sum(inst, reading, kind, "forecast")) is not None:
        projected = max(foreseen, used)
    # The days the supplier has not published yet are compared with nothing: only the same days of the other months.
    days = [n for n, k in enumerate(month, 1) if k in known]
    subscription = contract.get("subscription")
    fixed = (subscription or 0.0) / 12
    spent = paid(history, inst, cfg, kind, month)
    if _supplier_cost(history, inst, cfg, kind, month):
        costs = history.meter_costs.get(kind, {})
        projected_eur = _projected({k: costs[k] for k in known if k in costs}, span) if spent is not None else None
        foreseen = _supplier_sum(inst, reading, kind, "forecast_cost") if calendar else None
        if spent is not None and foreseen is not None:
            projected_eur = max(foreseen, spent)
    else:
        projected_eur = cost(history, inst, cfg, kind, span.first, projected) if projected is not None else None
        projected_eur = projected_eur + fixed if projected_eur is not None else None
    budget = cfg.budgets.get(kind)
    out: dict[str, Any] = {
        "kind": kind,
        "unit": unit[1] or "m³",
        "today": _r(today_used, 3),
        "month": _r(used, 2),
        "projected": _r(projected, 2),
        "last_month": _r(_total(history, kind, span.earlier(1, days)), 2),
        "last_year": _r(_total(history, kind, span.earlier(12, days)), 2),
        "eur": _r(spent),
        "projected_eur": _r(projected_eur),
        "subscription": _r(fixed) if subscription else None,
        "budget": budget,
        "over": _r(projected_eur - budget) if budget and projected_eur is not None else None,
        "unusual": _unusual(history, inst, kind, today),
        "by_meter": _by_meter(history, inst, kind, month),
        # The alerts its integration raises, and those it can.
        "supplier": _supplier_alerts(history, inst, reading, kind, today),
        "supplier_rules": [k for k in SUPPLIER_ALERTS if any(k in s for s in _said(inst, reading, kind))],
    }
    if kind == "water":
        hours = _water_hours(history, now)
        out["leak"] = _leak(hours)
        # Only a meter read several times a day says at what time the water was used.
        read = [h for h in hours[-24:] if h is not None]
        out["hours"] = [_r(h, 4) for h in hours[-24:]] if len(read) >= 12 else None
        if cfg.occupants and past and out["unit"] in ("m³", "L"):
            litres = mean(past) * (1000 if out["unit"] == "m³" else 1)
            out["per_person"] = _r(litres / cfg.occupants, 0)
        return out
    factor = 1.0 if out["unit"] == "kWh" else contract.get("kwh_per_m3", KWH_PER_M3)
    if out["unit"] not in ("kWh", "m³"):
        return out
    out["kwh"] = {"month": _r(used * factor, 0), "projected": _r(projected * factor, 0) if projected else None}
    out["kwh_per_m3"] = None if out["unit"] == "kWh" else factor
    out["kwh_assumed"] = out["unit"] == "m³" and "kwh_per_m3" not in contract
    days, out["heating"] = _heating(history, today, factor)
    out["drift"] = _r(utilities.heating_drift(days), 3)
    return out


def _tank(history: History, cfg: HubConfig, today: date) -> dict[str, Any] | None:
    """What the fuel burnt this month cost, whenever it was delivered; None without a tank or its price."""
    price = (cfg.tank or {}).get("price")
    if price is None:
        return None
    span = billing.month(today, cfg.billing_start_day)
    month = burnt(history, cfg, span.first, today)
    past = burnt(history, cfg, today - timedelta(days=PROJECTION_DAYS), today)
    if month is None:
        return None
    projected = None
    if past and past[1] >= PROJECTION_MIN_DAYS:
        projected = (month[0] + past[0] / past[1] * (span.length - span.day)) * price
    budget = cfg.budgets.get("tank")
    return {
        "kind": "tank",
        "used": _r(month[0], 0),
        "eur": _r(month[0] * price),
        "projected_eur": _r(projected),
        "budget": budget,
        "over": _r(projected - budget) if budget and projected is not None else None,
    }


def _power(history: History, cfg: HubConfig, inst: Installation, today: date) -> dict[str, Any] | None:
    """Whether the subscribed power fits the peaks of the last year, and what a lower one would spare a year."""
    contract = views.contract(cfg, inst)
    if contract["kva_assumed"]:
        return None
    first = _iso(today - timedelta(days=365))
    peaks = [
        (int(k[5:7]), d["grid_peak"]) for k, d in sorted(history.days.items()) if k >= first and d.get("grid_peak")
    ]
    advice = utilities.subscribed_power(peaks, contract["kva"])
    if advice is None and inst.grid_statistics:
        return None  # a meter known by its statistics gives no peak: nothing to wait for
    if advice is None:
        return {"verdict": None, "days": len(peaks), "needed": utilities.POWER_MIN_DAYS, "kva": contract["kva"]}
    saving = None
    if advice.verdict == "lower":
        key = contract["contract"]
        now, then = (
            next((o.subscription for o in tariffs.offers(kva, contract=key) if o.key == key), None)
            for kva in (contract["kva"], advice.kva)
        )
        saving = now - then if now and then else None
    return {
        "verdict": advice.verdict,
        "days": len(peaks),
        "kva": contract["kva"],
        "advised": advice.kva,
        "peak": _r(advice.peak),
        "saving": _r(saving, 0),
    }


def build(
    history: History, inst: Installation, cfg: HubConfig, reading: Reading | None, now: datetime, home: dict[str, Any]
) -> dict[str, Any]:
    """The ``utilities`` section of the snapshot. ``home``: what ``home_view.build`` says of the electricity."""
    items = [_utility(history, inst, cfg, reading, now, kind) for kind in KINDS if has_meter(inst, kind)]
    month = home["month"]
    tank = _tank(history, cfg, now.date())
    priced = [*items, *([tank] if tank else [])]
    parts = [(i["eur"], i["projected_eur"]) for i in priced if i["eur"] is not None]
    if month:
        parts.append((month["spent"], month["projected"]))
    total = None
    if len(parts) > 1 or cfg.budgets.get("total"):
        budget = cfg.budgets.get("total")
        # A cost the supplier has not published yet is no saving: nothing to hold against the budget.
        late = any(i["eur"] is None and _supplier_cost(history, inst, cfg, i["kind"], []) for i in items)
        projected = sum(p for _, p in parts) if parts and not late and all(p is not None for _, p in parts) else None
        total = {
            "eur": _r(sum(e for e, _ in parts)),
            "projected_eur": _r(projected),
            "budget": budget,
            "over": _r(projected - budget) if budget and projected is not None else None,
        }
    return {"items": items, "tank": tank, "total": total, "power": _power(history, cfg, inst, now.date())}


# ---- alerts
def alerts(
    home: dict[str, Any], utilities_: dict[str, Any], reading: Reading | None, month_day: int
) -> list[dict[str, Any]]:
    """What is worth a notification: ``home`` is the electricity's part, for a home without solar panels or not;
    ``month_day`` the days of the month begun, as the bill counts them."""
    out: list[dict[str, Any]] = []
    for item in utilities_["items"]:
        kind, unit = item["kind"], item["unit"]
        if found := item.get("leak"):
            litres = found["per_hour"] * 1000 if unit == "m³" else found["per_hour"]
            out.append(
                {
                    "kind": "leak",
                    "severity": "error",
                    "use": f"{litres:.0f} L" if unit in ("m³", "L") else f"{litres:g} {unit}",
                    "hours": found["hours"],
                }
            )
        elif any(a["kind"] in ("suspected_leak", "high_use") for a in item["supplier"]):
            # The supplier's integration already tells it.
            pass
        elif day := item["unusual"]:
            out.append(
                {
                    "kind": f"unusual_{kind}",
                    "severity": "warning",
                    "use": f"{day['used']:g} {unit}",
                    "usual": f"{day['usual']:g} {unit}",
                }
            )
        out += item["supplier"]
        if (item.get("drift") or 0) >= DRIFT_ALERT:
            out.append({"kind": "heating_drift", "severity": "warning", "ratio": item["drift"], "energy": kind})
    # The projection of the first days follows last month's weather more than this one's.
    parts = (utilities_["total"], home["month"], utilities_["tank"], *utilities_["items"])
    budgets = parts if month_day >= BUDGET_ALERT_DAY else []
    over = max((b["over"] for b in budgets if b and b.get("over")), default=0)
    if over > 0:
        out.append({"kind": "budget", "severity": "warning", "eur": _r(over)})
    rise = (home["standby"] or {}).get("rise")
    if rise:
        out.append({"kind": "standby", "severity": "info", "before": rise["before"], "after": rise["after"]})
    color = (home["tariff"]["tomorrow"] or {}).get("color")
    if color in SCARCE:
        out.append({"kind": "scarce_day", "severity": "info", "price": home["tariff"]["tomorrow"]["price"]})
    kw = reading.grid_kw if reading else None
    if kw is not None and not home["kva_assumed"] and kw >= POWER_ALERT_SHARE * home["kva"]:
        out.append({"kind": "power", "severity": "warning", "kw": _r(kw, 1), "kva": home["kva"]})
    return out


# ---- the hours ahead
def planner(
    history: History,
    inst: Installation,
    cfg: HubConfig,
    reading: Reading | None,
    now: datetime,
    colors: dict[str, str],
    planes: list[Plane],
    latitude: float | None,
    longitude: float | None,
) -> dict[str, Any]:
    """The half hours ahead (start, price, solar surplus expected, tense grid) and tomorrow's production."""
    offer = views.contract_offer(cfg, inst)
    ahead = reading.price_ahead if reading else {}
    forecast = reading.forecast_kwh if reading else {}
    today = now.date()
    loads = [
        d["load"] for n in range(1, 8) if (d := history.days.get(_iso(today - timedelta(days=n)))) and d.get("load")
    ]
    load = mean(loads) / SLOTS_AHEAD if loads else 0.0

    def production(day: date) -> dict[datetime, float]:
        total = forecast.get(_iso(day))
        if not total or not planes or latitude is None or longitude is None:
            return {}
        starts = planning.half_hours(datetime(day.year, day.month, day.day, tzinfo=now.tzinfo), SLOTS_AHEAD + 2)
        starts = [s for s in starts if s.date() == day]
        shape = [clearsky_power(s + planning.SLOT / 2, latitude, longitude, planes) for s in starts]
        # By instant: twice the same hour, the night the clocks go back.
        return dict(zip((s.astimezone(UTC) for s in starts), planning.share_out(total, shape), strict=True))

    tomorrow = today + timedelta(days=1)
    made = production(today) | production(tomorrow)
    rows = []
    kinds: list[str] = []
    for start in planning.half_hours(planning.slot_start(now), SLOTS_AHEAD):
        if ahead:
            price = planning.slot_price(ahead, start)
        elif offer:
            price = offer.slot_price(start.date(), start.hour * 60 + start.minute, colors)
        else:
            price = cfg.import_price if cfg.import_price_set else None
        if price is None:
            continue
        levels = (reading.ecowatt.get(_iso(start.date())) or {}).get("hours") if reading else None
        surplus = max(made.get(start.astimezone(UTC), 0.0) - load, 0.0)
        if offer and not ahead:
            minute = start.hour * 60 + start.minute
            color = colors.get(offer.color_day(start.date(), minute).isoformat()) if offer.colored else None
            off = offer.is_offpeak(start.date(), minute, colors)
            kinds.append("cheap" if off else "dear" if color in SCARCE else "normal")
        rows.append([start.isoformat(), _r(price, 4), _r(surplus, 3), bool(levels and (levels[start.hour] or 0) >= 2)])
    pv = forecast.get(_iso(tomorrow))
    spare = sum(max(kwh - load, 0.0) for start, kwh in made.items() if start.astimezone(now.tzinfo).date() == tomorrow)
    return {
        "slots": rows,
        # cheap, normal or dear, for each slot: the contract's periods, else where its price stands among them.
        "levels": kinds or planning.levels([row[1] for row in rows]),
        "source": "prices" if ahead else "contract" if offer else "flat" if rows else None,
        "tomorrow": {"pv_kwh": _r(pv, 1), "surplus_kwh": _r(spare, 1) if made else None} if pv is not None else None,
    }


# How long the machines take and what they use, until their own cycles are known.
USUAL_CYCLES = {"washing": (120, 1.0), "dishwasher": (180, 1.2), "dryer": (90, 1.9)}
# The power a car or a tank draws, for how long their day's energy takes, until their own is known.
USUAL_KW = {"ev_charger": 7.0, "water_heater": 2.0}


def running_kw(records: list[dict[str, Any]], consumer: ConsumerSource) -> float | None:
    """The mean power a consumer runs at, from its power sensor once it ran for an hour; else the one given in YAML."""
    runs = [row for d in records if (row := (d.get("running") or {}).get(consumer.key))] if consumer.power else []
    hours = sum(row[1] for row in runs)
    return sum(row[0] for row in runs) / hours if hours >= 1 else consumer.power_kw


def machines(
    history: History, inst: Installation, today: date, cycles: dict[str, tuple[float, float]]
) -> list[dict[str, Any]]:
    """What can wait: (minutes, kWh) of each, from its own cycles or its last days; the usual washing machine,
    dishwasher and dryer when none of them is measured. ``cycles``: what the tracker learnt, by consumer."""
    out = []
    recent = [d for n in range(1, 31) if (d := history.days.get(_iso(today - timedelta(days=n))))]
    for c in inst.consumers:
        kind = appliance_kind(c.name, c.power) or c.kind
        minutes, kwh = cycles.get(c.key) or USUAL_CYCLES.get(kind, (None, None))
        if kind in USUAL_KW:
            used = [row[0] for d in recent if (row := (d.get("consumers") or {}).get(c.key)) and row[0] > 0.3]
            kwh = mean(used) if used else None
            # Today's runs count too: a heat pump water heater is timed right from its first heating.
            kw = running_kw([*recent, history.days.get(_iso(today)) or {}], c) or USUAL_KW[kind]
            minutes = kwh / kw * 60 if kwh else None
        if minutes and kwh:
            out.append({"kind": kind, "name": c.name, "minutes": max(round(minutes), 30), "kwh": _r(kwh, 1)})
    if not any(m["kind"] in USUAL_CYCLES for m in out):
        out += [{"kind": k, "name": None, "minutes": m, "kwh": kwh} for k, (m, kwh) in USUAL_CYCLES.items()]
    return out


def best_time(
    planned: dict[str, Any], minutes: int, kwh: float, export_price: float, before: datetime | None
) -> dict[str, Any]:
    """The answer of the ``best_time`` action from the snapshot's ``planner``."""
    slots = [planning.Slot(datetime.fromisoformat(s), p, sun, tense) for s, p, sun, tense in planned["slots"]]
    found = [w for w in planning.windows(slots, minutes, kwh, export_price) if before is None or w.end <= before]
    if not found:
        return {"start": None}
    best = found[0]
    now = min(found, key=lambda w: w.start)
    return {
        "start": best.start.isoformat(),
        "end": best.end.isoformat(),
        "cost": _r(best.cost, 3),
        "cost_now": _r(now.cost, 3),
        "saving": _r(now.cost - best.cost, 3),
        "solar_kwh": _r(best.solar_kwh, 2),
        "tense": best.tense,
    }
