"""Reads the source entities every 30 seconds, keeps the history and builds the panel's snapshot."""

from __future__ import annotations

import asyncio
import logging
import math
import time
from collections.abc import Callable
from dataclasses import asdict
from datetime import date, datetime, timedelta
from functools import partial
from pathlib import Path
from typing import Any

from homeassistant.components.notify import NotifyEntityFeature
from homeassistant.config_entries import ConfigEntry
from homeassistant.const import STATE_UNAVAILABLE, STATE_UNKNOWN, UnitOfTemperature
from homeassistant.core import CoreState, HomeAssistant, State, callback
from homeassistant.exceptions import HomeAssistantError, ServiceValidationError
from homeassistant.helpers import entity_registry as er
from homeassistant.helpers.event import async_track_time_interval
from homeassistant.helpers.start import async_at_started
from homeassistant.helpers.storage import Store
from homeassistant.helpers.translation import async_get_translations
from homeassistant.helpers.update_coordinator import DataUpdateCoordinator
from homeassistant.util import dt as dt_util
from homeassistant.util.unit_conversion import TemperatureConverter

from . import demo, demo_usages, market_offers, recorder_history
from .analytics.battery import BatteryState, autonomy_hours, energy_left_kind, fleet, hours_to_full
from .analytics.clearsky import (
    CONDITION_CLOUDS,
    Plane,
    clearsky_power,
    cloud_factor,
    default_azimuth,
    measured_factor,
)
from .analytics.heating import Weather
from .analytics.planning import price_at, price_series, unit_factor
from .analytics.tariffs import normalize_color
from .analytics.usages import MAX_CYCLE_GAP
from .config import ANNOUNCED_ROLES, HOME_ROLES, MULTI_ROLES, TANK_FUELS, HubConfig, follow_gas_unit
from .const import (
    CONF_ENTITIES,
    CONF_LIVE_REFRESH,
    CONF_MUTE_ALERTS,
    CONF_PANEL_MODULES,
    CONF_USAGES,
    DOMAIN,
    EVENT_ALERT,
    LIVE_REFRESH_SECONDS,
    NOTIFY_HUB,
    STALE_SECONDS,
    STORAGE_KEY,
    STORAGE_VERSION,
    UPDATE_SECONDS,
    USER_PROFILES_DIR,
)
from .ecowatt import ecowatt_days
from .engine import build_snapshot, estimate_kwp
from .history import METERS, BatteryReading, ConsumerReading, History, Reading
from .home_view import is_home_view, published_price
from .sources import (
    DEFAULT_CAPACITY_KWH,
    PROFILES_DIR,
    BatterySource,
    ConsumerSource,
    Installation,
    ModuleSource,
    discover,
    drop_unused_units,
    has_solar,
    load_profiles,
    role_entities,
    settle_grid_statistics,
    unwired_strings,
)
from .surplus_sharing import SurplusSharing
from .usage_tracker import UsageTracker
from .views import contract_offer
from .weather_ahead import async_forecast, wind_and_sun

_LOGGER = logging.getLogger(__name__)
# Languages with a translation file of their own
TRANSLATED = frozenset(p.stem for p in (Path(__file__).parent / "translations").glob("*.json"))

type EnergyHubConfigEntry = ConfigEntry[EnergyHubCoordinator]

POWER_FACTORS = {"W": 0.001, "VA": 0.001, "kW": 1.0, "kVA": 1.0, "MW": 1000.0, "mW": 1e-6}
POWER_FACTORS_LOWER = {k.lower(): v for k, v in POWER_FACTORS.items()}
# What a supplier counted itself since the first of the month and of the year.
SUPPLIER_TOTALS = ("month", "month_cost", "this_year")
ENERGY_FACTORS = {"Wh": 0.001, "kWh": 1.0, "MWh": 1000.0}
# Litres and cubic metres are shown in m³; another unit (gallons, cubic feet) is kept as the meter gives it.
VOLUME_FACTORS = recorder_history.VOLUME_FACTORS
# A consumer known by its energy only: its power is the slope between two changes of the energy, and 0 once the
# energy has not moved for this long, or for twice its last interval when its counter steps more slowly.
ENERGY_IDLE_SECONDS = 900
SAVE_DELAY = 900
# Installation re-detected this often (a new integration, a renamed entity).
DISCOVER_SECONDS = 3600
# The grid's meter known by statistics: the days read again each time, published late or corrected since.
GRID_DAYS_READ = 30
# A home that produced within its last recorded days stays a solar home, whatever the detection finds now.
SOLAR_DAYS = 7


def _r(value: float | None, digits: int = 2) -> float | None:
    return None if value is None else round(value, digits)


def _number(state: State | None) -> float | None:
    if state is None or state.state in (STATE_UNAVAILABLE, STATE_UNKNOWN, ""):
        return None
    try:
        value = float(state.state)
    except ValueError:
        return None
    return value if math.isfinite(value) else None


def price_per_kwh(state: State | None) -> float | None:
    """The price an entity holds, in the currency per kWh; a tariff that follows the market can be negative."""
    if state is None or (price := _number(state)) is None:
        return None
    return round(price * unit_factor(state.attributes.get("unit_of_measurement")), 6)


def _finite(value: Any) -> float | None:
    """The number an attribute of another integration gives; None for a text, NaN or nothing."""
    if isinstance(value, bool) or not isinstance(value, (int, float)):
        return None
    return value if math.isfinite(value) else None


# A state of health above this (%) is not one: a capacity in Wh read by mistake (10240 for a 10.24 kWh BYD, #47).
SOH_MAX = 110.0


def soh_percent(state: State | None) -> float | None:
    """A state of health in %, or None when the sensor reads something else (an energy, a charge, a raw register).

    A fraction (0-1) without a % unit is scaled to %; anything in an energy or charge unit, or above SOH_MAX, is
    left out, so the health falls back to the estimate instead of showing 10240 % (#47).
    """
    value = _number(state)
    if value is None or value <= 0:
        return None
    unit = str(state.attributes.get("unit_of_measurement") or "")
    if unit and unit != "%":
        return None
    if not unit and value <= 1.0:
        value *= 100
    return value if value <= SOH_MAX else None


def _temp_c(state: State | None) -> float | None:
    value = _number(state)
    if value is None or state is None:
        return None
    unit = state.attributes.get("unit_of_measurement")
    if unit in (UnitOfTemperature.FAHRENHEIT, UnitOfTemperature.KELVIN):
        return TemperatureConverter.convert(value, unit, UnitOfTemperature.CELSIUS)
    return value


def power_kw(state: State | None) -> float | None:
    """A power state in kW, whatever its unit (W when the unit is missing and the value is large)."""
    value = _number(state)
    if value is None:
        return None
    unit = state.attributes.get("unit_of_measurement")
    if unit in POWER_FACTORS:
        return value * POWER_FACTORS[unit]
    if isinstance(unit, str) and (factor := POWER_FACTORS_LOWER.get(unit.strip().lower())) is not None:
        return value * factor
    return value / 1000 if abs(value) > 100 else value


_NO_UNIT_WARNED: set[str] = set()


def capacity_kwh(state: State | None) -> float | None:
    """A battery capacity in kWh: Wh and MWh converted, a value without a unit taken as kWh; nothing at zero, and
    nothing in another unit (a BMS's Ah is a charge, not an energy: read as kWh it would be off by the voltage)."""
    value = _number(state)
    if not value or value < 0:
        return None
    unit = state.attributes.get("unit_of_measurement")
    if unit and unit not in ENERGY_FACTORS:
        return None
    return value * ENERGY_FACTORS.get(unit, 1.0)


# Under this charge the energy left is too small for its rounding not to blow up the capacity read from it.
REMAINING_MIN_SOC = 10.0


def capacity_from_remaining(remaining: float | None, soc: float | None) -> float | None:
    """The capacity (kWh) of a battery that reports the energy left in it rather than its size: remaining / SoC."""
    if remaining is None or soc is None or soc < REMAINING_MIN_SOC or soc > 100:
        return None
    return round(remaining * 100 / soc, 1)


