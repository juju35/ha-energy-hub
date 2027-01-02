"""Rebuild the past days from the recorder's long-term statistics (#71).

Energy Hub only knows the days it recorded since it was added. The recorder usually knows much more: the hourly
statistics of the energy meters (solar, grid import and export, batteries) since they exist. This module reads
them and writes one daily record per missing day, so that the gains, the payback and the production per month
start from the real past instead of an extrapolation of the first days.
"""

from __future__ import annotations

import logging
from collections.abc import Callable, Iterable
from dataclasses import dataclass, field
from datetime import date, datetime, timedelta, tzinfo
from functools import lru_cache, partial
from typing import Any

from homeassistant.const import UnitOfApparentPower, UnitOfEnergy, UnitOfPower, UnitOfVolume
from homeassistant.core import HomeAssistant
from homeassistant.util import dt as dt_util
from homeassistant.util.unit_conversion import EnergyConverter, VolumeConverter

from .analytics.planning import unit_factor
from .config import HubConfig
from .const import DAYS_KEPT
from .history import METERS, History, HourTotals, meter_used, recorder_days
from .sources import ConsumerSource, Installation, has_solar, role_entities
from .views import contract_offer

_LOGGER = logging.getLogger(__name__)

# The volumes read live as m³ (litres converted).
VOLUME_FACTORS = {"L": 0.001, "m³": 1.0}
UNITS: dict[str, str] = {
    "energy": UnitOfEnergy.KILO_WATT_HOUR,
    "power": UnitOfPower.KILO_WATT,
    "volume": UnitOfVolume.CUBIC_METERS,
}
if (kva := getattr(UnitOfApparentPower, "KILO_VOLT_AMPERE", None)) is not None:
    UNITS["apparent_power"] = kva


def rebuild_start(cfg: HubConfig, today: date) -> date:
    """The first day to rebuild: the commissioning date, else as far as the history keeps days."""
    oldest = today - timedelta(days=DAYS_KEPT - 1)
    return max(cfg.commissioned, oldest) if cfg.commissioned else oldest


def needs_rebuild(history: History, cfg: HubConfig, today: date, inst: Installation | None = None) -> bool:
    """At start-up: never tried yet, the commissioning date moved before the start of the last attempt, or a solar
    source found since an attempt made without one (panels added, or an integration set up later)."""
    asked = history.rebuilt.get("start")
    found = inst is not None and any(role_entities(inst, role) for role in ("pv_energy", "pv_power"))
    if found and history.rebuilt.get("solar") is False:
        return True
    return not asked or rebuild_start(cfg, today).isoformat() < asked


def statistic_ids(inst: Installation) -> dict[str, list[str]]:
    """The statistics to read per quantity; energy meters first, the power sensors' hourly mean as a fallback.

    Solar: every solar source of the Energy dashboard when the role comes from there (two systems, two meters),
    else the role's entity — its alternatives are fallbacks for the same production, not more of it. When the live
    total adds more power sensors than there are solar meters (a second system without a meter of its own), the
    power sensors' means are added up instead, like the live readings.
    """
    ids: dict[str, list[str]] = {}
    chosen = inst.roles.get("pv_energy")
    pv = list(inst.solar_energy) if chosen and chosen in inst.solar_energy else [chosen] if chosen else []
    power = role_entities(inst, "pv_power")
    if power and (not pv or len(power) > max(len(pv), 1)):
        ids["pv_power"] = power
    elif pv:
        ids["pv"] = pv
    for key, role in (("import", "grid_import_energy"), ("export", "grid_export_energy")):
        if found := role_entities(inst, role)[:1]:
            ids[key] = found
    if inst.grid_statistics:
        ids["import"] = list(inst.grid_statistics)
    if ("import" not in ids or "export" not in ids) and (grid := role_entities(inst, "grid_power")[:1]):
        ids["grid_power"] = grid
    for b in inst.batteries:
        if b.charge_energy and b.discharge_energy:
            ids[f"in:{b.key}"] = [b.charge_energy]
            ids[f"out:{b.key}"] = [b.discharge_energy]
    for key, role in (("import_price", "tariff_price"), ("export_price", "export_price")):
        if found := role_entities(inst, role)[:1]:
            ids[key] = found
    for kind in ("water", "gas"):
        if found := role_entities(inst, METERS[kind])[:1]:
            ids[f"meter:{kind}"] = [*found, *inst.more_meters.get(kind, [])]
    return ids


