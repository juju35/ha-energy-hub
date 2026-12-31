"""What Energy Hub remembers: 5-minute buckets of the last days and one record per day.

Readings arrive every 30 seconds; their powers are integrated into the day's energies and averaged into 5-minute
buckets. The buckets feed the day's curve and the clipping detection; the daily records feed the trends (soiling,
degradation, shading, string mismatch, battery health). Everything is plain JSON for the Store.
"""

from __future__ import annotations

import copy
from dataclasses import dataclass, field
from datetime import date, datetime, time, timedelta, tzinfo
from typing import Any

from .const import BUCKET_SECONDS, BUCKETS_KEPT, DAYS_KEPT

# Daily 15-minute bins (actual, clear-sky kWh) are kept this many days, for the shading analysis.
BIN_DAYS_KEPT = 45
BIN_MINUTES = 15
# The same bins per string / panel, for the shading of one panel among its peers.
UNIT_BIN_DAYS_KEPT = 21
# Grid draw per half hour (48 kWh a day), for the offer comparator: a year and a little more.
IMPORT_SLOT_DAYS_KEPT = 400
# Water per hour, for the leaks.
WATER_HOUR_DAYS_KEPT = 3
# Marks the daily records rebuilt from the recorder's statistics: totals only, replaced by a new rebuild (#71).
RECORDER_SOURCE = "recorder"
# The meters whose index is read, and their role.
# An index not read for longer than this over a midnight: what was used is shared between the days.
GAP_SECONDS = 3 * 3600
METERS = {"electricity": "grid_import_energy", "water": "water_meter", "gas": "gas_meter"}
# Hours whose lowest power is the home's standby use.
NIGHT_HOURS = range(1, 5)
# From this power on, a consumer runs: below, its electronics or its standby.
RUNNING_KW = 0.1


@dataclass(slots=True)
class BatteryReading:
    key: str
    soc: float | None
    power_kw: float | None
    soh: float | None = None
    cycles: float | None = None
    temperature: float | None = None
    capacity_kwh: float | None = None
    cells: list[float] = field(default_factory=list)
    # Optional, when the BMS gives them: one temperature per cell, the cells being balanced, the cells per module.
    cell_temps: list[float] = field(default_factory=list)
    balancing: list[int] = field(default_factory=list)
    cells_per_module: int | None = None
    # Modules of the battery, when the integration exposes them: name, soc, voltage, temperature.
    modules: list[dict[str, Any]] = field(default_factory=list)
    dc_input_kw: float | None = None
    ac_input_kw: float | None = None


@dataclass(slots=True)
class ConsumerReading:
    """A large consumer now: its power, the price of the kWh it draws (None: the contract's), its own meter."""

    kw: float | None
    price: float | None = None
    separate_meter: bool = False
    # Served by the sun and the battery once the home is.
    after_home: bool = False


@dataclass(slots=True)
class Reading:
    """One look at the installation: powers in kW (grid positive = import, battery positive = charging)."""

    t: float
    pv_kw: float | None = None
    load_kw: float | None = None
    grid_kw: float | None = None
    expected_kw: float | None = None
    clearsky_kw: float | None = None
    units: dict[str, float] = field(default_factory=dict)
    strings: dict[str, float] = field(default_factory=dict)
    batteries: list[BatteryReading] = field(default_factory=list)
    # Large consumers by key. Those on a separate meter are counted in load_kw, not in grid_kw (the main meter).
    consumers: dict[str, ConsumerReading] = field(default_factory=dict)
    # The devices counted inside one of them, by key: in no total.
    sub_consumers: dict[str, ConsumerReading] = field(default_factory=dict)
    # Entities read without a usable value (unavailable, unknown, gone), and whether production or grid is off-line.
    stale: list[str] = field(default_factory=list)
    # Among them, those without a value for STALE_SECONDS: what the alert is about.
    down: list[str] = field(default_factory=list)
    offline: bool = False
    # Price of the kWh drawn now (EUR, the contract's price of this half hour) and the day's kind (Tempo, EJP, Flex).
    import_price: float | None = None
    export_price: float | None = None
    day_color: str | None = None
    # What the expected production was taken from: measured, forecast, weather or clearsky.
    reference: str | None = None
    # Whether ``import_price`` comes from a price entity.
    priced: bool = False
    # The next Tempo / EJP / Zen Flex day announced: (ISO date, kind).
    next_color: tuple[str, str] | None = None
    # EcoWatt per ISO date: the day's level (1 normal, 2 tense, 3 cuts) and, when known, its 24 hourly levels.
    ecowatt: dict[str, dict[str, Any]] = field(default_factory=dict)
    # Index of each meter (METERS): (value, unit).
    meters: dict[str, tuple[float, str]] = field(default_factory=dict)
    # The other water and gas meters of the home: (kind, entity) → index, in the unit of the first one.
    more_meters: dict[tuple[str, str], float] = field(default_factory=dict)
    # What a supplier's integration says beside the statistics of a meter: {statistic: {what: value}}.
    suppliers: dict[str, dict[str, Any]] = field(default_factory=dict)
    # The prices ahead listed by an hourly price entity, and the production foreseen per ISO date (kWh).
    price_ahead: dict[datetime, float] = field(default_factory=dict)
    forecast_kwh: dict[str, float] = field(default_factory=dict)
    # Outdoor temperature, for the weather's part in the heating.
    outdoor_c: float | None = None
    # The wind (km/h) and the share of sun (0 to 1) of the weather entity, and what is left in the heating's tank.
    wind_kmh: float | None = None
    sun: float | None = None
    tank: float | None = None
    # Unit of the grid's power: "VA" for an apparent power (Linky), else "W".
    grid_unit: str = "W"

    @property
    def battery_kw(self) -> float:
        return sum(b.power_kw or 0.0 for b in self.batteries)


