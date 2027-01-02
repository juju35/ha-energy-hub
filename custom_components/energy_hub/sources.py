"""Which entities feed Energy Hub, in three layers (later ones win):

1. the Energy dashboard's preferences (``energy/get_prefs``): solar, grid and battery energies and their powers;
2. the profile of each source integration (``profiles/<integration>.yaml``): roles, strings, micro-inverters,
   batteries, signs and capabilities, matched on the entity ids of that integration;
3. the user's YAML (``entities:``, ``batteries:``, ``consumers:``, ``forecast:``, ``ignore:``).

Large consumers come from the Energy dashboard's individual devices and from ``consumers:``.

Every capability carries a status: ``provided`` by the source, ``estimated`` by the hub, or ``absent``.
"""

from __future__ import annotations

import fnmatch
import logging
import re
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

import yaml
from homeassistant.const import STATE_UNAVAILABLE
from homeassistant.core import HomeAssistant
from homeassistant.helpers import device_registry as dr
from homeassistant.helpers import entity_registry as er
from homeassistant.util import slugify

from . import market_offers
from .config import MULTI_ROLES, BatteryConfig, ConsumerConfig, HubConfig, UnitConfig

_LOGGER = logging.getLogger(__name__)

PROFILES_DIR = Path(__file__).parent / "profiles"
DEFAULT_CAPACITY_KWH = 5.0


@dataclass(slots=True)
class Profile:
    key: str
    name: str
    platform: str
    status: str
    url: str
    roles: dict[str, list[re.Pattern]]
    strings: dict[str, list[re.Pattern]]
    units: dict[str, list[re.Pattern]]
    battery: dict[str, list[re.Pattern]]
    signs: dict[str, str]
    capabilities: dict[str, str]
    match_device: list[re.Pattern]
    # Profiles reading the same hardware another way (cloud vs local): their pv_power is never added to this one's.
    same_hardware: list[str] = field(default_factory=list)
    # The roles not found by entity id are looked for in the unique ids, the same in every language.
    by_unique_id: bool = False
    # The entities beside a meter known by its statistics: ``statistic`` (its group is the subscription), ``entities``,
    # ``invoices`` and ``sync`` (what each is: the end of its unique id) and ``attributes`` (names tried in turn).
    supplier: dict[str, Any] = field(default_factory=dict)


def _patterns(section: dict[str, list[str]] | None) -> dict[str, list[re.Pattern]]:
    return {k: [re.compile(p) for p in v] for k, v in (section or {}).items()}


def _supplier_spec(raw: dict[str, Any] | None) -> dict[str, Any]:
    if not raw:
        return {}
    statistic = re.compile(raw["statistic"])
    if not statistic.groups:
        raise ValueError("supplier: statistic needs a group, the subscription")
    return {
        "statistic": statistic,
        "entities": dict(raw["entities"]),
        "invoices": dict(raw.get("invoices") or {}),
        "sync": dict(raw.get("sync") or {}),
        "attributes": {k: list(v) for k, v in (raw.get("attributes") or {}).items()},
        "period": list(raw.get("period") or []),
    }


_YAML_LOADER = getattr(yaml, "CSafeLoader", yaml.SafeLoader)
_BUILTIN_PROFILES_CACHE: dict[Path, list[Profile]] = {}


def load_profiles(directory: Path = PROFILES_DIR, user_directory: Path | None = None) -> list[Profile]:
    """Every profile of the integration, then the user's (blocking: run in the executor).

    The user's profiles (``/config/energy_hub/profiles/*.yaml``) survive the updates of the integration; one
    named like a built-in profile replaces it. A user profile that cannot be read is skipped with a warning.
    """
    if directory == PROFILES_DIR and directory in _BUILTIN_PROFILES_CACHE:
        builtin = _BUILTIN_PROFILES_CACHE[directory]
    else:
        builtin = _read_profiles(directory, strict=True)
        if directory == PROFILES_DIR:
            _BUILTIN_PROFILES_CACHE[directory] = builtin
    profiles = {p.key: p for p in builtin}
    if user_directory is not None and user_directory.is_dir():
        for profile in _read_profiles(user_directory, strict=False):
            profiles[profile.key] = profile
    return list(profiles.values())


def _read_profiles(directory: Path, strict: bool) -> list[Profile]:
    profiles = []
    for path in sorted(directory.glob("*.yaml")):
        try:
            profiles.append(_profile(path))
        except (OSError, yaml.YAMLError, KeyError, TypeError, ValueError, AttributeError, re.error) as err:
            if strict:
                raise
            _LOGGER.warning("Energy Hub: user profile %s skipped: %s", path, err)
    return profiles


def _profile(path: Path) -> Profile:
    raw = yaml.load(path.read_text(encoding="utf-8"), Loader=_YAML_LOADER)
    if not isinstance(raw, dict) or not isinstance(raw.get("name"), str) or not isinstance(raw.get("platform"), str):
        raise TypeError("profile must define string 'name' and 'platform'")
    return Profile(
        key=path.stem,
        name=raw["name"],
        platform=raw["platform"],
        status=raw.get("status", "beta"),
        url=raw.get("url", ""),
        roles=_patterns(raw.get("roles")),
        strings=_patterns(raw.get("strings")),
        units=_patterns(raw.get("units")),
        battery=_patterns(raw.get("battery")),
        signs=dict(raw.get("signs") or {}),
        capabilities=dict(raw.get("capabilities") or {}),
        match_device=[re.compile(p, re.IGNORECASE) for p in raw.get("match_device", [])],
        same_hardware=list(raw.get("same_hardware") or []),
        by_unique_id=bool(raw.get("by_unique_id")),
        supplier=_supplier_spec(raw.get("supplier")),
    )


@dataclass(slots=True)
class UnitSource:
    """A string / MPPT input or a micro-inverter: power, or voltage and current to multiply."""

    name: str
    power: str | None = None
    voltage: str | None = None
    current: str | None = None
    kwp: float | None = None
    # Orientation of the plane behind the unit when it differs from the plane's (None: the plane's).
    tilt: float | None = None
    azimuth: float | None = None
    # How the unit counts in the PV total (see UnitConfig.count_in_total), whether the user declared it (YAML or
    # options), and whether it is a unit of its own rather than a detected one renamed: only such a unit, with
    # count_in_total true, is added on top of the pv_power role — a detected one is already inside the meter's.
    count_in_total: bool | None = None
    declared: bool = False
    standalone: bool = False
    # The system (installation) the unit belongs to, the source integration's name; YAML may override it.
    system: str | None = None
    panels: int = 1
    position: dict[str, int] | None = None


@dataclass(slots=True)
class SupplierSource:
    """What a supplier's integration says of a meter besides its statistics: {what: entity}, and the names its alerts'
    attributes may have."""

    entities: dict[str, str]
    attributes: dict[str, list[str]] = field(default_factory=dict)
    # Its bills and instalments, kept apart: neither read with the rest nor asked of every user of the panel.
    invoices: dict[str, str] = field(default_factory=dict)
    # Its last and next synchronisations and the button that starts one: the panel reads them itself.
    sync: dict[str, str] = field(default_factory=dict)
    # The attributes that may say which month (YYYY-MM) its totals are of.
    period: list[str] = field(default_factory=list)
    name: str = ""


