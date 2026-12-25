"""Binary sensors of Energy Hub: a water leak and the off-peak hours, to start an automation from."""

from __future__ import annotations

from collections.abc import Callable
from dataclasses import dataclass
from typing import Any

from homeassistant.components.binary_sensor import (
    BinarySensorDeviceClass,
    BinarySensorEntity,
    BinarySensorEntityDescription,
)
from homeassistant.core import HomeAssistant
from homeassistant.helpers.entity_platform import AddEntitiesCallback
from homeassistant.helpers.update_coordinator import CoordinatorEntity

from .const import DOMAIN
from .coordinator import EnergyHubConfigEntry, EnergyHubCoordinator
from .sensor import add_when_found, device_info


@dataclass(frozen=True, kw_only=True)
class HubBinaryDescription(BinarySensorEntityDescription):
    value: Callable[[dict[str, Any]], bool | None]
    exists: Callable[[dict[str, Any]], bool]


def _water(data: dict[str, Any]) -> dict[str, Any] | None:
    return next((i for i in data["utilities"]["items"] if i["kind"] == "water"), None)


BINARY_SENSORS = (
    HubBinaryDescription(
        key="water_leak",
        translation_key="water_leak",
        device_class=BinarySensorDeviceClass.PROBLEM,
        icon="mdi:water-alert",
        value=lambda d: bool((_water(d) or {}).get("leak")),
        exists=lambda d: _water(d) is not None,
    ),
    HubBinaryDescription(
        key="offpeak",
        translation_key="offpeak",
        icon="mdi:clock-check-outline",
        value=lambda d: d["outlook"]["offpeak"],
        exists=lambda d: d["outlook"]["offpeak"] is not None,
    ),
)


async def async_setup_entry(
    hass: HomeAssistant, entry: EnergyHubConfigEntry, async_add_entities: AddEntitiesCallback
) -> None:
    add_when_found(entry, async_add_entities, BINARY_SENSORS, HubBinarySensor)


class HubBinarySensor(CoordinatorEntity[EnergyHubCoordinator], BinarySensorEntity):
    _attr_has_entity_name = True
    entity_description: HubBinaryDescription

    def __init__(self, coordinator: EnergyHubCoordinator, description: HubBinaryDescription) -> None:
        super().__init__(coordinator)
        self.entity_description = description
        self._attr_unique_id = f"{DOMAIN}_{description.key}"
        self._attr_device_info = device_info(coordinator)

    @property
    def is_on(self) -> bool | None:
        return self.entity_description.value(self.coordinator.data) if self.coordinator.data else None
