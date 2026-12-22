"""EcoWatt levels read from the entities of the integrations that publish them.

- My EcoWatt by RTE (``rte_ecowatt``): one sensor per day (``period_start``, ``level_code``) and a calendar of the
  tense hours;
- ecowatt: ``sensor.ecowatt_day_<n>``, the hours in the attributes ``h0`` to ``h23``;
- MyElectricalData (MQTT): ``sensor.…ecowatt_j<n>``, the hours in the attribute ``forecast`` (``{"00 h": 1}``).

Levels: 0 low-carbon, 1 normal, 2 tense, 3 cuts.
"""

from __future__ import annotations

import re
import unicodedata
from datetime import datetime, timedelta
from typing import Any

from homeassistant.core import State
from homeassistant.util import dt as dt_util

DAY_SUFFIX = re.compile(r"_(?:day_|j)(\d)$")


def level_of(value: Any) -> int | None:
    """A level (0-3) from a number or from the words the integrations use."""
    if value is None or isinstance(value, bool):
        return None
    text = unicodedata.normalize("NFD", str(value)).encode("ascii", "ignore").decode().strip().lower()
    if re.fullmatch(r"\d+(\.0+)?", text):
        number = int(float(text))
        return number if number <= 3 else None
    if not text or text in ("unknown", "unavailable", "none"):
        return None
    if re.search(r"coupure|cut|outage|rouge|\bred\b", text) and not re.search(r"risque|risk", text):
        return 3
    if re.search(r"risque|risk|orange|tendu|tight|tense", text):
        return 2
    if re.search(r"faible emission|decarbon|low.?carbon|low emission", text):
        return 0
    if re.search(r"normal|vert|green", text):
        return 1
    return None


def _hours(attributes: dict[str, Any]) -> list[int | None] | None:
    hours: list[int | None] = [None] * 24
    values = {h: attributes[f"h{h}"] for h in range(24) if f"h{h}" in attributes}
    if isinstance(forecast := attributes.get("forecast"), dict):
        for key, value in forecast.items():
            if (m := re.match(r"\s*(\d{1,2})", str(key))) and int(m.group(1)) < 24:
                values[int(m.group(1))] = value
    for hour, value in values.items():
        hours[hour] = level_of(value)
    return hours if any(v is not None for v in hours) else None


def _moment(value: Any) -> datetime | None:
    if isinstance(value, datetime):
        return dt_util.as_local(value)
    parsed = dt_util.parse_datetime(str(value)) if value else None
    return dt_util.as_local(parsed) if parsed else None


def ecowatt_days(states: list[State], now: datetime) -> dict[str, dict[str, Any]]:
    """``{ISO date: {"level": n, "hours": [24 levels] | None}}`` of the days the entities know."""
    days: dict[str, dict[str, Any]] = {}
    events = []
    for position, state in enumerate(states):
        attributes = dict(state.attributes)
        if state.domain == "calendar":
            events.append((_moment(attributes.get("start_time")), _moment(attributes.get("end_time"))))
            continue
        level = level_of(attributes.get("level_code", state.state))
        hours = _hours(attributes)
        if hours:
            # The day is as tense as its worst hour.
            level = max(v for v in hours if v is not None)
        if level is None:
            continue
        start, end = _moment(attributes.get("period_start")), _moment(attributes.get("period_end"))
        if start is not None:
            if end is not None and end - start <= timedelta(hours=1):
                continue  # a sensor of one hour
            day = start.date()
        elif m := DAY_SUFFIX.search(state.entity_id):
            day = now.date() + timedelta(days=int(m.group(1)))
        elif state.entity_id.startswith("sensor.") and "now" not in state.entity_id:
            day = now.date() + timedelta(days=position)
        else:
            continue
        days.setdefault(day.isoformat(), {"level": level, "hours": hours})
    for start, end in events:
        # The calendar's current or next tense period, inside a day whose hours no sensor gives.
        day = days.get(start.date().isoformat()) if start and end else None
        if day is None or day["hours"] is not None or (day["level"] or 0) < 2:
            continue
        last = 24 if end.date() > start.date() else end.hour + (end.minute > 0)
        day["hours"] = [day["level"] if start.hour <= h < last else 1 for h in range(24)]
    return days
