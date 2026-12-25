"""Switches the appliances of ``surplus:`` with the solar surplus. Nothing is switched without that list in the YAML."""

from __future__ import annotations

import logging
from typing import TYPE_CHECKING, Any

from homeassistant.const import SERVICE_TURN_OFF, SERVICE_TURN_ON, STATE_OFF, STATE_ON
from homeassistant.core import HomeAssistant
from homeassistant.exceptions import HomeAssistantError
from homeassistant.helpers.storage import Store

from .analytics.surplus import Device, Sharing
from .const import DOMAIN, STORAGE_VERSION
from .history import Reading

if TYPE_CHECKING:
    from .coordinator import EnergyHubCoordinator

_LOGGER = logging.getLogger(__name__)


class SurplusSharing:
    def __init__(self, hass: HomeAssistant, coordinator: EnergyHubCoordinator) -> None:
        self.hass = hass
        cfg = coordinator.cfg
        # The demo has nothing to switch.
        wanted = [] if cfg.demo else cfg.surplus
        self.sharing = Sharing([Device(d["entity"], d.get("name") or "", d["power"], d["minutes"]) for d in wanted])
        entry_id = coordinator.config_entry.entry_id
        # What was started here, so that a restart does not forget to stop it.
        self.store: Store[dict[str, float]] = Store(hass, STORAGE_VERSION, f"{DOMAIN}.surplus.{entry_id}")

    async def async_load(self) -> None:
        if not self.sharing.devices:
            return
        known = {d.entity for d in self.sharing.devices}
        started = await self.store.async_load() or {}
        self.sharing.started = {e: t for e, t in started.items() if e in known}
        # One taken off the list while it ran is stopped all the same.
        for entity in set(started) - known:
            await self._switch(entity, on=False)

    def _on(self, entity: str) -> bool | None:
        state = self.hass.states.get(entity)
        return {STATE_ON: True, STATE_OFF: False}.get(state.state) if state else None

    async def async_update(self, t: float, reading: Reading | None) -> None:
        if not self.sharing.devices:
            return
        before = dict(self.sharing.started)
        on = {d.entity: self._on(d.entity) for d in self.sharing.devices}
        if move := self.sharing.decide(t, reading.grid_kw if reading else None, on):
            entity, wanted = move
            if not await self._switch(entity, on=wanted) and wanted:
                self.sharing.started.pop(entity, None)
        if self.sharing.started != before:
            await self.store.async_save(self.sharing.started)

    async def async_stop(self) -> None:
        """Unloaded: nobody would stop them any more."""
        for entity in list(self.sharing.started):
            await self._switch(entity, on=False)
        if self.sharing.started:
            self.sharing.started = {}
            await self.store.async_save({})

    async def _switch(self, entity: str, *, on: bool) -> bool:
        service = SERVICE_TURN_ON if on else SERVICE_TURN_OFF
        try:
            await self.hass.services.async_call(entity.partition(".")[0], service, {"entity_id": entity}, blocking=True)
        except HomeAssistantError as err:
            _LOGGER.warning("Energy Hub: %s could not be switched with the surplus: %s", entity, err)
            return False
        return True

    def state(self) -> dict[str, Any] | None:
        """What the panel shows: the surplus, and each appliance in its order."""
        if not self.sharing.devices:
            return None
        surplus = self.sharing.available
        rows = []
        for d in self.sharing.devices:
            state = self.hass.states.get(d.entity)
            on = self._on(d.entity)
            kind = {True: "manual", False: "waiting"}.get(on, "missing")
            if d.entity in self.sharing.started:
                kind = "running"
            rows.append({"name": d.name or (state.name if state else d.entity), "kw": d.kw, "state": kind})
        return {"kw": round(max(surplus, 0.0), 2) if surplus is not None else None, "devices": rows}
