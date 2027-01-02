---
title: Reading the panel
order: 5
icon: mdiViewDashboardOutline
subtitle: What each tab tells you, and what to look at first
---

> [!SUMMARY]
> Open **Overview** every day: what's happening now and today's results. The other tabs answer one question each — *are my panels working well?* (Production), *how are my batteries?* (Batteries), *what did I lose?* (Losses), *what does it save me?* (Finances), *what will the week cost?* (Heating), *when do I run the washing machine?* (Planner), *what does a shower cost?* (Uses). No solar panels? Go to [Without solar panels](#without-solar-panels).

## The banner

The illustrated banner at the top follows the moment: the sun on its arc, grey clouds when the sky is overcast, your battery and its level, the dots on the wire towards the grid when you sell or towards the home when you buy, a red mark on the roof for an alert. It also follows the tab: a solar field for Production, as many batteries as you have, each at its level, for Batteries, the shaded or dirty panel for Losses when that was detected, panels whose coins pile up for Finances, a jar per energy for **Budget** (the fuller, the more it cost this month), the electrical panel and the tools for **Settings**. **Heating** shows the day's temperature, what heats your home and the tank at its level; **Planner**, a 24-hour clock in the colours of the prices and the machine that waits for its hour; **Uses**, a shower, a cooker and a washing machine: the last two light up while a machine on a metering plug cooks or washes. The chip beside the title sums up the moment: what you produce, the battery charge at night, or the number of alerts; the bell carries their count. During the day, the line under the title gives the self-consumption; at night, the home's power and the battery autonomy. When you scroll, the banner folds into a compact bar with the tabs as round icons.

Under the banner are the tabs. **Finances**, **Budget**, **Uses** and **Settings** have several views: the row of pills at the top of the page, always in the same place, opens them.

## Overview

The tab to open every day.

![Overview tab](shot:overview|760)

- **Energy flow**: where the power goes right now between **Solar**, **Home**, **Battery** and **Grid**, with the energy of the day under each one. Large consumers (EV charger, heat pump…) hang under the home: the four drawing the most, each with its energy of the day and, beside the sun, the share of it that was solar. When the Energy dashboard counts devices inside one of them (a dishwasher behind a kitchen meter), the four largest of these hang under it. On a wide screen (1360 px or more), each row holds six of them instead of four. The solar, the battery and the grid each have their own link to the home; the moving dots show the direction: from the grid to the home when you buy, from the home to the grid when you sell, and the link stays still when nothing is exchanged. When the battery charges, the part that comes from the sun goes straight from **Solar** to **Battery**; the rest comes from the home. The live solar percentage under **Home** excludes power going to the battery. For example, if all 320 W of solar production charge the battery directly and the grid supplies the home's 600 W, the home shows 0% solar. This estimate does not change daily energy totals or bills. On a phone (a screen 600 px wide or less), the flow is drawn top to bottom: **Solar** above **Home**, **Battery** and **Grid** below it, then the large consumers two per row, and the devices counted inside them, linked to their parent when they all have the same one, or each with the name of its own; a badge on each busy link gives its power, its arrow pointing the way the power goes. The **−** button switches to the compact flow; **+** comes back. Under 1 kW, a power is told in W. Live powers update every 30 seconds by default; an administrator can shorten the live refresh while the panel is open (2 s, 5 s or 10 s) under **Settings → Sources → Live refresh**. It applies to the powers of the Overview (flow, machines) and to the header; the other tabs, the history and the sensors keep their 30 seconds.
- **Compact flow** (with or without solar): the house, and under it a tile per device with its power now and its energy of the day. Active links show their live power and direction. A device gets its tile once it draws 20 W or has used 0.05 kWh today, and keeps its place until midnight while the panel stays open. A green tile draws 20 W or more. The first eight are shown; **All devices** opens the whole list. To open the Overview on it, on every screen, an administrator chooses **Compact view** under **Settings → Sources → Energy flow**; a screen already open follows once its page is reloaded. The **−** and **+** buttons still change the view on one screen, until its page is reloaded.
- **SolarFlow**: with a single battery whose AC and DC inputs are both known, the part of the charge drawn from the grid is estimated from what you import, up to the AC input. It does not change any total.
- **The day's results**: what the panels produced beside the forecast, what the home used beside what came from the grid, then, compared with yesterday:
  - **Self-consumption**: the share of your production you used yourself;
  - **Self-sufficiency**: the share of your consumption covered by solar;
  - **Saved**: what solar saved you today;
  - **Losses**: the energy the panels could have produced but didn't.
> [!EXAMPLE]
> Today your panels produced **20 kWh** and your home used **15 kWh**. You used **12 kWh** of your solar directly or through the battery, and sold the other 8. Your **self-consumption** is 12 ÷ 20 = **60 %** (the share of your production you used). Your **self-sufficiency** is 12 ÷ 15 = **80 %** (the share of your needs covered by the sun); the last 3 kWh came from the grid.

- **Production chart**: switch between **Today**, **7 d**, **30 d** and **12 mo**. You see the production, the forecast (dashed), the consumption (large consumers stacked under it), the battery %, power bought and sold, and the clipping (hatched) above the inverter maximum line. On **Today**, what leaves the home is drawn below zero: power sold to the grid (blue) and battery charging (teal, the battery discharging is above zero). The box under the chart gives the values of one five-minute moment, the latest by default: hover the chart with the mouse, or tap and drag along it with a finger, to read another moment (tap that moment again to go back to the latest); with the keyboard, select the chart and use ← →, Escape goes back to the latest. Where no reading was recorded, the curve leaves a gap and the box says **No data**; a single missing five-minute reading is bridged with a dotted line. On **7 d**, **30 d** and **12 mo**, hover a bar for its details. On **Today**, the **Hour by hour** button shows instead the kWh bought from the grid and produced in each hour; the hour going on is marked **Incomplete**, and the solar line stops at the last full hour.
- **Machines**: each large consumer that used energy today or is drawing power now, with its kWh of the day and its power now (devices at 0 kWh and 0 W are hidden). With a budget, the month's spending shows too.
- **Alerts**: what needs your attention, if anything.

![The devices of a room under its meter](shot:flow-devices|560)

![Overview tab, 30 days](shot:overview-30d|760)

![Overview tab on a phone](shot:overview-mobile|320)

## Production

Are your panels doing their job?

![Production tab](shot:production|760)

- **Solar · kW**: today's production and its forecast (dashed). Tap or drag along the curve, or use ← →, to read a moment.
- **Specific yield**: the kWh produced per kWp installed. It lets you compare days, months and installations of different sizes.
- **Performance index**: what you produced against what the weather allowed. Around 100 % is normal; a lasting drop deserves a look.
- **Roof · yield per panel** (micro-inverters and optimizers): each panel as a percentage of the best one today, named below. Press a panel for its energy; the roof drawing opens under them. A panel always paler than its neighbours is probably shaded, dirty or faulty.
- **Strings**: the inputs of your inverter compared with each other.
- **12 months**: each month against the expected production (line).

> [!EXAMPLE]
> Your 3 kWp installation produced 12 kWh today: a **specific yield** of 4 kWh/kWp. Your neighbour's 6 kWp produced 24 kWh: also 4 kWh/kWp. Same result — your panels work as well as theirs, even if they have twice as many.

## Batteries

![Batteries tab](shot:batteries|760)

- **Only one battery**: the energy stored, what is available above the reserve, and the day as a **level** or a **power** curve to drag along.
- **Fleet**: all your batteries together, whatever the brand: charge, net power, **autonomy** (how long they last at the current consumption, reserves kept) and the **internal exchange** (one battery charging another: energy lost for nothing, to avoid).
- **Each battery**: level, **state of health** over 3 years, charge of the day, cycles, round-trip efficiency, temperature. A value marked **estimated** is computed by Energy Hub because the battery does not report it.
- **Modules**: select a Zendure battery to compare the packs linked to its controller. Each card shows the readings available for that pack: charge, power, voltage, maximum temperature and the lowest and highest cell voltages. The packs are already part of the battery, so their power is not added again.

> [!EXAMPLE]
> A pack with cells between 3.32 V and 3.34 V has a spread of 20 mV. If another pack reads 10 mV, the 20 mV reading gets an amber marker and a **Max** label. This compares the packs, not a fault threshold. **Max** beside a temperature identifies the warmest pack. These summaries do not tell you which cell is highest or lowest.

- **Cells** (with a BMS): a map of modules × cells. A cell that **drifts** away from the others is flagged, with the days left before the spread reaches the threshold (50 mV). *Follows the other cells: nothing to do* is the message you want.

![Battery cells](shot:cells|760)

## Losses

Where the production you didn't get went.

![Losses tab](shot:losses|760)

- **From potential to produced**: a cascade from what the sun allowed down to what you got, step by step.
> [!EXAMPLE]
> On a clear day, the sun allowed 22 kWh. 1 kWh was lost because the inverter was capped at noon (clipping), 0.5 kWh to the chimney's shadow in the morning (shading): you got 20.5 kWh. The cascade shows these steps one after the other.

- **Clipping · 30 days × hour**: when the inverter capped the production. A few hours on sunny spring days are normal; every day means an undersized inverter.
- **Causes · this month**: clipping, shading, soiling, export limit, unavailability.
- **Events**: each problem found, with its status: **Recurring**, **To watch** or **Resolved**.

**Soiling** and **degradation** show *learning* until there is enough history (90 days and two years).

## Finances

![Finances tab](shot:finances|760)

- **Paid back**: the share of the net cost (cost minus subsidy) already earned back, and the **break-even** date. Move the **price rise** slider to see how it changes.
- **Gains calendar** (press a day for its amount) and **gains per month**, and **where the gains come from**: direct self-consumption, energy restored by the battery, feed-in.
- **Bill with and without solar**: what you pay against what you would pay, this month or over 12 months.
- **Offer comparator** (France, EDF): replays your real grid usage under each offer and tells you whether another one would cost less. The three cheapest and yours show first; open the list for the others. It needs 14 days of grid readings.
- The days before Energy Hub was added count too: they are [rebuilt from the recorder](complete-setup.md#the-days-before-energy-hub-was-added).

> [!NOTE]
> The Finances tab needs your [installation cost](complete-setup.md#4-your-installation-cost) and [tariff](complete-setup.md#3-your-tariff).

- **Contracts** and **Simulator**: buttons at the top of the tab. See [Contracts](#contracts) and [Simulator](#simulator).

### Contracts

![Contracts view](shot:contracts|760)

In **Finances** or **Budget**, once your [electricity contracts](complete-setup.md#electricity-contracts) are described. One card per contract: the home, the controllable loads, the separate meter, the feed-in.

- **Year**: what was used, base price included, against the instalments paid. The dashed line on the twelve months is the instalment. **So far** says what would be to pay or to receive today; **At the end of the year** adds the coming months as they went last year, once they are known.
- **Month**: what was used and what is expected, against the instalment.
- **Where the money goes**: the consumers of that contract, its subscription and the rest.

> [!EXAMPLE]
> In March, the heat pump's card says *€210 to pay* so far, and *€40 to receive* at the end of the year: the winter cost more than the instalments, the summer will make up for it. No need to change them.

## Heating

What the coming week will use, and whether you really use less than last winter. The tab shows when something measures your heating: see [Your heating](complete-setup.md#your-heating).

![Heating tab](shot:home-heating|760)

- **The 7 days ahead**: kWh and money, day by day, from the cold, the wind and the sun announced. When your gas meter also counts the hot water and the cooking, they are included and the box says so.
- **Since October 1, against last winter**: what you used, and what the weather alone explains. The sentence below is what matters: *at the same weather, you use 4 % less*.
- **1 °C less outside**, **Day of strong wind**, **Sunny day**: what each one changes in your home, once your days have shown it.
- **Tank**: what is left, when it will be empty, and before which day to order.

> [!EXAMPLE]
> You used 7 % less than last winter, but the winter was milder: 4 % less was expected. Your new thermostat saved you the rest, about 3 %, not 7 %.

## Planner

When to run what. The tab shows once a price is known for the hours ahead.

![Planner tab](shot:home-planner|760)

- **Off-peak hours**, or the cheapest hours when the price changes through the day: when they start, how long is left, and the price.
- **The 24 hours ahead**: drag along the bars to read a half hour; each half hour is **cheap**, **normal** or **expensive**; the solar surplus expected is drawn with it, and the strip below turns red when the grid is tense.
- **The best moment**: for each machine, when to start it, what it costs then, and what you save compared with starting now. Press a machine for the details. A machine on a metering plug uses its own duration and energy, a water heater or an EV charger the power it [really runs at](complete-setup.md#large-consumers), the others the usual ones.
- **Surplus shared**: the appliances you listed under [`surplus:`](complete-setup.md#use-your-solar-surplus), and what each one is waiting for.

> [!EXAMPLE]
> It is 15:00. The dishwasher would cost 0.23 € now and 0.18 € at 22:00: set its delayed start to 7 hours.

## Uses

What happens in the home, recognised from the meters. **Administrators only.**

> [!WARNING]
> This journal tells when people are home. It is off until an administrator presses **Turn on**. Other users never see the tab, the journal stays on your Home Assistant and feeds no sensor and no notification. It has no time limit: delete a use with its bin, or everything with **Clear everything**. Removing the integration deletes it too. Tell the people who live with you.

![Uses tab, journal](shot:home-usages|760)

- **Today**: a line per use; press a bar to go to its entry in the journal.
- **Journal**: showers, baths, meals, laundry, with their duration, litres, kWh and cost. Hot water from gas is counted with the shower it heated.
- **To confirm**: when a use could be two things, choose; Energy Hub learns from the answer. A humidity sensor in the bathroom tells showers from the rest.
- **Cost of a use**: this month, on average.
- **A restart of Home Assistant** during a wash does not cut it in two: a cycle interrupted for 15 minutes at most goes on. When the plug also counts its energy, what it used meanwhile is added.
- **Appliances without a plug**: recognised on the main meter when it reports at least every 45 seconds. An oven or a hob that goes on and off with its thermostat is one use, shown a few minutes after it ends. One seen 5 times on 3 days is proposed: give it a name, or accept the light or switch that goes with it.
- **… of today's electricity explained**: what your plugs measured, what was recognised without one, the standby, and what stays unexplained.

> [!EXAMPLE]
> An appliance of 0.9 kW runs every evening around 20:00 for 51 minutes, and starts with the switch *Towel rail*. Press **It is Towel rail**: from now on, its runs and its kWh show under that name.

> [!NOTE]
> These are estimates. Under 150 W, or with a power that varies (heat pump, car), an appliance needs a metering plug. When you have plugs, *Checked against your plugs* says how many of their runs were found the same way, and how close their energy was.

### Machines

![Uses tab, machines](shot:home-machines|760)

- **The cycle going on**, in green, on the programme it follows (dashed): the time left, the end and the cost expected.
- **This month**: cycles, cost per cycle, and how many ran at the low price.
- **Which programme was it?**: Energy Hub learns the programmes from the power; you only name them, after 2 cycles alike.

This needs a metering plug on the machine, added to the Energy dashboard as an **individual device**.

## Simulator

*What if I had…* panels, a battery, another contract. In **Budget**, or in **Finances** with solar panels.

![Simulator](shot:home-simulator|760)

Move **Panels** and **Battery**, choose a **Contract**, type the **Price of the installation**. Your last 12 months are replayed half hour by half hour: what you would save a year, where it comes from, and in how many years it is paid back.

> [!EXAMPLE]
> 3 kWp and a 5 kWh battery for 9,500 €: 538 € less a year, paid back in 15 to 21 years. Move the battery to 0 and type the price without it to see whether it is worth its cost.

> [!NOTE]
> With less than a year of history, the days known are stretched to a year (30 days at least). The sun is an estimate, facing south at 30°: count 15 % either way. It is no quote.

## Without solar panels

When no solar source is found, the panel keeps **Settings** and replaces the solar tabs with **Overview**, **Consumption**, **Budget** and **Meters**. In the banner, the light of the meter follows the tariff: green off-peak, amber in peak hours, red on a Tempo red day; the pylon glows when EcoWatt says the grid is tense.

### Overview, without solar

![Overview without solar panels](shot:home-overview|760)

![Overview without solar panels, compact flow](shot:home-overview-compact|760)

- **Energy flow**: from the grid to the home, then to what draws the most right now. The grid gives the price of the kWh and when it changes; the home, the kWh of the day and what this moment costs per hour.
- **A good moment to run an appliance**: whether the price is at its lowest or the sun gives more than you use; otherwise, when the next low price comes. **Machines at work**, on metering plugs, show with the time left once a few of their cycles were seen.
- **Today**: the cost of the day and its share used off-peak. **Expected at month end**: the forecast, compared with your budget. **Standby**: what the home draws when it sleeps. **Tempo tomorrow**: the colour, as soon as it is announced (around 11:00). With EJP, **Tomorrow**: an EJP day or a normal one.
- **Advice**: shown only when there is something to gain, such as waiting for the off-peak hours or avoiding the hours when the grid is tense.
- **The day**: each hour's consumption, under the tariff periods and EcoWatt. The dotted bars show yesterday for the hours to come. **7 d**, **30 d** and **12 mo** show the days or months instead. Blue is *Period unknown*: days rebuilt from daily totals, or not known to be EJP days or not.
- **What uses electricity**: each measured appliance, the standby no appliance explains, and the rest.

![Overview without solar panels on a phone](shot:home-overview-mobile|320)

> [!EXAMPLE]
> It is 14:00 on a Tempo white day. The advice says: *wait until 22:00, the kWh goes from €0.1921 to €0.1536*. A dishwasher cycle of 1 kWh costs 4 cents less tonight.

### Consumption

![Consumption tab](shot:home-consumption|760)

- **Hour by hour**: the last 7 days, darker when you use more. Press an hour for its kWh. A dark column at the same hour every day is a habit, or a timer.
- **What uses electricity**: each appliance, over today, 7 days, 30 days or 12 months. With solar panels, the sun beside its share tells how much of its energy did not come from the grid. The arrow beside a name opens the devices counted inside it, such as the dishwasher behind a kitchen meter; their past days come from the statistics of their energy meter, with the solar share of the consumer they are in. A cost only counts the energy bought from the grid.
- **Standby**: the lowest power between 1:00 and 5:00, and what each measured appliance drew at that moment.
- **Standby over 30 nights**: when it goes up and stays up for three nights, the box says since when, and which appliance to check if one explains it.

> [!EXAMPLE]
> The standby went from 95 W to 117 W on 9 December. The box points at the TV and its set-top box: it no longer goes to sleep. Those 22 W cost about 3 € a month.

### Budget

![Budget tab](shot:home-budget|760)

- **The month**: electricity, water, gas and tank, each with what was spent so far (subscription included when it is known), the forecast, its budget and a year ago. With another [first day of the bill](complete-setup.md) than the 1st, its dates replace the name of the month, without the year ago.
- **Water bills**, with [Veolia Compteur](https://github.com/damien51/ha-veolia-compteur) and its option **Factures et mensualisation**: the next payment and the schedule, the last bill, the price really paid per m³, and this year against the last. Only administrators see them. With solar panels, they are at the end of **Finances**.
- **This year and the last**: month by month, with **Export as CSV**.
- **Monthly report**: the button at the top. The month that ended against its budget and a year ago, the gas at the same weather, what you gained by waiting for low prices, and the standby use. When your supplier publishes the water or the gas a few days late, that energy and the total come once the last day of the month is in.
- **Where the money goes**: the subscription, each measured appliance, the standby and the rest.
- **Where to save**: only what your readings can prove: the standby, moving 1 kWh a day to off-peak hours, a cheaper offer.
- The **Offer comparator**, the same as in Finances, the [contracts](#contracts) and the [simulator](#simulator).

Without a known price, this tab gives the YAML to add.

### Meters

![Meters tab](shot:home-meters|760)

The power drawn now against your subscription, the day's highest power, the tariff period and the contract (with a [price of your own](complete-setup.md#without-solar-panels) and no contract, no subscription is shown); then each meter with its index, the day, the month and its cost. **Statistics**, under each meter, opens the comparisons.

With [two meters in a row](complete-setup.md#large-consumers), the electricity is also told **by meter**: what the home bought, what the controllable loads bought and what you fed into the grid, each today, this month and at its own price. The price under the name is the one of now; when the kWh of the month cost another one on average, **Average** tells it under the cost. What you sold shows as a negative cost.

- **Electricity**: by **week, month or year**, or over the last 7, 14, 30 days or 12 months with the calendar button. The days are kept for 30 days: a month that began before is marked **Incomplete**.
- **Subscribed power**: the highest power of the year, and whether a smaller subscription would do (after 60 days, with a live meter).
- **Water**: the last 24 hours, and the litres per person and per day.
- **A meter your supplier reads once a day** (electricity too, without a live meter): the last reading and its date, often a few days old, instead of the index and today. The comparisons with last month and a year ago count the same days only. With [Veolia Compteur](https://github.com/damien51/ha-veolia-compteur), the index and that integration's own forecasts of the month show too.
- **Water and gas**: each by **week, month or year**, in volume or in money, with ‹ and › to go back to the first statistic of the meter in Home Assistant.
  - The dashed line is the week before, or the same days a year ago (the month before when last year is unknown).
  - Press a bar for its figures; in the year, it opens the month. A dashed frame is a day without a reading, a pale bar a month that is not complete.
  - With [Veolia Compteur](https://github.com/damien51/ha-veolia-compteur), the days above its high use threshold are red, and its forecast of the year shows. So do its last and next synchronisations, with a button to ask for the readings now: it does not make the supplier publish them sooner.
  - [Veolia Compteur](https://github.com/damien51/ha-veolia-compteur) also counts the month and the year itself: they show beside the **sum of the readings**, with the **difference**. A day not published yet explains most of them.
  - Under **Statistics**: the averages (7, 30 and 90 days, weekdays, weekend), the records of the year, and the changes.
- **Gas**: how much goes to the heating and how much to the hot water and the cooking, and the kWh per day by outdoor temperature.

 Water and gas show only when their meters were found. With solar panels, the first figure becomes the power you feed into the grid while you sell.

> [!NOTE]
> The use of water and gas is counted from the day their meters are read. Press **Rebuild from the recorder** in **Settings → Tariffs → History** to add the days before.

## Settings

What Energy Hub detected and what you can change: see [Check what was detected](check-detection.md) and [Alerts and notifications](alerts.md).

### Modules

The tabs of the panel, for the whole household. Only administrators see this page.

![Settings, Modules](shot:settings-modules|760)

- **Turn a tab on or off** with its switch, then press **Save**. **Overview** and **Settings** always stay.
- **Change the order**: drag a tab by its handle (or press ↑ ↓ on it), and move a whole group with its arrows.
- **Restore automatic tabs** shows again the tabs of what Energy Hub detected.

With solar panels, **Meters** turns on by itself when a water or gas meter was detected. **Consumption** and **Budget** are off: they count the energy you buy from the grid, not everything your home uses. **Heating**, **Planner** and **Uses** show when there is something behind them.

> [!EXAMPLE]
> You never look at Finances but want your water index at hand: turn **Finances** off, drag **Meters** first in its group, press the ↑ of **Home**, then **Save**. Meters is now the tab right after Overview.

> [!NOTE]
> Hiding a tab stops neither its measurements nor its alerts. When **Losses** is hidden, the bell opens **Settings → Alerts**.
