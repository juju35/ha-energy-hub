"""Demo mode: a simulated installation, with history, so the whole panel can be tried and developed without hardware.

Two strings of 3 kWp on a south roof, an inverter clipping at 4.6 kW, string 2 lagging, panel P15 shaded
every afternoon by a chimney, soiling that builds up between rains, 0.5 %/year of degradation, three batteries of
three brands (one of 3 modules of 16 cells read by a BMS, whose cell 8 of module 2 drifts) and a Linky meter that
drops out for a quarter of an hour at night. Two large consumers: an EV charger on its own meter and
price, charging from 6:00 to 8:00 (Monday to Saturday), and a heat pump (heating in winter, hot water every
early afternoon). Every value is deterministic for a given
time, so screenshots and tests are reproducible. Names are neutral.
"""

from __future__ import annotations

import math
import random
from datetime import date, datetime, timedelta
from functools import lru_cache

from .analytics import tariffs
from .analytics.clearsky import Plane, clearsky_power
from .analytics.heating import Weather
from .history import BatteryReading, ConsumerReading, History, Reading
from .sources import BatterySource, ConsumerSource, Installation, SourceInfo, UnitSource

# Two strings of 8 panels on the same south roof: strings and panels can then be compared with each other.
PLANES = [Plane(3.28, 30, 190), Plane(3.28, 30, 190)]
INVERTER_MAX_KW = 4.2
EXPORT_LIMIT_KW = 4.5
COMMISSIONED = date(2023, 4, 12)
STRING2_FACTOR = 0.84
SHADE_START, SHADE_END = 15 * 60 + 30, 16 * 60 + 10
BATTERIES = (
    ("maison", "Maison", "huawei_solar", 15.0),
    ("garage", "Garage", "zendure_ha", 2.88),
    ("balcon", "Balcon", "marstek_local_api", 5.12),
)
PANELS = 16
MODULES = 3
CELLS_PER_MODULE = 16
DRIFTING_CELL = CELLS_PER_MODULE + 7
# The Linky meter's quarter of an hour without value, every night (data quality of the Settings tab).
METER_GAP = (3 * 60 + 10, 3 * 60 + 25)
METER = "sensor.demo_zlinky_apparent_power"
# State of health lost per year since commissioning (the house battery is the oldest and the most cycled).
SOH_PER_YEAR = {"maison": 1.25, "garage": 0.3, "balcon": 0.6}
EV_KW = 3.7
EV_PRICE = 0.1848
# The contracts of the demo: the home's subscription is the one of its offer.
POWER_CONTRACTS = {
    "home": {"instalment": 65.0},
    "separate": {"subscription": 96.0, "instalment": 50.0},
    "export": {"instalment": 8.0},
}