def energy_kwh(state: State | None) -> float | None:
    """An energy state in kWh, whatever its unit. Without a unit it is taken as kWh, with a warning once: unlike a
    power, an energy's magnitude does not tell Wh from kWh."""
    value = _number(state)
    if value is None:
        return None
    unit = state.attributes.get("unit_of_measurement")
    if unit not in ENERGY_FACTORS and state.entity_id not in _NO_UNIT_WARNED:
        _NO_UNIT_WARNED.add(state.entity_id)
        _LOGGER.warning("%s has no energy unit (Wh, kWh, MWh): its value is read as kWh", state.entity_id)
    return value * ENERGY_FACTORS.get(unit, 1.0)


def _module_reading(hass: HomeAssistant, module: ModuleSource) -> dict[str, Any]:
    """Live telemetry only: cell extrema are not a list of individual cells."""
    values = {}
    for key, entity_id in module.sensors.items():
        state = hass.states.get(entity_id)
        value = power_kw(state) if key == "power" else _number(state)
        if state is None or value is None or not math.isfinite(value):
            continue
        unit = state.attributes.get("unit_of_measurement")
        if key == "max_temp" and unit == "°F":
            value = (value - 32) / 1.8
        elif key in ("total_vol", "min_vol", "max_vol", "delta_voltage") and unit == "mV":
            value /= 1000
        values[key] = value
    low, high = values.get("min_vol"), values.get("max_vol")
    spread = values.get("delta_voltage")
    if low is not None and high is not None:
        spread = high - low if high >= low > 0 else None
    soc = values.get("soc_level")
    return {
        "name": module.name,
        "soc": soc if soc is not None and 0 <= soc <= 100 else None,
        "voltage": values.get("total_vol"),
        "temperature": values.get("max_temp"),
        "power_kw": values.get("power"),
        "min_v": low,
        "max_v": high,
        "spread_mv": round(spread * 1000) if spread is not None and spread >= 0 else None,
    }


# The daily forecast is read every hour; every ten minutes while there is none.
FORECAST_SECONDS = 3600
FORECAST_RETRY = 600

# An alert not seen for this long is a new one when it comes back.
ALERT_GONE_SECONDS = 3600


def history_store(hass: HomeAssistant, entry_id: str) -> Store[dict[str, Any]]:
    return Store(hass, STORAGE_VERSION, f"{STORAGE_KEY}.{entry_id}")


