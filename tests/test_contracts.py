"""The electricity contracts against their instalments: configuration, month, contract year and what is not known."""

from __future__ import annotations

from datetime import UTC, date, datetime, timedelta
from itertools import pairwise

import pytest
import voluptuous as vol
from homeassistant.setup import async_setup_component
from pytest_homeassistant_custom_component.common import MockConfigEntry

from custom_components.energy_hub import billing, contracts, home_view, settings_yaml
from custom_components.energy_hub.config import parse
from custom_components.energy_hub.const import DOMAIN
from custom_components.energy_hub.engine import build_snapshot
from custom_components.energy_hub.history import RECORDER_SOURCE, History
from custom_components.energy_hub.sources import ConsumerSource, Installation

NOW = datetime(2026, 12, 31, 12, 0, tzinfo=UTC)
CONTRACTS = {
    "home": {"subscription": 120, "instalment": 50},
    "after_home": {"instalment": 90},
    "export": {"instalment": 25},
}
YAML = {"tariff": {"import": 0.3, "export": 0.08}, "contracts": CONTRACTS}


def _installation() -> Installation:
    inst = Installation()
    inst.consumers = [
        ConsumerSource("heat_pump", "Heat pump", "yaml", power="sensor.hp", import_price=0.2, solar_after_home=True),
        ConsumerSource("oven", "Oven", "yaml", power="sensor.oven"),
    ]
    return inst


def _history(first: date, last: date = date(2026, 12, 31)) -> History:
    """Each day 16 kWh drawn: 10 by the heat pump at 0.20, 2 by the oven and 4 by the rest at 0.30; 5 sold."""
    history = History()
    day = first
    while day <= last:
        history.day(day).update(
            {
                "import": 16.0,
                "import_eur": 10 * 0.2 + 6 * 0.3,
                "export": 5.0,
                "load": 18.0,
                "seconds": 86400.0,
                "consumers": {"heat_pump": [12.0, 2.0, 2.0], "oven": [2.0, 0.0, 0.6]},
            }
        )
        day += timedelta(days=1)
    return history


def _items(history: History, yaml: dict = YAML, now: datetime = NOW, inst: Installation | None = None) -> dict:
    snap = build_snapshot(history, inst or _installation(), parse(yaml), None, now)
    return {item["kind"]: item for item in snap["contracts"]["items"]} | {"all": snap["contracts"]}


def test_each_contract_against_its_instalments_over_the_year() -> None:
    items = _items(_history(date(2026, 1, 1)))
    assert list(items) == ["home", "after_home", "export", "all"]
    home, after, export = items["home"], items["after_home"], items["export"]
    # 6 kWh a day at 0.30, and 10 a month of subscription
    assert home["year"]["kwh"] == pytest.approx(365 * 6)
    assert home["year"]["eur"] == pytest.approx(365 * 1.8 + 120)
    assert (home["year"]["paid"], home["year"]["missing"]) == (600, 0)
    assert home["year"]["balance"] == pytest.approx(600 - 777)
    # What the solar gave is not bought
    assert after["year"]["kwh"] == pytest.approx(3650)
    assert after["year"]["balance"] == pytest.approx(1080 - 730)
    # More was paid than sold: the difference goes back
    assert export["year"]["eur"] == pytest.approx(365 * 0.4)
    assert export["year"]["balance"] == pytest.approx(146 - 300)
    assert items["all"]["balance"] == pytest.approx(-177 + 350 - 154)
    # The last day of the year: nothing left to forecast
    assert items["all"]["expected"] == items["all"]["balance"]
    assert [m for m, _ in home["months"]][::11] == ["2026-01-01", "2026-12-01"]
    assert home["months"][1][1] == pytest.approx(28 * 1.8 + 10)


def test_the_month_and_where_its_money_goes() -> None:
    now = datetime(2026, 12, 10, 23, 59, tzinfo=UTC)
    items = _items(_history(date(2026, 11, 1), now.date()), now=now)
    month = items["home"]["month"]
    assert month["eur"] == pytest.approx(10 * 1.8 + 10), "the whole subscription, as on the bill"
    assert month["expected"] == pytest.approx(31 * 1.8 + 10)
    uses = {u["key"]: u["eur"] for u in month["uses"]}
    assert uses == {"rest": pytest.approx(12), "subscription": 10, "oven": pytest.approx(6)}
    assert month["uses"][-1]["key"] == "rest"
    assert [u["name"] for u in items["after_home"]["month"]["uses"]] == ["Heat pump"]


