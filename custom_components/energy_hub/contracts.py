"""The electricity contracts of a home, each with what it costs and the instalments paid for it (#186).

A home may buy its electricity on several contracts (its own, one for the loads a grid operator may limit, a meter
apart) and sell its surplus on another. Each has a subscription and an instalment, the same every month whatever is
used: only the year tells whether they are enough. The meters are not read one by one, their kWh come from the
history of the consumers, as in the Meters tab.

Pure functions over the History, the Installation and the configuration; nothing is persisted.
"""

from __future__ import annotations

from collections.abc import Callable
from datetime import date, timedelta
from statistics import mean
from typing import Any, NamedTuple

from . import billing, views
from .config import CONTRACT_KINDS, HubConfig, month_day
from .history import History
from .home_view import PROJECTION_DAYS, PROJECTION_MIN_DAYS, day_eur, grid_known
from .sources import ConsumerSource, Installation

# The rest of the year is told from the same days of the year before when nearly all of them were recorded.
FORECAST_SHARE = 0.9


class Used(NamedTuple):
    kwh: float
    eur: float


def _r(value: float | None, digits: int = 2) -> float | None:
    return None if value is None else round(value, digits)


def consumers_of(inst: Installation, kind: str) -> list[ConsumerSource]:
    """The large consumers billed on that contract."""
    if kind == "after_home":
        return [c for c in inst.consumers if c.solar_after_home]
    if kind == "separate":
        return [c for c in inst.consumers if c.separate_meter]
    return [c for c in inst.consumers if not c.solar_after_home and not c.separate_meter] if kind == "home" else []


def kinds_of(inst: Installation, cfg: HubConfig) -> list[str]:
    """The contracts this home can have, with those already described."""
    found = {
        "home": True,
        "after_home": bool(consumers_of(inst, "after_home")),
        "separate": bool(consumers_of(inst, "separate")),
        "export": bool(inst.roles.get("grid_export_energy") or inst.roles.get("pv_power") or cfg.planes),
    }
    return [kind for kind in CONTRACT_KINDS if found[kind] or kind in cfg.power_contracts]


def _bought(record: dict[str, Any], key: str) -> Used:
    """What a consumer bought that day: its rows are [kWh, kWh not from the grid, EUR]."""
    kwh, solar, eur = [*(record.get("consumers") or {}).get(key, ()), 0.0, 0.0, 0.0][:3]
    return Used(max(kwh - solar, 0.0), eur)


def _reader(history: History, kind: str, inst: Installation, cfg: HubConfig) -> Callable[[date], Used | None]:
    """What a day used on that contract; None when it is not known. A day of the home may be below zero, its meter
    being the grid's less the other contracts': only a month is held at zero, as in the Meters tab."""
    apart = [c.key for c in inst.consumers if c.solar_after_home or c.separate_meter]
    keys = apart if kind == "home" else [c.key for c in consumers_of(inst, kind)]

    def used_on(day: date) -> Used | None:
        record = history.days.get(day.isoformat())
        if record is None or (kind == "home" and not grid_known(inst, record)):
            return None
        if kind == "export":
            return Used(record.get("export", 0.0), views.export_value(record, cfg.export_price))
        if apart and "consumers" not in record:
            # Rebuilt from the statistics of the grid's meter: nothing tells which contract its kWh are of.
            return None
        rows = [_bought(record, key) for key in keys]
        kwh, eur = sum(r.kwh for r in rows), sum(r.eur for r in rows)
        if kind == "home":
            return Used(record.get("import", 0.0) - kwh, (day_eur(record, cfg, True) or 0.0) - eur)
        return Used(kwh, eur)

    return used_on


def _added(days: list[Used]) -> Used:
    return Used(max(sum(u.kwh for u in days), 0.0), max(sum(u.eur for u in days), 0.0))


def _uses(
    records: list[dict[str, Any]],
    kind: str,
    inst: Installation,
    total: Used,
    subscription: float,
    standby_kw: float | None,
) -> list[dict[str, Any]]:
    """Where the money of the contract goes, the dearest first and the rest of the home last."""
    rows = []
    left = total
    for c in consumers_of(inst, kind):
        mine = [_bought(d, c.key) for d in records]
        used = Used(sum(m.kwh for m in mine), sum(m.eur for m in mine))
        left = Used(max(left.kwh - used.kwh, 0.0), max(left.eur - used.eur, 0.0))
        rows.append((c.key, c.name, used.eur))
    if kind == "home" and left.kwh > 0:
        # The standby lasts all day, solar hours included: its share of what was used is its share of what was bought.
        drawn = sum(row[0] for d in records for row in (d.get("consumers") or {}).values())
        used = max(sum(d.get("load", 0.0) for d in records) - drawn, left.kwh)
        asleep = min((standby_kw or 0.0) * sum(d.get("seconds", 0.0) for d in records) / 3600 / used, 1.0)
        rows += [("standby", None, left.eur * asleep), ("rest", None, left.eur * (1 - asleep))]
    rows.append(("subscription", None, subscription))
    rows.sort(key=lambda r: (r[0] == "rest", -r[2]))
    return [{"key": key, "name": name, "eur": _r(eur)} for key, name, eur in rows if eur >= 0.005]