@dataclass(slots=True)
class ModuleSource:
    name: str
    sensors: dict[str, str]


@dataclass(slots=True)
class BatterySource:
    key: str
    name: str
    platform: str
    soc: str | None = None
    power: str | None = None
    charge_positive: bool = True
    # Sources with an unsigned battery power give charge and discharge as two positive sensors instead.
    charge_power: str | None = None
    discharge_power: str | None = None
    dc_input: str | None = None
    ac_input: str | None = None
    capacity_kwh: float | None = None
    capacity_entity: str | None = None
    # The energy left in the battery (kWh): with the SoC it gives the capacity when nothing reports it (FoxESS #34).
    remaining_energy: str | None = None
    # Declared in YAML as the energy left: trusted as such, not judged on how it moves with the SoC (#36).
    remaining_declared: bool = False
    # What that reading turned out to be, once the charge moved enough: "remaining" or "capacity" (None: not yet).
    energy_left_kind: str | None = None
    reserve: float = 10.0
    soh: str | None = None
    cycles: str | None = None
    temperature: str | None = None
    charge_energy: str | None = None
    discharge_energy: str | None = None
    cells: list[str] = field(default_factory=list)
    cells_attribute: str | None = None
    cell_temperatures: list[str] = field(default_factory=list)
    cells_per_module: int | None = None
    # "dc" or "ac" when the YAML says so; None: guessed from the platform.
    coupling: str | None = None
    modules: list[ModuleSource] = field(default_factory=list)


@dataclass(slots=True)
class ConsumerSource:
    """A large consumer (EV charger, heat pump…) drawn apart from the rest of the home."""

    key: str
    name: str
    platform: str
    power: str | None = None
    energy: str | None = None
    kind: str = "other"
    # What it draws while running, given in YAML.
    power_kw: float | None = None
    import_price: float | None = None
    # The entity that holds that price: the coordinator copies its value above.
    price_entity: str | None = None
    separate_meter: bool = False
    # Behind the grid's meter but before the home's: only the solar the home leaves reaches it (#154).
    solar_after_home: bool = False
    # The key of the consumer it is counted in, for one of ``Installation.sub_consumers``.
    parent: str | None = None


# A consumer's kind guessed from its entity id, for its icon and colour (YAML ``kind:`` wins). Words are matched
# between underscores: ``_`` is a word character for ``\b``, so ``(?:^|_)`` and ``(?:_|$)`` mark their edges.
_W0, _W1 = r"(?:^|_)", r"(?:_|$)"
CONSUMER_KIND_PATTERNS = (
    (
        "ev_charger",
        re.compile(
            rf"wallbox|ev_?charger|car_?charger|charge_?point|easee|zappi|evse|ohme|pod_point|wallbe|tesla_wall"
            rf"|{_W0}(?:ev|borne|irve){_W1}"
        ),
    ),
    (
        "heat_pump",
        re.compile(
            rf"heat_?pump|w(?:ae|a)rmepumpe|daikin|altherma|aquarea|ecodan|nibe|vaillant|viessmann|stiebel"
            rf"|{_W0}(?:pac|wp){_W1}"
        ),
    ),
    ("water_heater", re.compile(rf"water_heater|boiler|cumulus|chauffe_eau|{_W0}(?:ballon|dhw){_W1}")),
    ("climate", re.compile(rf"climate|aircon|air_?con|hvac|{_W0}(?:ac|clim|climatisation){_W1}")),
)


def consumer_key(entity_id: str, taken: set[str]) -> str:
    """A key that stays with its entity: the entity's object id, made unique."""
    base = re.sub(r"[^a-z0-9_]+", "_", entity_id.partition(".")[2].lower()).strip("_") or "consumer"
    key, n = base, 2
    while key in taken:
        key, n = f"{base}_{n}", n + 1
    taken.add(key)
    return key


def consumer_kind(entity_id: str | None) -> str:
    object_id = (entity_id or "").partition(".")[2]
    return next((kind for kind, pattern in CONSUMER_KIND_PATTERNS if pattern.search(object_id)), "other")


# The machines whose cycles are followed.
APPLIANCES = (
    (
        "dishwasher",
        re.compile(r"lave_?vaisselle|dish_?wash|geschirrspul|spulmaschine|lavavaj|lavastov|vaatwas|zmywark|opvask"),
    ),
    (
        "dryer",
        re.compile(r"seche_?linge|(?<!hair_)dryer|trockner|secadora|asciugatrice|wasdroger|suszark|torktumlare"),
    ),
    (
        "washing",
        re.compile(
            r"lave_?linge|machine_a_laver|wasch_?masch|washing|washer|lavadora|lavatrice|wasmachine|pralk|tvatt"
        ),
    ),
    (
        "cooking",
        re.compile(rf"{_W0}(?:four|oven|hob|plaques?|cuisson|cuisiniere|horno|forno){_W1}|cooktop|backofen|kochfeld"),
    ),
)


def appliance_kind(*names: str | None) -> str | None:
    """washing, dryer, dishwasher or cooking, from the name or the entity of a consumer; None for anything else."""
    text = slugify(" ".join(n.partition(".")[2] or n for n in names if n))
    return next((kind for kind, pattern in APPLIANCES if pattern.search(text)), None)


@dataclass(slots=True)
class SourceInfo:
    """A source integration as the Settings tab shows it."""

    key: str
    name: str
    platform: str
    status: str
    url: str
    role: str
    capabilities: dict[str, str]
    entities: list[str] = field(default_factory=list)


