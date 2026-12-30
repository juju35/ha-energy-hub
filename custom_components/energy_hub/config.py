"""YAML configuration of Energy Hub: everything is optional, the detection fills the rest.

```yaml
energy_hub:
  demo: false
  view: auto                    # auto, solar, home (without solar panels)
  budget: 170                   # electricity budget of a month, subscription included
  billing_start_day: 15         # the bill runs from the 15th to the 14th (1, the calendar month, by default)
  contracts:                    # the electricity contracts paid by instalments
    year_start: "01-01"         # month and day the year of the contracts starts on
    home: {subscription: 144, instalment: 50}        # subscription a year, instalment a month
    after_home: {subscription: 96, instalment: 90}   # the consumers with solar_after_home
    separate: {instalment: 40}                       # the consumers with separate_meter
    export: {instalment: 25, year_start: "04-01"}    # what is sold; a contract may have its own year
  planes:
    - kwp: 3.0
      tilt: 30
      azimuth: 225
  inverter_max_kw: 4.6
  export_limit_kw: 3
  entities:                     # override a detected role
    pv_power: sensor.inverter_input_power
  batteries:
    maison:
      name: Maison
      soc: sensor.battery_state_of_capacity
      power: sensor.battery_charge_discharge_power
      capacity_kwh: 15            # or capacity: sensor.battery_capacity (kWh, Wh)
      reserve: 10
      cells: sensor.jk_bms_cell_*
  ignore:
    - sensor.zendure_ac_input
  panels:                       # panels no profile finds (template sensors…); strings: works the same
    - name: TM 1
      power: sensor.solar_tm_l2000m_pv1_power
  consumers:                    # large consumers drawn apart in the curve and the flow
    wallbox:
      name: EV charger
      power: sensor.wallbox_power
      kind: ev_charger            # ev_charger, heat_pump, heating, climate, water_heater, other (icon and colour)
      power_kw: 7.4               # what it draws while running, for the Planner until the power sensor tells
    heat_pump:
      energy: sensor.heat_pump_energy   # power derived from the energy when no power sensor is given
      import_price: 0.24          # its own price per kWh drawn from the grid, or an entity that holds it
      separate_meter: true        # on its own meter: no solar reaches it, outside the main contract
      # solar_after_home: true    # instead: two meters in a row, only the solar the home leaves reaches it
  tariff:
    import: 0.2016              # flat price when no contract is known, or an entity that holds it (export too)
    export: 0.04
    contract: tempo             # base, hphc, tempo, ejp, zen_weekend, zen_weekend_hc, zen_flex (Tarif EDF: detected)
    kva: 9
    offpeak: "22:00-06:00"      # your Enedis off-peak hours
    price: sensor.tarif_actuel_tempo_9kva_ttc
    color: sensor.rte_tempo_couleur_actuelle
    color_next: sensor.rte_tempo_prochaine_couleur
    water: 4.30                 # price of a unit of the water and gas meters
    gas: 1.12
    offers:                     # override the embedded grid, or add an offer to compare
      zen_weekend:
        prices: {week: 0.2285, weekend: 0.1710}
  weather: weather.home         # cloud cover for the expected production (irradiance sensor: entities)
  mute_alerts: [standby]        # alerts neither shown nor notified
  tank:                         # heating without town gas
    fuel: oil                   # oil (L), pellets (kg) or propane (kg)
    level: sensor.tank_level    # in %, or in the fuel's unit
    capacity: 2000
    reserve: 200                # said when to order; a tenth of the capacity by default
    price: 1.15                 # per L or kg
  installation:
    cost: 9800
    subsidy: 1140
    commissioned: 2023-04-12
  notify: notify.notify_hub
```
"""

from __future__ import annotations

import logging
import math
import re
from dataclasses import dataclass, field
from datetime import date
from itertools import pairwise
from typing import Any

import voluptuous as vol
from homeassistant.helpers import config_validation as cv

from .analytics.clearsky import Plane
from .analytics.tariffs import CONTRACTS, missing_prices
from .analytics.tariffs import offers as tariff_offers
from .const import (
    ALERT_KINDS,
    CONF_AZIMUTH,
    CONF_BATTERIES,
    CONF_BILLING_START_DAY,
    CONF_BUDGET,
    CONF_CONSUMERS,
    CONF_CONTRACTS,
    CONF_COUNT_IN_TOTAL,
    CONF_DEMO,
    CONF_ENTITIES,
    CONF_EXPORT_LIMIT_KW,
    CONF_FORECAST,
    CONF_HOUSEHOLD,
    CONF_IGNORE,
    CONF_INSTALLATION,
    CONF_INVERTER_MAX_KW,
    CONF_KWP,
    CONF_MUTE_ALERTS,
    CONF_NOTIFY,
    CONF_OCCUPANTS,
    CONF_PANELS,
    CONF_PLANES,
    CONF_SHOW_PANEL,
    CONF_STRINGS,
    CONF_SURPLUS,
    CONF_TANK,
    CONF_TARIFF,
    CONF_TILT,
    CONF_VIEW,
    CONF_WEATHER,
    VIEWS,
)