def _timestamp(row: dict[str, Any]) -> float:
    start = row["start"]
    return start.timestamp() if isinstance(start, datetime) else float(start)


def hours_from_statistics(
    ids: dict[str, list[str]],
    stats: dict[str, list[dict[str, Any]]],
    *,
    grid_export_positive: bool = False,
    price_at: Callable[[datetime], float | None] | None = None,
    volume_factors: dict[str, float] | None = None,
    price_factors: dict[str, float] | None = None,
) -> dict[float, HourTotals]:
    """Hourly totals keyed by their start (UTC timestamp) from the rows of ``statistics_during_period`` (energy
    ``change``, power and price ``mean``)."""
    hours: dict[float, HourTotals] = {}

    def rows(entity_ids: Iterable[str]) -> Iterable[tuple[HourTotals, dict[str, Any]]]:
        for entity_id in entity_ids:
            for row in stats.get(entity_id, []):
                yield hours.setdefault(_timestamp(row), HourTotals()), row

    for hour, row in rows(ids.get("pv", [])):
        # Several solar meters (two systems): their energies add up.
        if row.get("change") is not None:
            hour.pv = (hour.pv or 0.0) + row["change"]
    for hour, row in rows(ids.get("pv_power", [])):
        # Several arrays: their means add up (kW over one hour: kWh).
        if row.get("mean") is not None:
            hour.pv = (hour.pv or 0.0) + max(row["mean"], 0.0)
    for hour, row in rows(ids.get("import", [])):
        if row.get("change") is not None:
            hour.grid_import = (hour.grid_import or 0.0) + row["change"]
    for hour, row in rows(ids.get("export", [])):
        if row.get("change") is not None:
            hour.grid_export = row["change"]
    for hour, row in rows(ids.get("grid_power", [])):
        # The hour's mean of a signed power: only its net side is known (an hour mixing both counts the difference).
        if (mean := row.get("mean")) is None:
            continue
        mean = -mean if grid_export_positive else mean
        if "import" not in ids:
            hour.grid_import = max(mean, 0.0)
        if "export" not in ids:
            hour.grid_export = max(-mean, 0.0)
    for key, entity_ids in ids.items():
        side, _, name = key.partition(":")
        if side == "meter":
            for hour, row in rows(entity_ids):
                if row.get("change") is not None:
                    used = row["change"] * (volume_factors or {}).get(name, 1.0)
                    hour.meters[name] = hour.meters.get(name, 0.0) + used
            continue
        if side not in ("in", "out"):
            continue
        for hour, row in rows(entity_ids):
            if row.get("change") is not None:
                (hour.batt_in if side == "in" else hour.batt_out)[name] = row["change"]
    for hour, row in rows(ids.get("import_price", [])):
        if row.get("mean") is not None:
            hour.import_price = row["mean"] * (price_factors or {}).get("import_price", 1.0)
    for hour, row in rows(ids.get("export_price", [])):
        if row.get("mean") is not None:
            hour.export_price = row["mean"] * (price_factors or {}).get("export_price", 1.0)
    if price_at is not None:
        for t, hour in hours.items():
            if hour.import_price is None:
                hour.import_price = price_at(dt_util.as_local(dt_util.utc_from_timestamp(t)))
    return hours


def _contract_price(history: History, cfg: HubConfig, inst: Installation) -> Callable[[datetime], float | None]:
    """The contract's price of an hour (the mean of its two half hours); None: the flat price."""
    offer = contract_offer(cfg, inst)

    def price_at(local: datetime) -> float | None:
        if offer is None:
            return None
        day_key = local.date().isoformat()
        prev_key = (local.date() - timedelta(days=1)).isoformat()
        colors = {k: c for k in (day_key, prev_key) if (c := (history.days.get(k) or {}).get("color"))} or None
        minute = local.hour * 60
        return (
            offer.slot_price(local.date(), minute, colors) + offer.slot_price(local.date(), minute + 30, colors)
        ) / 2

    return price_at


