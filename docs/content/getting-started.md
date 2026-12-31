---
title: Getting started
order: 2
icon: mdiRocketLaunchOutline
subtitle: Install, add the integration, try the demo
---

> [!SUMMARY]
> Install from the Marketplace, restart, add the integration — there's no question to answer. The **Energy** panel then appears in the sidebar. No solar panels? The panel adapts to your home by itself.

## What you need

- **Home Assistant 2024.12** or later.
- **With solar panels, a production sensor**: the power or energy of your inverter, micro-inverters or solar battery, from any integration. **Without panels, a grid meter** (Linky, a meter on the main line…), or one the Energy dashboard knows by its statistics only, [read a day late](troubleshooting.md#my-linky-shows-no-power-and-today-is-empty). See the [list of supported integrations](https://github.com/juju35/ha-energy-hub#supported-integrations).
- **Nice to have**: the [Energy dashboard](https://www.home-assistant.io/docs/energy/) already set up, a grid meter (Linky, smart plug on the main line…) and a solar forecast integration ([Forecast.Solar](https://www.home-assistant.io/integrations/forecast_solar) or Solcast). Energy Hub works without them, but shows more with them.

> [!TIP]
> If your solar production already appears in the Energy dashboard, Energy Hub will find it.

## Install

1. Click this button to open Energy Hub in the Marketplace of your Home Assistant:

   [![Open in the Marketplace](https://my.home-assistant.io/badges/hacs_repository.svg)](https://my.home-assistant.io/redirect/marketplace_repository/?owner=juju35&repository=ha-energy-hub&category=integration)

   Or go to **Settings → Marketplace → Add from link** and add `https://github.com/juju35/ha-energy-hub` as an **Integration**.
2. Click **Install**.
3. **Restart** Home Assistant.

## Add the integration

1. Go to **Settings → Devices & services → Add integration**.
2. Search for **Energy Hub** and select it.
3. Leave the boxes as they are and confirm.

That's it: there is no question about your equipment. An **Energy** entry appears in the sidebar after a few seconds.

## Your first look

Open **Energy** in the sidebar. With solar panels, it has these tabs:

| Tab | Shows |
|---|---|
| **Overview** | What happens right now, and today's results |
| **Production** | How well your panels perform |
| **Batteries** | Charge, autonomy and health of your batteries |
| **Losses** | The energy your panels could have produced but didn't |
| **Finances** | What you save and when the installation pays for itself |
| **Settings** | What was detected, and what you can complete |

A water or gas meter adds the **Meters** tab. Without solar panels, the solar tabs leave their place to:

| Tab | Shows |
|---|---|
| **Overview** | What electricity costs now, today and this month |
| **Consumption** | What uses it, hour by hour, and the standby use |
| **Budget** | The month against your budget, and where to save |
| **Meters** | Your electricity, water and gas meters |
| **Settings** | What was detected, and what you can complete |

And in every home, when there is something to show:

| Tab | Shows |
|---|---|
| **Heating** | The 7 days ahead, two winters compared, the tank |
| **Planner** | The best moment to run each machine, once a price is known |
| **Uses** | The journal of showers, meals and laundry, for administrators; off until one of them turns it on |

Energy Hub chooses by itself: as soon as it finds a solar source, the solar tabs come back. See [Without solar panels](panel-tour.md#without-solar-panels). To choose the tabs yourself, see [Modules](panel-tour.md#modules).

> [!NOTE]
> Some figures need time. Right after installing, charts are short and some boxes say **learning**: Energy Hub collects data as it goes. Loss detection needs from 3 days (a string lagging) to 90 days (soiling); see [How long before…?](troubleshooting.md#how-long-before-i-see-everything).

Next step: [check what was detected](check-detection.md).

## Try the demo mode

The demo shows a simulated solar installation (two strings, sixteen panels, three batteries and more than a year of history) so you can explore every screen without solar equipment.

1. Go to **Settings → Devices & services → Energy Hub → Configure**.
2. Tick **Demo mode** and confirm.

To try the view of a home **without** solar panels, set both keys in YAML and restart:

```yaml
energy_hub:
  demo: true
  view: home
```

A **Demo** tag shows in the panel's banner. No notification is sent in demo mode. Untick the box to come back to your real installation: the history you had is kept, but nothing is recorded while the demo runs.

## Update

When an update is available, install it from the Marketplace, **restart** Home Assistant, then **refresh your browser** so the panel loads its new version.