@dataclass(slots=True)
class Installation:
    roles: dict[str, str] = field(default_factory=dict)
    # Extra entities for a role: added for MULTI_ROLES, used as a fallback when the first one is unavailable.
    alternatives: dict[str, list[str]] = field(default_factory=dict)
    signs: dict[str, str] = field(default_factory=dict)
    strings: list[UnitSource] = field(default_factory=list)
    units: list[UnitSource] = field(default_factory=list)
    batteries: list[BatterySource] = field(default_factory=list)
    consumers: list[ConsumerSource] = field(default_factory=list)
    # The devices counted inside a consumer (a dishwasher behind a sub-panel): shown under it in the flow, and in no
    # total, since their energy is already in their parent's.
    sub_consumers: list[ConsumerSource] = field(default_factory=list)
    sources: list[SourceInfo] = field(default_factory=list)
    excluded: dict[str, str] = field(default_factory=dict)
    # What the detection could not decide alone (a BMS to attach to a battery…), shown in the Settings tab.
    suggestions: list[dict[str, Any]] = field(default_factory=list)
    # Contract and power read from Tarif EDF's price entity (``tarif_actuel_tempo_9kva_ttc``).
    tariff: dict[str, Any] = field(default_factory=dict)
    # The contracts set up in EDF Offres de marché, and what their sensors say, as the YAML's ``offers:`` (by key).
    market_offers: list[market_offers.MarketOffer] = field(default_factory=list)
    offers: dict[str, dict[str, Any]] = field(default_factory=dict)
    # Every solar source's energy in the Energy dashboard (two systems: two meters), for the recorder rebuild (#71).
    solar_energy: list[str] = field(default_factory=list)
    # Price of a unit of the water and gas meters, when the Energy dashboard gives a fixed one.
    meter_prices: dict[str, float] = field(default_factory=dict)
    # The home's other water and gas meters in the Energy dashboard, by kind: entities added to the role's, and
    # statistics without an entity (``supplier:meter``), read from the recorder.
    more_meters: dict[str, list[str]] = field(default_factory=dict)
    meter_statistics: dict[str, list[str]] = field(default_factory=dict)
    # The grid's meter known by statistics only (``supplier:meter``, imported a day late) and what they cost: read when
    # no entity gives the draw, in a home without solar panels.
    grid_statistics: list[str] = field(default_factory=list)
    grid_costs: list[str] = field(default_factory=list)
    # The statistics listed per flow by older versions of Home Assistant, by role: a home with solar panels rebuilds its
    # past from them.
    flow_statistics: list[tuple[str, str]] = field(default_factory=list)
    # What the statistics of a kind cost, when the Energy dashboard follows the costs of every one of them.
    meter_costs: dict[str, list[str]] = field(default_factory=dict)
    # The entities a supplier's integration gives beside these statistics, by statistic.
    suppliers: dict[str, SupplierSource] = field(default_factory=dict)
    # Unit of the kinds known by statistics only.
    meter_units: dict[str, str] = field(default_factory=dict)
    # What the user calls each water and gas meter, when there are several.
    meter_names: dict[str, str] = field(default_factory=dict)
    # Strings or panels were found (even left out since: never produced yet), or the home produced these last days: a
    # detection that misses the solar source for a while does not turn a solar home into one without panels.
    produces: bool = False

    def entity_ids(self) -> set[str]:
        ids = set(self.roles.values())
        for extra in (*self.alternatives.values(), *self.more_meters.values()):
            ids |= set(extra)
        for u in [*self.strings, *self.units]:
            ids |= {e for e in (u.power, u.voltage, u.current) if e}
        for b in self.batteries:
            ids |= {
                e
                for e in (
                    b.soc,
                    b.power,
                    b.charge_power,
                    b.discharge_power,
                    b.dc_input,
                    b.ac_input,
                    b.soh,
                    b.cycles,
                    b.temperature,
                    b.capacity_entity,
                    b.remaining_energy,
                )
                if e
            }
            ids |= set(b.cells) | set(b.cell_temperatures)
            for module in b.modules:
                ids.update(module.sensors.values())
        for c in self.consumers:
            ids |= {e for e in (c.power, c.energy, c.price_entity) if e}
        return ids | self.supplier_ids()

    def supplier_ids(self) -> set[str]:
        """Read when they have a value, never expected to: a forecast is unknown until the month's first reading."""
        return {e for s in self.suppliers.values() for e in s.entities.values()}


def _first(
    patterns: list[re.Pattern], object_ids: dict[str, str], restored: set[str] | frozenset[str] = ()
) -> str | None:
    fallback: str | None = None
    for pattern in patterns:
        for object_id, entity_id in sorted(object_ids.items()):
            if pattern.search(object_id):
                if entity_id not in restored:
                    return entity_id
                if fallback is None:
                    fallback = entity_id
    return fallback


def _all(patterns: list[re.Pattern], object_ids: dict[str, str]) -> dict[str, str]:
    """``{label: entity_id}`` of every match, the label being the pattern's first group (or the object id)."""
    found: dict[str, str] = {}
    for pattern in patterns:
        for object_id, entity_id in sorted(object_ids.items()):
            m = pattern.search(object_id)
            if m:
                found.setdefault(m.group(1) if m.groups() else object_id, entity_id)
    return found


def _units(
    spec: dict[str, list[re.Pattern]], object_ids: dict[str, str], prefix: str, system: str | None = None
) -> list[UnitSource]:
    power = _all(spec.get("power", []), object_ids)
    voltage = _all(spec.get("voltage", []), object_ids)
    current = _all(spec.get("current", []), object_ids)
    labels = sorted(set(power) | (set(voltage) & set(current)), key=lambda s: (len(s), s))
    return [
        UnitSource(f"{prefix} {label}", power.get(label), voltage.get(label), current.get(label), system=system)
        for label in labels
    ]


def _object_ids(entries: list[er.RegistryEntry]) -> dict[str, str]:
    return {e.entity_id.split(".", 1)[1]: e.entity_id for e in entries if e.domain == "sensor"}