def _price_factors(hass: HomeAssistant, ids: dict[str, list[str]]) -> dict[str, float]:
    return {
        k: unit_factor(state.attributes.get("unit_of_measurement"))
        for k in ("import_price", "export_price")
        if k in ids and (state := hass.states.get(ids[k][0]))
    }


@lru_cache(maxsize=DAYS_KEPT * 24)
def _local_day(t: float, _zone: tzinfo) -> str:
    """The local day of an hour: asked again for each device of each hour, over years at the first reading."""
    return dt_util.as_local(dt_util.utc_from_timestamp(t)).date().isoformat()


def day_of(t: float) -> str:
    """The local day (ISO) an hour of the statistics belongs to."""
    return _local_day(t, dt_util.get_default_time_zone())


def published_days(
    hours: dict[float, HourTotals], costs: dict[str, float], price_at: Callable[[datetime], float | None]
) -> dict[str, dict[str, Any]]:
    """The days of a grid's meter known by its statistics, as ``recorder_days`` gives them, at the ``costs`` its
    integration counted when it did.

    A supplier that gives one total a day has it at the first hour: nothing tells when it was drawn. Such a day has no
    half-hour detail, and is valued at the mean price of its hours."""
    records = recorder_days(hours, dt_util.get_default_time_zone(), grid_expected=True, solar_expected=False)
    counted: dict[str, int] = {}
    prices: dict[str, list[float]] = {}
    for t, hour in hours.items():
        key = day_of(t)
        counted[key] = counted.get(key, 0) + (hour.grid_import is not None)
        if hour.import_price is not None:
            prices.setdefault(key, []).append(hour.import_price)
    for key, record in records.items():
        if counted[key] == 1:
            record.pop("imp48", None)
            known = prices.get(key, [])
            if len(known) < 2:
                midnight = dt_util.start_of_local_day(date.fromisoformat(key))
                known = [p for h in range(24) if (p := price_at(midnight.replace(hour=h))) is not None]
            record.pop("import_eur", None)
            if known:
                record["import_eur"] = round(record["import"] * sum(known) / len(known), 4)
        if key in costs:
            record["import_eur"] = costs[key]
    return records


def hour_prices(hours: dict[float, HourTotals], records: dict[str, dict[str, Any]]) -> Callable[[float], float]:
    """The price of each hour of the days published, to value what a device drew then.

    The hours' own prices give the shape (off-peak hours, a Tempo red day), scaled so that the day costs what the
    meter's integration counted: its hourly costs are too rounded to be divided. Without them: the day's mean."""
    by_day: dict[str, list[HourTotals]] = {}
    for t, hour in hours.items():
        by_day.setdefault(day_of(t), []).append(hour)
    scales: dict[str, float] = {}
    means: dict[str, float] = {}
    for key, record in records.items():
        eur, kwh = record.get("import_eur"), record["import"]
        if eur is None or kwh <= 0:
            continue
        means[key] = eur / kwh
        rows = by_day.get(key, [])
        if any(hour.import_price is None for hour in rows):
            continue
        if "imp48" in record:
            priced = sum((hour.grid_import or 0.0) * hour.import_price for hour in rows)
        else:
            priced = kwh * sum(hour.import_price for hour in rows) / len(rows)
        if priced > 0:
            scales[key] = eur / priced

    def price(t: float) -> float:
        key = day_of(t)
        if key in scales and t in hours:
            return hours[t].import_price * scales[key]
        return means.get(key, 0.0)

    return price


def devices_to_fill(inst: Installation) -> list[ConsumerSource]:
    """The consumers behind the grid's meter known by its statistics that have an energy meter of their own."""
    return [c for c in inst.consumers if c.energy and not c.separate_meter] if inst.grid_statistics else []


