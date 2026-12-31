"""Energy Hub: solar production, self-consumption, batteries, panel efficiency and production losses, in one panel."""

from __future__ import annotations

import hashlib
import json
import logging
from collections.abc import Callable
from functools import partial
from pathlib import Path
from typing import Any

import voluptuous as vol
from homeassistant.auth.permissions.const import POLICY_READ
from homeassistant.components import frontend, panel_custom, websocket_api
from homeassistant.components.frontend import add_extra_js_url
from homeassistant.components.http import StaticPathConfig
from homeassistant.config_entries import SOURCE_IMPORT, ConfigEntryState
from homeassistant.const import Platform
from homeassistant.core import HassJob, HomeAssistant, callback
from homeassistant.exceptions import Unauthorized
from homeassistant.helpers import config_validation as cv
from homeassistant.helpers.dispatcher import async_dispatcher_connect, async_dispatcher_send
from homeassistant.helpers.event import async_call_later
from homeassistant.helpers.typing import ConfigType

from . import contracts, household, views
from .actions import async_setup_actions
from .config import HOUSEHOLD_SCHEMA, INSTALLATION_SCHEMA, ROLES, YAML_SCHEMA, entity_ids, parse
from .const import (
    ALERT_KINDS,
    BADGE_FILENAME,
    CONF_BILLING_START_DAY,
    CONF_CONTRACTS,
    CONF_ENTITIES,
    CONF_FLOW_VIEW,
    CONF_HOUSEHOLD,
    CONF_IGNORE,
    CONF_LIVE_REFRESH,
    CONF_MUTE_ALERTS,
    CONF_PANEL_MODULES,
    CONF_PANELS,
    CONF_PHONE_HEADER,
    CONF_PLANES,
    CONF_SHOW_PANEL,
    CONF_STRINGS,
    CONF_USAGES,
    DOMAIN,
    FLOW_VIEWS,
    FRONTEND_URL,
    LIVE_REFRESH_SECONDS,
    PANEL_FILENAME,
    PANEL_ICON,
    PANEL_ICON_HOME,
    PANEL_MODULES,
    PANEL_TITLE,
    PANEL_URL_PATH,
    PHONE_HEADERS,
    UPDATE_SECONDS,
    VERSION,
)
from .coordinator import EnergyHubConfigEntry, EnergyHubCoordinator, history_store
from .invoices import async_setup_invoices
from .meter_days import async_setup_meter_days
from .simulator import async_setup_simulator
from .sources import role_entities
from .surplus_sharing import async_forget
from .usage_tracker import cycles_store, usages_store
from .usages_ws import async_setup_usages

_LOGGER = logging.getLogger(__name__)

PLATFORMS = [Platform.BINARY_SENSOR, Platform.SENSOR]
FRONTEND_DIR = Path(__file__).parent / "frontend"
PANEL_REMOVE_DELAY = 10
DATA_YAML = f"{DOMAIN}_yaml"
# Sent with the new coordinator at each (re)load: the open panels follow it.
SIGNAL_LOADED = f"{DOMAIN}_loaded"
SIGNAL_UNLOADED = f"{DOMAIN}_unloaded"

CONFIG_SCHEMA = vol.Schema({vol.Optional(DOMAIN): YAML_SCHEMA}, extra=vol.ALLOW_EXTRA)


async def async_setup(hass: HomeAssistant, config: ConfigType) -> bool:
    """Serve the panel, register the websocket commands, and import the YAML block into an entry."""
    await hass.http.async_register_static_paths([StaticPathConfig(FRONTEND_URL, str(FRONTEND_DIR), True)])
    _base, badge_url = await _file_url(hass, BADGE_FILENAME)
    add_extra_js_url(hass, badge_url)
    async_setup_actions(hass)
    async_setup_usages(hass)
    async_setup_simulator(hass)
    async_setup_meter_days(hass)
    async_setup_invoices(hass)
    websocket_api.async_register_command(hass, ws_snapshot)
    websocket_api.async_register_command(hass, ws_subscribe)
    websocket_api.async_register_command(hass, ws_settings)
    websocket_api.async_register_command(hass, ws_set_entities)
    websocket_api.async_register_command(hass, ws_set_phone_header)
    websocket_api.async_register_command(hass, ws_set_flow_view)
    websocket_api.async_register_command(hass, ws_set_live_refresh)
    websocket_api.async_register_command(hass, ws_set_panel_modules)
    websocket_api.async_register_command(hass, ws_set_installation)
    websocket_api.async_register_command(hass, ws_set_household)
    websocket_api.async_register_command(hass, ws_mute_alerts)
    websocket_api.async_register_command(hass, ws_rebuild_history)
    if DOMAIN in config:
        # Kept unvalidated: config.parse validates it again with the entry's options.
        hass.data[DATA_YAML] = dict(config[DOMAIN])
        if not hass.config_entries.async_entries(DOMAIN):
            hass.async_create_task(
                hass.config_entries.flow.async_init(DOMAIN, context={"source": SOURCE_IMPORT}, data={})
            )
    return True


