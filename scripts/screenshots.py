"""Render the panel with the demo snapshot and save one screenshot per tab, light and dark (for the README).

The snapshots are test/fixtures/demo.json, what the integration's demo plant gives at a fixed time (a summer afternoon
with clipping, a lagging string and recurring shading), and test/fixtures/demo-home.json, the demo home without solar
panels (a winter afternoon). The panel is loaded in headless Chromium with a mock `hass`
that answers the websocket commands with it. Only Playwright and Pillow are needed.

    python scripts/screenshots.py [--chrome /usr/bin/google-chrome] [--out screenshots] [--lang en]
    python scripts/screenshots.py --refresh-fixture   # rewrite the fixture from the demo plant (needs Home Assistant)

Each capture is 1100 px wide, except the ones given their own viewport width (the Overview on a phone, 390 px).

The workflow commits the captures on the branch of the pull request, except when it comes from a fork: refresh them after
its merge, with a pull request from this repository that touches this file.
"""

from __future__ import annotations

import argparse
import io
import json
import os
import sys
from datetime import datetime, timedelta, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

PANEL = ROOT / "custom_components/energy_hub/frontend/energy-hub-panel.js"
FIXTURE = ROOT / "test/fixtures/demo.json"
HOME_FIXTURE = ROOT / "test/fixtures/demo-home.json"
USAGES_FIXTURE = ROOT / "test/fixtures/demo-usages.json"
INVOICES_FIXTURE = ROOT / "test/fixtures/demo-invoices.json"
METERS_FIXTURE = ROOT / "test/fixtures/demo-meters.json"
SIMULATION_FIXTURE = ROOT / "test/fixtures/demo-simulation.json"
# (tab, capture, button pressed first, width)
HOME_SHOTS = (
    ("overview", "home-overview", None, 1100),
    ("overview", "home-overview-compact", "[data-ui-mode]", 1100),
    ("consumption", "home-consumption", None, 1100),
    ("budget", "home-budget", None, 1100),
    ("budget", "home-simulator", "[data-budget=simulator]", 1100),
    ("meters", "home-meters", None, 1100),
    ("heating", "home-heating", None, 1100),
    ("planner", "home-planner", None, 1100),
    ("usages", "home-usages", None, 1100),
    ("usages", "home-machines", "[data-uses=machines]", 1100),
    ("settings", "home-settings-tariffs", "[data-sub=tariffs]", 1100),
    ("overview", "home-overview-mobile", None, 390),
)
TABS = ("overview", "production", "batteries", "losses", "finances", "settings")
WIDTH = 1100
# A phone in portrait: the Overview's flow turns vertical and its chart narrower at 600 px and below.
MOBILE_WIDTH = 390
NOW = datetime(2026, 7, 17, 15, 2, tzinfo=timezone(timedelta(hours=2)))
HOME_NOW = datetime(2026, 12, 17, 14, 5, tzinfo=timezone(timedelta(hours=1)))
LAT, LON = 48.11, -1.68

DEMO_YAML = {
    "demo": True,
    "planes": [{"kwp": 3.28, "tilt": 30, "azimuth": 190}, {"kwp": 3.28, "tilt": 30, "azimuth": 190}],
    "inverter_max_kw": 4.2,
    "export_limit_kw": 4.5,
    "installation": {"cost": 9800, "subsidy": 1140, "commissioned": "2023-04-12"},
    "contracts": {
        "home": {"instalment": 65},
        "separate": {"subscription": 96, "instalment": 50},
        "export": {"instalment": 8},
    },
}

HOME_YAML = {
    "demo": True,
    "view": "home",
    "budget": {"electricity": 210, "water": 45, "gas": 60, "total": 290},
    "occupants": 2,
    "tariff": {"kva": 9, "water": 4.2, "gas": 1.13},
}

