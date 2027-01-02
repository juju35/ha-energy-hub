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
| Prices of water and gas | ✓ **Settings → Tariffs** | ✓ `tariff: water:`, `gas:` |
| Budget of each energy, people in the home, first day of the bill | ✓ **Settings → Tariffs** | ✓ `budget:`, `occupants:`, `billing_start_day:` |
| Electricity contracts and their instalments | ✓ **Settings → Tariffs** | ✓ `contracts:` |
| Alerts turned off | ✓ **Settings → Alerts** | ✓ `mute_alerts:` |
| Heating tank | | ✓ `tank:` |
| Appliances run on the solar surplus | | ✓ `surplus:` |
| View without solar | | ✓ `view:` |
| Notification target | | ✓ `notify:` |

For the sensors, the roof planes, the strings and the panels, what you save **in the panel** wins over YAML. To go back to YAML (or to the detection), empty the field or the list in the panel and save.

For the prices, the budgets, the people in the home and the alerts, it is the other way round: a value written in **YAML** wins. It shows in the panel with a **YAML** label and is changed in `configuration.yaml`. Only administrators can save.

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
- **In France with an EDF market offer** (Zen Online, Zen Fixe, Zen Week-End, Vert Électrique…): install [EDF Offres de marché](https://github.com/Melvilh/ha-edf-offres-marche) and choose your contract there. Energy Hub reads its prices, its subscription and your subscribed power, and compares it with the other offers. Write your off-peak hours in `offpeak:` if it has some. Remove Tarif EDF if you have it: it tells another contract, and comes first.
- **Otherwise**, give your prices. A fixed price is enough: no contract, subscribed power or off-peak hours to fill in.

```yaml
energy_hub:
  tariff:
    import: 0.2016     # price of a kWh you buy
    export: 0.04       # price of a kWh you sell
    currency: EUR
```

A price can also be an **entity** whose value is the price of a kWh: a number helper (`input_number`), a `number` or a `sensor`. Change the helper, and Energy Hub follows within 30 seconds, without a restart:

```yaml
energy_hub:
  tariff:
    import: input_number.electricity_price
    export: input_number.feed_in_price
```

> [!NOTE]
> Give the price in your currency per kWh: `0.32`. In cents, write it in the unit of the helper (`ct/kWh`) and Energy Hub converts it. While the entity does not answer, its last price is used. The energy Energy Hub counted keeps the price of its moment; the days rebuilt from the recorder's statistics, which hold no price, follow the current one.

For an EDF contract without Tarif EDF, add `contract:` (`base`, `hphc`, `tempo`, `ejp`, `zen_weekend`, `zen_weekend_hc` or `zen_flex`), `kva:` and, for off-peak hours, `offpeak: "22:00-06:00"`. Your current settings show in **Settings → Tariffs**; with a price of your own, the **Contract** box says *Own price, no contract to follow*.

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
> A rebuilt day holds daily totals only. The trend analyses (soiling, degradation, shading) still learn from the days Energy Hub records itself, and a day it recorded is never replaced (a grid meter [known by its statistics only](troubleshooting.md#my-linky-shows-no-power-and-today-is-empty) fills in its own use and cost later, and the past of your measured devices). Each hour is valued at your price entity's value when it has statistics, else at your contract's price (`tariff: contract:`), else at the flat price. With Tempo or Zen Flex, the colour of each past day is not known: the season's usual mix of colours is used.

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

With another supplier and a single price, give a flat price instead: `tariff: import: 0.21`. The costs then use that price, without off-peak hours. Its subscription goes in [Electricity contracts](#electricity-contracts).

With another supplier and off-peak hours, keep `contract: hphc` and give your own prices under `offers:`. They work at any subscribed power, also one EDF does not sell, such as 8 kVA.

> [!EXAMPLE]
> Your supplier bills 8 kVA at €0.2142 in peak hours and €0.1589 from 22:38 to 6:38:
>
> ```yaml
> energy_hub:
>   tariff:
>     contract: hphc
>     kva: 8
>     offpeak: "22:38-06:38"
>     offers:
>       hphc:
>         name: My supplier
>         subscription: 220      # per year, from your bill
>         prices: {hp: 0.2142, hc: 0.1589}
> ```
>
> Without `subscription:`, the kWh are priced the same, but the base price is missing from the costs, and the simulator compares the kWh only. EDF's own offers do not exist at 8 kVA: add the offers you want to compare under `offers:` too, or the comparator stays hidden.

- **Tempo**: install [RTE Tempo](https://github.com/hekmon/rtetempo) or [Tarif EDF](https://github.com/delphiki/hass-tarif-edf) for the colour of today and tomorrow.
- **EDF market offers**: [EDF Offres de marché](https://github.com/Melvilh/ha-edf-offres-marche) set up with one contract makes it yours. With several, they are all compared, at your subscribed power, and none is taken for yours. Zen Week-End Plus (a day of your choice) and Zen Estival (prices by season) are not read.
- **EJP**: write `contract: ejp` and your `kva:` (9, 12, 15, 18 or 36; with another one, the flat price is used unless you give your prices under `offers:`). No integration is detected for the EJP days: give the entities that tell whether today and tomorrow are EJP days, as shown below.
- **EcoWatt**: [My EcoWatt by RTE](https://github.com/kamaradclimber/rte-ecowatt), [EcoWatt](https://github.com/adetante/ha-ecowatt) and MyElectricalData are detected. Another source: `entities: ecowatt:`, one entity per day, today first.
- **Water and gas**: add the meters to the Energy dashboard, or choose them in **Settings → Sources → Entities** (Water meter, Gas meter). See [Water and gas](#water-and-gas) for their prices.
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
> Your contract is Heures Creuses, 6 kVA, and you want to stay under 120 € a month: write `contract: hphc`, `kva: 6` and your off-peak hours, then type 120 in **Settings → Tariffs → Budgets, per month**. The Budget tab then says how much is left per day until the end of the month.

> [!TIP]
> `view: solar` or `view: home` forces a view. Useful when the panels are ordered but not there yet, or when a template sensor is mistaken for a solar source. A home that produced during its last 7 recorded days keeps the solar view, even when its production sensor disappears: write `view: home` if you removed your panels.

## Electricity contracts

**Why**: an instalment is the same every month, while you use far more in winter than in summer. Only the year tells whether you will get money back or pay more.

In **Settings → Tariffs → Electricity contracts**, type what your bills say for each contract:

- the **subscription** (or base price), per month (in YAML, per year). With an EDF contract, the one of the home is already known: leave it empty;
- the **instalment**, per month. For the feed-in, it is what you receive;
- the **contract year**: the day and the month it starts on.

The home and the feed-in are always there when they apply. *Controllable loads* appears once a [large consumer](#large-consumers) sits between two meters (`solar_after_home: true`), and *Separate meter* once one has its own (`separate_meter: true`).

> [!EXAMPLE]
> The house costs €50 a month, the meter of the heat pump and the wallbox €90, and you receive €25 for what you sell:
>
> ```yaml
> energy_hub:
>   contracts:
>     year_start: "04-01"        # the 1st of April
>     home:
>       subscription: 144        # per year
>       instalment: 50           # per month
>     after_home:
>       subscription: 96
>       instalment: 90
>     export:
>       instalment: 25
> ```

Does one of them start on another day, with another supplier for example? Give it its own date, in YAML: `year_start: "10-15"` under `export:`. Its card then shows its dates, and the total of all contracts is left out, since they are not settled together.

The [Contracts](panel-tour.md#contracts) view then opens in **Budget** and in **Finances**.

> [!NOTE]
> With several contracts, the days before Energy Hub followed your large consumers cannot be shared between them: they count on neither side, and the view says how many there are.

## Water and gas

**Why**: with the prices of your bill, the Budget tab counts every energy, and an alert tells you when the month is heading over.

Every water and gas meter of the Energy dashboard is read, including those your supplier's integration gives once a day. **Settings → Tariffs** lists the **meters found**, and lets you type:

- the **subscription**, per month (in YAML, per year);
- the price of the **m³ of water**, with the lower price of the first m³ of the year when your supplier has one;
- the price of the **kWh of gas** and the **kWh per m³** written on your bill. Without it, 11.2 is used;
- the **budget** of each energy and of all of them, and the **people in the home**;
- the **first day of the bill**, 1 to 28, when your supplier does not bill from the 1st.

> [!EXAMPLE]
> Billed from the 15th to the 14th? Type 15. The **Budget** tab then reads *Dec 15 – Jan 14*: what was spent, the forecast and the budget are those of that bill, for every energy. The cost sensors and the meters follow it too. The months already ended, one by one, and the monthly report stay those of the calendar.

> [!TIP]
> Does your supplier's integration also give the **cost** of the water or the gas? In the Energy dashboard, edit the meter, choose to track the **total costs** and pick that statistic. Energy Hub then uses it as it is, so leave the prices empty: a price typed here replaces it. For the gas, the **Heating** tab needs a typed price to show what the week ahead will cost: without it, it shows the kWh only.
>
> With [Veolia Compteur](https://github.com/damien51/ha-veolia-compteur), the index, the forecasts and the [alerts](alerts.md) of the meter are found by themselves once its **water consumption** is in the Energy dashboard. Turn on its option **Factures et mensualisation** to have the water bills in **Budget** too.

![Settings, prices and budgets](shot:home-settings-tariffs|760)

> [!EXAMPLE]
> Your water bill says 62.40 € of subscription a year, 3.90 € for the first 80 m³ and 4.60 € above. Type 5.20, 3.90, 80 and 4.60. In YAML:
>
> ```yaml
> energy_hub:
>   tariff:
>     water:
>       subscription: 62.40      # per year
>       tiers:
>         - {up_to: 80, price: 3.90}
>       price: 4.60
> ```

## Your heating

**Why**: the **Heating** tab learns what your heating uses from the weather, and tells you what the week ahead will cost.

It needs a **weather entity with a daily forecast** and something that measures the heating: a gas meter, a heat pump measured apart (`kind: heat_pump`), electric radiators, or a tank. For the radiators, declare their total as a consumer:

```yaml
energy_hub:
  consumers:
    radiators:
      name: Radiators
      energy: sensor.radiators_energy
      kind: heating
```

The outdoor temperature comes from the weather entity; a sensor of your own is better: choose it in **Settings → Sources → Entities** (Outdoor temperature).

### An oil, pellet or propane tank

```yaml
energy_hub:
  tank:
    fuel: oil                       # oil (litres), pellets (kg) or propane (kg)
    level: sensor.oil_tank_level    # in %, or in litres / kg
    capacity: 2000                  # litres or kg
    reserve: 200                    # order before it goes under
    price: 1.15                     # per litre or kg
```

> [!EXAMPLE]
> Your 2,000-litre tank is at 38 %: 760 litres. With the cold announced, it reaches its reserve on 9 February: the Heating tab says **Order before 9 February**, and an alert comes three weeks earlier.

## Hourly prices

With a contract whose price changes every hour (or every quarter of an hour), choose the entity that gives the prices ahead in **Settings → Sources → Entities** (Hourly prices ahead), or write `entities: price_forecast:`. The **Planner** then uses them.

## Use your solar surplus

**Why**: what your panels make beyond your needs is sold for little. Energy Hub can turn on a water heater or a pool pump with it instead.

```yaml
energy_hub:
  surplus:                          # the most important first
    - entity: switch.water_heater
      power: 1.8                    # kW
      minutes: 30                   # runs at least this long (10 by default)
    - entity: switch.pool_pump
      power: 0.7
```

> [!EXAMPLE]
> You sell 2 kW. The water heater (1.8 kW) starts. When the sun shines more and 0.8 kW is left, the pump starts too. A cloud comes and you buy from the grid: the pump stops first.

> [!WARNING]
> Only list appliances that can be cut at any moment. Nothing is ever switched without this list, and only what Energy Hub started is stopped by it. If you switch an appliance off by hand, it is left alone for an hour.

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

Some batteries give **two sensors**, one for the charge and one for the discharge. Write both instead of `power`:

```yaml
energy_hub:
  batteries:
    house:
      soc: sensor.byd_state_of_charge
      charge_power: sensor.solarnet_power_battery_charge
      discharge_power: sensor.solarnet_power_battery_discharge
```

A charge from the grid then shows like a charge from the sun: the battery says **Charging** with its power. When the power is not known, the battery shows a dash instead of **Idle**.

To see the **cells**, add a BMS integration such as [BLE Battery Management](https://github.com/patman15/BMS_BLE-HA) and follow the suggestion to attach it, or add `cells: sensor.my_bms_cell_voltage_*`. All battery keys are in the [README](https://github.com/juju35/ha-energy-hub#yaml).

## Large consumers

An EV charger, a heat pump or a water heater can be shown apart, with its share of solar and its cost. Those added to the Energy dashboard as **individual devices** are picked up automatically. Others:

```yaml
energy_hub:
  consumers:
    wallbox:
      name: EV charger
      power: sensor.wallbox_power   # or energy: sensor.wallbox_energy
      kind: ev_charger              # ev_charger, heat_pump, climate, heating, water_heater, other
```

The **Planner** needs to know how long a water heater or a charger runs. It learns the power from the power sensor, once the appliance ran for an hour. With an energy sensor only, or until then, it counts 2 kW for a water heater and 7 kW for a charger. If yours is different, add `power_kw:`.

> [!EXAMPLE]
> Your heat pump water heater draws 0.6 kW and uses 3.6 kWh a day: with `power_kw: 0.6`, the Planner looks for the best 6 hours, not the best 2.

If it has **its own meter and contract**, add `separate_meter: true` and its price with `import_price:`, a number or an entity such as `input_number.wallbox_price`.

If it sits **between two meters in a row** (the German *Messkonzept 8*, for a heat pump or a wallbox with a cheaper tariff), add `solar_after_home: true` instead. The sun and the battery then serve the home first, and the consumer gets only what is left:

```yaml
energy_hub:
  consumers:
    heat_pump:
      power: sensor.heat_pump_power
      kind: heat_pump
      import_price: 0.24        # the cheaper tariff
      solar_after_home: true
  tariff:
    import: 0.32                # the tariff of the home
```

> [!NOTE]
> The grid entity must be the meter on the **grid side**, the one that also sees the heat pump, and the consumption must include it. The second meter does not need to be declared: Energy Hub works out what the home bought. **Meters** then shows the home, the controllable loads and what you sell apart, each at its own price. If the consumer draws more than the whole consumption for half an hour, the **Suggestions** box says that the wrong meter is used.

> [!NOTE]
> A price you set or change applies **from then on**: the days already counted keep the cost they had. Until the month ends, **Meters** shows the new price and, under the cost, the average of the month.

> [!EXAMPLE]
> The panels give 3 kW, the home uses 2 kW and the heat pump 2 kW. The home is all solar. The heat pump gets the last 1 kW of sun and buys 1 kW at its own price.

To see the devices behind a meter that measures several of them (a sub-panel, a room), add the meter and each device to the Energy dashboard as individual devices, and choose the meter as the **Upstream device** of the others. Energy Hub draws the four largest under it in the **Energy flow**. They count in no total, since the meter already has their energy.

Give each device its power sensor in the Energy dashboard when it has one. Otherwise its power is worked out from its energy, and never shown above that of the meter. The energy counters **inside a heat pump, a water heater or an EV charger** (heating, hot water, the car that charges…) tell what one machine is used for: without a power sensor, they show in **Consumption** only.

> [!EXAMPLE]
> *Kitchen* measures the whole room. *Dishwasher*, *Fridge* and *Oven* have *Kitchen* as their upstream device: they show under it, each with its power, its energy of the day and its solar share.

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
