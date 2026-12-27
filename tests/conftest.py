"""Fixtures for Energy Hub tests."""

import logging
import os
import pickle
from dataclasses import fields
from unittest.mock import patch

import pytest
from homeassistant.components import http
from homeassistant.helpers import frame

from custom_components.energy_hub import demo
from custom_components.energy_hub.const import DOMAIN


def _once(backfill):
    """The demo's history, computed once per starting point and minute, then handed out as a copy."""
    done = {}

    def filled(history, now, *place):
        key = (now.replace(second=0, microsecond=0), place, pickle.dumps(history))
        if key not in done:
            plant = backfill(history, now, *place)
            done[key] = pickle.dumps((history, plant))
            return plant
        copy, plant = pickle.loads(done[key])
        for field in fields(history):
            setattr(history, field.name, getattr(copy, field.name))
        return plant

    return filled


@pytest.fixture(autouse=True, scope="session")
def demo_history_once():
    """420 days of simulated history take ten seconds: not at each test that sets the demo up."""
    with (
        patch.object(demo, "backfill", _once(demo.backfill)),
        patch.object(demo, "backfill_home", _once(demo.backfill_home)),
    ):
        yield


@pytest.fixture(autouse=True)
def auto_enable_custom_integrations(enable_custom_integrations):
    """Load custom_components/ in every test."""
    yield


class _DeprecationRecorder(logging.Handler):
    """Collects Home Assistant deprecation reports that name this integration."""

    def __init__(self) -> None:
        super().__init__(logging.WARNING)
        self.messages: list[str] = []

    def emit(self, record: logging.LogRecord) -> None:
        message = record.getMessage()
        lowered = message.lower()
        reported = record.name == frame.__name__ or "deprecated" in lowered or "will stop working" in lowered
        if reported and (f"'{DOMAIN}'" in message or f"custom_components/{DOMAIN}/" in message):
            self.messages.append(message)


@pytest.fixture(autouse=True)
def no_deprecated_calls():
    """Fail a test whose code path makes Home Assistant report a deprecated call of this integration.

    Silent on Home Assistant versions without the deprecation; on newer ones, catches what is left.
    Messages also go to $DEPRECATIONS_LOG (if set), which CI turns into annotations.
    """
    # The frame helper reports each call site once per process: forget them so every test sees its own.
    getattr(frame, "_REPORTED_INTEGRATIONS", set()).clear()
    recorder = _DeprecationRecorder()
    root = logging.getLogger()
    root.addHandler(recorder)
    try:
        yield
    finally:
        root.removeHandler(recorder)
    if recorder.messages and (path := os.environ.get("DEPRECATIONS_LOG")):
        with open(path, "a", encoding="utf-8") as log:
            log.writelines(f"{m}\n" for m in recorder.messages)
    assert not recorder.messages, "\n".join(recorder.messages)


@pytest.fixture(autouse=True)
def stub_frontend():
    """The real frontend needs the hass_frontend package, which tests don't install."""
    with (
        patch("homeassistant.components.frontend.async_setup", return_value=True),
        patch("custom_components.energy_hub.add_extra_js_url") as add_js,
    ):
        # No test needs a listening server (hass_client has its own); before 2026.10, starting it with
        # sockets blocked leaves a delayed config write behind. 2026.10 no longer saves that config.
        if hasattr(http, "start_http_server_and_save_config"):
            with patch.object(http, "start_http_server_and_save_config"):
                yield add_js
        else:
            yield add_js