def installation() -> Installation:
    """The demo installation as the Settings tab lists it."""
    inst = Installation()
    inst.roles = {
        "pv_power": "sensor.demo_inverter_input_power",
        "pv_energy": "sensor.demo_inverter_total_yield",
        "grid_power": "sensor.demo_zlinky_apparent_power",
        "grid_import_energy": "sensor.demo_zlinky_summation_delivered",
        "grid_export_energy": "sensor.demo_zlinky_summation_received",
        "forecast_power": "sensor.demo_solcast_power_now",
        "tariff_price": "sensor.demo_tarif_actuel_tempo_9kva_ttc",
        "tariff_color": "sensor.demo_tarif_tempo_couleur",
        "weather": "weather.demo_meteo_france",
    }
    inst.tariff = {"contract": "tempo", "kva": 9}
    inst.strings = [
        UnitSource("String 1", "sensor.demo_pv_01_power"),
        UnitSource("String 2", "sensor.demo_pv_02_power"),
    ]
    inst.units = [UnitSource(f"P{i + 1}", f"sensor.demo_optimizer_{i + 1}_output_power") for i in range(PANELS)]
    for key, name, platform, cap in BATTERIES:
        inst.batteries.append(
            BatterySource(
                key=key,
                name=name,
                platform=platform,
                soc=f"sensor.demo_{key}_soc",
                power=f"sensor.demo_{key}_power",
                capacity_kwh=cap,
                cells=[f"sensor.demo_jk_bms_cell_{i}" for i in range(1, MODULES * CELLS_PER_MODULE + 1)]
                if key == "maison"
                else [],
                cell_temperatures=[
                    f"sensor.demo_jk_bms_temperature_{i}" for i in range(1, MODULES * CELLS_PER_MODULE + 1)
                ]
                if key == "maison"
                else [],
                cells_per_module=CELLS_PER_MODULE if key == "maison" else None,
            )
        )
    inst.suggestions = [
        {
            "kind": "attach_bms",
            "bms": "Balcon BMS",
            "bms_key": "balcon_bms",
            "battery": "Balcon",
            "battery_key": "balcon",
            "correlation": 0.97,
            "yaml": "energy_hub:\n  batteries:\n    balcon:\n      cells: sensor.demo_balcon_bms_cell_*\n",
        }
    ]
    inst.sources = [
        SourceInfo(
            "huawei_solar",
            "Huawei Solar",
            "huawei_solar",
            "beta",
            "",
            "pv",
            {
                "strings": "provided",
                "optimizers": "provided",
                "pmax": "provided",
                "export_limit": "provided",
                "soc": "provided",
                "soh": "estimated",
                "cycles": "estimated",
                "modules": "provided",
                "cells": "absent",
            },
            ["sensor.demo_inverter_input_power", "sensor.demo_maison_soc"],
        ),
        SourceInfo(
            "zendure_ha",
            "Zendure",
            "zendure_ha",
            "beta",
            "",
            "storage",
            {"soc": "provided", "soh": "provided", "cycles": "provided"},
            ["sensor.demo_garage_soc"],
        ),
        SourceInfo(
            "marstek_local_api",
            "Marstek Local API",
            "marstek_local_api",
            "beta",
            "",
            "storage",
            {"soc": "provided", "soh": "estimated", "cycles": "estimated"},
            ["sensor.demo_balcon_soc"],
        ),
        SourceInfo(
            "bms_ble",
            "BLE Battery Management",
            "bms_ble",
            "beta",
            "",
            "storage",
            {"cells": "provided", "cycles": "provided"},
            ["sensor.demo_jk_bms_delta_voltage"],
        ),
        SourceInfo(
            "zha_zlinky",
            "ZLinky (ZHA)",
            "zha",
            "beta",
            "",
            "meter",
            {"tempo": "provided"},
            ["sensor.demo_zlinky_apparent_power"],
        ),
        SourceInfo(
            "solcast_solar",
            "Solcast PV Forecast",
            "solcast_solar",
            "beta",
            "",
            "forecast",
            {"forecast": "provided"},
            ["sensor.demo_solcast_power_now"],
        ),
        SourceInfo(
            "tarif_edf",
            "Tarif EDF",
            "tarif_edf",
            "beta",
            "",
            "tariff",
            {"tariff": "provided"},
            ["sensor.demo_tarif_actuel_tempo_9kva_ttc", "sensor.demo_tarif_tempo_couleur"],
        ),
        SourceInfo(
            "weather",
            "Météo-France",
            "meteo_france",
            "core",
            "",
            "weather",
            {"clouds": "provided"},
            ["weather.demo_meteo_france"],
        ),
    ]
    inst.consumers = [
        ConsumerSource(
            "wallbox",
            "EV charger",
            "yaml",
            power="sensor.demo_wallbox_power",
            kind="ev_charger",
            import_price=EV_PRICE,
            separate_meter=True,
        ),
        ConsumerSource("heat_pump", "Heat pump", "energy", energy="sensor.demo_heat_pump_energy", kind="heat_pump"),
    ]
    inst.excluded = {"sensor.demo_zendure_ac_input": "double_count"}
    return inst


def _rng(day: date, salt: int = 0) -> random.Random:
    return random.Random(day.toordinal() * 7919 + salt)


TEMPO = tariffs.offers(9)[2]


@lru_cache(maxsize=1024)
def tempo_color(day: date) -> str:
    """The demo's Tempo colour of a day, drawn from the season's mix."""
    r = _rng(day, 5).random()
    for color, share in tariffs.expected_mix(day, "tempo").items():
        if r < share:
            return color
        r -= share
    return "blue"


def tempo_price(local: datetime) -> float:
    days = (local.date(), local.date() - timedelta(days=1))
    return TEMPO.slot_price(local.date(), local.hour * 60 + local.minute, {d.isoformat(): tempo_color(d) for d in days})


