"""Rebuild the past days from the recorder's long-term statistics (#71).

Energy Hub only knows the days it recorded since it was added. The recorder usually knows much more: the hourly
statistics of the energy meters (solar, grid import and export, batteries) since they exist. This module reads
them and writes one daily record per missing day, so that the gains, the payback and the production per month
start from the real past instead of an extrapolation of the first days.
"""

from __future__ import annotations

import logging
from collections.abc import Callable, Iterable
from datetime import date, datetime, timedelta
from typing import Any

from homeassistant.const import UnitOfEnergy, UnitOfPower
from homeassistant.core import HomeAssistant
from homeassistant.util import dt as dt_util

from .config import HubConfig
from .const import DAYS_KEPT
from .history import History, HourTotals, recorder_days
from .sources import Installation, role_entities
from .views import contract_offer

_LOGGER = logging.getLogger(__name__)

UNITS = {"energy": UnitOfEnergy.KILO_WATT_HOUR, "power": UnitOfPower.KILO_WATT}


def rebuild_start(cfg: HubConfig, today: date) -> date:
    """The first day to rebuild: the commissioning date, else as far as the history keeps days."""
    oldest = today - timedelta(days=DAYS_KEPT - 1)
    return max(cfg.commissioned, oldest) if cfg.commissioned else oldest


def needs_rebuild(history: History, cfg: HubConfig, today: date) -> bool:
    """At start-up: never tried yet, or the commissioning date moved before the start of the last attempt."""
    asked = history.rebuilt.get("start")
    return not asked or rebuild_start(cfg, today).isoformat() < asked


def statistic_ids(inst: Installation) -> dict[str, list[str]]:
    """The statistics to read per quantity; energy meters first, the power sensors' hourly mean as a fallback."""
    ids: dict[str, list[str]] = {}
    for key, role in (("pv", "pv_energy"), ("import", "grid_import_energy"), ("export", "grid_export_energy")):
        if found := role_entities(inst, role)[:1]:
            ids[key] = found
    if "pv" not in ids and (power := role_entities(inst, "pv_power")):
        ids["pv_power"] = power
    if ("import" not in ids or "export" not in ids) and (grid := role_entities(inst, "grid_power")[:1]):
        ids["grid_power"] = grid
    for b in inst.batteries:
        if b.charge_energy and b.discharge_energy:
            ids[f"in:{b.key}"] = [b.charge_energy]
            ids[f"out:{b.key}"] = [b.discharge_energy]
    for key, role in (("import_price", "tariff_price"), ("export_price", "export_price")):
        if found := role_entities(inst, role)[:1]:
            ids[key] = found
    return ids


def _start(row: dict[str, Any]) -> datetime:
    start = row["start"]
    if isinstance(start, datetime):
        return dt_util.as_local(start)
    return dt_util.as_local(dt_util.utc_from_timestamp(start))


def hours_from_statistics(
    ids: dict[str, list[str]],
    stats: dict[str, list[dict[str, Any]]],
    *,
    grid_export_positive: bool = False,
    price_at: Callable[[datetime], float | None] | None = None,
) -> dict[datetime, HourTotals]:
    """Hourly totals from the rows of ``statistics_during_period`` (energy ``change``, power and price ``mean``)."""
    hours: dict[datetime, HourTotals] = {}

    def rows(entity_ids: Iterable[str]) -> Iterable[tuple[HourTotals, dict[str, Any]]]:
        for entity_id in entity_ids:
            for row in stats.get(entity_id, []):
                start = _start(row)
                yield hours.setdefault(start, HourTotals()), row

    for hour, row in rows(ids.get("pv", [])):
        if row.get("change") is not None:
            hour.pv = row["change"]
    for hour, row in rows(ids.get("pv_power", [])):
        # Several arrays: their means add up (kW over one hour: kWh).
        if row.get("mean") is not None:
            hour.pv = (hour.pv or 0.0) + max(row["mean"], 0.0)
    for hour, row in rows(ids.get("import", [])):
        if row.get("change") is not None:
            hour.grid_import = row["change"]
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
        if side not in ("in", "out"):
            continue
        for hour, row in rows(entity_ids):
            if row.get("change") is not None:
                (hour.batt_in if side == "in" else hour.batt_out)[name] = row["change"]
    for hour, row in rows(ids.get("import_price", [])):
        if row.get("mean") is not None:
            hour.import_price = row["mean"]
    for hour, row in rows(ids.get("export_price", [])):
        if row.get("mean") is not None:
            hour.export_price = row["mean"]
    if price_at is not None:
        for start, hour in hours.items():
            if hour.import_price is None:
                hour.import_price = price_at(start)
    return hours


async def async_rebuild(hass: HomeAssistant, history: History, inst: Installation, cfg: HubConfig) -> int:
    """Read the recorder's statistics and write the missing days; returns how many days were written."""
    from homeassistant.components.recorder import get_instance  # noqa: PLC0415
    from homeassistant.components.recorder.statistics import statistics_during_period  # noqa: PLC0415

    now = dt_util.now()
    today = now.date()
    first = rebuild_start(cfg, today)
    history.rebuilt = {"at": now.isoformat(), "start": first.isoformat(), "days": 0}
    ids = statistic_ids(inst)
    if not any(k in ids for k in ("pv", "pv_power")) or first >= today:
        return 0
    start = dt_util.start_of_local_day(first)
    end = dt_util.start_of_local_day(today)
    wanted = {e for entity_ids in ids.values() for e in entity_ids}
    stats = await get_instance(hass).async_add_executor_job(
        statistics_during_period, hass, start, end, wanted, "hour", UNITS, {"change", "mean"}
    )
    offer = contract_offer(cfg, inst)

    def price_at(local: datetime) -> float | None:
        """The contract's price of that hour (the mean of its two half hours); None: the flat price."""
        if offer is None:
            return None
        minute = local.hour * 60
        return (offer.slot_price(local.date(), minute) + offer.slot_price(local.date(), minute + 30)) / 2

    hours = hours_from_statistics(
        ids, stats, grid_export_positive=inst.signs.get("grid_power") == "export_positive", price_at=price_at
    )
    written = history.merge_recorder_days(recorder_days(hours), today.isoformat())
    history.rebuilt["days"] = written
    _LOGGER.info("Energy Hub: %s past days rebuilt from the recorder's statistics (since %s)", written, first)
    return written