async def _file_url(hass: HomeAssistant, filename: str) -> tuple[str, str]:
    """Base URL of a frontend file, and the same URL versioned with the file's hash for the browser cache."""
    path = FRONTEND_DIR / filename
    digest = await hass.async_add_executor_job(
        lambda: hashlib.md5(path.read_bytes(), usedforsecurity=False).hexdigest()[:8]
    )
    base_url = f"{FRONTEND_URL}/{filename}"
    return base_url, f"{base_url}?v={digest}"


async def async_setup_entry(hass: HomeAssistant, entry: EnergyHubConfigEntry) -> bool:
    cfg = parse(hass.data.get(DATA_YAML), dict(entry.options))
    coordinator = EnergyHubCoordinator(hass, entry, cfg)
    entry.async_on_unload(coordinator.tracker.stop)
    entry.async_on_unload(coordinator.stop_live)
    await coordinator.async_setup()
    await coordinator.async_config_entry_first_refresh()
    coordinator.applied_options = _applied(entry)
    entry.runtime_data = coordinator
    await hass.config_entries.async_forward_entry_setups(entry, PLATFORMS)
    entry.async_on_unload(entry.add_update_listener(_async_reload))
    await _async_update_panel(hass, entry)
    entry.async_on_unload(coordinator.async_add_listener(partial(_async_update_icon, hass, entry)))
    coordinator.async_start_rebuild()
    async_dispatcher_send(hass, SIGNAL_LOADED, coordinator)
    return True


async def async_unload_entry(hass: HomeAssistant, entry: EnergyHubConfigEntry) -> bool:
    unloaded = await hass.config_entries.async_unload_platforms(entry, PLATFORMS)
    if not unloaded:
        return False
    entry.runtime_data.closed = True
    await entry.runtime_data.async_shutdown()
    entry.runtime_data.tracker.stop()
    entry.runtime_data.stop_live()
    if entry.disabled_by:
        # A mere reload (a setting saved) lets them run: they are followed again right after.
        await entry.runtime_data.sharing.async_stop()
    await entry.runtime_data.async_save()
    async_dispatcher_send(hass, SIGNAL_UNLOADED, entry.runtime_data)
    async_call_later(
        hass, PANEL_REMOVE_DELAY, HassJob(partial(_async_check_panel_later, hass), cancel_on_shutdown=True)
    )
    return True


async def async_remove_entry(hass: HomeAssistant, entry: EnergyHubConfigEntry) -> None:
    """The surplus appliances are stopped; the history and the journal of uses are deleted."""
    await async_forget(hass, entry.entry_id)
    await history_store(hass, entry.entry_id).async_remove()
    await usages_store(hass, entry.entry_id).async_remove()
    await cycles_store(hass, entry.entry_id).async_remove()


# What is followed as it changes, without a reload.
LIVE_OPTIONS = (
    CONF_PHONE_HEADER,
    CONF_FLOW_VIEW,
    CONF_LIVE_REFRESH,
    CONF_PANEL_MODULES,
    CONF_USAGES,
    CONF_MUTE_ALERTS,
)


def _applied(entry: EnergyHubConfigEntry) -> dict[str, Any]:
    """The options the integration runs on: all of them but the panel's look, the journal and the
    alerts turned off."""
    return {k: v for k, v in entry.options.items() if k not in LIVE_OPTIONS}


async def _async_reload(hass: HomeAssistant, entry: EnergyHubConfigEntry) -> None:
    if hass.is_stopping or entry.runtime_data.applied_options == _applied(entry):
        return
    await hass.config_entries.async_reload(entry.entry_id)


def _loaded_entries(hass: HomeAssistant) -> list[EnergyHubConfigEntry]:
    return [e for e in hass.config_entries.async_entries(DOMAIN) if e.state is ConfigEntryState.LOADED]


def _panel_icon(entry: EnergyHubConfigEntry) -> str:
    return PANEL_ICON_HOME if entry.runtime_data.home_view else PANEL_ICON


async def _async_update_panel(hass: HomeAssistant, entry: EnergyHubConfigEntry) -> None:
    """Show the sidebar panel unless the option turns it off."""
    wanted = entry.runtime_data.cfg.show_panel
    registered = PANEL_URL_PATH in hass.data.get(frontend.DATA_PANELS, {})
    if wanted and not registered:
        _base, url = await _file_url(hass, PANEL_FILENAME)
        await panel_custom.async_register_panel(
            hass,
            frontend_url_path=PANEL_URL_PATH,
            webcomponent_name="energy-hub-panel",
            sidebar_title=PANEL_TITLE,
            sidebar_icon=_panel_icon(entry),
            module_url=url,
            require_admin=False,
            config={"version": VERSION},
        )
    elif not wanted and registered:
        frontend.async_remove_panel(hass, PANEL_URL_PATH)
    elif registered:
        _async_update_icon(hass, entry)