ROLES = (
    "pv_power",
    "pv_energy",
    "grid_power",
    "grid_import_energy",
    "grid_export_energy",
    "load_power",
    "forecast_power",
    "forecast_energy_today",
    "forecast_energy_tomorrow",
    "irradiance",
    "tariff_price",
    "price_forecast",
    "export_price",
    "tariff_color",
    "tariff_color_next",
    "ecowatt",
    "water_meter",
    "gas_meter",
    "outdoor_temperature",
)
# Announced once a day or only when there is something to say: unknown in between, which is no fault to report.
ANNOUNCED_ROLES = ("tariff_color_next", "ecowatt", "forecast_energy_tomorrow", "price_forecast")
# Shown by the view without solar only.
HOME_ROLES = ("water_meter", "gas_meter", "outdoor_temperature")
_LOGGER = logging.getLogger(__name__)
# Gross calorific value of natural gas in France (type H) once corrected for the altitude, when the bill's is not given.
KWH_PER_M3 = 11.2
KINDS = ("base", "hphc", "tempo", "ejp", "weekend", "weekend_hphc", "flex")
OFFPEAK_RE = r"^\s*\d{1,2}:\d{2}-\d{1,2}:\d{2}(\s*,\s*\d{1,2}:\d{2}-\d{1,2}:\d{2})*\s*$"


def _finite(minimum: float | None = None, maximum: float | None = 1e9, *, min_included: bool = True) -> Any:
    def _check(value: float) -> float:
        if not math.isfinite(value):
            raise vol.Invalid("value must be finite")
        return value

    validators: list[Any] = [vol.Coerce(float), _check]
    if minimum is not None or maximum is not None:
        validators.append(vol.Range(min=minimum, max=maximum, min_included=min_included))
    return vol.All(*validators)


def _notify_target(value: Any) -> str:
    text = cv.string(value)
    if text.startswith("notify.") or text == "persistent_notification.create":
        return text
    raise vol.Invalid("notify target must be a notify.* entity or action, or persistent_notification.create")


PRICE_DOMAINS = ("sensor", "input_number", "number")


def _price(value: Any) -> float | str:
    """A price per kWh, or the entity that holds it (#151)."""
    if isinstance(value, str) and value.split(".", 1)[0].strip().lower() in PRICE_DOMAINS:
        return cv.entity_id(value)
    try:
        return _finite(0)(value)
    except vol.Invalid as err:
        raise vol.Invalid(f"expected a price, or a {', '.join(PRICE_DOMAINS)} entity") from err


def _number_or_entity(value: float | str | None) -> tuple[float | None, str | None]:
    """What ``_price`` accepted, as (price, entity)."""
    return (None, value) if isinstance(value, str) else (value, None)


SHORT_TEXT = vol.All(cv.string, vol.Length(max=120))
POSITIVE = _finite(0)
ABOVE_ZERO = _finite(0, min_included=False)


def _has_price(value: dict[str, Any]) -> dict[str, Any]:
    if "price" not in value and "price_kwh" not in value:
        raise vol.Invalid("a price is needed: price (per unit of the meter), or price_kwh for the gas")
    return value


def _ascending(value: list[dict[str, float]]) -> list[dict[str, float]]:
    if any(a["up_to"] >= b["up_to"] for a, b in pairwise(value)):
        raise vol.Invalid("the tiers go from the lowest up_to to the highest")
    return value


WATER_SCHEMA = {
    vol.Optional("price"): POSITIVE,
    # A year.
    vol.Optional("subscription"): POSITIVE,
    # Price of the first units of the year, `price` above the last one.
    vol.Optional("tiers"): vol.All(
        [{vol.Required("up_to"): ABOVE_ZERO, vol.Required("price"): POSITIVE}], vol.Length(max=20), _ascending
    ),
}
GAS_SCHEMA = {
    **WATER_SCHEMA,
    # The bill's price is per kWh, and its factor turns the meter's m³ into kWh.
    vol.Optional("price_kwh"): POSITIVE,
    vol.Optional("kwh_per_m3"): ABOVE_ZERO,
}


def _meter_price(schema: dict[Any, Any]) -> vol.Any:
    """A price per unit, or a mapping with the subscription and the tiers."""
    return vol.Any(vol.All(POSITIVE, lambda price: {"price": price}), vol.All(schema, _has_price))


BUDGETS = ("electricity", "water", "gas", "tank", "total")
BUDGET_SCHEMA = vol.Any(
    vol.All(_finite(1), lambda amount: {"electricity": amount}),
    {vol.Optional(kind): _finite(1) for kind in BUDGETS},
)
# Every month has the 28th.
BILLING_START_DAY = vol.All(vol.Coerce(int), vol.Range(min=1, max=28))
# The electricity contracts: the home's, the one of the consumers between the two meters, the one of those on a meter
# apart, and what is sold.
CONTRACT_KINDS = ("home", "after_home", "separate", "export")


def _year_start(value: Any) -> str:
    """The month and the day a year starts on, "MM-DD": a day every month has."""
    found = re.fullmatch(r"(\d{1,2})-(\d{1,2})", value.strip()) if isinstance(value, str) else None
    month, day = map(int, found.groups()) if found else (0, 0)
    if not (1 <= month <= 12 and 1 <= day <= 28):
        raise vol.Invalid('expected a month and a day from 1 to 28, as "03-15"')
    return f"{month:02d}-{day:02d}"


def month_day(year_start: str | None) -> tuple[int, int] | None:
    """The month and the day of a valid "MM-DD"."""
    return (int(year_start[:2]), int(year_start[3:])) if year_start else None


def _has_terms(value: dict[str, Any]) -> dict[str, Any]:
    if "subscription" not in value and "instalment" not in value:
        raise vol.Invalid("a contract needs a subscription (a year) or an instalment (a month)")
    return value


