---
title: Troubleshooting
order: 8
icon: mdiLifebuoy
subtitle: The usual questions, and how to fix what looks wrong
---

> [!SUMMARY]
> Most surprises come from a sensor read the wrong way (grid or battery sign), a value counted twice, or a browser that still shows the old version. Below, the usual questions and how to fix them.

## The Energy entry is not in the sidebar

- Check that the integration is added in **Settings → Devices & services**.
- Check that the panel is not hidden: **Energy Hub → Configure → Show the panel in the sidebar** (or `show_panel:` in YAML).
- After an update, **refresh the browser** (on the mobile app, close and reopen it).

## The panel is empty or says "missing" everywhere

Energy Hub found no solar sensor. Either add your production to the Energy dashboard, or pick it in **Settings → Sources → Entities**. See [My installation is not detected at all](complete-setup.md#my-installation-is-not-detected-at-all).

## Import and export are swapped

The grid power must be **positive when you buy** and negative when you sell. Some meters do the opposite. Create a [template sensor](https://www.home-assistant.io/integrations/template/) that inverts the sign, then select it as **Grid power** in **Settings → Sources → Entities**:

```yaml
template:
  - sensor:
      - name: Grid power (signed)
        unit_of_measurement: W
        device_class: power
        state_class: measurement
        state: "{{ -(states('sensor.my_meter_power') | float(0)) }}"
```

## A battery charges when it discharges

Its power sensor uses the other sign. Declare the battery in YAML with `power_sign: discharge_positive` (see [Batteries](complete-setup.md#batteries)).

## The production is counted twice

It happens when the inverter total and each of its inputs are both read. Energy Hub excludes the obvious double counts (they show in **Settings → Sources → Excluded**). For the others, click **Remove** next to the extra string or panel in **Settings → Sources**, or list the entity under `ignore:` in YAML.

## My YAML is not taken into account

1. The `energy_hub:` block must be in `configuration.yaml` (or a package), never in `custom_components/`.
2. It is read **at startup only**: restart Home Assistant after each change.
3. An invalid block is reported in **Settings → System → Logs** (`Invalid config for 'energy_hub'`).
4. What you saved **in the panel** for the entities, roof planes, strings and panels wins over YAML: empty it in the panel to let the YAML speak. For the prices, budgets and alerts, YAML wins.

## I have solar panels but see the view without solar

No solar source was found. Choose your production sensor in **Settings → Sources → Entities** (Solar power), or add it to the Energy dashboard: the solar tabs come back within the hour, or at once after a restart. While waiting, `view: solar` in YAML forces them.

## The costs are missing without solar panels

No price is known: give your `contract:`, or a flat price with `import:`, under `tariff:`. See [Without solar panels](complete-setup.md#without-solar-panels).

## I do not see the Uses tab

Only **administrators** see it. If you are one, check that **Uses** is on in **Settings → Modules**, then open the tab and press **Turn on**.

## No appliance is recognised without a plug

The main meter must report its power at least every 45 seconds: the box says **Meter too slow to recognise appliances** otherwise. A Linky read on its TIC output is fast enough; a supplier's integration that updates once a day is not. Appliances under 150 W, or whose power varies, need a metering plug.

## The gas costs far too much

Your meter counts in kWh but a price per m³ was given, or the other way round. In **Settings → Tariffs**, give the price of the **kWh** of your bill: Energy Hub converts the m³ with the factor of the bill.

## The week ahead is missing in Heating

It needs a weather entity with a **daily** forecast (`weather:` in YAML to choose another one) and 30 days of readings, some of them cold enough for the heating to run.

## A value says "estimated"

The integration does not give it (battery health, cycles, kWp…), so Energy Hub computes it. It becomes more precise with time. Give the real value in YAML if you know it (for example `capacity_kwh:` for a battery, `planes:` for the kWp).

## My Linky shows no power, and today is empty

Your meter is known by its **statistics** only: an app such as [Linky](https://github.com/bokub/ha-linky) imports yesterday's use once a day, and there is no sensor to read now. Energy Hub shows the last day published (**Read on…**), the month, the budget, the devices you measure and, after 14 days with their hours, the offer comparator. The days still awaited count at your average in the forecast of the month, never as zero.

The power now, the standby use and the appliances without a plug need a meter read live (ZLinky, Teleinfo…). As soon as one is set, it is used instead.

The devices of the Energy dashboard are completed from the statistics of their own meter, so what they drew before you added Energy Hub is not left in the *Rest of the home*. A plug added last week only counts from last week.

> [!TIP]
> In the Energy dashboard, edit the grid source and choose the **total costs** statistic of the same app: each day is then valued as it counted it, Tempo colours included. Without a tariff of yours, the devices are valued at its average price.

## How long before I see everything?

| What | Needs |
|---|---|
| Energy flow, today's results | right away |
| Gains and payback since `commissioned` | right away, when the recorder has the past statistics |
| String or panel lagging | 3 days |
| Recurring shading | 10 clear days |
| Forecast of the month (without solar) | 3 days |
| Planner | right away, once a price is known |
| Unusual water or gas use | 14 days |
| Heating: week ahead, drift | 30 days with some cold ones |
| Effect of the wind and the sun on the heating | 45 days |
| Tank: how long it lasts | 2 weeks |
| Two winters compared | the second winter |
| Subscribed power: does it fit? | 60 days |
| Simulator | 30 days; best after a year |
| Programme of a machine | 2 cycles alike |
| Appliance without a plug proposed | 5 uses on 3 days |
| Monthly report | a full month |
| Standby use | the first night; since when it went up, 10 nights |
| Offer comparator | 14 days of grid readings |
| Soiling | 90 days |
| Degradation | 2 years |

## The payback looks far too low right after installing

The past days come from the recorder's statistics of your energy meters. Check that `pv_energy` (and the grid energies) are set in **Settings → Sources**, or in the Energy dashboard, and that `commissioned` is right. Then press **Rebuild from the recorder** in **Settings → Tariffs → History**. If the box still shows no rebuilt day, the recorder has no statistics for these entities: they need a `state_class` (most energy sensors have one).

## The figures look wrong after an update

Restart Home Assistant **and** refresh the browser: the panel and the integration must have the same version.

## Something else

- Download the diagnostics (**Settings → Devices & services → Energy Hub → ⋮ → Download diagnostics**): they contain your detected installation only, no location and no history.
- Open an [issue](https://github.com/juju35/ha-energy-hub/issues/new?template=bug_report.md) with the diagnostics attached.
- Your device works well? [Validate its profile](https://github.com/juju35/ha-energy-hub/issues/new?template=profile_validation.md).

For Fronius SolarNet, keep both charge and discharge power sensors enabled. Setting `power` to either one pairs them automatically on the same device, and a Fronius battery without any power, in the YAML or in the Energy dashboard, finds them too. You can also name them yourself with `charge_power` and `discharge_power` (see [Batteries](complete-setup.md#batteries)). The combined reading uses charge minus discharge, independently of `power_sign`.