PAGE = """<!doctype html><html><head><meta charset="utf-8"><style>
html,body{margin:0;height:100%%;font-family:Roboto,Arial,sans-serif}
body{background:var(--primary-background-color)}
body.light{--primary-background-color:#fafafa;--card-background-color:#fff;--secondary-background-color:#f1f1ef;
--primary-text-color:#212121;--secondary-text-color:#727272;--divider-color:#e0e0e0}
body.dark{--primary-background-color:#111111;--card-background-color:#1c1c1c;--secondary-background-color:#262626;
--primary-text-color:#e1e1e1;--secondary-text-color:#9b9b9b;--divider-color:#333}
</style></head><body class="%(theme)s"><script>
const SNAP = %(snap)s; const SETTINGS = %(settings)s;
const ANSWERS = {'energy_hub/settings': SETTINGS, ...%(answers)s};
</script><script>%(panel)s</script><script>
const p = document.createElement('energy-hub-panel');
p.style.height = '100%%';
p.narrow = false;
document.body.appendChild(p);
p.hass = {
  user: {is_admin: %(admin)s},
  language: '%(lang)s', locale: {language: '%(lang)s'}, themes: {darkMode: %(dark)s},
  connection: {subscribeMessage: (cb) => { setTimeout(() => cb(SNAP)); return Promise.resolve(() => {}); }},
  callWS: (msg) => Promise.resolve(ANSWERS[msg.type] || SNAP),
};
</script></body></html>"""


# A home whose kitchen is measured as a whole and device by device: the detailed flow, with the devices under it.
KITCHEN = {"key": "kitchen", "name": "Kitchen", "kind": "other", "kw": 0.25, "kwh": 3.4, "solar_share": 0.76}
KITCHEN_DEVICES = (
    ("dishwasher", "Dishwasher", 0.16, 1.1, 0.88),
    ("fridge", "Fridge", 0.08, 0.9, 0.55),
    ("oven", "Oven", 0.0, 1.2, 0.81),
)


def with_kitchen(snap: dict) -> dict:
    """The consumers of the demo snapshot, and the devices of a room counted inside the room's own meter."""
    names = ("key", "name", "kw", "kwh", "solar_share")
    devices = [{**dict(zip(names, d, strict=True)), "kind": "other", "parent": "kitchen"} for d in KITCHEN_DEVICES]
    return {"consumers": [*snap["consumers"], KITCHEN], "sub_consumers": devices}


def snapshot() -> tuple[dict, dict]:
    """The demo snapshot and settings payloads, computed by the integration (Home Assistant must be installed)."""
    from custom_components.energy_hub import demo, settings_payload
    from custom_components.energy_hub.config import parse
    from custom_components.energy_hub.engine import build_snapshot
    from custom_components.energy_hub.history import History

    history = History()
    plant = demo.backfill(history, NOW, LAT, LON)
    reading = plant.step(NOW, 30)
    cfg = parse(DEMO_YAML)
    inst = demo.installation()
    snap = build_snapshot(history, inst, cfg, reading, NOW, demo=True, forecast=demo.forecast(NOW.date()))
    snap = json.loads(json.dumps(snap, default=str))
    return snap, settings_payload(cfg, inst, yaml_configured=True, show_panel=True)


def home_snapshot() -> tuple[dict, dict]:
    """The same for the demo home without solar panels."""
    from custom_components.energy_hub import demo, settings_payload
    from custom_components.energy_hub.config import parse
    from custom_components.energy_hub.engine import build_snapshot
    from custom_components.energy_hub.history import History

    history = History()
    reading = demo.backfill_home(history, HOME_NOW).step(HOME_NOW, 30)
    cfg = parse(HOME_YAML)
    inst = demo.home_installation()
    snap = build_snapshot(history, inst, cfg, reading, HOME_NOW, demo=True, forecast=demo.forecast(HOME_NOW.date()))
    snap = json.loads(json.dumps(snap, default=str))
    return snap, settings_payload(cfg, inst, yaml_configured=True, show_panel=True)


def usages_text() -> str:
    """The journal of uses of the demo home, as an administrator's panel receives it."""
    from custom_components.energy_hub import demo_usages

    midnight = HOME_NOW.replace(hour=0, minute=0)
    payload = demo_usages.journal(HOME_NOW).payload(
        HOME_NOW.timestamp(), midnight.timestamp(), "2026-12", midnight.replace(day=1).timestamp(), 2, None
    )
    return json.dumps(demo_usages.shown(payload), separators=(",", ":"), sort_keys=True) + "\n"


