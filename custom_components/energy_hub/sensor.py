"""Sensors of Energy Hub: the indicators the panel computes, with long-term statistics."""

from __future__ import annotations

from collections.abc import Callable, Iterable
from dataclasses import dataclass
from datetime import date, datetime
from typing import Any

from homeassistant.components.sensor import (
    SensorDeviceClass,
    SensorEntity,
    SensorEntityDescription,
    SensorStateClass,
)
from homeassistant.const import PERCENTAGE, UnitOfEnergy, UnitOfPower, UnitOfTime
from homeassistant.core import HomeAssistant, callback
from homeassistant.helpers.device_registry import DeviceEntryType, DeviceInfo
from homeassistant.helpers.entity import Entity
from homeassistant.helpers.entity_platform import AddEntitiesCallback
from homeassistant.helpers.update_coordinator import CoordinatorEntity

from .const import DOMAIN, VERSION
from .coordinator import EnergyHubConfigEntry, EnergyHubCoordinator


def _pct(value: float | None) -> float | None:
    return None if value is None else round(value * 100, 1)


@dataclass(frozen=True, kw_only=True)
class HubSensorDescription(SensorEntityDescription):
    value: Callable[[dict[str, Any]], Any]
    attrs: Callable[[dict[str, Any]], dict[str, Any]] | None = None
    # Whether the home has it: the sensor is added the first time it does (None: always there).
    exists: Callable[[dict[str, Any]], bool] | None = None
    # Its unit, when it depends on the home: a currency, the unit of a meter.
    unit: Callable[[dict[str, Any]], str | None] | None = None


def _utility(kind: str, data: dict[str, Any]) -> dict[str, Any]:
    return next((i for i in data["utilities"]["items"] if i["kind"] == kind), {})


def _date(value: str | None) -> date | None:
    return date.fromisoformat(value) if value else None


def _outlook(key: str, **kwargs: Any) -> HubSensorDescription:
    """A sensor of the electricity bought, there once its value was known."""
    return HubSensorDescription(
        key=key,
        translation_key=key,
        value=lambda d: d["outlook"][key],
        exists=lambda d: d["outlook"][key] is not None,
        **kwargs,
    )


def _currency(data: dict[str, Any]) -> str:
    return data["currency"]


def _meter_sensors(kind: str, icon: str) -> tuple[HubSensorDescription, ...]:
    """The water's or the gas's use of the day, cost of the month and its projection."""

    def cost(key: str, field: str) -> HubSensorDescription:
        return HubSensorDescription(
            key=f"{kind}_{key}",
            translation_key=f"{kind}_{key}",
            device_class=SensorDeviceClass.MONETARY,
            state_class=SensorStateClass.TOTAL,
            icon="mdi:cash",
            value=lambda d: _utility(kind, d).get(field),
            exists=lambda d: _utility(kind, d).get(field) is not None,
            unit=_currency,
        )

    return (
        HubSensorDescription(
            key=f"{kind}_today",
            translation_key=f"{kind}_today",
            state_class=SensorStateClass.TOTAL,
            icon=icon,
            value=lambda d: _utility(kind, d).get("today"),
            attrs=lambda d: {k: v for k, v in _utility(kind, d).items() if k in ("month", "projected", "last_year")},
            exists=lambda d: bool(_utility(kind, d)),
            unit=lambda d: _utility(kind, d).get("unit"),
        ),
        cost("month_cost", "eur"),
        cost("month_forecast", "projected_eur"),
    )


