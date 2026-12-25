"""The heating with the weather, the week ahead, two winters compared and the tank, against series whose answer is
known; then in Home Assistant, with a weather entity that forecasts and a gauge."""

import random
from datetime import date, timedelta

import pytest
from homeassistant.core import HomeAssistant, SupportsResponse
from homeassistant.setup import async_setup_component
from pytest_homeassistant_custom_component.common import MockConfigEntry

from custom_components.energy_hub import heating as heating_view
from custom_components.energy_hub.analytics.heating import (
    Model,
    Weather,
    fit,
    runs_out,
    season,
    tank_model,
    tank_used,
)
from custom_components.energy_hub.config import parse
from custom_components.energy_hub.const import DOMAIN
from custom_components.energy_hub.history import History
from custom_components.energy_hub.sources import ConsumerSource, Installation
from custom_components.energy_hub.weather_ahead import async_forecast, read_forecast

TODAY = date(2026, 12, 18)


def weathers(count: int = 200, seed: int = 4) -> list[Weather]:
    rng = random.Random(seed)
    return [Weather(rng.uniform(-2, 17), rng.uniform(5, 50), rng.random()) for _ in range(count)]


def test_the_wind_and_the_sun_are_told_from_the_cold() -> None:
    rng = random.Random(1)
    days = []
    for w in weathers():
        kwh = 6 + 1.4 * (18 - w.temp) + 0.08 * (w.wind - 27.5) - 3 * (w.sun - 0.5) + rng.gauss(0, 0.5)
        days.append((kwh, w))
    model = fit(days)
    assert model.slope == pytest.approx(1.4, abs=0.03)
    assert model.wind == pytest.approx(0.08, abs=0.01)
    assert model.sun == pytest.approx(-3, abs=0.4)
    assert model.expected(Weather(25, 50, 0)) == pytest.approx(6, abs=0.5), "no wind to pay for without heating"
    assert model.expected(Weather(8)) == pytest.approx(20, abs=0.5), "an unknown wind is a usual one"


def test_what_the_days_do_not_show_is_not_claimed() -> None:
    rng = random.Random(2)
    model = fit([(6 + 1.4 * (18 - w.temp) + rng.gauss(0, 1), w) for w in weathers()])
    assert (model.wind, model.sun) == (0, 0)
    assert fit([(rng.uniform(5, 30), w) for w in weathers()]) is None
    assert fit([(10.0, w) for w in weathers(20)]) is None
    # Without the wind and the sun, the cold alone
    assert fit([(1.4 * (18 - w.temp), Weather(w.temp)) for w in weathers()]).slope == pytest.approx(1.4)


def test_two_winters_at_the_same_weather() -> None:
    model = Model(0, 1)
    days = [date(2026, 10, 1) + timedelta(days=n) for n in range(60)]
    before = {d.replace(year=2025): (10.0, Weather(8)) for d in days}
    # A tenth milder, and a tenth less than the weather explains.
    now = {d: (9.0 * 0.9, Weather(9)) for d in days}
    found = season(model, now, before, 14)
    assert found.used == pytest.approx(-0.19)
    assert found.weather == pytest.approx(-0.1)
    assert found.same_weather == pytest.approx(-0.1)
    assert season(model, dict(list(now.items())[:10]), before, 14) is None
    assert season(model, {date(2028, 2, 29): (1.0, Weather(8))}, before, 1) is None