@callback
def _async_update_icon(hass: HomeAssistant, entry: EnergyHubConfigEntry) -> None:
    """Follow the view (solar panels found later, ``view`` changed): the icon alone, the panel stays registered."""
    icon = _panel_icon(entry)
    panel = hass.data.get(frontend.DATA_PANELS, {}).get(PANEL_URL_PATH)
    if panel is not None and panel.sidebar_icon != icon:
        panel.sidebar_icon = icon
        hass.bus.async_fire(frontend.EVENT_PANELS_UPDATED)


@callback
def _async_check_panel_later(hass: HomeAssistant, _now: Any) -> None:
    if not _loaded_entries(hass) and PANEL_URL_PATH in hass.data.get(frontend.DATA_PANELS, {}):
        frontend.async_remove_panel(hass, PANEL_URL_PATH)


def _coordinator(hass: HomeAssistant) -> EnergyHubCoordinator | None:
    entries = _loaded_entries(hass)
    return entries[0].runtime_data if entries else None


def _check_read(connection: websocket_api.ActiveConnection, coordinator: EnergyHubCoordinator) -> None:
    """The figures are drawn from all the entities together: a user kept from one of them is refused."""
    permissions = connection.user.permissions
    if permissions.access_all_entities(POLICY_READ):
        return
    ids = set(coordinator.installation.entity_ids())
    if coordinator.cfg.import_entity:
        ids.add(coordinator.cfg.import_entity)
    if coordinator.cfg.tank and (level := coordinator.cfg.tank.get("level")):
        ids.add(level)
    ids.update(d["entity"] for d in coordinator.cfg.surplus if d.get("entity"))
    for supplier in coordinator.installation.suppliers.values():
        ids.update(e for e in supplier.sync.values() if isinstance(e, str))
    ids.update(a.door for a in coordinator.tracker.appliances.values() if a.door)
    for entity_id in ids:
        if not permissions.check_entity(entity_id, POLICY_READ):
            raise Unauthorized(entity_id=entity_id, permission=POLICY_READ)


@websocket_api.websocket_command({vol.Required("type"): "energy_hub/snapshot"})
@callback
def ws_snapshot(hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]) -> None:
    """The panel's whole snapshot, once."""
    coordinator = _coordinator(hass)
    if coordinator is None or coordinator.data is None:
        connection.send_error(msg["id"], "not_loaded", "Energy Hub is not loaded")
        return
    _check_read(connection, coordinator)
    connection.send_result(msg["id"], coordinator.data)


@websocket_api.websocket_command({vol.Required("type"): "energy_hub/subscribe"})
@callback
def ws_subscribe(hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]) -> None:
    """The snapshot now, then again after every update of the coordinator (every 30 seconds)."""
    coordinator = _coordinator(hass)
    if coordinator is None:
        connection.send_error(msg["id"], "not_loaded", "Energy Hub is not loaded")
        return
    _check_read(connection, coordinator)
    stop: Callable[[], None] | None = None
    stop_live: Callable[[], None] | None = None

    @callback
    def unfollow() -> None:
        nonlocal stop, stop_live
        if stop:
            stop()
            stop = None
        if stop_live:
            stop_live()
            stop_live = None

    @callback
    def follow(followed: EnergyHubCoordinator) -> None:
        nonlocal stop, stop_live

        @callback
        def forward() -> None:
            if followed.data is not None:
                connection.send_message(websocket_api.event_message(msg["id"], followed.data))

        @callback
        def forward_live(patch: dict[str, Any]) -> None:
            connection.send_message(websocket_api.event_message(msg["id"], patch))

        unfollow()
        stop = followed.async_add_listener(forward)
        stop_live = followed.async_add_live_listener(forward_live)
        forward()

    @callback
    def reloaded(new: EnergyHubCoordinator) -> None:
        """A setting saved from another screen reloads the integration: the panel goes on with the new coordinator."""
        try:
            _check_read(connection, new)
        except Unauthorized:
            unfollow()
            return
        follow(new)

    @callback
    def unloaded(gone: EnergyHubCoordinator) -> None:
        if gone is coordinator:
            unfollow()

    unsub = async_dispatcher_connect(hass, SIGNAL_LOADED, reloaded)
    unsub_unload = async_dispatcher_connect(hass, SIGNAL_UNLOADED, unloaded)

    @callback
    def close() -> None:
        unsub()
        unsub_unload()
        unfollow()

    connection.subscriptions[msg["id"]] = close
    connection.send_result(msg["id"])
    follow(coordinator)


@websocket_api.websocket_command({vol.Required("type"): "energy_hub/settings"})
@callback
def ws_settings(hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]) -> None:
    """What the Settings tab shows: the YAML in use (rebuilt from the configuration) and the entry's options."""
    coordinator = _coordinator(hass)
    if coordinator is None:
        connection.send_error(msg["id"], "not_loaded", "Energy Hub is not loaded")
        return
    _check_read(connection, coordinator)
    payload = {
        **settings_payload(
            coordinator.cfg,
            coordinator.installation,
            yaml_configured=DATA_YAML in hass.data,
            show_panel=coordinator.config_entry.options.get(CONF_SHOW_PANEL, True),
            notify=coordinator.notify_target,
        ),
        CONF_PHONE_HEADER: coordinator.config_entry.options.get(CONF_PHONE_HEADER, "normal"),
        CONF_FLOW_VIEW: coordinator.config_entry.options.get(CONF_FLOW_VIEW, "detailed"),
        CONF_LIVE_REFRESH: coordinator.config_entry.options.get(CONF_LIVE_REFRESH, UPDATE_SECONDS),
    }
    if not connection.user.is_admin:
        for secret_key in (
            "yaml",
            "notify",
            "notify_auto",
            "excluded",
            "budget",
            "budgets",
            "contracts",
            "power_contracts",
            "found_prices",
            "installation",
        ):
            payload.pop(secret_key, None)
    connection.send_result(msg["id"], payload)


