"""Follows the meters between two readings of the coordinator: an appliance switched on or off, a draw of water.

Two things for everybody, in memory only: which metered appliance runs and for how long still, and the laundry left
inside once it is over. The rest (who showers when, what the main meter gives away) goes to the journal, recorded only
when an administrator turned it on.
"""

from __future__ import annotations

import re
from collections import deque
from collections.abc import Callable
from dataclasses import dataclass, field
from statistics import median
from typing import TYPE_CHECKING, Any

from homeassistant.const import EVENT_STATE_CHANGED, STATE_OFF, STATE_ON, STATE_UNAVAILABLE, STATE_UNKNOWN
from homeassistant.core import Event, EventStateChangedData, HomeAssistant, callback
from homeassistant.helpers import area_registry as ar
from homeassistant.helpers import device_registry as dr
from homeassistant.helpers import entity_registry as er
from homeassistant.helpers.event import async_track_state_change_event
from homeassistant.helpers.storage import Store
from homeassistant.util import dt as dt_util
from homeassistant.util import slugify

from . import billing, demo_usages
from .analytics.loads import Check, Recogniser, explaining_entity, readings_quality
from .analytics.programmes import Programme, Trace, profile, recognise
from .analytics.usages import (
    DEFAULT_QUIET_SECONDS,
    LONG_FLOW_SECONDS,
    QUIET_SECONDS,
    WET,
    CycleDetector,
    Draw,
    DrawDetector,
    refills,
)
from .config import KWH_PER_M3
from .const import DOMAIN, STORAGE_VERSION
from .journal import Journal
from .sources import ConsumerSource, appliance_kind, role_entities

if TYPE_CHECKING:
    from .coordinator import EnergyHubCoordinator

SAVE_DELAY = 300
# Kept long enough to cover a bath and what the humidity does meanwhile.
TRACE_SECONDS = 3 * 3600
LAUNDRY_SECONDS = 1800
LAUNDRY = ("washing", "dryer")
# Water a machine takes at once; more than this while it runs is somebody else's.
MACHINE_LITRES = 30
CHANGES_KEPT = 200
SWITCHED_DOMAINS = frozenset(("light", "switch", "fan", "climate", "media_player", "humidifier", "input_boolean"))
_B, _E = r"(?:^|_)", r"(?:_|$)"
BATHROOM = re.compile(
    rf"salle_de_bain|{_B}sdb|bath_?room|badezimmer|{_B}bad{_E}|banheiro|bagno|badkamer|lazienk|bano{_E}"
)


@dataclass(slots=True)
class Appliance:
    source: ConsumerSource
    kind: str
    cycles: CycleDetector
    door: str | None = None
    litres: float = 0.0
    # Minutes of the last cycles, for the time left.
    minutes: list[float] = field(default_factory=list)
    kwh: list[float] = field(default_factory=list)
    # The power of the cycle going on, and how the price was when it started.
    trace: Trace = field(default_factory=Trace)
    level: str | None = None
    # When the laundry was ready, until the door opens.
    ready: float | None = None


def usages_store(hass: HomeAssistant, entry_id: str) -> Store[dict[str, Any]]:
    return Store(hass, STORAGE_VERSION, f"{DOMAIN}.usages.{entry_id}", private=True)