SENSORS: tuple[HubSensorDescription, ...] = (
    HubSensorDescription(
        key="self_consumption",
        translation_key="self_consumption",
        native_unit_of_measurement=PERCENTAGE,
        state_class=SensorStateClass.MEASUREMENT,
        icon="mdi:home-lightning-bolt",
        value=lambda d: _pct(d["today"]["self_consumption"]),
    ),
    HubSensorDescription(
        key="self_sufficiency",
        translation_key="self_sufficiency",
        native_unit_of_measurement=PERCENTAGE,
        state_class=SensorStateClass.MEASUREMENT,
        icon="mdi:shield-sun",
        value=lambda d: _pct(d["today"]["self_sufficiency"]),
    ),
    HubSensorDescription(
        key="pv_energy_today",
        translation_key="pv_energy_today",
        device_class=SensorDeviceClass.ENERGY,
        native_unit_of_measurement=UnitOfEnergy.KILO_WATT_HOUR,
        state_class=SensorStateClass.TOTAL,
        value=lambda d: d["today"]["pv_kwh"],
    ),
    HubSensorDescription(
        key="specific_yield",
        translation_key="specific_yield",
        native_unit_of_measurement="kWh/kWp",
        state_class=SensorStateClass.MEASUREMENT,
        icon="mdi:solar-power-variant",
        value=lambda d: d["today"]["specific_yield"],
    ),
    HubSensorDescription(
        key="performance_index",
        translation_key="performance_index",
        native_unit_of_measurement=PERCENTAGE,
        state_class=SensorStateClass.MEASUREMENT,
        icon="mdi:target",
        value=lambda d: _pct(d["today"]["epi"]),
    ),
    HubSensorDescription(
        key="losses_today",
        translation_key="losses_today",
        device_class=SensorDeviceClass.ENERGY,
        native_unit_of_measurement=UnitOfEnergy.KILO_WATT_HOUR,
        state_class=SensorStateClass.TOTAL,
        icon="mdi:trending-down",
        value=lambda d: round(
            sum(v or 0 for k, v in d["losses"]["today"].items() if k not in ("potential", "produced")), 2
        ),
        attrs=lambda d: {k: v for k, v in d["losses"]["today"].items() if k not in ("potential", "produced")},
    ),
    HubSensorDescription(
        key="clipping_today",
        translation_key="clipping_today",
        device_class=SensorDeviceClass.ENERGY,
        native_unit_of_measurement=UnitOfEnergy.KILO_WATT_HOUR,
        state_class=SensorStateClass.TOTAL,
        icon="mdi:chart-bell-curve",
        value=lambda d: d["losses"]["today"]["clipping"],
    ),
    HubSensorDescription(
        key="battery_soc",
        translation_key="battery_soc",
        device_class=SensorDeviceClass.BATTERY,
        native_unit_of_measurement=PERCENTAGE,
        state_class=SensorStateClass.MEASUREMENT,
        value=lambda d: (
            round(d["batteries"]["fleet"]["soc"], 1)
            if d["batteries"]["fleet"] and d["batteries"]["fleet"]["soc"] is not None
            else None
        ),
        attrs=lambda d: {
            "batteries": [
                {"name": b["name"], "soc": b["soc"], "power_kw": b["power_kw"]} for b in d["batteries"]["items"]
            ]
        },
    ),
    HubSensorDescription(
        key="battery_power",
        translation_key="battery_power",
        device_class=SensorDeviceClass.POWER,
        native_unit_of_measurement=UnitOfPower.KILO_WATT,
        state_class=SensorStateClass.MEASUREMENT,
        value=lambda d: d["live"]["battery_kw"],
    ),
    HubSensorDescription(
        key="battery_autonomy",
        translation_key="battery_autonomy",
        device_class=SensorDeviceClass.DURATION,
        native_unit_of_measurement=UnitOfTime.HOURS,
        state_class=SensorStateClass.MEASUREMENT,
        icon="mdi:timer-sand",
        value=lambda d: d["batteries"]["autonomy_h"],
    ),
    HubSensorDescription(
        key="savings_today",
        translation_key="savings_today",
        device_class=SensorDeviceClass.MONETARY,
        state_class=SensorStateClass.TOTAL,
        icon="mdi:piggy-bank-outline",
        value=lambda d: d["finances"]["today"],
    ),
    HubSensorDescription(
        key="alerts",
        translation_key="alerts",
        state_class=SensorStateClass.MEASUREMENT,
        icon="mdi:bell-alert-outline",
        value=lambda d: len(d["alerts"]),
        attrs=lambda d: {"alerts": d["alerts"]},
    ),
    _outlook("price", unit=lambda d: f"{d['currency']}/kWh", state_class=SensorStateClass.MEASUREMENT, icon="mdi:cash"),
    _outlook(
        "price_level", device_class=SensorDeviceClass.ENUM, options=["cheap", "normal", "dear"], icon="mdi:tag-outline"
    ),
    _outlook("next_offpeak", device_class=SensorDeviceClass.TIMESTAMP, icon="mdi:clock-start"),
    *(
        _outlook(key, unit=_currency, device_class=SensorDeviceClass.MONETARY, state_class=SensorStateClass.TOTAL)
        for key in ("cost_today", "month_cost", "month_forecast")
    ),
    _outlook(
        "standby",
        device_class=SensorDeviceClass.POWER,
        native_unit_of_measurement=UnitOfPower.WATT,
        state_class=SensorStateClass.MEASUREMENT,
    ),
    _outlook(
        "surplus",
        device_class=SensorDeviceClass.POWER,
        native_unit_of_measurement=UnitOfPower.KILO_WATT,
        state_class=SensorStateClass.MEASUREMENT,
        icon="mdi:solar-power",
    ),
    HubSensorDescription(
        key="pv_energy_tomorrow",
        translation_key="pv_energy_tomorrow",
        native_unit_of_measurement=UnitOfEnergy.KILO_WATT_HOUR,
        device_class=SensorDeviceClass.ENERGY,
        icon="mdi:weather-sunny",
        value=lambda d: (d["planner"]["tomorrow"] or {}).get("pv_kwh"),
        attrs=lambda d: {"surplus_kwh": (d["planner"]["tomorrow"] or {}).get("surplus_kwh")},
        exists=lambda d: d["planner"]["tomorrow"] is not None,
    ),
    HubSensorDescription(
        key="soiling_loss",
        translation_key="soiling_loss",
        native_unit_of_measurement=PERCENTAGE,
        state_class=SensorStateClass.MEASUREMENT,
        suggested_display_precision=1,
        icon="mdi:solar-panel",
        value=lambda d: _pct((d["trends"]["soiling"] or {}).get("loss")),
        # Not before the clear days needed to tell the dirt from the weather.
        exists=lambda d: (d["trends"]["soiling"] or {}).get("loss") is not None,
    ),
    HubSensorDescription(
        key="heating_week",
        translation_key="heating_week",
        native_unit_of_measurement=UnitOfEnergy.KILO_WATT_HOUR,
        device_class=SensorDeviceClass.ENERGY,
        icon="mdi:radiator",
        value=lambda d: (d["heating"] or {}).get("week_kwh"),
        attrs=lambda d: {"cost": (d["heating"] or {}).get("week_eur"), "days": (d["heating"] or {}).get("week")},
        exists=lambda d: (d["heating"] or {}).get("week_kwh") is not None,
    ),
    HubSensorDescription(
        key="tank_order",
        translation_key="tank_order",
        device_class=SensorDeviceClass.DATE,
        icon="mdi:propane-tank-outline",
        value=lambda d: _date(((d["heating"] or {}).get("tank") or {}).get("order_before")),
        exists=lambda d: bool((d["heating"] or {}).get("tank")),
    ),
    *_meter_sensors("water", "mdi:water"),
    *_meter_sensors("gas", "mdi:fire"),
    HubSensorDescription(
        key="total_month_forecast",
        translation_key="total_month_forecast",
        device_class=SensorDeviceClass.MONETARY,
        state_class=SensorStateClass.TOTAL,
        icon="mdi:cash-multiple",
        value=lambda d: (d["utilities"]["total"] or {}).get("projected_eur"),
        exists=lambda d: bool(d["utilities"]["total"]),
        unit=_currency,
    ),
)


