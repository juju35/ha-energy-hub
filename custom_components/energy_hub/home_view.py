"""The view of a home without solar panels: what the electricity costs now, today and this month, when it is cheap,
what draws it, the standby use, and the meters (electricity, water, gas).

Pure functions over the History, the Installation and the latest reading, like ``views``; nothing is persisted.
Every figure in money is None when no tariff is known (no contract, no price entity, no price in YAML): the panel then
shows kWh only.
"""

from __future__ import annotations

from datetime import date, datetime, timedelta
from functools import partial
from statistics import mean, median
from typing import Any

from . import billing, household, views
from .analytics.tariffs import Offer
from .config import HubConfig
from .history import METERS, History, Reading, meter_used
from .sources import Installation, has_solar

# Days the projection of the month averages, and the days it needs.
PROJECTION_DAYS = 14
PROJECTION_MIN_DAYS = 3
# A month, in days, for a cost per month.
MONTH_DAYS = 30.4
# The standby is higher since a night: at least that many nights on each side, that many W and that share more.
STANDBY_NIGHTS_AFTER = 3
STANDBY_NIGHTS_BEFORE = 7
STANDBY_RISE_W = 15
STANDBY_RISE_SHARE = 0.12
# Off-peak hours are worth waiting for within this delay, from this price gap (per kWh).
WAIT_HOURS = 12
WAIT_GAP = 0.01
SLOTS = 48


def _r(value: float | None, digits: int = 2) -> float | None:
    return None if value is None else round(value, digits)


def is_home_view(cfg: HubConfig, inst: Installation) -> bool:
    """Whether the panel shows the view without solar: chosen in YAML (``view:``), else when a grid or home reading
    was found and no solar source."""
    if cfg.view != "auto":
        return cfg.view == "home"
    metered = any(inst.roles.get(r) for r in ("grid_power", "grid_import_energy", "load_power"))
    return (metered or bool(inst.grid_statistics)) and not has_solar(cfg, inst)


def grid_known(inst: Installation, record: dict[str, Any]) -> bool:
    """Whether what the grid gave that day is known: always with a live meter; with one known by its statistics, once
    they are published (a day not published yet is not a day without use), or when a live meter was read then."""
    return not inst.grid_statistics or bool(record.get("published")) or "grid_peak" in record


# ---- tariff
# The day kind that costs the most, 22 a year between 1 November and 31 March.
SCARCE_DAY = {"tempo": "red", "ejp": "ejp"}


def day_colors(history: History, reading: Reading | None, now: datetime) -> dict[str, str]:
    """The kind of each day (Tempo colour, EJP or Zen Flex day) recorded, with today's and tomorrow's when announced."""
    colors = {k: d["color"] for k, d in history.days.items() if d.get("color")}
    # Announced the day before, for the hours before today's own entity is read.
    announced = (history.days.get((now.date() - timedelta(days=1)).isoformat()) or {}).get("color_next")
    if announced and announced[0] == now.date().isoformat():
        colors.setdefault(*announced)
    if reading and reading.day_color:
        colors[now.date().isoformat()] = reading.day_color
    if reading and reading.next_color:
        day, color = reading.next_color
        colors.setdefault(day, color)
    return colors


def _bands(offer: Offer, day: date, colors: dict[str, str]) -> list[dict[str, Any]]:
    """The day's tariff periods: [start, end) in minutes, price, off-peak or not, colour of the Tempo day."""
    out: list[dict[str, Any]] = []
    for i in range(SLOTS):
        minute = i * 30
        band = {
            "price": round(offer.slot_price(day, minute, colors), 4),
            "off": offer.is_offpeak(day, minute, colors),
            "color": colors.get(offer.color_day(day, minute).isoformat()) if offer.colored else None,
        }
        if out and all(out[-1][k] == band[k] for k in band):
            out[-1]["end"] = minute + 30
        else:
            out.append({"start": minute, "end": minute + 30, **band})
    return out