class UsageTracker:
    def __init__(self, hass: HomeAssistant, coordinator: EnergyHubCoordinator, enabled: bool) -> None:
        self.hass = hass
        self.coordinator = coordinator
        self.enabled = enabled
        self.journal = Journal()
        entry_id = coordinator.config_entry.entry_id
        self.store = usages_store(hass, entry_id)
        self.appliances: dict[str, Appliance] = {}
        self._draws = DrawDetector()
        self._recent: deque[Draw] = deque(maxlen=12)
        self._uses, self._check = Recogniser(), Check()
        self._pace: deque[float] = deque(maxlen=60)
        self._humidity: deque[tuple[float, float]] = deque()
        self._gas: deque[tuple[float, float]] = deque()
        self._changes: dict[str, deque[float]] = {}
        self._watched: frozenset[str] = frozenset()
        self._humidity_entity: str | None = None
        self._unsub: Callable[[], None] | None = None
        self._unsub_all: Callable[[], None] | None = None

    # ---- life
    async def async_load(self) -> None:
        self.journal = Journal.from_json(await self.store.async_load())
        self._listen()

    async def async_save(self) -> None:
        await self.store.async_save(self.journal.to_json())

    @callback
    def stop(self) -> None:
        for unsub in (self._unsub, self._unsub_all):
            if unsub:
                unsub()
        self._unsub = self._unsub_all = None

    @callback
    def set_enabled(self, enabled: bool) -> None:
        self.enabled = enabled
        self._changes.clear()
        self._uses, self._check = Recogniser(), Check()
        self._listen()

    @callback
    def _listen(self) -> None:
        """What switches with the unknown appliances is followed only while the journal is on."""
        if self._unsub_all:
            self._unsub_all()
            self._unsub_all = None
        if self.enabled:
            self._unsub_all = self.hass.bus.async_listen(EVENT_STATE_CHANGED, self._switched)

    @callback
    def watch(self) -> None:
        """Follow the entities of the installation, again after each detection."""
        inst = self.coordinator.installation
        doors, self._humidity_entity = self._find_sensors()
        known = self.appliances
        self.appliances = {}
        for c in inst.consumers:
            if not c.power or (kind := appliance_kind(c.name, c.power)) is None:
                continue
            old = known.get(c.key)
            cycles = old.cycles if old else CycleDetector(QUIET_SECONDS.get(kind, DEFAULT_QUIET_SECONDS))
            self.appliances[c.key] = a = Appliance(c, kind, cycles, doors.get(kind) if kind in LAUNDRY else None)
            if old:
                a.litres, a.minutes, a.kwh, a.ready = old.litres, old.minutes, old.kwh, old.ready
                a.trace, a.level = old.trace, old.level
            else:
                past = [e for e in self.journal.events if e.get("key") == c.key][-10:]
                a.minutes = [(e["end"] - e["start"]) / 60 for e in past]
                a.kwh = [e["kwh"] for e in past if e.get("kwh")]
        watched = frozenset(
            e
            for e in (
                *role_entities(inst, "grid_power"),
                *role_entities(inst, "water_meter"),
                *role_entities(inst, "gas_meter"),
                *(a.source.power for a in self.appliances.values()),
                *(a.door for a in self.appliances.values()),
                self._humidity_entity,
            )
            if e
        )
        if watched != self._watched or self._unsub is None:
            if self._unsub:
                self._unsub()
            self._watched = watched
            self._unsub = async_track_state_change_event(self.hass, watched, self._changed) if watched else None

    def _find_sensors(self) -> tuple[dict[str, str], str | None]:
        """The door sensor of each kind of machine, and the humidity of the bathroom."""
        doors: dict[str, str] = {}
        humidity = None
        areas, devices = ar.async_get(self.hass), dr.async_get(self.hass)
        for entry in er.async_get(self.hass).entities.values():
            if entry.disabled_by:
                continue
            sort = entry.device_class or entry.original_device_class
            if entry.domain == "binary_sensor" and sort in ("door", "opening"):
                if kind := appliance_kind(entry.entity_id, entry.name or entry.original_name):
                    doors.setdefault(kind, entry.entity_id)
            elif humidity is None and entry.domain == "sensor" and sort == "humidity":
                device = devices.async_get(entry.device_id) if entry.device_id else None
                area_id = entry.area_id or (device.area_id if device else None)
                area = areas.async_get_area(area_id) if area_id else None
                if BATHROOM.search(slugify(f"{entry.entity_id.partition('.')[2]} {area.name if area else ''}")):
                    humidity = entry.entity_id
        return doors, humidity

    # ---- the states
    @callback
    def _switched(self, event: Event[EventStateChangedData]) -> None:
        entity_id = event.data["entity_id"]
        if entity_id.partition(".")[0] not in SWITCHED_DOMAINS:
            return
        old, new = event.data["old_state"], event.data["new_state"]
        gone = (STATE_UNAVAILABLE, STATE_UNKNOWN)
        if old is None or new is None or old.state == new.state or old.state in gone or new.state in gone:
            return
        self._changes.setdefault(entity_id, deque(maxlen=CHANGES_KEPT)).append(new.last_changed.timestamp())

    @callback
    def _changed(self, event: Event[EventStateChangedData]) -> None:
        entity_id, t = event.data["entity_id"], event.time_fired.timestamp()
        inst = self.coordinator.installation
        if entity_id in role_entities(inst, "grid_power"):
            self._pace.append(t)
            self._power(t)
        if entity_id in role_entities(inst, "water_meter"):
            self._water(t)
        if entity_id in role_entities(inst, "gas_meter"):
            self._trace_gas(t)
        if entity_id == self._humidity_entity:
            self._trace_humidity(t)
        for key, a in self.appliances.items():
            if entity_id == a.source.power:
                self._cycle(key, a, t)
            elif entity_id == a.door and (state := event.data["new_state"]) and state.state == STATE_ON:
                a.ready = None

    @callback
    def tick(self, t: float) -> None:
        """Every reading of the coordinator: what stopped sends nothing, only time says it is over."""
        self._trace_gas(t)
        self._trace_humidity(t)
        for key, a in self.appliances.items():
            self._cycle(key, a, t)
        self._water(t)
        self._power(t)

    def _cycle(self, key: str, a: Appliance, t: float) -> None:
        reading = self.coordinator.reading
        price = a.source.import_price or (reading.import_price if reading else None)
        was = a.cycles.running
        kw = self.coordinator.power_of(a.source.power)
        cycle = a.cycles.feed(t, kw, price)
        if a.cycles.running and not was:
            a.litres, a.ready = 0.0, None
            a.trace = Trace()
            a.level = ((self.coordinator.data or {}).get("outlook") or {}).get("price_level")
        if a.cycles.running and kw is not None:
            a.trace.add(t, kw)
        if cycle is None:
            return
        a.minutes = [*a.minutes, (cycle.end - cycle.start) / 60][-10:]
        a.kwh = [*a.kwh, cycle.kwh][-10:]
        if a.door and (state := self.hass.states.get(a.door)) and state.state == STATE_OFF:
            opened = state.last_changed.timestamp()
            a.ready = cycle.end if opened < cycle.end else None
        if self.enabled:
            self.journal.add_cycle(
                a.kind,
                key,
                a.source.name,
                cycle,
                a.litres,
                self._water_eur(a.litres) or 0.0,
                profile(a.trace.points, cycle.start, cycle.end),
                a.level,
            )
            self._save_later()

    def _water(self, t: float) -> None:
        index = self.coordinator.meter_index("water")
        if index is None or index[1] != "m³":
            return
        draw = self._draws.feed(t, index[0] * 1000)
        if draw is None:
            return
        self._recent.append(draw)
        machine = next((a for a in self.appliances.values() if a.kind in WET and a.cycles.running), None)
        rise = self._humidity_rise(draw, t)
        if machine and draw.litres <= MACHINE_LITRES and (rise or 0) < 5:
            machine.litres += draw.litres
            return
        if not self.enabled:
            return
        gas_kwh, gas_eur = self._gas_used(draw)
        eur = self._water_eur(draw.litres)
        if eur is not None or gas_eur is not None:
            eur = (eur or 0.0) + (gas_eur or 0.0)
        day = dt_util.as_local(dt_util.utc_from_timestamp(draw.start)).date().isoformat()
        self.journal.add_draw(draw, day, rise, gas_kwh, eur)
        self._save_later()

    def _power(self, t: float) -> None:
        """The household's power without what plugs measure, the panels and the batteries."""
        if not self.enabled or self.quality == "poor":
            return
        if (whole := self.coordinator.household_kw()) is None:
            return
        plugs = self.coordinator.plugs_kw()
        for told in self._check.feed(t, whole, plugs):
            self.journal.add_check(*told)
            self._save_later()
        kw = whole - sum(plugs.values())
        for run in self._uses.feed(t, kw):
            self.journal.add_run(run)
            self._save_later()

    @property
    def quality(self) -> str | None:
        return readings_quality(list(self._pace))

    # ---- what surrounds a draw
    def _price(self, kind: str) -> float | None:
        prices = {**self.coordinator.installation.meter_prices, **self.coordinator.cfg.meter_prices}
        return prices.get(kind)

    def _water_eur(self, litres: float) -> float | None:
        price = self._price("water")
        return litres / 1000 * price if price is not None else None

    def _trace_humidity(self, t: float) -> None:
        state = self.hass.states.get(self._humidity_entity) if self._humidity_entity else None
        try:
            value = float(state.state) if state else None
        except ValueError:
            value = None
        self._trace(self._humidity, t, value)

    def _trace_gas(self, t: float) -> None:
        index = self.coordinator.meter_index("gas")
        self._trace(self._gas, t, index[0] if index else None)

    @staticmethod
    def _trace(trace: deque[tuple[float, float]], t: float, value: float | None) -> None:
        if value is not None and (not trace or trace[-1][1] != value):
            trace.append((t, value))
        # The last value before the window still holds inside it.
        while len(trace) > 1 and trace[1][0] < t - TRACE_SECONDS:
            trace.popleft()

    def _humidity_rise(self, draw: Draw, t: float) -> float | None:
        before = [v for at, v in self._humidity if at <= draw.start]
        during = [v for at, v in self._humidity if draw.start < at <= t]
        return max([*during, before[-1]]) - before[-1] if before else None

    def _gas_used(self, draw: Draw) -> tuple[float | None, float | None]:
        """The gas burnt during a draw (kWh, eur): the hot water, when the boiler heats it as it runs."""
        before = [v for at, v in self._gas if at <= draw.start]
        during = [v for at, v in self._gas if draw.start < at]
        index = self.coordinator.meter_index("gas")
        if not before or not during or index is None:
            return None, None
        # The highest index before: the last one may be a sensor at 0 while it restarts.
        used = max(during[-1] - max(before), 0.0)
        contract = self.coordinator.cfg.meter_contracts.get("gas", {})
        factor = 1.0 if index[1] == "kWh" else contract.get("kwh_per_m3", KWH_PER_M3) if index[1] == "m³" else None
        price = self._price("gas")
        return used * factor if factor else None, used * price if price is not None else None

    # ---- what is shown to everybody
    def running(self, now: float) -> list[dict[str, Any]]:
        """The machines at work, the time left as their last cycles took it, and the laundry waiting."""
        out = []
        for key, a in self.appliances.items():
            started = a.cycles.started
            if started is None and a.ready is None:
                continue
            left = median(a.minutes) - (now - started) / 60 if started and len(a.minutes) >= 3 else None
            if started and (programme := self._programme(key, a, now)):
                left = programme.minutes - (now - started) / 60
            out.append(
                {
                    "key": key,
                    "name": a.source.name,
                    "kind": a.kind,
                    "running": started is not None,
                    "started": round(started) if started else None,
                    "minutes_left": round(left) if left and left > 0 else None,
                    # What it cost so far, when the price is known.
                    "eur": round(a.cycles.eur, 2) if started and a.cycles.eur else None,
                    "ready": round(a.ready) if a.ready else None,
                }
            )
        return out

    def _programme(self, key: str, a: Appliance, now: float) -> Programme | None:
        """The programme the machine seems to be on."""
        started = a.cycles.started
        known = [p for p in self.journal.programmes if p.key == key and p.count > 1]
        if started is None or not known:
            return None
        return recognise(known, (now - started) / 60, a.trace.used(started, now))

    def at_work(self, now: float) -> list[dict[str, Any]]:
        """The cycles going on beside the programme each one follows, for administrators."""
        out = []
        for key, a in self.appliances.items():
            if (started := a.cycles.started) is None or a.kind == "cooking" or now - started < 60:
                continue
            programme = self._programme(key, a, now)
            minutes, used = (now - started) / 60, a.trace.used(started, now)[-1][1]
            reading = self.coordinator.reading
            price = a.source.import_price or (reading.import_price if reading else None)
            left = max(programme.kwh - used, 0.0) if programme else None
            out.append(
                {
                    "key": key,
                    "kind": a.kind,
                    "name": a.source.name,
                    "minutes": round(minutes, 1),
                    "kwh": round(used, 2),
                    "curve": profile(a.trace.points, started, now),
                    "programme": programme
                    and {
                        "name": programme.name,
                        "times": programme.count,
                        "minutes": programme.minutes,
                        "curve": programme.curve,
                        # What it cost so far, and the rest at the price of now.
                        "eur": round(a.cycles.eur + left * price, 2) if price else None,
                    },
                }
            )
        return out

    def cycles(self) -> dict[str, tuple[float, float]]:
        """The usual (minutes, kWh) of the machines, once three of their cycles were seen."""
        return {
            key: (median(a.minutes), median(a.kwh))
            for key, a in self.appliances.items()
            if a.kind != "cooking" and len(a.minutes) >= 3 and len(a.kwh) >= 3
        }

    def alerts(self, now: float) -> list[dict[str, Any]]:
        out: list[dict[str, Any]] = []
        litres = refills(self._recent)
        # Over once the cistern stays quiet: the last refill is an old one.
        if litres is not None and now - self._recent[-1].end < 4 * 3600:
            out.append({"kind": "refill", "severity": "warning", "use": f"{litres:.0f} L"})
        flowing = self._draws.flowing(now)
        if flowing is not None and flowing >= LONG_FLOW_SECONDS:
            out.append({"kind": "long_flow", "severity": "warning", "hours": round(flowing / 3600)})
        out += [
            {"kind": "laundry", "severity": "info", "name": a.source.name, "since": round(a.ready)}
            for a in self.appliances.values()
            if a.ready is not None and now - a.ready >= LAUNDRY_SECONDS
        ]
        return out

    # ---- what administrators see
    def payload(self, days: int, before: float | None) -> dict[str, Any]:
        now = dt_util.now()
        midnight = now.replace(hour=0, minute=0, second=0, microsecond=0)
        first = billing.month(now.date(), self.coordinator.cfg.billing_start_day).first
        out = self.journal.payload(
            now.timestamp(),
            midnight.timestamp(),
            first.isoformat(),
            dt_util.start_of_local_day(first).timestamp(),
            days,
            before,
        )
        if self.coordinator.demo:
            return demo_usages.shown(out) | {"enabled": self.enabled}
        for shown in out["loads"]:
            load = next(x for x in self.journal.loads if x.id == shown["id"])
            entity = load.entity
            if load.name is None:
                entity = explaining_entity(load, self._changes)
            state = self.hass.states.get(entity) if entity else None
            shown["entity"], shown["entity_name"] = entity, state.name if state else None
        return {
            "enabled": self.enabled,
            "at_work": self.at_work(now.timestamp()),
            "quality": self.quality,
            "humidity": self._humidity_entity,
            "water": bool(role_entities(self.coordinator.installation, "water_meter")),
            **out,
        }

    @callback
    def _save_later(self) -> None:
        self.store.async_delay_save(self.journal.to_json, SAVE_DELAY)

    async def async_clear(self) -> None:
        self.journal = Journal()
        await self.store.async_remove()