CONTRACTS_SCHEMA = {
    vol.Optional("year_start"): _year_start,
    # A subscription a year, as for the water and the gas; an instalment a month; its own year when it is another one.
    **{
        vol.Optional(kind): vol.All(
            {
                vol.Optional("subscription"): POSITIVE,
                vol.Optional("instalment"): POSITIVE,
                vol.Optional("year_start"): _year_start,
            },
            _has_terms,
        )
        for kind in CONTRACT_KINDS
    },
}
# What the Settings tab saves; None (or a budget left out) gives the choice back to the YAML.
HOUSEHOLD_SCHEMA = {
    vol.Optional("water"): vol.Any(None, vol.All(WATER_SCHEMA, _has_price)),
    vol.Optional("gas"): vol.Any(None, vol.All(GAS_SCHEMA, _has_price)),
    vol.Optional("budget"): {vol.Optional(kind): _finite(1) for kind in BUDGETS},
    vol.Optional(CONF_CONTRACTS): CONTRACTS_SCHEMA,
    vol.Optional("occupants"): vol.Any(None, vol.All(vol.Coerce(int), vol.Range(min=1, max=30))),
    vol.Optional(CONF_BILLING_START_DAY): vol.Any(None, BILLING_START_DAY),
}

OFFER_SCHEMA = vol.Schema(
    {
        vol.Optional("name"): SHORT_TEXT,
        vol.Optional("kind"): vol.In(KINDS),
        vol.Optional("subscription"): _finite(0),
        vol.Optional("prices", default=dict): {SHORT_TEXT: _finite(0)},
    }
)


def _peak_power(minimum: float) -> Any:
    """A peak power in kWp. A value above 1000 is a power typed in Wp (5955 for 5.955 kWp, #51): read in kWp."""

    def _from_watts(value: float) -> float:
        if not math.isfinite(value):
            raise vol.Invalid("value must be finite")
        return value / 1000 if value > 1000 else value

    return vol.All(vol.Coerce(float), _from_watts, vol.Range(min=minimum, max=1000))


PLANE_SCHEMA = vol.Schema(
    {
        vol.Required(CONF_KWP): _peak_power(0.05),
        vol.Optional(CONF_TILT, default=30): vol.All(vol.Coerce(float), vol.Range(min=0, max=90)),
        vol.Optional(CONF_AZIMUTH, default=180): vol.All(vol.Coerce(float), vol.Range(min=0, max=360)),
    }
)

MULTI_ROLES = ("pv_power",)  # roles where every entity counts, instead of the first available one


def entity_ids(value: str | list[str] | None) -> list[str]:
    """A role's entities, always as a list: a single entity, or several added together."""
    if not value:
        return []
    if isinstance(value, str):
        return [value]
    return [e for e in value if e]


def _roles(values: dict[str, Any]) -> dict[str, list[str]]:
    """Keep the roles that got an entity, all as lists."""
    return {role: ids for role, value in values.items() if (ids := entity_ids(value))}


def _both_powers(value: dict[str, Any]) -> dict[str, Any]:
    if ("charge_power" in value) != ("discharge_power" in value):
        raise vol.Invalid("charge_power and discharge_power go together")
    if "charge_power" in value and "power" in value:
        raise vol.Invalid("give either power, or charge_power and discharge_power")
    return value


BATTERY_SCHEMA = vol.All(
    vol.Schema(
        {
            vol.Optional("name"): cv.string,
            vol.Optional("soc"): cv.entity_id,
            vol.Optional("power"): cv.entity_id,
            # Two sensors instead of one signed power: what goes in, and what comes out (#153).
            vol.Optional("charge_power"): cv.entity_id,
            vol.Optional("discharge_power"): cv.entity_id,
            vol.Optional("power_sign", default="charge_positive"): vol.In(["charge_positive", "discharge_positive"]),
            vol.Optional("capacity_kwh"): vol.All(vol.Coerce(float), vol.Range(min=0.1)),
            # The usable capacity read from a sensor (kWh, Wh or MWh), when the battery reports it; capacity_kwh wins.
            vol.Optional("capacity"): cv.entity_id,
            # The energy left in the battery (kWh, Wh): divided by the SoC it gives the capacity nothing else reports.
            vol.Optional("remaining_energy"): cv.entity_id,
            vol.Optional("reserve", default=10): vol.All(vol.Coerce(float), vol.Range(min=0, max=100)),
            vol.Optional("soh"): cv.entity_id,
            vol.Optional("cycles"): cv.entity_id,
            vol.Optional("temperature"): cv.entity_id,
            vol.Optional("cells"): cv.string,
            vol.Optional("cell_temperatures"): cv.string,
            vol.Optional("cells_per_module"): vol.All(vol.Coerce(int), vol.Range(min=1)),
            # Where the battery sits: on the inverter's DC bus (hybrid inverter) or on the AC side. Unset: guessed from
            # the integration that provides it (#47).
            vol.Optional("coupling"): vol.In(["dc", "ac"]),
        }
    ),
    _both_powers,
)

CONSUMER_KINDS = ("ev_charger", "heat_pump", "heating", "climate", "water_heater", "other")


def _power_or_energy(value: dict[str, Any]) -> dict[str, Any]:
    if not value.get("power") and not value.get("energy"):
        raise vol.Invalid("a consumer needs a power or an energy entity")
    return value


def _one_meter(value: dict[str, Any]) -> dict[str, Any]:
    if value.get("separate_meter") and value.get("solar_after_home"):
        raise vol.Invalid("separate_meter (no solar) and solar_after_home exclude each other")
    return value


