"""The bills and the instalments a supplier's integration knows, for the Budget tab.

They are money matters of the household: only an administrator receives them, on request. They are in no snapshot, no
sensor and no history, and a user kept from these entities still opens the panel.
"""

from __future__ import annotations

import math
from datetime import date, timedelta
from typing import Any

import voluptuous as vol
from homeassistant.components import websocket_api
from homeassistant.core import HomeAssistant, State, callback
from homeassistant.util import dt as dt_util

from .sources import Installation

# How sure the integration is of a figure, and the total of the year before over the same periods.
QUALITY = "reliability"
REFERENCE = "reference_total"
STATUSES = ("paid", "upcoming", "unconfirmed", "excluded")


DATES = ("next_payment_date", "invoice_date", "billed_start", "billed_end")
WORDS = ("forecast_price_source",)


def _finite(value: Any) -> float | None:
    try:
        number = float(value)
    except (TypeError, ValueError):
        return None
    return number if math.isfinite(number) else None


def _value(what: str, state: State | None) -> float | str | None:
    """A date, a word or a number, as ``what`` calls for; None when the entity gives something else or nothing."""
    if state is None or state.state in ("unknown", "unavailable", ""):
        return None
    if what in DATES:
        day = dt_util.parse_date(state.state)
        return day.isoformat() if day else None
    return state.state if what in WORDS else _finite(state.state)


def _schedule(state: State | None) -> list[list[Any]]:
    """The instalments as [day, amount, status], those that can be read."""
    rows = state.attributes.get("schedule") if state is not None else None
    out = []
    for row in rows if isinstance(rows, list) else []:
        try:
            day, amount, status = date.fromisoformat(row["date"]), _finite(row["amount"]), row["status"]
        except (KeyError, TypeError, ValueError):
            continue
        if amount is None:
            continue
        out.append([day.isoformat(), amount, status if status in STATUSES else "unconfirmed"])
    return sorted(out)


def payload(hass: HomeAssistant, inst: Installation) -> list[dict[str, Any]]:
    """For each meter with bills: what each entity says, None for what it does not know."""
    meters = []
    for statistic_id, source in inst.suppliers.items():
        states = {what: hass.states.get(entity_id) for what, entity_id in source.invoices.items()}
        values = {what: _value(what, state) for what, state in states.items()}
        if all(v is None for v in values.values()):
            continue
        said = {what: state.attributes for what, state in states.items() if state is not None}
        meters.append(
            {
                "name": inst.meter_names.get(statistic_id, statistic_id),
                **values,
                "schedule": _schedule(states.get("plan_total")),
                # The figures the integration could only estimate, and last year's totals over the same periods.
                "estimated": [what for what, a in said.items() if a.get(QUALITY) not in (None, "confirmed")],
                "references": {what: v for what, a in said.items() if (v := _finite(a.get(REFERENCE)))},
            }
        )
    return meters


def demo(today: date) -> list[dict[str, Any]]:
    """The bills of the demo home."""
    due = [(today.replace(day=8) + timedelta(days=30 * n)).replace(day=8) for n in range(-6, 4)]
    schedule = [[d.isoformat(), 42.0, "paid" if d <= today else "upcoming"] for d in due]
    ahead = [row for row in schedule if row[2] == "upcoming"]
    paid = 42.0 * (len(schedule) - len(ahead))
    end = today - timedelta(days=107)
    return [
        {
            "name": "Demo",
            "next_payment": 42.0,
            "next_payment_date": ahead[0][0],
            "plan_total": 420.0,
            "plan_paid": paid,
            "plan_future": 420.0 - paid,
            "invoice_amount": 224.3,
            "invoice_date": (end + timedelta(days=3)).isoformat(),
            "billed_start": (end - timedelta(days=184)).isoformat(),
            "billed_end": end.isoformat(),
            "billed_volume": 53.0,
            "billed_index": 611.0,
            "billed_volume_delta": -0.2,
            "invoice_price": 4.2321,
            "estimated_variable_price": 3.81,
            "invoice_delta": 1.4,
            "forecast_price_source": "confirmed_bill",
            "invoiced_year": 437.1,
            "invoiced_previous_year": 421.8,
            "billed_year": 104.0,
            "billed_previous_year": 102.0,
            "billed_price_year": 4.2029,
            "billed_price_previous_year": 4.1353,
            "billed_price_change": 1.63,
            "schedule": schedule,
            "estimated": [],
            "references": {"invoiced_year": 421.8, "billed_year": 102.0},
        }
    ]


@websocket_api.require_admin
@websocket_api.websocket_command({vol.Required("type"): "energy_hub/invoices"})
@callback
def ws_invoices(hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]) -> None:
    from . import _coordinator  # noqa: PLC0415

    if (hub := _coordinator(hass)) is None:
        connection.send_error(msg["id"], "not_loaded", "Energy Hub is not loaded")
        return
    meters = demo(dt_util.now().date()) if hub.demo else payload(hass, hub.installation)
    connection.send_result(msg["id"], {"meters": meters})


@callback
def async_setup_invoices(hass: HomeAssistant) -> None:
    websocket_api.async_register_command(hass, ws_invoices)