def _tariff(
    offer: Offer | None, colors: dict[str, str], reading: Reading | None, cfg: HubConfig, now: datetime, priced: bool
) -> dict[str, Any]:
    today = now.date()
    tomorrow = today + timedelta(days=1)
    price = reading.import_price if reading else None
    # A price entity that does not answer for a while leaves the price unknown, not the tariff.
    known = offer is not None or cfg.import_price_set or priced
    if reading and priced and not reading.priced and offer is None and not cfg.import_price_set:
        price = None
    out: dict[str, Any] = {
        "known": known,
        "price": _r(price, 4) if known else None,
        "off": None,
        "color": None,
        "bands": [],
        "next": None,
        "next_off": None,
        "tomorrow": None,
        "red_left": None,
    }
    if offer is None:
        return out
    bands = _bands(offer, today, colors)
    minute = now.hour * 60 + now.minute
    current = next(b for b in bands if b["start"] <= minute < b["end"])
    ahead = [
        *({**b, "at": b["start"]} for b in bands if b["start"] > minute),
        *({**b, "at": b["start"] + 1440} for b in _bands(offer, tomorrow, colors)),
    ]
    midnight = now.replace(hour=0, minute=0, second=0, microsecond=0)

    def coming(band: dict[str, Any] | None) -> dict[str, Any] | None:
        if band is None:
            return None
        at = datetime.fromtimestamp(midnight.timestamp() + band["at"] * 60, now.tzinfo)
        return {
            "at": at.isoformat(),
            "price": band["price"],
            "off": band["off"],
            "minutes": round((at.timestamp() - now.timestamp()) / 60),
        }

    out.update(
        {
            "off": current["off"],
            "color": current["color"],
            "bands": bands,
            "next": coming(next((b for b in ahead if b["off"] != current["off"]), None)),
            "next_off": coming(next((b for b in ahead if b["off"]), None)) if current["off"] is False else None,
        }
    )
    if offer.colored:
        color = colors.get(tomorrow.isoformat())
        noon = offer.slot_price(tomorrow, 9 * 60, colors) if color else None
        out["tomorrow"] = {"color": color, "price": _r(noon, 4)}
        if offer.kind in SCARCE_DAY:
            # The 22 red (or EJP) days fall between 1 November and 31 March.
            start = date(today.year if today.month >= 9 else today.year - 1, 11, 1)
            season = [
                k
                for k, c in colors.items()
                if c == SCARCE_DAY[offer.kind] and start.isoformat() <= k <= today.isoformat()
            ]
            covered = any(k <= start.isoformat() for k in colors)
            out["red_left"] = max(22 - len(season), 0) if covered else None
    return out


# ---- day by day
def _off_kwh(history: History, key: str, offer: Offer | None) -> float | None:
    """The kWh drawn off-peak that day (None: no half-hour detail, an offer without off-peak hours, or a day whose
    kind is needed and unknown)."""
    slots = history.days[key].get("imp48")
    if offer is None or not slots or not offer.has_offpeak:
        return None
    day = date.fromisoformat(key)
    colors = {
        k: d["color"]
        for k in (key, (day - timedelta(days=1)).isoformat())
        if (d := history.days.get(k) or {}).get("color")
    }
    total = 0.0
    for i, kwh in enumerate(slots):
        if not kwh:
            continue
        off = offer.is_offpeak(day, i * 30, colors)
        if off is None:
            return None  # an EJP day or not: not recorded
        total += kwh if off else 0.0
    return total


def _cached_off_kwh(history: History, key: str, offer: Offer | None, today: date) -> float | None:
    """The same, computed once for a past day (12 months of half hours are too many for every refresh)."""
    if key >= today.isoformat():
        return _off_kwh(history, key, offer)
    stamp = (offer.key, offer.offpeak) if offer else None
    cache = history.cache.setdefault("home_off", {})
    if cache.get("stamp") != stamp:
        cache.clear()
        cache["stamp"] = stamp
    total = round(sum(history.days[key].get("imp48") or ()), 3)
    if key not in cache or cache[key][0] != total:
        cache[key] = (total, _off_kwh(history, key, offer))
    return cache[key][1]


def day_eur(d: dict[str, Any], cfg: HubConfig, known: bool) -> float | None:
    if not known:
        return None
    return d["import_eur"] if "import_eur" in d else d.get("import", 0.0) * cfg.import_price


def _hours(slots: list[float] | None) -> list[float | None]:
    if not slots:
        return [None] * 24
    return [round(slots[2 * h] + slots[2 * h + 1], 3) for h in range(24)]


def _today_hours(rec: dict[str, Any], now: datetime) -> list[float | None]:
    return [v if h <= now.hour else None for h, v in enumerate(_hours(rec.get("imp48")))]