CONSUMER_SCHEMA = vol.All(
    vol.Schema(
        {
            vol.Optional("name"): cv.string,
            vol.Optional("power"): cv.entity_id,
            vol.Optional("energy"): cv.entity_id,
            vol.Optional("kind", default="other"): vol.In(CONSUMER_KINDS),
            # What it draws while running, for the planner until its power sensor has told.
            vol.Optional("power_kw"): vol.All(vol.Coerce(float), vol.Range(min=0.05, max=100)),
            vol.Optional("import_price"): _price,
            vol.Optional("separate_meter", default=False): cv.boolean,
            # Between the grid's meter and the home's (two meters in a row): served once the home is (#154).
            vol.Optional("solar_after_home", default=False): cv.boolean,
        }
    ),
    _power_or_energy,
    _one_meter,
)


def _power_or_voltage_current(value: dict[str, Any]) -> dict[str, Any]:
    if not value.get("power") and not (value.get("voltage") and value.get("current")):
        raise vol.Invalid("a panel or string needs a power entity, or a voltage and a current entity")
    return value


# A panel (micro-inverter input) or a string / MPPT input declared by hand: power, or voltage × current.
UNIT_FIELDS: dict[Any, Any] = {
    vol.Required("name"): SHORT_TEXT,
    # Null: the panel echoes a unit whose power (or voltage/current pair) it never had, so saving the rows as shown
    # must not fail on a field the user did not fill. The validator comes before None so a wrong value keeps its own
    # reason (shown next to the Save button, #51) instead of voluptuous' generic "not a valid value".
    vol.Optional("power"): vol.Any(cv.entity_id, None),
    vol.Optional("voltage"): vol.Any(cv.entity_id, None),
    vol.Optional("current"): vol.Any(cv.entity_id, None),
    vol.Optional(CONF_KWP): vol.Any(_peak_power(0.01), None),
    # Orientation of the plane behind the unit, and whether its production counts in the PV total.
    vol.Optional(CONF_TILT): vol.All(vol.Coerce(float), vol.Range(min=0, max=90)),
    vol.Optional(CONF_AZIMUTH): vol.All(vol.Coerce(float), vol.Range(min=0, max=360)),
    # Absent: counted the 1.9.0 way (inside a pv_power meter, or in the units' sum without one). True: added on
    # top of a pv_power meter that does not read it. False: left out of the total. Null: same as absent, so a client
    # can send back a unit it did not touch.
    vol.Optional(CONF_COUNT_IN_TOTAL): vol.Any(cv.boolean, None),
    vol.Optional("system"): vol.Any(SHORT_TEXT, None),
}
ROOF_FIELDS = {
    vol.Optional("panels"): vol.All(cv.positive_int, vol.Range(min=1, max=48)),
    vol.Optional("position"): {
        vol.Required("row"): vol.All(cv.positive_int, vol.Range(min=1, max=12)),
        vol.Required("col"): vol.All(cv.positive_int, vol.Range(min=1, max=48)),
    },
}
UNIT_SCHEMA = vol.All(vol.Schema(UNIT_FIELDS), _power_or_voltage_current)
PANEL_SCHEMA = vol.All(vol.Schema({**UNIT_FIELDS, **ROOF_FIELDS}), _power_or_voltage_current)
# Declared from the panel's Settings tab or the options flow: the entity list is validated elsewhere, so a unit
# may stay a name only (a plane the user wants to see listed before wiring its sensor). `declared` and `detected`
# are read-only flags the panel gets with the unit: accepted so saving the rows as shown never fails.
DECLARED_UNIT_SCHEMA = vol.Schema(
    {
        **UNIT_FIELDS,
        **ROOF_FIELDS,
        vol.Optional("declared"): vol.Any(cv.boolean, None),
        vol.Optional("detected"): vol.Any(cv.boolean, None),
    }
)

# Cost fields shared by the installation and its per-system costs.
COST_FIELDS: dict[Any, Any] = {
    vol.Optional("cost"): _finite(0),
    vol.Optional("subsidy", default=0): _finite(0),
    vol.Optional("commissioned"): cv.date,
}

# The installation the user declares (admin websocket command energy_hub/set_installation, options flow):
# planes, strings and panels, each a list of the schemas above.
INSTALLATION_ITEMS: dict[str, Any] = {
    CONF_PLANES: PLANE_SCHEMA,
    CONF_STRINGS: DECLARED_UNIT_SCHEMA,
    CONF_PANELS: DECLARED_UNIT_SCHEMA,
}
INSTALLATION_SCHEMA: dict[Any, Any] = {
    **{vol.Optional(key): vol.All([schema], vol.Length(max=200)) for key, schema in INSTALLATION_ITEMS.items()},
    # Entities of detected strings / panels removed from the Settings tab: left out of the detection from then on.
    vol.Optional(CONF_IGNORE): vol.All([cv.entity_id], vol.Length(max=500)),
}

