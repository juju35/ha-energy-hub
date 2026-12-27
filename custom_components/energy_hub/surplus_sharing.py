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


def _store(hass: HomeAssistant, entry_id: str) -> Store[dict[str, float]]:
    return Store(hass, STORAGE_VERSION, f"{DOMAIN}.surplus.{entry_id}")


async def _switch(hass: HomeAssistant, entity: str, *, on: bool) -> bool:
    service = SERVICE_TURN_ON if on else SERVICE_TURN_OFF
    try:
        await hass.services.async_call(entity.partition(".")[0], service, {"entity_id": entity}, blocking=True)
    except HomeAssistantError as err:
        _LOGGER.warning("Energy Hub: %s could not be switched with the surplus: %s", entity, err)
        return False
    except Exception:  # noqa: BLE001
        # An error of the switch's own integration (a cloud that times out) must not stop Energy Hub. The order may have
        # gone through all the same: the state of the switch will tell.
        _LOGGER.warning("Energy Hub: no answer from %s, switched with the surplus", entity, exc_info=True)
    return True


async def async_forget(hass: HomeAssistant, entry_id: str) -> None:
    """The integration is removed: what it had started is stopped."""
    store = _store(hass, entry_id)
    for entity in await store.async_load() or {}:
        await _switch(hass, entity, on=False)
    await store.async_remove()


class SurplusSharing:
    def __init__(self, hass: HomeAssistant, coordinator: EnergyHubCoordinator) -> None:
        self.hass = hass
        cfg = coordinator.cfg
        # The demo has nothing to switch.
        wanted = [] if cfg.demo else cfg.surplus
        self.sharing = Sharing([Device(d["entity"], d.get("name") or "", d["power"], d["minutes"]) for d in wanted])
        entry_id = coordinator.config_entry.entry_id
        # What was started here, so that a restart does not forget to stop it.
        self.store = _store(hass, entry_id)

    async def async_load(self) -> None:
        known = {d.entity for d in self.sharing.devices}
        self.sharing.started = dict(await self.store.async_load() or {})
        # One taken off the list while it ran is stopped all the same, once its switch answers.
        self.sharing.stopping = dict.fromkeys(set(self.sharing.started) - known, 0.0)

    def _on(self, entity: str) -> bool | None:
        state = self.hass.states.get(entity)
        return {STATE_ON: True, STATE_OFF: False}.get(state.state) if state else None

    async def async_update(self, t: float, reading: Reading | None) -> None:
        if not self.sharing.devices and not self.sharing.started:
            return
        before = dict(self.sharing.started)
        on = {e: self._on(e) for e in {*(d.entity for d in self.sharing.devices), *self.sharing.started}}
        if move := self.sharing.decide(t, reading.grid_kw if reading else None, on):
            entity, wanted = move
            if not await self._switch(entity, on=wanted) and wanted:
                self.sharing.started.pop(entity, None)
        if self.sharing.started != before:
            await self.store.async_save(self.sharing.started)

    async def async_stop(self) -> None:
        """Disabled: nobody would stop them any more."""
        for entity in list(self.sharing.started):
            await self._switch(entity, on=False)
        if self.sharing.started:
            self.sharing.started = {}
            await self.store.async_save({})

    async def _switch(self, entity: str, *, on: bool) -> bool:
        return await _switch(self.hass, entity, on=on)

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
