"""Month by month: what each energy used and cost, compared with the year before, and the report of the month that just
ended (what was gained by running appliances off-peak, the standby use, the gas at the same weather).

Pure functions over the History, like ``household``; nothing is persisted.
"""

from __future__ import annotations

from datetime import date, timedelta
from statistics import median
from typing import Any

from . import home_view, household, views
from .analytics import utilities
from .analytics.tariffs import Offer
from .config import HubConfig
from .history import History, meter_used
from .sources import Installation, appliance_kind
from .tank import burnt

ENERGIES = ("electricity", "water", "gas", "tank")
MONTHS_SHOWN = 24
# A month counts as known, and may be compared, with nine days out of ten recorded.
KNOWN_SHARE = 0.9
# What can wait for a lower price: the rest (cooking, light) runs when it is needed.
SHIFTABLE_KINDS = ("ev_charger", "water_heater")
SHIFT_MIN_EUR = 0.05


def _r(value: float | None, digits: int = 2) -> float | None:
    return None if value is None else round(value, digits)


def _first(month: str) -> date:
    return date.fromisoformat(f"{month}-01")


def _days(month: str, today: date) -> list[str]:
    """The days of a month, up to today."""
    day, out = _first(month), []
    while day <= today and day.isoformat()[:7] == month:
        out.append(day.isoformat())
        day += timedelta(days=1)
    return out


def _before(month: str, months: int) -> str:
    first = _first(month)
    index = first.year * 12 + first.month - 1 - months
    return f"{index // 12}-{index % 12 + 1:02d}"


def _month(
    history: History, inst: Installation, cfg: HubConfig, offer: Offer | None, known: bool, month: str, today: date
) -> dict[str, Any] | None:
    """One month: {kind: [used, eur]}, with the subscriptions; None when nothing was recorded. A kind known for too
    few days is left out, or a home starting mid-month would look sober. No total while a priced kind is waited for: it
    would look low, and under the budget."""
    keys = _days(month, today)
    current = month == today.isoformat()[:7]
    enough = 1 if current else KNOWN_SHARE * len(keys)
    out: dict[str, Any] = {}
    waiting = False
    records = [d for k in keys if (d := history.days.get(k)) and (d.get("import") or d.get("load"))]
    records = [d for d in records if home_view.grid_known(inst, d)]
    # A meter known by its statistics publishes late: the month that just ended waits for its last days.
    told = home_view.last_published(history, inst)
    if told and told < keys[-1] and month == _before(today.isoformat()[:7], 1):
        waiting = known
    elif records and len(records) >= enough:
        eur = None
        if known:
            eur = sum(home_view.day_eur(d, cfg, known) or 0.0 for d in records)
            eur += home_view.subscriptions(cfg, offer) or 0.0
        out["electricity"] = [_r(sum(d.get("import", 0.0) for d in records), 1), _r(eur)]
    for kind in household.KINDS:
        if not household.has_meter(inst, kind):
            continue
        used = [v for k in keys if (v := meter_used(history, kind, k)) is not None]
        if not used:
            continue
        # The month that just ended waits for its last days, however many: the supplier publishes them late.
        last = household.last_reading(history, inst, kind)
        eur = household.paid(history, inst, cfg, kind, keys)
        if last and last < keys[-1] and month == _before(today.isoformat()[:7], 1):
            waiting = waiting or eur is not None
            continue
        if len(used) < enough:
            continue
        out[kind] = [_r(sum(used)), _r(eur)]
    fuel = burnt(history, cfg, _first(month), date.fromisoformat(keys[-1]))
    if fuel and fuel[1] >= enough:
        price = cfg.tank.get("price")
        out["tank"] = [_r(fuel[0], 0), _r(fuel[0] * price) if price else None]
    if not out:
        return None
    priced = [eur for _used, eur in out.values() if eur is not None]
    return {"m": month, **out, "eur": _r(sum(priced)) if priced and not waiting else None}


def table(
    history: History, inst: Installation, cfg: HubConfig, offer: Offer | None, known: bool, today: date
) -> list[dict[str, Any]]:
    """The last 24 months, the oldest first; those without a record are left out."""
    current = today.isoformat()[:7]
    months = [_before(current, n) for n in range(MONTHS_SHOWN - 1, -1, -1)]
    return [row for m in months if (row := _month(history, inst, cfg, offer, known, m, today))]


def _peak_price(offer: Offer, day: date, colors: dict[str, str]) -> float:
    """The dearest half hour of a day; on a week-end at one low price there is nothing to gain by waiting."""
    return max(offer.slot_price(day, minute, colors) for minute in range(0, 1440, 30))


