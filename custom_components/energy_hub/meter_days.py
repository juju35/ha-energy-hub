"""The water and gas of each day, for the statistics of the Meters tab: asked when the tab is opened rather than sent
with every snapshot. The panel draws the periods and works out the averages, the records and the changes from them."""

from __future__ import annotations

from datetime import date, datetime, timedelta
from typing import Any

import voluptuous as vol
from homeassistant.components import websocket_api
from homeassistant.core import HomeAssistant, callback
from homeassistant.util import dt as dt_util

from . import household
from .analytics import utilities
from .config import HubConfig
from .const import DAYS_KEPT
from .history import History, Reading, meter_used
from .sources import Installation


def _costs(
    history: History, inst: Installation, cfg: HubConfig, kind: str, days: list[date], used: list[float | None]
) -> list[float | None] | None:
    """What each day cost: as the supplier counts it, or at the price given, its subscription spread over the month.
    None without a price."""
    if kind not in cfg.meter_prices and household.supplier_costs(inst, kind):
        costs = history.meter_costs.get(kind, {})
        return [costs.get(d.isoformat()) for d in days]
    price = {**inst.meter_prices, **cfg.meter_prices}.get(kind)
    if price is None:
        return None
    contract = cfg.meter_contracts.get(kind, {})
    tiers = [(t["up_to"], t["price"]) for t in contract.get("tiers", [])]
    out: list[float | None] = []
    before = 0.0
    for day, volume in zip(days, used, strict=True):
        # The tiers start again each year.
        before = 0.0 if (day.month, day.day) == (1, 1) else before
        if volume is None:
            out.append(None)
            continue
        fixed = contract.get("subscription", 0.0) / 12 / household.month_days(day)
        out.append(utilities.tiered_cost(before, volume, price, tiers) + fixed)
        before += volume
    return out


def payload(
    history: History, inst: Installation, cfg: HubConfig, reading: Reading | None, now: datetime
) -> dict[str, Any]:
    """Each kind's use and cost by day, from the first day known up to today."""
    today = now.date()
    kinds = []
    for kind in household.KINDS:
        if not household.has_meter(inst, kind):
            continue
        days = [today - timedelta(days=n) for n in range(DAYS_KEPT - 1, -1, -1)]
        used = [meter_used(history, kind, d.isoformat()) for d in days]
        start = next((i for i, v in enumerate(used) if v is not None), None)
        if start is None:
            continue
        costs = _costs(history, inst, cfg, kind, days, used)
        kinds.append(
            {
                "kind": kind,
                "unit": inst.meter_units.get(kind)
                or (reading.meters.get(kind, (None, None))[1] if reading else None)
                or "m³",
                "late": household.by_supplier(inst, kind),
                "first": days[start].isoformat(),
                "used": [None if v is None else round(v, 4) for v in used[start:]],
                "eur": costs and [None if v is None else round(v, 4) for v in costs[start:]],
                "spread": kind in cfg.meter_prices and bool(cfg.meter_contracts.get(kind, {}).get("subscription")),
                **household.supplier_year(inst, reading, kind),
            }
        )
    return {"today": today.isoformat(), "kinds": kinds}


@websocket_api.websocket_command({vol.Required("type"): "energy_hub/meter_days"})
@callback
def ws_meter_days(hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]) -> None:
    from . import _check_read, _coordinator  # noqa: PLC0415

    if (hub := _coordinator(hass)) is None:
        connection.send_error(msg["id"], "not_loaded", "Energy Hub is not loaded")
        return
    _check_read(connection, hub)
    connection.send_result(msg["id"], payload(hub.history, hub.installation, hub.cfg, hub.reading, dt_util.now()))


@callback
def async_setup_meter_days(hass: HomeAssistant) -> None:
    websocket_api.async_register_command(hass, ws_meter_days)
