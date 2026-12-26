"""The journal of what the energy was used for: showers, baths, meals, appliance cycles, and the appliances recognised
on the main meter.

It says when people wash and eat: it is kept apart from the snapshot every user of the panel receives, in a file of
its own, and only administrators can read it (usages_ws.py). Nothing is recorded unless one of them turned it on.
"""

from __future__ import annotations

from dataclasses import asdict, dataclass, field
from typing import Any

from .analytics.loads import Load, Run, assign
from .analytics.programmes import Programme, kept
from .analytics.programmes import assign as assign_programme
from .analytics.usages import SMALL_DRAW_LITRES, STEAMY, SURE, USUAL, Cycle, Draw, Learned, classify

DAY = 86400
# Two uses of the hob or the oven closer than this are the same meal.
SAME_MEAL_SECONDS = 2700
# A run seen now and then without ever becoming an appliance is forgotten.
STRAY_DAYS = 30
PENDING_DAYS = 14
PENDING_SHOWN = 5
CHECKS_KEPT = 60
CHECKS_MIN = 5
# What the user may answer: "mixed" (several draws at once) and "appliance" teach nothing about the usual values.
ANSWERS = (*USUAL, "mixed", "appliance")


def _r(value: float | None, digits: int = 3) -> float | None:
    return None if value is None else round(value, digits)


def _run(run: Run) -> list[float]:
    row = [round(run.start), round(run.end), round(run.kw, 3)]
    return row if run.on is None else [*row, round(run.on)]


