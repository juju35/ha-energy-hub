# ha-energy-hub

<!-- ha-marketplace:exclude-start -->
[![Marketplace](https://img.shields.io/badge/Marketplace-Custom-41BDF5.svg)](https://www.home-assistant.io/integrations/marketplace/)
[![HACS Validation](https://github.com/juju35/ha-energy-hub/actions/workflows/hacs.yml/badge.svg)](https://github.com/juju35/ha-energy-hub/actions/workflows/hacs.yml)
[![Validate](https://github.com/juju35/ha-energy-hub/actions/workflows/validate.yml/badge.svg)](https://github.com/juju35/ha-energy-hub/actions/workflows/validate.yml)
[![Lint](https://github.com/juju35/ha-energy-hub/actions/workflows/lint.yml/badge.svg)](https://github.com/juju35/ha-energy-hub/actions/workflows/lint.yml)
[![Release](https://img.shields.io/github/v/release/juju35/ha-energy-hub)](https://github.com/juju35/ha-energy-hub/releases/latest)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](https://github.com/juju35/ha-energy-hub/blob/main/LICENSE)
[![User guide](https://img.shields.io/badge/User%20guide-read-ef9f27?logo=readthedocs&logoColor=white)](https://juju35.github.io/homeassistant-projects/projects/ha-energy-hub/manual/)
[![Buy Me a Coffee](https://img.shields.io/badge/Buy%20Me%20a%20Coffee-FFDD00?logo=buymeacoffee&logoColor=black)](https://buymeacoffee.com/julienstep9)
<!-- ha-marketplace:exclude-end -->

<p align="center"><img src="https://raw.githubusercontent.com/juju35/ha-energy-hub/main/custom_components/energy_hub/brand/icon.png" alt="Energy Hub" width="120"></p>

<p align="center">💛 <b>Free and open source.</b> Support my work with a coffee or a <a href="https://github.com/juju35/ha-energy-hub">star on GitHub ⭐</a><br>
<a href="https://buymeacoffee.com/julienstep9"><img src="https://cdn.buymeacoffee.com/buttons/v2/default-yellow.png" alt="Buy Me a Coffee" height="36"></a></p>

A Home Assistant integration that adds an **Energy Hub** panel to the sidebar for the energy of your home, **with or without solar panels**: what your panels produce, what your home uses (electricity, water, gas, heating), what it costs, when to run your appliances and how much you save.

It works with the solar, battery and meter integrations you already have and finds them by itself: install it, and the panel fills in.

<p align="center"><a href="https://juju35.github.io/homeassistant-projects/projects/ha-energy-hub/manual/"><img src="https://img.shields.io/badge/%F0%9F%93%96%20Read%20the%20user%20guide-ef9f27?style=for-the-badge" alt="Read the user guide" height="36"></a></p>
<p align="center"><b>New to Energy Hub?</b> The <a href="https://juju35.github.io/homeassistant-projects/projects/ha-energy-hub/manual/">user guide</a> walks you through installing, checking the detection and completing your setup, step by step.</p>

[![Open your Home Assistant instance and open a repository inside the Marketplace.](https://my.home-assistant.io/badges/hacs_repository.svg)](https://my.home-assistant.io/redirect/marketplace_repository/?owner=juju35&repository=ha-energy-hub&category=integration)

<img src="https://raw.githubusercontent.com/juju35/ha-energy-hub/main/screenshots/light-overview.png" alt="Energy Hub overview" width="640">

> [!NOTE]
> No solar panels? Energy Hub shows a [view of its own](#without-solar-panels): price, budget, standby, meters, heating. To try the solar screens, turn on the **demo mode**.
> The detection profiles are still **beta**: they were written from each integration's documentation. If you own one of the supported devices, please [tell us if it works](https://github.com/juju35/ha-energy-hub/issues/new?template=profile_validation.md).

## Features

A ready-made sidebar panel (no dashboard to build), with these tabs in a home with solar panels:

| Tab | What you see |
|---|---|
| **Overview** | Live energy flow (solar, home, batteries, grid, large consumers), today's self-consumption, savings and losses, production chart over a day (power, or kWh hour by hour), 7 days, 30 days or 12 months, current alerts |
| **Production** | Panel performance, yield of each panel on a roof drawing, string comparison, 12 months against expected |
| **Batteries** | All your batteries, any brand: charge, autonomy, health over time, and the cells as a heat map |
| **Losses** | Where the production goes: clipping, shading, soiling, export limitation, with their causes and events |
| **Finances** | Payback date, gains so far, bill with and without solar, a comparison of the EDF offers on your real usage, the [contracts](#electricity-contracts), and the [simulator](#simulator) |
| **Heating** | The [7 days ahead](#heating) and two winters compared, when the heating is measured |
| **Planner** | The [best moment](#planner) of each machine in the 24 hours ahead, once a price is known |
| **Uses** | The [journal of uses](#uses) and the machines, for administrators |
| **Settings** | [Modules](#choosing-the-tabs), detected sources, installation layout, configuration checks, tariffs, prices and budgets, a switch per alert, the YAML to copy, **Energy flow** (the view the Overview opens on: detailed or compact), **Live refresh** (how often the powers of the Overview are updated while the panel is open: 2, 5, 10 or 30 s), and **Header on phones** (Normal, or Tall: 118 px, with the scene under the title) |

And also:

- An **illustrated header** that follows the moment (sun, clouds, battery level, tariff period, tense grid, alerts) and the tab: solar field, batteries, stacks of coins, a jar per energy, meters, boiler and tank, tariff clock…
- **Automatic detection** from the Energy dashboard and 28 integration profiles; YAML to override anything
- **Loss detection** using proven PV monitoring methods (see [How it works](#how-it-works))
- **Large consumers** (EV charger, heat pump, water heater…) shown apart, each with its own tariff if needed; the devices counted inside one of them in the Energy dashboard (*upstream device*) are drawn under it, and each tells the share of its energy the sun gave today
- **Past days rebuilt** from the recorder's long-term statistics, so the gains and the payback start from your real history, not from the day Energy Hub was added
- **Expected production** from what Home Assistant already knows (irradiance sensor, solar forecast or weather), no extra cloud call
- **31 [sensors](#sensors)** and 2 binary sensors, each added once the home has what it shows, an [action](#best-time) that finds the cheapest moment, an `energy_hub_alert` **event** and **notifications** (through [Notify Hub](https://github.com/juju35/ha-notify-hub) if installed)
- A **sidebar badge** with the number of alerts
- **Demo mode** with a simulated installation and more than a year of history
- Available in 22 languages

### Choosing the tabs

With solar panels and a water or gas meter, the **Meters** tab (below) shows by itself. In **Settings → Modules**, an administrator chooses the tabs of the panel for everyone: a switch per tab, and their order by the handle (dragged, or ↑ ↓ from the keyboard) and the arrows of each group.

- With solar panels, **Consumption** and **Budget** can be added: they count the energy bought from the grid, not all the home uses.
- Overview and Settings always stay. Hiding a tab stops neither its measurements nor its alerts; when Losses is hidden, the bell opens **Settings → Alerts**.
- **Restore automatic tabs** goes back to the tabs of what was detected.

### Without solar panels

When no solar source is found, the panel shows what matters in a home that only buys its electricity. Production, Losses and Finances leave their place to:

| Tab | What you see |
|---|---|
| **Overview** | Live flow from the grid to what draws the most, with the price of the kWh and the next off-peak hours; whether it is a good moment to run an appliance, the machines at work; cost of the day, forecast of the month, standby use, Tempo colour of tomorrow; advice when waiting saves money; the day hour by hour under its tariff and EcoWatt periods |
| **Consumption** | What uses electricity, with its solar share and the devices inside a consumer, 7 days hour by hour, the standby use of each night and since when it went up |
| **Budget** | Electricity, water, gas and tank in one month, each against its budget and a year ago; the **water bills** of Veolia Compteur (instalments, last bill, price really paid), for administrators only; where the money goes and where to save; this year against the last one, with a CSV export; the **monthly report**; the comparison of the EDF offers; the [contracts](#electricity-contracts); the [simulator](#simulator) |
| **Meters** | Apparent power, tariff period, contract and whether the subscribed power fits; then the index, use and cost of each electricity, water and gas meter, and with two meters in a row what the home, the controllable loads and the export each count; the last 24 hours of the water and its use per person, the gas by outdoor temperature; the **statistics** of the water and the gas by week, month and year, with their averages, records and changes (also in a home with solar panels, with the power fed into the grid) |
| **Heating**, **Planner**, **Uses** | See below |

Each part shows only when its entities exist, and everything stays in kWh until a price is known. `view: home` or `view: solar` in YAML forces one view or the other. Batteries keeps its tab when there is a battery without panels.

<img src="https://raw.githubusercontent.com/juju35/ha-energy-hub/main/screenshots/light-home-overview.png" alt="Energy Hub overview without solar panels" width="640">

### Heating

What the heating will use over the 7 days ahead, in kWh and in money, learnt from your own past days: gas meter, heat pump, electric radiators (`kind: heating`) or tank. The forecast of the weather entity gives the cold, the wind and the sun. Below, this winter against the last one **at the same weather**, so a mild winter does not pass for a saving. With an oil, pellet or propane [tank](#a-heating-tank), what is left, when it will be empty and before which day to order.

### Planner

The price of the 24 hours ahead, the solar surplus and the tense hours of the grid, then the best moment of each machine and what it saves compared with starting now. Prices come from your contract, or from an entity that gives hourly or quarter-hour prices (`price_forecast`). A water heater or an EV charger is timed at the power it was measured at while running, or at its `power_kw` until then. An appliance listed under [`surplus:`](#share-the-solar-surplus) shows here too.

### Simulator

In Budget (in Finances with panels): *what if I had 3 kWp of panels, a 5 kWh battery, another contract?* Your last 12 months are replayed half hour by half hour, and the answer says what you would save a year, where it comes from and in how many years it is paid back. The sun is an estimate: count 15 % either way.

### Uses

Showers, baths, meals, laundry: recognised from the meters and the metering plugs, with their duration, litres, kWh and cost.

> [!IMPORTANT]
> A journal of uses tells when people are home. It is **off** until an administrator turns it on, only administrators see it, it stays on your Home Assistant and feeds no sensor and no notification. It has no time limit; a use, or all of them, can be deleted, and removing the integration deletes the whole journal.

- **Machines**: the cycle going on beside the programme it follows, with the time left; the month of each machine and its cost per cycle. The programmes are learnt from the power, you only name them.
- **Appliances without a metering plug**: recognised on the main meter when it reports at least every 45 seconds. One seen 5 times on 3 days is proposed for naming. These are estimates, checked against your plugs; under 150 W or with a power that varies (heat pump, car), an appliance needs a metering plug.

## Supported integrations

<p align="center">
<a href="https://www.home-assistant.io/integrations/enphase_envoy"><img src="https://brands.home-assistant.io/enphase_envoy/icon.png" alt="Enphase" height="40"></a>
<a href="https://github.com/wlcrs/huawei_solar"><img src="https://brands.home-assistant.io/huawei_solar/icon.png" alt="Huawei Solar" height="40"></a>
<a href="https://www.home-assistant.io/integrations/solaredge"><img src="https://brands.home-assistant.io/solaredge/icon.png" alt="SolarEdge" height="40"></a>
<a href="https://www.home-assistant.io/integrations/fronius"><img src="https://brands.home-assistant.io/fronius/icon.png" alt="Fronius" height="40"></a>
<a href="https://www.home-assistant.io/integrations/sma"><img src="https://brands.home-assistant.io/sma/icon.png" alt="SMA" height="40"></a>
<a href="https://www.home-assistant.io/integrations/powerwall"><img src="https://brands.home-assistant.io/powerwall/icon.png" alt="Tesla Powerwall" height="40"></a>
<a href="https://www.home-assistant.io/integrations/indevolt"><img src="https://brands.home-assistant.io/indevolt/icon.png" alt="Indevolt" height="40"></a>
<a href="https://www.home-assistant.io/integrations/victron_gx"><img src="https://brands.home-assistant.io/victron_gx/icon.png" alt="Victron" height="40"></a>
<a href="https://github.com/Phil-0805/hoymiles-home-assistant"><img src="https://raw.githubusercontent.com/juju35/ha-energy-hub/main/images/hoymiles.png" alt="Hoymiles" height="40"></a>
<a href="https://www.home-assistant.io/integrations/forecast_solar"><img src="https://brands.home-assistant.io/forecast_solar/icon.png" alt="Forecast.Solar" height="40"></a>
<a href="https://github.com/damien51/ha-veolia-compteur"><img src="https://raw.githubusercontent.com/juju35/ha-energy-hub/main/images/veolia_compteur.png" alt="Veolia Compteur" height="40"></a>
</p>

Each integration below is detected automatically.

| Integration | Solar | Grid / home | Battery | Extra |
|---|---|---|---|---|
| <img src="https://raw.githubusercontent.com/juju35/ha-energy-hub/main/images/enphase_envoy.png" alt="" width="16"> [Enphase Envoy](https://www.home-assistant.io/integrations/enphase_envoy) | ✓ | ✓ | ✓ | micro-inverters |
| <img src="https://raw.githubusercontent.com/juju35/ha-energy-hub/main/images/huawei_solar.png" alt="" width="16"> [Huawei Solar](https://github.com/wlcrs/huawei_solar) | ✓ | ✓ | ✓ | strings, optimizers, battery modules |
| <img src="https://raw.githubusercontent.com/juju35/ha-energy-hub/main/images/solaredge.png" alt="" width="16"> [SolarEdge](https://www.home-assistant.io/integrations/solaredge) | ✓ | ✓ | ✓ | |
| <img src="https://raw.githubusercontent.com/juju35/ha-energy-hub/main/images/solaredge.png" alt="" width="16"> [SolarEdge Modbus Multi](https://github.com/WillCodeForCats/solaredge-modbus-multi) | ✓ | ✓ | ✓ | battery health |
| <img src="https://raw.githubusercontent.com/juju35/ha-energy-hub/main/images/fronius.png" alt="" width="16"> [Fronius](https://www.home-assistant.io/integrations/fronius) | ✓ | ✓ | ✓ | strings |
| <img src="https://raw.githubusercontent.com/juju35/ha-energy-hub/main/images/sma.png" alt="" width="16"> [SMA Solar](https://www.home-assistant.io/integrations/sma) | ✓ | ✓ | ✓ | strings |
| <img src="https://raw.githubusercontent.com/juju35/ha-energy-hub/main/images/solax.png" alt="" width="16"> [Solax Modbus](https://github.com/wills106/homeassistant-solax-modbus) (SolaX, Growatt, Sofar, Solis, AlphaESS, Qcells…) | ✓ | ✓ | ✓ | strings, battery health |
| <img src="https://raw.githubusercontent.com/juju35/ha-energy-hub/main/images/solarman.png" alt="" width="16"> [Solarman](https://github.com/davidrapan/ha-solarman) (Deye, Sunsynk, Sol-Ark…) | ✓ | ✓ | ✓ | strings, battery modules |
| [FoxESS Modbus](https://github.com/nathanmarlor/foxess_modbus) (H1, H3, KH, AC…) | ✓ | ✓ | ✓ | strings, battery health |
| [Victron GX](https://www.home-assistant.io/integrations/victron_gx) | ✓ | ✓ | ✓ | MPPT trackers, battery health |
| <img src="https://raw.githubusercontent.com/juju35/ha-energy-hub/main/images/tesla.png" alt="" width="16"> [Tesla Powerwall](https://www.home-assistant.io/integrations/powerwall) | ✓ | ✓ | ✓ | |
| <img src="https://raw.githubusercontent.com/juju35/ha-energy-hub/main/images/hoymiles.png" alt="" width="16"> [Hoymiles S-Miles Home](https://github.com/Phil-0805/hoymiles-home-assistant) (HiBattery…) | ✓ | ✓ | ✓ | micro-inverters |
| [OpenDTU / AhoyDTU](https://github.com/tbnobody/OpenDTU) (MQTT) | ✓ | | | micro-inverters |
| <img src="https://raw.githubusercontent.com/juju35/ha-energy-hub/main/images/anker.png" alt="" width="16"> [Anker Solix](https://github.com/thomluther/ha-anker-solix) | ✓ | ✓ | ✓ | |
| <img src="https://raw.githubusercontent.com/juju35/ha-energy-hub/main/images/ecoflow.png" alt="" width="16"> [EcoFlow Cloud](https://github.com/tolwi/hassio-ecoflow-cloud) | ✓ | ✓ | ✓ | battery health |
| <img src="https://raw.githubusercontent.com/juju35/ha-energy-hub/main/images/zendure.png" alt="" width="16"> [Zendure](https://github.com/Zendure/Zendure-HA) | ✓ | ✓ | ✓ | battery modules: charge, power, temperature, voltage and cell spread |
| <img src="https://raw.githubusercontent.com/juju35/ha-energy-hub/main/images/marstek.png" alt="" width="16"> [Marstek Local API](https://github.com/jaapp/ha-marstek-local-api) | | ✓ | ✓ | |
| <img src="https://raw.githubusercontent.com/juju35/ha-energy-hub/main/images/beem.png" alt="" width="16"> [Beem Energy](https://github.com/CharlesP44/Beem_Energy) | ✓ | | ✓ | |
| <img src="https://raw.githubusercontent.com/juju35/ha-energy-hub/main/images/indevolt.png" alt="" width="16"> [Indevolt](https://www.home-assistant.io/integrations/indevolt) (also the [custom integration](https://github.com/INDEVOLT/homeassistant-indevolt)) | ✓ | ✓ | ✓ | strings |
| <img src="https://raw.githubusercontent.com/juju35/ha-energy-hub/main/images/bms_ble.png" alt="" width="16"> [BLE Battery Management](https://github.com/patman15/BMS_BLE-HA) (JK, JBD, Daly…) | | | ✓ | **cells** |
| <img src="https://raw.githubusercontent.com/juju35/ha-energy-hub/main/images/zha.png" alt="" width="16"> [ZLinky](https://www.home-assistant.io/integrations/zha) (ZHA) | | ✓ | | Linky meter |
| <img src="https://raw.githubusercontent.com/juju35/ha-energy-hub/main/images/teleinfo.png" alt="" width="16"> [Teleinfo](https://www.home-assistant.io/integrations/teleinfo) | | ✓ | | Linky meter |
| <img src="https://raw.githubusercontent.com/juju35/ha-energy-hub/main/images/tasmota.png" alt="" width="16"> [Denky D4](https://github.com/hallard/Denky-D4) ([Tasmota](https://www.home-assistant.io/integrations/tasmota) Teleinfo) | | ✓ | | Linky meter |
| <img src="https://raw.githubusercontent.com/juju35/ha-energy-hub/main/images/forecast_solar.png" alt="" width="16"> [Forecast.Solar](https://www.home-assistant.io/integrations/forecast_solar) | forecast | | | |
| <img src="https://raw.githubusercontent.com/juju35/ha-energy-hub/main/images/solcast_solar.png" alt="" width="16"> [Solcast PV Forecast](https://github.com/BJReplay/ha-solcast-solar) | forecast | | | |
| <img src="https://raw.githubusercontent.com/juju35/ha-energy-hub/main/images/tarif_edf.png" alt="" width="16"> [Tarif EDF](https://github.com/delphiki/hass-tarif-edf) | | tariff | | contract, price now, Tempo colour |
| <img src="https://raw.githubusercontent.com/juju35/ha-energy-hub/main/images/edf_offres_marche.png" alt="" width="16"> [EDF Offres de marché](https://github.com/Melvilh/ha-edf-offres-marche) | | tariff | | contract (Zen Online, Zen Fixe, Zen Week-End, Vert Électrique…), prices, subscription |
| <img src="https://raw.githubusercontent.com/juju35/ha-energy-hub/main/images/rtetempo.png" alt="" width="16"> [RTE Tempo](https://github.com/hekmon/rtetempo) | | tariff | | Tempo colour |
| [EDF Zen Flex](https://github.com/AuroreVgn/edf-zen-flex) | | tariff | | eco / sobriety day |
| [My EcoWatt by RTE](https://github.com/kamaradclimber/rte-ecowatt), [EcoWatt](https://github.com/adetante/ha-ecowatt), [MyElectricalData](https://github.com/MyElectricalData/myelectricaldata_import) (MQTT) | | | | EcoWatt: tense hours of the grid (view without solar) |
| [Linky](https://github.com/bokub/ha-linky), or another grid meter of the [Energy dashboard](https://www.home-assistant.io/docs/energy/) known by its statistics only | | | | daily use and cost, a day late (view without solar) |
| Water and gas meters of the [Energy dashboard](https://www.home-assistant.io/docs/energy/) | | | | index, daily use, cost (view without solar) |
| <img src="https://raw.githubusercontent.com/juju35/ha-energy-hub/main/images/veolia_compteur.png" alt="" width="16"> [Veolia Compteur](https://github.com/damien51/ha-veolia-compteur) (with its statistics in the Energy dashboard) | | | | water index, forecasts of the month and the year, leak, high use, absence and overdue reading alerts, bills and instalments, synchronisation |
| Any weather station with an irradiance sensor (<img src="https://raw.githubusercontent.com/juju35/ha-energy-hub/main/images/ecowitt.png" alt="" width="16"> [Ecowitt](https://www.home-assistant.io/integrations/ecowitt), <img src="https://raw.githubusercontent.com/juju35/ha-energy-hub/main/images/weatherflow.png" alt="" width="16"> [WeatherFlow](https://www.home-assistant.io/integrations/weatherflow)…) | irradiance | | | |
| Any <img src="https://raw.githubusercontent.com/juju35/ha-energy-hub/main/images/home_assistant.png" alt="" width="16"> [weather](https://www.home-assistant.io/integrations/weather) entity (Météo-France, Met.no, OpenWeatherMap…) | cloud cover | | | |

**Not in the list?** Anything set up in the **Energy dashboard** is picked up too, and anything else can be given in [YAML](#yaml). When a value is missing (battery health, cycles, kWp…), Energy Hub estimates it and marks it as estimated in the panel.

## Prerequisites

- Home Assistant 2024.12 or later
- A solar production sensor or a grid meter (or the demo mode)
- Recommended: the Energy dashboard set up, a grid meter, a solar forecast integration and the orientation of your panels (`planes:` in YAML)

<!-- ha-marketplace:exclude-start -->
## Installation

### Via the Marketplace (recommended)

Click the button below to add the repository directly:

[![Add to the Marketplace](https://my.home-assistant.io/badges/hacs_repository.svg)](https://my.home-assistant.io/redirect/marketplace_repository/?owner=juju35&repository=ha-energy-hub&category=integration)

Then click **Install** and restart Home Assistant.

Or manually:

1. Open **Settings → Marketplace → Add from link** (top right; this needs a GitHub account connected)
2. Add `https://github.com/juju35/ha-energy-hub` — Type: **Integration**
3. Open **Energy Hub** and click **Install**
4. Restart Home Assistant

The panel comes with the integration: there is no dashboard resource to add. After an update, restart Home Assistant and refresh the browser.

### Manual

Copy `custom_components/energy_hub/` to `/config/custom_components/energy_hub/`, then restart Home Assistant.
<!-- ha-marketplace:exclude-end -->

## Configuration

### From the UI

**Settings → Devices & services → Add integration → Energy Hub**. There is nothing to fill in: the installation is detected. The options let you turn on the **demo mode** or hide the sidebar panel.

### YAML

YAML is **optional**: use it to complete or correct what was detected. It wins over the detection, except for the entity of each role and the roof planes, strings and panels you save in the panel's **Settings** tab, which win over YAML. For the prices of water and gas, the budgets and the people in the home, YAML wins and the panel completes it.

- Put the `energy_hub:` block in your `configuration.yaml` (or in a [package](https://www.home-assistant.io/docs/configuration/packages/)), never inside `custom_components/`.
- It is read **at startup only**: check the configuration, then **restart** Home Assistant.
- The **Settings** tab of the panel shows the YAML matching what was detected, ready to copy.
- Step by step: [Complete your setup](https://juju35.github.io/homeassistant-projects/projects/ha-energy-hub/manual/complete-setup/) in the user guide.

A good start, to get accurate expected production and losses:

```yaml
energy_hub:
  planes:                 # one per roof side
    - kwp: 3.28
      tilt: 30            # degrees from horizontal
      azimuth: 190        # degrees, 180 = south
  inverter_max_kw: 4.2    # inverter AC maximum (for clipping)
  tariff:
    import: 0.2016        # price per kWh bought, or an entity: input_number.my_price
    export: 0.04          # price per kWh sold, or an entity too
  installation:           # for the payback
    cost: 9800
    commissioned: 2023-04-12
```

| Key | What it is for |
|---|---|
| `demo`, `show_panel` | Simulated installation (without solar with `view: home`); show or hide the panel |
| `view` | `auto` (default), `solar` or `home` (without solar panels) |
| `budget` | Budget of a month: electricity alone, or one per energy and in total |
| `contracts` | [Electricity contracts](#electricity-contracts) paid by instalments: home, controllable loads, separate meter, feed-in. Also in **Settings → Tariffs** |
| `occupants` | People in the home, for the water per person |
| `billing_start_day` | The day of the month your bill starts on, 1 to 28: costs, forecast, budget and uses of the month going on run from it (1, the calendar month, by default). Also in **Settings → Tariffs** |
| `planes` | Size and orientation of each roof side |
| `inverter_max_kw`, `export_limit_kw` | Inverter maximum and grid feed-in limit |
| `entities` | Replace a detected sensor (solar, grid, home, forecast, irradiance, prices, EcoWatt, water and gas meters, outdoor temperature) |
| `batteries` | Add or complete batteries (charge, power, capacity, health, cells…) |
| `consumers` | Large consumers shown apart, with their own price or meter |
| `panels`, `strings` | Panel or string inputs no profile finds |
| `ignore` | Entities never to read (double count, unused input…) |
| `tariff` | Prices, EDF contract (Base, HP/HC, Tempo, EJP, Zen…), offers to compare, prices of water and gas |
| `weather` | Weather entity used for cloud cover |
| `installation` | Cost, subsidy and date, for the payback |
| `tank` | Heating oil, pellet or propane [tank](#a-heating-tank) |
| `surplus` | Appliances [switched with the solar surplus](#share-the-solar-surplus) |
| `mute_alerts` | Alerts never raised, by [kind](#events) |
| `notify` | Where alerts are sent |

<details>
<summary>Full example with every key</summary>

```yaml
energy_hub:
  demo: false                     # simulated installation, to try the panel
  show_panel: true
  view: auto                      # auto, solar, or home (without solar panels)
  budget:                         # of a month, subscription included; a plain number is the electricity's
    electricity: 170
    water: 45
    gas: 60
    # tank: 90                    # the fuel of the heating tank, as it burns
    total: 290                    # all energies
  contracts:                      # electricity contracts paid by instalments
    year_start: "01-01"           # month-day the contract year starts on (the first bill of the year by default)
    home:
      subscription: 144           # per year; left out with an EDF contract, whose subscription is known
      instalment: 50              # per month
    after_home:                   # the consumers with solar_after_home
      subscription: 96
      instalment: 90
    separate:                     # the consumers with separate_meter
      instalment: 40
    export:                       # what is sold: the instalment is what you receive
      instalment: 25
      year_start: "04-01"         # when a contract has a year of its own
  occupants: 4
  billing_start_day: 15           # billed from the 15th to the 14th
  planes:                         # one per roof side; drives the expected production and the losses
    - kwp: 3.28
      tilt: 30                    # degrees from horizontal
      azimuth: 190                # degrees, 180 = south
  inverter_max_kw: 4.2            # AC maximum: plateaus at this level are clipping
  export_limit_kw: 4.5            # grid feed-in limit: plateaus at this level are limitation
  entities:                       # override a detected role
    pv_power: sensor.inverter_input_power
    pv_energy: sensor.inverter_total_yield
    grid_power: sensor.linky_power          # positive when importing
    grid_import_energy: sensor.linky_index
    grid_export_energy: sensor.linky_injection
    load_power: sensor.home_power
    forecast_power: sensor.solcast_power_now
    forecast_energy_today: sensor.solcast_forecast_today
    irradiance: sensor.solar_radiation      # W/m², horizontal
    export_price: sensor.current_sell_price # live price per kWh sold (tariff.export is the fallback)
    ecowatt: [sensor.ecowatt_day_0, sensor.ecowatt_day_1]   # one per day, today first (detected)
    water_meter: sensor.water_index         # total of the meter (detected with the Energy dashboard)
    gas_meter: sensor.gas_index
    outdoor_temperature: sensor.garden_temperature   # default: the weather entity's
    price_forecast: sensor.electricity_prices        # hourly or quarter-hour prices ahead
    forecast_energy_tomorrow: sensor.solcast_forecast_tomorrow
  batteries:                      # one key per battery, any brand
    house:
      name: House
      soc: sensor.battery_state_of_capacity
      power: sensor.battery_charge_discharge_power
      power_sign: charge_positive # or discharge_positive
      # charge_power: sensor.battery_charging        # instead of power, when the battery
      # discharge_power: sensor.battery_discharging  # gives two sensors, one per direction
      capacity_kwh: 15            # fixed capacity, or read from a sensor:
      # capacity: sensor.battery_capacity           # kWh, Wh or MWh
      # remaining_energy: sensor.battery_kwh_remaining   # capacity = energy left / charge
      reserve: 10                 # % kept, left out of the autonomy
      soh: sensor.battery_soh
      cycles: sensor.battery_cycles
      temperature: sensor.battery_temperature
      cells: sensor.jk_bms_cell_voltage_*   # cell voltage sensors (wildcard)
      cell_temperatures: sensor.jk_bms_cell_temperature_*
      cells_per_module: 16        # draws the cells as modules × cells
      coupling: dc                # dc (hybrid inverter) or ac; guessed by default
  consumers:                      # large consumers (the Energy dashboard's devices are detected)
    wallbox:
      name: EV charger
      power: sensor.wallbox_power           # or energy: sensor.wallbox_energy
      kind: ev_charger            # ev_charger, heat_pump, climate, heating, water_heater, other
      power_kw: 7.4               # what it draws while running, for the Planner until its power sensor told
    heat_pump:
      name: Heat pump
      energy: sensor.heat_pump_energy
      import_price: 0.24          # its own price per kWh, or an entity (default: the contract's)
      separate_meter: true        # on its own meter: no solar, outside the main contract
      # solar_after_home: true    # instead: two meters in a row, only the solar the home leaves reaches it
  panels:                         # panels / micro-inverter inputs no profile finds, or roof positions
    - name: TM 1
      power: sensor.solar_tm_l2000m_pv1_power
      position: {row: 1, col: 1}  # optional 1-based row (1–12) and col (1–48) on the roof
    - name: TM 2
      voltage: sensor.tm_pv2_voltage        # or voltage × current
      current: sensor.tm_pv2_current
      kwp: 0.5                    # optional
    - name: Shelly × 2            # a shared meter drawn across several cells, counted once
      power: sensor.shelly_panneaux_channel_1_power
      kwp: 0.85
      panels: 2                   # group size (1–48); use system: with several systems
      position: {row: 2, col: 1}
  strings:                        # string / MPPT inputs, same keys as panels
    - name: MPPT 1
      power: sensor.inverter_pv1_power
      count_in_total: true        # add it to the solar total when pv_power does not include it
  ignore:                         # entities never read
    - sensor.zendure_ac_input
  tariff:
    import: 0.2016                # price per kWh bought, or an entity, when no contract is known
    export: 0.04                  # price per kWh sold, or an entity, when no export_price entity is set
    currency: EUR
    contract: tempo               # base, hphc, tempo, ejp, zen_weekend, zen_weekend_hc, zen_flex
    kva: 9                        # subscribed power, 3 to 36 (contract, kva and offpeak: not needed with a price of your own)
    offpeak: "22:00-06:00"        # your off-peak hours, several ranges separated by commas
    price: sensor.tarif_actuel_tempo_9kva_ttc    # price now (detected with Tarif EDF)
    color: sensor.rte_tempo_couleur_actuelle     # Tempo colour, EJP or Zen Flex day (detected, except EJP)
    color_next: sensor.rte_tempo_prochaine_couleur   # the next one (detected)
    water:                        # or a plain number: the price of a m³
      subscription: 62.40         # per year
      tiers:                      # price of the first m³ of the year…
        - {up_to: 80, price: 3.90}
      price: 4.60                 # …and above the last tier; replaces the costs of the Energy dashboard
    gas:                          # or a plain number: the price of a unit of the meter
      subscription: 257.04
      price_kwh: 0.1056           # the bill's price
      kwh_per_m3: 11.2            # the factor on the bill (11.2 by default)
    offers:                       # change the built-in prices (needed for a kva EDF does not sell, such as 8), or add an offer to compare
      zen_weekend:
        prices: {week: 0.2285, weekend: 0.1710}
      my_supplier:
        name: My supplier
        kind: hphc                # base, hphc, tempo, ejp, weekend, weekend_hphc, flex
        subscription: 190.32      # per year
        prices: {hp: 0.205, hc: 0.155}
  weather: weather.home           # default: the first weather entity
  installation:                   # for the payback
    cost: 9800
    subsidy: 1140
    commissioned: 2023-04-12
    inverter_replacement_cost: 1400
    inverter_lifetime_years: 12
  tank:                           # heating oil, pellets or propane
    fuel: oil                     # oil (L), pellets (kg) or propane (kg)
    level: sensor.oil_tank_level  # in %, or in L / kg
    capacity: 2000                # L or kg
    reserve: 200                  # order before it goes under (a tenth of the capacity by default)
    price: 1.15                   # per L or kg
  surplus:                        # switched with the solar surplus, the most important first
    - entity: switch.water_heater
      power: 1.8                  # kW
      minutes: 30                 # shortest run (10 by default)
    - entity: switch.pool_pump
      power: 0.7
  mute_alerts: [refill]
  notify: notify.mobile_app_phone # default: Notify Hub when installed
```

Prices an added offer needs, by `kind` (an offer that lacks one is left out, with a warning in the log):

| `kind` | `prices` |
|---|---|
| `base` | `base` |
| `hphc` | `hp`, `hc` |
| `tempo` | `blue_hc`, `blue_hp`, `white_hc`, `white_hp`, `red_hc`, `red_hp` |
| `ejp` | `normal`, `peak` |
| `weekend` | `week`, `weekend` |
| `weekend_hphc` | `hp`, `hc`, `weekend` |
| `flex` | `eco_hp`, `eco_hc`, `sobriety_hp`, `sobriety_hc` |

</details>

Good to know:

- A YAML panel or string that reads the same sensor as a detected one just renames or positions it (without adding a second reading); a shared meter with `panels:` draws a group on the roof while counting its energy once; the others are added.
- An input that has never produced (nothing wired to it) is hidden until it does.
- If the YAML is invalid, the error shows in **Settings → System → Logs** (`Invalid config for 'energy_hub'`).

### Electricity contracts

When you pay the same instalment every month, only the year tells whether it is enough. Describe your contracts in **Settings → Tariffs → Electricity contracts**, or in YAML with `contracts:`, and a **Contracts** view opens in **Budget** and in **Finances**: a card for the home, the loads between two meters (`solar_after_home`, such as the German *SteuVE*), those on a separate meter and the feed-in.

- **Year**: what each contract used, base price included, against the instalments paid; month by month; what is to pay or to receive so far, and at the end of the year once the same months of last year are known; the consumers that cost the most.
- **Month**: what was used and what is expected, against the instalment.

A day without a reading of a contract counts on neither side: the view says how many. A contract settled on another date takes its own `year_start` in YAML: its card then says its dates, and no total is given. The subscriptions given here also count in the month of the **Budget**.

### A heating tank

`tank:` reads the level of an oil, pellet or propane tank. After two weeks, the Heating tab says when it will be empty and before which day to order to keep the `reserve`; an alert comes when that is less than 3 weeks away. Its fuel counts in the budget and the report as it burns, not when it is delivered.

### Share the solar surplus

`surplus:` lists the switches Energy Hub may turn on with what you would otherwise sell, the most important first. **Nothing is ever switched without this list.**

- An appliance starts once the surplus covers its `power` over the last four readings, and stops when the home draws from the grid instead, after at least `minutes`. The home battery is served first.
- Only what was started here is stopped here. What you switch on by hand is left alone; what you switch off by hand is not started again for an hour.
- After a restart, what was started is followed again, and a stop that did not get through is asked again until the switch is off.
- Only `switch` and `input_boolean` entities. Do not list an appliance that must not lose its power in the middle of a cycle.

### Your own profiles

If your setup is not detected (template sensors, a home-made integration…), you can write your own detection profile in **`/config/energy_hub/profiles/`**, in the same format as the built-in ones (`custom_components/energy_hub/profiles/*.yaml`). These files survive updates. Example, `/config/energy_hub/profiles/tm_l2000m.yaml`:

```yaml
name: TM-L2000M
platform: template
units:
  power: ['^solar_tm_l2000m_(pv\d)_power$']   # regex on the entity id; the group names the panel
```

A profile that works for an integration is welcome as a pull request.

### Sensors

| Sensor | Unit |
|---|---|
| Self-consumption, Self-sufficiency, Performance index | % |
| Solar energy today, Production losses today, Clipping today | kWh |
| Specific yield today | kWh/kWp |
| Battery fleet charge | % |
| Battery fleet power (positive when charging) | kW |
| Battery autonomy | h |
| Savings today | currency |
| Alerts (count, list in the `alerts` attribute) | |

These come as soon as the home has what they show:

| Sensor | Unit |
|---|---|
| Electricity price | currency/kWh |
| Price level (`cheap`, `normal`, `dear`) | |
| Next off-peak hours | date and time |
| Electricity cost today, this month, and forecast of the month | currency |
| Standby use | W |
| Solar surplus | kW |
| Solar forecast tomorrow | kWh |
| Soiling loss: the share of the production the dirt costs | % |
| Heating of the next 7 days | kWh |
| Heating tank: order before | date |
| Water today, gas today | unit of the meter |
| Water and gas: cost this month and forecast | currency |
| All energies forecast this month | currency |
| Binary sensors: water leak, off-peak hours | |

> [!TIP]
> **Soiling loss** is meant for a reminder to clean the panels, in an automation or as a level-based task of [Maintenance](https://github.com/juju35/ha-maintenance).

### Best time

`energy_hub.best_time` answers with the cheapest moment of the next 24 hours to run an appliance, from the price of each half hour, the solar surplus expected and EcoWatt:

```yaml
actions:
  - action: energy_hub.best_time
    data:
      duration: "02:30:00"
      energy: 1.2               # kWh over that time
      before: "07:00:00"        # optional
    response_variable: best
```

The answer gives `start`, `end`, `cost`, `cost_now`, `saving`, `solar_kwh` and `tense` (whether the grid is tense then); `start` is empty when nothing fits before the time given.

### Events

`energy_hub_alert` is fired when an alert appears, once a day at most (an error that lasts, again after a day), with `kind` (`clipping`, `string_lagging`, `shading`, `soiling`, `cell_drift`, `battery_exchange`, `leak`, `refill`, `long_flow`, `unusual_water`, `suspected_leak`, `high_use`, `away_use`, `late_reading`, `unusual_gas`, `heating_drift`, `tank`, `budget`, `standby`, `scarce_day`, `power`, `laundry`, `appliance_drift`, `stale`), `severity` and the details.

The same alerts are sent as notifications in Home Assistant's language: to `notify:` when set, otherwise through [Notify Hub](https://github.com/juju35/ha-notify-hub) when installed. Nothing is sent in demo mode.

## Screenshots

| Light | Dark |
|---|---|
| <img src="https://raw.githubusercontent.com/juju35/ha-energy-hub/main/screenshots/light-overview.png" alt="overview" width="480"> | <img src="https://raw.githubusercontent.com/juju35/ha-energy-hub/main/screenshots/dark-overview.png" alt="overview dark" width="480"> |
| <img src="https://raw.githubusercontent.com/juju35/ha-energy-hub/main/screenshots/light-overview-mobile.png" alt="overview on a phone" width="240"> | <img src="https://raw.githubusercontent.com/juju35/ha-energy-hub/main/screenshots/dark-overview-mobile.png" alt="overview on a phone dark" width="240"> |
| <img src="https://raw.githubusercontent.com/juju35/ha-energy-hub/main/screenshots/light-phone-tall.png" alt="tall header on a phone" width="240"> | <img src="https://raw.githubusercontent.com/juju35/ha-energy-hub/main/screenshots/dark-phone-tall.png" alt="tall header on a phone dark" width="240"> |
| <img src="https://raw.githubusercontent.com/juju35/ha-energy-hub/main/screenshots/light-overview-30d.png" alt="overview 30 days" width="480"> | <img src="https://raw.githubusercontent.com/juju35/ha-energy-hub/main/screenshots/dark-overview-30d.png" alt="overview 30 days dark" width="480"> |
| <img src="https://raw.githubusercontent.com/juju35/ha-energy-hub/main/screenshots/light-flow-devices.png" alt="energy flow with the devices of a room under its meter" width="480"> | <img src="https://raw.githubusercontent.com/juju35/ha-energy-hub/main/screenshots/dark-flow-devices.png" alt="energy flow with the devices of a room under its meter, dark" width="480"> |
| <img src="https://raw.githubusercontent.com/juju35/ha-energy-hub/main/screenshots/light-production.png" alt="production" width="480"> | <img src="https://raw.githubusercontent.com/juju35/ha-energy-hub/main/screenshots/dark-production.png" alt="production dark" width="480"> |
| <img src="https://raw.githubusercontent.com/juju35/ha-energy-hub/main/screenshots/light-batteries.png" alt="batteries" width="480"> | <img src="https://raw.githubusercontent.com/juju35/ha-energy-hub/main/screenshots/dark-batteries.png" alt="batteries dark" width="480"> |
| <img src="https://raw.githubusercontent.com/juju35/ha-energy-hub/main/screenshots/light-cells.png" alt="cells" width="480"> | <img src="https://raw.githubusercontent.com/juju35/ha-energy-hub/main/screenshots/dark-cells.png" alt="cells dark" width="480"> |
| <img src="https://raw.githubusercontent.com/juju35/ha-energy-hub/main/screenshots/light-losses.png" alt="losses" width="480"> | <img src="https://raw.githubusercontent.com/juju35/ha-energy-hub/main/screenshots/dark-losses.png" alt="losses dark" width="480"> |
| <img src="https://raw.githubusercontent.com/juju35/ha-energy-hub/main/screenshots/light-finances.png" alt="finances" width="480"> | <img src="https://raw.githubusercontent.com/juju35/ha-energy-hub/main/screenshots/dark-finances.png" alt="finances dark" width="480"> |
| <img src="https://raw.githubusercontent.com/juju35/ha-energy-hub/main/screenshots/light-contracts.png" alt="contracts" width="480"> | <img src="https://raw.githubusercontent.com/juju35/ha-energy-hub/main/screenshots/dark-contracts.png" alt="contracts dark" width="480"> |
| <img src="https://raw.githubusercontent.com/juju35/ha-energy-hub/main/screenshots/light-settings.png" alt="settings" width="480"> | <img src="https://raw.githubusercontent.com/juju35/ha-energy-hub/main/screenshots/dark-settings.png" alt="settings dark" width="480"> |
| <img src="https://raw.githubusercontent.com/juju35/ha-energy-hub/main/screenshots/light-settings-modules.png" alt="settings modules" width="480"> | <img src="https://raw.githubusercontent.com/juju35/ha-energy-hub/main/screenshots/dark-settings-modules.png" alt="settings modules dark" width="480"> |
| <img src="https://raw.githubusercontent.com/juju35/ha-energy-hub/main/screenshots/light-settings-installation.png" alt="settings installation" width="480"> | <img src="https://raw.githubusercontent.com/juju35/ha-energy-hub/main/screenshots/dark-settings-installation.png" alt="settings installation dark" width="480"> |
| <img src="https://raw.githubusercontent.com/juju35/ha-energy-hub/main/screenshots/light-settings-alerts.png" alt="settings alerts" width="480"> | <img src="https://raw.githubusercontent.com/juju35/ha-energy-hub/main/screenshots/dark-settings-alerts.png" alt="settings alerts dark" width="480"> |
| <img src="https://raw.githubusercontent.com/juju35/ha-energy-hub/main/screenshots/light-settings-tariffs.png" alt="settings tariffs" width="480"> | <img src="https://raw.githubusercontent.com/juju35/ha-energy-hub/main/screenshots/dark-settings-tariffs.png" alt="settings tariffs dark" width="480"> |
| <img src="https://raw.githubusercontent.com/juju35/ha-energy-hub/main/screenshots/light-home-overview.png" alt="overview without solar" width="480"> | <img src="https://raw.githubusercontent.com/juju35/ha-energy-hub/main/screenshots/dark-home-overview.png" alt="overview without solar dark" width="480"> |
| <img src="https://raw.githubusercontent.com/juju35/ha-energy-hub/main/screenshots/light-home-overview-compact.png" alt="compact flow without solar" width="480"> | <img src="https://raw.githubusercontent.com/juju35/ha-energy-hub/main/screenshots/dark-home-overview-compact.png" alt="compact flow without solar dark" width="480"> |
| <img src="https://raw.githubusercontent.com/juju35/ha-energy-hub/main/screenshots/light-home-overview-mobile.png" alt="overview without solar on a phone" width="240"> | <img src="https://raw.githubusercontent.com/juju35/ha-energy-hub/main/screenshots/dark-home-overview-mobile.png" alt="overview without solar on a phone dark" width="240"> |
| <img src="https://raw.githubusercontent.com/juju35/ha-energy-hub/main/screenshots/light-home-consumption.png" alt="consumption without solar" width="480"> | <img src="https://raw.githubusercontent.com/juju35/ha-energy-hub/main/screenshots/dark-home-consumption.png" alt="consumption without solar dark" width="480"> |
| <img src="https://raw.githubusercontent.com/juju35/ha-energy-hub/main/screenshots/light-home-budget.png" alt="budget without solar" width="480"> | <img src="https://raw.githubusercontent.com/juju35/ha-energy-hub/main/screenshots/dark-home-budget.png" alt="budget without solar dark" width="480"> |
| <img src="https://raw.githubusercontent.com/juju35/ha-energy-hub/main/screenshots/light-home-meters.png" alt="meters without solar" width="480"> | <img src="https://raw.githubusercontent.com/juju35/ha-energy-hub/main/screenshots/dark-home-meters.png" alt="meters without solar dark" width="480"> |
| <img src="https://raw.githubusercontent.com/juju35/ha-energy-hub/main/screenshots/light-home-heating.png" alt="heating" width="480"> | <img src="https://raw.githubusercontent.com/juju35/ha-energy-hub/main/screenshots/dark-home-heating.png" alt="heating dark" width="480"> |
| <img src="https://raw.githubusercontent.com/juju35/ha-energy-hub/main/screenshots/light-home-planner.png" alt="planner" width="480"> | <img src="https://raw.githubusercontent.com/juju35/ha-energy-hub/main/screenshots/dark-home-planner.png" alt="planner dark" width="480"> |
| <img src="https://raw.githubusercontent.com/juju35/ha-energy-hub/main/screenshots/light-home-simulator.png" alt="simulator" width="480"> | <img src="https://raw.githubusercontent.com/juju35/ha-energy-hub/main/screenshots/dark-home-simulator.png" alt="simulator dark" width="480"> |
| <img src="https://raw.githubusercontent.com/juju35/ha-energy-hub/main/screenshots/light-home-usages.png" alt="journal of uses" width="480"> | <img src="https://raw.githubusercontent.com/juju35/ha-energy-hub/main/screenshots/dark-home-usages.png" alt="journal of uses dark" width="480"> |
| <img src="https://raw.githubusercontent.com/juju35/ha-energy-hub/main/screenshots/light-home-machines.png" alt="machines" width="480"> | <img src="https://raw.githubusercontent.com/juju35/ha-energy-hub/main/screenshots/dark-home-machines.png" alt="machines dark" width="480"> |
| <img src="https://raw.githubusercontent.com/juju35/ha-energy-hub/main/screenshots/light-home-settings-tariffs.png" alt="prices and budgets" width="480"> | <img src="https://raw.githubusercontent.com/juju35/ha-energy-hub/main/screenshots/dark-home-settings-tariffs.png" alt="prices and budgets dark" width="480"> |

## How it works

Every 30 seconds, Energy Hub reads your sensors, stores the readings locally (more than two years of history) and sends an updated view to the panel. Everything runs inside Home Assistant, with no cloud service.

| What | How |
|---|---|
| **Expected production** | Clear-sky model for each roof side, adjusted with the best source available: irradiance sensor, solar forecast, then weather cloud cover. The **performance index** compares measured and expected energy (IEC 61724-1). |
| **Clipping** | Production stuck at the inverter maximum while more was possible (PVAnalytics method). A plateau at the export limit counts as **limitation**. |
| **Soiling** | Slow drop of the performance index, reset by rain or cleaning (RdTools method). Needs 90 days. |
| **Degradation** | Year-on-year comparison (Jordan et al.). Needs two years. |
| **Shading** | A panel that produces less than the others at the same time on clear days, again and again. Needs 10 clear days. |
| **Mismatch** | A string or panel below 90 % of its peers for 3 days. Its peers are those of the same orientation (`tilt` and `azimuth`, within about 15°). |
| **Batteries** | Charge and autonomy of the whole fleet, health measured over large charges, cycles, efficiency, and how far the cells drift apart. |
| **Standby** | The lowest five minutes between 1:00 and 5:00 each night, and what each measured device drew then. |
| **Month forecast** | Spent so far, plus the average of the last 14 days for the days left and those without readings. |
| **Electricity read once a day** | Without solar panels, and without an entity for the grid: the statistics of the Energy dashboard's grid source (`linky:…` for example) are read each hour, the last 30 days again. A day not published yet is unknown, not zero: the forecast counts it at the average. The cost is the **total costs** statistic when there is one, else your contract's or your own price. A day told as one total has no hours: it is left out of the offer comparator. No power, standby or appliance recognition. |
| **Water and gas read once a day** | Meters known by the statistics of a supplier's integration, often days late. The comparisons keep the days published. Their cost is the **total costs** statistic chosen in the Energy dashboard, as the supplier counts it, unless a price is given here. The forecasts of Veolia Compteur replace the computed ones; its alerts keep the thresholds set in that integration. |
| **Statistics of the water and the gas** | The sums of the days known, back to the first statistic of the meter in Home Assistant, so they may differ from the official totals of the supplier. A period is compared when about 9 of its days out of 10 are known on both sides; the averages and records are those of the year. A subscription given here is spread over the days of the month, and a price given here counts for every past day. |
| **Cycles across a restart** | With the journal of uses on, the cycles going on are saved every minute in a file of their own, and go on after a restart of 15 minutes at most. When the plug has an energy sensor, its counter replaces the estimate made from the power, from its first step on; without one, nothing is added for the time Home Assistant was off. |
| **Totals of the supplier** | Veolia Compteur counts the month and the year itself; they are shown beside the sum of the days published, only while they are those of the current month. |
| **Water bills** | Read from Veolia Compteur when its option "Factures et mensualisation" is on, for administrators only: they are in no snapshot, sensor or history of Energy Hub. The entities of Veolia Compteur themselves stay visible to whoever can open them in Home Assistant. |
| **Past days** | Rebuilt once from the recorder's hourly statistics (solar, grid, batteries, water, gas) back to `commissioned`: daily totals for the Finances and Production tabs; a day Energy Hub recorded is never replaced, except the draw and cost of a grid meter known by its statistics only, published after the day. **Settings → Tariffs → History** runs it again. |
| **Large consumers** | They get their share of solar at each moment; on a separate meter, none, and their energy is priced at their own tariff; with `solar_after_home`, what the home leaves. The devices counted inside another one are shown under it only: they are in no total, since their energy is already in their parent's. The energy counters of a heat pump, a water heater or an EV charger (heating, hot water, the car that charges…) without a power sensor show in **Consumption** only. Their cost is their part from the grid at the mean price of their parent. |
| **Offer comparator** | A year of grid usage, per half hour, priced under each offer (off-peak hours, weekends, Tempo days…). EDF prices are built in and updated by release. |
| **Payback** | Self-consumed energy at the price you would have paid, plus exported energy at its selling price, projected with price rise, panel ageing and one inverter replacement. |

## Development

The panel source is split into ES modules under `src/energy-hub-panel/`, assembled by `npm run build` into `custom_components/energy_hub/frontend/energy-hub-panel.js` (not committed): build before the tests and the screenshots. A new module must be listed in `src/energy-hub-panel/index.js`.

```bash
npm ci && npm run build          # assembles the panel from src/
pip install -r requirements_test.txt && pytest
node --test test/*.test.mjs
python scripts/screenshots.py --refresh-fixture   # after a change of the demo or the snapshot (needs Home Assistant)
pip install playwright==1.64.1 pillow && playwright install chromium
python scripts/screenshots.py   # renders every tab, light and dark, into screenshots/
```

### Releasing

1. Bump the version in `custom_components/energy_hub/manifest.json`, `VERSION` in `const.py` and `ENERGY_HUB_PANEL_VERSION` in `src/energy-hub-panel/core.js`
2. Add a `## <version>` section at the top of [CHANGELOG.md](https://github.com/juju35/ha-energy-hub/blob/main/CHANGELOG.md)
3. Merge to `main`, then run the **Release** workflow by hand (`gh workflow run release.yml`): it creates the tag and the GitHub release

## Translations

The integration and the panel follow the language of Home Assistant. Currently supported:

| Language | Code |
|---|---|
| English | `en` |
| Français | `fr` |
| Deutsch | `de` |
| Español | `es` |
| Italiano | `it` |
| Nederlands | `nl` |
| Português (Portugal) | `pt` |
| Polski | `pl` |
| Српски | `sr` |
| Srpski (latinica) | `sr-Latn` |
| Română | `ro` |
| Dansk | `da` |
| Svenska | `sv` |
| Български | `bg` |
| Русский | `ru` |
| Українська | `uk` |
| Magyar | `hu` |
| Slovenčina | `sk` |
| Čeština | `cs` |
| Slovenščina | `sl` |
| Latviešu | `lv` |
| Ελληνικά | `el` |

Brazilian Portuguese (`pt-BR`) uses the European Portuguese texts.

Contributions for additional languages are welcome!

## License

[MIT](https://github.com/juju35/ha-energy-hub/blob/main/LICENSE)

## Support

If you find this project useful, you can support its development:

<a href="https://buymeacoffee.com/julienstep9"><img src="https://cdn.buymeacoffee.com/buttons/v2/default-yellow.png" alt="Buy Me a Coffee" height="50"></a>