@lru_cache(maxsize=1024)
def weather(day: date) -> float:
    """Share of the clear sky reaching the panels that day (1 = clear): mostly clear in summer, grey in winter."""
    season = 0.5 + 0.5 * math.cos(2 * math.pi * (day.timetuple().tm_yday - 172) / 365)
    r = _rng(day).random()
    if r < 0.25 + 0.35 * season:
        return 0.95 + 0.05 * _rng(day, 1).random()
    if r < 0.55 + 0.25 * season:
        return 0.6 + 0.3 * _rng(day, 2).random()
    return 0.15 + 0.35 * _rng(day, 3).random()


@lru_cache(maxsize=1024)
def rain(day: date) -> float:
    """Rain of the day, mm: a soiling reset when over 1 mm."""
    w = weather(day)
    return 6.0 * _rng(day, 4).random() if w < 0.4 and _rng(day, 5).random() < 0.7 else 0.0


@lru_cache(maxsize=1024)
def soiling(day: date) -> float:
    """Soiling factor (1 = clean): -0.3 %/day since the last rain, capped at 10 %."""
    days = 0
    d = day
    while days < 60 and rain(d) < 1.0:
        days += 1
        d -= timedelta(days=1)
    return max(1 - 0.003 * days, 0.9)


@lru_cache(maxsize=1024)
def degradation(day: date) -> float:
    return 1 - 0.005 * (day - COMMISSIONED).days / 365


def units_now(
    local: datetime, lat: float, lon: float
) -> tuple[float, dict[str, float], dict[str, float], float, float]:
    """PV power, panels' power, strings' power (kW), the clear-sky power and the power lost to clipping."""
    day = local.date()
    cs = clearsky_power(local, lat, lon, PLANES)
    w = weather(day)
    # Clouds pass: a slow wave on cloudy days.
    minute = local.hour * 60 + local.minute
    sky = w if w > 0.9 else max(0.05, w + 0.25 * math.sin(minute / 23.0 + day.toordinal()))
    factor = sky * soiling(day) * degradation(day)
    per_plane = [clearsky_power(local, lat, lon, [p]) * factor for p in PLANES]
    panels: dict[str, float] = {}
    for i in range(PANELS):
        plane = per_plane[0] if i < 8 else per_plane[1] * STRING2_FACTOR
        share = plane / 8 * (1 - 0.01 * ((i * 37) % 5))
        if i == 14 and SHADE_START <= minute < SHADE_END:
            share *= 0.25
        panels[f"P{i + 1}"] = max(share, 0.0)
    strings = {"String 1": sum(list(panels.values())[:8]), "String 2": sum(list(panels.values())[8:])}
    raw = sum(strings.values())
    pv = min(raw, INVERTER_MAX_KW)
    scale = pv / raw if raw > 0 else 0
    strings = {k: v * scale for k, v in strings.items()}
    panels = {k: v * scale for k, v in panels.items()}
    return pv, panels, strings, cs, raw - pv


def load_now(local: datetime) -> float:
    """Home consumption on the main meter, kW, without the large consumers: a base of 0.31 kW and peaks at
    breakfast, lunch and dinner."""
    h = local.hour + local.minute / 60
    return (
        0.31
        + 1.2 * math.exp(-(((h - 7.6) / 0.5) ** 2))
        + 0.9 * math.exp(-(((h - 12.6) / 0.4) ** 2))
        + 1.8 * math.exp(-(((h - 19.4) / 0.7) ** 2))
        + 0.05 * math.sin(local.minute / 3)
    )


def heat_pump_now(local: datetime) -> float:
    """The heat pump, kW: heating from November to March (mornings and evenings most), hot water every day
    from 13:00 to 13:50."""
    h = local.hour + local.minute / 60
    cold = max(0.0, math.cos(2 * math.pi * (local.timetuple().tm_yday - 15) / 365) - 0.25) / 0.75
    heating = 1.5 * cold * (1.0 if 6 <= h < 9 or 17 <= h < 23 else 0.45)
    return heating + (1.1 if 13 <= h < 13 + 50 / 60 else 0.0)


def ev_now(local: datetime) -> float:
    """The EV charger, kW: from 6:00 to 8:00, Monday to Saturday."""
    return EV_KW if local.weekday() < 6 and 6 <= local.hour < 8 else 0.0