def _apply_profile(
    profile: Profile,
    entries: list[er.RegistryEntry],
    devices: dr.DeviceRegistry,
    inst: Installation,
    restored: set[str] | frozenset[str] = (),
) -> SourceInfo | None:
    if profile.match_device:
        kept = []
        for entry in entries:
            device = devices.async_get(entry.device_id) if entry.device_id else None
            label = " ".join(
                filter(None, [device.name if device else "", device.model if device else "", entry.entity_id])
            )
            if any(p.search(label) for p in profile.match_device):
                kept.append(entry)
        entries = kept
    object_ids = _object_ids(entries)
    if not object_ids:
        return None
    unique_ids = (
        {str(e.unique_id): e.entity_id for e in entries if e.domain == "sensor"} if profile.by_unique_id else {}
    )
    by_device: dict[str, list[er.RegistryEntry]] = {}
    for entry in entries:
        by_device.setdefault(entry.device_id or "", []).append(entry)
    used: list[str] = []
    # An integration reading the same inverter another way is already there: nothing of this one adds up on top.
    same_hardware = any(s.key in profile.same_hardware for s in inst.sources)
    for role, patterns in profile.roles.items():
        if role in MULTI_ROLES and len(by_device) > 1 and not same_hardware:
            matches = []
            for dev_id in sorted(by_device):
                dev_objs = _object_ids(by_device[dev_id])
                dev_uids = (
                    {str(e.unique_id): e.entity_id for e in by_device[dev_id] if e.domain == "sensor"}
                    if profile.by_unique_id
                    else {}
                )
                eid = _first(patterns, dev_objs, restored) or _first(patterns, dev_uids, restored)
                if eid and eid not in matches:
                    matches.append(eid)
            if not matches:
                continue
        else:
            entity_id = _first(patterns, object_ids, restored) or _first(patterns, unique_ids, restored)
            if not entity_id:
                continue
            matches = [entity_id]
        for entity_id in matches:
            if role not in inst.roles or (inst.roles[role] in restored and entity_id not in restored):
                inst.roles[role] = entity_id
                used.append(entity_id)
            elif role in MULTI_ROLES and entity_id not in role_entities(inst, role) and not same_hardware:
                # A second source for an added-up role (two PV arrays, two inverters): the coordinator sums the two —
                # unless an integration reading the same inverter another way is already there (it would count twice).
                inst.alternatives.setdefault(role, []).append(entity_id)
                used.append(entity_id)
    for sign_role, sign in profile.signs.items():
        inst.signs.setdefault(sign_role, sign)
    # Its strings and panels are the ones already detected (the same MPPT inputs, the same optimizers): skipped.
    strings: list[UnitSource] = []
    units: list[UnitSource] = []
    if not same_hardware:
        if len(by_device) > 1:
            for dev_id in sorted(by_device):
                dev_objs = _object_ids(by_device[dev_id])
                dev = devices.async_get(dev_id) if dev_id else None
                dev_name = (dev.name_by_user or dev.name) if dev else ""
                dev_strings = _units(profile.strings, dev_objs, "String", system=profile.name)
                dev_units = _units(profile.units, dev_objs, "Panel", system=profile.name)
                strings.extend((dev_name, u) for u in dev_strings)  # type: ignore[arg-type]
                units.extend((dev_name, u) for u in dev_units)  # type: ignore[arg-type]
            for bucket in (strings, units):
                seen_names: dict[str, int] = {}
                for _dn, u in bucket:  # type: ignore[misc]
                    seen_names[u.name] = seen_names.get(u.name, 0) + 1
                renamed = []
                for dn, u in bucket:  # type: ignore[misc]
                    if seen_names[u.name] > 1 and dn:
                        u.name = f"{dn} {u.name}"
                    renamed.append(u)
                bucket[:] = renamed
        else:
            strings = _units(profile.strings, object_ids, "String", system=profile.name)
            units = _units(profile.units, object_ids, "Panel", system=profile.name)
    inst.strings.extend(strings)
    inst.units.extend(units)
    used += [e for u in [*strings, *units] for e in (u.power, u.voltage, u.current) if e]

    if profile.battery:
        for index, (device_id, device_entries) in enumerate(sorted(by_device.items())):
            ids = _object_ids(device_entries)
            soc = _first(profile.battery.get("soc", []), ids, restored)
            if not soc:
                continue
            device = devices.async_get(device_id) if device_id else None
            battery = BatterySource(
                key=f"{profile.key}_{index}",
                name=(device.name_by_user or device.name) if device else profile.name,
                platform=profile.platform,
                soc=soc,
                power=_first(profile.battery.get("power", []), ids),
                charge_positive=profile.signs.get("battery_power", "charge_positive") == "charge_positive",
                charge_power=_first(profile.battery.get("charge_power", []), ids),
                discharge_power=_first(profile.battery.get("discharge_power", []), ids),
                dc_input=_first(profile.battery.get("dc_input", []), ids),
                ac_input=_first(profile.battery.get("ac_input", []), ids),
                capacity_entity=_first(profile.battery.get("capacity", []), ids),
                remaining_energy=_first(profile.battery.get("remaining_energy", []), ids),
                soh=_first(profile.battery.get("soh", []), ids),
                cycles=_first(profile.battery.get("cycles", []), ids),
                temperature=_first(profile.battery.get("temperature", []), ids),
                charge_energy=_first(profile.battery.get("charge_energy", []), ids),
                discharge_energy=_first(profile.battery.get("discharge_energy", []), ids),
            )
            if cells := _first(profile.battery.get("cells", []), ids):
                battery.cells = [cells]
                battery.cells_attribute = "cell_voltages"
            inst.batteries.append(battery)
            if battery.charge_power and battery.discharge_power:
                battery.power = None
            used += [
                e
                for e in (
                    battery.soc,
                    battery.power,
                    battery.charge_power,
                    battery.discharge_power,
                    battery.ac_input,
                    battery.soh,
                    battery.cycles,
                )
                if e
            ]
    if not used:
        return None
    caps = profile.capabilities
    role = "forecast" if "forecast" in caps else "tariff" if "tariff" in caps else "meter" if "tempo" in caps else "pv"
    if profile.battery and not profile.roles:
        role = "storage"
    return SourceInfo(
        profile.key, profile.name, profile.platform, profile.status, profile.url, role, dict(profile.capabilities), used
    )


def _device_of(ent_reg: er.EntityRegistry, entity_id: str | None) -> str | None:
    entry = ent_reg.async_get(entity_id) if entity_id else None
    return entry.device_id if entry else None


def _is_sensor(statistic_id: str | None) -> bool:
    """Whether a statistic of the Energy dashboard is an entity's: an integration may import statistics without one
    (``supplier:meter``), which has no state to read."""
    return bool(statistic_id) and statistic_id.startswith("sensor.")


# Home Assistant 2027.1 (storage v2) tags each source with (resource, type) instead of a legacy type.
_V2_SOURCE_KIND: dict[tuple[str, str], str] = {
    ("electricity", "production"): "solar",
    ("electricity", "meter"): "grid",
    ("electricity", "storage"): "battery",
    ("electricity", "home"): "home",
    ("water", "meter"): "water",
    ("gas", "meter"): "gas",
}


def _pref_sources(prefs: dict[str, Any] | None) -> list[dict[str, Any]]:
    """Sources from Energy dashboard prefs (v2 ``sources`` or legacy ``energy_sources``)."""
    if not prefs:
        return []
    return list(prefs.get("sources") or prefs.get("energy_sources") or [])


def _source_kind(source: dict[str, Any]) -> str | None:
    """Normalize a v2 ``(resource, type)`` or legacy source ``type`` to Energy Hub's internal kind."""
    if (resource := source.get("resource")) is not None:
        return _V2_SOURCE_KIND.get((str(resource), str(source.get("type") or "")))
    return source.get("type")


def _pref_devices(prefs: dict[str, Any] | None) -> list[dict[str, Any]]:
    """Individual electricity devices from Energy dashboard prefs (v2 ``devices`` or legacy ``device_consumption``)."""
    if not prefs:
        return []
    if "devices" in prefs:
        return [d for d in (prefs.get("devices") or []) if d.get("resource", "electricity") == "electricity"]
    return list(prefs.get("device_consumption") or [])