@callback
def _ws_set_live_option(
    hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any], key: str
) -> None:
    """Save a panel display option; the integration keeps running."""
    entries = _loaded_entries(hass)
    if not entries:
        connection.send_error(msg["id"], "not_loaded", "Energy Hub is not loaded")
        return
    choice = {key: msg[key]}
    hass.config_entries.async_update_entry(entries[0], options={**entries[0].options, **choice})
    connection.send_result(msg["id"], choice)


@websocket_api.require_admin
@websocket_api.websocket_command(
    {vol.Required("type"): "energy_hub/set_phone_header", vol.Required(CONF_PHONE_HEADER): vol.In(PHONE_HEADERS)}
)
@callback
def ws_set_phone_header(hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]) -> None:
    """Save the panel's header on phones; the integration keeps running."""
    _ws_set_live_option(hass, connection, msg, CONF_PHONE_HEADER)


@websocket_api.require_admin
@websocket_api.websocket_command(
    {vol.Required("type"): "energy_hub/set_flow_view", vol.Required(CONF_FLOW_VIEW): vol.In(FLOW_VIEWS)}
)
@callback
def ws_set_flow_view(hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]) -> None:
    """Save the Overview's default energy flow view; the integration keeps running."""
    _ws_set_live_option(hass, connection, msg, CONF_FLOW_VIEW)


@websocket_api.require_admin
@websocket_api.websocket_command(
    {
        vol.Required("type"): "energy_hub/set_live_refresh",
        vol.Required(CONF_LIVE_REFRESH): vol.In(LIVE_REFRESH_SECONDS),
    }
)
@callback
def ws_set_live_refresh(hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]) -> None:
    """Save the panel's live refresh interval; the integration keeps running."""
    entries = _loaded_entries(hass)
    if not entries:
        connection.send_error(msg["id"], "not_loaded", "Energy Hub is not loaded")
        return
    seconds = msg[CONF_LIVE_REFRESH]
    hass.config_entries.async_update_entry(entries[0], options={**entries[0].options, CONF_LIVE_REFRESH: seconds})
    entries[0].runtime_data.set_live_refresh(seconds)
    connection.send_result(msg["id"], {CONF_LIVE_REFRESH: seconds})


@websocket_api.require_admin
@websocket_api.websocket_command(
    {
        vol.Required("type"): "energy_hub/set_panel_modules",
        vol.Required(CONF_PANEL_MODULES): vol.Any(None, vol.All([vol.In(PANEL_MODULES)], vol.Unique())),
    }
)
@websocket_api.async_response
async def ws_set_panel_modules(
    hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]
) -> None:
    """Choose the tabs of the household, in their order. An empty list keeps only Overview and Settings; null restores
    the detection."""
    entries = _loaded_entries(hass)
    if not entries:
        connection.send_error(msg["id"], "not_loaded", "Energy Hub is not loaded")
        return
    entry = entries[0]
    options = dict(entry.options)
    if msg[CONF_PANEL_MODULES] is None:
        options.pop(CONF_PANEL_MODULES, None)
    else:
        options[CONF_PANEL_MODULES] = msg[CONF_PANEL_MODULES]
    if hass.config_entries.async_update_entry(entry, options=options):
        # At once, not debounced: the panel gets its new tabs before the answer
        await entry.runtime_data.async_refresh()
    connection.send_result(msg["id"], {CONF_PANEL_MODULES: options.get(CONF_PANEL_MODULES)})


@websocket_api.require_admin
@websocket_api.websocket_command(
    {
        vol.Required("type"): "energy_hub/set_entities",
        vol.Required("roles"): {vol.In(ROLES): vol.Any(None, cv.entity_id, [cv.entity_id])},
    }
)
@websocket_api.async_response
async def ws_set_entities(hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]) -> None:
    """Save the entities chosen for each role in the entry's options; the integration reloads."""
    entries = _loaded_entries(hass)
    if not entries:
        connection.send_error(msg["id"], "not_loaded", "Energy Hub is not loaded")
        return
    entry = entries[0]
    chosen = {role: ids for role, value in msg["roles"].items() if (ids := entity_ids(value))}
    options = dict(entry.options)
    if chosen:
        options[CONF_ENTITIES] = chosen
    else:
        options.pop(CONF_ENTITIES, None)
    hass.config_entries.async_update_entry(entry, options=options)
    connection.send_result(msg["id"], {"roles": chosen})


