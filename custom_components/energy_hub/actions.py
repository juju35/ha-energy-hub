"""The actions of Energy Hub: the best time to run an appliance."""

from __future__ import annotations

from datetime import timedelta

import voluptuous as vol
from homeassistant.config_entries import ConfigEntryState
from homeassistant.core import HomeAssistant, ServiceCall, ServiceResponse, SupportsResponse, callback
from homeassistant.exceptions import ServiceValidationError
from homeassistant.helpers import config_validation as cv
from homeassistant.util import dt as dt_util

from .const import DOMAIN
from .household import best_time

BEST_TIME = "best_time"
BEST_TIME_SCHEMA = vol.Schema(
    {
        vol.Required("duration"): vol.All(
            cv.positive_time_period, vol.Range(min=timedelta(minutes=1), max=timedelta(hours=24))
        ),
        vol.Optional("energy", default=1.0): vol.All(vol.Coerce(float), vol.Range(min=0.01, max=200)),
        vol.Optional("before"): cv.time,
    }
)


@callback
def async_setup_actions(hass: HomeAssistant) -> None:
    async def handle(call: ServiceCall) -> ServiceResponse:
        entry = next((e for e in hass.config_entries.async_entries(DOMAIN) if e.state is ConfigEntryState.LOADED), None)
        data = entry.runtime_data.data if entry else None
        if data is None:
            raise ServiceValidationError(translation_domain=DOMAIN, translation_key="not_loaded")
        if not data["planner"]["slots"]:
            raise ServiceValidationError(translation_domain=DOMAIN, translation_key="no_price")
        before = None
        if (limit := call.data.get("before")) is not None:
            # The next time the clock shows it.
            now = dt_util.now()
            before = now.replace(hour=limit.hour, minute=limit.minute, second=0, microsecond=0)
            if before <= now:
                before += timedelta(days=1)
        minutes = round(call.data["duration"].total_seconds() / 60)
        return best_time(data["planner"], minutes, call.data["energy"], data["finances"]["export_price"], before)

    hass.services.async_register(
        DOMAIN, BEST_TIME, handle, schema=BEST_TIME_SCHEMA, supports_response=SupportsResponse.ONLY
    )