def _from_energy_prefs(prefs: dict[str, Any] | None, inst: Installation, hass: HomeAssistant) -> None:
    """Roles from the Energy dashboard's preferences: the user already said which entity is what there."""
    if not prefs:
        return
    ent_reg = er.async_get(hass)
    for source in _pref_sources(prefs):
        kind = _source_kind(source)
        if kind == "solar":
            if energy := source.get("stat_energy_from"):
                inst.roles.setdefault("pv_energy", energy)
                if energy not in inst.solar_energy:
                    inst.solar_energy.append(energy)
            if source.get("stat_rate"):
                inst.roles.setdefault("pv_power", source["stat_rate"])
        elif kind == "grid":
            # One tariff per flow (Home Assistant before the grid became a single source), or the source itself.
            for flow_key, field_key, role in (
                ("flow_from", "stat_energy_from", "grid_import_energy"),
                ("flow_to", "stat_energy_to", "grid_export_energy"),
            ):
                flows = [f for f in (source.get(flow_key) or []) if f.get(field_key)]
                if not flows and source.get(field_key):
                    flows = [source]
                for flow in flows:
                    eid = flow[field_key]
                    # The made-up meter that bills a subscription in the Energy dashboard measures nothing.
                    if (entry := ent_reg.async_get(eid)) and entry.platform == market_offers.PLATFORM:
                        continue
                    if not _is_sensor(eid):
                        if flow is not source:
                            inst.flow_statistics.append((role, eid))
                        if role == "grid_import_energy" and eid not in inst.grid_statistics:
                            inst.grid_statistics.append(eid)
                            if flow.get("stat_cost"):
                                inst.grid_costs.append(flow["stat_cost"])
                        continue
                    if role not in inst.roles:
                        inst.roles[role] = eid
                    elif eid not in role_entities(inst, role):
                        inst.alternatives.setdefault(role, []).append(eid)
            for power in source.get("power") or [source]:
                if power.get("stat_rate"):
                    inst.roles.setdefault("grid_power", power["stat_rate"])
                    inst.signs.setdefault("grid_power", "import_positive")
        elif kind == "battery":
            _battery_from_prefs(source, inst, ent_reg)
        elif kind == "home" and source.get("stat_rate"):
            inst.roles.setdefault("load_power", source["stat_rate"])
        elif kind in ("water", "gas") and (meter := source.get("stat_energy_from")):
            if not _is_sensor(meter):
                inst.meter_statistics.setdefault(kind, []).append(meter)
                if cost := source.get("stat_cost"):
                    inst.meter_costs.setdefault(kind, []).append(cost)
            elif inst.roles.setdefault(f"{kind}_meter", meter) != meter:
                inst.more_meters.setdefault(kind, []).append(meter)
            price = source.get("number_energy_price")
            if isinstance(price, int | float):
                inst.meter_prices.setdefault(kind, float(price))


def _suppliers(inst: Installation, profiles: list[Profile], by_platform: dict[str, list[er.RegistryEntry]]) -> None:
    """The entities beside each meter known by its statistics, from the profile of its integration."""
    for profile in profiles:
        if not (spec := profile.supplier):
            continue
        entries = by_platform.get(profile.platform, [])
        for statistic_id in (s for ids in inst.meter_statistics.values() for s in ids):
            if not (m := spec["statistic"].search(statistic_id)):
                continue
            unique_ids = {str(e.unique_id): e.entity_id for e in entries}
            found, invoices, sync = (
                {
                    what: entity_id
                    for what, end in spec[part].items()
                    for unique_id, entity_id in unique_ids.items()
                    if unique_id.endswith(f"_{end}") and slugify(unique_id.removesuffix(f"_{end}")) == m.group(1)
                }
                for part in ("entities", "invoices", "sync")
            )
            if not found and not invoices and not sync:
                continue
            inst.suppliers[statistic_id] = SupplierSource(
                found, spec["attributes"], invoices, sync, spec["period"], profile.name
            )
            if all(s.key != profile.key for s in inst.sources):
                inst.sources.append(
                    SourceInfo(profile.key, profile.name, profile.platform, profile.status, profile.url, "prefs", {})
                )
            next(s for s in inst.sources if s.key == profile.key).entities.extend(found.values())


def settle_grid_statistics(cfg: HubConfig, inst: Installation) -> None:
    """Leave out the statistics of the grid's meter when an entity gives the draw live, or with solar panels (what is
    self-consumed needs readings of the moment); and their costs unless every one of them has its own."""
    live = any(role_entities(inst, role) for role in ("grid_power", "grid_import_energy", "load_power"))
    solar = has_solar(cfg, inst)
    if solar:
        for role, statistic_id in inst.flow_statistics:
            if inst.roles.setdefault(role, statistic_id) != statistic_id:
                inst.alternatives.setdefault(role, []).append(statistic_id)
    if live or solar:
        inst.grid_statistics = []
    if len(inst.grid_costs) != len(inst.grid_statistics):
        inst.grid_costs = []


def has_solar(cfg: HubConfig, inst: Installation) -> bool:
    """Whether the home has solar panels: a production entity, a string or a panel found, or planes declared."""
    return bool(
        inst.roles.get("pv_power")
        or inst.roles.get("pv_energy")
        or inst.solar_energy
        or inst.strings
        or inst.units
        or cfg.planes
        or (inst.produces and cfg.view != "home")
    )


def _battery_from_prefs(source: dict[str, Any], inst: Installation, ent_reg: er.EntityRegistry) -> None:
    """A battery of the Energy dashboard: measured in total (stat_energy_from / stat_energy_to) or, since Home
    Assistant 2026.12, per direction (from the grid, from solar, to the home, to the grid); its state of charge and
    capacity as the dashboard gives them (stat_soc, capacity, entity_capacity), else its SoC found on its device."""
    discharge = source.get("stat_energy_from") or source.get("stat_energy_to_home") or source.get("stat_energy_to_grid")
    charge = source.get("stat_energy_to") or source.get("stat_energy_from_solar") or source.get("stat_energy_from_grid")
    anchor = next((e for e in (discharge, charge, source.get("stat_soc"), source.get("stat_rate")) if e), None)
    energy_entity = ent_reg.async_get(anchor) if anchor else None
    soc = source.get("stat_soc") if str(source.get("stat_soc") or "").startswith("sensor.") else None
    if not soc and energy_entity and energy_entity.device_id:
        for entry in er.async_entries_for_device(ent_reg, energy_entity.device_id):
            if (entry.device_class or entry.original_device_class) == "battery" and entry.domain == "sensor":
                soc = entry.entity_id
                break
    # A battery a profile already found on the same device (its own SoC sensor) is not added twice (#32).
    device_id = energy_entity.device_id if energy_entity else None
    if device_id and any(_device_of(ent_reg, b.soc) == device_id for b in inst.batteries):
        return
    if soc and all(b.soc != soc for b in inst.batteries):
        capacity = source.get("capacity")
        inst.batteries.append(
            BatterySource(
                key=f"energy_{len(inst.batteries)}",
                name=str(source.get("name") or "Battery"),
                platform="energy",
                soc=soc,
                power=source.get("stat_rate"),
                charge_positive=False,
                charge_energy=charge,
                discharge_energy=discharge,
                capacity_kwh=float(capacity) if isinstance(capacity, int | float) and capacity > 0 else None,
                capacity_entity=source.get("entity_capacity"),
            )
        )


def _consumers_from_prefs(prefs: dict[str, Any] | None, inst: Installation, hass: HomeAssistant) -> None:
    """The Energy dashboard's individual devices, as large consumers. A device counted inside another one
    (``included_in_stat``) is kept apart: its energy is already in its parent's. The key comes from the entity, not
    from the position in the list, so that reordering the devices keeps each one's history and colour."""
    taken = {c.key for c in inst.consumers}
    devices = _pref_devices(prefs)
    above = {d["stat_consumption"]: d.get("included_in_stat") for d in devices if d.get("stat_consumption")}
    for device in devices:
        energy = device.get("stat_consumption")
        if not energy:
            continue
        # The outermost device it is counted in, by its statistic until _settle_sub_consumers.
        parent, seen = above[energy], {energy}
        while parent and above.get(parent) and parent not in seen:
            seen.add(parent)
            parent = above[parent]
        state = hass.states.get(energy)
        name = device.get("name") or (state.attributes.get("friendly_name") if state else None) or energy
        (inst.sub_consumers if parent else inst.consumers).append(
            ConsumerSource(
                key=consumer_key(energy, taken),
                name=str(name),
                platform="energy",
                power=device.get("stat_rate"),
                energy=energy,
                kind=consumer_kind(device.get("stat_rate") or energy),
                parent=parent,
            )
        )