def _shifts(
    history: History, inst: Installation, offer: Offer | None, colors: dict[str, str], keys: list[str]
) -> list[dict[str, Any]]:
    """What each appliance that can wait cost less than at the dearest price of its days: the off-peak hours, and the
    sun with solar panels."""
    if offer is None or not offer.has_offpeak:
        return []
    peak = {k: _peak_price(offer, date.fromisoformat(k), colors) for k in keys if k in history.days}
    out = []
    for c in inst.consumers:
        # A price of its own is another contract: nothing was shifted within this one.
        if (
            c.import_price is not None
            or c.price_entity
            or not (c.kind in SHIFTABLE_KINDS or appliance_kind(c.name, c.power))
        ):
            continue
        if appliance_kind(c.name, c.power) == "cooking":
            continue
        rows = [(peak[k], row) for k in peak if (row := (history.days[k].get("consumers") or {}).get(c.key))]
        kwh = sum(row[0] for _, row in rows)
        gained = sum(price * row[0] - row[2] for price, row in rows)
        if gained >= SHIFT_MIN_EUR:
            out.append({"name": c.name, "kwh": _r(kwh, 1), "eur": _r(gained)})
    return sorted(out, key=lambda x: -x["eur"])


def _same_weather(history: History, keys: list[str], earlier: list[str], factor: float, today: date) -> float | None:
    """How the gas of two months compares once the weather's part is taken off (-0.03: 3 % less)."""
    days = household.gas_days(history, today, factor)
    model = utilities.heating_model([(kwh, temp) for _k, kwh, temp in days])
    if model is None:
        return None
    by_day = {k: (kwh, temp) for k, kwh, temp in days}
    found = [[by_day[k] for k in part if k in by_day] for part in (keys, earlier)]
    if any(len(part) < KNOWN_SHARE * len(whole) for part, whole in zip(found, (keys, earlier), strict=True)):
        return None
    used = [sum(kwh for kwh, _ in part) for part in found]
    expected = [sum(model.expected(utilities.degree_days(t)) for _, t in part) for part in found]
    if min(*used, *expected) <= 0:
        return None
    return (used[0] / used[1]) / (expected[0] / expected[1]) - 1


def _standby(history: History, keys: list[str], eur_kwh: float | None) -> dict[str, Any] | None:
    nights = [(k, d["night"]["kw"] * 1000) for k in keys if (d := history.days.get(k)) and d.get("night")]
    if len(nights) < 7:
        return None
    rise = home_view.standby_rise(nights)
    year = None
    if rise and eur_kwh is not None:
        year = (rise[2] - rise[1]) * 8.76 * eur_kwh
    return {
        "w": _r(rise[2] if rise else median(w for _k, w in nights), 0),
        "nights": [[k, _r(w, 0)] for k, w in nights],
        "rise": {"since": nights[rise[0]][0], "w": _r(rise[2] - rise[1], 0), "eur_year": _r(year, 0)} if rise else None,
    }


def report(
    history: History,
    inst: Installation,
    cfg: HubConfig,
    offer: Offer | None,
    colors: dict[str, str],
    months: list[dict[str, Any]],
    today: date,
) -> dict[str, Any] | None:
    """The month that just ended; None when it was not recorded."""
    month = _before(today.isoformat()[:7], 1)
    rows = {row["m"]: row for row in months}
    row, year = rows.get(month), rows.get(_before(month, 12))
    if row is None:
        return None
    keys = _days(month, today)
    # Compared over the same energies only: a gas meter added since is no rise.
    same = [k for k in ENERGIES if year and k in row and k in year and row[k][1] is not None and year[k][1]]
    whole = [k for k in ENERGIES if k in row and row[k][1] is not None]
    kinds = []
    for kind in ENERGIES:
        if kind not in row:
            continue
        used, eur = row[kind]
        before = year[kind][0] if year and kind in year else None
        paid = year[kind][1] if year and kind in year else None
        item = {
            "kind": kind,
            "used": used,
            "eur": eur,
            "change": _r(used / before - 1, 3) if before else None,
            "eur_change": _r(eur / paid - 1, 3) if paid and eur is not None else None,
        }
        if kind == "gas" and before:
            factor = household.gas_factor(cfg, inst)
            earlier = _days(_before(month, 12), today)
            same_weather = _same_weather(history, keys, earlier, factor, today) if factor else None
            item["same_weather"] = _r(same_weather, 3)
        kinds.append(item)
    budget = cfg.budgets.get("total") or (cfg.budget if whole == ["electricity"] else None)
    records = [history.days[k] for k in keys if k in history.days]
    kwh = sum(d.get("import", 0.0) for d in records)
    known = [e for d in records if (e := home_view.day_eur(d, cfg, True)) is not None]
    shifts = _shifts(history, inst, offer, colors, keys)
    return {
        "m": month,
        "eur": row["eur"],
        "budget": budget,
        "over": _r(row["eur"] - budget) if budget and row["eur"] is not None else None,
        "change": _r(sum(row[k][1] for k in same) / sum(year[k][1] for k in same) - 1, 3)
        if same and same == whole and row["eur"] is not None
        else None,
        "kinds": kinds,
        "shifts": shifts,
        "shifted_eur": _r(sum(s["eur"] for s in shifts)) if shifts else None,
        "standby": _standby(history, keys, sum(known) / kwh if kwh > 1 and "electricity" in whole else None),
    }


def build(
    history: History, inst: Installation, cfg: HubConfig, home: dict[str, Any], colors: dict[str, str], today: date
) -> dict[str, Any]:
    """The ``months`` section of the snapshot."""
    offer = views.contract_offer(cfg, inst)
    rows = table(history, inst, cfg, offer, home["tariff"]["known"], today)
    return {"rows": rows, "report": report(history, inst, cfg, offer, colors, rows, today)}
