# Changelog

## Unreleased

### Features
- **Electricity meter known by its statistics only**: a grid source of the Energy dashboard without an entity (such as `linky:…`, imported once a day by [Linky](https://github.com/bokub/ha-linky)) now gives the days, the budget, the periods, the ranking of the devices and the offer comparator of a home without solar panels. The past of the devices is read from their own meter over the same days. The days not published yet are waited for, never counted as zero, and the **total costs** statistic of the dashboard is used when there is one. What needs a reading of the moment (power, standby, appliances without a plug) still takes a live meter, which goes first when there is one.

## 2.10.0 - 2027-01-02

### Features
- **EDF market offers** ([EDF Offres de marché](https://github.com/Melvilh/ha-edf-offres-marche)): the contract chosen in that integration (Zen Online, Zen Fixe, Zen Week-End, Vert Électrique and their week-end, off-peak and Flex options) is read by itself: its prices, its subscription and the subscribed power give the price of the kWh, the costs and the offer comparator. Several contracts are compared, none is taken for yours. Tarif EDF, a price entity or a `contract:` in YAML come first (#208).

## 2.9.0 - 2026-12-31

### Features
- **Settings → Sources → Live refresh**: an administrator chooses how often the powers of the Overview and of the header are updated while the panel is open: 2, 5, 10 or 30 seconds (30 by default, as before). The history, the sensors and the other tabs keep their 30 seconds (#204).
- **Compact flow**: each active link shows its power now and the way it goes (#204).
- **Machines**: the devices at 0 kWh and 0 W today are no longer listed on the Overview (#204).
- **Energy dashboard**: the power of the home meter it can hold is used as the home's power (#204).

### Fixes
- **Home Assistant 2027.1**: the sources and the devices of the Energy dashboard are found again: this version stores them in another form. The versions before it are still read as they were (#204).

### Performance
- The panel's styles are read once, no longer at each drawing, and the animations of the flow no longer start over at each small change of power (#204).

## 2.8.1 - 2026-12-30

### Fixes
- **Contract**: a power EDF does not sell (8 kVA…) no longer stops the integration, its sensors and its panel: the offer comparator had nothing to compare and failed (#194).
- **Contract**: the prices given in `offers:` for your own `contract:` apply at any subscribed power, so an off-peak contract of another supplier is billed at its two prices. The warning in the log says how to give them.
- **History**: it is written to the disk every 15 minutes, as intended. Each refresh put the write off, so it only came when Home Assistant stopped: a power cut or a crash lost what was recorded since the start.
- **Panel**: it comes back by itself after a restart of Home Assistant, and when opened before Energy Hub is loaded, instead of staying frozen or on *Energy Hub is not loaded*.
- **Panel**: a language file that cannot be read is asked for once a minute at most, no longer at each change of the house.

### Performance
- The JavaScript files of the release are minified: they are about a quarter smaller, so dashboards download and read them faster. Nothing else changes.

## 2.8.0 - 2026-12-30

### Features
- **Settings → Sources → Energy flow**: an administrator chooses the view the Overview opens on, detailed or compact, for every screen; the **−** and **+** buttons still change it on one screen (#192).

### Performance
- The panel waits for its settings before its first drawing, asked together with the figures: it is drawn once when it opens, no longer twice.

## 2.7.2 - 2026-12-30

### Fixes
- **Planner**: a water heater or an EV charger is timed at the power it really runs at, measured by its power sensor once it ran for an hour, instead of 2 kW and 7 kW for all: a heat pump water heater of 600 W is no longer planned in 2 hours when it needs 6. Without a power sensor, give its power with the new `power_kw` option of `consumers:`.

## 2.7.1 - 2026-12-29

### Performance
- The panel opens faster the first time after an update, away from home above all: Home Assistant now sends the files of the integration compressed, 190 KB instead of 650 KB

## 2.7.0 - 2026-12-29

### Features
- **Budget** and **Finances**: a **Contracts** view for electricity paid by instalments. A card for the home, the controllable loads, the separate meter and the feed-in, each with its base price: the month against the instalment, the contract year against what was paid, what is to pay or to receive, and the consumers that cost the most. In **Settings → Tariffs** or in YAML with `contracts:` (#186).
- **Budget**: with a price of your own, the subscription given in the contracts counts in the month, the forecast and the report.

### Fixes
- Every tab: a page that becomes shorter than the screen, from a year to a month for example, no longer jumps back to the top.

### Performance
- The soiling and the degradation of each panel and string are worked out when their days change, not every 30 seconds. On the demo installation (18 panels and strings, 14 months), a refresh takes about four times less.

## 2.6.2 - 2026-12-29

### Fixes
- **Meters**: with two meters in a row, each meter tells its price of now, as the **DC / AC layout** does. The average of the month's kWh, which was shown instead, comes under the cost when it is another one: after a price set or changed during the month, or with several prices (#172).

## 2.6.1 - 2026-12-29

### Fixes
- **Solar share** of the consumers and of the devices inside them: never more than what the panels and the battery give. A few watts between the sensors of the home and of the grid no longer count as solar at night (#173). What today already counted stays until midnight.
- **Consumption**, **Meters** and **Overview**: with a price of your own and no contract, the subscribed power of 6 kVA nobody gave is no longer shown, as in **Settings → Tariffs** (#174).
- **Energy flow**: the energy counters inside a heat pump, a water heater or an EV charger (heating, hot water, the car that charges…) no longer show a power worked out from their energy. They stay in **Consumption**. Any other device without a power sensor is never told above the consumer it is counted in (#171).

### Performance
- **Overview**: on a phone, or with a moment pinned on the chart of the day, the dots of the flow and the marker are written again only when they change, instead of at each update.

## 2.6.0 - 2026-12-29

### Features
- **Powers**: under 1 kW, a power is told in W on every view (**130 W** instead of **0.1 kW**), as the compact flow already did (#162).
- **DC / AC layout**: with two meters in a row, the **Home meter** tells the price of the kWh of the home, as each consumer tells its own (#165).

### Fixes
- **Settings → Tariffs**: with a price of your own and no contract, the **Contract** box says so. It no longer asks for a contract, nor shows a subscribed power and off-peak hours nobody gave (#168).

## 2.5.1 - 2026-12-29

### Fixes
- **String or panel lagging**: strings and panels are compared with those of the same orientation only. A string facing west is no longer told lagging behind a south roof, and one alone in its orientation raises no alert (#164).
- **DC / AC layout**: the **Home meter** is *measured* when a sensor gives the consumption, no longer *computed*. The export limit leaves the box of the grid, where it read as the limit of the connection: a click on the box still tells it (#165).
- **Consumption**: the devices counted inside a consumer get their past from the statistics of their energy meter, for the days their consumer is known. Over 7 days, 30 days and 12 months, they no longer count from version 2.4.0 only. The solar share of those days is their consumer's (#166).
- **Meters**: the days of water and gas missing in the middle of the history are read from the recorder as well, not only those before its first day (#167).
- The page no longer moves up when what is pressed at its end makes it shorter, such as **7 d** instead of **Today** on the production.
- **Finances**, **Budget** and **Planner**: the line that opens the offers or a machine stays under the pointer. The first offers now come below the line that opens them all.

## 2.5.0 - 2026-12-28

### Features
- **DC / AC layout**: with two meters in a row, the boxes are named **Home meter**, **Controllable loads** and **Grid meter**, and the consumers between the meters are wired to the meter worked out for them (#158).
- **Consumption**: each line of **What uses electricity** tells its solar share, and an arrow opens the devices counted inside it (their days are kept since 2.4.0). The list is tighter (#159).
- **Meters**: with two meters in a row, the electricity is told by meter: the home, the controllable loads and what is fed into the grid, each at its own price (#160).
- **Energy flow**: on a phone, the devices counted inside a large consumer are linked to it; on a wide screen, each row holds up to six tiles (#161).

## 2.4.0 - 2026-12-28

### Features
- **Overview**: the compact flow around the house shows a tile per device, and is also there without solar panels, with the **−** and **+** buttons (#149).
- **Energy flow**: for a single SolarFlow, the share of the charge that comes from the sun follows its AC and DC inputs (#149).
- **Energy flow**: the devices counted inside a large consumer in the Energy dashboard (a dishwasher behind a sub-panel) are drawn under it, the four largest first (#136).
- **Energy flow**: each large consumer tells the share of its energy of the day that was solar (#136).
- The prices of the YAML (`import:` and `export:` of the tariff, `import_price:` of a large consumer) accept an entity as well as a number: a number helper, a `number` or a sensor (#151).
- **Batteries**: `charge_power:` and `discharge_power:` name the two sensors of a battery that gives one per direction (#153).
- **Large consumers**: `solar_after_home: true` is for a heat pump or a wallbox between two meters in a row (such as the German Messkonzept 8). The sun and the battery serve the home first, and it buys the rest at its own price. The **DC / AC layout** draws both meters (#154).

### Fixes
- The tabs start at the left edge and follow the colours of the theme again, and every tab with sub-tabs (**Finances**, **Budget**, **Uses**, **Settings**) shows them the same way: a row of pills with their icon, above the cards, in the same place on each view.
- **Settings**: the sub-tabs stay at the top on **Modules** too, instead of moving to the bottom of the page.
- **Surplus sharing**: no device is turned on while the grid meter is unavailable, and the least important one is turned off first.
- **Shading**: the depth of a shadow is measured instead of being capped at 20 %, and the count of days learnt is that of the clear days.
- **Tempo**: public holidays no longer count as possible red days, and the offers whose subscription is unknown come last in the comparator.
- **Uses**: a large draw of water after a quiet period is no longer missed, and a cycle goes on when its plug is unavailable for a moment.
- The solar position in the afternoon is right in the western hemisphere, and panels without an azimuth face north in the southern one.
- The daily counters are declared as increasing totals, and the forecast ones no longer ask for statistics.
- A sensor that answers is preferred to one restored as unavailable by another integration.
- **Security**: names of cells, batteries and invoices are escaped, a user who is not an administrator no longer receives the configuration, the budgets and the contracts with the settings, and `notify:` accepts only a `notify.*` target or `persistent_notification.create`.
- **Overview**: the values under the chart of the day keep the height of two lines, so the bottom of the page no longer moves by a line.
- **Prices**: the price entity (`price:` of the tariff) and the export price are converted when their unit is in cents or per MWh, and a price of zero is shown as such.
- **Batteries**: the YAML to copy in the settings keeps the power of a battery read from two sensors and the sign of the others, a Fronius battery whose power is not given, in the YAML or in the Energy dashboard, finds it, and a power that is not known shows a dash instead of **Idle** (#153).
- **Overview**: in German, the box of the large consumers is titled “Verbraucher” instead of “Maschinen” (#155).
- **DC / AC layout**: choosing an element with the space bar no longer scrolls the page.

### Performance
- The trends (soiling, degradation, shading) are computed once a day, and the integration loads its stored data at once when it starts.

## 2.3.0 - 2026-12-27

### Features
- The tabs are laid out again for phones, tablets and computers, in the colours of the Home Assistant theme: charts to drag along with a finger or read with the keyboard, a calendar of the gains to press, a timeline per use, the off-peak window in the **Planner** (#137).
- **Overview**: a compact flow and the kWh hour by hour, one button away from the detailed flow and the power chart.
- **Meters**: the electricity by week, month or year, water and gas each with their own period, and the totals counted by Veolia Compteur beside the sum of its daily readings.
- **Uses**: a cycle interrupted by a restart of Home Assistant of 15 minutes at most goes on instead of being cut in two. When the plug counts its energy, what was used meanwhile is added.
- **Finances**, **Budget**, **Uses** and **Settings** each have their own illustrated header: panels and coins that pile up, a jar per energy, the shower, the cooker and the washing machine, the electrical panel and its tools.

### Fixes
- The energy of a cycle follows the counter of the plug when it has one, and its cost the price of each moment.
- With the tall header on a phone, the title no longer leaves the banner by the top when its chips take a second line.
- The hours are those of Home Assistant's time zone, also in a browser set to another one.
- The banner no longer folds and unfolds without end when the scroll stops near the top, nor on a page barely longer than the screen, and the page no longer moves by itself when it does.

## 2.2.3 - 2026-12-27

### Fixes
- When a value changes, the page is updated in place instead of being written again: hover, focus, scroll and animations are kept.

## 2.2.2 - 2026-12-27

### Fixes
- Opening a tab with another chart (**Meters** or **Planner**, say) after the **Overview** no longer raises a JavaScript error, which also kept the open tab from scrolling into view on a phone (#132).

## 2.2.1 - 2026-12-27

### Fixes
- **Configure**, on the integration's page, no longer erases what was set in the panel: the prices of the water and the gas, the budgets, the people, the first day of the bill, the alerts turned off and the detected strings left out.
- A panel left open on another screen goes on when a setting is saved: it kept showing the values of before the reload.
- Removing the integration deletes its history and the journal of uses.
- A water meter that reads 0 for a moment no longer adds its whole index to the journal of uses as one draw.
- A deleted solar or grid sensor counts as a source offline, as an unavailable one does.
- An error of a switch run on the solar surplus no longer stops the update of Energy Hub.
- The month of each meter is hidden once a supplier's statistics replaced them: it did not add up to the month.
- With another first day of the bill than the 1st, the month's production and losses show the name of the calendar month they are for.

### Performance
- The page is no longer drawn again when an update changes nothing it shows, such as a sensor's last decimals.

## 2.2.0 - 2026-12-26

### Features
- **First day of the bill** (`billing_start_day`, 1 to 28, or **Settings → Tariffs**): for a supplier who bills from the 15th to the 14th, say. The costs, the forecast, the budget, the meters, the cost per use and the sensors of the month going on then follow the bill, and the panel shows its dates. Without it, nothing changes: the calendar month. The months already ended and the monthly report stay those of the calendar (#120).

### Fixes
- Home Assistant no longer freezes, one core at 100 %, when the cycle of a machine ends with the **Uses** tab turned on (#121).
- Water and gas are no longer counted twice after a meter read live is replaced by the statistics of a supplier: the days both know take the supplier's value. The totals were too high and could raise false alerts (#122).

## 2.1.0 - 2026-12-26

### Features
- **Cost of the water and gas read once a day**: when the Energy dashboard follows the total costs of such a meter, they are read as the supplier's integration counts them, dated prices and subscription included. A price given in Energy Hub still wins.
- **Meters**: a meter read once a day shows its last reading and its date instead of an empty day and index, and its name in Settings instead of its technical identifier.
- **Veolia Compteur** (beta): the index of the meter and the integration's own forecasts of the month show in **Meters** and **Budget**, and four alerts come from it: leak suspected, high use, use while you are away, reading overdue. Each can be turned off in **Settings → Alerts**.
- **Statistics** of the water and the gas in the **Meters** tab: by week, month and year, in volume or in money, back to the first statistic in Home Assistant however old, against the period before or a year ago; averages, records of the year and changes. With Veolia Compteur, the days above its high use threshold and its forecast of the year show too, with its last and next synchronisations and a button to start one.
- **Water bills** in the **Budget** tab (**Finances** with solar panels), for administrators only: with Veolia Compteur and its option "Factures et mensualisation", the next payment and the schedule, the last bill, the price really paid per m³, and the bills of this year against the last one.

### Fixes
- Water and gas published a few days late: the month is compared with the same days of last month and of a year ago. A steady use looked 60 % lower on the 5th with readings 3 days late.
- An unusual day of water or gas is noticed when it is published up to 10 days late, instead of 3.
- The monthly report and the months wait for the last days of a water or gas month that is not fully published yet, instead of showing it lower. The total of all energies waits with them, so it no longer looks under the budget.

## 2.0.1 - 2026-12-25

### Fixes
- With a dark theme in Safari and on an iPhone, the header's garden and house are now dimmed for the night, as in the other browsers: they stayed in full daylight under the stars.

## 2.0.0 - 2026-12-25

### Features
- **Water leak**: an alert, and a binary sensor, when water was drawn in each of the last 24 hours. An unusual day of water or gas (2.5 times the usual) raises one too, which also works with a meter read once a day.
- **Every water and gas meter** of the Energy dashboard is read and added up, including those a supplier's integration only gives statistics of.
- **Water and gas prices**: `tariff: water:` and `gas:` take the subscription and price tiers, and the gas its price per kWh with the factor of the bill. A plain number still works.
- **Gas in kWh**, with the heating told apart from hot water and cooking by the outdoor temperature, and an alert when it uses 15 % more than the same weather used to.
- **Budgets** for the water, the gas and all energies together (`budget:` as a mapping), and an alert when the month is heading over one.
- **Subscribed power**: whether the peaks of the last year fit it, and an alert at 95 %.
- Alerts when the standby use goes up and when a red, EJP or sobriety day is announced.
- **Uses** tab, for administrators and off until one of them turns it on: showers, baths, meals and appliance cycles recognised from the meters, with their duration, litres, kWh and cost, and what to confirm when unsure. The journal has no time limit, stays on this Home Assistant and feeds no sensor; a use or all of them can be deleted.
- **Appliances without a metering plug**, recognised on the main meter when it reports at least every 45 seconds. The cycles of a thermostat (oven, hob) count as one use. One seen 5 times on 3 days is proposed for naming, with the light or the switch that goes with it.
- **Machines at work** on the Overview, with the time left, and a reminder when the laundry is still inside 30 minutes after the end (door sensor needed).
- Alerts for a cistern that keeps refilling itself and for water running for 2 hours.
- **Budget**: electricity, water and gas in one month with its forecast, each against its budget and a year ago; this year against the last one, month by month, with a CSV export.
- **Monthly report** in Budget: the month that ended against its budget and a year ago, the gas at the same weather, what each appliance that can wait gained at low prices, and the standby use.
- **Meters**: the last 24 hours of the water, its use per person, the gas by outdoor temperature with the heating's share, each meter apart when there are several, last month and a year ago, and whether the subscribed power fits.
- **Planner** tab: the price and the solar surplus of the 24 hours ahead with the tense hours of the grid, the best moment of each machine, and tomorrow's sun.
- **Heating** tab: the 7 days ahead in kWh and in money, learnt from the gas, the heat pump or the electric radiators and the weather entity's forecast, wind and sun included; this winter against the last one at the same weather.
- **Illustrated headers** of the new tabs: what heats the home with the day's temperature and the tank at its level, a 24-hour clock in the colours of the prices, and the house opened with a light where a machine runs.
- **Heating tank** (oil, pellets, propane): `tank:` in the YAML gives what is left, when it will be empty and before which day to order, with an alert.
- **Soiling loss** sensor: the share of the production the dirt on the panels costs, to remind you to clean them from an automation or a maintenance planner.
- Sensors: heating of the next 7 days, order the tank before. Consumers can be of kind `heating` (electric radiators).
- **Machines**, in Uses (administrators): the cycle going on beside the programme it follows, with the time left and its cost; the month of each machine, its cost per cycle and the cycles run at the low price. The programmes are learnt from the power, you only name them.
- Uses says how much of today's electricity is explained (plugs, appliances recognised, standby), and checks its estimates: the runs of your metered appliances are looked for on the main meter as if they had no plug.
- Alert when a fridge or a freezer uses 15 % more over two weeks, the warmth of the season taken off.
- **Settings** from the panel, for administrators: the prices of the water and the gas with their subscription and first tier, the budget of each energy, the people in the home, and a switch for each alert. What configuration.yaml says still wins; `mute_alerts:` does the same for the alerts.
- **Overview**: whether it is a good moment to run an appliance, how far the machines at work are, what to look at and the month of all the energies.
- The fuel of the heating tank counts in the budget, the months and the report, as it burns; `budget:` takes `tank`.
- **Simulator** in Budget (Finances with panels): panels, a battery or another contract replayed half hour by half hour over the last year, with the saving, where it comes from and the years to pay it back.
- **Surplus shared** between appliances: `surplus:` in the YAML lists the switches, their power and their order. Nothing is ever switched without that list; what someone switches by hand is left alone.
- **Price level** sensor: cheap, normal or expensive. Prices that change every quarter of an hour are averaged over the half hour.
- **Best time** action (`energy_hub.best_time`): the cheapest moment of the next 24 hours to run an appliance, from the price, the solar surplus expected and EcoWatt.
- **Hourly prices** (`price_forecast` entity) and tomorrow's solar forecast are read.
- **Sensors**: electricity price, next off-peak hours, cost of the day, cost and forecast of the month, standby use, solar surplus, solar forecast of tomorrow, use, cost and forecast of the water and the gas, and an off-peak hours binary sensor. Each is added once the home has what it shows.

### Fixes
- ZLinky (ZHA): found whatever the language of Home Assistant names its entities in; the total active power, the highest of the day, is no longer taken for the power of now.
- An alert that lasts is told once, when it appears, instead of every day at midnight; an error is told again after a day.
- The forecast of the water and the gas counts the days without any use, and what was used while Home Assistant was off is shared between these days: no more unusual use when it comes back.
- A gas meter that already counts in kWh is priced with `price_kwh` as it is, no longer multiplied by the kWh of a m³.
- The heating drift is judged only when it is cold: hot water alone no longer raises it in summer.
- Meters: the cost of the electricity says it leaves out the subscription.
- Finances: the direct and battery parts of the gains add up to the year's gain with a Tempo or peak / off-peak contract. They were valued at the flat price.

## 1.25.1 - 2026-12-24

### Fixes
- The panel's header and charts follow a switch between the light and dark modes at once, without waiting for the next reading.

## 1.25.0 - 2026-12-24

### Features
- **Settings → Modules**: an administrator chooses the tabs of the panel for the whole household and their order — a card per group (Solar, Home), a switch per tab, a handle and arrows to order them. With solar panels, the water and gas meters get their **Meters** tab by themselves once they are detected, and **Consumption** and **Budget** (on the energy bought from the grid) can be turned on. Overview and Settings always stay; hiding a tab stops neither its measurements nor its alerts, and the bell opens Settings → Alerts when Losses is hidden.
- **Meters**: while the home feeds the grid, the power tile shows what it feeds in rather than a negative draw.
- Batteries shows the modules connected to each Zendure controller, including charge, power, temperature and cell voltage spread when available.

## 1.24.1 - 2026-12-24

### Fixes
- A user who may not read one of the entities behind the figures no longer gets them. Nothing changes for the usual users and administrators.

## 1.24.0 - 2026-12-22

### Features
- Support EDF's EJP option (`contract: ejp`, 9 kVA and above): the kWh at the peak price from 7:00 to 1:00 on the 22 EJP days, at the normal price otherwise (prices of 1 August 2026) (#95). `color:` and `color_next:` take any entity telling whether today and tomorrow are EJP days: a binary sensor, or a sensor whose state is `EJP` / `NON_EJP`.
- Overview: the EJP day shows in red with its hours, the next one as soon as it is known, with the advice to run the large appliances before. Budget compares EJP with the offers on sale; as it is no longer sold, homes with another contract do not see it.

### Fixes
- An offer added in YAML without all the prices of its kind no longer breaks the comparator: it is left out, with a warning in the log. The README lists the prices each kind needs.
- Warn in the log when the contract has no price at the subscribed power, instead of silently using the flat price.
- Consumption over 12 months: in a month where only some days have their off-peak part, the rest shows as *Period unknown* instead of peak hours. This also concerns the days rebuilt from the recorder, with every contract.
- Keep the kind of the day announced the day before until its own entity is read, after midnight.

## 1.23.1 - 2026-12-22

### Fixes
- Raise no "Source not updating" alert for an individual device of the Energy dashboard that is disabled in Home Assistant or deleted from it.
- Wait 10 minutes without a value before that alert: a restart of Home Assistant no longer raises it, nor leaves gaps in the data quality.
- Name the missing entities in Settings → Alerts, and list only the rules that apply: none about panels without solar, none about batteries without a battery.

## 1.23.0 - 2026-12-22

### Features
- Add a view for homes without solar panels, shown by itself when no solar source is found (`view: home` or `view: solar` forces it). Overview: live flow from the grid with the price of the kWh, cost of the day, forecast of the month, standby use, Tempo colour of tomorrow, advice when waiting saves money, and the day hour by hour under its tariff and EcoWatt periods. Consumption: ranking, 7 days hour by hour, standby of the last 30 nights. Budget: the month against `budget:`, where the money goes, where to save, 12 months, offer comparator. Meters: electricity, water and gas.
- Read EcoWatt (My EcoWatt by RTE, EcoWatt, MyElectricalData), the next Tempo or Zen Flex day, and the water and gas meters of the Energy dashboard.
- Rebuild the past days from the recorder in homes without solar panels too, with the water and gas used.
- Redraw every header: detailed house, hills and clouds, a state for each moment (charging, full or low battery, overcast, night, tariff period, Tempo red, tense grid, alerts), and an illustration of its own for each tab.
- Add a demo of the home without solar panels (`demo: true` with `view: home`).

### Fixes
- Read an apparent power under 100 VA in kVA: 85 VA were read as 85 kW.
- Read the grid of the Energy dashboard when it is stored as a single source.

## 1.22.0 - 2026-12-22

### Features
- Add **Header on phones** to Settings: Tall gives phones a 118 px header, with the scene under the title and the buttons.
- Draw the header, the tabs and the folded bar up to the edges of the screen on phones with a status bar, a camera or a status capsule, their content staying clear of it.

## 1.21.0 - 2026-12-22

### Features
- Add detail to the solar and grid scene in the illustrated header.

## 1.20.1 - 2026-12-18

### Fixes
- Document roof panel `position`, shared-meter `panels`, and `system` options under `panels:` in the README.

## 1.20.0 - 2026-12-16

### Features
- Position detected and manual panels on each roof with YAML. A shared meter can cover several cells with one reading and one contribution to production (#85).

## 1.19.2 - 2026-12-16

### Fixes
- Fronius SolarNet batteries now show both directions when power points to either one-way sensor and its counterpart is enabled on the same device (#86).

## 1.19.1 - 2026-12-13

### Fixes
- **Copy over plain HTTP**: the panel's copy buttons now work when Home Assistant is reached over plain HTTP (its LAN address), where the Clipboard API is unavailable: they fall back to a hidden text field, and never show *Copied* when nothing was copied.

## 1.19.0 - 2026-12-13

### Features
- Overview on a phone (#81): at 600 px wide or less, the energy flow is drawn top to bottom — **Solar** above **Home**, **Battery** and **Grid** below it, the large consumers two per row — with the same links, colours and moving dots as the wide drawing, and a badge on each busy link whose arrow points the way the power goes. The moving dots stop when the system asks for reduced motion. The wide drawing does not change.
- Overview, today's production chart (#81): power sold to the grid and battery charging are drawn below zero (battery discharging above), as translucent areas; the axis keeps starting at zero when nothing leaves the home. The floating tooltip is replaced by a box under the chart with the values of one five-minute moment (the latest by default): hover it with the mouse, tap or drag along it with a finger (tap the same moment again to go back to the latest; a vertical swipe only scrolls the page), or select it and use ← → (Home / End, Escape for the latest) with the keyboard. On a narrow screen the chart is drawn narrower so its labels stay readable. Forecast, clipping, inverter maximum, battery %, large consumers and the 7 d / 30 d / 12 mo bars stay as they were.
- The energy flow's accessible name is translated.

## 1.18.1 - 2026-12-13

### Fixes
- Overview, today's production chart (#81): a five-minute reading missing from the history no longer looks like a measurement. The curves used to join the points on either side of a gap; now a single missing reading is bridged with a dotted guide and a longer gap stays open, while a measured zero is still drawn. Hovering a missing time shows **No data** instead of the nearest reading.

## 1.18.0 - 2026-12-13

### Features
- New icon, in the shared style of the ha-* integrations: a rounded tile in the colour of its family, a white pictogram that says what it does and a round badge for the detail (mdi:solar-power-variant + mdi:home-battery).

## 1.17.2 - 2026-12-12

### Fixes
- Overview energy flow (#76): a battery charged from the solar surplus is now fed by a direct **Solar → Battery** link instead of seeming to go through the home. The surplus (solar production minus the home's consumption, capped at the charging power) goes on that link; the rest of the charge stays on **Home → Battery**, and a discharge still flows **Battery → Home**. Each link has its own power label. It is an estimate for the drawing only, not a measure of where the energy comes from: the figures, the sensors and the control do not change. Without a solar or a home reading, the whole charge stays on the home link as before.

## 1.17.1 - 2026-12-10

### Fixes
- Overview (#76): the grid and battery links of the energy flow now join the **Home** node instead of the **Solar** node, which made it look as if the grid (or the battery) fed the panels. Importing flows from the grid to the home and exporting from the home to the grid, discharging from the battery to the home and charging from the home to the battery; a link without exchange stays idle. Each power label sits just above its link. Only the drawing changes, not the figures.
- Overview energy flow: the moving dots keep the same spacing and speed on the short battery and grid links as on the long ones, instead of bunching up.
- Overview energy flow: the nodes' icon badges are tinted from each node's colour instead of fixed pastels, and the home's "% solar" line uses the theme's OK colour, so both stay readable with a dark theme.
- Overview energy flow: the faint bluish rectangle around each node's corners (its shadow cut by the drawing) is gone.
- Every tab: icon badges, alert tiles, event and alert statuses, source capabilities, verdicts and the header pills are tinted from the status colours (green OK, amber active, blue flow, red alert, grey at rest) instead of fixed pastels, so they read on a light or a dark theme; tiles share the 10 px radius.
- Buttons (save, copy, add, period selector, collapsed-tab buttons) follow the ha-* outline style: see-through face, thin outline, accent on hover, accent outline and icon when active, same size as before; the round buttons on the illustrated header keep their frosted face. The settings sub-tabs are underlined like the main tabs instead of filled pills. Text buttons have the 18 px radius of the ha-* cards, and the folded bar's tab pills follow the other ha-* panels (48 × 40, thin outline, the active one outlined in the accent without a tinted fill).

## 1.17.0 - 2026-12-09

### Features
- **Past days rebuilt from the recorder** (#71): the days before Energy Hub was added are rebuilt from the recorder's hourly long-term statistics — solar (`pv_energy`, else the `pv_power` mean), grid import and export (else the `grid_power` mean), battery charge and discharge energies — back to `commissioned` (or 800 days). Daily totals, home consumption and the half-hour draw feed the gains, the payback, the production per month and the offer comparator, instead of extrapolating the first days; each hour is valued at the price entity's mean, else the contract's price, else the flat price. Runs once after Home Assistant starts (again when `commissioned` moves earlier) and from a **Rebuild from the recorder** button in a new **History** box (Settings → Tariffs). Every solar source of the Energy dashboard is added up (two systems), or the solar power sensors when they outnumber the meters. A day Energy Hub recorded is never replaced; a day that produced without an export statistic is left out (its gains could not be told apart); rebuilt days have no 5-minute detail, so the trend analyses leave them out. The button is shown to administrators.

## 1.16.3 - 2026-12-09

### Fixes
- The page background a theme sets behind every page (`ha-panel-background`, e.g. the ha-christmas scenery) now really shows behind the panel: Home Assistant paints the custom panel's wrapper with the page color, which hid it; the panel makes that wrapper transparent.

## 1.16.2 - 2026-12-09

### Fixes
- The panel page is transparent, so the background a theme sets behind every page (`ha-panel-background`, Home Assistant 2026.12+, e.g. the ha-christmas scenery) shows behind the panel instead of being hidden by a flat color. Unchanged with themes that set no such background.

## 1.16.1 - 2026-12-05

### Fixes
- **Two systems, same string names**: strings or panels that two systems both call the same (FusionSolarPlus `pv_1` and Indevolt input 1 are both "String 1") now take their system's name, e.g. "String 1 (Indevolt)"; they shared one reading before, so one of them was lost.
- **The same inverter read twice**: when Huawei Solar and FusionSolarPlus (or OpenDTU and Hoymiles S-Miles Home) both see one inverter, its strings and panels are listed once, like its production.
- **Production tab**: panels are drawn on one roof per system, and the system headings only show when there are two systems.
- **Maintenance**: per-system costs no longer sent unused to the panel (they count in the payback only).

## 1.16.0 - 2026-12-04

### Features
- **Systems**: strings and panels are grouped by their source system (e.g. FusionSolarPlus and Indevolt), so two arrays stay apart in the Production tab; a system can be set by hand in YAML (`system:` on a string or panel).
- **Cost per system**: the installation cost can be declared per system (`installation.systems:`, keyed by the system's name), added to the installation's own cost in the payback; without a `commissioned` date of its own, the installation dates from its earliest system.

### Fixes
- **FusionSolarPlus**: the two MPPT inputs (`pv_1_input_*`, `pv_2_input_*`) and the optimizers (`optimizer_*_output_power`) are now detected as strings and panels; the grid import/export energies map to the plant's `imported_grid_energy` and `pv_feed_in_energy`.
- **Two arrays added up**: a second solar integration's `pv_power` is no longer dropped when a first one already fills the role — the coordinator sums the two, except for two integrations reading the same inverter (Huawei Solar / FusionSolarPlus, OpenDTU / Hoymiles S-Miles Home).

## 1.15.0 - 2026-12-03

### Features
- **Energy dashboard batteries, Home Assistant 2026.12**: their state of charge (`stat_soc`), name and usable capacity — a figure in kWh or a capacity sensor (`entity_capacity`) — are taken from the dashboard when it gives them, instead of being guessed.

### Fixes
- A battery of the Energy dashboard measured **per direction** (from the grid, from solar, to the home, to the grid — new in Home Assistant 2026.12) with no total energies no longer stops the detection: its energies are read per direction.

## 1.14.4 - 2026-12-03

### Maintenance
- New step-by-step [user guide](https://juju35.github.io/ha-energy-hub/), linked at the top of the README (#61): getting started, checking the detection, completing the setup, reading the panel, alerts, troubleshooting and a glossary.
- README: what you save in the panel's Settings tab (entity of each role, roof planes, strings, panels) wins over YAML, as it always did — the README said the opposite.

## 1.14.3 - 2026-12-03

### Maintenance
- README rewritten in plainer words: the panel's tabs at a glance, a minimal YAML example with a table of every key (the full example folded), and how it works in one table (#59).

## 1.14.2 - 2026-12-02

### Fixes
- Overview: the production chart now draws the grid (#57) — the power bought and sold today as two lines (solid grey for import, distinct from the dashed forecast, blue for export; also in the hover tooltip), and the energy bought and sold per day or month on the 7 d / 30 d / 12 m views. The import includes the large consumers on a separate meter, as the day's total does.
- Overview: the grid's energy of the day in the energy flow reads `← 29 kWh · → 0 kWh`, each with its unit and named in a tooltip (grid import / export); the arrows follow the drawing, where imported energy flows left to the home and exported energy right to the grid, instead of the ambiguous ↓ / ↑ (#57).

## 1.14.1 - 2026-12-02

### Fixes
- Settings → Sources: only the strings and panels you declared are listed as rows and counted; what the profile reads on its own (the MPPT inputs of a hybrid inverter, its PV inputs) is listed apart, below the rows, so a plant with two strings no longer comes back with four. Those units keep their Remove button, which adds their entities to the `ignore` list kept in the options (#41).
- Settings → Sources: the rows the tab shows save back exactly as shown — a unit whose power sensor was never set (or wired as voltage × current instead), and the read-only `declared` / `detected` flags the tab gets with each unit, no longer make the save fail and throw away what was typed (#51).

## 1.14.0 - 2026-12-01

### Features
- Overview: the energy flow gives the energy of the day next to each live power (#54): produced by the solar, consumed by the home, bought and sold on the grid (↓ / ↑), and drawn by each large consumer on a smaller line under its power.

## 1.13.6 - 2026-12-01

### Fixes
- Settings → Sources: a peak power typed in Wp in the kWp field of a string, a panel or a plane (5955 for 5.955 kWp) made the save fail; a value above 1000 is now read as Wp and saved in kWp, in the Settings tab as in YAML (#51).
- Settings: when a save fails, its reason shows next to the button instead of only in a tooltip, out of sight on a touch screen (#51).

## 1.13.5 - 2026-12-01

### Fixes
- Batteries: a `soh:` sensor that does not read a state of health (a capacity in Wh — 10240 for a 10.24 kWh BYD — or any value in an energy or charge unit, or above 110 %) is left out, and the health falls back to the estimate instead of showing 10240 %. A fraction (0.97) is read as 97 %. Days already recorded with such a value are left out of the 3-year curve (#47).
- Settings → Sources: an empty "Strings" or "Panels" list now says to add a row and save, instead of sending to the page it is on (#46).

## 1.13.4 - 2026-12-01

### Fixes
- Batteries: the estimated state of health pairs the energy charged with the charge it gained over the same intervals, instead of the day's lowest and highest charge, which often belong to different charges (full at midnight, empty at dawn, half charged by noon read as a worn battery). It is no longer estimated against an assumed capacity either, only against a known one (#47).
- Batteries: a battery declared in YAML takes the integration behind its `soc` / `power` sensors instead of showing as "yaml", so a hybrid inverter's battery is DC-coupled again; a new `coupling: dc | ac` key sets it by hand (#47).

## 1.13.3 - 2026-12-01

### Fixes
- Settings → Sources: a string or a panel filled in without a name is no longer dropped when saving (what was typed was lost): it is saved as "String n" / "Panel n", to rename at will. A capacity typed with a decimal comma (1,5) is read too (#46).
- Settings → Sources: the Save button pressed right after typing in a field (Safari does not focus buttons) is no longer replaced by a refresh of the panel before its click lands (#46).

## 1.13.2 - 2026-11-30

### Fixes
- Settings → Sources: removing a string or a panel the profile detected (an unused MPPT input…), renamed or edited since or not, now sticks — its entities join an `ignore` list kept in the options instead of coming back at the next detection. Declaring a unit again with one of those entities takes it back out of the list (#41).

## 1.13.1 - 2026-11-29

### Fixes
- Contrast: the panel's cards stand out from the page with a deeper soft shadow (raised cards with a thin edge in a dark theme) and their rows from the cards, as in the other ha-* panels.

## 1.13.0 - 2026-11-29

### Features
- Optional live export price: declare an `export_price:` entity in `entities:` (or in the Settings tab) to value exported energy at the price of its half hour, like the existing import price. 15-minute spot prices work wherever the price sensor exposes its current value. Without it, the static `tariff.export` price is used; days recorded before the setting, and the part of a day before it, keep their flat-price valuation.

## 1.12.1 - 2026-11-29

### Fixes
- Battery capacity: a reading found as the energy left (FoxESS Modbus `bms_kwh_remaining`) is checked against the charge before use. On some models it is the battery's size — 10.7 kWh at 18 %, which read as the energy left gave 59.6 kWh. A reading that stays put while the charge moves by 10 points or more is now taken as the capacity, one that follows the charge as the energy left, and nothing is shown until the charge has moved enough to tell; what is learnt is kept across restarts, and once decided a stray reading (a BMS reconnecting) no longer changes it. A battery whose reading is the energy left (#34) shows no capacity for the first hours after the update, until its charge has moved by 10 points. Declared in YAML as `remaining_energy:`, it is trusted as the energy left at once; the YAML export of the Settings tab writes it as `capacity:` once it turned out to be the size, and leaves it out while not judged yet (#36).
- An MPPT input with nothing wired to it is left out as soon as it reads near 0 V while another string is lit, instead of waiting for 1 kWh of history, if it never produced (a string that did and reads 0 V now is a fault and stays shown): the FoxESS PV2 still showed as *String 2 · −67 %* the day after 1.12.0 (#36).

## 1.12.0 - 2026-11-29

### Features
- A battery that reports the energy left in it rather than its size gets its capacity from that energy and its state of charge (`remaining_energy:` in YAML; FoxESS Modbus `bms_kwh_remaining` detected), above 10 % of charge; the YAML export of the Settings tab writes it (#34).

### Fixes
- A detected string or panel that never produced while the installation did (an MPPT input with nothing wired to it, such as a FoxESS PV2) is left out instead of showing as a string lagging by 99 %; it comes back at the next detection once it produces, and a declared one always stays (#34).
- The battery charge line of the day's curve shows for a battery that reports no capacity (#34).
- FoxESS Modbus batteries are DC-coupled (hybrid inverters): the battery tile and the DC / AC diagram no longer say AC (#34).
- Settings: the roof planes are named *Roof planes* (fr *Pans de toit*) instead of *Panels*, and the panels list and the installation summary no longer show a lower-case *panels* title (#34).
- Production → Strings: the energy and the power of a string are on two lines instead of running into each other (`0,0 kWh0,0 kW`) (#34).
- DC / AC diagram: a long battery name is cut with an ellipsis (full name on hover) instead of running out of its box (#34).

## 1.11.0 - 2026-11-28

### Features
- FoxESS Modbus profile (#32): PV total, PV1, PV2… strings, grid, home load, and the battery's state of charge, state of health, cycles, charge and discharge power, temperature and energies.
- A battery's capacity can be read from a sensor (`capacity:` in YAML, kWh, Wh or MWh; a sensor in another unit, such as Ah, is ignored) instead of a fixed `capacity_kwh`; a capacity sensor found by a profile is converted from Wh too (#32).
- The YAML export of the Settings tab writes the batteries' `capacity`, `soh`, `cycles` and `temperature` sensors.

### Fixes
- The Energy dashboard's battery is no longer added a second time when a profile already reads a battery on the same device (#32).

## 1.10.0 - 2026-11-28

### Features
- Settings → Panels & strings: every panel and every string of the installation is declared by hand — a name, its kWp, its tilt and azimuth (0–360°), a power entity or a voltage and a current, and how it counts in the PV total (`count_in_total`: unset as before, `true` to add a string the `pv_power` meter does not read, `false` to leave it out). The list is editable from the panel and from the options flow (third step, `installation`), an empty list removes the declaration, and the units a profile detects are listed for reference so nothing is typed twice. The Production tab shows every string with its readable name instead of the first four.
- The orientation of each string (kWp, tilt, azimuth) drives the clear-sky model per string, at the location of Home Assistant: losses and specific yield are computed unit by unit next to the installation-wide figures, and the snapshot carries a `losses.strings[]` entry per unit. The installed capacity stays the planes' (the strings' only when no plane is declared).
- Units next to every value: each entity field of the Settings tab says which unit it expects (`uh`, `uh_color`), so a sensor is not mistaken for a percentage or a price.
- FusionSolarPlus (Huawei FusionSolar cloud) detected as an added solar source: the plant flow sensor gives the installation total, each inverter its own power, and the inverters only serve as strings when the plant flow sensor is missing — plant and inverters never add up twice.
- Translations: the new panel keys in the 21 other languages, the new options step in the 22 translation files.

### Fixes
- A unit only detected by a profile was written back as a declared one and counted a second time on top of the `pv_power` role: the settings payload now marks each row with `declared`, and only the rows the user declared (or edited) are saved.
- A string declared in YAML before 1.10.0 (to name an MPPT input behind the inverter's meter) is no longer added on top of `pv_power`: only `count_in_total: true` adds a unit to the meter, and the PV total is added up once, in the coordinator — the history and the snapshot no longer add the declared strings a second time.
- The kWp of the declared strings and panels is no longer added to the planes': the capacity is not counted twice.

## 1.9.0 - 2026-11-27

### Features
- Panels and strings declared in YAML (`panels:` / `strings:`, a power entity or a voltage and a current, an optional kWp): for template sensors or any setup no profile finds; one reading the same entity as a detected panel renames it (#28).
- Your own detection profiles in `/config/energy_hub/profiles/*.yaml`, kept across updates; one named like a built-in profile replaces it, an unreadable one is skipped with a warning (#28).

## 1.8.1 - 2026-11-27

### Fixes
- Tiles have the 10 px corner radius shared by the ha-* cards.

## 1.8.0 - 2026-11-26

### Features
- Large consumers (EV charger, heat pump, air conditioning, water heater…): detected from the Energy dashboard's individual devices (keyed by their entity, so reordering them keeps their history), or declared under `consumers:` in YAML (a power or an energy entity, a kind, a name). With an energy entity only, the power is the slope between two changes of the energy, timed by the state's last change. Overview: each one is a node under the home in the energy flow, and a slice stacked under the consumption curve of the day, or a stacked bar in the 7-day, 30-day and 12-month charts; the tooltips list them. Each kind has its MDI icon (ev-station, heat-pump-outline, air-conditioner, water-boiler, power-plug-outline) and colour. (#24)
- A second tariff per consumer: `import_price` prices the kWh it draws from the grid, and `separate_meter: true` puts it on its own meter (heat pump and EV tariffs): no solar reaches it, its energy is bought apart and added to the home's consumption, the bill and the savings use its price, and the offer comparator keeps to the main meter. Settings → Tariffs lists each consumer with its price and its meter. (#24)
- The snapshot carries the consumers (`consumers`: power now, energy, solar share and cost of the day), the curve and the period rows their powers and energies (`c`); the equivalent YAML of the Settings tab includes them.
- Demo: an EV charger on its own meter and price, and a heat pump (heating in winter, hot water every early afternoon).
- Translations: the new panel keys in the 21 other languages.

## 1.7.0 - 2026-11-25

### Features
- Settings: choose the entity behind every role (solar power and energy, grid power and import / export, home load, forecast, irradiance, tariff price and colour) from the options flow or the Sources section of the panel's Settings tab — an empty field keeps the automatic detection, and the choice wins over the YAML block.
- Alternative data source: a role accepts several entities. The solar power role adds them up (several arrays, FusionSolar and Indevolt for instance); for the other roles the first entity that answers wins (power, price, tariff colour, irradiance), so a Zigbee / Linky module can stand in for the inverter's meter; a fallback that answers keeps the installation online.
- Panel: a "Entities" box on top of the Sources tab, one row per role, the detected entity as placeholder and a Save button talking to the admin websocket `energy_hub/set_entities`.
- Snapshot: the roles payload now lists every role (`all`), the entities chosen in the options (`configured`) and the detected ones (`detected`).
- Translations: the new options step and the panel keys in all 21 languages.

## 1.6.0 - 2026-11-24

### Features
- Profile: Indevolt solar batteries (`indevolt`, GEN1 BK1600/BK2500 and GEN2 PG2000), from the core integration or the INDEVOLT custom one — PV power and total production, the DC inputs as strings, meter power, state of charge, battery power, temperature, cycles, rated capacity and total charge / discharge energy; the battery packs stay out of the battery list and the home load is derived (the AC output is what the device feeds the house).
- Profile: Denky D4 read as a Linky meter (`denky_d4`, Tasmota Teleinfo driver) — grid power from SINSTS or PAPP, imported energy from EAST, BASE or Tasmota's ENERGY total (off-peak meters included), exported energy from EAIT.

## 1.5.0 - 2026-11-24

### Features
- Profile: Hoymiles S-Miles Home (`hoymiles_home`, HiBattery and other S-Miles batteries) — PV, home load and grid power, total yield, PV1/PV2… per micro-inverter, battery state of charge, temperature and daily charge / discharge energy (#11).
- Batteries whose power is an unsigned magnitude: a profile can give `charge_power` and `discharge_power`, two positive sensors, and the hub signs the battery power from them.

## 1.4.1 - 2026-11-24

### Maintenance
- The frontend source is split into ES modules: `src/energy-hub-panel/` (entry `src/energy-hub-panel/index.js`), cut at its sections (the English strings in `strings.js`; the other languages stay `frontend/i18n/<lang>.json`, fetched on demand). `scripts/build-frontend.mjs` assembles them, in their original order, into `custom_components/energy_hub/frontend/energy-hub-panel.js`, no longer committed; the tests, the screenshots and the release build them first. The release zip is unchanged.

## 1.4.0 - 2026-11-23

### Features
- Finances: an offer comparator replays the last 12 months of grid draw, half hour by half hour, under each EDF offer (Tarif Bleu Base, Heures Creuses, Tempo; Zen Week-End, Zen Week-End Heures Creuses, Zen Flex), subscription included, and says what switching would save. The grid is EDF's, embedded and updated by release; `tariff: offers:` overrides it or adds an offer of your own.
- Tariff: the contract and power are read from Tarif EDF, the price of the kWh now from its price entity, the day's Tempo colour from Tarif EDF or RTE Tempo and the Zen Flex day from EDF Zen Flex; YAML `tariff: contract:`, `kva:`, `offpeak:`, `price:`, `color:`.
- Savings and the bill value each half hour at its price (Tempo colours, off-peak hours) instead of a flat price.
- Expected production from the best reference found: a measured irradiance sensor (W/m², weather stations such as Ecowitt or WeatherFlow), then the solar forecast, then a weather entity's cloud cover (Kasten-Czeplak), then the clear sky; Settings shows which one is used. YAML `weather:` and `entities: irradiance:`.
- Profiles: Tarif EDF, RTE Tempo, EDF Zen Flex.

## 1.3.0 - 2026-11-23

### Features
- Alerts go to Notify Hub (`notify.notify_hub`) when it is installed and no `notify:` is set; the Settings tab shows the target as detected.
- `notify:` accepts a notify entity (sent with `notify.send_message`) as well as a legacy notify action.
- Notifications are written in Home Assistant's language (22 languages; regional variants use their base language).

## 1.2.0 - 2026-11-23

### Features
- 20 more languages for the integration and the panel: German, Spanish, Italian, Dutch, Portuguese, Polish, Serbian (Cyrillic and Latin), Romanian, Danish, Swedish, Bulgarian, Russian, Ukrainian, Hungarian, Slovak, Czech, Slovenian, Latvian and Greek. The panel ships English and fetches the other languages from `frontend/i18n/` when Home Assistant uses one (regional variants such as `pt-BR` use their base language).

### Fixes
- Panel: the trend unit, the 30-day axis label and the last hour label of the charge chart are translated and no longer clipped.

## 1.1.0 - 2026-11-23

### Features
- Banner: alert bell with its count; the collapsed bar keeps a condensed status pill; on narrow screens Refresh moves to Settings.
- Overview: period selector (Today, 7 days, 30 days, 12 months) and clipping drawn hatched.
- Batteries: the selected battery drawn with its level and reserve, autonomy and capacity tiles, charge of the day with its projection, state of health over 3 years with its projection, modules, cells as a modules × cells heat map (deviation, voltage, temperature) with balancing dots and drifting cells outlined, cell detail with its 30-day curve and drift diagnosis, spread trend projected to the threshold.
- Losses: events with their status (recurring, to watch, resolved), dates, days and energy.
- Finances: gains calendar over 6 weeks and the bill with and without solar.
- Settings: sub-tabs Sources, Installation, Tariffs, Alerts and YAML; clickable DC/AC layout with each element's capabilities and entities; attachment suggestions (a BMS to its battery, with how well their charges match); data quality of the last 24 hours; configuration checks with an action each.
- YAML: `cell_temperatures` and `cells_per_module` for a battery.

## 1.0.0 - 2026-11-23

### Features
- First release: Energy Hub integration and sidebar panel for solar installations.
- Detection of the installation from the Energy dashboard settings and 21 integration profiles (beta): Enphase Envoy, Huawei Solar, SolarEdge, SolarEdge Modbus Multi, Fronius, SMA, Solax Modbus, Solarman, Victron GX, Tesla Powerwall, OpenDTU / AhoyDTU, Anker Solix, EcoFlow Cloud, Zendure, Marstek Local API, Beem Energy, BLE Battery Management, ZLinky, Teleinfo, Forecast.Solar, Solcast; YAML to override any role, battery or price.
- Panel with an illustrated banner folding into a compact bar, and six tabs: Overview (energy flow, KPIs with their trend, day curve, alerts), Production (per-panel roof, strings, performance index, 12 months), Batteries (fleet, each battery, cells heat map and spread projection), Losses (cascade, clipping heat map, causes, events), Finances (payback ring, break-even projection with a price-rise slider, gains), Settings (configuration check, sources and capabilities, entities and freshness, YAML).
- Loss detection after the PV monitoring literature: clipping (PVAnalytics), soiling (RdTools SRR), degradation (year-on-year), recurring shading per panel, string and panel mismatch, export limitation, unavailability; performance index after IEC 61724-1.
- 12 sensors, the `energy_hub_alert` event, optional daily notifications and a sidebar badge with the number of alerts.
- Demo mode with a simulated installation and more than a year of history.
- English and French.