def _periods(
    history: History, inst: Installation, cfg: HubConfig, offer: Offer | None, known: bool, today: date
) -> dict[str, Any]:
    """Daily rows (7 and 30 days) and monthly rows (12 months): kWh drawn, off-peak part, energy cost, and in a
    month the kWh of the days whose off-peak part is not known (rebuilt from daily totals, or an EJP day or not)."""
    keys = [k for k in sorted(history.days) if k <= today.isoformat()]
    rows = []
    for k in keys:
        d = history.days[k]
        if not grid_known(inst, d):
            rows.append((k, None, None, None))
            continue
        rows.append((k, d.get("import", 0.0), _cached_off_kwh(history, k, offer, today), day_eur(d, cfg, known)))
    months: dict[str, list[Any]] = {}
    for k, kwh, off, eur in rows:
        if kwh is None:
            continue
        m = months.setdefault(k[:7], [0.0, None, None, 0.0])
        m[0] += kwh
        if off is not None:
            m[1] = (m[1] or 0.0) + off
        else:
            m[3] += kwh
        if eur is not None:
            m[2] = (m[2] or 0.0) + eur
    daily = [{"d": k, "kwh": _r(kwh), "off": _r(off), "eur": _r(eur)} for k, kwh, off, eur in rows[-30:]]
    return {
        "7d": daily[-7:],
        "30d": daily,
        "12m": [
            {
                "d": k,
                "kwh": _r(v[0], 1),
                "off": _r(v[1], 1),
                "eur": _r(v[2]),
                # Without any day known, "off" is None: the whole month is unknown.
                **({"unknown": _r(v[3], 1)} if v[1] is not None and v[3] >= 0.05 else {}),
            }
            for k, v in sorted(months.items())[-12:]
        ],
    }


# ---- standby
def standby_rise(nights: list[tuple[str, float]]) -> tuple[int, float, float] | None:
    """The night the standby went up and stayed up: (index, W before, W since), or None."""
    best = None
    for i in range(STANDBY_NIGHTS_BEFORE, len(nights) - STANDBY_NIGHTS_AFTER + 1):
        before = median(w for _k, w in nights[:i])
        after = median(w for _k, w in nights[i:])
        gap = after - before
        # The rise starts with that very night: a night still low belongs to the time before.
        if gap < max(STANDBY_RISE_W, STANDBY_RISE_SHARE * before) or nights[i][1] < before + gap / 2:
            continue
        # The split that leaves the least spread on both sides is the night it changed.
        spread = sum(abs(w - before) for _k, w in nights[:i]) + sum(abs(w - after) for _k, w in nights[i:])
        if best is None or spread < best[0]:
            best = (spread, i, before, after)
    return best[1:] if best else None


def _standby(history: History, inst: Installation, today: date, avg_price: float | None) -> dict[str, Any] | None:
    """The lowest power of the last nights (1:00-5:00), what was measured of it, its cost and its trend."""
    keys = [k for k in sorted(history.days)[-31:] if k <= today.isoformat() and history.days[k].get("night")][-30:]
    if not keys or (today - date.fromisoformat(keys[-1])).days > 2:
        return None
    nights = [(k, history.days[k]["night"]["kw"] * 1000) for k in keys]
    last = history.days[keys[-1]]["night"]
    watts = nights[-1][1]
    items = [
        {"key": c.key, "name": c.name, "w": _r(last["c"][c.key] * 1000, 0)}
        for c in inst.consumers
        if last["c"].get(c.key, 0) * 1000 >= 1
    ]
    items.sort(key=lambda i: -i["w"])
    rest = max(watts - sum(i["w"] for i in items), 0.0)
    full = [d["import"] for k, d in history.days.items() if k < today.isoformat() and k >= keys[0] and d["import"] > 0]
    rise = None
    if found := standby_rise(nights):
        i, before, after = found
        gains = {}
        for c in inst.consumers:
            old = [history.days[k]["night"]["c"].get(c.key) for k in keys[:i]]
            new = [history.days[k]["night"]["c"].get(c.key) for k in keys[i:]]
            old, new = [v for v in old if v is not None], [v for v in new if v is not None]
            if old and new:
                gains[c.name] = (median(new) - median(old)) * 1000
        name = max(gains, key=gains.get, default=None)
        rise = {
            "since": keys[i],
            "before": _r(before, 0),
            "after": _r(after, 0),
            # Named only when it explains at least half of the rise.
            "name": name if name and gains[name] >= (after - before) / 2 else None,
            "eur_month": _r((after - before) * 24 * MONTH_DAYS / 1000 * avg_price) if avg_price is not None else None,
        }
    return {
        "w": _r(watts, 0),
        "rest_w": _r(rest, 0),
        "items": items,
        "share": _r(min(watts * 24 / 1000 / mean(full), 1.0), 3) if full else None,
        "eur_month": _r(watts * 24 * MONTH_DAYS / 1000 * avg_price) if avg_price is not None else None,
        "nights": [[k, _r(w, 0)] for k, w in nights],
        "rise": rise,
    }