def _year_before(day: date) -> date:
    return day.replace(year=day.year - 1, day=28) if (day.month, day.day) == (2, 29) else day.replace(year=day.year - 1)


def _contract(
    kind: str, history: History, inst: Installation, cfg: HubConfig, standby_kw: float | None, today: date
) -> dict[str, Any]:
    terms = cfg.power_contracts[kind]
    # The home's own is known already when it is on an offer of the grid.
    offer = views.contract_offer(cfg, inst) if kind == "home" else None
    fixed = terms.get("subscription", offer.subscription if offer else None) or 0.0
    fixed /= 12
    instalment = terms.get("instalment")
    sold = kind == "export"
    # The subscription of what is bought adds to its cost; the one of what is sold comes off its value.
    sign = -1 if sold else 1

    used_on = _reader(history, kind, inst, cfg)

    def balance(eur: float, share: float) -> float | None:
        """What comes back (or is still to pay, below zero) once ``share`` months of instalments are paid."""
        return None if instalment is None else sign * (instalment * share - eur)

    year = billing.months_of_year(today, *(month_day(terms.get("year_start")) or cfg.contract_year_start))
    months = []
    records: list[dict[str, Any]] = []
    total, shares, elapsed, missing = Used(0.0, 0.0), 0.0, 0.0, 0
    current: dict[str, Any] = {}
    for start, end in year:
        length = (end - start).days
        begun = [start + timedelta(days=n) for n in range(min(max((today - start).days + 1, 0), length))]
        known = [(day, used) for day in begun if (used := used_on(day)) is not None]
        share = len(known) / length
        spent = _added([used for _, used in known])
        eur = spent.eur + sign * fixed * share
        rows = [history.days[day.isoformat()] for day, _ in known]
        months.append([start.isoformat(), _r(eur) if known else None])
        records += rows
        total = Used(total.kwh + spent.kwh, total.eur + spent.eur)
        shares += share
        elapsed += len(begun) / length
        missing += len(begun) - len(known)
        if start <= today < end:
            past = [
                u.eur for n in range(PROJECTION_DAYS, 0, -1) if (u := used_on(today - timedelta(days=n))) is not None
            ]
            whole = spent.eur + sign * fixed
            expected = None
            if len(past) >= PROJECTION_MIN_DAYS:
                now = used_on(today)
                daily, gone = max(mean(past), 0.0), now.eur if now else 0.0
                waiting = length - len(known) - (now is None)
                expected = whole + max(daily - gone, 0.0) + daily * waiting
            current = {
                "first": start.isoformat(),
                "last": (end - timedelta(days=1)).isoformat(),
                "kwh": _r(spent.kwh),
                "eur": _r(whole),
                "expected": _r(expected),
                "uses": _uses(rows, kind, inst, spent, fixed, standby_kw),
            }
    eur = total.eur + sign * fixed * shares
    end = year[-1][1]
    ahead = [today + timedelta(days=n) for n in range(1, (end - today).days)]
    before = [used.eur for day in ahead if (used := used_on(_year_before(day))) is not None]
    # Nothing known yet: no balance rather than a balance of zero.
    so_far = balance(eur, shares) if shares else None
    at_the_end = None
    if so_far is not None and (not ahead or len(before) >= FORECAST_SHARE * len(ahead)):
        to_come = max(mean(before), 0.0) * len(ahead) if ahead else 0.0
        rest = len(year) - elapsed
        at_the_end = so_far + (balance(to_come + sign * fixed * rest, rest) or 0.0)
    return {
        "kind": kind,
        "instalment": instalment,
        "month": current,
        "year": {
            "first": year[0][0].isoformat(),
            "last": (end - timedelta(days=1)).isoformat(),
            "kwh": _r(total.kwh),
            "eur": _r(eur),
            "paid": None if instalment is None else _r(instalment * shares),
            "balance": _r(so_far),
            "expected": _r(at_the_end),
            # Days begun without a reading of this contract: neither their cost nor their instalments are counted.
            "missing": missing,
            "uses": _uses(records, kind, inst, total, fixed * shares, standby_kw),
        },
        "months": months,
    }


def _sum(values: list[float | None]) -> float | None:
    known = [v for v in values if v is not None]
    return _r(sum(known)) if known and len(known) == len(values) else None


def build(
    history: History, inst: Installation, cfg: HubConfig, known: bool, standby_kw: float | None, today: date
) -> dict[str, Any] | None:
    """The ``contracts`` section of the snapshot; None when none is described, or without a price (what is sold has a
    price of its own)."""
    kinds = [kind for kind in CONTRACT_KINDS if kind in cfg.power_contracts and (known or kind == "export")]
    if not kinds:
        return None
    items = [_contract(kind, history, inst, cfg, standby_kw, today) for kind in kinds]
    # Years that end on different days are settled apart: adding them up would mean nothing.
    together = len({item["year"]["first"] for item in items}) == 1
    paid = [item["year"] for item in items if together and item["instalment"] is not None]
    return {
        "balance": _sum([y["balance"] for y in paid]),
        "expected": _sum([y["expected"] for y in paid]),
        "items": items,
    }
