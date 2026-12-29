"""The month as the bill counts it: from ``billing_start_day`` to the day before it, the next month.

Every amount said to be of "this month" runs over it. The months already ended, one by one, stay those of the calendar.
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import date, timedelta


def _shift(first: date, months: int) -> date:
    index = first.year * 12 + first.month - 1 + months
    return date(index // 12, index % 12 + 1, first.day)


@dataclass(frozen=True, slots=True)
class Month:
    """The month ``today`` is in. Its days are counted from 1, whatever the calendar says."""

    first: date
    today: date

    @property
    def length(self) -> int:
        return (_shift(self.first, 1) - self.first).days

    @property
    def last(self) -> date:
        return _shift(self.first, 1) - timedelta(days=1)

    @property
    def day(self) -> int:
        """How many days of it have begun, today included."""
        return (self.today - self.first).days + 1

    @property
    def keys(self) -> list[str]:
        """Its days up to today, as the history names them."""
        return [(self.first + timedelta(days=n)).isoformat() for n in range(self.day)]

    def earlier(self, months: int, days: list[int]) -> list[str]:
        """The same ``days`` of the one ``months`` before, those it has."""
        first = _shift(self.first, -months)
        length = (_shift(first, 1) - first).days
        return [(first + timedelta(days=n - 1)).isoformat() for n in days if n <= length]


def months_of_year(today: date, month: int, day: int) -> list[tuple[date, date]]:
    """The twelve months of the year ``today`` is in, for a contract that started on a ``day`` (1 to 28) of ``month``:
    each with its first day and the one of the next."""
    first = date(today.year, month, day)
    if first > today:
        first = first.replace(year=first.year - 1)
    return [(_shift(first, n), _shift(first, n + 1)) for n in range(12)]


def month(today: date, start_day: int = 1) -> Month:
    """``start_day``: 1 (the calendar month) to 28, which every month has."""
    first = today.replace(day=start_day)
    return Month(first if first <= today else _shift(first, -1), today)