# Usual net heat of a unit of each fuel, kWh: a litre of heating oil, a kilogram of pellets or propane.
TANK_FUELS = {"oil": ("L", 10.0), "pellets": ("kg", 4.8), "propane": ("kg", 12.8)}
TANK_SCHEMA = vol.Schema(
    {
        vol.Required("fuel"): vol.In(tuple(TANK_FUELS)),
        vol.Required("level"): cv.entity_id,
        vol.Required("capacity"): ABOVE_ZERO,
        vol.Optional("reserve"): POSITIVE,
        vol.Optional("price"): ABOVE_ZERO,
        vol.Optional("kwh_per_unit"): ABOVE_ZERO,
    }
)
# What the solar surplus may switch, the most important first. Without this list nothing is ever switched.
SURPLUS_SCHEMA = vol.Schema(
    {
        vol.Required("entity"): cv.entity_domain(["switch", "input_boolean"]),
        vol.Required("power"): vol.All(vol.Coerce(float), vol.Range(min=0.05, max=50)),
        vol.Optional("name"): cv.string,
        vol.Optional("minutes", default=10): vol.All(vol.Coerce(float), vol.Range(min=1, max=600)),
    }
)

YAML_SCHEMA = vol.Schema(
    {
        vol.Optional(CONF_DEMO): cv.boolean,
        vol.Optional(CONF_SHOW_PANEL): cv.boolean,
        vol.Optional(CONF_VIEW, default="auto"): vol.In(VIEWS),
        vol.Optional(CONF_BUDGET): BUDGET_SCHEMA,
        vol.Optional(CONF_CONTRACTS): CONTRACTS_SCHEMA,
        vol.Optional(CONF_OCCUPANTS): vol.All(vol.Coerce(int), vol.Range(min=1, max=50)),
        vol.Optional(CONF_BILLING_START_DAY): BILLING_START_DAY,
        vol.Optional(CONF_PLANES, default=list): vol.All([PLANE_SCHEMA], vol.Length(max=200)),
        vol.Optional(CONF_INVERTER_MAX_KW): _finite(0.1, 10000),
        vol.Optional(CONF_EXPORT_LIMIT_KW): _finite(0, 10000),
        vol.Optional(CONF_ENTITIES, default=dict): {
            vol.In(ROLES): vol.Any(cv.entity_id, vol.All([cv.entity_id], vol.Length(max=50)))
        },
        vol.Optional(CONF_BATTERIES, default=dict): {cv.slug: BATTERY_SCHEMA},
        vol.Optional(CONF_IGNORE, default=list): vol.All([cv.entity_id], vol.Length(max=500)),
        vol.Optional(CONF_SURPLUS, default=list): vol.All([SURPLUS_SCHEMA], vol.Length(max=50)),
        vol.Optional(CONF_CONSUMERS, default=dict): {cv.slug: CONSUMER_SCHEMA},
        vol.Optional(CONF_FORECAST, default=list): vol.All([cv.entity_id], vol.Length(max=50)),
        vol.Optional(CONF_PANELS, default=list): vol.All([PANEL_SCHEMA], vol.Length(max=200)),
        vol.Optional(CONF_STRINGS, default=list): vol.All([UNIT_SCHEMA], vol.Length(max=200)),
        vol.Optional(CONF_TARIFF, default=dict): vol.Schema(
            {
                vol.Optional("import"): _price,
                vol.Optional("export", default=0.04): _price,
                vol.Optional("currency", default="EUR"): SHORT_TEXT,
                vol.Optional("contract"): vol.In(CONTRACTS),
                vol.Optional("kva"): vol.All(vol.Coerce(int), vol.Range(min=3, max=36)),
                vol.Optional("offpeak"): vol.Match(OFFPEAK_RE),
                vol.Optional("price"): cv.entity_id,
                vol.Optional("color"): cv.entity_id,
                vol.Optional("color_next"): cv.entity_id,
                # Price of a unit of the water and gas meters (m³, kWh…), for their cost in the Meters tab.
                vol.Optional("water"): _meter_price(WATER_SCHEMA),
                vol.Optional("gas"): _meter_price(GAS_SCHEMA),
                vol.Optional("offers", default=dict): {cv.slug: OFFER_SCHEMA},
            }
        ),
        vol.Optional(CONF_INSTALLATION, default=dict): vol.Schema(
            {
                **COST_FIELDS,
                vol.Optional("inverter_replacement_cost", default=1400): _finite(0),
                vol.Optional("inverter_lifetime_years", default=12): _finite(0.1, 100),
                # Cost of each system (keyed by its name, e.g. the source integration's), added to the payback.
                vol.Optional("systems", default=dict): {SHORT_TEXT: vol.Schema(COST_FIELDS)},
            }
        ),
        vol.Optional(CONF_NOTIFY): _notify_target,
        vol.Optional(CONF_WEATHER): cv.entity_id,
        vol.Optional(CONF_TANK): TANK_SCHEMA,
        vol.Optional(CONF_MUTE_ALERTS): [vol.In(ALERT_KINDS)],
    }
)


@dataclass(slots=True)
class BatteryConfig:
    key: str
    name: str
    soc: str | None = None
    power: str | None = None
    charge_positive: bool = True
    charge_power: str | None = None
    discharge_power: str | None = None
    capacity_kwh: float | None = None
    capacity: str | None = None
    remaining_energy: str | None = None
    reserve: float = 10.0
    soh: str | None = None
    cycles: str | None = None
    temperature: str | None = None
    cells: str | None = None
    cell_temperatures: str | None = None
    cells_per_module: int | None = None
    coupling: str | None = None


@dataclass(slots=True)
class ConsumerConfig:
    key: str
    name: str
    power: str | None = None
    energy: str | None = None
    kind: str = "other"
    power_kw: float | None = None
    # Price of the kWh it draws from the grid (None: the contract's), and whether it has its own meter.
    import_price: float | None = None
    # The entity that holds that price, when it is not a number.
    price_entity: str | None = None
    separate_meter: bool = False
    solar_after_home: bool = False