def tank_levels(days: int, delivery: int | None = None, step: float = 20) -> tuple[dict, dict, float]:
    """A tank of 2000 L read by steps of 20, that loses 0.5 L a degree day and 1 L a day."""
    level, levels, temps = 1500.0, {}, {}
    for n in range(days, 0, -1):
        day = TODAY - timedelta(days=n)
        temps[day] = 8 + 7 * ((n // 9) % 3 - 1)
        level -= 1 + 0.5 * max(18 - temps[day], 0)
        if n == delivery:
            level += 900
        levels[day] = round(level / step) * step
    return levels, temps, level


def test_a_tank_through_its_steps_and_a_delivery() -> None:
    levels, temps, _ = tank_levels(140, delivery=60)
    model = tank_model(levels, temps, TODAY, 2000)
    assert model.expected(Weather(8)) == pytest.approx(6, abs=0.8)
    first = TODAY - timedelta(days=100)
    used = tank_used(levels, first, TODAY - timedelta(days=1), 2000)
    real = sum(1 + 0.5 * max(18 - temps[first + timedelta(days=n)], 0) for n in range(1, 100))
    assert used == pytest.approx(real, abs=45)
    assert tank_model({TODAY - timedelta(days=3): 900}, temps, TODAY, 2000) is None
    assert tank_used(levels, TODAY, TODAY + timedelta(days=3), 2000) is None


def test_when_to_order() -> None:
    model = Model(0, 1)
    order, empty = runs_out(100, model, lambda _d: Weather(8), TODAY, 20)
    assert order == TODAY + timedelta(days=8)
    assert empty == TODAY + timedelta(days=10)
    assert runs_out(10, model, lambda _d: Weather(8), TODAY, 20)[0] == TODAY
    # The weather is not known that far: nothing is promised
    assert runs_out(1000, model, lambda d: Weather(8) if d.month == 12 else None, TODAY, 20) == (None, None)


def history_of(days: int, record) -> History:
    history = History()
    for n in range(days, 0, -1):
        day = TODAY - timedelta(days=n)
        history.day(day)
        history.days[day.isoformat()] |= record(day, 8 + 6 * ((n // 5) % 3 - 1))
    return history


FORECAST = {TODAY + timedelta(days=n): Weather(3 if n < 3 else 9) for n in range(8)}


def test_the_week_ahead_with_radiators_and_their_price() -> None:
    def record(_day, temp):
        kwh = 2 * (18 - temp)
        return {"temp": [temp * 4, 4], "consumers": {"r1": [kwh / 2, 0, kwh / 10], "r2": [kwh / 2, 0, kwh / 10]}}

    inst = Installation()
    inst.consumers = [ConsumerSource(k, k, "yaml", power=f"sensor.{k}", kind="heating") for k in ("r1", "r2")]
    out = heating_view.build(history_of(80, record), inst, parse({}), TODAY, FORECAST)
    assert [round(d["kwh"]["electricity"]) for d in out["week"]] == [30, 30, 30, 18, 18, 18, 18]
    assert out["week_kwh"] == 162
    assert out["week_eur"] == pytest.approx(32.4, abs=0.1)
    assert out["tank"] is None
    assert out["items"][0]["season"] is None, "no winter to compare with"
    assert heating_view.build(history_of(80, record), Installation(), parse({}), TODAY, FORECAST) is None


def test_a_heating_still_learning() -> None:
    inst = Installation()
    inst.roles["gas_meter"] = "sensor.gas"
    out = heating_view.build(history_of(12, lambda _d, t: {"temp": [t, 1], "gas": 2.0}), inst, parse({}), TODAY, {})
    assert out["items"] == [{"kind": "gas", "days": 12, "needed": 30, "known": False}]
    assert out["week"] == []


def test_the_tank_in_the_snapshot_and_its_alert() -> None:
    levels, temps, _ = tank_levels(140)
    history = History()
    for day, level in levels.items():
        history.day(day)
        history.days[day.isoformat()] |= {"temp": [temps[day], 1], "tank": level}
    yaml = {"tank": {"fuel": "oil", "level": "sensor.tank", "capacity": 2000, "reserve": 600, "price": 1.2}}
    out = heating_view.build(history, Installation(), parse(yaml), TODAY, FORECAST)
    tank = out["tank"]
    assert tank["unit"] == "L"
    assert tank["level"] == pytest.approx(levels[TODAY - timedelta(days=1)])
    assert out["week"][0]["kwh"]["tank"] == pytest.approx(85, abs=12), "8.5 L at 15 °C missing"
    assert out["week"][0]["eur"] == pytest.approx(out["week"][0]["kwh"]["tank"] * 0.12, abs=0.05)
    left = (date.fromisoformat(tank["order_before"]) - TODAY).days if tank["order_before"] else None
    alerts = heating_view.alerts(out, TODAY)
    assert bool(alerts) == (left is not None and left <= heating_view.ORDER_DAYS)
    low = {**out, "tank": {**tank, "order_before": (TODAY + timedelta(days=5)).isoformat()}}
    assert heating_view.alerts(low, TODAY)[0]["kind"] == "tank"
    # A gauge that never answered
    assert heating_view.build(History(), Installation(), parse(yaml), TODAY, {})["tank"]["level"] is None


def test_a_forecast_in_other_units() -> None:
    rows = [
        {
            "datetime": "2026-12-19T12:00:00+00:00",
            "temperature": 50,
            "templow": 32,
            "wind_speed": 10,
            "condition": "sunny",
        },
        {"datetime": "2026-12-20T12:00:00+00:00", "temperature": 50},
        {"datetime": "never", "temperature": 50, "templow": 32},
    ]
    out = read_forecast(rows, {"temperature_unit": "°F", "wind_speed_unit": "mph"})
    assert list(out) == [date(2026, 12, 19)]
    seen = out[date(2026, 12, 19)]
    assert (seen.temp, seen.sun) == (pytest.approx(5), 1)
    assert seen.wind == pytest.approx(16.09, abs=0.01)


async def test_the_forecast_and_the_gauge_are_read(hass: HomeAssistant) -> None:
    calls = []

    async def forecasts(call):
        calls.append(call.data)
        rows = [{"datetime": "2026-12-19T12:00:00+00:00", "temperature": 8, "templow": 2}]
        return {"weather.home": {"forecast": rows}}

    hass.services.async_register("weather", "get_forecasts", forecasts, supports_response=SupportsResponse.ONLY)
    attrs = {
        "temperature": 6,
        "temperature_unit": "°C",
        "wind_speed": 5,
        "wind_speed_unit": "m/s",
        "cloud_coverage": 25,
    }
    hass.states.async_set("weather.home", "cloudy", attrs)
    hass.states.async_set("sensor.tank", "38", {"unit_of_measurement": "%"})
    hass.states.async_set("sensor.grid", "500", {"unit_of_measurement": "W"})
    yaml = {
        "entities": {"grid_power": "sensor.grid"},
        "weather": "weather.home",
        "tank": {"fuel": "pellets", "level": "sensor.tank", "capacity": 3000},
    }
    entry = MockConfigEntry(domain=DOMAIN)
    entry.add_to_hass(hass)
    assert await async_setup_component(hass, DOMAIN, {DOMAIN: yaml})
    await hass.async_block_till_done()
    coordinator = entry.runtime_data
    assert calls[0]["type"] == "daily"
    assert (coordinator.reading.wind_kmh, coordinator.reading.sun) == (18, 0.75)
    assert coordinator.reading.tank == pytest.approx(1140)
    section = coordinator.data["heating"]
    assert section["forecast"] is True
    assert (section["tank"]["level"], section["tank"]["learning"]) == (1140, True)
    await coordinator.async_refresh()
    assert len(calls) == 1, "asked once an hour"
    # The daily forecast fails: the panel goes on without it
    assert await async_forecast(hass, "weather.gone") == {}
    hass.services.async_remove("weather", "get_forecasts")
    assert await async_forecast(hass, "weather.home") == {}