def _settle_sub_consumers(inst: Installation) -> None:
    """Once the consumers are known: each sub-consumer named after its parent's key. One whose parent is not shown,
    left out by the user, or declared in YAML as a consumer of its own, is dropped."""
    parents = {c.energy: c for c in inst.consumers if c.energy}
    shown = {e for c in inst.consumers for e in (c.power, c.energy) if e} | set(inst.excluded)
    kept = []
    for c in inst.sub_consumers:
        if c.parent in parents and not {c.power, c.energy} & shown:
            parent = parents[c.parent]
            c.parent, c.separate_meter = parent.key, parent.separate_meter
            c.solar_after_home = parent.solar_after_home
            kept.append(c)
    inst.sub_consumers = kept


def _merge_consumer(cfg: ConsumerConfig, inst: Installation) -> None:
    """A YAML consumer: completes the detected one with the same entity, or is added."""
    same = next(
        (c for c in inst.consumers if (cfg.energy and c.energy == cfg.energy) or (cfg.power and c.power == cfg.power)),
        None,
    )
    if same is None:
        same = ConsumerSource(key=cfg.key, name=cfg.name, platform="yaml")
        inst.consumers.append(same)
    same.key = cfg.key
    same.name = cfg.name
    same.power = cfg.power or same.power
    same.energy = cfg.energy or same.energy
    same.kind = cfg.kind if cfg.kind != "other" else consumer_kind(same.power or same.energy)
    same.power_kw = cfg.power_kw
    same.import_price = cfg.import_price
    same.price_entity = cfg.price_entity
    same.separate_meter = cfg.separate_meter
    same.solar_after_home = cfg.solar_after_home


def role_entities(inst: Installation, role: str) -> list[str]:
    """The entities behind a role: the chosen one first, then the alternatives."""
    return [e for e in [inst.roles.get(role), *inst.alternatives.get(role, [])] if e]


def _apply_yaml(
    cfg: HubConfig, inst: Installation, all_entity_ids: list[str], platforms: dict[str, str] | None = None
) -> None:
    known = set(all_entity_ids)
    for role, ids in cfg.entities.items():
        if not ids:
            continue
        # The first entity that exists here drives the role; the others become alternatives.
        primary = next((e for e in ids if e in known), ids[0])
        inst.roles[role] = primary
        if extra := [e for e in ids if e != primary]:
            inst.alternatives[role] = extra
        else:
            inst.alternatives.pop(role, None)
        # The user's meters replace every meter of the Energy dashboard.
        kind = role.removesuffix("_meter")
        inst.more_meters.pop(kind, None)
        inst.meter_statistics.pop(kind, None)
        inst.meter_costs.pop(kind, None)
    if cfg.forecast:
        inst.roles["forecast_power"] = cfg.forecast[0]
    for battery_cfg in cfg.batteries:
        _merge_battery(battery_cfg, inst, all_entity_ids, platforms or {})
    for consumer_cfg in cfg.consumers:
        _merge_consumer(consumer_cfg, inst)
    for unit_cfg in cfg.strings:
        _merge_unit(unit_cfg, inst.strings)
    for unit_cfg in cfg.panels:
        _merge_unit(unit_cfg, inst.units)
    for entity_id in cfg.ignore:
        inst.excluded[entity_id] = "ignore"
    inst.roles = {r: e for r, e in inst.roles.items() if e not in inst.excluded}
    inst.alternatives = {role: [e for e in ids if e not in inst.excluded] for role, ids in inst.alternatives.items()}
    inst.alternatives = {role: ids for role, ids in inst.alternatives.items() if ids}
    for role in list(inst.alternatives):
        if role not in inst.roles and inst.alternatives[role]:
            inst.roles[role] = inst.alternatives[role].pop(0)
            if not inst.alternatives[role]:
                del inst.alternatives[role]
    inst.solar_energy = [e for e in inst.solar_energy if e not in inst.excluded]
    inst.more_meters = {k: [e for e in ids if e not in inst.excluded] for k, ids in inst.more_meters.items()}
    inst.strings = [u for u in inst.strings if not ({u.power, u.voltage, u.current} - {None}) & set(inst.excluded)]
    inst.units = [u for u in inst.units if not ({u.power, u.voltage, u.current} - {None}) & set(inst.excluded)]
    inst.batteries = [b for b in inst.batteries if b.soc not in inst.excluded]
    inst.consumers = [c for c in inst.consumers if not {c.power, c.energy} & set(inst.excluded)]
    _settle_sub_consumers(inst)


def _distinct_names(units: list[UnitSource]) -> None:
    """Two systems' "String 1": each named after its system, since readings and history are keyed by name."""
    systems: dict[str, set[str | None]] = {}
    for u in units:
        systems.setdefault(u.name, set()).add(u.system)
    for u in units:
        if len(systems[u.name]) > 1 and u.system:
            u.name = f"{u.name} ({u.system})"


def _merge_unit(cfg: UnitConfig, units: list[UnitSource]) -> None:
    """A panel / string declared by hand: renames the detected one reading the same entity, or is added."""
    same = next(
        (u for u in units if (cfg.power and u.power == cfg.power) or (cfg.voltage and u.voltage == cfg.voltage)),
        None,
    )
    unit = UnitSource(
        cfg.name,
        cfg.power,
        cfg.voltage,
        cfg.current,
        cfg.kwp,
        tilt=cfg.tilt,
        azimuth=cfg.azimuth,
        panels=cfg.panels,
        position=cfg.position,
        count_in_total=cfg.count_in_total,
        declared=True,
        standalone=True,
        system=cfg.system,
    )
    if same is None:
        units.append(unit)
        return
    same.name = cfg.name
    same.power = cfg.power or same.power
    same.panels = cfg.panels
    same.position = cfg.position
    same.voltage = cfg.voltage or same.voltage
    same.current = cfg.current or same.current
    same.kwp = cfg.kwp if cfg.kwp is not None else same.kwp
    same.tilt = cfg.tilt if cfg.tilt is not None else same.tilt
    same.azimuth = cfg.azimuth if cfg.azimuth is not None else same.azimuth
    same.count_in_total = cfg.count_in_total
    same.system = cfg.system if cfg.system is not None else same.system
    same.declared = True


# The installation must have produced this much (kWh, over the history kept) before an input that never did is
# taken for an unused one.
UNUSED_INPUT_MIN_KWH = 1.0