@dataclass(slots=True)
class UnitConfig:
    name: str
    power: str | None = None
    voltage: str | None = None
    current: str | None = None
    kwp: float | None = None
    # Orientation of the plane behind the unit (None: the plane's, or unknown), and how its production counts in
    # the PV total: None as in 1.9.0 (already inside a pv_power meter), True added on top of one, False left out.
    tilt: float | None = None
    azimuth: float | None = None
    count_in_total: bool | None = None
    # The system (installation) the unit belongs to (None: not grouped, e.g. a template sensor with no source).
    system: str | None = None
    panels: int = 1
    position: dict[str, int] | None = None


@dataclass(slots=True)
class SystemConfig:
    """Cost of one system (installation) of the array, for a payback per system."""

    cost: float | None = None
    subsidy: float = 0.0
    commissioned: date | None = None


@dataclass(slots=True)
class HubConfig:
    demo: bool = False
    show_panel: bool = True
    # auto: the view without solar when no solar source is found; solar or home: forced.
    view: str = "auto"
    # Monthly budget of the electricity, subscription included (the Budget tab of the view without solar).
    budget: float | None = None
    # Monthly budgets of the other energies, and of all of them together: water, gas, total.
    budgets: dict[str, float] = field(default_factory=dict)
    # The electricity contracts, by kind (CONTRACT_KINDS): {subscription (a year), instalment (a month), year_start
    # (its own, "MM-DD")}, and the month and the day the year of the others starts on.
    power_contracts: dict[str, dict[str, Any]] = field(default_factory=dict)
    contract_year_start: tuple[int, int] = (1, 1)
    # The day of the month the bill starts on: "this month" runs from it (see billing.py).
    billing_start_day: int = 1
    # People living in the home, for the water per person.
    occupants: int | None = None
    planes: list[Plane] = field(default_factory=list)
    inverter_max_kw: float | None = None
    export_limit_kw: float | None = None
    # One entity per role, or several: they add up for MULTI_ROLES, the first one answering wins otherwise.
    entities: dict[str, list[str]] = field(default_factory=dict)
    batteries: list[BatteryConfig] = field(default_factory=list)
    ignore: set[str] = field(default_factory=set)
    consumers: list[ConsumerConfig] = field(default_factory=list)
    # What the solar surplus switches, in the order of priority: {entity, name, power (kW), minutes}.
    surplus: list[dict[str, Any]] = field(default_factory=list)
    forecast: list[str] = field(default_factory=list)
    # Panels and strings declared by hand (template sensors no profile finds): added, or renaming a detected one.
    panels: list[UnitConfig] = field(default_factory=list)
    strings: list[UnitConfig] = field(default_factory=list)
    import_price: float = 0.2016
    # Whether that flat price was given (not the default): the costs of a home without a contract rely on it.
    import_price_set: bool = False
    # The entities that hold the flat prices, when they are not numbers: the coordinator keeps the prices up to date.
    import_entity: str | None = None
    export_entity: str | None = None
    # Price of a unit of the water and gas meters, by kind.
    meter_prices: dict[str, float] = field(default_factory=dict)
    # The rest of their contract: subscription a year, tiers [{up_to, price}], price_kwh and kwh_per_m3 of the gas.
    meter_contracts: dict[str, dict[str, Any]] = field(default_factory=dict)
    export_price: float = 0.04
    currency: str = "EUR"
    contract: str | None = None
    kva: int | None = None
    offpeak: str | None = None
    offers: dict[str, dict[str, Any]] = field(default_factory=dict)
    weather: str | None = None
    # The heating's tank: {fuel, level, capacity, reserve, price, kwh_per_unit}.
    tank: dict[str, Any] | None = None
    # What the YAML says of the household, that the Settings tab shows without letting it be changed: water, gas,
    # occupants, budget.<kind>, contracts.<kind>, contracts.year_start, mute_alerts.
    locked: set[str] = field(default_factory=set)
    mute_alerts: set[str] = field(default_factory=set)
    cost: float | None = None
    subsidy: float = 0.0
    commissioned: date | None = None
    inverter_replacement_cost: float = 1400.0
    inverter_lifetime_years: float = 12.0
    # Cost per system (keyed by its name): added to the installation's own cost in the payback.
    systems: dict[str, SystemConfig] = field(default_factory=dict)
    notify: str | None = None

    @property
    def kwp(self) -> float:
        """Capacity of the installation: the planes when there are any, else the declared strings and panels.

        A declared string or panel sits on a plane: adding both would count the same modules twice. Without a plane,
        the units carry the capacity — strings first (a panel is a module of a string), each once.
        """
        if self.planes:
            return sum(p.kwp for p in self.planes)
        units = self.strings or self.panels
        return sum(u.kwp or 0.0 for u in units if u.count_in_total is not False)


