"""Constants for the Energy Hub integration."""

from __future__ import annotations

from typing import Final

DOMAIN: Final = "energy_hub"
VERSION: Final = "2.10.0"

# Options of the entry (set in the UI or in YAML; YAML wins).
CONF_DEMO: Final = "demo"
CONF_SHOW_PANEL: Final = "show_panel"
# The panel's header on phones: "normal" (90 px) or "tall" (118 px, the scene under the title)
CONF_PHONE_HEADER: Final = "phone_header"
# The Overview's flow card by default: "detailed" or "compact" (illustrated house with devices)
CONF_FLOW_VIEW: Final = "flow_view"
CONF_PANEL_MODULES: Final = "panel_modules"
# The journal of what the energy was used for: off until an administrator turns it on.
CONF_USAGES: Final = "usages"
CONF_SURPLUS: Final = "surplus"
PANEL_MODULES: Final = (
    "production",
    "batteries",
    "losses",
    "finances",
    "consumption",
    "budget",
    "meters",
    "heating",
    "planner",
    "usages",
)
PHONE_HEADERS: Final = ("normal", "tall")
FLOW_VIEWS: Final = ("detailed", "compact")
# Refresh cadence of live powers while a panel is open (seconds): 30 keeps the coordinator's own cycle.
CONF_LIVE_REFRESH: Final = "live_refresh"
LIVE_REFRESH_SECONDS: Final = (2, 5, 10, 30)

# YAML keys
CONF_PLANES: Final = "planes"
CONF_KWP: Final = "kwp"
CONF_TILT: Final = "tilt"
CONF_AZIMUTH: Final = "azimuth"
CONF_INVERTER_MAX_KW: Final = "inverter_max_kw"
CONF_EXPORT_LIMIT_KW: Final = "export_limit_kw"
CONF_BATTERIES: Final = "batteries"
CONF_ENTITIES: Final = "entities"
CONF_IGNORE: Final = "ignore"
CONF_CONSUMERS: Final = "consumers"
CONF_TARIFF: Final = "tariff"
CONF_INSTALLATION: Final = "installation"
CONF_NOTIFY: Final = "notify"
CONF_FORECAST: Final = "forecast"
CONF_WEATHER: Final = "weather"
CONF_BUDGET: Final = "budget"
CONF_CONTRACTS: Final = "contracts"
CONF_OCCUPANTS: Final = "occupants"
CONF_BILLING_START_DAY: Final = "billing_start_day"
CONF_TANK: Final = "tank"
# Options of the Settings tab: the prices of the water and the gas, the budgets and the people of the home.
CONF_HOUSEHOLD: Final = "household"
# The alerts turned off, neither shown nor notified.
CONF_MUTE_ALERTS: Final = "mute_alerts"
ALERT_KINDS: Final = (
    "clipping",
    "string_lagging",
    "shading",
    "soiling",
    "cell_drift",
    "battery_exchange",
    "leak",
    "refill",
    "long_flow",
    "unusual_water",
    "suspected_leak",
    "high_use",
    "away_use",
    "late_reading",
    "unusual_gas",
    "heating_drift",
    "tank",
    "budget",
    "standby",
    "scarce_day",
    "power",
    "laundry",
    "appliance_drift",
    "stale",
)
# The view of the panel: "auto" (without solar when none is found), "solar" or "home"
CONF_VIEW: Final = "view"
VIEWS: Final = ("auto", "solar", "home")
CONF_PANELS: Final = "panels"
CONF_STRINGS: Final = "strings"
CONF_COUNT_IN_TOTAL: Final = "count_in_total"

# Profiles of the user, next to the configuration (kept across updates): /config/energy_hub/profiles/*.yaml
USER_PROFILES_DIR: Final = "energy_hub/profiles"

# Seconds between two readings of the source entities; samples are averaged into 5-minute buckets.
UPDATE_SECONDS: Final = 30
BUCKET_SECONDS: Final = 300
# 5-minute buckets kept (3 days) and daily records kept (enough for the year-on-year degradation).
BUCKETS_KEPT: Final = 3 * 24 * 12
DAYS_KEPT: Final = 800
# A source whose last update is older than this is stale.
STALE_SECONDS: Final = 600

STORAGE_KEY: Final = f"{DOMAIN}.history"
STORAGE_VERSION: Final = 1

FRONTEND_URL: Final = "/energy_hub_static"
PANEL_FILENAME: Final = "energy-hub-panel.js"
BADGE_FILENAME: Final = "energy-hub-badge.js"
PANEL_URL_PATH: Final = "energy-hub"
PANEL_ICON: Final = "mdi:solar-power-variant"
PANEL_ICON_HOME: Final = "mdi:home-lightning-bolt-outline"
PANEL_TITLE: Final = "Energy"

EVENT_ALERT: Final = f"{DOMAIN}_alert"

# Notify Hub (juju35/ha-notify-hub): its single notify entity, used for the alerts when no `notify:` is set.
NOTIFY_HUB: Final = "notify.notify_hub"