# ---- ranking
def _drawn(records: list[dict[str, Any]], group: str, key: str) -> list[float]:
    """What a device drew over these days: [kWh, kWh not from the grid, EUR]."""
    values = [d[group][key] for d in records if key in (d.get(group) or {})]
    return [sum(v[i] for v in values if len(v) > i) for i in range(3)]


def _inside(
    records: list[dict[str, Any]], inst: Installation, parent: str, price: float | None
) -> list[dict[str, Any]]:
    """The devices counted inside a consumer, largest first; their kWh from the grid at its mean ``price``."""
    rows = []
    for c in inst.sub_consumers:
        if c.parent != parent:
            continue
        kwh, solar, _ = _drawn(records, "sub_consumers", c.key)
        if kwh >= 0.01:
            bought = max(kwh - solar, 0.0)
            eur = bought * price if price is not None else 0.0 if bought < 0.01 else None
            rows.append({"name": c.name, "kwh": _r(kwh), "solar_share": _r(solar / kwh, 3), "eur": _r(eur)})
    return sorted(rows, key=lambda r: -r["kwh"])


def _ranking(
    records: list[dict[str, Any]],
    inst: Installation,
    cfg: HubConfig,
    known: bool,
    standby_kw: float | None,
) -> list[dict[str, Any]]:
    """What drew the electricity of these days, largest first: each measured consumer, the standby no consumer
    explains, and the rest."""
    total = sum(d.get("import", 0.0) for d in records)
    # Drawn from the grid: a battery gives part of the home's consumption back later.
    total = max(total, sum(d.get("load", 0.0) for d in records))
    total_eur = sum(day_eur(d, cfg, known) or 0.0 for d in records) if known else None
    rows = []

    def add(key: str, kind: str, kwh: float, eur: float | None, name: str | None = None, **more: Any) -> None:
        if kwh >= 0.01:
            rows.append({"key": key, "name": name, "kind": kind, "kwh": kwh, "eur": eur if known else None, **more})

    for c in inst.consumers:
        kwh, solar, eur = _drawn(records, "consumers", c.key)
        # The share of what did not come from the grid, and the devices counted inside it.
        more: dict[str, Any] = {"solar_share": _r(solar / kwh, 3)} if kwh >= 0.01 else {}
        if inside := _inside(records, inst, c.key, eur / (kwh - solar) if known and kwh - solar > 0.01 else None):
            more["inside"] = inside
        add(c.key, c.kind, kwh, eur, c.name, **more)
    measured = sum(r["kwh"] for r in rows)
    # The meter may be silent while the appliances are measured: they are then all that is known.
    total = max(total, measured)
    left = total - measured
    left_eur = max(total_eur - sum(r["eur"] for r in rows), 0.0) if known else 0.0
    avg = left_eur / left if left > 0.01 else 0.0
    if standby_kw:
        kwh = min(standby_kw * sum(d.get("seconds", 0.0) for d in records) / 3600, left)
        add("standby", "standby", kwh, kwh * avg)
        left -= kwh
    rows.sort(key=lambda r: -r["kwh"])
    add("rest", "rest", left, left * avg)
    return [{**r, "kwh": _r(r["kwh"]), "eur": _r(r["eur"]), "share": _r(r["kwh"] / total, 3)} for r in rows]


# ---- month
def subscriptions(cfg: HubConfig, offer: Offer | None) -> float | None:
    """The electricity subscriptions of a month: the home's, as given or else the one of its offer, and those of its
    other contracts (what is sold is not a cost). None: none is known."""
    given = [
        terms["subscription"] / 12
        for kind, terms in cfg.power_contracts.items()
        if kind != "export" and "subscription" in terms
    ]
    if offer and offer.subscription and "subscription" not in cfg.power_contracts.get("home", {}):
        given.append(offer.subscription / 12)
    return sum(given) or None