def _declared(options: dict[str, Any], key: str, fallback: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """The list declared in the options when the key is there (an explicit choice), else the YAML's."""
    values = options.get(key)
    return fallback if values is None else list(values)


def _planes(values: list[dict[str, Any]]) -> list[Plane]:
    return [Plane(p[CONF_KWP], p[CONF_TILT], p[CONF_AZIMUTH]) for p in map(PLANE_SCHEMA, values)]


# Flags the settings payload carries with a unit but that are read-only: the panel gets them back so it can tell a
# detected row from a declared one, and they must not reach UnitConfig.
_READ_ONLY_UNIT_KEYS = frozenset({"declared", "detected"})


def _units(values: list[dict[str, Any]]) -> list[UnitConfig]:
    return [
        UnitConfig(**{key: value for key, value in unit.items() if key not in _READ_ONLY_UNIT_KEYS})
        for unit in map(DECLARED_UNIT_SCHEMA, values)
    ]


def net_cost(cfg: HubConfig) -> float | None:
    """Net cost of the array: the installation's own cost plus each system's, minus subsidies (None: no cost)."""
    costs = [(cfg.cost, cfg.subsidy), *((s.cost, s.subsidy) for s in cfg.systems.values())]
    parts = [cost - subsidy for cost, subsidy in costs if cost]
    return sum(parts) if parts else None


def _unit_price(contract: dict[str, Any], unit: str = "m³") -> float:
    """Price of a unit of the meter; the gas billed per kWh through its factor, unless the meter counts kWh."""
    if "price" in contract:
        return contract["price"]
    return contract["price_kwh"] * (1.0 if unit == "kWh" else contract.get("kwh_per_m3", KWH_PER_M3))


def follow_gas_unit(cfg: HubConfig, unit: str | None) -> None:
    """The price of the gas for the unit its meter turned out to count in."""
    contract = cfg.meter_contracts.get("gas", {})
    if "price_kwh" in contract and "price" not in contract:
        cfg.meter_prices["gas"] = _unit_price(contract, unit or "m³")


def household(
    data: dict[str, Any], tariff: dict[str, Any], options: dict[str, Any]
) -> tuple[dict[str, dict[str, Any]], dict[str, float], int | None, int, set[str]]:
    """The contracts of the water and the gas, the budgets, the people and the bill's first day: the YAML's,
    completed by the Settings tab;
    and what the YAML holds."""
    saved = options.get(CONF_HOUSEHOLD) or {}
    budget = data.get(CONF_BUDGET) or {}
    locked = {kind for kind in ("water", "gas") if kind in tariff} | {f"budget.{kind}" for kind in budget}
    if data.get(CONF_OCCUPANTS):
        locked.add("occupants")
    if data.get(CONF_BILLING_START_DAY):
        locked.add(CONF_BILLING_START_DAY)
    contracts = {
        kind: contract for kind in ("water", "gas") if (contract := tariff.get(kind) or saved.get(kind)) is not None
    }
    occupants = data.get(CONF_OCCUPANTS) or saved.get("occupants")
    start_day = data.get(CONF_BILLING_START_DAY) or saved.get(CONF_BILLING_START_DAY) or 1
    return contracts, {**(saved.get("budget") or {}), **budget}, occupants, start_day, locked


def power_contracts(
    data: dict[str, Any], options: dict[str, Any], start_day: int
) -> tuple[dict[str, dict[str, Any]], tuple[int, int], set[str]]:
    """The electricity contracts, the YAML's completed by the Settings tab, the day their year starts on (the first bill
    of the year unless one is given), and what the YAML holds."""
    given = data.get(CONF_CONTRACTS) or {}
    merged = {**((options.get(CONF_HOUSEHOLD) or {}).get(CONF_CONTRACTS) or {}), **given}
    year_start = merged.pop("year_start", None)
    return merged, month_day(year_start) or (1, start_day), {f"{CONF_CONTRACTS}.{key}" for key in given}


def _check_contracts(contracts: dict[str, Any], consumers: dict[str, dict[str, Any]]) -> None:
    """Say in the log that a contract has no consumer: it would only ever cost its subscription."""
    for kind, flag in (("after_home", "solar_after_home"), ("separate", "separate_meter")):
        if kind in contracts and not any(c.get(flag) for c in consumers.values()):
            _LOGGER.warning("Energy Hub: contracts: %s has no consumer, none is declared with %s: true", kind, flag)


def _check_tariff(tariff: dict[str, Any]) -> None:
    """Say in the log what the tariff block asks for and will not get."""
    contract, kva = tariff.get("contract"), tariff.get("kva")
    if (
        contract
        and kva
        and contract not in {o.key for o in tariff_offers(kva, overrides=tariff.get("offers"), contract=contract)}
    ):
        _LOGGER.warning(
            "Energy Hub: no %s price at %s kVA, the flat price (tariff: import:) is used instead; "
            "give your supplier's prices with tariff: offers: %s: prices:",
            contract,
            kva,
            contract,
        )
    for key, offer in (tariff.get("offers") or {}).items():
        if missing := missing_prices(key, offer):
            _LOGGER.warning(
                "Energy Hub: offer %s left out of the comparison, prices missing: %s", key, ", ".join(missing)
            )


def parse(raw: dict[str, Any] | None, options: dict[str, Any] | None = None) -> HubConfig:
    """HubConfig from the YAML block (validated here) and the entry's options.

    YAML wins where both say something, except what the user declares in the options (the panel's Settings tab
    or the options flow): the entities substituted by role, and the planes, strings and panels — a list present
    in the options replaces the YAML's for that key (an empty list is not stored: the key is removed).
    """
    options = options or {}
    data = YAML_SCHEMA(dict(raw or {}))
    tariff = data[CONF_TARIFF] or YAML_SCHEMA({})[CONF_TARIFF]
    # A price held by an entity counts as given once the coordinator has read it.
    price_set = "import" in tariff and not isinstance(tariff["import"], str)
    _check_tariff(tariff)
    tariff = {"import": 0.2016, "export": 0.04, "currency": "EUR", **tariff}
    import_price, import_entity = _number_or_entity(tariff["import"])
    export_price, export_entity = _number_or_entity(tariff["export"])
    inst = {
        "subsidy": 0.0,
        "inverter_replacement_cost": 1400.0,
        "inverter_lifetime_years": 12.0,
        **data[CONF_INSTALLATION],
    }
    contracts, budgets, occupants, start_day, locked = household(data, tariff, options)
    power, year_start, held = power_contracts(data, options, start_day)
    _check_contracts(power, data[CONF_CONSUMERS])
    locked |= held
    muted = data.get(CONF_MUTE_ALERTS)
    if muted is not None:
        locked.add(CONF_MUTE_ALERTS)
    return HubConfig(
        demo=bool(data[CONF_DEMO] if raw and CONF_DEMO in raw else options.get(CONF_DEMO, False)),
        show_panel=bool(
            data[CONF_SHOW_PANEL] if raw and CONF_SHOW_PANEL in raw else options.get(CONF_SHOW_PANEL, True)
        ),
        view=data[CONF_VIEW],
        budget=budgets.get("electricity"),
        budgets={k: v for k, v in budgets.items() if k != "electricity"},
        power_contracts=power,
        contract_year_start=year_start,
        occupants=occupants,
        billing_start_day=start_day,
        locked=locked,
        mute_alerts=set(muted if muted is not None else options.get(CONF_MUTE_ALERTS) or []),
        planes=_planes(_declared(options, CONF_PLANES, data[CONF_PLANES])),
        inverter_max_kw=data.get(CONF_INVERTER_MAX_KW),
        export_limit_kw=data.get(CONF_EXPORT_LIMIT_KW),
        entities=_roles(
            {
                **{
                    role: tariff[key]
                    for role, key in (
                        ("tariff_price", "price"),
                        ("tariff_color", "color"),
                        ("tariff_color_next", "color_next"),
                    )
                    if tariff.get(key)
                },
                **({"export_price": export_entity} if export_entity else {}),
                **data[CONF_ENTITIES],
                **(options.get(CONF_ENTITIES) or {}),
            }
        ),
        batteries=[
            BatteryConfig(
                key=key,
                name=b.get("name", key.replace("_", " ").title()),
                soc=b.get("soc"),
                power=b.get("power"),
                charge_positive=b.get("power_sign", "charge_positive") == "charge_positive",
                charge_power=b.get("charge_power"),
                discharge_power=b.get("discharge_power"),
                capacity_kwh=b.get("capacity_kwh"),
                capacity=b.get("capacity"),
                remaining_energy=b.get("remaining_energy"),
                reserve=b.get("reserve", 10.0),
                soh=b.get("soh"),
                cycles=b.get("cycles"),
                temperature=b.get("temperature"),
                cells=b.get("cells"),
                cell_temperatures=b.get("cell_temperatures"),
                cells_per_module=b.get("cells_per_module"),
                coupling=b.get("coupling"),
            )
            for key, b in data[CONF_BATTERIES].items()
        ],
        # The YAML's and those of the detected units removed from the Settings tab (#41).
        ignore=set(data[CONF_IGNORE]) | set(options.get(CONF_IGNORE) or []),
        consumers=[
            ConsumerConfig(
                key=key,
                name=c.get("name", key.replace("_", " ").capitalize()),
                power=c.get("power"),
                energy=c.get("energy"),
                kind=c.get("kind", "other"),
                power_kw=c.get("power_kw"),
                import_price=_number_or_entity(c.get("import_price"))[0],
                price_entity=_number_or_entity(c.get("import_price"))[1],
                separate_meter=c.get("separate_meter", False),
                solar_after_home=c.get("solar_after_home", False),
            )
            for key, c in data[CONF_CONSUMERS].items()
        ],
        surplus=[dict(d) for d in data[CONF_SURPLUS]],
        forecast=list(data[CONF_FORECAST]),
        panels=_units(_declared(options, CONF_PANELS, data[CONF_PANELS])),
        strings=_units(_declared(options, CONF_STRINGS, data[CONF_STRINGS])),
        import_price=0.2016 if import_price is None else import_price,
        import_price_set=price_set,
        import_entity=import_entity,
        export_entity=export_entity,
        meter_prices={kind: _unit_price(contract) for kind, contract in contracts.items()},
        meter_contracts={
            kind: {k: v for k, v in contract.items() if k != "price"} for kind, contract in contracts.items()
        },
        export_price=0.04 if export_price is None else export_price,
        currency=tariff["currency"],
        contract=tariff.get("contract"),
        kva=tariff.get("kva"),
        offpeak=tariff.get("offpeak"),
        offers=dict(tariff.get("offers") or {}),
        weather=data.get(CONF_WEATHER),
        tank=data.get(CONF_TANK),
        cost=inst.get("cost"),
        subsidy=inst["subsidy"],
        # Without a date of its own, the array dates from its first system.
        commissioned=inst.get("commissioned")
        or min((s["commissioned"] for s in inst.get("systems", {}).values() if s.get("commissioned")), default=None),
        inverter_replacement_cost=inst["inverter_replacement_cost"],
        inverter_lifetime_years=inst["inverter_lifetime_years"],
        systems={
            key: SystemConfig(
                cost=s.get("cost"),
                subsidy=s.get("subsidy", 0.0),
                commissioned=s.get("commissioned"),
            )
            for key, s in inst.get("systems", {}).items()
        },
        notify=data.get(CONF_NOTIFY),
    )