def simulation_text() -> str:
    """What the simulator answers for the demo home: 3 kWp and 5 kWh, the panel's first question."""
    from zoneinfo import ZoneInfo

    from custom_components.energy_hub import demo, simulator
    from custom_components.energy_hub.config import parse
    from custom_components.energy_hub.history import History

    history = History()
    demo.backfill_home(history, HOME_NOW)
    now = HOME_NOW.astimezone(ZoneInfo("Europe/Paris"))
    what = {"kwp": 3, "battery_kwh": 5, "offer_key": None, "tilt": simulator.TILT, "azimuth": simulator.AZIMUTH}
    answer = simulator.run(history, parse(HOME_YAML), demo.home_installation(), now, LAT, LON, **what)
    return json.dumps(answer, separators=(",", ":"), sort_keys=True) + "\n"


def meters_text() -> str:
    """The water and the gas of each day of the demo home, for the statistics of the Meters tab."""
    from custom_components.energy_hub import demo, meter_days
    from custom_components.energy_hub.config import parse
    from custom_components.energy_hub.history import History

    history = History()
    reading = demo.backfill_home(history, HOME_NOW).step(HOME_NOW, 30)
    answer = meter_days.payload(history, demo.home_installation(), parse(HOME_YAML), reading, HOME_NOW)
    return json.dumps(answer, separators=(",", ":"), sort_keys=True) + "\n"


def invoices_text() -> str:
    """The water bills of the demo home, as an administrator's panel receives them."""
    from custom_components.energy_hub import invoices

    return json.dumps({"meters": invoices.demo(HOME_NOW.date())}, separators=(",", ":"), sort_keys=True) + "\n"


def fixture_text(source=snapshot) -> str:
    """The fixture file's content for the current demo plant (or home)."""
    snap, settings = source()
    return json.dumps({"snapshot": snap, "settings": settings}, separators=(",", ":"), sort_keys=True) + "\n"


# Every animation held at the same moment, whatever the time the render took: the SVG ones (the banner, the dots of the
# flows), which Playwright's own `animations="disabled"` leaves running, then those of the styles, pseudo-elements
# included, in each shadow root.
FREEZE = """async () => {
  const roots = [document];
  for (const root of roots) for (const el of root.querySelectorAll('*')) if (el.shadowRoot) roots.push(el.shadowRoot);
  for (const root of roots) {
    for (const svg of root.querySelectorAll('svg')) if (!svg.ownerSVGElement) { svg.pauseAnimations(); svg.setCurrentTime(1); }
    for (const a of root.getAnimations()) {
      if (a.effect?.getComputedTiming().endTime === Infinity) { a.pause(); a.currentTime = 0; } else a.finish();
    }
  }
  await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
}"""


def _save(page, path: Path, box: dict | None = None) -> None:
    """Screenshot to `path`, kept as is when the pixels are the same (so an identical render commits nothing)."""
    from PIL import Image, ImageChops

    page.evaluate(FREEZE)
    data = page.screenshot(**({"clip": box} if box else {}))
    if path.exists():
        old = Image.open(path).convert("RGB")
        new = Image.open(io.BytesIO(data)).convert("RGB")
        if old.size == new.size and ImageChops.difference(old, new).getbbox() is None:
            return
    path.write_bytes(data)


def _serve(html: str):
    """Return a route handler answering with `html`, and with the panel's language files."""

    def handler(route) -> None:
        url = route.request.url
        if "/energy_hub_static/i18n/" in url:
            name = url.split("/i18n/")[1].split("?")[0]
            route.fulfill(path=str(PANEL.parent / "i18n" / name), content_type="application/json")
            return
        route.fulfill(body=html, content_type="text/html")

    return handler