async def async_read_grid(
    hass: HomeAssistant, history: History, inst: Installation, cfg: HubConfig, days: int | None = None
) -> int:
    """Read the grid's meter known by statistics only (an integration imports them, a day or two late, without any
    entity) into the days before today: all of them, or the last ``days``. Returns how many days changed.

    The consumers are completed from the statistics of their own meter over the same days: what they drew before Energy
    Hub was added, or while it was stopped, would be counted in the rest of the home."""
    from homeassistant.components.recorder import get_instance  # noqa: PLC0415
    from homeassistant.components.recorder.statistics import statistics_during_period  # noqa: PLC0415

    today = dt_util.now().date()
    first = rebuild_start(cfg, today)
    if days is not None:
        first = max(first, today - timedelta(days=days))
    if first >= today:
        return 0
    ids = {k: v for k, v in statistic_ids(inst).items() if k in ("import", "import_price")}
    devices = devices_to_fill(inst)
    wanted = {e for entity_ids in ids.values() for e in entity_ids} | set(inst.grid_costs) | {c.energy for c in devices}
    stats = await get_instance(hass).async_add_executor_job(
        statistics_during_period,
        hass,
        dt_util.start_of_local_day(first),
        dt_util.start_of_local_day(today),
        wanted,
        "hour",
        UNITS,
        {"change", "mean"},
    )
    price_at = _contract_price(history, cfg, inst)
    hours = hours_from_statistics(ids, stats, price_at=price_at, price_factors=_price_factors(hass, ids))
    costs: dict[str, float] = {}
    for statistic_id in inst.grid_costs:
        _add_days(costs, stats.get(statistic_id, []))
    apart = {c.key for c in inst.consumers if c.separate_meter}
    records = published_days(hours, costs, price_at)
    changed = history.publish_grid(records, today.isoformat(), apart)
    if not records:
        return changed
    price = hour_prices(hours, records)
    used: dict[str, dict[str, list[float]]] = {}
    for c in devices:
        for row in stats.get(c.energy, []):
            if (kwh := row.get("change") or 0.0) > 0:
                t = _timestamp(row)
                key = day_of(t)
                total = used.setdefault(key, {}).setdefault(c.key, [0.0, 0.0])
                total[0] += kwh
                total[1] += kwh * (price(t) if c.import_price is None else c.import_price)
    if days is None:
        new = {c.key for c in devices} - set(history.filled)
        history.filled += sorted(new)
        # What is counted inside them was limited to what they were known to draw: read again.
        inside = {c.key for c in inst.sub_consumers if c.parent in new}
        history.sub_filled = [key for key in history.sub_filled if key not in inside]
    return max(changed, history.fill_consumers(used))


async def async_rebuild(hass: HomeAssistant, history: History, inst: Installation, cfg: HubConfig) -> int:
    """Read the recorder's statistics and write the missing days; returns how many days were written.

    The attempt is remembered (``history.rebuilt``) only once it went through with a solar source to read: a
    recorder not ready yet at start-up, or a solar meter not detected yet, gets another try at the next start.
    """
    from homeassistant.components.recorder import get_instance  # noqa: PLC0415
    from homeassistant.components.recorder.statistics import statistics_during_period  # noqa: PLC0415

    now = dt_util.now()
    today = now.date()
    first = rebuild_start(cfg, today)
    ids = statistic_ids(inst)
    solar = has_solar(cfg, inst)
    # In a home with solar panels the past needs their production; without, what the meter counted is enough.
    if not any(k in ids for k in (("pv", "pv_power") if solar else ("import", "grid_power"))):
        _LOGGER.info("Energy Hub: no %s entity to rebuild the history from the recorder", "solar" if solar else "grid")
        return 0
    written = 0
    if first < today:
        start = dt_util.start_of_local_day(first)
        end = dt_util.start_of_local_day(today)
        wanted = {e for entity_ids in ids.values() for e in entity_ids}
        stats = await get_instance(hass).async_add_executor_job(
            statistics_during_period, hass, start, end, wanted, "hour", UNITS, {"change", "mean"}
        )
        hours = hours_from_statistics(
            ids,
            stats,
            grid_export_positive=inst.signs.get("grid_power") == "export_positive",
            price_at=_contract_price(history, cfg, inst),
            volume_factors={
                k: _volume_factor(hass, ids[f"meter:{k}"][0]) for k in ("water", "gas") if f"meter:{k}" in ids
            },
            price_factors=_price_factors(hass, ids),
        )
        grid_expected = any(k in ids for k in ("import", "export", "grid_power"))
        records = recorder_days(
            hours, dt_util.get_default_time_zone(), grid_expected=grid_expected, solar_expected=solar
        )
        written = history.merge_recorder_days(records, today.isoformat())
        if inst.grid_statistics:
            await async_read_grid(hass, history, inst, cfg)
        _LOGGER.info("Energy Hub: %s past days rebuilt from the recorder's statistics (since %s)", written, first)
    history.rebuilt = {"at": now.isoformat(), "start": first.isoformat(), "days": written, "solar": solar}
    return written