# An MPPT input reading under this voltage (V) while another reads over UNWIRED_SUNLIT_V has nothing wired to it: the
# sun is up (a wired string sits at its open-circuit voltage even at no load), this one floats near zero (#36).
UNWIRED_MAX_V = 50.0
UNWIRED_SUNLIT_V = 100.0


def unwired_strings(voltages: dict[str, float]) -> set[str]:
    """The strings with nothing wired to them, from their voltage now (name -> V): those near zero while another
    string is lit. At night every string reads near zero and none is singled out."""
    if not voltages or max(voltages.values()) < UNWIRED_SUNLIT_V:
        return set()
    return {name for name, volts in voltages.items() if volts < UNWIRED_MAX_V}


def drop_unused_units(
    inst: Installation, days: dict[str, dict[str, Any]], producing: set[str], unwired: set[str] | None = None
) -> list[str]:
    """Leave out the detected strings and panels that never produced while the installation did: an MPPT input
    with nothing wired to it (FoxESS PV2, #34) would show as a string lagging by 99 %. A unit declared by the user
    stays, and so does one producing now (``producing``: names read above zero), so that an input wired later comes
    back at the next detection. ``unwired`` (see ``unwired_strings``) that never produced are left out at once,
    without waiting for the history to build up (#36); one that did produce stays — near 0 V it is a fault (DC
    isolator off, blown fuse) the losses must show, not an unused input. Returns the names left out."""
    unwired = unwired or set()
    enough = sum(d.get("pv", 0.0) for d in days.values()) >= UNUSED_INPUT_MIN_KWH
    if not enough and not unwired:
        return []
    dropped: list[str] = []
    for attr, kind in (("strings", "strings"), ("units", "units")):
        kept = []
        for unit in getattr(inst, attr):
            produced = any((d.get(kind) or {}).get(unit.name, 0.0) > 0.01 for d in days.values())
            if unit.declared or unit.name in producing:
                kept.append(unit)
            elif not produced and (unit.name in unwired or enough):
                dropped.append(unit.name)
            else:
                kept.append(unit)
        setattr(inst, attr, kept)
    return dropped


def _merge_battery(
    cfg: BatteryConfig, inst: Installation, all_entity_ids: list[str], platforms: dict[str, str]
) -> None:
    battery = next((b for b in inst.batteries if cfg.soc and b.soc == cfg.soc), None)
    if battery is None:
        # The integration behind its sensors, not "yaml": it tells how the battery is coupled (a hybrid inverter's
        # battery declared by hand is still DC-coupled, #47).
        platform = next((platforms[e] for e in (cfg.soc, cfg.power, cfg.charge_power) if e and e in platforms), "yaml")
        battery = BatterySource(key=cfg.key, name=cfg.name, platform=platform)
        inst.batteries.append(battery)
    if cfg.coupling:
        battery.coupling = cfg.coupling
    battery.key = cfg.key
    battery.name = cfg.name
    for attr in ("soc", "power", "soh", "cycles", "temperature"):
        if value := getattr(cfg, attr):
            setattr(battery, attr, value)
    if cfg.power:
        battery.charge_positive = cfg.charge_positive
    if cfg.charge_power and cfg.discharge_power:
        battery.power, battery.charge_power, battery.discharge_power = None, cfg.charge_power, cfg.discharge_power
    if cfg.capacity_kwh:
        battery.capacity_kwh = cfg.capacity_kwh
    if cfg.capacity:
        battery.capacity_entity = cfg.capacity
    if cfg.remaining_energy:
        battery.remaining_energy = cfg.remaining_energy
        battery.remaining_declared = True
    battery.reserve = cfg.reserve
    if cfg.cells:
        battery.cells = sorted(fnmatch.filter(all_entity_ids, cfg.cells), key=_natural)
        battery.cells_attribute = None
    if cfg.cell_temperatures:
        battery.cell_temperatures = sorted(fnmatch.filter(all_entity_ids, cfg.cell_temperatures), key=_natural)
    if cfg.cells_per_module:
        battery.cells_per_module = cfg.cells_per_module


TARIFF_ID = re.compile(r"tarif_actuel_(base|hphc|tempo)_(\d+)kva_ttc$")


def _tariff(inst: Installation) -> None:
    """The contract and power Tarif EDF was set up with, read from its price entity's object id."""
    if m := TARIFF_ID.search(inst.roles.get("tariff_price", "")):
        inst.tariff = {"contract": m.group(1), "kva": int(m.group(2))}


def _market_offers(hass: HomeAssistant, inst: Installation, entries: list[er.RegistryEntry]) -> None:
    """EDF's market offers (Zen Online, Vert Électrique…): a single one is the contract, unless Tarif EDF or a price
    entity already tells it. Several are only compared: which one is the home's is for the YAML to say."""
    inst.market_offers = market_offers.find(hass, entries)
    if not inst.market_offers:
        return
    if len(inst.market_offers) == 1 and not inst.tariff and "tariff_price" not in inst.roles:
        offer = inst.market_offers[0]
        inst.tariff = {"contract": offer.key, "kva": offer.kva, "source": "market_offers"}
    ids = [e for offer in inst.market_offers for e in offer.entities]
    name, url = market_offers.NAME, market_offers.URL
    inst.sources.append(
        SourceInfo(
            "edf_offres_marche", name, market_offers.PLATFORM, "beta", url, "tariff", {"tariff": "provided"}, ids
        )
    )


def _title(platform: str) -> str:
    return platform.replace("_", " ").title()


def _weather(hass: HomeAssistant, cfg: HubConfig, inst: Installation, entries: list[er.RegistryEntry]) -> None:
    """The references of the expected production found in Home Assistant: an irradiance sensor (W/m², a weather
    station's pyranometer: Ecowitt, WeatherFlow, Buienradar…) and a weather entity for the cloud cover."""
    if "irradiance" not in inst.roles:
        for entry in sorted(entries, key=lambda e: e.entity_id):
            if entry.domain == "sensor" and (entry.device_class or entry.original_device_class) == "irradiance":
                inst.roles["irradiance"] = entry.entity_id
                inst.sources.append(
                    SourceInfo(
                        "irradiance",
                        _title(entry.platform),
                        entry.platform,
                        "core",
                        "",
                        "weather",
                        {"irradiance": "provided"},
                        [entry.entity_id],
                    )
                )
                break
    weather = cfg.weather
    if weather is None:
        states = sorted(
            hass.states.async_all("weather"), key=lambda st: ("cloud_coverage" not in st.attributes, st.entity_id)
        )
        weather = states[0].entity_id if states else None
    if weather:
        inst.roles["weather"] = weather
        entry = er.async_get(hass).async_get(weather)
        platform = entry.platform if entry else "weather"
        inst.sources.append(
            SourceInfo("weather", _title(platform), platform, "core", "", "weather", {"clouds": "provided"}, [weather])
        )


ECOWATT_DAY = re.compile(r"_(?:day_|j)(\d)$")


