"""The month as the bill counts it (``billing_start_day``), everywhere a month going on is shown."""

from __future__ import annotations

from datetime import date, datetime, timedelta, timezone

import pytest
import voluptuous as vol

from custom_components.energy_hub import billing, settings_yaml
from custom_components.energy_hub.config import parse
from custom_components.energy_hub.engine import build_snapshot
from custom_components.energy_hub.history import History
from custom_components.energy_hub.sources import Installation

TZ = timezone(timedelta(hours=1))
NOW = datetime(2026, 12, 20, 14, 0, tzinfo=TZ)
YAML = {"budget": {"electricity": 60, "water": 10, "total": 70}, "tariff": {"import": 0.2, "water": 4}}


@pytest.mark.parametrize(
    ("today", "start", "first", "last", "day", "length"),
    [
        ("2026-12-20", 1, "2026-12-01", "2026-12-31", 20, 31),
        ("2026-12-20", 15, "2026-12-15", "2027-01-14", 6, 31),
        ("2026-12-15", 15, "2026-12-15", "2027-01-14", 1, 31),
        ("2027-01-03", 15, "2026-12-15", "2027-01-14", 20, 31),
        ("2027-03-14", 15, "2027-02-15", "2027-03-14", 28, 28),
        ("2027-03-01", 28, "2027-02-28", "2027-03-27", 2, 28),
    ],
)
def test_the_month_of_the_bill(today: str, start: int, first: str, last: str, day: int, length: int):
    month = billing.month(date.fromisoformat(today), start)
    assert (month.first.isoformat(), month.last.isoformat()) == (first, last)
    assert (month.day, month.length) == (day, length)
    assert (month.keys[0], month.keys[-1], len(month.keys)) == (first, today, day)


def test_the_same_days_of_an_earlier_month():
    month = billing.month(date(2027, 3, 14), 15)
    assert month.earlier(1, [1, 28]) == ["2027-01-15", "2027-02-11"]
    # The calendar's: February has no 30th.
    assert billing.month(date(2027, 3, 30)).earlier(1, [1, 28, 29, 30]) == ["2027-02-01", "2027-02-28"]


def _snap(start: int | None, today: datetime = NOW) -> dict:
    """10 kWh and 0.5 m³ a day; twice as much electricity before December 15."""
    history = History()
    for n in range(400, -1, -1):
        day = today.date() - timedelta(days=n)
        history.day(day).update({"import": 20.0 if day < date(2026, 12, 15) else 10.0, "water": 0.5, "load": 10.0})
    inst = Installation(roles={"grid_power": "sensor.linky", "water_meter": "sensor.water"})
    yaml = YAML | ({"billing_start_day": start} if start else {})
    return build_snapshot(history, inst, parse(yaml), None, today)


def test_the_costs_and_the_forecast_follow_the_bill():
    snap = _snap(15)
    assert snap["billing"] == {"first": "2026-12-15", "last": "2027-01-14"}
    month = snap["home"]["month"]
    # December 15 to 20: 6 days at 10 kWh, 0.20 a kWh.
    assert month["spent"] == pytest.approx(12)
    assert (month["days"], len(month["points"]), month["points"][-1]) == (31, 6, [6, 12.0])
    assert snap["finances"]["bill"]["month"]["with"] == pytest.approx(12)
    meters = {m["kind"]: m for m in snap["home"]["meters"]}
    assert meters["electricity"]["month"] == pytest.approx(60)
    assert meters["water"]["month"] == pytest.approx(3)
    assert meters["water"]["month_eur"] == pytest.approx(12)
    water = snap["utilities"]["items"][0]
    assert (water["last_month"], water["last_year"]) == (3, 3)
    assert water["projected"] == pytest.approx(15.5)
    assert snap["utilities"]["total"]["eur"] == pytest.approx(24)
    assert snap["outlook"]["month_cost"] == pytest.approx(12)


def test_without_it_the_calendar_month():
    snap = _snap(None)
    assert "billing" not in snap
    # 14 days at 20 kWh, then 6 at 10.
    assert snap["home"]["month"]["spent"] == pytest.approx(68)
    assert snap["home"]["month"]["points"][-1][0] == 20
    # The months one by one stay the calendar's, whatever the bill.
    assert snap["months"] == _snap(15)["months"]


def test_the_budget_alert_waits_for_the_fifth_day_of_the_bill():
    def kinds(day: int) -> set[str]:
        return {a["kind"] for a in _snap(15, NOW.replace(day=day))["alerts"]}

    assert "budget" not in kinds(18)
    assert "budget" in kinds(19)


def test_the_setting_from_the_yaml_or_the_panel():
    assert parse({}).billing_start_day == 1
    options = {"household": {"billing_start_day": 15}}
    assert parse({}, options).billing_start_day == 15
    cfg = parse({"billing_start_day": 10}, options)
    assert cfg.billing_start_day == 10
    assert "billing_start_day" in cfg.locked
    assert "  billing_start_day: 10" in settings_yaml(cfg, Installation())
    for wrong in (0, 29, "x"):
        with pytest.raises(vol.Invalid):
            parse({"billing_start_day": wrong})