@dataclass(slots=True)
class Journal:
    events: list[dict[str, Any]] = field(default_factory=list)
    loads: list[Load] = field(default_factory=list)
    learned: Learned = field(default_factory=Learned)
    programmes: list[Programme] = field(default_factory=list)
    # Flushes and taps are counted per day, not listed: {day: {kind: [times, litres, eur]}}
    counts: dict[str, dict[str, list[float]]] = field(default_factory=dict)
    last_id: int = 0
    # The last runs of metered appliances: [kWh of the plug, kWh found on the main meter or None].
    checks: list[list[float | None]] = field(default_factory=list)

    # ---- storage
    @classmethod
    def from_json(cls, data: dict[str, Any] | None) -> Journal:
        data = data or {}
        loads = [
            Load([Run(*r) for r in x["runs"]], x.get("name"), x.get("entity"), x.get("ignored", False), x["id"])
            for x in data.get("loads", [])
            if x.get("runs")
        ]
        return cls(
            list(data.get("events", [])),
            loads,
            Learned(dict(data.get("learned", {}))),
            [Programme(**x) for x in data.get("programmes", [])],
            dict(data.get("counts", {})),
            int(data.get("last_id", 0)),
            [list(x) for x in data.get("checks", [])],
        )

    def to_json(self) -> dict[str, Any]:
        return {
            "events": self.events,
            "loads": [
                {
                    "id": x.id,
                    "name": x.name,
                    "entity": x.entity,
                    "ignored": x.ignored,
                    "runs": [_run(r) for r in x.runs],
                }
                for x in self.loads
            ],
            "learned": self.learned.seen,
            "programmes": [asdict(x) for x in self.programmes],
            "counts": self.counts,
            "last_id": self.last_id,
            "checks": self.checks,
        }

    def _id(self) -> int:
        self.last_id += 1
        return self.last_id

    # ---- recording
    def add(self, kind: str, start: float, end: float, **values: Any) -> dict[str, Any]:
        event = {"id": self._id(), "kind": kind, "start": round(start), "end": round(end)}
        event |= {k: v for k, v in values.items() if v is not None}
        self.events.append(event)
        return event

    def add_cycle(
        self,
        kind: str,
        key: str,
        name: str,
        cycle: Cycle,
        litres: float,
        eur_water: float,
        curve: list[float] | None = None,
        level: str | None = None,
    ) -> None:
        """A cycle of a metered appliance; the uses of the hob and the oven add up to a meal. ``curve``: its power, for
        its programme; ``level``: how the price was when it started."""
        eur = _r(cycle.eur + eur_water)
        if kind != "cooking":
            programme = None
            if curve:
                minutes = (cycle.end - cycle.start) / 60
                programme = assign_programme(self.programmes, key, minutes, cycle.kwh, curve, cycle.end)
                programme.id = programme.id or self._id()
                self.programmes = kept(self.programmes, cycle.end)
            self.add(
                kind,
                cycle.start,
                cycle.end,
                key=key,
                name=name,
                kwh=_r(cycle.kwh, 2),
                litres=_r(litres, 0) if litres else None,
                eur=eur,
                programme=programme.id if programme else None,
                level=level,
            )
            return
        # A cycle is recorded once closed, so another one may have been recorded since the meal began.
        meal = next((e for e in reversed(self.events[-10:]) if e["kind"] == "meal"), None)
        near = meal and cycle.start - meal["end"] < SAME_MEAL_SECONDS and meal["start"] - cycle.end < SAME_MEAL_SECONDS
        if not near:
            self.add("meal", cycle.start, cycle.end, name=name, kwh=_r(cycle.kwh, 2), eur=eur)
            return
        meal["start"], meal["end"] = min(meal["start"], round(cycle.start)), max(meal["end"], round(cycle.end))
        meal["kwh"], meal["eur"] = _r(meal["kwh"] + cycle.kwh, 2), _r(meal["eur"] + eur)
        if name not in meal["name"].split(", "):
            meal["name"] += f", {name}"

    def add_draw(
        self,
        draw: Draw,
        day: str,
        humidity_rise: float | None = None,
        gas_kwh: float | None = None,
        eur: float | None = None,
    ) -> None:
        """A draw of water: counted when small, listed otherwise, with what it may be when unsure."""
        kind, sure, shares = classify(draw, self.learned, humidity_rise)
        if kind in ("toilet", "tap") or (kind == "other" and draw.litres <= SMALL_DRAW_LITRES):
            row = self.counts.setdefault(day, {}).setdefault(kind, [0, 0.0, 0.0])
            row[0] += 1
            row[1] = round(row[1] + draw.litres, 1)
            row[2] = round(row[2] + (eur or 0.0), 4)
            return
        self.add(
            kind,
            draw.start,
            draw.end,
            litres=_r(draw.litres, 0),
            gas_kwh=_r(gas_kwh, 2) or None,
            eur=_r(eur),
            sure=_r(sure, 2),
            maybe=sorted(shares, key=shares.get, reverse=True)[:2] if sure < SURE else None,
            steam=(humidity_rise is not None and humidity_rise >= 5) or None,
        )

    def add_run(self, run: Run) -> Load:
        load = assign(self.loads, run)
        if not load.id:
            load.id = self._id()
        old = run.end - STRAY_DAYS * DAY
        self.loads = [x for x in self.loads if x.name or x.ignored or x.to_name or x.runs[-1].end > old]
        return load

    def add_check(self, real: float, found: float | None) -> None:
        self.checks = [*self.checks, [_r(real), _r(found)]][-CHECKS_KEPT:]

    def reliability(self) -> dict[str, Any] | None:
        """How many runs of the plugs the main meter found, and how far their energy was; None with too few."""
        if len(self.checks) < CHECKS_MIN:
            return None
        found = [(real, kwh) for real, kwh in self.checks if kwh is not None]
        real = sum(r for r, _ in found)
        gap = abs(sum(k for _, k in found) - real) / real if real > 0 else None
        return {"runs": len(self.checks), "found": len(found), "gap": _r(gap, 3)}

    # ---- the user's corrections
    def correct(self, event_id: int, kind: str) -> bool:
        event = next((e for e in self.events if e["id"] == event_id), None)
        if event is None or "sure" not in event:
            return False
        event["kind"], event["sure"] = kind, 1.0
        event.pop("maybe", None)
        self.learned.add(kind, Draw(event["start"], event["end"], event.get("litres") or 0.0))
        return True

    def delete(self, event_id: int) -> bool:
        kept = [e for e in self.events if e["id"] != event_id]
        found = len(kept) < len(self.events)
        self.events = kept
        return found

    def name_load(self, load_id: int, name: str | None, entity: str | None = None, ignored: bool = False) -> bool:
        load = next((x for x in self.loads if x.id == load_id), None)
        if load is None:
            return False
        load.name, load.entity, load.ignored = name or None, entity, ignored
        return True

    def name_programme(self, programme_id: int, name: str | None, ignored: bool = False) -> bool:
        programme = next((x for x in self.programmes if x.id == programme_id), None)
        if programme is None:
            return False
        programme.name, programme.ignored = name or None, ignored
        return True

    # ---- what the panel shows
    def machines(self, month_start: float) -> list[dict[str, Any]]:
        """The month of each machine: its cycles, what one costs, how many started at a low price."""
        names = {x.id: x.name for x in self.programmes}
        rows: dict[str, dict[str, Any]] = {}
        for e in self.events:
            if e["start"] < month_start or not (e.get("key") or e["kind"] == "meal"):
                continue
            key = e.get("key", "meal")
            row = rows.setdefault(key, {"key": key, "kind": e["kind"], "name": e.get("name"), "times": 0, "total": 0.0})
            row["times"] += 1
            row["total"] += e.get("eur") or 0.0
            if "level" in e:
                row["priced"] = row.get("priced", 0) + 1
                row["cheap"] = row.get("cheap", 0) + (e["level"] == "cheap")
            # The events are in the order of their recording: the last one stays.
            row["name"], row["last"] = e.get("name"), names.get(e.get("programme"))
        for row in rows.values():
            row["each"], row["total"] = _r(row["total"] / row["times"]), _r(row["total"], 2)
            if row["key"] == "meal":
                row["name"] = None
        return sorted(rows.values(), key=lambda x: -x["total"])

    def to_name(self) -> list[dict[str, Any]]:
        """The programmes seen several times without a name, with their last cycle and the names already given."""
        out = []
        for x in sorted((x for x in self.programmes if x.to_name), key=lambda x: -x.last):
            last = next((e for e in reversed(self.events) if e.get("programme") == x.id), None)
            if last is None:
                continue
            known = sorted({y.name for y in self.programmes if y.key == x.key and y.name})
            asked = {"id": x.id, "machine": last["name"], "kind": last["kind"], "start": last["start"], "known": known}
            out.append(asked | {"times": x.count, "minutes": x.minutes, "kwh": x.kwh, "curve": x.curve})
        return out[:PENDING_SHOWN]

    def payload(self, now: float, midnight: float, month: str, month_start: float, days: int, before: float | None):
        """The journal over ``days`` up to ``before``, the cost per use since the day ``month`` (the month's first),
        what to confirm, the appliances."""
        until = before or now + DAY
        since = (midnight if before is None else before) - (days - (before is None)) * DAY
        shown = [e for e in self.events if since <= e["start"] < until]
        totals: dict[str, list[float]] = {}
        for e in self.events:
            if e["start"] >= month_start:
                row = totals.setdefault(e["kind"], [0, 0.0])
                row[0] += 1
                row[1] += e.get("eur") or 0.0
        for day, kinds in self.counts.items():
            if day >= month:
                for kind, (times, _litres, eur) in kinds.items():
                    row = totals.setdefault(kind, [0, 0.0])
                    row[0] += times
                    row[1] += eur
        pending = [e for e in self.events if e.get("maybe") and e["start"] > now - PENDING_DAYS * DAY]
        loads = []
        for x in self.loads:
            if x.ignored or not (x.name or x.to_name):
                continue
            week = [r for r in x.runs if r.end > midnight - 6 * DAY]
            today = [r for r in x.runs if r.end > midnight]
            loads.append(
                {
                    "id": x.id,
                    "name": x.name,
                    "entity": x.entity,
                    "kw": _r(x.kw, 2),
                    "minutes": _r(x.seconds / 60, 1),
                    "times": len(x.runs),
                    "days": x.days,
                    "week": [[round(r.start), round(r.end)] for r in week],
                    "kwh_today": _r(sum(r.kwh for r in today), 2),
                }
            )
        return {
            "events": sorted(shown, key=lambda e: -e["start"]),
            "older": any(e["start"] < since for e in self.events),
            "since": round(since),
            "month": sorted(
                ({"kind": k, "times": int(n), "eur": _r(eur / n if n else 0.0)} for k, (n, eur) in totals.items()),
                key=lambda x: -x["eur"],
            ),
            "pending": sorted(pending, key=lambda e: -e["start"])[:PENDING_SHOWN],
            "check": self.reliability(),
            "machines": self.machines(month_start),
            "programmes": self.to_name(),
            "loads": sorted(loads, key=lambda x: (x["name"] is None, -x["kwh_today"], -x["kw"])),
        }


__all__ = ["ANSWERS", "STEAMY", "Journal"]