def _volume_factor(hass: HomeAssistant, entity_id: str) -> float:
    """The statistics come in m³; a meter read live in another unit (gallons, cubic feet) keeps its own."""
    state = hass.states.get(entity_id)
    unit = state.attributes.get("unit_of_measurement") if state else None
    if unit in VOLUME_FACTORS or unit not in VolumeConverter.VALID_UNITS:
        return 1.0
    return VolumeConverter.convert(1.0, UnitOfVolume.CUBIC_METERS, unit)


def _add_days(days: dict[str, float], rows: list[dict[str, Any]], factor: float = 1.0) -> None:
    """Add the ``change`` of daily statistics to ``days``, by local day."""
    for row in rows:
        if (change := row.get("change")) is not None:
            key = dt_util.as_local(dt_util.utc_from_timestamp(_timestamp(row))).date().isoformat()
            days[key] = round(days.get(key, 0.0) + max(change, 0.0) * factor, 4)


async def async_read_meter_statistics(hass: HomeAssistant, history: History, inst: Installation) -> dict[str, str]:
    """Read the daily use of the meters known by statistics only (a supplier's integration imports them, a day or two
    late, without any entity) into ``history.meter_days``, and its cost into ``history.meter_costs``; returns the unit
    of each kind."""
    from homeassistant.components.recorder import get_instance  # noqa: PLC0415
    from homeassistant.components.recorder.statistics import (  # noqa: PLC0415
        get_metadata,
        statistics_during_period,
    )

    history.supplier_only = {
        kind for kind in inst.meter_statistics if not inst.roles.get(METERS[kind]) and not inst.more_meters.get(kind)
    }
    wanted = {s for kinds in (inst.meter_statistics, inst.meter_costs) for ids in kinds.values() for s in ids}
    if not wanted:
        history.meter_days, history.meter_costs = {}, {}
        return {}
    start = dt_util.start_of_local_day(dt_util.now().date() - timedelta(days=DAYS_KEPT - 1))
    recorder = get_instance(hass)
    metadata = await recorder.async_add_executor_job(partial(get_metadata, hass, statistic_ids=wanted))
    stats = await recorder.async_add_executor_job(
        statistics_during_period, hass, start, None, wanted, "day", UNITS, {"change"}
    )
    days: dict[str, dict[str, float]] = {}
    units: dict[str, str] = {}
    for kind, ids in inst.meter_statistics.items():
        found = days.setdefault(kind, {})
        for statistic_id in ids:
            unit = metadata[statistic_id][1]["unit_of_measurement"] if statistic_id in metadata else None
            if name := metadata[statistic_id][1].get("name") if statistic_id in metadata else None:
                inst.meter_names[statistic_id] = name
            units.setdefault(kind, "kWh" if unit in EnergyConverter.VALID_UNITS else "m³")
            _add_days(found, stats.get(statistic_id, []))
    costs: dict[str, dict[str, float]] = {}
    for kind, ids in inst.meter_costs.items():
        for statistic_id in ids:
            _add_days(costs.setdefault(kind, {}), stats.get(statistic_id, []))
    history.meter_days, history.meter_costs = days, costs
    return units


@dataclass(slots=True)
class OlderDays:
    """What the recorder knows of the meters and the history does not: the use and the cost of each day, by kind."""

    used: dict[str, dict[str, float]] = field(default_factory=dict)
    costs: dict[str, dict[str, float]] = field(default_factory=dict)