def _month(
    history: History, inst: Installation, cfg: HubConfig, offer: Offer | None, known: bool, now: datetime
) -> dict[str, Any] | None:
    """The month so far, its projection and what is left of the budget (subscription included when it is known)."""
    if not known:
        return None
    today = now.date()
    span = billing.month(today, cfg.billing_start_day)
    length = span.length
    sub = subscriptions(cfg, offer)
    spent = sub or 0.0
    points = []
    for n, key in enumerate(span.keys, 1):
        d = history.days.get(key)
        spent += (day_eur(d, cfg, known) or 0.0) if d else 0.0
        points.append([n, _r(spent)])
    past = [k for k in sorted(history.days) if k < today.isoformat() and grid_known(inst, history.days[k])]
    past = past[-PROJECTION_DAYS:]
    projected = None
    # What the days not published yet will have cost: already used, so not left to spend.
    waited = 0.0
    if len(past) >= PROJECTION_MIN_DAYS:
        daily = mean(day_eur(history.days[k], cfg, known) or 0.0 for k in past)
        so_far = day_eur(history.days[today.isoformat()], cfg, known) or 0.0
        # The days of the month without a record (Energy Hub installed since, Home Assistant off), or not published
        # yet, cost something too.
        missing = sum(k not in history.days or not grid_known(inst, history.days[k]) for k in span.keys[:-1])
        waited = daily * missing if inst.grid_statistics else 0.0
        projected = spent + max(daily - so_far, 0.0) + daily * (length - span.day + missing)
    budget = cfg.budget
    return {
        "spent": _r(spent),
        "subscription": _r(sub),
        "projected": _r(projected),
        "budget": budget,
        "over": _r(projected - budget) if budget and projected is not None else None,
        "left_per_day": _r(max(budget - spent - waited, 0.0) / (length - span.day + 1)) if budget else None,
        "days": length,
        "points": points,
        "needed": PROJECTION_MIN_DAYS,
    }


# ---- what to do now, where to save
def _advice(tariff: dict[str, Any], ecowatt: dict[str, Any] | None, now: datetime) -> dict[str, Any] | None:
    """What is worth doing now, only when there is something to gain."""
    tense = [h for h, level in enumerate(ecowatt["hours"]) if h >= now.hour and (level or 0) >= 2] if ecowatt else []
    tense_range = None
    if tense:
        end = tense[0]
        while end + 1 in tense:
            end += 1
        tense_range = [tense[0], end + 1]
    coming = tariff["next_off"]
    price = tariff["price"]
    if coming and price is not None and coming["minutes"] <= WAIT_HOURS * 60 and price - coming["price"] >= WAIT_GAP:
        return {"kind": "wait", "at": coming["at"], "from": price, "to": coming["price"], "tense": tense_range}
    if tense_range:
        return {"kind": "ecowatt", "tense": tense_range}
    if (color := (tariff["tomorrow"] or {}).get("color")) in SCARCE_DAY.values() and tariff["color"] != color:
        return {"kind": color, "price": tariff["tomorrow"]["price"], "from": price}
    return None


def _savings(
    history: History,
    offer: Offer | None,
    colors: dict[str, str],
    standby: dict[str, Any] | None,
    avg_price: float | None,
    comparator: dict[str, Any],
    today: date,
) -> list[dict[str, Any]]:
    """Where to save, per month: only what the readings give for sure."""
    out: list[dict[str, Any]] = []
    if standby and avg_price is not None:
        rise = standby["rise"]
        if rise:
            out.append({"kind": "standby_rise", "eur": rise["eur_month"], "name": rise["name"], "since": rise["since"]})
        else:
            out.append({"kind": "standby", "eur": _r(10 * 24 * MONTH_DAYS / 1000 * avg_price)})
    if offer and offer.has_offpeak:
        gaps = []
        for n in range(1, 31):
            day = today - timedelta(days=n)
            prices: dict[bool, list[float]] = {True: [], False: []}
            for i in range(SLOTS):
                prices[bool(offer.is_offpeak(day, i * 30, colors))].append(offer.slot_price(day, i * 30, colors))
            if prices[True] and prices[False]:
                gaps.append(mean(prices[False]) - mean(prices[True]))
            elif offer.kind == "ejp":
                gaps.append(0.0)  # a normal day: one price, nothing to shift
        if gaps and mean(gaps) > 0:
            out.append({"kind": "shift", "eur": _r(mean(gaps) * MONTH_DAYS)})
    if comparator.get("current") and (comparator.get("saving") or 0) >= 1:
        best = next(o for o in comparator["offers"] if o["key"] == comparator["best"])
        out.append({"kind": "offer", "eur": _r(comparator["saving"] / 12), "name": best["name"]})
    return out


