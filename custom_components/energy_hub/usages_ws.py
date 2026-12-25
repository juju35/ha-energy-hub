"""The websocket commands of the journal of uses: for administrators only, it says when people wash and eat."""

from __future__ import annotations

from typing import Any

import voluptuous as vol
from homeassistant.components import websocket_api
from homeassistant.config_entries import ConfigEntryState
from homeassistant.core import HomeAssistant, callback
from homeassistant.helpers import config_validation as cv

from .const import CONF_USAGES, DOMAIN
from .journal import ANSWERS

DAYS = vol.All(vol.Coerce(int), vol.Range(min=1, max=366))


def _entry(hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]):
    entry = next((e for e in hass.config_entries.async_entries(DOMAIN) if e.state is ConfigEntryState.LOADED), None)
    if entry is None:
        connection.send_error(msg["id"], "not_loaded", "Energy Hub is not loaded")
    return entry


@websocket_api.require_admin
@websocket_api.websocket_command(
    {
        vol.Required("type"): "energy_hub/usages",
        vol.Optional("days", default=7): DAYS,
        vol.Optional("before"): vol.Coerce(float),
    }
)
@callback
def ws_usages(hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]) -> None:
    """The journal over some days, the newest first, up to ``before`` for the older ones."""
    if entry := _entry(hass, connection, msg):
        connection.send_result(msg["id"], entry.runtime_data.tracker.payload(msg["days"], msg.get("before")))


@websocket_api.require_admin
@websocket_api.websocket_command({vol.Required("type"): "energy_hub/set_usages", vol.Required("enabled"): bool})
@callback
def ws_set_usages(hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]) -> None:
    """Turn the journal on or off. Off keeps what was recorded: clearing it is a choice of its own."""
    if entry := _entry(hass, connection, msg):
        hass.config_entries.async_update_entry(entry, options={**entry.options, CONF_USAGES: msg["enabled"]})
        entry.runtime_data.tracker.set_enabled(msg["enabled"])
        connection.send_result(msg["id"], {"enabled": msg["enabled"]})


@websocket_api.require_admin
@websocket_api.websocket_command(
    {
        vol.Required("type"): "energy_hub/edit_usages",
        vol.Exclusive("correct", "edit"): {vol.Required("id"): int, vol.Required("kind"): vol.In(ANSWERS)},
        vol.Exclusive("delete", "edit"): int,
        vol.Exclusive("clear", "edit"): True,
        vol.Exclusive("load", "edit"): {
            vol.Required("id"): int,
            vol.Optional("name"): vol.Any(None, vol.All(cv.string, vol.Length(max=60))),
            vol.Optional("entity"): vol.Any(None, cv.entity_id),
            vol.Optional("ignored", default=False): bool,
        },
        vol.Exclusive("programme", "edit"): {
            vol.Required("id"): int,
            vol.Optional("name"): vol.Any(None, vol.All(cv.string, vol.Length(max=60))),
            vol.Optional("ignored", default=False): bool,
        },
    }
)
@websocket_api.async_response
async def ws_edit_usages(hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]) -> None:
    """Say what a use was, delete one or all of them, name an appliance seen on the main meter or a
    programme."""
    if (entry := _entry(hass, connection, msg)) is None:
        return
    tracker = entry.runtime_data.tracker
    found = True
    if answer := msg.get("correct"):
        found = tracker.journal.correct(answer["id"], answer["kind"])
    elif "delete" in msg:
        found = tracker.journal.delete(msg["delete"])
    elif load := msg.get("load"):
        found = tracker.journal.name_load(load["id"], load.get("name"), load.get("entity"), load["ignored"])
    elif one := msg.get("programme"):
        found = tracker.journal.name_programme(one["id"], one.get("name"), one["ignored"])
    if not found:
        connection.send_error(msg["id"], "not_found", "No such use")
        return
    if not tracker.coordinator.demo:
        # Saved at once: what was deleted must not come back after a restart.
        await (tracker.async_clear() if msg.get("clear") else tracker.async_save())
    elif msg.get("clear"):
        tracker.journal = type(tracker.journal)()
    connection.send_result(msg["id"])


@callback
def async_setup_usages(hass: HomeAssistant) -> None:
    for command in (ws_usages, ws_set_usages, ws_edit_usages):
        websocket_api.async_register_command(hass, command)