@websocket_api.require_admin
@websocket_api.websocket_command({vol.Required("type"): "energy_hub/set_installation", **INSTALLATION_SCHEMA})
@websocket_api.async_response
async def ws_set_installation(
    hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]
) -> None:
    """Save the planes, strings and panels declared from the Settings tab; the integration reloads.

    A list in the message replaces the YAML's for that key; an empty list removes the key, so the YAML (or the
    detection) speaks again. The update listener reloads the entry: the sensors follow the new declaration.
    """
    entries = _loaded_entries(hass)
    if not entries:
        connection.send_error(msg["id"], "not_loaded", "Energy Hub is not loaded")
        return
    entry = entries[0]
    options = dict(entry.options)
    for key in (CONF_PLANES, CONF_STRINGS, CONF_PANELS):
        if key not in msg:
            continue
        values = msg[key] or []
        if values:
            options[key] = values
        else:
            options.pop(key, None)
    # A detected string or panel removed from the Settings tab: its entities are left out, or the detection would
    # bring it back at the reload (#41). A unit declared again with one of them takes it back out of the list.
    ignored = set(options.get(CONF_IGNORE) or []) | set(msg.get(CONF_IGNORE) or [])
    ignored -= {
        u.get(attr) for key in (CONF_STRINGS, CONF_PANELS) for u in options.get(key) or [] for attr in UNIT_ENTITIES
    }
    if ignored:
        options[CONF_IGNORE] = sorted(ignored)
    else:
        options.pop(CONF_IGNORE, None)
    hass.config_entries.async_update_entry(entry, options=options)
    connection.send_result(
        msg["id"], {key: list(entry.options.get(key) or []) for key in (CONF_PLANES, CONF_STRINGS, CONF_PANELS)}
    )


@websocket_api.require_admin
@websocket_api.websocket_command({vol.Required("type"): "energy_hub/set_household", **HOUSEHOLD_SCHEMA})
@callback
def ws_set_household(hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]) -> None:
    """Save the prices of the water and the gas, the budgets, the contracts, the people, the bill's first day;
    reloads.

    Only the keys of the message change. None, or no budget at all, forgets the choice. What the YAML says is refused:
    it would be saved without ever being used."""
    entries = _loaded_entries(hass)
    if not entries:
        connection.send_error(msg["id"], "not_loaded", "Energy Hub is not loaded")
        return
    entry = entries[0]
    locked = entry.runtime_data.cfg.locked
    asked = {key for key in ("water", "gas", "occupants", CONF_BILLING_START_DAY) if key in msg}
    asked |= {f"{group}.{key}" for group in ("budget", CONF_CONTRACTS) for key in msg.get(group, {})}
    if held := sorted(asked & locked):
        connection.send_error(msg["id"], "yaml", f"Set in configuration.yaml: {', '.join(held)}")
        return
    saved = dict(entry.options.get(CONF_HOUSEHOLD) or {})
    kept = ("water", "gas", "budget", CONF_CONTRACTS, "occupants", CONF_BILLING_START_DAY)
    saved |= {key: msg[key] for key in kept if key in msg}
    saved = {key: value for key, value in saved.items() if value}
    options = {k: v for k, v in entry.options.items() if k != CONF_HOUSEHOLD}
    hass.config_entries.async_update_entry(entry, options=options | ({CONF_HOUSEHOLD: saved} if saved else {}))
    connection.send_result(msg["id"], saved)


@websocket_api.require_admin
@websocket_api.websocket_command(
    {
        vol.Required("type"): "energy_hub/mute_alerts",
        vol.Required("kinds"): vol.All([vol.In(ALERT_KINDS)], vol.Unique()),
    }
)
@websocket_api.async_response
async def ws_mute_alerts(hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]) -> None:
    """Choose the alerts turned off: neither shown nor notified."""
    entries = _loaded_entries(hass)
    if not entries:
        connection.send_error(msg["id"], "not_loaded", "Energy Hub is not loaded")
        return
    entry = entries[0]
    if CONF_MUTE_ALERTS in entry.runtime_data.cfg.locked:
        connection.send_error(msg["id"], "yaml", "Set in configuration.yaml: mute_alerts")
        return
    options = {k: v for k, v in entry.options.items() if k != CONF_MUTE_ALERTS}
    if msg["kinds"]:
        options[CONF_MUTE_ALERTS] = sorted(msg["kinds"])
    if hass.config_entries.async_update_entry(entry, options=options):
        # At once, not debounced: the panel gets its alerts before the answer
        await entry.runtime_data.async_refresh()
    connection.send_result(msg["id"], {"kinds": options.get(CONF_MUTE_ALERTS, [])})