# ---- meters
def has_utility_meters(inst: Installation) -> bool:
    """Whether a water or a gas meter was found."""
    return any(household.has_meter(inst, kind) for kind in household.KINDS)


def _meter_day(history: History, inst: Installation, kind: str, key: str) -> float | None:
    if kind == "electricity":
        record = history.days.get(key) or {}
        return record.get("import") if grid_known(inst, record) else None
    return meter_used(history, kind, key)


def _prices_now(inst: Installation, cfg: HubConfig, reading: Reading | None, home: float | None) -> dict[str, Any]:
    """The price of the kWh now of each meter in a row; the consumers between the meters may each have their own."""
    if home is None and reading is None and cfg.import_price_set:
        home = cfg.import_price
    loads = [home if c.import_price is None else c.import_price for c in inst.consumers if c.solar_after_home]
    told = [p for p in loads if p is not None]
    sold = reading.export_price if reading and reading.export_price is not None else cfg.export_price
    return {"home": [home, home], "after": [min(told), max(told)] if told else [None, None], "export": [sold, sold]}


def last_published(history: History, inst: Installation) -> str | None:
    """The last day the statistics of the grid's meter tell; None with a live meter."""
    if not inst.grid_statistics:
        return None
    return max((k for k, d in history.days.items() if d.get("published")), default=None)


def published_price(history: History, inst: Installation) -> float | None:
    """The mean price of the last 30 days published, when the meter's integration counts what they cost."""
    if not inst.grid_costs:
        return None
    days = [history.days[k] for k in sorted(history.days) if history.days[k].get("published")][-30:]
    kwh = sum(d["import"] for d in days)
    return sum(d.get("import_eur", 0.0) for d in days) / kwh if kwh > 0.1 else None


def _meters_in_a_row(
    history: History,
    inst: Installation,
    cfg: HubConfig,
    reading: Reading | None,
    home_price: float | None,
    known: bool,
    today: date,
    month: list[str],
) -> list[dict[str, Any]]:
    """With two meters in a row (#154, #160): what the home bought, what the consumers between the meters bought, and
    what was sold, each at its own price. Neither is read: the grid's meter counts them all.

    ``price`` is the one of now, up to ``price_to`` when the consumers have several; ``average`` is what the month's
    kWh cost, told when it is another one: a price set or changed during the month does not redo its days (#172)."""
    after = [c.key for c in inst.consumers if c.solar_after_home]
    if not after:
        return []
    apart = [c.key for c in inst.consumers if c.separate_meter]

    def of(keys: list[str]) -> dict[str, tuple[float, float]]:
        records = [history.days[k] for k in keys if k in history.days]

        def bought(names: list[str]) -> tuple[float, float]:
            drawn = [_drawn(records, "consumers", name) for name in names]
            return sum(max(kwh - solar, 0.0) for kwh, solar, _ in drawn), sum(eur for *_, eur in drawn)

        loads, others = bought(after), bought(apart)
        total = sum(d.get("import", 0.0) for d in records), sum(day_eur(d, cfg, known) or 0.0 for d in records)
        return {
            "home": (max(total[0] - loads[0] - others[0], 0.0), max(total[1] - loads[1] - others[1], 0.0)),
            "after": loads,
            "export": (
                sum(d.get("export", 0.0) for d in records),
                0.0 - sum(views.export_value(d, cfg.export_price) for d in records),
            ),
        }

    day, whole = of([today.isoformat()]), of(month)
    prices = _prices_now(inst, cfg, reading, home_price)
    rows = []
    for key, (kwh, cost) in whole.items():
        # What is sold has a price of its own, known without the contract's.
        eur = cost if known or key == "export" else None
        average = _r(abs(eur) / kwh, 4) if eur is not None and kwh >= 0.01 else None
        low, high = (_r(price, 4) for price in prices[key])
        row = {"key": key, "today": _r(day[key][0]), "month": _r(kwh), "eur": _r(eur), "price": low}
        if high != low:
            row["price_to"] = high
        if average is not None and (low is None or not low - 0.0001 <= average <= high + 0.0001 or high != low):
            row["average"] = average
        rows.append(row)
    return rows