class EnergyHubCoordinator(DataUpdateCoordinator[dict[str, Any]]):
    # The options in use: a change to them reloads the entry
    applied_options: dict[str, Any] | None = None
    config_entry: EnergyHubConfigEntry

    def __init__(self, hass: HomeAssistant, entry: EnergyHubConfigEntry, cfg: HubConfig) -> None:
        super().__init__(
            hass, _LOGGER, name=DOMAIN, update_interval=timedelta(seconds=UPDATE_SECONDS), config_entry=entry
        )
        self.cfg = cfg
        self.store = history_store(hass, entry.entry_id)
        self.history = History()
        self.installation = Installation()
        self.profiles = []
        self._discovered_at = 0.0
        # The daily forecast of the weather entity, read every hour.
        self._forecast: dict[date, Weather] = {}
        self._forecast_at = -math.inf
        self._plant: demo.DemoPlant | demo.DemoHome | None = None
        self._last_t: float | None = None
        # Last change of energy per consumer known by its energy only: {key: (changed at, kWh, kW, interval s)}.
        self._energy_seen: dict[str, tuple[float, float, float | None, float | None]] = {}
        # Since when each entity in use has had no usable value: {entity_id: timestamp}.
        self._down_since: dict[str, float] = {}
        self.reading: Reading | None = None
        self.sharing = SurplusSharing(hass, self)
        self.tracker = UsageTracker(hass, self, cfg.demo or bool(entry.options.get(CONF_USAGES)))
        self._rebuild_lock = asyncio.Lock()
        self._simulate_lock = asyncio.Lock()
        # When the statistics of the meters were last read, and the days before the history's with what they answer to.
        self._meters_read_at: datetime | None = None
        self._older_days: tuple[tuple[Any, ...], recorder_history.OlderDays] | None = None
        # Several panels asking together read the recorder once.
        self._older_lock = asyncio.Lock()
        # Set at unload: a rebuild finishing afterwards must not save over the reloaded entry's history.
        self.closed = False
        # A save asked again would only be put off: with a refresh every 30 seconds, it would never come.
        self._save_pending = False
        refresh = entry.options.get(CONF_LIVE_REFRESH, UPDATE_SECONDS)
        self._live_refresh: int = refresh if refresh in LIVE_REFRESH_SECONDS else UPDATE_SECONDS
        self._live_listeners: list[Callable[[dict[str, Any]], None]] = []
        self._live_unsub: Callable[[], None] | None = None
        self._last_live: dict[str, Any] | None = None

    @property
    def demo(self) -> bool:
        return self.cfg.demo

    async def async_setup(self) -> None:
        """Load the profiles and the stored history (or build the demo's)."""
        self.profiles = await self.hass.async_add_executor_job(
            load_profiles, PROFILES_DIR, Path(self.hass.config.path(USER_PROFILES_DIR))
        )
        if self.demo:
            now = dt_util.now()
            self.tracker.journal = demo_usages.journal(now)
            if self.cfg.view == "home":
                self.cfg.kva = self.cfg.kva or demo.HOME_KVA
                self.cfg.budget = self.cfg.budget or demo.HOME_BUDGET
                self.cfg.meter_prices = self.cfg.meter_prices or dict(demo.HOME_METER_PRICES)
                self.cfg.budgets = self.cfg.budgets or dict(demo.HOME_BUDGETS)
                self.cfg.occupants = self.cfg.occupants or demo.HOME_OCCUPANTS
                self._plant = await self.hass.async_add_executor_job(demo.backfill_home, self.history, now)
                self._last_t = now.timestamp()
                self.installation = demo.home_installation()
                return
            self.cfg.planes = self.cfg.planes or list(demo.PLANES)
            self.cfg.power_contracts = self.cfg.power_contracts or dict(demo.POWER_CONTRACTS)
            self.cfg.inverter_max_kw = self.cfg.inverter_max_kw or demo.INVERTER_MAX_KW
            self.cfg.export_limit_kw = self.cfg.export_limit_kw or demo.EXPORT_LIMIT_KW
            self.cfg.cost = self.cfg.cost or 9800.0
            self.cfg.subsidy = self.cfg.subsidy or 1140.0
            self.cfg.commissioned = self.cfg.commissioned or demo.COMMISSIONED
            self._plant = await self.hass.async_add_executor_job(
                demo.backfill, self.history, now, self.hass.config.latitude, self.hass.config.longitude
            )
            self._last_t = now.timestamp()
            self.installation = demo.installation()
            return
        stored, _tracker_loaded, _sharing_loaded = await asyncio.gather(
            self.store.async_load(),
            self.tracker.async_load(),
            self.sharing.async_load(),
        )
        self.history = History.from_json(stored)
        await self._async_discover()

    async def _async_discover(self) -> None:
        prefs = None
        try:
            from homeassistant.components.energy.data import async_get_manager  # noqa: PLC0415

            manager = await async_get_manager(self.hass)
            prefs = manager.data
        except Exception as err:  # noqa: BLE001
            _LOGGER.debug("Energy preferences not available: %s", err)
        inst = discover(self.hass, self.cfg, prefs, self.profiles)
        recent = sorted(self.history.days)[-SOLAR_DAYS:]
        inst.produces = bool(inst.strings or inst.units) or any(self.history.days[k].get("pv") for k in recent)
        producing = {u.name for u in (*inst.strings, *inst.units) if (self._unit_kw(u) or 0.0) > 0.0}
        voltages = {
            u.name: v for u in inst.strings if u.voltage and (v := _number(self.hass.states.get(u.voltage))) is not None
        }
        if dropped := drop_unused_units(inst, self.history.days, producing, unwired_strings(voltages)):
            _LOGGER.debug("Energy Hub: inputs that never produced left out: %s", dropped)
        meters = [inst.roles.get("water_meter"), inst.roles.get("gas_meter")]
        meters += [e for ids in inst.more_meters.values() for e in ids]
        inst.meter_names = {e: state.name for e in meters if e and (state := self.hass.states.get(e))}
        settle_grid_statistics(self.cfg, inst)
        # Until the prices of a market offer answer again, the last ones known stand.
        inst.offers = self.installation.offers
        self.installation = inst
        if inst.grid_statistics and "recorder" in self.hass.config.components:
            await self._async_read_grid()
        if inst.meter_statistics and "recorder" in self.hass.config.components:
            await self._async_read_meters()
        elif not inst.meter_statistics:
            self.history.meter_days, self.history.meter_costs = {}, {}
        self._discovered_at = time.monotonic()
        self.tracker.watch()

    async def _async_read_grid(self) -> None:
        """The days the grid's meter published since: all of them the first time, or for a new device, then the last."""
        known = any(day.get("published") for day in self.history.days.values()) and all(
            c.key in self.history.filled for c in recorder_history.devices_to_fill(self.installation)
        )
        try:
            await recorder_history.async_read_grid(
                self.hass, self.history, self.installation, self.cfg, GRID_DAYS_READ if known else None
            )
        except Exception:  # noqa: BLE001
            _LOGGER.warning("Energy Hub: the statistics of the grid's meter could not be read", exc_info=True)

    async def _async_read_meters(self) -> None:
        self._meters_read_at = dt_util.utcnow()
        inst = self.installation
        try:
            inst.meter_units = await recorder_history.async_read_meter_statistics(self.hass, self.history, inst)
            if gas_unit := inst.meter_units.get("gas"):
                follow_gas_unit(self.cfg, gas_unit)
        except Exception:  # noqa: BLE001
            _LOGGER.warning("Energy Hub: the water or gas statistics could not be read", exc_info=True)

    async def async_older_meter_days(self) -> recorder_history.OlderDays | None:
        """The days of the meters the history does not know, for the statistics. The readings a supplier's integration
        just synchronised are read first, without waiting for the next hour."""
        if self.demo or "recorder" not in self.hass.config.components:
            return None
        async with self._older_lock:
            return await self._async_older_meter_days()

    async def _async_older_meter_days(self) -> recorder_history.OlderDays | None:
        inst = self.installation
        syncs = [self.hass.states.get(s.sync["last"]) for s in inst.suppliers.values() if "last" in s.sync]
        synced = [state.last_changed for state in syncs if state]
        if synced and self._meters_read_at and max(synced) > self._meters_read_at:
            from homeassistant.components.recorder import get_instance  # noqa: PLC0415

            # The integration hands its readings to the recorder, which writes them a moment later.
            await get_instance(self.hass).async_block_till_done()
            await self._async_read_meters()
        first = recorder_history.first_days(self.history, inst)
        # The past does not change: read once a day, or when the history starts on another day or meters change.
        live_meters = (
            inst.roles.get("water_meter"),
            inst.roles.get("gas_meter"),
            tuple(sorted(inst.more_meters.get("water", ()))),
            tuple(sorted(inst.more_meters.get("gas", ()))),
        )
        key = (dt_util.now().date(), first, inst.meter_statistics, inst.meter_costs, live_meters)
        if self._older_days is None or self._older_days[0] != key:
            try:
                self._older_days = (
                    key,
                    await recorder_history.async_read_older_days(self.hass, self.history, inst, first),
                )
            except Exception:  # noqa: BLE001
                _LOGGER.warning("Energy Hub: the older water or gas statistics could not be read", exc_info=True)
                return None
        return self._older_days[1]

    def _capacity_from_energy_left(self, b: BatterySource, value: float | None, soc: float | None) -> float | None:
        """The capacity from a reading named "energy left": divided by the SoC when it is the energy left, as is
        when it turns out to be the battery's size (it does not follow the charge, FoxESS #36), nothing until the
        charge has moved enough to tell — unless the user declared it as the energy left in YAML. Once decided, the
        kind is kept (a stray reading afterwards changes nothing)."""
        if b.remaining_declared:
            return capacity_from_remaining(value, soc)
        kinds = self.history.energy_left_kinds
        kind = kinds.get(b.remaining_energy)
        if kind is None:
            seen = self.history.observe_energy_left(b.remaining_energy, soc, value)
            if seen and (kind := energy_left_kind(*seen)):
                kinds[b.remaining_energy] = kind  # decided: kept from now on
        b.energy_left_kind = kind
        if kind == "capacity":
            return round(value, 1) if value else None
        if kind == "remaining":
            return capacity_from_remaining(value, soc)
        return None

    @callback
    def async_start_rebuild(self) -> None:
        """Once Home Assistant has started, rebuild the past days from the recorder: the first time, and again when
        the commissioning date moved before the start of the last attempt. The task belongs to the entry, so a
        reload or an unload cancels it."""
        if self.demo or "recorder" not in self.hass.config.components:
            return
        rebuilds = recorder_history.needs_rebuild(self.history, self.cfg, dt_util.now().date(), self.installation)
        if not rebuilds and not recorder_history.missing_sub_consumers(self.history, self.installation):
            return

        async def rebuild() -> None:
            try:
                await self.async_rebuild_history(rebuilds)
            except Exception:  # noqa: BLE001
                return  # logged; the Settings tab's button can try again

        @callback
        def start(_hass: HomeAssistant) -> None:
            self.config_entry.async_create_background_task(self.hass, rebuild(), f"{DOMAIN} rebuild history")

        self.config_entry.async_on_unload(async_at_started(self.hass, start))

    @property
    def home_view(self) -> bool:
        """Whether the panel shows the view of a home without solar panels."""
        return is_home_view(self.cfg, self.installation)

    @property
    def rebuilding(self) -> bool:
        return self._rebuild_lock.locked()

    async def async_rebuild_history(self, missing_days: bool = True) -> int:
        """Write the days missing from the history from the recorder's statistics (#71); returns how many. The past of
        the devices counted inside a consumer is completed as well, or alone without ``missing_days`` (#166)."""
        if self.demo:
            return 0
        async with self._rebuild_lock:
            try:
                written = 0
                if missing_days:
                    written = await recorder_history.async_rebuild(self.hass, self.history, self.installation, self.cfg)
                await recorder_history.async_fill_sub_consumers(self.hass, self.history, self.installation)
            except Exception:
                _LOGGER.exception("Energy Hub: rebuilding the history from the recorder failed")
                raise
            if self.closed:
                # Unloaded meanwhile (a setting saved reloads the entry): the new coordinator owns the store now,
                # saving this one's history would overwrite it.
                return written
            await self.async_save()
        await self.async_request_refresh()
        return written

    async def async_save(self) -> None:
        if not self.demo:
            self._save_pending = False
            await self.store.async_save(self.history.to_json())
            await self.tracker.async_save()

    @callback
    def _data_to_save(self) -> dict[str, Any]:
        self._save_pending = False
        return self.history.to_json()

    async def _async_update_data(self) -> dict[str, Any]:
        now = dt_util.now()
        if self.demo:
            seconds = now.timestamp() - (self._last_t or now.timestamp())
            self._last_t = now.timestamp()
            reading = self._plant.step(now, max(seconds, 1.0)) if self._plant else None
            ages: dict[str, float] = {}
        else:
            if time.monotonic() - self._discovered_at > DISCOVER_SECONDS:
                await self._async_discover()
            if self.installation.market_offers:
                read = market_offers.read(self.hass, self.installation.market_offers)
                self.installation.offers = {**self.installation.offers, **read}
            reading, ages = self._read(now)
            # Asked again sooner while there is none: the weather loads after this integration.
            if time.monotonic() - self._forecast_at > (FORECAST_SECONDS if self._forecast else FORECAST_RETRY):
                self._forecast = await async_forecast(self.hass, self.installation.roles.get("weather"))
                self._forecast_at = time.monotonic()
        if reading is not None:
            if gas := reading.meters.get("gas"):
                # What the meter counts in is known once it answers: its price and its heat follow.
                self.installation.meter_units["gas"] = gas[1]
                follow_gas_unit(self.cfg, gas[1])
            self.history.add(reading, now)
            self.reading = reading
            if not self.demo:
                self.tracker.tick(now.timestamp())
                await self.sharing.async_update(now.timestamp(), reading)
        if not self.demo and not self.closed and not self._save_pending:
            self._save_pending = True
            self.store.async_delay_save(self._data_to_save, SAVE_DELAY)
        daily_updates: dict[str, Any] = {}
        snapshot = await self.hass.async_add_executor_job(
            partial(
                build_snapshot,
                self.history,
                self.installation,
                self.cfg,
                reading,
                now,
                ages,
                self.demo,
                latitude=self.hass.config.latitude,
                longitude=self.hass.config.longitude,
                panel_modules=self.config_entry.options.get(CONF_PANEL_MODULES),
                machine_cycles=self.tracker.cycles(),
                forecast=demo.forecast(now.date()) if self.demo else self._forecast,
                daily_out=daily_updates,
            )
        )
        if daily_updates:
            self.history.day(now.date()).update(daily_updates)
        snapshot["entities"]["configured"] = self._configured_entities()
        snapshot["planner"]["sharing"] = self.sharing.state()
        snapshot["laundry"] = any(a.door for a in self.tracker.appliances.values())
        snapshot["appliances"] = self.tracker.running(now.timestamp())
        snapshot["alerts"] += self.tracker.alerts(now.timestamp())
        muted = self.muted
        snapshot["alerts"] = [a for a in snapshot["alerts"] if a["kind"] not in muted]
        snapshot["muted"] = sorted(muted)
        await self._async_alerts(snapshot)
        self._last_live = None
        return snapshot

    def _configured_entities(self) -> dict[str, list[str]]:
        """The entities chosen in the options, for the Settings form. Only those: the YAML entities stay in
        configuration.yaml, so saving the form never copies them into the options (where they would win)."""
        return dict(self.config_entry.options.get(CONF_ENTITIES) or {})

    def _retired_devices(self) -> set[str]:
        """The entities of the Energy dashboard's individual devices that were disabled or deleted (an air conditioner
        put away for the winter): the device stays listed there, but nothing is expected from it."""
        registry = er.async_get(self.hass)

        def retired(entity_id: str) -> bool:
            entry = registry.async_get(entity_id)
            return self.hass.states.get(entity_id) is None and (entry is None or entry.disabled)

        devices = [c for c in self.installation.consumers if c.platform == "energy"]
        return {e for c in devices for e in (c.power, c.energy) if e and retired(e)}

    # ---- reading the states
    def _read(self, now) -> tuple[Reading, dict[str, float]]:
        inst = self.installation
        get = self.hass.states.get
        ages: dict[str, float] = {}
        stale: list[str] = []
        # Not watched: what is unknown between two announcements, and the meters a solar home does not show.
        unwatched = (*ANNOUNCED_ROLES, *(() if self.home_view else HOME_ROLES))
        ignored = {e for role in unwatched for e in role_entities(inst, role)} | self._retired_devices()
        if not self.home_view:
            ignored |= {e for ids in inst.more_meters.values() for e in ids}
        watched = inst.entity_ids() - inst.supplier_ids()
        if self.cfg.import_entity:
            watched.add(self.cfg.import_entity)
        for entity_id in watched:
            state = get(entity_id)
            if entity_id in ignored:
                pass
            elif state is None or state.state in (STATE_UNAVAILABLE, STATE_UNKNOWN):
                stale.append(entity_id)
            if state is None:
                continue
            age = now - state.last_reported if hasattr(state, "last_reported") else now - state.last_updated
            ages[entity_id] = round(age.total_seconds())

        t = now.timestamp()
        self._down_since = {e: self._down_since.get(e, t) for e in stale}
        down = sorted(e for e, since in self._down_since.items() if t - since >= STALE_SECONDS)

        units = self._units(inst.units)
        strings = self._units(inst.strings)
        pv = self._pv_power(units, strings)
        batteries = []
        for b in inst.batteries:
            p = self._battery_kw(b)
            cap = b.capacity_kwh
            if cap is None and b.capacity_entity:
                cap = capacity_kwh(get(b.capacity_entity))
            soc = _number(get(b.soc)) if b.soc else None
            if cap is None and b.remaining_energy:
                cap = self._capacity_from_energy_left(b, capacity_kwh(get(b.remaining_energy)), soc)
            cells: list[float] = []
            if b.cells_attribute and b.cells:
                st = get(b.cells[0])
                raw = st.attributes.get(b.cells_attribute) if st else None
                if isinstance(raw, list | tuple):
                    cells = [
                        v / 1000 if v > 100 else float(v)
                        for v in raw
                        if isinstance(v, int | float) and not isinstance(v, bool) and math.isfinite(v)
                    ]
            else:
                cells = [v for v in (_number(get(e)) for e in b.cells) if v is not None]
                cells = [v / 1000 if v > 100 else v for v in cells]
            batteries.append(
                BatteryReading(
                    b.key,
                    soc,
                    p,
                    soh=soh_percent(get(b.soh)) if b.soh else None,
                    cycles=_number(get(b.cycles)) if b.cycles else None,
                    temperature=_temp_c(get(b.temperature)) if b.temperature else None,
                    capacity_kwh=cap,
                    cells=cells,
                    cell_temps=[v for v in (_temp_c(get(e)) for e in b.cell_temperatures) if v is not None],
                    cells_per_module=b.cells_per_module,
                    modules=[_module_reading(self.hass, module) for module in b.modules],
                    dc_input_kw=self.power_of(b.dc_input),
                    ac_input_kw=self.power_of(b.ac_input),
                )
            )
        batt = sum(b.power_kw or 0.0 for b in batteries)
        self._follow_prices()
        consumers = self._consumers(inst.consumers, now.timestamp())
        grid, load = self._balance_powers(pv, batt, consumers)
        clear = self._clearsky(now)
        expected, reference = self._expected(now, clear, self._role_kw("forecast_power"))
        grid_state = self._role_state("grid_power")
        apparent = grid_state is not None and grid_state.attributes.get("unit_of_measurement") in ("VA", "kVA")
        color = normalize_color(st.state) if (st := self._role_state("tariff_color")) else None
        ejp = (offer := contract_offer(self.cfg, self.installation)) is not None and offer.kind == "ejp"
        ahead = self._price_ahead()
        priced = price_per_kwh(self._role_state("tariff_price")) is not None or price_at(ahead, now) is not None

        def role_offline(role: str) -> bool:
            """Stale for too long: any entity of an added-up role (the sum is incomplete), every entity otherwise
            (a fallback that still answers keeps the role online)."""
            # A deleted entity has no age: since when it is missed counts too.
            down = [
                e in stale and max(ages.get(e, 0), t - self._down_since[e]) > STALE_SECONDS
                for e in role_entities(inst, role)
            ]
            if not down:
                return False
            return any(down) if role in MULTI_ROLES else all(down)

        offline = role_offline("pv_power") or role_offline("grid_power")
        wind, sun = wind_and_sun(get(inst.roles.get("weather") or ""))
        return (
            Reading(
                t=now.timestamp(),
                pv_kw=pv,
                load_kw=load,
                grid_kw=grid,
                expected_kw=expected,
                reference=reference,
                clearsky_kw=clear,
                import_price=self._price(now, color, ahead),
                export_price=self._export_price(),
                # The Tempo day starts at 6:00: before that the colour entity still shows yesterday's. An EJP day
                # ends at 1:00, and Zen Flex starts at 0:00.
                day_color=color if now.hour >= (0 if offer and offer.kind == "flex" else 1 if ejp else 6) else None,
                units=units or {},
                strings=strings,
                batteries=batteries,
                consumers=consumers,
                sub_consumers=self._consumers(inst.sub_consumers, now.timestamp()),
                # While Home Assistant starts, the integrations are still loading: not a gap in the data.
                stale=sorted(stale) if self.hass.state is CoreState.running else [],
                down=down,
                offline=offline,
                priced=priced,
                next_color=self._next_color(now),
                ecowatt=ecowatt_days([s for e in role_entities(inst, "ecowatt") if (s := get(e))], now),
                meters=self._meters(),
                more_meters=self._more_meters(),
                suppliers=self._suppliers(),
                price_ahead=ahead,
                forecast_kwh=self._forecast_kwh(now),
                outdoor_c=self._outdoor(),
                wind_kmh=wind,
                sun=sun,
                tank=self._tank(),
                grid_unit="VA" if apparent else "W",
            ),
            ages,
        )

    def _role_kw(self, role: str) -> float | None:
        """The first entity of the role that answers: that is the alternative-source fallback."""
        get = self.hass.states.get
        for entity_id in role_entities(self.installation, role):
            value = power_kw(get(entity_id))
            if value is not None:
                return value
        return None

    def _role_sum_kw(self, role: str) -> float | None:
        """Every entity of the role added up: two PV arrays, two inverters."""
        get = self.hass.states.get
        values = [v for v in (power_kw(get(e)) for e in role_entities(self.installation, role)) if v is not None]
        return round(sum(values), 4) if values else None

    def _pv_power(self, units: dict[str, float], strings: dict[str, float]) -> float | None:
        """Total solar power in kW across pv_power entities, units/strings fallback, and standalone additions."""
        inst = self.installation
        pv = self._role_sum_kw("pv_power")
        if pv is not None:
            pv = max(pv, 0.0)
        if pv is None and (strings or units):
            kept = inst.strings if strings else inst.units
            values = strings or units
            pv = sum(values[u.name] for u in kept if u.name in values and u.count_in_total is not False)
        elif pv is not None:
            # A unit of its own the user asked to add (count_in_total: true) and the pv_power role does not read
            # (an inverter's string next to the plant's meter) adds to the total. This is the only place it is
            # added: the history integrates this total, the snapshot reads it as is.
            covered = set(role_entities(inst, "pv_power"))
            extra = 0.0
            for unit in (*inst.strings, *inst.units):
                if not unit.standalone or unit.count_in_total is not True or unit.power in covered:
                    continue
                kw = self._unit_kw(unit)
                if kw is not None:
                    extra += kw
            if extra:
                pv = round(pv + extra, 4)
        return pv

    def _balance_powers(
        self, pv: float | None, batt: float, consumers: dict[str, ConsumerReading]
    ) -> tuple[float | None, float | None]:
        """Grid and home power in kW, cross-filling a missing meter and adding separately metered consumers."""
        inst = self.installation
        grid = self._role_kw("grid_power")
        if grid is not None and inst.signs.get("grid_power") == "export_positive":
            grid = -grid
        load = self._role_kw("load_power")
        # Without solar panels, nothing produced is a fact, not a missing reading.
        produced = pv if pv is not None or has_solar(self.cfg, inst) else 0.0
        if grid is None and load is not None and produced is not None:
            grid = load + batt - produced
        if load is None and grid is not None and produced is not None:
            load = max(produced + grid - batt, 0.0)
        if load is not None:
            # A consumer on its own meter is not seen by the main meter: added to the home's consumption.
            load += sum(c.kw or 0.0 for c in consumers.values() if c.separate_meter)
        return grid, load

    @callback
    def set_live_refresh(self, seconds: int) -> None:
        """Update the live push interval (seconds) and reschedule the subscriber timer."""
        self._live_refresh = seconds
        self._sync_live_timer()

    @callback
    def async_add_live_listener(self, listener: Callable[[dict[str, Any]], None]) -> Callable[[], None]:
        """Register a WebSocket panel listener for lightweight live power patches."""
        self._live_listeners.append(listener)
        # It starts from the last snapshot, up to 30 seconds old: the next patch is sent even if the others have it.
        self._last_live = None
        self._sync_live_timer()

        @callback
        def remove() -> None:
            if listener in self._live_listeners:
                self._live_listeners.remove(listener)
            self._sync_live_timer()

        return remove

    @callback
    def stop_live(self) -> None:
        """Cancel the live timer and drop all live listeners on unload."""
        if self._live_unsub is not None:
            self._live_unsub()
            self._live_unsub = None
        self._live_listeners.clear()
        self._last_live = None

    @callback
    def _sync_live_timer(self) -> None:
        if self._live_unsub is not None:
            self._live_unsub()
            self._live_unsub = None
        if not self.closed and not self.demo and self._live_listeners and self._live_refresh < UPDATE_SECONDS:
            self._live_unsub = async_track_time_interval(
                self.hass, self._push_live, timedelta(seconds=self._live_refresh), cancel_on_shutdown=True
            )

    @callback
    def _push_live(self, _now: datetime) -> None:
        patch = self.live_patch()
        if patch is None or patch == self._last_live:
            return
        self._last_live = patch
        for listener in list(self._live_listeners):
            listener(patch)

    def live_patch(self) -> dict[str, Any] | None:
        """Read current live powers from in-memory states without mutating history or coordinator data."""
        if self.demo or self.closed or self.data is None:
            return None
        inst = self.installation
        get = self.hass.states.get
        t = dt_util.now().timestamp()
        pv = self._pv_power(self._units(inst.units), self._units(inst.strings))
        existing = {it["key"]: it for it in (self.data.get("batteries") or {}).get("items") or []}
        rows: list[tuple[str, BatteryState, float | None, float | None, float | None, float | None, str]] = []
        for b in inst.batteries:
            p = self._battery_kw(b)
            soc = _number(get(b.soc)) if b.soc else None
            dc_in, ac_in = self.power_of(b.dc_input), self.power_of(b.ac_input)
            prev = existing.get(b.key) or {}
            cap = prev.get("capacity_kwh") or b.capacity_kwh or DEFAULT_CAPACITY_KWH
            reserve = prev["reserve"] if prev.get("reserve") is not None else b.reserve
            st = BatteryState(b.key, cap, soc or 0.0, p or 0.0, reserve)
            state = "charging" if (p or 0) > 0.05 else "discharging" if (p or 0) < -0.05 else "idle"
            if (soc or 0) >= 99.5 and state == "idle":
                state = "full"
            rows.append((b.key, st, soc, p, dc_in, ac_in, state))
        states = [row[1] for row in rows]
        batt = sum((row[3] or 0.0) for row in rows)
        consumers = self._consumers(inst.consumers, t, mutate=False)
        sub_consumers = self._consumers(inst.sub_consumers, t, mutate=False)
        grid, load = self._balance_powers(pv, batt, consumers)
        load_now = load or None
        batt_items = {
            key: {
                "soc": _r(soc, 1),
                "power_kw": _r(p, 3),
                "state": state,
                "hours_to_full": _r(hours_to_full(st), 2),
                "autonomy_h": _r(autonomy_hours([st], load_now or 0.0), 1),
                **(
                    {"dc_input_kw": _r(dc_in, 3), "ac_input_kw": _r(ac_in, 3)}
                    if dc_in is not None and ac_in is not None
                    else {}
                ),
            }
            for key, st, soc, p, dc_in, ac_in, state in rows
        }
        fl = fleet(states) if states else None
        sub_kw: dict[str, float | None] = {}
        for c in inst.sub_consumers:
            kw = sub_consumers[c.key].kw
            if kw is not None and not c.power and (above := consumers.get(c.parent or "")) and above.kw is not None:
                kw = min(kw, max(above.kw, 0.0))
            sub_kw[c.key] = _r(kw, 3)
        kwp = self.data.get("kwp")
        patch: dict[str, Any] = {
            "patch": True,
            "live": {
                "pv_kw": _r(pv, 3),
                "load_kw": _r(load_now, 3),
                "grid_kw": _r(grid, 3),
                "battery_kw": _r(batt, 3) if inst.batteries else None,
                "peak_share": _r(pv / kwp, 3) if pv is not None and kwp else None,
            },
            "batteries": {
                "items": batt_items,
                "fleet": asdict(fl) if fl else None,
                "autonomy_h": _r(autonomy_hours(states, load_now or 0.0), 2) if states else None,
            },
            "consumers": {c.key: _r(consumers[c.key].kw, 3) for c in inst.consumers},
            "sub_consumers": sub_kw,
            "surplus": _r(max(-grid, 0.0), 3) if grid is not None else None,
        }
        if home := self.data.get("home"):
            price = (home.get("tariff") or {}).get("price")
            kw = grid if grid is not None else load
            patch["eur_per_hour"] = _r(max(kw, 0.0) * price, 3) if kw is not None and price is not None else None
        return patch

    def _battery_kw(self, b: BatterySource) -> float | None:
        """The power of a battery now, positive when it charges."""
        get = self.hass.states.get
        p = power_kw(get(b.power)) if b.power else None
        if p is not None:
            return p if b.charge_positive else -p
        if b.charge_power and b.discharge_power:
            charge, discharge = power_kw(get(b.charge_power)), power_kw(get(b.discharge_power))
            if charge is not None and discharge is not None:
                return abs(charge) - abs(discharge)
            # One direction at a time: the one that answers is enough while it is not zero.
            if charge or discharge:
                return abs(charge) if charge else -abs(discharge or 0.0)
        return None

    def power_of(self, entity_id: str | None) -> float | None:
        return power_kw(self.hass.states.get(entity_id)) if entity_id else None

    def cycle_index(self, entity_id: str | None) -> float | None:
        """Only cumulative energy sensors, never a restored or unrecognised value."""
        state = self.hass.states.get(entity_id) if entity_id else None
        if not state or state.attributes.get("restored"):
            return None
        if state.attributes.get("unit_of_measurement") not in ENERGY_FACTORS:
            return None
        return _finite(energy_kwh(state))

    def cycle_price(self, t: float, previous: float | None) -> tuple[float | None, float | None]:
        """Use the live tariff; after a restart last_changed may just be the sensor's startup time."""
        state = self._role_state("tariff_price")
        price = price_per_kwh(state)
        changed = state.last_changed.timestamp() if price is not None else None
        if price is None and self.reading:
            price = self.reading.import_price
        if previous is not None and price is not None and previous != price:
            offer = contract_offer(self.cfg, self.installation)
            if offer and offer.kind == "hphc":
                now = dt_util.as_local(dt_util.utc_from_timestamp(t))
                # Only a single HC/HP transition can occur during a short outage.
                for start, end in offer.offpeak:
                    for minute in (start, end):
                        boundary = now.replace(hour=minute // 60 % 24, minute=minute % 60, second=0, microsecond=0)
                        if boundary > now:
                            boundary -= timedelta(days=1)
                        if 0 <= t - boundary.timestamp() <= MAX_CYCLE_GAP:
                            return price, boundary.timestamp()
        return price, changed

    def meter_index(self, kind: str) -> tuple[float, str] | None:
        """The index of the main water or gas meter now, between two readings."""
        return self._meters().get(kind)

    def household_kw(self) -> float | None:
        """What the household draws now, between two readings, but for what is on a meter apart."""
        inst = self.installation
        grid = power_kw(self._role_state("grid_power"))
        if grid is None:
            return None
        if inst.signs.get("grid_power") == "export_positive":
            grid = -grid
        made = sum(self.power_of(e) or 0.0 for e in role_entities(inst, "pv_power"))
        if not role_entities(inst, "pv_power"):
            made = (self.reading.pv_kw if self.reading else None) or 0.0
        stored = sum(self._battery_kw(b) or 0.0 for b in inst.batteries)
        return grid + made - stored

    def plugs_kw(self) -> dict[str, float]:
        """The consumers of the main meter that have a meter of their own."""
        powers = {c.key: self.power_of(c.power) for c in self.installation.consumers if not c.separate_meter}
        return {key: kw for key, kw in powers.items() if kw is not None}

    def _next_color(self, now) -> tuple[str, str] | None:
        """The next day's kind once announced, with its date."""
        state = self._role_state("tariff_color_next")
        if state is None or (color := normalize_color(state.state)) is None:
            return None
        # RTE Tempo's "next colour" follows the Tempo day in force: until 6:00, the next one is today's.
        soon = now.hour < 6 and "prochaine" in state.entity_id
        return (now.date() if soon else now.date() + timedelta(days=1)).isoformat(), color

    def _price_ahead(self) -> dict[datetime, float]:
        """The prices an hourly price entity lists for the hours ahead."""
        state = self._role_state("price_forecast")
        if state is None:
            return {}
        return price_series(state.attributes, state.attributes.get("unit_of_measurement"))

    def _forecast_kwh(self, now) -> dict[str, float]:
        """The production foreseen today and tomorrow."""
        out = {}
        for n, role in enumerate(("forecast_energy_today", "forecast_energy_tomorrow")):
            if (kwh := energy_kwh(self._role_state(role))) is not None:
                out[(now.date() + timedelta(days=n)).isoformat()] = kwh
        return out

    def _outdoor(self) -> float | None:
        """Outdoor temperature in °C: the sensor chosen, else the weather entity's."""
        state = self._role_state("outdoor_temperature")
        if state is not None:
            value, unit = _number(state), state.attributes.get("unit_of_measurement")
        elif (state := self.hass.states.get(self.installation.roles.get("weather") or "")) is not None:
            value, unit = state.attributes.get("temperature"), state.attributes.get("temperature_unit")
        else:
            return None
        if not isinstance(value, int | float):
            return None
        if unit == UnitOfTemperature.FAHRENHEIT:
            value = TemperatureConverter.convert(value, unit, UnitOfTemperature.CELSIUS)
        return round(float(value), 1)

    def _tank(self) -> float | None:
        """What is left in the heating's tank, in the unit of its fuel."""
        tank = self.cfg.tank
        state = self.hass.states.get(tank["level"]) if tank else None
        if (value := _number(state)) is None:
            return None
        unit = state.attributes.get("unit_of_measurement")
        if unit == "%":
            return value / 100 * tank["capacity"]
        return value * 1000 if unit == "m³" and TANK_FUELS[tank["fuel"]][0] == "L" else value

    def _more_meters(self) -> dict[tuple[str, str], float]:
        """The index of the other water and gas meters, in m³ or kWh like the first one of their kind."""
        out = {}
        for kind, ids in self.installation.more_meters.items():
            for entity_id in ids:
                state = self.hass.states.get(entity_id)
                if (value := _number(state)) is None:
                    continue
                unit = state.attributes.get("unit_of_measurement")
                out[kind, entity_id] = value * ENERGY_FACTORS.get(unit, VOLUME_FACTORS.get(unit, 1.0))
        return out

    def _suppliers(self) -> dict[str, dict[str, Any]]:
        """What the suppliers' integrations say of their meters: numbers (the volumes in m³), and for each alert the
        attributes it gives when it is raised, False when it is not. One turned off is never raised, so that it does not
        hide the others that tell the same days."""
        out: dict[str, dict[str, Any]] = {}
        muted = self.muted if self.installation.suppliers else set()
        for statistic_id, source in self.installation.suppliers.items():
            values = out[statistic_id] = {}
            limits = source.attributes.get("limit", [])
            for what, entity_id in source.entities.items():
                state = self.hass.states.get(entity_id)
                if entity_id.startswith("binary_sensor."):
                    if state is not None and state.state in ("on", "off"):
                        values[what] = (
                            state.state == "on"
                            and what not in muted
                            and {
                                name: next(
                                    (v for k in keys if (v := _finite(state.attributes.get(k))) is not None), None
                                )
                                for name, keys in source.attributes.items()
                            }
                        )
                        limit = next((v for k in limits if (v := _finite(state.attributes.get(k))) is not None), None)
                        if what == "high_use" and limit is not None:
                            values["high_limit"] = limit / 1000
                elif (value := _finite(_number(state))) is not None:
                    # The totals of a month still shown once the next one began, until its first day is published.
                    if what in SUPPLIER_TOTALS and self._past_month(state, source.period):
                        continue
                    unit = state.attributes.get("unit_of_measurement")
                    values[what] = value * VOLUME_FACTORS.get(unit, 1.0)
        return out

    @staticmethod
    def _past_month(state: State, names: list[str]) -> bool:
        month = next((v for k in names if isinstance(v := state.attributes.get(k), str)), None)
        return month is not None and month[:7] != dt_util.now().strftime("%Y-%m")

    def _meters(self) -> dict[str, tuple[float, str]]:
        """The index of the electricity, water and gas meters: kWh, m³ (litres converted), else the meter's unit."""
        out: dict[str, tuple[float, str]] = {}
        for kind, role in METERS.items():
            state = self._role_state(role)
            if state is None or state.attributes.get("restored"):
                continue
            if (value := _number(state)) is None or value < 0:
                continue
            unit = str(state.attributes.get("unit_of_measurement") or ("kWh" if kind == "electricity" else "m³"))
            if unit in ENERGY_FACTORS:
                value, unit = value * ENERGY_FACTORS[unit], "kWh"
            elif unit in VOLUME_FACTORS:
                value, unit = value * VOLUME_FACTORS[unit], "m³"
            out[kind] = (value, unit)
        return out

    def _follow_prices(self) -> None:
        """The prices held by an entity (a helper, a sensor): its value replaces the number the YAML would give, and
        the last one stays while it does not answer, a restart included (#151)."""
        get, cfg, held = self.hass.states.get, self.cfg, self.history.prices
        for holder, attr, entity_id in (
            (cfg, "import_price", cfg.import_entity),
            (cfg, "export_price", cfg.export_entity),
            *((c, "import_price", c.price_entity) for c in self.installation.consumers),
        ):
            if not entity_id:
                continue
            if (price := price_per_kwh(get(entity_id))) is not None:
                held[entity_id] = price
            if entity_id in held:
                setattr(holder, attr, held[entity_id])
        if cfg.import_entity in held:
            cfg.import_price_set = True

    def _consumers(self, sources: list[ConsumerSource], t: float, *, mutate: bool = True) -> dict[str, ConsumerReading]:
        """Each large consumer's power now: its power entity, else the slope of its energy entity between two of its
        changes (timed by the state's own ``last_changed``, not by when it was read)."""
        get = self.hass.states.get
        out: dict[str, ConsumerReading] = {}
        for c in sources:
            kw = power_kw(get(c.power)) if c.power else None
            if kw is None and c.energy and (state := get(c.energy)) and (kwh := energy_kwh(state)) is not None:
                kw = self._energy_slope(c.key, kwh, state.last_changed.timestamp(), t, mutate=mutate)
            out[c.key] = ConsumerReading(kw, c.import_price, c.separate_meter, c.solar_after_home)
        return out

    def _energy_slope(self, key: str, kwh: float, changed: float, now: float, *, mutate: bool = True) -> float | None:
        seen = self._energy_seen.get(key)
        if seen is None or kwh < seen[1]:
            # First look, or a counter reset: no slope yet.
            if mutate:
                self._energy_seen[key] = (changed, kwh, None, None)
            return None
        at, last_kwh, last_kw, interval = seen
        if kwh > last_kwh:
            gap = max(changed - at, 1.0)
            kw = (kwh - last_kwh) * 3600 / gap
            if mutate:
                self._energy_seen[key] = (changed, kwh, kw, gap)
            return kw
        idle = max(ENERGY_IDLE_SECONDS, 2 * interval) if interval else ENERGY_IDLE_SECONDS
        return 0.0 if now - at > idle else last_kw

    def _expected(self, now, clear: float | None, forecast: float | None) -> tuple[float | None, str]:
        """Expected production now and its reference, best first: a measured irradiance (the clear sky scaled by
        measured / clear-sky irradiance), the forecast integration, the weather's cloud cover (Kasten-Czeplak), the
        clear sky alone."""
        get = self.hass.states.get
        inst = self.installation
        lat, lon = self.hass.config.latitude, self.hass.config.longitude
        if clear is not None and (ghi := _number(self._role_state("irradiance"))) is not None:
            factor = measured_factor(ghi, now, lat, lon)
            return (clear * factor if factor is not None else clear), "measured"
        if forecast is not None:
            return forecast, "forecast"
        if clear is not None and (weather := get(inst.roles.get("weather") or "")) is not None:
            cover = weather.attributes.get("cloud_coverage")
            clouds = cover / 100 if isinstance(cover, int | float) else CONDITION_CLOUDS.get(weather.state)
            if clouds is not None:
                return clear * cloud_factor(clouds), "weather"
        return clear, "clearsky"

    def _price(self, now, color: str | None, ahead: dict[datetime, float] | None = None) -> float | None:
        """Price of the kWh drawn now: the price entity (Tarif EDF), else the hourly prices, else the contract's grid,
        else the flat price (None until the entity that holds it has given one)."""
        if (price := price_per_kwh(self._role_state("tariff_price"))) is not None:
            return price
        if (price := price_at(ahead or {}, now)) is not None:
            return price
        if offer := contract_offer(self.cfg, self.installation):
            # The colour entity shows the colour in force: before 6:00, the Tempo day that started yesterday.
            days = (now.date(), now.date() - timedelta(days=1))
            colors = {d.isoformat(): color for d in days} if color else {}
            if offer.kind == "ejp":
                # An EJP entity follows the calendar instead: until 1:00, the day before is the one recorded.
                colors.pop(days[1].isoformat(), None)
                if known := (self.history.days.get(days[1].isoformat()) or {}).get("color"):
                    colors[days[1].isoformat()] = known
            return offer.slot_price(now.date(), now.hour * 60 + now.minute, colors)
        if self.cfg.import_entity and not self.cfg.import_price_set:
            return None
        if self.installation.tariff.get("source") and not self.cfg.contract:
            return None  # the prices of the market offer have not answered yet
        if not self.cfg.import_price_set and (price := published_price(self.history, self.installation)) is not None:
            # No tariff given: what the grid's meter costs on average values the devices better than a default price.
            return price
        return self.cfg.import_price

    def _export_price(self) -> float | None:
        """Price of the kWh sold now: the export price entity, else the flat price while it does not answer.

        None when no export price entity is set, so the days keep the flat-price valuation (and follow a change of it).
        """
        if not role_entities(self.installation, "export_price"):
            return None
        if (price := price_per_kwh(self._role_state("export_price"))) is not None:
            return price
        return self.cfg.export_price

    def _role_state(self, role: str) -> State | None:
        """The state of the first entity of the role that answers (the alternative-source fallback)."""
        for entity_id in role_entities(self.installation, role):
            state = self.hass.states.get(entity_id)
            if state is not None and state.state not in (STATE_UNAVAILABLE, STATE_UNKNOWN, ""):
                return state
        return None

    def _unit_kw(self, unit) -> float | None:
        """A string / micro-inverter's production in kW: its power sensor, or voltage × current."""
        get = self.hass.states.get
        if unit.power:
            kw = power_kw(get(unit.power))
        else:
            v, i = _number(get(unit.voltage)), _number(get(unit.current))
            kw = v * i / 1000 if v is not None and i is not None else None
        return None if kw is None else max(kw, 0.0)

    def _units(self, units) -> dict[str, float]:
        out = {}
        for u in units:
            kw = self._unit_kw(u)
            if kw is not None:
                out[u.name] = kw
        return out

    def _clearsky(self, now) -> float | None:
        planes = self.cfg.planes
        if not planes:
            kwp, _estimated = estimate_kwp(self.cfg, self.history)
            if not kwp:
                return None
            planes = [Plane(kwp, azimuth=default_azimuth(self.hass.config.latitude))]
        return clearsky_power(now, self.hass.config.latitude, self.hass.config.longitude, planes)

    # ---- alerts
    @property
    def notify_target(self) -> str | None:
        """Where alerts are sent: the YAML `notify:` target, else Notify Hub's entity when it is installed."""
        if self.cfg.notify:
            return self.cfg.notify
        return NOTIFY_HUB if self.hass.states.get(NOTIFY_HUB) else None

    @property
    def muted(self) -> set[str]:
        """The kinds of alert turned off: the YAML's, else those of the Settings tab, read as they are now."""
        if CONF_MUTE_ALERTS in self.cfg.locked:
            return self.cfg.mute_alerts
        return set(self.config_entry.options.get(CONF_MUTE_ALERTS) or [])

    async def _async_alerts(self, snapshot: dict[str, Any]) -> None:
        """Fire an event, and notify when there is a target: when an alert appears, once a day at most. One that lasts
        is not told again each day, but for an error, after a whole day."""
        now = dt_util.now()
        t, told = now.timestamp(), self.history.told
        for alert in snapshot["alerts"]:
            key = f"{alert['kind']}:{alert.get('name') or alert.get('unit') or alert.get('battery') or ''}"
            # A second laundry the same day is another one.
            key += f":{alert['since']}" if "since" in alert else ""
            # The gas and the electricity may both drift.
            key += alert.get("energy", "")
            at, seen = told.get(key, (0.0, 0.0))
            back = (
                t - seen > ALERT_GONE_SECONDS and dt_util.as_local(dt_util.utc_from_timestamp(at)).date() < now.date()
            )
            again = alert["severity"] == "error" and t - at >= 86400
            told[key] = [round(t) if back or again else at, round(t)]
            if not (back or again):
                continue
            self.hass.bus.async_fire(EVENT_ALERT, alert)
            target = self.notify_target
            if target and not self.demo:
                await self._async_notify(target, await self._async_alert_text(alert))
        for key in [k for k, (at, seen) in told.items() if t - max(at, seen) > 2 * 86400]:
            del told[key]

    async def _async_notify(self, target: str, message: str) -> None:
        """Send through a notify entity (`notify.send_message`, Notify Hub's way) or a legacy notify action."""
        data = {"title": "Energy Hub", "message": message}
        domain, _, service = target.partition(".")
        if domain == "notify" and (state := self.hass.states.get(target)) is not None:
            features = state.attributes.get("supported_features")
            payload = {"entity_id": target, "message": message}
            include_title = not (isinstance(features, int) and not (features & NotifyEntityFeature.TITLE))
            if include_title:
                payload["title"] = "Energy Hub"
            try:
                await self.hass.services.async_call("notify", "send_message", payload, blocking=False)
            except ServiceValidationError:
                if include_title:
                    payload.pop("title", None)
                    try:
                        await self.hass.services.async_call("notify", "send_message", payload, blocking=False)
                    except HomeAssistantError as err:
                        _LOGGER.warning("Energy Hub: notify target %s failed: %s", target, err)
                else:
                    _LOGGER.warning("Energy Hub: notify target %s rejected notification", target)
            except HomeAssistantError as err:
                _LOGGER.warning("Energy Hub: notify target %s failed: %s", target, err)
        elif self.hass.services.has_service(domain, service):
            try:
                await self.hass.services.async_call(domain, service, data, blocking=False)
            except HomeAssistantError as err:
                _LOGGER.warning("Energy Hub: notify target %s failed: %s", target, err)
        else:
            _LOGGER.warning("Energy Hub: notify target %s not found", target)

    async def _async_alert_text(self, alert: dict[str, Any]) -> str:
        """The alert in Home Assistant's language (translations `exceptions.alert_<kind>`), English as fallback."""
        language = self.hass.config.language or "en"
        # A regional variant without a file of its own (pt-BR) takes its base language rather than English.
        lang = next((x for x in (language, language.split("-")[0]) if x in TRANSLATED), "en")
        texts = await async_get_translations(self.hass, lang, "exceptions", [DOMAIN])
        template = texts.get(f"component.{DOMAIN}.exceptions.alert_{alert['kind']}.message")
        if template:
            try:
                text = template.format(**alert_params(alert))
                energy = texts.get(f"component.{DOMAIN}.exceptions.energy_{alert.get('energy')}.message")
                # One of several meters goes by its own name.
                energy = energy and (alert.get("name") or energy)
                return f"{energy}: {text}" if energy else text
            except (KeyError, IndexError, ValueError):
                pass
        return _alert_text(alert)


HOUSEHOLD_TEXTS = {
    "leak": "Water may be leaking: at least {use} an hour, without a stop for {hours} hours.",
    "unusual_water": "Unusual water use: {use} in a day instead of {usual}.",
    "suspected_leak": "Leak suspected. Days in a row above the usual: {days}.",
    "high_use": "High use: over {usual} on the last day read.",
    "away_use": "Use while you are away. Days over {usual}: {days}.",
    "late_reading": "Reading overdue. Days without a new reading: {days}.",
    "unusual_gas": "Unusual gas use: {use} in a day instead of {usual}.",
    "heating_drift": "The heating uses {ratio} % more than usual for this weather.",
    "tank": "The heating tank reaches its reserve around {day}: time to order.",
    "appliance_drift": "{name} uses {ratio} % more than usual over two weeks.",
    "budget": "The month is heading {eur} over the budget.",
    "standby": "The standby use went from {before} W to {after} W.",
    "scarce_day": "Tomorrow is a day at the high price: {price} per kWh at peak hours.",
    "refill": "A cistern may be leaking: it takes {use} again and again.",
    "long_flow": "Water has been running for {hours} hours.",
    "laundry": "{name}: the laundry is ready and still inside.",
    "power": "Close to the subscribed power: {kw} kW drawn out of {kva} kVA.",
}


def alert_params(alert: dict[str, Any]) -> dict[str, str]:
    """The placeholders of the translated alert messages."""

    def hm(minute: int | None) -> str:
        return "" if minute is None else f"{minute // 60}:{minute % 60:02d}"

    return {
        "kwh": f"{alert.get('kwh', 0)}",
        "name": str(alert.get("name") or ""),
        "pct": f"{round((1 - (alert.get('relative') or 1)) * 100)}",
        "unit": str(alert.get("unit") or ""),
        "start": hm(alert.get("start")),
        "end": hm(alert.get("end")),
        "loss": f"{round((alert.get('loss') or 0) * 100, 1)}",
        "battery": str(alert.get("battery") or ""),
        "cell": str(alert.get("cell") or ""),
        "days": str(alert.get("days") or ""),
        "kw": f"{alert.get('kw', 0)}",
        "entities": ", ".join(alert.get("entities") or []),
        **{
            key: str(alert.get(key, ""))
            for key in ("use", "usual", "hours", "eur", "before", "after", "price", "kva", "day")
        },
        "ratio": f"{round((alert.get('ratio') or 0) * 100)}",
    }


def _alert_text(alert: dict[str, Any]) -> str:
    kind = alert["kind"]
    if kind == "clipping":
        return f"Inverter clipping today: {alert['kwh']} kWh lost."
    if kind == "string_lagging":
        return f"{alert['name']} produces {round((1 - (alert['relative'] or 1)) * 100)} % less than its peers."
    if kind == "shading":
        unit = f"{alert['unit']}: " if alert.get("unit") else ""
        start, end = alert["start"], alert["end"]
        return f"{unit}recurring shading {start // 60}:{start % 60:02d}-{end // 60}:{end % 60:02d}."
    if kind == "soiling":
        return f"Soiling loss {round(alert['loss'] * 100, 1)} %: cleaning may pay."
    if kind == "cell_drift":
        return f"{alert['battery']}: cell {alert['cell']} reaches the spread threshold in {alert['days']} days."
    if kind == "battery_exchange":
        return f"One battery charges another ({alert['kw']} kW): energy lost in round trips."
    if kind in HOUSEHOLD_TEXTS:
        return HOUSEHOLD_TEXTS[kind].format(**alert_params(alert))
    if kind == "stale":
        return "A source of Energy Hub stopped updating: " + ", ".join(alert["entities"])
    return kind
