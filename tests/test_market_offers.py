"""The contracts of EDF Offres de marché: Zen Online, Vert Électrique… (#208)."""

from __future__ import annotations

from datetime import date, datetime

import pytest
from homeassistant.core import HomeAssistant
from homeassistant.helpers import entity_registry as er
from homeassistant.setup import async_setup_component
from pytest_homeassistant_custom_component.common import MockConfigEntry

from custom_components.energy_hub import market_offers, views
from custom_components.energy_hub.analytics import tariffs
from custom_components.energy_hub.config import parse
from custom_components.energy_hub.const import DOMAIN
from custom_components.energy_hub.history import History
from custom_components.energy_hub.sources import discover

ONLINE = {"offre": "ZEN_ONLINE", "option_tarifaire": "hc_hp", "puissance": 9}
ONLINE_PRICES = {"abonnement": "19.88", "prix_kwh_hp": "0.2001", "prix_kwh_hc": "0.1512"}


def contract(hass: HomeAssistant, data: dict, prices: dict[str, str], title: str = "Zen Online 9 kVA (HC/HP)") -> str:
    """A contract set up in the integration, with its sensors named in whatever language."""
    entry = MockConfigEntry(domain=market_offers.PLATFORM, data=data, title=title)
    entry.add_to_hass(hass)
    for key, value in {**prices, "abonnement_jour": "0.65", "abonnement_prix_energie": "653"}.items():
        entity = er.async_get(hass).async_get_or_create(
            "sensor", market_offers.PLATFORM, f"{entry.entry_id}_{key}", config_entry=entry
        )
        hass.states.async_set(entity.entity_id, value, {"unit_of_measurement": "EUR/kWh"})
    return entry.entry_id


def found(hass: HomeAssistant, prefs: dict | None = None, **tariff):
    cfg = parse({"tariff": tariff} if tariff else {})
    inst = discover(hass, cfg, prefs, [])
    inst.offers = market_offers.read(hass, inst.market_offers)
    return cfg, inst


async def test_the_single_contract_is_the_homes(hass: HomeAssistant) -> None:
    contract(hass, ONLINE, ONLINE_PRICES)
    cfg, inst = found(hass, offpeak="23:00-07:00")
    c = views.contract(cfg, inst)
    assert (c["contract"], c["kva"], c["contract_source"]) == ("edf_zen_online_hphc", 9, "market_offers")
    assert not c["kva_assumed"]
    offer = views.contract_offer(cfg, inst)
    assert (offer.name, offer.subscription) == ("Zen Online (HC/HP)", 238.56)
    assert offer.slot_price(date(2027, 1, 4), 12 * 60) == 0.2001
    assert offer.slot_price(date(2027, 1, 4), 2 * 60) == 0.1512
    # Compared with EDF's other offers at that power
    assert {"base", "tempo", "edf_zen_online_hphc"} <= {o.key for o in views.offer_list(cfg, inst)}
    assert views.comparator(History(), cfg, inst, date(2027, 1, 4))["name"] == "Zen Online (HC/HP)"
    assert next(s for s in inst.sources if s.key == "edf_offres_marche").role == "tariff"


async def test_what_is_told_otherwise_comes_first(hass: HomeAssistant) -> None:
    contract(hass, ONLINE, ONLINE_PRICES)
    cfg, inst = found(hass, contract="base", kva=9)
    assert views.contract(cfg, inst)["contract_source"] == "yaml"
    assert "edf_zen_online_hphc" in {o.key for o in views.offer_list(cfg, inst)}
    # A power of the YAML does not take the prices of another one
    cfg, inst = found(hass, kva=6)
    assert views.contract(cfg, inst)["kva"] == 9


async def test_several_contracts_are_only_compared(hass: HomeAssistant) -> None:
    contract(hass, ONLINE, ONLINE_PRICES)
    contract(
        hass,
        {"offre": "VERT_ELECTRIQUE", "option_tarifaire": "base", "puissance": 6},
        {"abonnement": "15.86", "prix_kwh": "0.2101"},
        "Vert Électrique 6 kVA (Base)",
    )
    cfg, inst = found(hass)
    assert views.contract(cfg, inst)["contract"] is None
    listed = {o.key for o in views.offer_list(cfg, inst)}
    assert "edf_vert_electrique_base" in listed
    assert "edf_zen_online_hphc" not in listed, "not at the subscribed power"