def _meters(
    history: History,
    inst: Installation,
    cfg: HubConfig,
    reading: Reading | None,
    price: float | None,
    known: bool,
    today: date,
    ages: dict[str, float],
) -> list[dict[str, Any]]:
    keys = [(today - timedelta(days=n)).isoformat() for n in range(13, -1, -1)]
    month = billing.month(today, cfg.billing_start_day).keys
    out = []
    for kind, role in METERS.items():
        entity_id = inst.roles.get(role)
        if kind == "electricity" and not (entity_id or inst.roles.get("grid_power") or inst.grid_statistics):
            continue
        if kind != "electricity" and not household.has_meter(inst, kind):
            continue
        used = partial(_meter_day, history, inst, kind)
        value, unit = (reading.meters.get(kind) if reading else None) or (None, None)
        total = sum(used(k) or 0.0 for k in month)
        last = household.last_reading(history, inst, kind) if kind != "electricity" else last_published(history, inst)
        if kind == "electricity":
            unit = "kWh"
            cost = sum(day_eur(history.days.get(k) or {}, cfg, known) or 0.0 for k in month) if known else None
        else:
            unit = unit or inst.meter_units.get(kind)
            value = value if value is not None else household.supplier_index(inst, reading, kind)
            cost = household.month_cost(history, inst, cfg, kind, today)
        out.append(
            {
                "kind": kind,
                "entity": entity_id,
                "index": _r(value, 2),
                "unit": unit,
                "today": _r(used(today.isoformat()), 3),
                # The last day published, for a supplier's meter: [day, used].
                "last": [last, _r(used(last), 3)] if last else None,
                "month": _r(total, 2),
                "month_eur": _r(cost),
                "days": [[k, _r(used(k), 3)] for k in keys],
                "age": ages.get(entity_id or ""),
            }
        )
        if kind == "electricity" and (
            parts := _meters_in_a_row(history, inst, cfg, reading, price, known, today, month)
        ):
            out[-1]["parts"] = parts
        if kind != "electricity" and (totals := household.supplier_totals(inst, reading, kind)):
            out[-1]["supplier"] = totals
    return out