def _empty_day(day: str) -> dict[str, Any]:
    return {
        "date": day,
        "pv": 0.0,
        "expected": 0.0,
        "clearsky": 0.0,
        "import": 0.0,
        "export": 0.0,
        "load": 0.0,
        "batt_in": {},
        "batt_out": {},
        "units": {},
        "strings": {},
        "peak": 0.0,
        "peak_at": None,
        "clipped": 0.0,
        "limited": 0.0,
        "unavailable": 0.0,
        "cells_spread": {},
        "soc_min": {},
        "soc_max": {},
        # Per battery, the SoC points gained while it charged: paired with batt_in for the health estimate (#47).
        "soc_up": {},
        "soh": {},
        "cells_v": {},
        "seconds": 0.0,
    }


@dataclass(slots=True)
class HourTotals:
    """One hour of the recorder's long-term statistics, in kWh (None: no statistic for it that hour)."""

    pv: float | None = None
    grid_import: float | None = None
    grid_export: float | None = None
    batt_in: dict[str, float] = field(default_factory=dict)
    batt_out: dict[str, float] = field(default_factory=dict)
    # Price of the kWh drawn and sold that hour; None: the flat price of the configuration (followed if it changes).
    import_price: float | None = None
    export_price: float | None = None
    # Water and gas drawn that hour, in the unit of their meter.
    meters: dict[str, float] = field(default_factory=dict)


def recorder_days(
    hours: dict[float, HourTotals], tz: tzinfo, *, grid_expected: bool = False, solar_expected: bool = True
) -> dict[str, dict[str, Any]]:
    """Daily records rebuilt from hourly totals keyed by their start (UTC timestamp), in the local days of ``tz`` (#71).

    Keyed by timestamp, not local time: the two 2:00 hours of the autumn clock change are two different hours.

    Only the totals the Finances and Production tabs need: solar, import, export, the home's consumption
    (solar + import − export − battery charge + battery discharge) and, when a price is known for every hour, the
    bill and the savings at the price of each hour. No 5-minute detail: no clear sky, expected energy or peak, so
    the trend analyses (soiling, degradation, shading) leave these days out. Left out as well:
    - days without any solar statistic (the panels did not exist yet, or nothing measured them); in a home without
      solar (``solar_expected`` false), days without any statistic of the draw instead;
    - with ``grid_expected`` (the installation has a grid meter), days where an hour produced without a statistic of
      the export: what was sold cannot be told from what was used, and counting it all as self-consumed would
      inflate the gains. Without a grid meter at all, nothing is exported, as for the live readings.
    """
    days: dict[str, dict[str, Any]] = {}
    unpriced: set[str] = set()
    unknown_export: set[str] = set()
    for t in sorted(hours):
        h = hours[t]
        if h.pv is None and h.grid_import is None and h.grid_export is None:
            continue
        start = datetime.fromtimestamp(t, tz)
        key = start.date().isoformat()
        record = days.get(key)
        if record is None:
            record = days[key] = _empty_day(key)
            record["source"] = RECORDER_SOURCE
            record["solar_hours"] = 0
        pv = max(h.pv or 0.0, 0.0)
        if grid_expected and pv > 0 and h.grid_export is None:
            unknown_export.add(key)
        imp = max(h.grid_import or 0.0, 0.0)
        exp = max(h.grid_export or 0.0, 0.0)
        charged = sum(max(v, 0.0) for v in h.batt_in.values())
        restored = sum(max(v, 0.0) for v in h.batt_out.values())
        load = max(pv + imp - exp - charged + restored, 0.0)
        record["solar_hours"] += (h.pv if solar_expected else h.grid_import) is not None
        for kind, used in h.meters.items():
            record[kind] = round(record.get(kind, 0.0) + max(used, 0.0), 4)
        record["seconds"] += 3600
        record["pv"] += pv
        record["import"] += imp
        record["export"] += exp
        record["load"] += load
        for side, values in (("batt_in", h.batt_in), ("batt_out", h.batt_out)):
            for name, kwh in values.items():
                record[side][name] = record[side].get(name, 0.0) + max(kwh, 0.0)
        slots = record.setdefault("imp48", [0.0] * 48)
        # Hourly statistics: the hour's draw is shared evenly between its two half hours.
        slots[start.hour * 2] += imp / 2
        slots[start.hour * 2 + 1] += imp / 2
        if h.import_price is None or (grid_expected and h.grid_import is None):
            # No price, or a draw unknown that hour: the bill and the savings cannot be priced hour by hour.
            unpriced.add(key)
        else:
            record["import_eur"] = record.get("import_eur", 0.0) + imp * h.import_price
            record["load_eur"] = record.get("load_eur", 0.0) + load * h.import_price
            record["self_eur"] = record.get("self_eur", 0.0) + max(pv - exp, 0.0) * h.import_price
        if h.export_price is not None:
            record["export_eur"] = record.get("export_eur", 0.0) + exp * h.export_price
            record["export_priced"] = record.get("export_priced", 0.0) + exp
    for key in list(days):
        record = days[key]
        if not record.pop("solar_hours") or key in unknown_export:
            del days[key]
            continue
        if key in unpriced:
            # Valued at the flat price instead, like a day recorded before a contract was known.
            for name in ("import_eur", "load_eur", "self_eur"):
                record.pop(name, None)
        for name in ("pv", "import", "export", "load", "import_eur", "load_eur", "self_eur", "export_eur"):
            if name in record:
                record[name] = round(record[name], 4)
        record["imp48"] = [round(x, 4) for x in record["imp48"]]
    return days