def _ecowatt(inst: Installation, entries: list[er.RegistryEntry]) -> None:
    """The EcoWatt entities, whichever integration made them: the day sensors in the order of the days, and the
    calendar of the tense hours. The coordinator reads the levels (``ecowatt.py``)."""
    if "ecowatt" in inst.roles:
        return
    kept = [
        e
        for e in entries
        if (e.platform == "rte_ecowatt" and e.domain in ("sensor", "calendar"))
        or (e.domain == "sensor" and "ecowatt" in e.entity_id and ECOWATT_DAY.search(e.entity_id))
    ]
    if not kept:
        return
    kept.sort(key=lambda e: (e.domain != "sensor", _natural(e.entity_id)))
    ids = [e.entity_id for e in kept]
    inst.roles["ecowatt"] = ids[0]
    if ids[1:]:
        inst.alternatives["ecowatt"] = ids[1:]
    platform = kept[0].platform
    name = {"rte_ecowatt": "My EcoWatt by RTE", "mqtt": "MyElectricalData"}.get(platform, "EcoWatt")
    inst.sources.append(SourceInfo("ecowatt", name, platform, "beta", "", "tariff", {"ecowatt": "provided"}, ids))


def _natural(text: str) -> list[Any]:
    return [int(t) if t.isdigit() else t for t in re.split(r"(\d+)", text)]


def _suggest_bms(inst: Installation) -> None:
    """A BMS seen as a battery of its own while a battery has no cells: probably the same battery. Suggested only;
    the engine adds how well their charges follow each other."""
    targets = [b for b in inst.batteries if b.platform != "bms_ble" and not b.cells]
    for bms in (b for b in inst.batteries if b.platform == "bms_ble" and b.cells):
        for target in targets:
            inst.suggestions.append(
                {
                    "kind": "attach_bms",
                    "bms": bms.name,
                    "bms_key": bms.key,
                    "battery": target.name,
                    "battery_key": target.key,
                    "yaml": f"energy_hub:\n  batteries:\n    {target.key}:\n      cells: {bms.cells[0]}\n",
                }
            )


def _fronius_power(inst: Installation, entries: list[er.RegistryEntry]) -> None:
    """SolarNet exposes the two halves of its signed battery power by default (#86)."""
    by_device: dict[str, dict[str, str]] = {}
    for entry in entries:
        if entry.device_id and entry.translation_key in ("power_battery_charge", "power_battery_discharge"):
            by_device.setdefault(entry.device_id, {})[entry.translation_key] = entry.entity_id
    pairs = [
        (pair["power_battery_charge"], pair["power_battery_discharge"]) for pair in by_device.values() if len(pair) == 2
    ]
    for pair in pairs:
        for battery in inst.batteries:
            if battery.power in pair:
                battery.power = None
                battery.charge_power, battery.discharge_power = pair
    # A battery without its power whose SoC comes from Fronius (the Energy dashboard may have named it first): the only
    # pair there is can only be its own. Another battery's power stays unknown rather than guessed (#153).
    own = {e.entity_id for e in entries}
    silent = [b for b in inst.batteries if b.soc in own and not (b.power or b.charge_power)]
    if len(pairs) == len(silent) == 1 and not any(b.charge_power == pairs[0][0] for b in inst.batteries):
        silent[0].charge_power, silent[0].discharge_power = pairs[0]


def _zendure_modules(inst: Installation, entries: list[er.RegistryEntry], devices: dr.DeviceRegistry) -> None:
    """Attach child packs to their controller, never to the fleet as extra batteries."""
    by_soc = {b.soc: b for b in inst.batteries if b.soc and b.platform == "zendure_ha"}
    parents: dict[str, BatterySource] = {}
    packs: dict[str, dict[str, str]] = {}
    metrics = {"soc_level", "power", "total_vol", "max_temp", "min_vol", "max_vol", "delta_voltage"}
    for entry in entries:
        if not entry.device_id or entry.domain != "sensor":
            continue
        if entry.entity_id in by_soc:
            parents[entry.device_id] = by_soc[entry.entity_id]
        # Zendure's translation keys survive entity renames and translated object IDs.
        if entry.translation_key in metrics:
            packs.setdefault(entry.device_id, {})[entry.translation_key] = entry.entity_id
    for device_id, sensors in packs.items():
        device = devices.async_get(device_id)
        if not device or device.via_device_id not in parents or "soc_level" not in sensors:
            continue
        parent = parents[device.via_device_id]
        name = device.name_by_user or device.name or device.model or f"M{len(parent.modules) + 1}"
        parent.modules.append(ModuleSource(name, sensors))
    for battery in parents.values():
        battery.modules.sort(key=lambda module: _natural(module.name))


def discover(
    hass: HomeAssistant, cfg: HubConfig, prefs: dict[str, Any] | None, profiles: list[Profile]
) -> Installation:
    """The installation as Home Assistant describes it now."""
    inst = Installation()
    ent_reg = er.async_get(hass)
    dev_reg = dr.async_get(hass)
    entries = [e for e in ent_reg.entities.values() if not e.disabled_by and e.entity_id not in cfg.ignore]
    by_platform: dict[str, list[er.RegistryEntry]] = {}
    for entry in entries:
        by_platform.setdefault(entry.platform, []).append(entry)
    restored = {
        s.entity_id
        for s in hass.states.async_all()
        if s.state == STATE_UNAVAILABLE and s.attributes.get("restored") is True
    }
    for profile in profiles:
        if profile.platform in by_platform:
            info = _apply_profile(profile, by_platform[profile.platform], dev_reg, inst, restored)
            if info:
                inst.sources.append(info)
    _distinct_names(inst.strings)
    _distinct_names(inst.units)
    _from_energy_prefs(prefs, inst, hass)
    _consumers_from_prefs(prefs, inst, hass)
    if prefs and (
        any(_source_kind(s) in ("solar", "grid", "battery", "home") for s in _pref_sources(prefs))
        or bool(_pref_devices(prefs))
    ):
        inst.sources.append(SourceInfo("energy", "Energy dashboard", "energy", "core", "", "prefs", {}, []))
    all_ids = [e.entity_id for e in entries] + [s.entity_id for s in hass.states.async_all("sensor")]
    _apply_yaml(cfg, inst, sorted(set(all_ids)), {e.entity_id: e.platform for e in entries})
    _suppliers(inst, profiles, by_platform)
    _fronius_power(inst, by_platform.get("fronius", []))
    _zendure_modules(inst, by_platform.get("zendure_ha", []), dev_reg)
    _weather(hass, cfg, inst, entries)
    _tariff(inst)
    _market_offers(hass, inst, by_platform.get(market_offers.PLATFORM, []))
    _ecowatt(inst, entries)
    # A charge input already counted by an inverter's battery: listed as excluded for the Settings tab.
    for entry in entries:
        if entry.platform == "zendure_ha" and entry.entity_id.endswith("ac_input") and inst.roles.get("pv_power"):
            inst.excluded.setdefault(entry.entity_id, "double_count")
    _suggest_bms(inst)
    _LOGGER.debug("Energy Hub installation: %s", inst)
    return inst
