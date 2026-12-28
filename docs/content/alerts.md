---
title: Alerts and notifications
order: 6
icon: mdiBellOutline
subtitle: Be told when something goes wrong, once a day at most
---

> [!SUMMARY]
> Energy Hub tells you when something is wrong — a water leak, a budget about to be exceeded, a panel lagging, a battery cell drifting, a sensor that stopped — **once a day at most**. Alerts show in the panel; to get them on your phone, give a notify target.

## The alerts

Energy Hub watches your home and raises an alert when:

| Alert | When | Example |
|---|---|---|
| **Clipping** | more than 0.3 kWh clipped by the inverter in the day | A sunny May day: the production stays flat at the inverter maximum from 12:00 to 14:00 |
| **String or panel lagging** | a string or panel under 90 % of its peers of the same orientation for 3 days | A panel always paler than its neighbours: a dead leaf, a loose connector |
| **Recurring shading** | the same dip on 10 clear days or more | Every morning at 9:00, the tree in the garden shades two panels |
| **Soiling** | more than 3 % of the production lost to dirt: a cleaning may pay | After a dry spring with pollen, the production slowly drifts down |
| **Cell drift** | a battery cell will reach a 50 mV spread within 14 days | One cell of the garage battery lags behind the others |
| **Battery to battery** | more than 0.1 kW sent from one battery into another | Two batteries of different brands charging each other at night |
| **Water leak** | water drawn in each of the last 24 hours | A tap left dripping: the meter never stops |
| **Leaking cistern** | the same small volume taken 6 times at regular intervals | The toilet refills itself every half hour |
| **Water running** | water running for 2 hours without a stop | The garden hose was forgotten |
| **Unusual water or gas use** | the last day read at more than 2.5 times the usual, above the last 4 weeks (published up to 10 days late by a supplier) | 900 L in a day instead of 300 |
| **Leak suspected** | several days in a row above the usual, as your water supplier's integration judges it | 3 days at 700 L instead of 300: a toilet that leaks |
| **High use** | the last day read above the usual, as your water supplier's integration judges it | The pool was filled |
| **Use while you are away** | water used during the absence set in your water supplier's integration | 40 L a day in an empty house |
| **Reading overdue** | no new reading for longer than your water supplier's integration expects | The supplier's site has published nothing for 6 days |
| **Heating drifting** | 15 % more over 2 weeks than the same weather used before | A window left ajar, a boiler to service |
| **Heating tank** | the reserve reached within 3 weeks at the weather to come | Time to order pellets before the cold |
| **Over the budget** | the forecast of the month above a budget, from its 5th day | 210 € expected for a budget of 170 € |
| **Standby use up** | at least 15 W and 12 % more, 3 nights in a row | The TV box no longer goes to sleep |
| **High price tomorrow** | a red, EJP or sobriety day announced for tomorrow | Run the laundry tonight |
| **Subscribed power** | 95 % of the subscribed power drawn | Oven, dryer and water heater together |
| **Laundry waiting** | a washing machine or dryer over for 30 minutes, its door still closed (a door sensor is needed) | The laundry is still inside |
| **Fridge or freezer using more** | 15 % more over 2 weeks, the warmth of the season taken off | A worn seal, ice, a door left ajar |
| **Source not updating** | an entity in use has been unavailable for 10 minutes | The inverter's Wi-Fi dropped: its sensors are unavailable |

Alerts show in the **Overview** tab and as a number on the **Energy** entry of the sidebar (red when one is an error). The rules are listed in **Settings → Alerts**, with the missing entities named under **Source not updating**. Only the rules that apply to your home show: none about panels without solar, none about batteries without a battery.

**Leaking cistern** and **Water running** need a water meter that reports live, not once a day. **Leak suspected**, **High use**, **Use while you are away** and **Reading overdue** come from [Veolia Compteur](https://github.com/damien51/ha-veolia-compteur), with the thresholds and the absence set there; the first two replace **Unusual water use** for the same days. **Laundry waiting** needs the machine on a metering plug and a door sensor on it. None of them needs the [journal of uses](panel-tour.md#uses).

### Turn an alert off

In **Settings → Alerts**, an administrator turns each alert on or off with its switch. In YAML, `mute_alerts: [budget, refill]` does the same and wins over the switches.

![Settings, Alerts sub-tab](shot:settings-alerts|760)

## Notifications

Each alert is sent when it appears, **once a day at most**, in the language of Home Assistant. One that lasts (a budget, a tank to fill) is not sent again every day; an error, such as a water leak, is sent again after a day. Nothing is sent in demo mode.

- **With [Notify Hub](https://github.com/juju35/ha-notify-hub)** installed, alerts go through it by default: its rules decide who receives them and when.
- **Otherwise**, give a target in YAML, for example your phone with the Home Assistant app:

```yaml
energy_hub:
  notify: notify.mobile_app_my_phone
```

A notify entity works too (`notify.send_message` is used).

## Use alerts in your automations

Every alert also fires an `energy_hub_alert` event, with `kind` (`clipping`, `string_lagging`, `shading`, `soiling`, `cell_drift`, `battery_exchange`, `leak`, `refill`, `long_flow`, `unusual_water`, `unusual_gas`, `heating_drift`, `tank`, `budget`, `standby`, `scarce_day`, `power`, `laundry`, `appliance_drift`, `stale`) and `severity`. For example, to flash a light on a cell drift:

```yaml
automation:
  - alias: Battery cell drift
    triggers:
      - trigger: event
        event_type: energy_hub_alert
        event_data:
          kind: cell_drift
    actions:
      - action: light.turn_on
        target:
          entity_id: light.garage
        data:
          flash: long
```

## Sensors

Energy Hub creates sensors you can use in your own dashboards and automations, each one as soon as your home has what it shows:

- **Solar**: self-consumption, self-sufficiency, performance index, solar energy today, forecast of tomorrow, surplus, specific yield, losses, clipping, soiling loss, battery fleet charge and power, autonomy, savings today;
- **Electricity**: price, price level (`cheap`, `normal`, `dear`), next off-peak hours, cost of the day and of the month, forecast of the month, standby use, and a binary sensor on during the off-peak hours;
- **Water and gas**: use of the day, cost and forecast of the month, and a binary sensor for a water leak;
- **Heating**: the 7 days ahead, and the day before which to order the tank;
- **Alerts**: how many there are (the list is in the `alerts` attribute).

> [!EXAMPLE]
> To be reminded to clean your panels, follow **Soiling loss**: an automation when it goes above 3 %, or a task based on a level in [Maintenance](https://github.com/juju35/ha-maintenance), which also keeps the log of the cleanings.

## Ask for the best time

The action `energy_hub.best_time` answers with the cheapest moment of the next 24 hours for an appliance. Give its **duration**, the **energy** it uses and, if you like, the time it must be **finished before**. The answer holds `start`, `end`, `cost` and `saving`.

> [!EXAMPLE]
> The dishwasher takes 2 h 30 and 1.2 kWh, and must be done by 7:00:
>
> ```yaml
> actions:
>   - action: energy_hub.best_time
>     data:
>       duration: "02:30:00"
>       energy: 1.2
>       before: "07:00:00"
>     response_variable: best
>   - action: notify.mobile_app_my_phone
>     data:
>       message: "Start the dishwasher at {{ (best.start | as_datetime | as_local).strftime('%H:%M') }}"
> ```