DEMO_EPOCH = date(2026, 1, 1)
CHARGE_KW = {"maison": 2.5, "garage": 0.6, "balcon": 0.8}


def cells_at(day: date) -> list[float]:
    """Cell voltages of the house battery: cell 8 of module 2 drifts 0.9 mV a day, over cycles of 40 days."""
    k = (day - DEMO_EPOCH).days % 40
    return [
        round(3.333 + (((i * 31) % 11) - 5) * 0.0012 - (0.0009 * k if i == DRIFTING_CELL else 0), 4)
        for i in range(MODULES * CELLS_PER_MODULE)
    ]


def cell_temps_at(local: datetime, power_kw: float) -> list[float]:
    """Cell temperatures: warmer in the middle of each module and while the battery works."""
    work = min(abs(power_kw), 3.0)
    return [
        round(
            20.5
            + 1.6 * math.sin(math.pi * (i % CELLS_PER_MODULE) / (CELLS_PER_MODULE - 1))
            + 0.8 * work
            + 0.3 * (i // CELLS_PER_MODULE),
            1,
        )
        for i in range(MODULES * CELLS_PER_MODULE)
    ]


def soh_at(key: str, day: date) -> float:
    return round(100 - SOH_PER_YEAR[key] * (day - COMMISSIONED).days / 365, 1)


class DemoPlant:
    """The simulated installation, stepped forward in time: the batteries keep their charge from step to step."""

    def __init__(self, lat: float, lon: float) -> None:
        self.lat = lat
        self.lon = lon
        self.soc = {"maison": 55.0, "garage": 50.0, "balcon": 70.0}

    def step(self, local: datetime, seconds: float) -> Reading:
        """The installation at ``local``, after ``seconds`` since the previous step."""
        pv, panels, strings, cs, _clipped = units_now(local, self.lat, self.lon)
        ev = ev_now(local)
        hp = heat_pump_now(local)
        # The main meter's consumption: the EV charger is on a meter of its own.
        load = load_now(local) + hp
        h = local.hour + local.minute / 60
        power = dict.fromkeys(self.soc, 0.0)
        caps = {key: cap for key, _n, _p, cap in BATTERIES}
        if 16 <= h < 17:
            # The garage battery feeds the house while the house battery charges: an exchange, reported as a loss.
            power["garage"] = -0.3 if self.soc["garage"] > 15 else 0.0
        surplus = pv - load - power["garage"]
        order = ("maison", "balcon", "garage")
        for key in order:
            if key == "garage" and 16 <= h < 17:
                continue
            room = (100 - self.soc[key]) / 100 * caps[key] * 3600 / max(seconds, 1)
            usable = (self.soc[key] - 10) / 100 * caps[key] * 3600 / max(seconds, 1)
            if surplus > 0:
                p = min(surplus, CHARGE_KW[key], max(room, 0))
            else:
                p = -min(-surplus, CHARGE_KW[key], max(usable, 0))
            power[key] = p
            surplus -= p
        for key, p in power.items():
            eff = 0.97 if p > 0 else 1 / 0.97
            self.soc[key] = max(0.0, min(100.0, self.soc[key] + p * eff * seconds / 3600 / caps[key] * 100))
        batteries = []
        for key in self.soc:
            reading = BatteryReading(
                key,
                round(self.soc[key], 1),
                round(power[key], 3),
                soh=soh_at(key, local.date()),
                cycles={"maison": 380.0, "garage": 120.0, "balcon": 210.0}[key],
                temperature={"maison": 21.0, "garage": 24.0, "balcon": 19.0}[key],
                capacity_kwh=caps[key],
            )
            if key == "maison":
                cells = cells_at(local.date())
                mean = sum(cells) / len(cells)
                reading.cells = cells
                reading.cell_temps = cell_temps_at(local, power[key])
                reading.cells_per_module = CELLS_PER_MODULE
                # The BMS balances the highest cells near the top of the charge.
                reading.balancing = [i for i, v in enumerate(cells) if self.soc[key] > 90 and v > mean + 0.0055]
                reading.modules = [
                    {
                        "name": f"Module {m + 1}",
                        "soc": round(min(100.0, self.soc[key] + (m - 1) * 0.6), 1),
                        "voltage": round(sum(cells[m * CELLS_PER_MODULE : (m + 1) * CELLS_PER_MODULE]), 2),
                        "temperature": round(21.0 + 0.4 * m + 0.8 * min(abs(power[key]), 3.0), 1),
                    }
                    for m in range(MODULES)
                ]
            batteries.append(reading)
        batt = sum(power.values())
        export = pv - load - batt
        if export > EXPORT_LIMIT_KW:
            # The grid connection takes 4.5 kW at most: the inverter limits its output.
            cut = (export - EXPORT_LIMIT_KW) / pv
            pv *= 1 - cut
            strings = {k: v * (1 - cut) for k, v in strings.items()}
            panels = {k: v * (1 - cut) for k, v in panels.items()}
        minute = local.hour * 60 + local.minute
        meter_out = METER_GAP[0] <= minute < METER_GAP[1]
        return Reading(
            t=local.timestamp(),
            pv_kw=round(pv, 3),
            load_kw=round(load + ev, 3),
            grid_kw=None if meter_out else round(load + batt - pv, 3),
            stale=[METER] if meter_out else [],
            down=[METER] if meter_out else [],
            expected_kw=round(cs * min(weather(local.date()) + 0.04, 1.0), 3),
            clearsky_kw=round(cs, 3),
            units={k: round(v, 4) for k, v in panels.items()},
            strings={k: round(v, 4) for k, v in strings.items()},
            batteries=batteries,
            consumers={
                "wallbox": ConsumerReading(round(ev, 3), EV_PRICE, separate_meter=True),
                "heat_pump": ConsumerReading(round(hp, 3)),
            },
            import_price=tempo_price(local),
            day_color=tempo_color(local.date()) if local.hour >= 6 else None,
            reference="forecast",
            outdoor_c=outdoor(local.date()),
            wind_kmh=wind_and_sun(local.date())[0],
            sun=wind_and_sun(local.date())[1],
        )


def backfill(history: History, now: datetime, lat: float, lon: float, days: int = 420) -> DemoPlant:
    """Fill the history with ``days`` simulated days before ``now``, and today up to ``now`` (15-minute steps for
    the old days, 1-minute steps for the last two days and today)."""
    start = (now - timedelta(days=days)).replace(hour=0, minute=0, second=0, microsecond=0)
    plant = DemoPlant(lat, lon)
    t = start
    recent = (now - timedelta(days=2)).replace(hour=0, minute=0, second=0, microsecond=0)
    while t <= now:
        step = timedelta(minutes=1) if t >= recent else timedelta(minutes=15)
        history.add(plant.step(t, step.total_seconds()), t)
        record = history.day(t.date())
        record["rain"] = rain(t.date())
        if t < recent:
            lost = units_now(t, lat, lon)[4] * step.total_seconds() / 3600
            if lost > 0:
                record["clipped"] += lost
                clip_h = record.setdefault("clip_h", [0.0] * 24)
                clip_h[t.hour] += lost
        t += step
    # An inverter outage twelve days ago, back since: a resolved event of the Losses tab.
    outage = history.day((now - timedelta(days=12)).date())
    outage["unavailable"] = outage.get("unavailable", 0.0) + 1.6
    # The old days were integrated at 15 minutes: keep only the recent days' buckets.
    history.buckets = [b for b in history.buckets if b["t"] >= recent.timestamp()]
    return plant


# ---- a home without solar panels (``demo: true`` with ``view: home``)
HOME_KVA = 9
HOME_BUDGET = 210.0
HOME_BUDGETS = {"water": 45.0, "gas": 60.0, "total": 290.0}
HOME_OCCUPANTS = 2
HOME_METER_PRICES = {"water": 4.2, "gas": 1.13}
HOME_GARDEN = "sensor.demo_garden_water"
# (key, name, kind, W while the home sleeps)
HOME_CONSUMERS = (
    ("heat_pump", "Heat pump", "heat_pump", 0),
    ("water_heater", "Water heater", "water_heater", 0),
    ("cooking", "Cooking", "other", 0),
    ("fridge", "Fridge and freezer", "other", 16),
    ("tv", "TV and set-top box", "other", 9),
    ("internet", "Internet box", "other", 24),
    ("office", "Office", "other", 19),
)
# The TV's set-top box stopped sleeping at night on that day of the month before now (the standby goes up).
TV_AWAKE_DAYS = 8
TV_AWAKE_W = 31
HOME_REST_W = 28


def home_installation() -> Installation:
    """The demo home without solar as the Settings tab lists it: a Linky, Tempo, EcoWatt, water and gas meters."""
    inst = Installation()
    inst.roles = {
        "grid_power": METER,
        "grid_import_energy": "sensor.demo_zlinky_summation_delivered",
        "tariff_color": "sensor.demo_rte_tempo_couleur_actuelle",
        "tariff_color_next": "sensor.demo_rte_tempo_prochaine_couleur",
        "ecowatt": "sensor.demo_ecowatt_day_0",
        "water_meter": "sensor.demo_water_meter",
        "gas_meter": "sensor.demo_gas_meter",
    }
    inst.more_meters = {"water": [HOME_GARDEN]}
    inst.meter_names = {"sensor.demo_water_meter": "House", HOME_GARDEN: "Garden"}
    inst.tariff = {"contract": "tempo", "kva": HOME_KVA}
    inst.consumers = [
        ConsumerSource(key, name, "energy", power=f"sensor.demo_{key}_power", kind=kind)
        for key, name, kind, _w in HOME_CONSUMERS
    ]

    def source(key: str, name: str, role: str, capability: str, entity: str) -> SourceInfo:
        return SourceInfo(key, name, key, "beta", "", role, {capability: "provided"}, [entity])

    inst.sources = [
        source("zha_zlinky", "ZLinky (ZHA)", "meter", "tempo", METER),
        source("rtetempo", "RTE Tempo", "tariff", "tariff", inst.roles["tariff_color"]),
        source("ecowatt", "EcoWatt", "tariff", "ecowatt", inst.roles["ecowatt"]),
    ]
    return inst


def _peak(h: float, at: float, width: float) -> float:
    return math.exp(-(((h - at) / width) ** 2))


def outdoor(day: date) -> float:
    """The demo's mean outdoor temperature of a day: the season, and the weather of the week."""
    season = 12.5 - 7.5 * math.cos(2 * math.pi * (day.timetuple().tm_yday - 20) / 365)
    return round(season + 3 * math.sin(day.toordinal() / 4) + _rng(day, 15).uniform(-1, 1), 1)


def wind_and_sun(day: date) -> tuple[float, float]:
    """The demo's strongest wind of a day (km/h) and its share of sun."""
    return round(8 + 45 * _rng(day, 17).random() ** 2), round(_rng(day, 18).random(), 2)


def forecast(today: date) -> dict[date, Weather]:
    """The weather entity's daily forecast in the demo, today included."""
    days = (today + timedelta(days=n) for n in range(8))
    return {day: Weather(outdoor(day), *wind_and_sun(day)) for day in days}


class DemoHome:
    """The simulated home without solar, a function of the time but for its water and gas indexes."""

    def __init__(self, now: datetime) -> None:
        self.awake = (now - timedelta(days=TV_AWAKE_DAYS)).date()
        self.drifted = (now - timedelta(days=14)).date()
        self.water = 880.0
        self.garden = 214.0
        self.gas = 12210.0

    def powers(self, local: datetime) -> dict[str, float]:
        """Each measured consumer, in kW."""
        day = local.date()
        h = local.hour + local.minute / 60
        mild = _rng(day, 11).uniform(0.9, 1.1)
        cold = min(max(15.5 - outdoor(day), 0.0) / 10.5, 1.2)
        out = {key: w / 1000 for key, _n, _k, w in HOME_CONSUMERS}
        # Heating in cycles of 40 minutes, longer mornings and evenings.
        share = 0.62 if 6 <= h < 9 or 17 <= h < 22 else 0.3
        if (local.hour * 60 + local.minute) % 40 < 40 * share * min(1.0, cold + 0.25) and cold > 0:
            out["heat_pump"] = 1.15 * cold * mild
        if 0.5 <= h < 2.25:
            out["water_heater"] = 2.2 * _rng(day, 12).uniform(0.9, 1.1)
        out["cooking"] = 1.4 * _peak(h, 12.4, 0.3) + 1.7 * _peak(h, 19.3, 0.4) if h > 6 else 0.0
        out["fridge"] += 0.075 if local.minute % 30 < 12 else 0.0
        tv = TV_AWAKE_W if day >= self.awake else 9
        out["tv"] = tv / 1000 + (0.12 if 18.5 <= h < 23 else 0.0)
        out["office"] += 0.11 if 9 <= h < 17.5 and day.weekday() < 5 else 0.0
        return out

    def step(self, local: datetime, seconds: float) -> Reading:
        day = local.date()
        h = local.hour + local.minute / 60
        powers = self.powers(local)
        rest = HOME_REST_W / 1000
        if h >= 6:
            rest += 0.09 + 0.55 * _peak(h, 7.5, 0.5) + 0.3 * _peak(h, 13.2, 0.7) + 0.45 * _peak(h, 20.3, 1.1)
        load = sum(powers.values()) + rest + 0.002 * math.sin(local.minute / 4 + day.toordinal())
        hours = seconds / 3600
        use = _peak(h, 7.3, 0.8) + 0.4 * _peak(h, 12.5, 0.8) + _peak(h, 19.6, 1.3)
        self.water += 0.055 * use * hours * _rng(day, 13).uniform(0.7, 1.5)
        dry = _rng(day, 16).random() < 0.4 and 4 <= day.month <= 9
        self.garden += 0.16 * _peak(h, 21, 0.5) * hours if dry else 0.0
        # The hot water, and the boiler that helps the heat pump: more when it is cold, and more since a fortnight.
        cold = max(18.0 - outdoor(day), 0.0) * (1.2 if day >= self.drifted else 1.0)
        wind, sun = wind_and_sun(day)
        # As much as before on the usual day: the wind takes some heat, the sun brings some.
        cold = max(cold + (0.06 * (wind - 23) - 3 * (sun - 0.5) if cold else 0.0), 0.0)
        self.gas += (0.12 * use + 0.0042 * cold * _rng(day, 14).uniform(0.85, 1.15)) * hours
        colors = {day.isoformat(): tempo_color(day)}
        tomorrow = day + timedelta(days=1)
        tense = tempo_color(day) in ("white", "red")
        levels = [2 if tense and 18 <= hour < 20 else 1 for hour in range(24)]
        return Reading(
            t=local.timestamp(),
            load_kw=round(load, 4),
            grid_kw=round(load, 4),
            consumers={key: ConsumerReading(round(kw, 4)) for key, kw in powers.items()},
            import_price=tempo_price(local),
            day_color=colors[day.isoformat()] if local.hour >= 6 else None,
            next_color=(tomorrow.isoformat(), tempo_color(tomorrow)) if local.hour >= 11 else None,
            ecowatt={
                day.isoformat(): {"level": max(levels), "hours": levels},
                **{(day + timedelta(days=n)).isoformat(): {"level": 1, "hours": [1] * 24} for n in (1, 2, 3)},
            },
            meters={
                "electricity": (round(self._index(local), 1), "kWh"),
                "water": (round(self.water, 3), "m³"),
                "gas": (round(self.gas, 2), "m³"),
            },
            more_meters={("water", HOME_GARDEN): round(self.garden, 3)},
            outdoor_c=outdoor(day),
            wind_kmh=wind,
            sun=sun,
            grid_unit="VA",
        )

    @staticmethod
    def _index(local: datetime) -> float:
        """The Linky's index: a home at 15 kWh a day since it was installed."""
        return 39000 + (local.timestamp() - datetime(2024, 9, 1, tzinfo=local.tzinfo).timestamp()) / 86400 * 12


def backfill_home(history: History, now: datetime, days: int = 420) -> DemoHome:
    """Fill the history of the home without solar up to ``now``: 10-minute steps, 1 minute for the last two days."""
    home = DemoHome(now)
    t = (now - timedelta(days=days)).replace(hour=0, minute=0, second=0, microsecond=0)
    recent = (now - timedelta(days=2)).replace(hour=0, minute=0, second=0, microsecond=0)
    while t <= now:
        step = timedelta(minutes=1) if t >= recent else timedelta(minutes=10)
        history.add(home.step(t, step.total_seconds()), t)
        t += step
    history.buckets = [b for b in history.buckets if b["t"] >= recent.timestamp()]
    return home