def test_an_unknown_day_counts_on_neither_side() -> None:
    history = _history(date(2026, 7, 1))
    # Rebuilt from the grid's meter: which contract its kWh are of is not known, what is sold is
    record = history.day(date(2026, 6, 30))
    record.update({"import": 16.0, "import_eur": 3.8, "export": 5.0, "source": RECORDER_SOURCE})
    items = _items(history)
    home = items["home"]["year"]
    assert home["missing"] == 181
    assert home["paid"] == 300
    assert home["eur"] == pytest.approx(184 * 1.8 + 60)
    assert items["home"]["months"][5][1] is None
    assert items["export"]["year"]["missing"] == 180
    # With a single contract, everything drawn is the home's
    alone = _items(history, inst=Installation())
    assert alone["home"]["year"]["missing"] == 180


def test_nothing_known_is_not_a_balance_of_zero() -> None:
    history = History()
    history.day(NOW.date()).update({"import": 4.0, "import_eur": 1.2, "source": RECORDER_SOURCE})
    year = _items(history)["after_home"]["year"]
    assert (year["balance"], year["expected"], year["missing"]) == (None, None, 365)


def test_the_same_month_as_the_meters() -> None:
    """The sensors of the grid and of the heat pump disagree on some days: the month is held at zero, not each day."""
    history = _history(date(2026, 12, 1))
    for day in range(1, 11):
        history.day(date(2026, 12, day)).update({"import": 8.0, "import_eur": 1.6})
    inst = _installation()
    inst.roles = {"grid_power": "sensor.grid"}
    snap = build_snapshot(history, inst, parse({**YAML, "view": "home"}), None, NOW)
    meters = next(m for m in snap["home"]["meters"] if m["kind"] == "electricity")
    parts = {part["key"]: part["month"] for part in meters["parts"]}
    months = {item["kind"]: item["month"]["kwh"] for item in snap["contracts"]["items"]}
    assert months["home"] == pytest.approx(21 * 6 - 10 * 2)
    assert (parts["home"], parts["after"]) == (months["home"], months["after_home"])


def test_the_end_of_the_year_follows_the_year_before() -> None:
    now = datetime(2026, 6, 30, 23, 59, tzinfo=UTC)
    known = _items(_history(date(2025, 6, 1), now.date()), now=now)["home"]["year"]
    assert known["balance"] == pytest.approx(300 - 181 * 1.8 - 60)
    assert known["expected"] == pytest.approx(600 - 365 * 1.8 - 120)
    # Without them, no guess: a winter does not tell a summer
    young = _items(_history(date(2026, 1, 1), now.date()), now=now)
    assert young["home"]["year"]["expected"] is None
    assert young["all"]["expected"] is None
    assert young["all"]["balance"] is not None


@pytest.mark.parametrize(
    ("today", "start", "first", "last"),
    [
        (date(2026, 12, 31), (1, 1), date(2026, 1, 1), date(2027, 1, 1)),
        (date(2026, 3, 14), (3, 15), date(2025, 3, 15), date(2026, 3, 15)),
        (date(2026, 3, 15), (3, 15), date(2026, 3, 15), date(2027, 3, 15)),
        (date(2024, 2, 29), (2, 28), date(2024, 2, 28), date(2025, 2, 28)),
    ],
)
def test_the_contract_year(today: date, start: tuple[int, int], first: date, last: date) -> None:
    year = billing.months_of_year(today, *start)
    assert (len(year), year[0][0], year[-1][1]) == (12, first, last)
    assert all(a[1] == b[0] for a, b in pairwise(year))


def test_a_leap_day_has_a_year_before() -> None:
    now = datetime(2027, 6, 30, tzinfo=UTC)
    yaml = {**YAML, "contracts": {**CONTRACTS, "year_start": "03-01"}}
    items = _items(_history(date(2026, 3, 1), now.date()), yaml, now)
    assert items["home"]["year"]["last"] == "2028-02-29"
    assert items["home"]["year"]["expected"] is not None


def test_a_contract_with_a_year_of_its_own() -> None:
    given = {**CONTRACTS, "export": {"instalment": 25, "year_start": "10-15"}}
    items = _items(_history(date(2026, 1, 1)), {**YAML, "contracts": given})
    home, export = items["home"], items["export"]
    assert (home["year"]["first"], home["year"]["last"]) == ("2026-01-01", "2026-12-31")
    assert (export["year"]["first"], export["year"]["last"]) == ("2026-10-15", "2027-10-14")
    assert (export["month"]["first"], export["month"]["last"]) == ("2026-12-15", "2027-01-14")
    assert export["year"]["eur"] == pytest.approx(78 * 0.4)
    assert export["year"]["paid"] == pytest.approx(25 * (2 + 17 / 31), abs=0.01)
    # Settled on different days: no total
    assert (items["all"]["balance"], items["all"]["expected"]) == (None, None)
    import yaml

    cfg = parse({"contracts": given})
    assert parse(yaml.safe_load(settings_yaml(cfg, Installation()))["energy_hub"]).power_contracts == given