@websocket_api.require_admin
@websocket_api.websocket_command({vol.Required("type"): "energy_hub/rebuild_history"})
@websocket_api.async_response
async def ws_rebuild_history(
    hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]
) -> None:
    """Rebuild the days Energy Hub did not record from the recorder's long-term statistics (#71)."""
    coordinator = _coordinator(hass)
    if coordinator is None:
        connection.send_error(msg["id"], "not_loaded", "Energy Hub is not loaded")
        return
    if coordinator.demo:
        connection.send_error(msg["id"], "demo", "The demo has no recorder history to rebuild from")
        return
    if "recorder" not in hass.config.components:
        connection.send_error(msg["id"], "no_recorder", "The recorder is not loaded")
        return
    if coordinator.rebuilding:
        connection.send_error(msg["id"], "in_progress", "A rebuild is already running")
        return
    try:
        days = await coordinator.async_rebuild_history()
    except Exception:  # noqa: BLE001
        _LOGGER.exception("Energy Hub: history rebuild failed")
        connection.send_error(msg["id"], "rebuild_failed", "History rebuild failed")
        return
    connection.send_result(msg["id"], {"days": days})


UNIT_ENTITIES = ("power", "voltage", "current")


def _meter_yaml(kind: str, price: float, contract: dict[str, Any]) -> list[str]:
    """The price of the water or the gas, alone or with the rest of its contract."""
    if not contract:
        return [f"    {kind}: {price:g}"]
    lines = [f"    {kind}:"]
    if "price_kwh" not in contract:
        lines.append(f"      price: {price:g}")
    lines += [f"      {k}: {v:g}" for k, v in contract.items() if k != "tiers"]
    if tiers := contract.get("tiers"):
        lines.append("      tiers:")
        lines += [f"        - {{up_to: {t['up_to']:g}, price: {t['price']:g}}}" for t in tiers]
    return lines


def _unit_payload(unit) -> dict[str, Any]:
    """A declared string or panel, as the Settings tab edits it."""
    return {
        "name": unit.name,
        # Detected by the profile but not declared by the user: the panel must not write it back
        # as a declaration (that would make it count on top of the pv_power role and double count).
        "declared": bool(getattr(unit, "declared", False)),
        # Found by the detection (renamed or edited since, or not): removed from the Settings tab, its entities are
        # ignored, or the detection would bring it back at the reload (#41).
        "detected": not getattr(unit, "standalone", True),
        "kwp": unit.kwp,
        "tilt": unit.tilt,
        "azimuth": unit.azimuth,
        "power": unit.power,
        "voltage": unit.voltage,
        "current": unit.current,
        "count_in_total": unit.count_in_total,
        **({"panels": unit.panels} if unit.panels > 1 else {}),
        **({"position": unit.position} if unit.position else {}),
        "system": unit.system,
    }


def _meters_payload(inst) -> list[dict[str, str]]:
    """The water and gas meters found, and whether they are read live or once a day from the supplier."""
    out = []
    for kind in ("water", "gas"):
        live = [e for e in (inst.roles.get(f"{kind}_meter"), *inst.more_meters.get(kind, [])) if e]
        out += [{"kind": kind, "name": inst.meter_names.get(e, e), "how": "live"} for e in live]
        costs = household.supplier_costs(inst, kind)
        out += [
            {"kind": kind, "name": inst.meter_names.get(s, s), "how": "daily_cost" if costs else "daily"}
            for s in inst.meter_statistics.get(kind, [])
        ]
    return out


def settings_payload(
    cfg, inst, *, yaml_configured: bool, show_panel: bool, notify: str | None = None
) -> dict[str, Any]:
    """What the Settings tab shows: the YAML in use (rebuilt from the configuration) and the values behind it."""
    return {
        "yaml_configured": yaml_configured,
        "demo": cfg.demo,
        "show_panel": show_panel,
        "yaml": settings_yaml(cfg, inst),
        "planes": [{"kwp": p.kwp, "tilt": p.tilt, "azimuth": p.azimuth} for p in cfg.planes],
        # Whether a pv_power meter is there: without one the units are the total, so an unset count_in_total counts.
        "pv_metered": bool(role_entities(inst, "pv_power")),
        "kwp": cfg.kwp,
        # Only what the user declared: the strings and panels a profile detects on its own are the engine's business
        # (they are already counted). Listing them here turned the tab into rows nobody wrote and made a saved
        # installation look like it had gained units.
        "strings": [_unit_payload(u) for u in inst.strings if u.declared],
        "panels": [_unit_payload(u) for u in inst.units if u.declared],
        # What the profile reads on its own, kept apart from the rows above: the tab lists them so they can be
        # removed (#41), but they are not rows the user wrote and they must not be counted as declarations.
        "detected_strings": [_unit_payload(u) for u in inst.strings if not u.declared],
        "detected_panels": [_unit_payload(u) for u in inst.units if not u.declared],
        "batteries": [
            {
                "key": b.key,
                "name": b.name,
                "soc": b.soc,
                "power": b.power,
                **(
                    {"charge_power": b.charge_power, "discharge_power": b.discharge_power}
                    if b.charge_power and b.discharge_power and not b.power
                    else {}
                ),
                "capacity_kwh": b.capacity_kwh,
                "reserve": b.reserve,
                "cells": len(b.cells),
            }
            for b in inst.batteries
        ],
        "tariff": {
            "import": None if cfg.import_entity and not cfg.import_price_set else cfg.import_price,
            "export": cfg.export_price,
            "currency": cfg.currency,
            # A contract without a price in the grid (a power it is not sold at): the flat price applies.
            **({"flat": True} if views.contract(cfg, inst)["contract"] and not views.contract_offer(cfg, inst) else {}),
            # No contract, but a price given by the user (a number, or an entity).
            **({"own_price": True} if views.own_price(cfg, inst) else {}),
            # The entities that hold these prices, when they are not numbers.
            **({"import_entity": cfg.import_entity} if cfg.import_entity else {}),
            **({"export_entity": cfg.export_entity} if cfg.export_entity else {}),
        },
        "view": cfg.view,
        "budget": cfg.budget,
        "budgets": cfg.budgets,
        "occupants": cfg.occupants,
        "billing_start_day": cfg.billing_start_day,
        "contracts": {
            kind: {
                **({"price": price} if "price_kwh" not in cfg.meter_contracts.get(kind, {}) else {}),
                **cfg.meter_contracts.get(kind, {}),
            }
            for kind, price in cfg.meter_prices.items()
        },
        # The electricity's, those this home can have, and the month and the day their year starts on.
        "power_contracts": cfg.power_contracts,
        "contract_kinds": contracts.kinds_of(inst, cfg),
        "contract_year_start": list(cfg.contract_year_start),
        # The prices of the Energy dashboard, used while none is given here.
        "found_prices": inst.meter_prices,
        "gas_unit": inst.meter_units.get("gas"),
        "locked": sorted(cfg.locked),
        "tank": bool(cfg.tank),
        "meters": _meters_payload(inst),
        "installation": {
            "cost": cfg.cost,
            "subsidy": cfg.subsidy,
            "commissioned": cfg.commissioned.isoformat() if cfg.commissioned else None,
        },
        "notify": notify or cfg.notify,
        "notify_auto": bool(notify) and not cfg.notify,
    }