def _home(browser, panel: str, out: Path, lang: str) -> None:
    """The tabs of the demo home without solar panels, as an administrator, and its Overview on a phone."""
    data = json.loads(HOME_FIXTURE.read_text(encoding="utf-8"))
    answers = {
        "energy_hub/usages": json.loads(USAGES_FIXTURE.read_text(encoding="utf-8")),
        "energy_hub/invoices": json.loads(INVOICES_FIXTURE.read_text(encoding="utf-8")),
        "energy_hub/meter_days": json.loads(METERS_FIXTURE.read_text(encoding="utf-8")),
        "energy_hub/simulate": json.loads(SIMULATION_FIXTURE.read_text(encoding="utf-8")),
    }
    page = browser.new_page(viewport={"width": WIDTH, "height": 900}, device_scale_factor=2, timezone_id="Europe/Paris")
    page.clock.set_fixed_time(HOME_NOW)
    page.on("pageerror", lambda err: print("page error:", err, file=sys.stderr))
    for theme in ("light", "dark"):
        for tab, name, button, width in HOME_SHOTS:
            html = PAGE % {
                "theme": theme,
                "dark": "true" if theme == "dark" else "false",
                "lang": lang,
                "snap": json.dumps(data["snapshot"]),
                "settings": json.dumps(data["settings"]),
                "answers": json.dumps(answers),
                "admin": "true",
                "panel": panel,
            }
            page.set_viewport_size({"width": width, "height": 900})
            page.route("http://panel.test/**", _serve(html))
            page.goto(f"http://panel.test/?tab={tab}")
            page.unroute("http://panel.test/**")
            page.wait_for_timeout(400)
            if button:
                page.evaluate(
                    "(s) => document.querySelector('energy-hub-panel').shadowRoot.querySelector(s).click()", button
                )
                page.wait_for_timeout(300)
            height = page.evaluate(
                "() => document.querySelector('energy-hub-panel').shadowRoot.querySelector('.scroll').scrollHeight"
            )
            page.set_viewport_size({"width": width, "height": min(max(height, 400), 3200)})
            page.wait_for_timeout(150)
            _save(page, out / f"{theme}-{name}.png")


