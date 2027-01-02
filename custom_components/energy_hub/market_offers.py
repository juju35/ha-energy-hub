"""The contracts of EDF Offres de marché (Melvilh/ha-edf-offres-marche): Zen Online, Zen Fixe, Vert Électrique…

The integration reads EDF's price lists and gives one sensor per price of the contract it was set up with, and its
subscription by the month. They are read as an offer of the comparator, and as the home's contract when there is a
single one and nothing else tells it. Its sensors are told by their unique id, their names follow the
language.
"""

from __future__ import annotations

import math
import re
from dataclasses import dataclass, field
from typing import Any

from homeassistant.core import HomeAssistant, State
from homeassistant.helpers import entity_registry as er
from homeassistant.util import slugify

from .analytics.planning import unit_factor

PLATFORM = "edf_tarifs_offres_marche"
NAME = "EDF Offres de marché"
URL = "https://github.com/Melvilh/ha-edf-offres-marche"
SUBSCRIPTION = "abonnement"
# Each tariff option it knows → the kind of the offer and its prices, by sensor. The options with a day of one's choice
# (Zen Week-End Plus) and the seasons of Zen Estival have no kind here: no price is made up for them.
OPTIONS: dict[str, tuple[str, dict[str, str]]] = {
    "base": ("base", {"prix_kwh": "base"}),
    "hc_hp": ("hphc", {"prix_kwh_hp": "hp", "prix_kwh_hc": "hc"}),
    "week_end": ("weekend", {"prix_kwh_semaine": "week", "prix_kwh_weekend": "weekend"}),
    "hc_week_end": (
        "weekend_hphc",
        {
            "prix_kwh_hp_semaine": "hp",
            "prix_kwh_hc_semaine": "hc",
            "prix_kwh_hp_weekend": "weekend_hp",
            "prix_kwh_hc_weekend": "weekend",
        },
    ),
    "flex": (
        "flex",
        {
            "prix_kwh_hp_eco": "eco_hp",
            "prix_kwh_hc_eco": "eco_hc",
            "prix_kwh_hp_sobriete": "sobriety_hp",
            "prix_kwh_hc_sobriete": "sobriety_hc",
        },
    ),
}
# The offers of the embedded grid: the same key, so that they are listed once, at the prices read.
EMBEDDED = {
    ("ZEN_WEEK_END", "week_end"): "zen_weekend",
    ("ZEN_WEEK_END", "hc_week_end"): "zen_weekend_hc",
    ("ZEN_WEEK_END", "flex"): "zen_flex",
}


@dataclass(slots=True)
class MarketOffer:
    """A contract set up in the integration, and the sensors that hold its prices."""

    key: str
    name: str
    kind: str
    kva: int
    subscription: str | None
    prices: dict[str, str] = field(default_factory=dict)

    @property
    def entities(self) -> list[str]:
        return [*([self.subscription] if self.subscription else []), *self.prices.values()]


def find(hass: HomeAssistant, entries: list[er.RegistryEntry]) -> list[MarketOffer]:
    """The contracts whose every price has its sensor, one per entry of the integration."""
    by_entry: dict[str, dict[str, str]] = {}
    for entity in entries:
        if entity.config_entry_id and entity.domain == "sensor":
            key = str(entity.unique_id).removeprefix(f"{entity.config_entry_id}_")
            by_entry.setdefault(entity.config_entry_id, {})[key] = entity.entity_id
    found = []
    for entry_id, sensors in sorted(by_entry.items()):
        entry = hass.config_entries.async_get_entry(entry_id)
        if entry is None or (option := OPTIONS.get(entry.data.get("option_tarifaire", ""))) is None:
            continue
        kind, prices = option
        kva = entry.data.get("puissance")
        if not isinstance(kva, int) or any(sensor not in sensors for sensor in prices):
            continue
        offer = str(entry.data.get("offre", ""))
        key = EMBEDDED.get((offer, entry.data["option_tarifaire"])) or f"edf_{slugify(f'{offer} {kind}')}"
        # "Zen Online 6 kVA (Base)": the power is shown apart.
        name = re.sub(r"\s+\d+\s*kVA\b", "", entry.title).strip() or NAME
        found.append(
            MarketOffer(
                key, name, kind, kva, sensors.get(SUBSCRIPTION), {role: sensors[s] for s, role in prices.items()}
            )
        )
    return found


def _number(state: State | None) -> float | None:
    """A price or a subscription, above zero; None while the sensor does not answer."""
    try:
        value = float(state.state) if state else 0.0
    except ValueError:
        return None
    return value if math.isfinite(value) and value > 0 else None


def _price(state: State | None) -> float | None:
    if state is None or (value := _number(state)) is None:
        return None
    return round(value * unit_factor(state.attributes.get("unit_of_measurement")), 6)


def read(hass: HomeAssistant, found: list[MarketOffer]) -> dict[str, dict[str, Any]]:
    """The offers whose prices all answer, as the ``offers:`` of the YAML would give them."""
    out = {}
    for offer in found:
        prices = {role: _price(hass.states.get(entity)) for role, entity in offer.prices.items()}
        if any(price is None for price in prices.values()):
            continue
        spec: dict[str, Any] = {"name": offer.name, "kind": offer.kind, "prices": prices}
        if offer.subscription and (monthly := _number(hass.states.get(offer.subscription))) is not None:
            spec["subscription"] = round(monthly * 12, 2)
        out[offer.key] = spec
    return out