def _yq(value: Any) -> str:
    """Quote a string safely as a YAML double-quoted scalar."""
    return json.dumps(str(value), ensure_ascii=False)


def settings_yaml(cfg, inst) -> str:
    """A YAML block equivalent to what is in use, to copy into configuration.yaml and adjust."""
    lines = ["energy_hub:"]
    if cfg.planes:
        lines.append("  planes:")
        for p in cfg.planes:
            lines += [f"    - kwp: {p.kwp:g}", f"      tilt: {p.tilt:g}", f"      azimuth: {p.azimuth:g}"]
    if cfg.inverter_max_kw:
        lines.append(f"  inverter_max_kw: {cfg.inverter_max_kw:g}")
    if cfg.export_limit_kw:
        lines.append(f"  export_limit_kw: {cfg.export_limit_kw:g}")
    if cfg.view != "auto":
        lines.append(f"  view: {cfg.view}")
    if cfg.budgets:
        electricity = {"electricity": cfg.budget} if cfg.budget else {}
        lines += ["  budget:", *(f"    {kind}: {v:g}" for kind, v in {**electricity, **cfg.budgets}.items())]
    elif cfg.budget:
        lines.append(f"  budget: {cfg.budget:g}")
    if cfg.power_contracts:
        month, day = cfg.contract_year_start
        lines += ["  contracts:", f'    year_start: "{month:02d}-{day:02d}"']
        for kind, terms in cfg.power_contracts.items():
            lines.append(f"    {kind}:")
            lines += [f"      {key}: {_yq(v) if isinstance(v, str) else f'{v:g}'}" for key, v in terms.items()]
    if cfg.mute_alerts:
        lines.append(f"  mute_alerts: [{', '.join(sorted(cfg.mute_alerts))}]")
    if cfg.occupants:
        lines.append(f"  occupants: {cfg.occupants}")
    if cfg.billing_start_day != 1:
        lines.append(f"  billing_start_day: {cfg.billing_start_day}")
    roles = {
        k: role_entities(inst, k) for k in inst.roles if k in ROLES and not k.startswith("forecast") and k != "weather"
    }
    if roles:
        lines.append("  entities:")
        for role, ids in sorted(roles.items()):
            value = ids[0] if len(ids) == 1 else "[" + ", ".join(ids) + "]"
            lines.append(f"    {role}: {value}")
    for key, units in (("strings", cfg.strings), ("panels", cfg.panels)):
        if not units:
            continue
        lines.append(f"  {key}:")
        for u in units:
            lines.append(f"    - name: {_yq(u.name)}")
            for attr in ("power", "voltage", "current"):
                if getattr(u, attr):
                    lines.append(f"      {attr}: {getattr(u, attr)}")
            for attr in ("kwp", "tilt", "azimuth"):
                if getattr(u, attr) is not None:
                    lines.append(f"      {attr}: {getattr(u, attr):g}")
            if u.panels > 1:
                lines.append(f"      panels: {u.panels}")
            if u.position:
                lines.append(f"      position: {{row: {u.position['row']}, col: {u.position['col']}}}")
            if u.count_in_total is not None:
                lines.append(f"      count_in_total: {str(u.count_in_total).lower()}")
            if u.system:
                lines.append(f"      system: {_yq(u.system)}")
    if inst.batteries:
        lines.append("  batteries:")
        for b in inst.batteries:
            lines.append(f"    {b.key}:")
            lines.append(f"      name: {_yq(b.name)}")
            for attr in ("soc", "power"):
                if getattr(b, attr):
                    lines.append(f"      {attr}: {getattr(b, attr)}")
            if b.power and not b.charge_positive:
                lines.append("      power_sign: discharge_positive")
            if b.charge_power and b.discharge_power and not b.power:
                lines += [f"      charge_power: {b.charge_power}", f"      discharge_power: {b.discharge_power}"]
            if b.capacity_kwh:
                lines.append(f"      capacity_kwh: {b.capacity_kwh:g}")
            elif b.capacity_entity:
                lines.append(f"      capacity: {b.capacity_entity}")
            if b.remaining_energy and not b.capacity_kwh and not b.capacity_entity:
                # A "remaining" reading that does not follow the charge is the battery's size (#36); one not judged
                # yet is left to the detection, which checks it, rather than declared and trusted.
                if b.energy_left_kind == "capacity":
                    lines.append(f"      capacity: {b.remaining_energy}")
                elif b.remaining_declared or b.energy_left_kind == "remaining":
                    lines.append(f"      remaining_energy: {b.remaining_energy}")
            for attr in ("soh", "cycles", "temperature"):
                if getattr(b, attr):
                    lines.append(f"      {attr}: {getattr(b, attr)}")
            lines.append(f"      reserve: {b.reserve:g}")
            if b.cells and not b.cells_attribute:
                prefix = b.cells[0].rstrip("0123456789")
                lines.append(f"      cells: {prefix}*")
            if b.cell_temperatures:
                lines.append(f"      cell_temperatures: {b.cell_temperatures[0].rstrip('0123456789')}*")
            if b.cells_per_module:
                lines.append(f"      cells_per_module: {b.cells_per_module}")
            if b.coupling:
                lines.append(f"      coupling: {b.coupling}")
    if inst.consumers:
        lines.append("  consumers:")
        for c in inst.consumers:
            lines += [f"    {c.key}:", f"      name: {_yq(c.name)}"]
            for attr in ("power", "energy"):
                if getattr(c, attr):
                    lines.append(f"      {attr}: {getattr(c, attr)}")
            lines.append(f"      kind: {c.kind}")
            if c.power_kw is not None:
                lines.append(f"      power_kw: {c.power_kw:g}")
            if c.price_entity or c.import_price is not None:
                lines.append(f"      import_price: {c.price_entity or format(c.import_price, 'g')}")
            if c.separate_meter:
                lines.append("      separate_meter: true")
            if c.solar_after_home:
                lines.append("      solar_after_home: true")
    if cfg.surplus:
        lines.append("  surplus:")
        for d in cfg.surplus:
            lines += [f"    - entity: {d['entity']}", f"      power: {d['power']:g}"]
            if d.get("name"):
                lines.append(f"      name: {_yq(d['name'])}")
            lines.append(f"      minutes: {d['minutes']:g}")
    if cfg.tank:
        lines += [
            "  tank:",
            *(f"    {key}: {_yq(value) if isinstance(value, str) else value}" for key, value in cfg.tank.items()),
        ]
    if inst.excluded:
        lines.append("  ignore:")
        lines += [f"    - {e}" for e in sorted(inst.excluded)]
    lines += [
        "  tariff:",
        f"    import: {cfg.import_entity or format(cfg.import_price, 'g')}",
        f"    export: {cfg.export_entity or format(cfg.export_price, 'g')}",
    ]
    if contract := cfg.contract or inst.tariff.get("contract"):
        lines.append(f"    contract: {contract}")
    if kva := cfg.kva or inst.tariff.get("kva"):
        lines.append(f"    kva: {kva}")
    if cfg.offpeak:
        lines.append(f'    offpeak: "{cfg.offpeak}"')
    for kind, price in {**inst.meter_prices, **cfg.meter_prices}.items():
        lines += _meter_yaml(kind, price, cfg.meter_contracts.get(kind) or {})
    if inst.roles.get("weather"):
        lines.append(f"  weather: {inst.roles['weather']}")
    if cfg.cost or cfg.systems:
        lines.append("  installation:")
        if cfg.cost:
            lines += [f"    cost: {cfg.cost:g}", f"    subsidy: {cfg.subsidy:g}"]
            if cfg.commissioned:
                lines.append(f"    commissioned: {cfg.commissioned.isoformat()}")
        if cfg.systems:
            lines.append("    systems:")
            for name, s in cfg.systems.items():
                lines.append(f"      {_yq(name)}:")
                if s.cost:
                    lines.append(f"        cost: {s.cost:g}")
                lines.append(f"        subsidy: {s.subsidy:g}")
                if s.commissioned:
                    lines.append(f"        commissioned: {s.commissioned.isoformat()}")
    if cfg.notify:
        lines.append(f"  notify: {cfg.notify}")
    return "\n".join(lines) + "\n"