def main() -> None:
    """Write screenshots/<lang>-<theme>-<tab>.png."""
    parser = argparse.ArgumentParser()
    parser.add_argument("--chrome", default=os.environ.get("CHROME_PATH"))
    parser.add_argument("--out", default=str(ROOT / "screenshots"))
    parser.add_argument("--lang", default="en")
    parser.add_argument("--refresh-fixture", action="store_true")
    args = parser.parse_args()
    if args.refresh_fixture:
        FIXTURE.write_text(fixture_text(), encoding="utf-8")
        HOME_FIXTURE.write_text(fixture_text(home_snapshot), encoding="utf-8")
        USAGES_FIXTURE.write_text(usages_text(), encoding="utf-8")
        INVOICES_FIXTURE.write_text(invoices_text(), encoding="utf-8")
        METERS_FIXTURE.write_text(meters_text(), encoding="utf-8")
        SIMULATION_FIXTURE.write_text(simulation_text(), encoding="utf-8")
        return
    from playwright.sync_api import sync_playwright

    data = json.loads(FIXTURE.read_text(encoding="utf-8"))
    snap, settings = data["snapshot"], data["settings"]
    out = Path(args.out)
    out.mkdir(exist_ok=True)
    panel = PANEL.read_text(encoding="utf-8")
    with sync_playwright() as pw:
        # --disable-partial-raster: a repaint redraws whole tiles; with partial raster only the changed area is redrawn
        # over the tile's previous content, so anti-aliased edges depended on the frames drawn before.
        launch = {"executable_path": args.chrome} if args.chrome else {}
        browser = pw.chromium.launch(**launch, args=["--disable-partial-raster"])
        # The demo is a summer afternoon in western France: render it in its own time zone, whatever the runner's.
        page = browser.new_page(
            viewport={"width": WIDTH, "height": 900}, device_scale_factor=2, timezone_id="Europe/Paris"
        )
        page.clock.set_fixed_time(NOW)
        page.on("pageerror", lambda err: print("page error:", err, file=sys.stderr))
        for theme in ("light", "dark"):
            for tab in TABS:
                html = PAGE % {
                    "theme": theme,
                    "dark": "true" if theme == "dark" else "false",
                    "lang": args.lang,
                    "snap": json.dumps(snap),
                    "settings": json.dumps(settings),
                    "answers": "{}",
                    "admin": "false",
                    "panel": panel,
                }
                page.route("http://panel.test/**", _serve(html))
                page.goto(f"http://panel.test/?tab={tab}")
                page.unroute("http://panel.test/**")
                page.wait_for_timeout(400)
                height = page.evaluate(
                    "() => document.querySelector('energy-hub-panel').shadowRoot.querySelector('.scroll').scrollHeight"
                )
                page.set_viewport_size({"width": WIDTH, "height": min(max(height, 400), 2400)})
                page.wait_for_timeout(150)
                _save(page, out / f"{theme}-{tab}.png")
                # Extra captures: (name, selectors clicked first, viewport width). Each starts from the state the
                # previous one left.
                extra = {
                    "overview": [
                        ("overview-mobile", [], MOBILE_WIDTH),
                        ("overview-30d", ["[data-period='30d']"], WIDTH),
                    ],
                    "finances": [("contracts", ["[data-budget=contracts]"], WIDTH)],
                    "settings": [
                        ("settings-installation", ["[data-sub=installation]", "[data-node='battery:maison']"], WIDTH),
                        ("settings-alerts", ["[data-sub=alerts]"], WIDTH),
                        ("settings-tariffs", ["[data-sub=tariffs]"], WIDTH),
                    ],
                }.get(tab, [])
                for name, clicks, width in extra:
                    if width != page.viewport_size["width"]:
                        # A new width first, so the panel redraws for it before its height is measured.
                        page.set_viewport_size({"width": width, "height": 900})
                        page.wait_for_timeout(250)
                    for selector in clicks:
                        page.evaluate(
                            "(s) => document.querySelector('energy-hub-panel').shadowRoot.querySelector(s).dispatchEvent("
                            "new MouseEvent('click', {bubbles: true}))",
                            selector,
                        )
                        page.wait_for_timeout(120)
                    height = page.evaluate(
                        "() => document.querySelector('energy-hub-panel').shadowRoot.querySelector('.scroll').scrollHeight"
                    )
                    # The phone capture is long and narrow: a taller cap, the others keep theirs.
                    cap = 3200 if name == "overview-mobile" else 2400
                    page.set_viewport_size({"width": width, "height": min(max(height, 400), cap)})
                    page.wait_for_timeout(120)
                    _save(page, out / f"{theme}-{name}.png")
                if tab == "settings":
                    # Settings > Modules: administrators only, in a home that also has a water meter
                    page.evaluate(
                        "() => { const p = document.querySelector('energy-hub-panel');"
                        " p._hass.user = {is_admin: true}; p._data = {...p._data, utility_meters: true};"
                        " p.shadowRoot.activeElement?.blur(); p._sub = 'modules'; p._render(); }"
                    )
                    page.set_viewport_size({"width": WIDTH, "height": 560})
                    page.wait_for_timeout(250)
                    _save(page, out / f"{theme}-settings-modules.png")
                if tab == "batteries":
                    page.evaluate(
                        "() => document.querySelector('energy-hub-panel').shadowRoot"
                        ".querySelector('[data-battery=maison]').click()"
                    )
                    page.wait_for_timeout(150)
                    page.evaluate(
                        "() => document.querySelector('energy-hub-panel').shadowRoot"
                        ".querySelector('[data-cell=\"23\"]').click()"
                    )
                    page.wait_for_timeout(150)
                    height = page.evaluate(
                        "() => document.querySelector('energy-hub-panel').shadowRoot.querySelector('.scroll').scrollHeight"
                    )
                    page.set_viewport_size({"width": WIDTH, "height": min(max(height, 400), 3200)})
                    page.wait_for_timeout(150)
                    _save(page, out / f"{theme}-cells.png")
                page.set_viewport_size({"width": WIDTH, "height": 900})
                if tab == "overview":
                    # The detailed flow alone, with the devices of a room under its meter
                    page.evaluate(
                        "(kitchen) => { const p = document.querySelector('energy-hub-panel');"
                        " p._was = p._data; p._data = {...p._data, ...kitchen}; p._period = 'today'; p._render(); }",
                        with_kitchen(snap),
                    )
                    page.wait_for_timeout(300)
                    _save(page, out / f"{theme}-flow-devices.png", page.locator("svg.flow").first.bounding_box())
                    page.evaluate("() => { const p = document.querySelector('energy-hub-panel'); p._data = p._was; }")
                    # On a phone, with the tall header (Settings > Sources > Header on phones)
                    page.set_viewport_size({"width": MOBILE_WIDTH, "height": 520})
                    page.evaluate(
                        "() => { const p = document.querySelector('energy-hub-panel');"
                        " p.narrow = true; p._settings = {...p._settings, phone_header: 'tall'}; p._period = 'today'; p._render(); }"
                    )
                    page.wait_for_timeout(300)
                    _save(page, out / f"{theme}-phone-tall.png")
                    page.set_viewport_size({"width": WIDTH, "height": 900})
        _home(browser, panel, out, args.lang)
        browser.close()


if __name__ == "__main__":
    main()