def meter_used(history: History, kind: str, key: str) -> float | None:
    """The water or gas used that day: by the meters read live and by those a supplier only gives statistics of."""
    supplier = history.meter_days.get(kind, {}).get(key)
    if supplier is not None and kind in history.supplier_only:
        # A previous live meter may still have readings or gap estimates for this day.
        return supplier
    parts = [(history.days.get(key) or {}).get(kind), supplier]
    known = [p for p in (*parts, history.meter_gaps.get(kind, {}).get(key)) if p is not None]
    return sum(known) if known else None


@dataclass(slots=True)
class History:
    buckets: list[dict[str, Any]] = field(default_factory=list)
    days: dict[str, dict[str, Any]] = field(default_factory=dict)
    bins: dict[str, dict[str, list[float]]] = field(default_factory=dict)
    unit_bins: dict[str, dict[str, dict[str, float]]] = field(default_factory=dict)
    # Per "energy left" entity, the SoC and value ranges seen: [soc min, soc max, value min, value max] (#36).
    energy_left: dict[str, list[float]] = field(default_factory=dict)
    # Per "energy left" entity, what it turned out to be ("remaining" or "capacity"): decided once, then kept, so
    # that a stray reading (a BMS reconnecting) cannot widen the ranges and turn a capacity into an energy left.
    energy_left_kinds: dict[str, str] = field(default_factory=dict)
    # The last rebuild from the recorder's statistics: when, from which day it asked, how many days it wrote (#71).
    rebuilt: dict[str, Any] = field(default_factory=dict)
    # Last index read of the water and gas meters: their use is the difference between two readings.
    indexes: dict[str, float] = field(default_factory=dict)
    # Daily use of the meters without an entity (statistics a supplier's integration imports): {kind: {day: used}}.
    meter_days: dict[str, dict[str, float]] = field(default_factory=dict)
    # Derived from the current installation, never persisted.
    supplier_only: set[str] = field(default_factory=set)
    # What these meters cost each day, as the supplier's integration counts it: {kind: {day: cost}}.
    meter_costs: dict[str, dict[str, float]] = field(default_factory=dict)
    # When each index was read, and what was used over the days it was not, shared between them: {kind: {day: used}}.
    indexes_at: dict[str, float] = field(default_factory=dict)
    meter_gaps: dict[str, dict[str, float]] = field(default_factory=dict)
    # The last price each price entity gave, for the restarts it answers late after (#151).
    prices: dict[str, float] = field(default_factory=dict)
    # The alerts told: {alert: [when it was told, when it was last there]}.
    told: dict[str, list[float]] = field(default_factory=dict)
    # The devices counted inside a consumer whose past was read from the recorder (#166).
    sub_filled: list[str] = field(default_factory=list)
    # The consumers whose past was read with the grid's meter known by its statistics.
    filled: list[str] = field(default_factory=list)
    _open: dict[str, Any] | None = None
    _last: Reading | None = None
    # Results computed from the history and kept until it changes (not stored).
    cache: dict[str, Any] = field(default_factory=dict)

    # ---- persistence
    def to_json(self) -> dict[str, Any]:
        return copy.deepcopy(
            {
                "buckets": self.buckets,
                "days": self.days,
                "bins": self.bins,
                "unit_bins": self.unit_bins,
                "energy_left": self.energy_left,
                "energy_left_kinds": self.energy_left_kinds,
                "rebuilt": self.rebuilt,
                "indexes": self.indexes,
                "meter_days": self.meter_days,
                "meter_costs": self.meter_costs,
                "indexes_at": self.indexes_at,
                "meter_gaps": self.meter_gaps,
                "prices": self.prices,
                "told": self.told,
                "sub_filled": self.sub_filled,
                "filled": self.filled,
            }
        )

    @classmethod
    def from_json(cls, data: dict[str, Any] | None) -> History:
        if not data:
            return cls()
        return cls(
            buckets=data.get("buckets", []),
            days=data.get("days", {}),
            bins=data.get("bins", {}),
            unit_bins=data.get("unit_bins", {}),
            energy_left=data.get("energy_left", {}),
            energy_left_kinds=data.get("energy_left_kinds", {}),
            rebuilt=data.get("rebuilt", {}),
            indexes=data.get("indexes", {}),
            meter_days=data.get("meter_days", {}),
            meter_costs=data.get("meter_costs", {}),
            indexes_at=data.get("indexes_at", {}),
            meter_gaps=data.get("meter_gaps", {}),
            prices=data.get("prices", {}),
            told=data.get("told", {}),
            sub_filled=data.get("sub_filled", []),
            filled=data.get("filled", []),
        )

    def merge_recorder_days(self, records: dict[str, dict[str, Any]], before: str) -> int:
        """Put the days rebuilt from the recorder in the history; returns how many were written.

        Only days before ``before`` (today: being recorded) are taken, and a day Energy Hub recorded itself is never
        replaced — its readings are finer than hourly statistics. A day rebuilt earlier is replaced by the new one.
        The days are swapped in as a new dict: the snapshot, built in a worker thread, may be reading the old one.
        """
        days = dict(self.days)
        new_gaps = {kind: dict(gaps) for kind, gaps in self.meter_gaps.items()}
        written = 0
        for key, record in records.items():
            current = days.get(key)
            if key >= before:
                continue
            if current is not None and current.get("source") != RECORDER_SOURCE:
                # Recorded here: kept, with the water and gas of the days before their meters were read.
                if missing := {k: record[k] for k in ("water", "gas") if k in record and k not in current}:
                    days[key] = {**current, **missing}
                continue
            days[key] = record
            for kind, gaps in new_gaps.items():
                if kind in record:
                    # The recorder knows better than a share.
                    gaps.pop(key, None)
            written += 1
        self.meter_gaps = new_gaps
        keys = sorted(days)
        for key in keys[:-DAYS_KEPT]:
            del days[key]
        # The half-hour draw is kept for the comparator's year only (the records written here are new objects).
        for key in keys[-DAYS_KEPT:-IMPORT_SLOT_DAYS_KEPT]:
            if key in records and days.get(key) is records[key]:
                days[key].pop("imp48", None)
        self.days = days
        # The comparator is recomputed with the new days (a rebuild may replace days without changing their count).
        self.cache.pop("comparator_key", None)
        return written

    def publish_grid(self, published: dict[str, dict[str, Any]], before: str, apart: set[str]) -> int:
        """Put what the grid's meter counted, published late as statistics, in its days; returns how many changed.

        ``published``: {day: record of ``recorder_days``}. The values replace those of the day, so that the same days
        may be read again; everything else recorded that day (consumers, temperature, colour) is kept. The consumers
        on their own meter (``apart``) are added, as when the draw is read live. Swapped in as a new dict, like
        ``merge_recorder_days``."""
        days = dict(self.days)
        slot_days = set(sorted({*days, *published})[-IMPORT_SLOT_DAYS_KEPT:])
        changed = 0
        for key, record in published.items():
            if key >= before:
                continue
            current = days.get(key)
            day = dict(current or {**_empty_day(key), "source": RECORDER_SOURCE, "seconds": record["seconds"]})
            rows = [row for name, row in (day.get("consumers") or {}).items() if name in apart]
            drawn, paid = sum(row[0] - row[1] for row in rows), sum(row[2] for row in rows)
            day["import"] = round(record["import"] + drawn, 4)
            stored = sum(day["batt_in"].values()) - sum(day["batt_out"].values())
            day["load"] = round(max(day["import"] - stored, 0.0), 4)
            for name in ("import_eur", "load_eur", "imp48"):
                day.pop(name, None)
            if "import_eur" in record:
                day["import_eur"] = day["load_eur"] = round(record["import_eur"] + paid, 4)
            if "imp48" in record and key in slot_days:
                day["imp48"] = record["imp48"]
            day["published"] = True
            if day != current:
                days[key] = day
                changed += 1
        if changed:
            for key in sorted(days)[:-DAYS_KEPT]:
                del days[key]
            self.days = days
            self.cache.pop("comparator_key", None)
        return changed

    def fill_consumers(self, used: dict[str, dict[str, list[float]]]) -> int:
        """Complete the consumers of the days the grid's meter published with what their own meter counted; returns how
        many days changed.

        ``used``: {day: {consumer: [kWh, EUR]}}. Only what is missing is added, at the mean price of the day's use, so
        that the same days may be read again; never more than the grid gave that day (a meter replaced or reset)."""
        days = dict(self.days)
        changed = 0
        for key, rows in used.items():
            day = days.get(key)
            if not day or not day.get("published"):
                continue
            consumers = dict(day.get("consumers") or {})
            for name, (kwh, eur) in rows.items():
                row = consumers.get(name) or [0.0, 0.0, 0.0]
                added = min(kwh, day["import"]) - row[0]
                if added > 0.0005:
                    consumers[name] = [row[0] + added, row[1], row[2] + added * eur / kwh]
            if consumers != (day.get("consumers") or {}):
                days[key] = {**day, "consumers": consumers}
                changed += 1
        if changed:
            self.days = days
        return changed

    def observe_energy_left(self, entity: str, soc: float | None, value: float | None) -> list[float] | None:
        """Widen the SoC and value ranges seen for an "energy left" entity; returns them."""
        seen = self.energy_left.get(entity)
        if soc is None or value is None or not 0 <= soc <= 100 or value <= 0:
            return seen
        if seen is None:
            seen = self.energy_left[entity] = [soc, soc, value, value]
        else:
            seen[:] = [min(seen[0], soc), max(seen[1], soc), min(seen[2], value), max(seen[3], value)]
        return seen

    # ---- feeding
    def day(self, when: date) -> dict[str, Any]:
        key = when.isoformat()
        if key not in self.days:
            self.days[key] = _empty_day(key)
            self._trim_days()
        return self.days[key]

    def _trim_days(self) -> None:
        for key in sorted(self.days)[:-DAYS_KEPT]:
            del self.days[key]
        oldest = min(self.days)
        for kind, gaps in self.meter_gaps.items():
            self.meter_gaps[kind] = {k: v for k, v in gaps.items() if k >= oldest}
        for key in sorted(self.bins)[:-BIN_DAYS_KEPT]:
            del self.bins[key]
        for key in sorted(self.unit_bins)[:-UNIT_BIN_DAYS_KEPT]:
            del self.unit_bins[key]
        for key in sorted(self.days)[:-IMPORT_SLOT_DAYS_KEPT]:
            self.days[key].pop("imp48", None)
            self.days[key].pop("exp48", None)
        for key in sorted(self.days)[:-WATER_HOUR_DAYS_KEPT]:
            self.days[key].pop("water24", None)

    def add(self, reading: Reading, local: datetime) -> bool:
        """Integrate a reading into today's record and the open bucket; True when a bucket was closed."""
        record = self.day(local.date())
        last = self._last
        self._last = reading
        if reading.import_price is not None and (last is None or last.import_price is None):
            self._value_unpriced(reading.import_price)
        dt = reading.t - last.t if last else 0.0
        if 0 < dt <= 900:
            h = dt / 3600
            pv = _avg(last.pv_kw, reading.pv_kw)
            record["seconds"] += dt
            if pv is not None:
                record["pv"] += pv * h
            if (exp := _avg(last.expected_kw, reading.expected_kw)) is not None:
                record["expected"] += exp * h
            if (cs := _avg(last.clearsky_kw, reading.clearsky_kw)) is not None:
                record["clearsky"] += cs * h
                minute = (local.hour * 60 + local.minute) // BIN_MINUTES * BIN_MINUTES
                bin_ = self.bins.setdefault(record["date"], {}).setdefault(str(minute), [0.0, 0.0])
                bin_[0] += (pv or 0.0) * h
                bin_[1] += cs * h
                if cs > 0.05 and (reading.units or reading.strings):
                    ubin = self.unit_bins.setdefault(record["date"], {}).setdefault(str(minute), {})
                    for name, kw in (reading.units or reading.strings).items():
                        ubin[name] = ubin.get(name, 0.0) + kw * h
            price = last.import_price if last.import_price is not None else reading.import_price
            export_price = last.export_price if last.export_price is not None else reading.export_price
            grid = _avg(last.grid_kw, reading.grid_kw)
            if grid is not None:
                begin = datetime.fromtimestamp(last.t, local.tzinfo)
                slot_record = self.day(begin.date()) if begin.date() != local.date() else record
                record["import" if grid > 0 else "export"] += abs(grid) * h
                slots = slot_record.setdefault("imp48", [0.0] * 48)
                if grid < 0:
                    # Only for the homes that sell: what a battery would have kept.
                    slots = slot_record.setdefault("exp48", [0.0] * 48)
                slots[(begin.hour * 60 + begin.minute) // 30] += abs(grid) * h
            load = _avg(last.load_kw, reading.load_kw)
            if load is not None:
                record["load"] += load * h
            if price is not None:
                # Energies valued at the price of their half hour: the bill, and what self-consumption avoided.
                record["import_eur"] = record.get("import_eur", 0.0) + max(grid or 0.0, 0.0) * h * price
                if load is not None:
                    record["load_eur"] = record.get("load_eur", 0.0) + load * h * price
                if pv is not None:
                    self_kw = max(pv - max(-(grid or 0.0), 0.0), 0.0)
                    record["self_eur"] = record.get("self_eur", 0.0) + self_kw * h * price
            else:
                # The price entity has not answered yet: kept, to be valued at the first price it gives.
                waiting = record.setdefault("unpriced", {"import_eur": 0.0, "load_eur": 0.0, "self_eur": 0.0})
                waiting["import_eur"] += max(grid or 0.0, 0.0) * h
                waiting["load_eur"] += (load or 0.0) * h
                waiting["self_eur"] += max((pv or 0.0) - max(-(grid or 0.0), 0.0), 0.0) * h
            if export_price is not None and grid is not None:
                # Exported kWh are valued at the price of their half hour when it was known.
                exported = max(-grid, 0.0) * h
                record["export_eur"] = record.get("export_eur", 0.0) + exported * export_price
                # The kWh so valued: the rest of the day's export (before the entity was set) keeps the flat price.
                record["export_priced"] = record.get("export_priced", 0.0) + exported
            powers = _powers(last.consumers, reading.consumers)
            shares = _solar_shares(powers, reading, load, grid, _supplied(last, reading))
            self._consumers(record, reading, h, powers, shares, price)
            self._sub_consumers(record, last, reading, h, shares)
            for name, kw in reading.units.items():
                record["units"][name] = record["units"].get(name, 0.0) + kw * h
            for name, kw in reading.strings.items():
                record["strings"][name] = record["strings"].get(name, 0.0) + kw * h
            before = {pb.key: pb.soc for pb in last.batteries}
            for b in reading.batteries:
                if b.power_kw is None:
                    continue
                side = "batt_in" if b.power_kw > 0 else "batt_out"
                record[side][b.key] = record[side].get(b.key, 0.0) + abs(b.power_kw) * h
                # The SoC gained over the same charging intervals as batt_in: the day's lowest and highest SoC do not
                # belong to one charge (full at midnight, empty at dawn, half charged by a cloudy noon: #47).
                soc0 = before.get(b.key)
                if side == "batt_in" and soc0 is not None and b.soc is not None and b.soc > soc0:
                    ups = record.setdefault("soc_up", {})
                    ups[b.key] = ups.get(b.key, 0.0) + (b.soc - soc0)
            if reading.offline and reading.expected_kw:
                record["unavailable"] += reading.expected_kw * h
        if reading.day_color:
            record["color"] = reading.day_color
        if reading.next_color:
            record["color_next"] = list(reading.next_color)
        if reading.grid_kw is not None and reading.grid_kw > record.get("grid_peak", 0.0):
            record["grid_peak"] = reading.grid_kw
            record["grid_peak_at"] = local.isoformat()
        self._meters(record, reading, local)
        if reading.outdoor_c is not None:
            total, n = record.get("temp", (0.0, 0))
            record["temp"] = [round(total + reading.outdoor_c, 2), n + 1]
        if reading.wind_kmh is not None:
            # The strongest of the day, as the daily forecasts give it.
            record["wind"] = max(record.get("wind", 0.0), reading.wind_kmh)
        if reading.sun is not None and 9 <= local.hour < 17:
            total, n = record.get("sun", (0.0, 0))
            record["sun"] = [round(total + reading.sun, 3), n + 1]
        if reading.tank is not None:
            record["tank"] = round(reading.tank, 2)
        if reading.pv_kw is not None and reading.pv_kw > record["peak"]:
            record["peak"] = reading.pv_kw
            record["peak_at"] = local.isoformat()
        for b in reading.batteries:
            if b.soc is not None:
                record["soc_min"][b.key] = min(record["soc_min"].get(b.key, 101), b.soc)
                record["soc_max"][b.key] = max(record["soc_max"].get(b.key, -1), b.soc)
            if b.soh is not None:
                record["soh"][b.key] = b.soh
            if len(b.cells) > 1:
                spread = (max(b.cells) - min(b.cells)) * 1000
                record["cells_spread"][b.key] = max(record["cells_spread"].get(b.key, 0.0), spread)
                # The last voltages of the day, for each cell's 30-day curve and drift.
                record.setdefault("cells_v", {})[b.key] = [round(v, 4) for v in b.cells]
        closed = self._bucket(reading)
        if closed:
            self._night(record, self.buckets[-1], local)
        return closed

    def _meters(self, record: dict[str, Any], reading: Reading, local: datetime) -> None:
        """The water and gas used since the last index. A lower index is a new meter, or a glitch (a sensor at 0 while
        it restarts): nothing used, and the former index is kept aside in case it comes back."""
        # The first meter of a kind is known by its kind, the others by their entity too.
        values = [(kind, kind, value) for kind, (value, _unit) in reading.meters.items() if kind != "electricity"]
        values += [(kind, f"{kind}:{entity_id}", value) for (kind, entity_id), value in reading.more_meters.items()]
        for kind, name, value in values:
            if value < 0:
                continue
            last = self.indexes.get(name)
            before = self.indexes.get(f"{name}_before")
            self.indexes[name] = value
            at, self.indexes_at[name] = self.indexes_at.get(name, reading.t), reading.t
            if last is None:
                continue
            used = 0.0
            if value < last:
                self.indexes[f"{name}_before"] = max(last, before or 0.0)
            elif before is not None and value >= before:
                used = value - before
                del self.indexes[f"{name}_before"]
            else:
                used = value - last
            away = used > 0 and self._share(kind, used, at, local)
            record[kind] = record.get(kind, 0.0) + (0.0 if away else used)
            if reading.more_meters and not away:
                # Each meter apart, by its entity ("": the main one), for a home that has several.
                apart = record.setdefault("by_meter", {}).setdefault(kind, {})
                entity = name.partition(":")[2]
                apart[entity] = round(apart.get(entity, 0.0) + used, 5)
            if kind == "water" and not away:
                # Per hour, for the leaks; None: the meter was not read during that hour.
                hours = record.setdefault("water24", [None] * 24)
                hours[local.hour] = round((hours[local.hour] or 0.0) + used, 5)

    def _share(self, kind: str, used: float, at: float, local: datetime) -> bool:
        """What was used since the index was read, days ago, shared between these days; False when it was read lately.

        Put on the day it came back, it would look like an unusual use, and be counted again for the missing days."""
        since = datetime.fromtimestamp(at, local.tzinfo)
        whole = local.timestamp() - at
        if whole < GAP_SECONDS or since.date() == local.date():
            return False
        gaps = self.meter_gaps.setdefault(kind, {})
        while since < local:
            midnight = datetime.combine(since.date() + timedelta(days=1), time(), local.tzinfo)
            until = min(midnight, local)
            part = used * (until.timestamp() - since.timestamp()) / whole
            key = since.date().isoformat()
            gaps[key] = round(gaps.get(key, 0.0) + part, 5)
            since = until
        return True

    @staticmethod
    def _night(record: dict[str, Any], bucket: dict[str, Any], local: datetime) -> None:
        """The night's lowest 5 minutes: the standby use, and what each consumer drew then."""
        start = datetime.fromtimestamp(bucket["t"], local.tzinfo)
        load = bucket.get("load")
        if not load or start.hour not in NIGHT_HOURS or start.date() != local.date():
            return
        night = record.get("night")
        if night is None or load < night["kw"]:
            drawn = {k[2:]: v for k, v in bucket.items() if k.startswith("c:")}
            record["night"] = {"kw": load, "c": drawn}

    @staticmethod
    def _consumers(
        record: dict[str, Any],
        reading: Reading,
        h: float,
        powers: dict[str, float],
        shares: tuple[float, float],
        price: float | None,
    ) -> None:
        """Each consumer's energy, its solar part and its cost: [kWh, solar kWh, EUR] per day.

        On the main meter a consumer gets the solar share of the home at that moment (what the grid did not
        supply), or what is left of it once the home is served (two meters in a row, #154); on a separate meter it
        gets none, and its energy is bought apart: added to the day's import.
        A consumer's own price replaces the contract's for the kWh it draws, in the bill and the savings.
        ``running``: [kWh, hours] while it draws more than its standby, for the power it runs at.
        """
        if not reading.consumers:
            return
        days = record.setdefault("consumers", {})
        for key, kw in powers.items():
            c = reading.consumers[key]
            solar = 0.0 if c.separate_meter else kw * shares[c.after_home]
            drawn = (kw - solar) * h
            own = c.price if c.price is not None else price
            row = days.setdefault(key, [0.0, 0.0, 0.0])
            row[0] += kw * h
            row[1] += solar * h
            if kw >= RUNNING_KW:
                run = record.setdefault("running", {}).setdefault(key, [0.0, 0.0])
                run[0] += kw * h
                run[1] += h
            if own is not None:
                row[2] += drawn * own
            if c.separate_meter:
                record["import"] += drawn
            if price is None:
                # The home's price is not known yet: what the first one will value, and what already has its own.
                waiting = record["unpriced"]
                if own is None:
                    mine = waiting.setdefault("consumers", {})
                    mine[key] = mine.get(key, 0.0) + drawn
                    if c.separate_meter:
                        waiting["import_eur"] += drawn
                    continue
                for name, kwh in (("import_eur", drawn), ("load_eur", kw * h), ("self_eur", solar * h)):
                    if not (c.separate_meter and name == "import_eur"):
                        waiting[name] -= kwh
                    known = waiting.setdefault("known", {})
                    known[name] = known.get(name, 0.0) + kwh * own
                continue
            if c.separate_meter:
                record["import_eur"] = record.get("import_eur", 0.0) + drawn * own
                record["load_eur"] = record.get("load_eur", 0.0) + kw * h * (own - price)
            elif c.price is not None:
                # Same meter, own price: its kWh from the grid, and those the sun spared it, at its price.
                record["import_eur"] = record.get("import_eur", 0.0) + drawn * (own - price)
                record["load_eur"] = record.get("load_eur", 0.0) + kw * h * (own - price)
                record["self_eur"] = record.get("self_eur", 0.0) + solar * h * (own - price)

    def _value_unpriced(self, price: float) -> None:
        """The energy counted while the price was unknown, valued now that there is one."""
        for record in list(self.days.values()):
            if not (waiting := record.pop("unpriced", None)):
                continue
            known = waiting.get("known", {})
            for name in ("import_eur", "load_eur", "self_eur"):
                record[name] = record.get(name, 0.0) + waiting[name] * price + known.get(name, 0.0)
            for key, kwh in waiting.get("consumers", {}).items():
                record["consumers"][key][2] += kwh * price

    @staticmethod
    def _sub_consumers(
        record: dict[str, Any], last: Reading, reading: Reading, h: float, shares: tuple[float, float]
    ) -> None:
        """The energy of the devices counted inside a consumer, and its solar part: [kWh, solar kWh] per day. In no
        total nor bill: their parent's row has them already."""
        if not reading.sub_consumers:
            return
        days = record.setdefault("sub_consumers", {})
        for key, kw in _powers(last.sub_consumers, reading.sub_consumers).items():
            row = days.setdefault(key, [0.0, 0.0])
            row[0] += kw * h
            c = reading.sub_consumers[key]
            row[1] += 0.0 if c.separate_meter else kw * shares[c.after_home] * h

    def _bucket(self, reading: Reading) -> bool:
        start = reading.t // BUCKET_SECONDS * BUCKET_SECONDS
        closed = False
        if self._open and self._open["t"] != start:
            self.buckets.append(_close(self._open))
            del self.buckets[:-BUCKETS_KEPT]
            self._open = None
            closed = True
        if self._open is None:
            self._open = {"t": start, "n": 0, "sum": {}}
        acc = self._open
        acc["n"] += 1
        values = {
            "pv": reading.pv_kw,
            "load": reading.load_kw,
            "grid": reading.grid_kw,
            "batt": reading.battery_kw if reading.batteries else None,
            "exp": reading.expected_kw,
            "cs": reading.clearsky_kw,
        }
        # The fleet's charge, weighted by capacity; a plain mean when a capacity is unknown, so that the charge
        # curve still shows for a battery that reports none (#34).
        socs = [b for b in reading.batteries if b.soc is not None]
        if socs:
            if all(b.capacity_kwh for b in socs):
                cap = sum(b.capacity_kwh for b in socs)
                values["soc"] = sum(b.soc * b.capacity_kwh for b in socs) / cap
            else:
                values["soc"] = sum(b.soc for b in socs) / len(socs)
        for b in reading.batteries:
            if b.soc is not None:
                values[f"soc:{b.key}"] = b.soc
        for key, c in reading.consumers.items():
            values[f"c:{key}"] = c.kw
        # Entities without a fresh value during the bucket, for the data quality of the last 24 hours.
        if reading.stale:
            acc.setdefault("stale", set()).update(reading.stale)
        for k, v in values.items():
            if v is not None:
                s = acc["sum"].setdefault(k, [0.0, 0])
                s[0] += v
                s[1] += 1
        return closed

    def today_buckets(self, day_start: float) -> list[dict[str, Any]]:
        rows = [b for b in self.buckets if b["t"] >= day_start]
        if self._open and self._open["t"] >= day_start:
            rows.append(_close(self._open))
        return rows


def _close(acc: dict[str, Any]) -> dict[str, Any]:
    row: dict[str, Any] = {"t": acc["t"]}
    for k, (total, n) in acc["sum"].items():
        row[k] = round(total / n, 4)
    if acc.get("stale"):
        row["stale"] = sorted(acc["stale"])
    return row


def _powers(before: dict[str, ConsumerReading], now: dict[str, ConsumerReading]) -> dict[str, float]:
    """The mean power of each consumer between two readings, kW."""
    out = {}
    for key, c in now.items():
        prev = before.get(key)
        if (kw := _avg(prev.kw if prev else None, c.kw)) is not None:
            out[key] = max(kw, 0.0)
    return out


def _supplied(last: Reading, reading: Reading) -> float | None:
    """What the panels and the battery could give between two readings, kW; None when one of them does not tell."""
    pv = _avg(last.pv_kw, reading.pv_kw)
    if pv is None or any(b.power_kw is None for b in reading.batteries):
        return None
    # Of the battery, only what it gives counts, not its charge.
    return max(pv, 0.0) + max(-last.battery_kw, -reading.battery_kw, 0.0)


def _solar_shares(
    powers: dict[str, float], reading: Reading, load: float | None, grid: float | None, supplied: float | None
) -> tuple[float, float]:
    """What the grid did not supply behind the main meter, from 0 to 1: to the home, and to the consumers the home
    comes before (two meters in a row: the sun and the battery serve the home first, then these, #154).

    Never more than the panels and the battery gave (``supplied``): the sensors of the home and of the grid do not
    answer at the same moment, and what is between them at night is not solar (#173)."""
    main = (load or 0.0) - sum(kw for key, kw in powers.items() if reading.consumers[key].separate_meter)
    if main <= 0.01:
        return 0.0, 0.0
    after = min(sum(kw for key, kw in powers.items() if reading.consumers[key].after_home), main)
    own = min(max(main - max(grid or 0.0, 0.0), 0.0), main)
    if supplied is not None:
        own = min(own, supplied)
    home = main - after
    return min(own / home, 1.0) if home > 0.01 else 0.0, max(own - home, 0.0) / after if after > 0.01 else 0.0


def _avg(a: float | None, b: float | None) -> float | None:
    if a is None and b is None:
        return None
    if a is None:
        return b
    if b is None:
        return a
    return (a + b) / 2