def add_when_found(
    entry: EnergyHubConfigEntry,
    async_add_entities: AddEntitiesCallback,
    descriptions: Iterable[Any],
    entity: Callable[[EnergyHubCoordinator, Any], Entity],
) -> None:
    """Add each entity as soon as the home has what it shows: at start-up, or after a later update."""
    coordinator = entry.runtime_data
    waiting = list(descriptions)

    @callback
    def add() -> None:
        data = coordinator.data
        found = [d for d in waiting if d.exists is None or (data is not None and d.exists(data))]
        if found:
            waiting[:] = [d for d in waiting if d not in found]
            async_add_entities(entity(coordinator, d) for d in found)

    add()
    entry.async_on_unload(coordinator.async_add_listener(add))


async def async_setup_entry(
    hass: HomeAssistant, entry: EnergyHubConfigEntry, async_add_entities: AddEntitiesCallback
) -> None:
    add_when_found(entry, async_add_entities, SENSORS, HubSensor)


def device_info(coordinator: EnergyHubCoordinator) -> DeviceInfo:
    return DeviceInfo(
        identifiers={(DOMAIN, DOMAIN)},
        name="Energy Hub",
        manufacturer="juju35",
        model="Demo" if coordinator.demo else "Energy Hub",
        sw_version=VERSION,
        entry_type=DeviceEntryType.SERVICE,
    )


class HubSensor(CoordinatorEntity[EnergyHubCoordinator], SensorEntity):
    _attr_has_entity_name = True
    entity_description: HubSensorDescription

    def __init__(self, coordinator: EnergyHubCoordinator, description: HubSensorDescription) -> None:
        super().__init__(coordinator)
        self.entity_description = description
        self._attr_unique_id = f"{DOMAIN}_{description.key}"
        if description.device_class is SensorDeviceClass.MONETARY:
            self._attr_native_unit_of_measurement = coordinator.cfg.currency
        self._attr_device_info = device_info(coordinator)

    @property
    def native_unit_of_measurement(self) -> str | None:
        description = self.entity_description
        if description.unit is not None and self.coordinator.data is not None:
            return description.unit(self.coordinator.data)
        return super().native_unit_of_measurement

    @property
    def native_value(self) -> Any:
        if self.coordinator.data is None:
            return None
        value = self.entity_description.value(self.coordinator.data)
        if value is not None and self.device_class is SensorDeviceClass.TIMESTAMP:
            return datetime.fromisoformat(value)
        return value

    @property
    def extra_state_attributes(self) -> dict[str, Any] | None:
        if self.coordinator.data is None or self.entity_description.attrs is None:
            return None
        return self.entity_description.attrs(self.coordinator.data)
