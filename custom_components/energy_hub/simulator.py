"""The simulator of the panel: more panels, a battery, another contract, replayed over the last year."""

from __future__ import annotations

from dataclasses import replace
from datetime import date, datetime, time, timedelta
from functools import partial
from typing import Any

import voluptuous as vol
from homeassistant.components import websocket_api
from homeassistant.config_entries import ConfigEntryState
from homeassistant.core import HomeAssistant, callback
from homeassistant.util import dt as dt_util

from . import views
from .analytics.clearsky import default_azimuth
from .analytics.simulate import MIN_DAYS, Day, Result, clearness, shapes, simulate, whole_year
from .config import HubConfig
from .const import DOMAIN
from .history import History
from .sources import Installation, has_solar

# Production days that make a month's own clearness.
OWN_DAYS = 15
TILT, AZIMUTH = 30.0, 180.0


def _r(value: float | None, digits: int = 0) -> float | None:
    return None if value is None else round(value, digits)


def _own_clearness(history: History) -> dict[int, float]:
    """What the home's own panels made of the clear sky, for the months seen long enough."""
    months: dict[int, list[tuple[float, float]]] = {}
    for key, d in history.days.items():
        if d.get("pv") and d.get("clearsky", 0) > 1:
            months.setdefault(int(key[5:7]), []).append((d["pv"], d["clearsky"]))
    return {
        m: min(max(sum(a for a, _ in rows) / sum(b for _, b in rows), 0.1), 0.95)
        for m, rows in months.items()
        if len(rows) >= OWN_DAYS
    }


def options(history: History, cfg: HubConfig, inst: Installation, today: date) -> dict[str, Any]:
    """What can be simulated: the offers, and whether enough days were recorded. A home that sells its surplus needs
    what it sold in each half hour, recorded since 2.0 only."""
    solar = has_solar(cfg, inst)
    days = _days(history, solar, today)
    current = views.contract_offer(cfg, inst)
    return {
        "days": len(days),
        "needed": MIN_DAYS,
        "solar": solar,
        "offers": [{"key": o.key, "name": o.name} for o in views.offer_list(cfg, inst)],
        "current": current.key if current else None,
    }


def _days(history: History, solar: bool, today: date) -> list[Day]:
    out = []
    for n in range(365, 0, -1):
        when = today - timedelta(days=n)
        d = history.days.get(when.isoformat()) or {}
        if not (drawn := d.get("imp48")) or not sum(drawn):
            continue
        sent = d.get("exp48")
        # Sold that day without the detail: a battery would wrongly find nothing to store.
        if solar and not sent and d.get("export", 0) > 0.1:
            continue
        out.append(Day(when, drawn, sent))
    return out


def run(
    history: History,
    cfg: HubConfig,
    inst: Installation,
    now: datetime,
    latitude: float,
    longitude: float,
    *,
    kwp: float,
    battery_kwh: float,
    offer_key: str | None,
    tilt: float,
    azimuth: float,
) -> dict[str, Any]:
    """The year as it was billed, and as it would have been."""
    today = now.date()
    base = options(history, cfg, inst, today)
    current = views.contract_offer(cfg, inst)
    chosen = next((o for o in views.offer_list(cfg, inst) if o.key == offer_key), current)
    if base["days"] < MIN_DAYS or current is None or chosen is None:
        return {**base, "result": None}
    if chosen.key != current.key and None in (chosen.subscription, current.subscription):
        # A base price known on one side only would pass for a gain: the kWh alone are compared.
        current, chosen = (replace(o, subscription=None) for o in (current, chosen))
    year = whole_year(_days(history, base["solar"], today), today)
    colors = {k: d["color"] for k, d in history.days.items() if d.get("color")}
    replay = partial(simulate, year, colors=colors, export_price=cfg.export_price)
    before = replay(current)
    same = before if chosen.key == current.key else replay(chosen)
    zone = now.tzinfo
    offsets = [round(datetime.combine(d.when, time(12), zone).utcoffset().total_seconds() / 1800) for d in year]
    after: Result = replay(
        chosen,
        kwp=kwp,
        battery_kwh=battery_kwh,
        shape=shapes(latitude, longitude, tilt, azimuth) if kwp else None,
        sky=clearness(latitude, _own_clearness(history)) if kwp else None,
        utc_offsets=offsets,
    )
    # Of a home with panels only what it still buys is known, not all it uses.
    covered = (after.direct + after.battery) / after.load if after.load and not base["solar"] else None
    order = [(today.month - 12 + i) % 12 for i in range(12)]
    return {
        **base,
        "result": {
            "before": _r(before.eur),
            "after": _r(after.eur),
            "saving": _r(before.eur - after.eur),
            "production": _r(after.production),
            "used": (
                _r(min((after.production - after.sold + same.sold) / after.production, 1.0), 3)
                if kwp and after.production > 0
                else None
            ),
            "autonomy": _r(covered, 3),
            "gains": [
                {"kind": "direct", "kwh": _r(after.direct), "eur": _r(after.direct_eur)},
                {"kind": "battery", "kwh": _r(after.battery), "eur": _r(after.battery_eur)},
                {"kind": "sold", "kwh": _r(after.sold - same.sold), "eur": _r(after.sold_eur - same.sold_eur)},
                {"kind": "contract", "kwh": None, "eur": _r(before.eur - same.eur)},
            ],
            "months": [[m + 1, *(_r(v) for v in after.months[m])] for m in order],
        },
    }


@websocket_api.websocket_command(
    {
        vol.Required("type"): "energy_hub/simulate",
        vol.Optional("kwp", default=0): vol.All(vol.Coerce(float), vol.Range(min=0, max=36)),
        vol.Optional("battery_kwh", default=0): vol.All(vol.Coerce(float), vol.Range(min=0, max=60)),
        vol.Optional("offer"): vol.Any(None, str),
        vol.Optional("tilt", default=TILT): vol.All(vol.Coerce(float), vol.Range(min=0, max=90)),
        vol.Optional("azimuth"): vol.Any(None, vol.All(vol.Coerce(float), vol.Range(min=0, max=360))),
    }
)
@websocket_api.async_response
async def ws_simulate(hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]) -> None:
    from . import _check_read  # noqa: PLC0415

    entry = next((e for e in hass.config_entries.async_entries(DOMAIN) if e.state is ConfigEntryState.LOADED), None)
    if entry is None:
        connection.send_error(msg["id"], "not_loaded", "Energy Hub is not loaded")
        return
    coordinator = entry.runtime_data
    _check_read(connection, coordinator)
    lock = coordinator._simulate_lock
    if lock.locked():
        connection.send_error(msg["id"], "in_progress", "A simulation is already running")
        return
    async with lock:
        # Shallow-copy days dict so concurrent event-loop history mutations cannot raise RuntimeError.
        history_copy = replace(coordinator.history, days=dict(coordinator.history.days))
        result = await hass.async_add_executor_job(
            partial(
                run,
                history_copy,
                coordinator.cfg,
                coordinator.installation,
                dt_util.now(),
                hass.config.latitude,
                hass.config.longitude,
                kwp=msg["kwp"],
                battery_kwh=msg["battery_kwh"],
                offer_key=msg.get("offer"),
                tilt=msg["tilt"],
                azimuth=(msg["azimuth"] if msg.get("azimuth") is not None else default_azimuth(hass.config.latitude)),
            )
        )
    connection.send_result(msg["id"], result)


@callback
def async_setup_simulator(hass: HomeAssistant) -> None:
    websocket_api.async_register_command(hass, ws_simulate)