async def test_an_offer_of_the_grid_is_listed_once(hass: HomeAssistant) -> None:
    prices = {"abonnement": "15.86", "prix_kwh_semaine": "0.2290", "prix_kwh_weekend": "0.1720"}
    contract(hass, {"offre": "ZEN_WEEK_END", "option_tarifaire": "week_end", "puissance": 6}, prices, "Zen Week-End")
    cfg, inst = found(hass)
    offer = views.contract_offer(cfg, inst)
    assert offer.key == "zen_weekend" and offer.prices == {"week": 0.2290, "weekend": 0.1720}
    assert [o.kind for o in views.offer_list(cfg, inst)].count("weekend") == 1


async def test_a_peak_price_at_the_weekend(hass: HomeAssistant) -> None:
    prices = {"prix_kwh_hp_semaine": "0.24", "prix_kwh_hc_semaine": "0.18", "prix_kwh_hp_weekend": "0.19"}
    data = {"offre": "VERT_ELECTRIQUE_WEEK_END", "option_tarifaire": "hc_week_end", "puissance": 6}
    contract(hass, data, {**prices, "prix_kwh_hc_weekend": "0.17"})
    offer = views.contract_offer(*found(hass))
    saturday, monday = date(2027, 1, 9), date(2027, 1, 11)
    assert [offer.slot_price(d, m * 60) for d in (saturday, monday) for m in (12, 2)] == [0.19, 0.17, 0.24, 0.18]
    assert offer.subscription is None, "its sensor is missing: unknown, never zero"
    # The embedded offer has a single week-end price
    zen = next(o for o in tariffs.offers(6) if o.key == "zen_weekend_hc")
    assert zen.slot_price(saturday, 12 * 60) == zen.slot_price(saturday, 2 * 60)


@pytest.mark.parametrize("option", ["we_jour", "super_creuses", "something_new"])
async def test_an_option_without_a_kind_is_left_out(hass: HomeAssistant, option: str) -> None:
    contract(hass, {**ONLINE, "option_tarifaire": option}, {"prix_kwh_semaine": "0.2"})
    _, inst = found(hass)
    assert not inst.market_offers and not inst.tariff


@pytest.mark.parametrize("value", ["unavailable", "unknown", "nan", "0"])
async def test_a_price_that_does_not_answer(hass: HomeAssistant, value: str) -> None:
    contract(hass, ONLINE, {**ONLINE_PRICES, "prix_kwh_hc": value})
    _, inst = found(hass)
    assert inst.offers == {}


async def test_the_made_up_meter_of_the_subscription_is_no_grid_meter(hass: HomeAssistant) -> None:
    entry_id = contract(hass, ONLINE, {**ONLINE_PRICES, "abonnement_compteur": "0.12"})
    meter = er.async_get(hass).async_get_entity_id("sensor", market_offers.PLATFORM, f"{entry_id}_abonnement_compteur")
    prefs = {
        "energy_sources": [
            {"type": "grid", "flow_from": [{"stat_energy_from": meter}, {"stat_energy_from": "sensor.linky"}]}
        ]
    }
    _, inst = found(hass, prefs)
    assert inst.roles["grid_import_energy"] == "sensor.linky"
    assert "grid_import_energy" not in inst.alternatives


async def test_the_price_now_and_the_last_prices_known(hass: HomeAssistant) -> None:
    contract(hass, ONLINE, ONLINE_PRICES)
    hass.states.async_set("sensor.pv", "2000", {"unit_of_measurement": "W"})
    entry = MockConfigEntry(domain=DOMAIN, unique_id=DOMAIN, options={"demo": False, "show_panel": False})
    entry.add_to_hass(hass)
    config = {"planes": [{"kwp": 6}], "entities": {"pv_power": "sensor.pv"}}
    assert await async_setup_component(hass, DOMAIN, {DOMAIN: config})
    await hass.async_block_till_done()
    coordinator = entry.runtime_data
    noon = datetime(2027, 1, 4, 12, 0)
    assert coordinator._price(noon, None) == 0.2001
    # Its sensors stop answering, then the installation is read again
    for state in hass.states.async_all("sensor"):
        if state.state in ONLINE_PRICES.values():
            hass.states.async_set(state.entity_id, "unavailable")
    await coordinator._async_discover()
    assert coordinator._price(noon, None) == 0.2001
    # Never known: no price rather than the flat one
    coordinator.installation.offers = {}
    assert coordinator._price(noon, None) is None