def build(
    history: History,
    inst: Installation,
    cfg: HubConfig,
    reading: Reading | None,
    now: datetime,
    comparator: dict[str, Any],
    ages: dict[str, float],
) -> dict[str, Any]:
    """The ``home`` section of the snapshot."""
    today = now.date()
    key = today.isoformat()
    rec = history.day(today)
    offer = views.contract_offer(cfg, inst)
    colors = day_colors(history, reading, now)
    tariff = _tariff(
        offer, colors, reading, cfg, now, bool(inst.roles.get("tariff_price") or inst.roles.get("price_forecast"))
    )
    # The integration of the meter counts what its statistics cost: known, whatever the price of now.
    known = tariff["known"] = tariff["known"] or bool(inst.grid_costs)
    ecowatt = None
    if reading and (days := {k: v for k, v in sorted(reading.ecowatt.items()) if k >= key}):
        first = days.get(key) or {}
        hours = first.get("hours") or [first.get("level")] * 24
        ecowatt = {
            "now": hours[now.hour],
            "hours": hours,
            # Only the day's level is known: the hours that are tense are not.
            "hourly": bool(first.get("hours")),
            "level": first.get("level"),
            "days": [[k, v.get("level")] for k, v in days.items()],
        }
        if not ecowatt["hourly"]:
            ecowatt["hours"] = [None] * 24
    recent = [history.days[k] for k in sorted(history.days) if k < key and grid_known(inst, history.days[k])][-30:]
    recent_kwh = sum(d.get("import", 0.0) for d in recent)
    avg_price = (
        (sum(day_eur(d, cfg, known) or 0.0 for d in recent) / recent_kwh if recent_kwh > 0.1 else tariff["price"])
        if known
        else None
    )
    standby = _standby(history, inst, today, avg_price)
    standby_kw = standby["rest_w"] / 1000 if standby else None
    ordered = sorted(k for k in history.days if k <= key)
    off = _off_kwh(history, key, offer)
    slots = sum(rec.get("imp48") or ())
    yesterday = history.days.get((today - timedelta(days=1)).isoformat())
    month = _month(history, inst, cfg, offer, known, now)
    since = billing.month(today, cfg.billing_start_day).first.isoformat()

    # Ranked over the days whose total is known: the rest of the home would be missing from the others.
    def told(keys: list[str]) -> list[dict[str, Any]]:
        return [history.days[k] for k in [k for k in keys if grid_known(inst, history.days[k])] or keys]

    published = last_published(history, inst)
    month_days = told([k for k in ordered if k >= since])
    # The days whose off-peak part is known only: an EJP day or not, when not recorded, counts on neither side.
    month_off = [
        (off, sum(history.days[k].get("imp48") or ()))
        for k in ordered
        if k >= since and (off := _cached_off_kwh(history, k, offer, today)) is not None
    ]
    month_slots = sum(kwh for _, kwh in month_off)
    kw = reading.grid_kw if reading and reading.grid_kw is not None else reading.load_kw if reading else None
    spend = _ranking(month_days, inst, cfg, known, standby_kw)
    if month and month["subscription"]:
        spend.append(
            {"key": "subscription", "name": None, "kind": "subscription", "kwh": None, "eur": month["subscription"]}
        )
        spend.sort(key=lambda r: (r["key"] == "rest", -(r["eur"] or 0)))
    return {
        "offer": {"key": offer.key, "name": offer.name, "kind": offer.kind} if offer else None,
        "kva": views.contract(cfg, inst)["kva"],
        "kva_assumed": views.contract(cfg, inst)["kva_assumed"],
        # A price of one's own and no contract: the power assumed for the EDF offers says nothing of this home (#174).
        **({"own_price": True} if views.own_price(cfg, inst) else {}),
        "unit": reading.grid_unit if reading else "W",
        # A meter known by its statistics: the last day they tell.
        **(
            {
                "published": {
                    "d": published,
                    "kwh": _r(history.days[published]["import"]) if published else None,
                    "eur": _r(day_eur(history.days[published], cfg, known)) if published else None,
                }
            }
            if inst.grid_statistics
            else {}
        ),
        "tariff": tariff,
        "ecowatt": ecowatt,
        "avg_price": _r(avg_price, 4),
        "eur_per_hour": _r(max(kw, 0.0) * tariff["price"], 3)
        if kw is not None and tariff["price"] is not None
        else None,
        "today": {
            "kwh": _r(rec["import"]) if grid_known(inst, rec) else None,
            "eur": _r(day_eur(rec, cfg, known)) if grid_known(inst, rec) else None,
            "off_share": _r(off / slots, 3) if off is not None and slots > 0.01 else None,
            "hours": _today_hours(rec, now),
            "yesterday": _hours(yesterday.get("imp48") if yesterday else None),
            "peak_kw": _r(rec.get("grid_peak"), 2),
            "peak_at": rec.get("grid_peak_at"),
        },
        "avg_day_kwh": _r(recent_kwh / len(recent), 1) if recent else None,
        "month_off_share": (_r(sum(off for off, _ in month_off) / month_slots, 3) if month_slots > 0.01 else None),
        "month": month,
        "periods": _periods(history, inst, cfg, offer, known, today),
        "heat": [
            [k, _today_hours(history.days[k], now) if k == key else _hours(history.days[k].get("imp48"))]
            for k in ordered[-7:]
        ],
        "standby": standby,
        "ranking": {
            "today": _ranking([rec], inst, cfg, known, standby_kw),
            "7d": _ranking(told(ordered[-7:]), inst, cfg, known, standby_kw),
            "30d": _ranking(told(ordered[-30:]), inst, cfg, known, standby_kw),
            "12m": _ranking(told(ordered[-365:]), inst, cfg, known, standby_kw),
            "month": spend,
        },
        "advice": _advice(tariff, ecowatt, now),
        "savings": _savings(history, offer, colors, standby, avg_price, comparator, today),
        "meters": _meters(history, inst, cfg, reading, tariff["price"], known, today, ages),
        "meter_age": ages.get(inst.roles.get("grid_power") or ""),
    }
