---
title: Complete your setup
order: 4
icon: mdiTuneVariant
subtitle: The details that make the figures accurate
---

Energy Hub works as soon as it finds a solar sensor or, without panels, a grid meter. A few details make its figures much more accurate. They are listed here **from the most useful to the least**: stop whenever you like.

> [!SUMMARY]
> Energy Hub already works. Each step below makes its figures more accurate — the roof first, then the inverter, the tariff and the installation cost. Without solar panels, go straight to [Without solar panels](#without-solar-panels). Do the first one or two, stop whenever you like.

## Panel or YAML?

| What | In the panel | In YAML |
|---|:---:|:---:|
| Sensor used for each role | ✓ **Settings → Sources → Entities** | ✓ `entities:` |
| Roof planes, strings, panels | ✓ **Settings → Sources** | ✓ `planes:`, `strings:`, `panels:` |
| Inverter maximum, export limit | | ✓ |
| Tariff and contract | | ✓ `tariff:` |
| Installation cost (payback) | | ✓ `installation:` |
| Batteries (when not detected) | | ✓ `batteries:` |
| Large consumers (when not in the Energy dashboard) | | ✓ `consumers:` |
| Monthly budget, view without solar | | ✓ `budget:`, `view:` |
| Notification target | | ✓ `notify:` |

What you save **in the panel** wins over YAML. To go back to YAML (or to the detection), empty the field or the list in the panel and save.

### Where to write the YAML

1. Open your `configuration.yaml` (in `/config/`, with the File editor or Studio Code Server add-on, for example).
2. Add an `energy_hub:` block at the top level, next to `default_config:`. Only write the keys you need.
3. Go to **Developer tools → YAML → Check configuration**.
4. **Restart** Home Assistant. Reloading is not enough: the block is read at startup only.

Once it is read, **Settings → YAML** in the panel shows *configuration.yaml in use*.

> [!TIP]
> **Settings → YAML** shows the YAML matching what Energy Hub detected. Click **Copy YAML**, paste it into `configuration.yaml` and adjust: you start from something that already works.

## 1. Your roof planes

**Why**: Energy Hub compares what your panels produce with what they *could* produce in the sun. Without the size and orientation of your panels, it guesses the size from the production peaks and the expected production stays rough.

**In the panel**: **Settings → Sources → Roof planes → Add a plane**, give its **kWp**, **tilt** and **azimuth**, then save.

**In YAML**:

```yaml
energy_hub:
  planes:
    - kwp: 3.28      # total power of the panels on this side, in kWp
      tilt: 30       # angle from horizontal, in degrees (0 = flat)
      azimuth: 190   # direction, in degrees: 90 = east, 180 = south, 270 = west
```

One entry per side of the roof. **kWp** is on your installation invoice (number of panels × power of one panel, e.g. 8 × 410 W = 3.28 kWp).

## 2. Your inverter maximum

**Why**: when the panels could give more than the inverter accepts, the production stays flat at its maximum: this is **clipping**, counted as a loss. Energy Hub needs that maximum to spot it. Some integrations give it (see the Sources list); otherwise:

```yaml
energy_hub:
  inverter_max_kw: 4.2    # maximum AC power of the inverter, in kW (datasheet)
  export_limit_kw: 4.5    # only if your grid connection limits what you can sell
```

## 3. Your tariff

**Why**: savings, the bill with and without solar and the offer comparator all depend on your prices.

- **In France with EDF**: install the [Tarif EDF](https://github.com/delphiki/hass-tarif-edf) integration. Energy Hub reads your contract, subscribed power and the price of the kWh by itself. Add [RTE Tempo](https://github.com/hekmon/rtetempo) for Tempo.
- **Otherwise**, give your prices:

```yaml
energy_hub:
  tariff:
    import: 0.2016     # price of a kWh you buy
    export: 0.04       # price of a kWh you sell
    currency: EUR
```

For an EDF contract without Tarif EDF, add `contract:` (`base`, `hphc`, `tempo`, `ejp`, `zen_weekend`, `zen_weekend_hc` or `zen_flex`), `kva:` and, for off-peak hours, `offpeak: "22:00-06:00"`. Your current settings show in **Settings → Tariffs**.

![Settings, Tariffs sub-tab](shot:settings-tariffs|720)

## 4. Your installation cost

**Why**: the **Finances** tab needs it to tell you how much is paid back and when the installation will have paid for itself.

```yaml
energy_hub:
  installation:
    cost: 9800                 # what you paid
    subsidy: 1140              # grants received, if any
    commissioned: 2023-04-12   # date the panels were switched on
```

With **two solar systems** (for example a Huawei FusionSolar and an Indevolt), give each one its own cost under `systems:`, named as you like. Their costs, minus their subsidies, are added to the `cost` above if you set one, and the payback starts from the earliest `commissioned` date when the installation has none of its own:

```yaml
energy_hub:
  installation:
    systems:
      FusionSolarPlus:
        cost: 6000
        subsidy: 0
        commissioned: 2024-01-01
      Indevolt:
        cost: 3000
        subsidy: 0
        commissioned: 2024-01-01
```

### The days before Energy Hub was added

Energy Hub records your installation from the day you add it. The days before that are **rebuilt from the recorder** of Home Assistant, which keeps hourly statistics of your energy meters for years: solar production, grid import and export, battery charge and discharge. This runs once Home Assistant has started, the first time, and again when you move `commissioned` to an earlier date. Without a `commissioned` date, it goes back as far as the statistics allow (up to 800 days).

> [!EXAMPLE]
> Your panels were switched on in December 2024 and you add Energy Hub in December 2026, with `commissioned: 2024-12-01`. The gains, the payback and the production per month start from December 2024 at once, instead of guessing two years from a few winter days.

To run it again (after adding an energy sensor, for example), open **Settings → Tariffs → History** and press **Rebuild from the recorder**. The box shows how many days are known and how many came from the recorder; the button is shown to administrators only.

> [!NOTE]
> A rebuilt day holds daily totals only. The trend analyses (soiling, degradation, shading) still learn from the days Energy Hub records itself, and a day it recorded is never replaced. Each hour is valued at your price entity's value when it has statistics, else at your contract's price (`tariff: contract:`), else at the flat price. With Tempo or Zen Flex, the colour of each past day is not known: the season's usual mix of colours is used.

> [!WARNING]
> A day is left out when the panels produced but the recorder has no export statistic for that hour (an export meter added after the panels, for example): what was sold could not be told from what was used. With no grid meter at all, nothing counts as exported. A [large consumer](#large-consumers) on its own meter is not added to the past days' grid draw, so their bill leaves it out.

> [!TIP]
> The rebuild reads the entities of the roles `pv_energy`, `grid_import_energy` and `grid_export_energy` (taken from the Energy dashboard when you filled it: every solar source there is added up), and the batteries' charge and discharge energies. Without an energy entity — or when more solar power sensors are added up than there are solar meters, a second system without its own meter — it uses the hourly mean of the power sensors.

## Without solar panels

**Why**: everything in euros depends on your contract, and the **Budget** tab on the amount you give yourself.

```yaml
energy_hub:
  budget: 170              # electricity budget of a month, subscription included
  tariff:
    contract: hphc         # base, hphc, tempo, ejp, zen_weekend, zen_weekend_hc, zen_flex
    kva: 6                 # subscribed power
    offpeak: "22:00-06:00" # your off-peak hours
```

With another supplier, give a flat price instead: `tariff: import: 0.21`. The costs then use that price, without off-peak hours nor subscription.

- **Tempo**: install [RTE Tempo](https://github.com/hekmon/rtetempo) or [Tarif EDF](https://github.com/delphiki/hass-tarif-edf) for the colour of today and tomorrow.
- **EJP**: write `contract: ejp` and your `kva:` (9, 12, 15, 18 or 36; with another one, the flat price is used). No integration is detected for the EJP days: give the entities that tell whether today and tomorrow are EJP days, as shown below.
- **EcoWatt**: [My EcoWatt by RTE](https://github.com/kamaradclimber/rte-ecowatt), [EcoWatt](https://github.com/adetante/ha-ecowatt) and MyElectricalData are detected. Another source: `entities: ecowatt:`, one entity per day, today first.
- **Water and gas**: add the meters to the Energy dashboard, or choose them in **Settings → Sources → Entities** (Water meter, Gas meter). Their price comes from the dashboard's fixed price, or from `tariff: water:` and `tariff: gas:`, per unit of the meter.
- **What uses electricity**: add your measured appliances to the Energy dashboard as **individual devices**. The more are measured, the smaller the *Rest of the home*.

> [!EXAMPLE]
> You still have the EJP option, 12 kVA, and two binary sensors that are `on` when the day is an EJP day. Sensors whose state is `EJP` or `NON_EJP` work too.
>
> ```yaml
> energy_hub:
>   tariff:
>     contract: ejp
>     kva: 12
>     color: binary_sensor.ejp_today
>     color_next: binary_sensor.ejp_tomorrow
> ```
>
> On an EJP day, the kWh goes from €0.1789 to €0.4324 from 7:00 to 1:00. Without these entities, a winter weekday is priced at the average of the season.

> [!EXAMPLE]
> Your contract is Heures Creuses, 6 kVA, and you want to stay under 120 € a month: write `contract: hphc`, `kva: 6`, your off-peak hours and `budget: 120`. The Budget tab then says how much is left per day until the end of the month.

> [!TIP]
> `view: solar` or `view: home` forces a view. Useful when the panels are ordered but not there yet, or when a template sensor is mistaken for a solar source. A home that produced during its last 7 recorded days keeps the solar view, even when its production sensor disappears: write `view: home` if you removed your panels.

## Batteries

Most hybrid inverters and solar batteries are detected with their battery.

> [!TIP]
> Since Home Assistant 2026.12, the Energy dashboard can hold a battery's **state of charge**, its **name** and its **usable capacity** (a figure in kWh or a capacity sensor). Fill them in there (**Settings → Dashboards → Energy**, edit the battery): Energy Hub reads them instead of guessing. A battery measured **per direction** (from the grid, from solar, to the home, to the grid) works too.

If your battery is not detected, or if its **capacity** is still unknown (the Suggestions box tells you), declare it:

```yaml
energy_hub:
  batteries:
    house:                                   # any name you like
      soc: sensor.battery_state_of_charge    # charge, in %
      power: sensor.battery_power            # charge / discharge power
      power_sign: charge_positive            # or discharge_positive, depending on your sensor
      capacity_kwh: 10                       # usable capacity
```

To see the **cells**, add a BMS integration such as [BLE Battery Management](https://github.com/patman15/BMS_BLE-HA) and follow the suggestion to attach it, or add `cells: sensor.my_bms_cell_voltage_*`. All battery keys are in the [README](https://github.com/juju35/ha-energy-hub#yaml).

## Large consumers

An EV charger, a heat pump or a water heater can be shown apart, with its share of solar and its cost. Those added to the Energy dashboard as **individual devices** are picked up automatically. Others:

```yaml
energy_hub:
  consumers:
    wallbox:
      name: EV charger
      power: sensor.wallbox_power   # or energy: sensor.wallbox_energy
      kind: ev_charger              # ev_charger, heat_pump, climate, water_heater, other
```

If it has **its own meter and contract**, add `separate_meter: true` and its price with `import_price:`.

## Strings and panels

With micro-inverters or optimizers, Energy Hub usually finds each panel and draws its yield on a roof drawing. If a string or a panel is missing (template sensors, an unusual integration), add it in **Settings → Sources → Panels & strings → Add a line**, or in YAML with `strings:` / `panels:`.

Strings and panels detected from **two integrations** are grouped by their **system** (the source integration's name) in the Production tab — one heading per system for the strings, one roof per system for the panels — and the production of both is added up. When both systems name a string the same, each takes its system's name, such as `String 1 (Indevolt)`. To move one under another system, set `system:` on it:

```yaml
energy_hub:
  panels:
    - name: Roof panel
      power: sensor.roof_panel_power
      system: FusionSolarPlus
```

> [!NOTE]
> Two integrations that read the **same inverter** (Huawei Solar and FusionSolarPlus, or OpenDTU and Hoymiles S-Miles Home) are not added up: the first one found counts, and its strings and panels are listed once.

An input with nothing wired to it (an unused MPPT input) is hidden as long as it has never produced. To leave out an entity for good, click **Remove** next to it, or list it under `ignore:`.

### Place panels on the roof

Use one-based row and column numbers from the top left. For a detected panel, repeat its power entity to position it without adding a second reading. For a shared meter, give the total capacity and the number of panels.

```yaml
energy_hub:
  panels:
    - name: Shelly × 2
      power: sensor.shelly_panneaux_channel_1_power
      kwp: 0.85
      panels: 2
      position: {row: 1, col: 1}
    - name: Panel 1
      power: sensor.zendure_pv1_power
      position: {row: 1, col: 2}
```

Groups fill downwards, then to the right. One label covers the group. The roof compares the average yield per panel while the meter contributes its energy only once. Unpositioned panels and later conflicting groups take the next free space. A positioned meter joins the only named roof automatically. With several systems, specify `system` to choose one. Rows run from 1 to 12, columns and group sizes from 1 to 48.

## My installation is not detected at all

1. Add your solar production to the [Energy dashboard](https://www.home-assistant.io/docs/energy/solar-panels/) (**Settings → Dashboards → Energy**): Energy Hub reads it from there.
2. Or choose the sensors yourself in **Settings → Sources → Entities**.
3. Or write your own detection profile: see [Your own profiles](https://github.com/juju35/ha-energy-hub#your-own-profiles) in the README.

Next: [learn to read the panel](panel-tour.md).