def test_no_price_no_contract_none_described() -> None:
    history = _history(date(2026, 12, 1))
    build = lambda yaml: build_snapshot(history, _installation(), parse(yaml), None, NOW)["contracts"]  # noqa: E731
    assert build({"tariff": {"import": 0.3}}) is None
    # Without a price, only what is sold is known
    assert [i["kind"] for i in build({"contracts": CONTRACTS})["items"]] == ["export"]
    free = build({**YAML, "contracts": {"home": {"subscription": 120}}})
    assert (free["items"][0]["year"]["balance"], free["balance"]) == (None, None)


def test_the_subscriptions_reach_the_budget() -> None:
    cfg = parse(
        {**YAML, "contracts": {**CONTRACTS, "after_home": {"subscription": 96}, "export": {"subscription": 24}}}
    )
    assert home_view.subscriptions(cfg, None) == pytest.approx(18), "what is sold is not a cost"
    snap = build_snapshot(_history(date(2026, 12, 1)), _installation(), cfg, None, NOW)
    assert snap["outlook"]["month_cost"] == pytest.approx(31 * 3.8 + 18)
    assert snap["months"]["rows"][-1]["electricity"][1] == pytest.approx(31 * 3.8 + 18)
    assert home_view.subscriptions(parse({}), None) is None


def test_yaml_and_settings(caplog) -> None:
    saved = {
        "household": {"contracts": {"year_start": "10-01", "home": {"instalment": 40}, "separate": {"instalment": 9}}}
    }
    cfg = parse({"contracts": {"home": {"instalment": 50}}, "billing_start_day": 5}, saved)
    assert cfg.power_contracts == {"home": {"instalment": 50}, "separate": {"instalment": 9}}
    assert cfg.contract_year_start == (10, 1)
    assert "contracts.home" in cfg.locked and "contracts.separate" not in cfg.locked
    assert "separate has no consumer" in caplog.text
    assert parse({"billing_start_day": 5}).contract_year_start == (1, 5)
    import yaml

    again = parse(yaml.safe_load(settings_yaml(cfg, Installation()))["energy_hub"])
    assert (again.power_contracts, again.contract_year_start) == (cfg.power_contracts, (10, 1))
    for wrong in (
        {"year_start": "13-01"},
        {"year_start": "01-29"},
        {"year_start": 101},
        {"home": {}},
        {"home": {"year_start": "04-01"}},
        {"home": {"instalment": 1, "year_start": "02-30"}},
        {"home": {"instalment": -1}},
        {"home": {"instalment": float("nan")}},
        {"garage": {"instalment": 1}},
    ):
        with pytest.raises(vol.Invalid):
            parse({"contracts": wrong})


def test_the_contracts_a_home_can_have() -> None:
    assert contracts.kinds_of(Installation(), parse({})) == ["home"]
    assert contracts.kinds_of(Installation(roles={"pv_power": "sensor.pv"}), parse({})) == ["home", "export"]
    assert contracts.kinds_of(_installation(), parse({"contracts": {"separate": {"instalment": 1}}})) == [
        "home",
        "after_home",
        "separate",
    ]


async def test_saved_from_the_panel(hass, hass_ws_client, hass_admin_user) -> None:
    entry = MockConfigEntry(domain=DOMAIN)
    entry.add_to_hass(hass)
    hass.states.async_set("sensor.grid", "500", {"unit_of_measurement": "W"})
    yaml = {"entities": {"grid_power": "sensor.grid"}, "contracts": {"export": {"instalment": 25}}}
    assert await async_setup_component(hass, DOMAIN, {DOMAIN: yaml})
    await hass.async_block_till_done()
    client = await hass_ws_client(hass)

    async def ask(kind: str, **what):
        await client.send_json_auto_id({"type": f"energy_hub/{kind}", **what})
        answer = await client.receive_json()
        await hass.async_block_till_done()
        return answer

    chosen = {"home": {"subscription": 120, "instalment": 50}, "year_start": "10-01"}
    assert (await ask("set_household", contracts=chosen))["success"]
    assert entry.runtime_data.cfg.contract_year_start == (10, 1)
    settings = (await ask("settings"))["result"]
    assert settings["power_contracts"] == {"home": chosen["home"], "export": {"instalment": 25}}
    assert settings["contract_year_start"] == [10, 1]
    assert settings["contract_kinds"] == ["home", "export"]
    assert (await ask("set_household", contracts={"export": {"instalment": 1}}))["error"]["code"] == "yaml"
    assert (await ask("set_household", contracts={}))["success"]
    assert "household" not in entry.options
    # The amounts are the administrators', and only they change them
    hass_admin_user.groups = []
    hass_admin_user.mock_policy({"entities": True})
    assert "power_contracts" not in (await ask("settings"))["result"]
    assert (await ask("set_household", contracts=chosen))["error"]["code"] == "unauthorized"