def first_days(history: History, inst: Installation) -> dict[str, str]:
    """The first day the history knows of each water and gas meter."""
    out = {}
    for kind in ("water", "gas"):
        known = [k for k, day in history.days.items() if day.get(kind) is not None]
        if known := [*known, *history.meter_days.get(kind, {}), *history.meter_gaps.get(kind, {})]:
            out[kind] = min(known)
    return out


async def async_read_older_days(
    hass: HomeAssistant, history: History, inst: Installation, first: dict[str, str]
) -> OlderDays:
    """The days the history has nothing of, back to the first statistic of each meter: those before its ``first`` one,
    and the holes after it (#167). They are read when the statistics of the Meters tab are asked, and not stored."""
    from homeassistant.components.recorder import get_instance  # noqa: PLC0415
    from homeassistant.components.recorder.statistics import statistics_during_period  # noqa: PLC0415

    older = OlderDays()
    if not first:
        return older
    live = statistic_ids(inst)
    # Per kind: what is read, with its factor, and where it goes.
    reads: list[tuple[str, dict[str, dict[str, float]], dict[str, float]]] = []
    for kind in first:
        meters = {e: _volume_factor(hass, e) for e in live.get(f"meter:{kind}", [])}
        reads.append((kind, older.used, meters | dict.fromkeys(inst.meter_statistics.get(kind, []), 1.0)))
        reads.append((kind, older.costs, dict.fromkeys(inst.meter_costs.get(kind, []), 1.0)))
    if not (wanted := {e for _, _, factors in reads for e in factors}):
        return older
    stats = await get_instance(hass).async_add_executor_job(
        statistics_during_period,
        hass,
        dt_util.start_of_local_day(date(2000, 1, 1)),
        dt_util.start_of_local_day(),
        wanted,
        "day",
        UNITS,
        {"change"},
    )
    for kind, into, factors in reads:
        days: dict[str, float] = {}
        for statistic_id, factor in factors.items():
            _add_days(days, stats.get(statistic_id, []), factor)
        # A day known at 0 counts as a hole: the meter may have been silent, and the statistic says the same otherwise.
        known = history.meter_costs.get(kind, {}) if into is older.costs else None
        into[kind] = {
            day: value
            for day, value in days.items()
            if (day not in known if known is not None else not meter_used(history, kind, day))
        }
    return older


def missing_sub_consumers(history: History, inst: Installation) -> dict[str, str]:
    """The energy meter of each device counted inside a consumer whose past was not read yet, by key."""
    return {c.key: c.energy for c in inst.sub_consumers if c.energy and c.key not in history.sub_filled}


async def async_fill_sub_consumers(hass: HomeAssistant, history: History, inst: Installation) -> int:
    """The past of the devices counted inside a consumer, kept since 2.4.0 only, from the statistics of their meter
    (#166); returns how many days were completed.

    Only the days their consumer is known, so that both cover the same time, and never more than it drew. The solar
    share of what is added is the consumer's that day: the statistics do not tell when the device ran."""
    if not (ids := missing_sub_consumers(history, inst)):
        return 0
    from homeassistant.components.recorder import get_instance  # noqa: PLC0415
    from homeassistant.components.recorder.statistics import statistics_during_period  # noqa: PLC0415

    start = dt_util.start_of_local_day(dt_util.now().date() - timedelta(days=DAYS_KEPT - 1))
    stats = await get_instance(hass).async_add_executor_job(
        statistics_during_period, hass, start, None, set(ids.values()), "day", UNITS, {"change"}
    )
    filled = set()
    for c in inst.sub_consumers:
        if c.key not in ids:
            continue
        days: dict[str, float] = {}
        _add_days(days, stats.get(ids[c.key], []))
        for day, kwh in days.items():
            record = history.days.get(day) or {}
            total, solar, *_ = (record.get("consumers") or {}).get(c.parent) or (0.0, 0.0)
            row = (record.get("sub_consumers") or {}).get(c.key) or [0.0, 0.0]
            added = min(kwh, total) - row[0]
            if added <= 0:
                continue
            record.setdefault("sub_consumers", {})[c.key] = [row[0] + added, row[1] + added * solar / total]
            filled.add(day)
        history.sub_filled.append(c.key)
    history.cache.clear()
    return len(filled)
