# HousePulse for Homey

See how electricity flows through your home, live on your Homey dashboard: grid, solar, EV charger and home battery around your home's consumption, with the state of charge of your battery and car, today's kWh totals and how self-sufficient you are.

![HousePulse for Homey](assets/images/xlarge.png)

**App ID:** `io.github.marlark.housepulse` · **SDK:** Homey Apps SDK v3 · **Homey:** Homey Pro, firmware ≥ 12.3.0 · **License:** MIT · **Languages:** English, Svenska, Norsk, Dansk, Deutsch, Nederlands, Français, Español, Italiano, Polski

---

## Contents

- [What is HousePulse?](#what-is-housepulse)
- [Requirements](#requirements)
- [Getting started](#getting-started)
- [The HousePulse Live widget](#the-housepulse-live-widget)
- [Widget settings](#widget-settings)
- [The Energy History widget](#the-energy-history-widget)
- [The Battery Flows widget](#the-battery-flows-widget)
- [Small widgets](#small-widgets)
- [Flow cards](#flow-cards)
- [Power peaks](#power-peaks)
- [Grid voltage](#grid-voltage)
- [Phase current](#phase-current)
- [Solar production stopped](#solar-production-stopped)
- [Battery health](#battery-health)
- [Virtual home meter](#virtual-home-meter)
- [Today's figures in Insights](#todays-figures-in-insights)
- [Which devices work](#which-devices-work)
- [Automatic device suggestions](#automatic-device-suggestions)
- [Today's totals](#todays-totals)
- [How data is kept up to date](#how-data-is-kept-up-to-date)
- [Waiting for other apps at startup](#waiting-for-other-apps-at-startup)
- [When devices disappear or go quiet](#when-devices-disappear-or-go-quiet)
- [Diagnostics](#diagnostics)
- [Export the history](#export-the-history)
- [Import the history](#import-the-history)
- [Privacy and permissions](#privacy-and-permissions)
- [Good to know](#good-to-know)
- [Troubleshooting](#troubleshooting)
- [Development](#development)
- [Translations](#translations)
- [Disclaimer](#disclaimer)
- [License](#license)

## What is HousePulse?

HousePulse adds a **HousePulse Live** widget to Homey's dashboards. It shows where your electricity comes from and where it goes, right now: from the grid and your solar panels, to your home, your EV charger and your home battery.

HousePulse doesn't connect to any hardware or cloud service itself. It reads the values of energy devices you already have in Homey (electricity meters, inverters, batteries, chargers and cars from any brand) and brings them together in one view.

## Requirements

- Homey Pro with firmware 12.3.0 or later (needed for dashboard widgets)
- At least one energy device in Homey that reports power (`measure_power`), for example an electricity meter (P1/HAN), a solar inverter, an EV charger or a home battery
- Optional: an electric car in Homey that reports its battery level (`measure_battery`)

## Getting started

1. **Install HousePulse** on your Homey.
2. **Add the widget.** Open a dashboard, edit it and add **HousePulse Live** from HousePulse.
3. **Done.** The widget picks your energy devices automatically and shows them right away. To use other devices, edit the widget and choose them in the settings. Pick **— None —** to remove a device.

Today's totals start counting from the moment the widget first shows a device. From the next day on they cover the whole day.

## The HousePulse Live widget

The widget shows five nodes: **Solar** at the top, **Grid** on the left, **Home** in the centre, **Home battery** on the right and **EV charger** at the bottom. Optionally a sixth, bottom right: an **extra consumer** of your choice, such as a heat pump, sauna or pool, connected to Home with a diagonal line. A **second extra consumer** goes bottom left, with its own colour and line. With both, the solar part of the EV charger's power sits on the charger's own line.

- **Live power** for every node, in W or kW.
- **Flow lines** between the nodes and Home. Moving dots show the direction (import or export, charging or discharging); they move faster and the line gets thicker as the power increases.
- **Solar to the EV right now:** beside the line to the EV charger, how much of its power is solar (*2.40 kW of 3.20 kW*), with the line's dots coloured by source. It is an estimate: everything that uses power gets the same mix of solar, grid and battery, and the battery brings the solar share of what it holds. The extra consumer shows the same figure in its details. Hidden without a grid value, without a solar part, and when the solar device reports production at night.
- **State of charge** as a ring around the home battery and around the EV charger (the car's battery level), with a % badge. The ring turns red below 20 %.
- **Home consumption** in the centre: measured by a meter of your choice, or calculated from the other devices (marked *Estimated*). With an extra consumer, Home shows the rest of the house.
- **Today:** solar production, energy bought and sold, EV charging and home battery charging with the share that came from solar, the extra consumer (kWh), self-sufficiency and solar self-consumption, right now and for today.
- **Battery:** under the home battery, how much of what it holds came from solar (*62 % solar*), once at least 0.5 kWh has been counted into it.
- **Details:** tap a node to see today's kWh, its power over the last 24 hours and which devices and values it reads (see [Node details](#node-details)).
- **Battery trade:** how much the battery has sold to the grid today.
- **Status per node:** *Import / Export*, *Producing*, *Charging / Discharging*, *Consuming*, *Idle*, *Offline*, *Device not found*, or *Last 14:02* when a value hasn't been updated for a while.
- **Light and dark mode** follow the dashboard, and the widget adapts its height to its content.

| Light | Dark |
|---|---|
| ![Widget, light](widgets/energy_flow_dash/preview-light.png) | ![Widget, dark](widgets/energy_flow_dash/preview-dark.png) |

### Node details

Tap a node (or focus it and press Enter) to open its details under the flow; tap it again or ✕ to close.

- **Today:** the node's kWh. For the home without its own meter, it is the app's moment-by-moment figure without EV charging (needs solar).
- **Last 24 hours:** the average power of each quarter hour. Tap or move over the curve for the time and value. For the grid, below the line is energy sold; for the battery, discharging. A calculated Home curve is left empty where one of its devices has no value. The curve starts when you install this version and fills up over 24 hours; time when the app wasn't running stays empty.
- **Values read:** each device with the capability read, its latest value and time (as the device reports it, before any *Invert sign* setting), and whether today's kWh come from a kWh meter or are calculated from power. Useful when a figure looks wrong.

### Self-sufficiency and self-consumption

Two different questions: **self-sufficiency** is how much of what the house used (home + EV) came from your own solar, directly or through the battery; **self-consumption** (Solar self-use) is how much of the solar you produced you used yourself instead of selling it.

All of these figures, and *charged from solar* below, come from one **energy mix**. At every moment the power flowing into the house comes from solar, grid import and battery discharge, and every consumer (home, EV, battery charging, export) gets the same mix. When you import 2 kW while the panels give 3 kW, everything in the house is 60 % solar; when you export, it is 100 %.

The battery remembers how much of what it holds came from solar, and its discharge brings that share along. A battery charged from the grid at night therefore does not make you self-sufficient the next morning, while one charged from the panels does.

| Figure | How it is calculated |
|---|---|
| Self-sufficiency now | The solar share of the mix right now |
| Self-sufficiency today | Home + EV use × solar share, added up over the day ÷ home + EV use |
| Self-consumption now | 1 − (export × solar share) ÷ solar production |
| Self-consumption today | 1 − solar sold ÷ solar produced, both added up over the day |

The "today" figures are counted moment by moment by the app, also while no dashboard is open, and start over at midnight. Counting from the day's totals instead (1 − bought ÷ consumption) breaks down when a battery trades with the grid: energy bought at night and sold later is neither used nor solar, and with such a battery the old formula showed 0 % on most days.

### Charged from solar

The EV and battery items show how much of today's charging came from your solar panels, for example *EV 12.4 kWh · 68 % solar*. It uses the same mix: an EV charged from a battery that was filled by the panels counts as solar.

### Battery trade

For a home battery the app also counts, with the same mix: how much it **charged**, how much of that came **from the grid** (everything that wasn't solar) and how much it **sold** (its part of what went to the grid). When the battery discharges while something goes to the grid, the export has the same mix as everything else, so the battery sold its share of the supply. The figures are in the widget's *Today* row (sold), in the Energy History widget (all three, per day) and in the daily summary.

**Where the battery's energy goes:** with the same mix, the app also works out how much of the battery's output went **to the home**, **to the EV** and **to the grid** (the sold figure). Tap the battery in the HousePulse Live widget to see today's three parts with their shares, or look at a day in the Energy History widget. The three always add up to what the app counted as discharged from power, which can differ a little from the battery's own kWh meter. An extra consumer, such as a heat pump, counts as part of the home. On the day you install this version, the home and EV parts start from that moment. Like the other mix figures they need solar and are estimates from power.

### Solar production at night

If the solar device reports production while the sun is down (from Homey's location), the widget says so. A hybrid inverter's own power and kWh meter often count everything the inverter delivers, including the battery, so "solar" would include the battery. Choose the inverter's PV input instead (for example a *Solar Input Power* value of the inverter or its dongle). The automatic suggestions already prefer that value when a device reports solar and battery separately.

## Widget settings

| Setting | Notes |
|---|---|
| Grid meter | Your electricity meter, or the grid value of a hybrid inverter. Positive = import, negative = export. |
| Invert grid sign | For meters that report export as positive. Off by default. |
| Solar inverter, Solar inverter 2 | Power and today's production of two inverters are added up. |
| Other production, its type and name | A wind turbine, micro-CHP or other source of your own. The top node becomes **Production**, with solar and the other source together and each one listed when tapped. It counts in self-sufficiency and own use. History, export, records, totals and the other widgets count solar only. Don't choose the same device as a solar inverter. |
| EV charger, EV charger 2 | Power of two chargers is added up. |
| Car (battery %) | Shown on the EV charger. Without a car, the charger's own battery level is used if it has one. |
| Home battery, Home battery 2 | Power is added up; the state of charge is averaged. Positive power = charging. |
| Invert battery sign | For batteries that report discharging as positive. Off by default. |
| Home consumption meter | Optional. Without it, consumption is calculated: grid + solar − battery charging − EV charging. |
| Extra consumer | Optional. A big consumer shown as its own node, e.g. a heat pump, sauna or pool. Heating devices are listed first. |
| Type of extra consumer | Heat pump (default), sauna, pool or other: sets the icon and the default name |
| Name of the extra consumer | Optional. Empty = the type is used as the name. |
| Second extra consumer, its type and name | Optional, the same three settings. Shown bottom left. The type is *Other* by default. Fill in the first one first: if only the second is set, the first place stays empty. |
| Names of the grid, solar, home, battery and EV nodes | Optional. Empty = the standard name in your language. A long name is cut off with "…". Also used as the title of the node's details. |
| Grid voltage meter | Optional. A device that reports the grid voltage, e.g. a three-phase meter. Without it: the grid meter's voltage, otherwise the solar inverter's. |
| Phase current meter | Optional. A device that reports current per phase. Without it: the grid voltage meter if it reports current, otherwise the grid meter. See [Phase current](#phase-current). |
| Main fuse | Not set (default), 16–63 A. The widget warns when a phase reaches 90 % of it. |
| Home battery capacity (kWh) | Optional, 0 = unknown. With several batteries, their total. Used by [battery health](#battery-health). |
| Home battery reserve level (%) | Optional, 0 = not set. The Energy History widget then shows how long each day the battery was below it. |
| Mark values as old after | 5, 10 (default), 30 or 90 minutes, or never |
| Show today's totals (kWh) | On by default |
| Turn off the moving dots | Off by default. Saves work on older wall tablets; the lines still show where the power goes. The dots are also off when the device asks for reduced motion. |

Every device picker starts with **— None —**, to remove a device from the widget (Homey can't empty a picker otherwise).

## The Energy History widget

The last 7 or 30 days as bars: energy **bought**, **solar** production and energy **sold** (kWh), and below them **self-sufficiency** and the EV's **solar share** (%). Tap a day for its figures, including its [battery trade](#battery-trade), highest grid voltage, the time **without the grid** and the home battery's **lowest level** (and with a reserve level set in the HousePulse Live widget, how long it was **below the reserve**), or open the table. *Without the grid* is how long the home bought no more than 50 W from the grid that day, counted every minute with a followed solar inverter or home battery; a minute without a grid value (an older one counts for 30 minutes) is not counted. The battery's level holds until the battery reports a new one, as many only report changes. Under the charts: this hour's power and forecast, the month's [power peaks](#power-peaks), the [grid voltage](#grid-voltage) and the [battery health](#battery-health) (each part can be turned off). Above them are **today's peaks**, with the time: the highest solar power and bought power (from the live values; no solar peak while the sun is down), and the highest **use**, which is home and EV together as an average over **5 minutes**, so shorter peaks show lower than they were (single readings would give false peaks when meters report at different moments; without solar it counts one reading a minute). A day where values were **missing** for 30 minutes or more has an orange line over its column, and its figures say for how long. A minute is missing when there is no grid value from the last 10 minutes, a followed device is unavailable or gone, or the app wasn't running (counted when it came back the same day; a day it didn't see end is told apart by `complete` in the export). Days before this version have no count. **Show months** lists bought, sold, solar, EV and the days counted for up to 12 months, counted from the install. With a followed home battery, **Battery through the night** says whether the battery lasted from 18:00 to 08:00 or when it was empty (at the reserve level, or 10 % without one), and on how many of the last seven watched nights it lasted. With a followed EV charger, the five latest charging sessions are listed with their start and end, energy and solar share (the app keeps 20; a session is defined as for the *finished charging* flow card, and the list starts empty).

| Setting | Notes |
|---|---|
| Days to show | 7 (default) or 30 |
| Show power peaks and voltage | On by default |
| Show battery health | On by default; shown only with a followed home battery |

The widget has no device settings: it shows the devices of your HousePulse Live widget (see below). The history starts the day you install this version and builds up one day at a time. The app writes today's figures every minute, also while no dashboard is open, so a finished day keeps what it showed just before midnight. 62 days are kept. A day when the app wasn't running stays empty.

### Which devices the history and the flow cards follow

Devices are chosen per widget, but flow cards, power peaks, voltage and history need one set for the whole home. The app follows the **grid, solar, EV and home battery of one HousePulse Live widget**; it needs a grid meter.

- When that widget's devices are changed, the app follows at once.
- With several HousePulse Live widgets that show different devices, the app stays with the first. Another widget takes over after 24 hours without the first being shown, or after 10 minutes if it has the same grid meter.
- The devices are listened to without an open dashboard, until no widget has shown them for 90 days.
- Changing the grid meter starts new power peaks and a new voltage maximum.

## The Battery Flows widget

A drawing of the home battery: on the left where its energy **came from** (solar and grid), on the right where it **went** (home, EV and sold to the grid). A wider band is more energy. In the middle: the charge level now, and how much of what the battery holds came from solar. Below: charged, discharged and the difference. Switch between **today**, **7 days** and **30 days**.

| Setting | Notes |
|---|---|
| Period shown first | Today (default), 7 days or 30 days |

- It follows the same devices as the [history](#which-devices-the-history-and-the-flow-cards-follow), and needs a home battery that reports power and a solar inverter among them.
- **Right now:** a line above the drawing says what the battery does at this moment (asked every 10 seconds while visible), and moving lines show it on the bands that are drawn for the chosen period. Parts under 50 W are left out. It says *unknown* when the values are old or don't fit together.
- The charge level and solar share in the middle are always those of **now**, also when you look at 7 or 30 days. The widget says when HousePulse didn't see an earlier counted day end.
- The figures are the [battery trade and where the energy goes](#battery-trade): estimated moment by moment from power, so they can differ a little from the battery's own kWh meter. Energy has no label: the app divides it by the size of the flows.
- The **difference** (charged − discharged) is what stayed in the battery or was lost on the way. A negative difference means the battery gave out energy it already held.
- 7 and 30 days only count days that have both sides, including today, and say how many when that is fewer. Where the energy went is counted from the day you installed the version that counts it; on that first day the home and EV parts are only partly counted.
- Without an EV charger the EV part is left out, as are parts under 0.05 kWh.

## Small widgets

Three widgets for one thing each. They have no device settings: they show the devices the app follows for the HousePulse Live widget (see [which devices](#which-devices-the-history-and-the-flow-cards-follow)), so set that one up first.

### Phase Current

One bar per phase with the current now and today's highest. With a **main fuse** set in the HousePulse Live widget, the whole bar is the fuse, a red line marks 90 % of it, and a warning names the phase that came that close today. It reads the same meter as [Phase current](#phase-current). The highest value per phase counts from the day you installed this version. **Tap a phase** for its curve over the last 24 hours (quarter-hour averages, so a short peak looks lower than today's highest value above; a gap means nothing was measured). Tap it again to close. The curves start filling when you install this version, and they are kept when the app restarts.

### Compact Energy

Grid, solar and home in one row, for a small space.

| Setting | Notes |
|---|---|
| Size | Small (values only), medium (with labels, the default) or large (with today's bought, sold and solar kWh) |

The figures follow the [virtual home meter](#virtual-home-meter)'s rule: a followed device without a recent value shows as *—* rather than as a wrong figure. Without solar there is no solar value.

### Base Load

What the house still uses in the quietest part of the night, with a line night by night and its trend.

- Between **01:00 and 05:00** the home's calculated consumption is read once a minute. The night's figure is the **lowest quarter-hour average**. The EV charger and the home battery are not included.
- Anything that runs all night without a pause, such as heating, is part of the figure.
- A night counts only when at least two hours of it could be worked out: every followed device needs a value. The figure appears after 05:00.
- Up to 62 nights are kept. Counting starts when you install this version; there is no figure for earlier nights.
- *Change* compares the latest night with the average of the seven days before it.

### Day Curve

How the day goes: solar, home and grid in one chart, from 00:00 to 24:00.

- One point per **quarter hour**, the average of the readings. A quarter hour with fewer than three readings stays empty, and the line has a gap there.
- **Grid** below the zero line means the home sells. **Home** is the use without the EV charger and the battery, the same as in Compact Energy.
- A dotted line marks the quarter hour going on. Tap or drag on the chart for the values of one quarter hour; tap the same place again to close it.
- **Battery** and **EV charger** (when you have them) are names above the chart. Tap a name to show its line, tap again to hide it. The battery is above the zero line while it charges. Lines for the extra consumers of the HousePulse Live widget are not included: the app follows those only in that widget.
- Under the chart: today's bought, sold and solar kWh.
- The widget follows the same devices as the HousePulse Live widget. The curve is saved at most once an hour and starts when you install this version. It starts over at midnight and when other devices are followed.

### Records

The best days so far: the **most solar in a day**, the **highest self-sufficiency** and the **most time in one day without buying from the grid** (the minutes added up, not one stretch), each with its date.

- Only whole days count: days when HousePulse ran over both midnights, the one that began the day and the one that ended it. So the day you install the app, and the day after, do not count. A day with an hour or more of missing values does not count, because its figures are too low or wrong.
- The records are kept apart from the 62 days of the history, so they stay when their day is gone. Days that are stored when you install this version are counted at once.
- Days read with **Import history** count too. A record is never lowered, also if a figure of its day is corrected later.
- **Settings → Tools → Reset records** removes them, for example after a wrong value. Counting starts again from the next day.
- The records follow no devices of their own, but come from the days the app stored. If you follow other devices, the old records stay.

### Solar use, car charging and single devices

- **Where the solar went** (Energy History): the day's solar split into what went into the battery, what charged the car, what was sold, and the rest, used at home. It is an estimate from the day's figures: the battery's charging from the grid is left out, and so is what the battery itself sold. Solar that went through the battery to the car counts as battery. A day is left out when a figure the split needs is unknown (for example a battery with kWh meters only). Parts that add up to more than the day's solar are scaled down.
- **Car charging** (Energy History): kWh for the last 7 days, this month and last month, and the solar part (when it is known for every day with charging). Last month shows only when the history still holds its first day (62 days are kept).
- **Each battery and charger** (HousePulse Live): tap the battery or EV node. With two devices, the details list each one with its power, state, charge level (when the device reports one) and today's kWh. The node stays their sum.

### Battery time, two weeks and two more cards

- **Full or empty** (HousePulse Live): with the battery's capacity set, the battery node shows about when it is full, or empty down to the reserve level, at the power it has now. Nothing shows below 100 W or more than a day away. It shows only with one battery: with two, their sizes and directions are not known.
- **Week against week** (Energy History): the last 7 finished days against the 7 before. A figure shows only when all 14 days are whole (the app ran from start to end and no hour or more is missing) and have it.
- **Base load card**: runs once after 05:00 when the night's base load is at least the chosen percentage above the average of the week before (at least three earlier nights with the same devices).
- **Week summary card**: runs just after midnight on Monday for Monday to Sunday, with a text to send as a notification. Figures are the sum of the days counted. If the app wasn't running when the week changed, the card runs when it starts again during the following week.
- **Record card**: runs after midnight when the day that ended beat a record. Not for the first value of a record, and not for imported days.

## Grid Rewards

With the app **Tibber Grid Rewards** and its home battery added to Homey, HousePulse marks when a session of that app controlled the battery: a shaded band in the Day Curve widget, and in the Battery Flows widget how long for the period shown, and whether it does so now. Only the battery's state is read, never money, and the car's sessions are not counted. That app asks Tibber every few minutes, so a mark can be that much late. Counting starts when you install this version. Without the app nothing is shown.

## Flow cards

| Card | Type | What it does |
|---|---|---|
| Solar surplus is above [W] for [min] | Trigger | To start an EV charger, water heater or pool pump. **Surplus** is power sent to the grid that doesn't come from the home battery, so a battery that sells to the grid doesn't count. Runs once; runs again after the surplus has been below 80 % of the limit. Checked at least every minute. Tag: surplus (W). |
| More than [W] from the home battery goes to the EV for [min] | Trigger | For example to pause the charger with your charger app's own flow card; HousePulse controls nothing. The battery's part is estimated: everything that uses power gets the same mix of solar, grid and battery, so a battery that also sells to the grid still counts partly towards the EV. Runs once; runs again after the power has been below 80 % of the limit. Needs a followed EV charger and home battery, and with solar also a current solar value (at night a sleeping inverter counts as 0). Tags: power from the battery to the EV (W), its share of the charging (%). |
| This hour's average import is heading above [kW] | Trigger | The forecast for the clock hour, if the current power holds. Checked from 5 minutes into the hour, at most once per hour. Tags: forecast, used so far, the month's third highest peak (kW; 0 with fewer than three days). |
| Yesterday's energy summary is ready | Trigger | Just after midnight, with the day that ended, as the history shows it. Tags: a ready-made `summary` text, date, bought, sold, solar, self-sufficiency (%), EV (kWh and % solar), battery charged, from the grid and sold, the battery's energy to the home and to the EV, and `missing_minutes`. The text says when the figures are incomplete. A figure that isn't known is 0 in its tag and left out of the text. If HousePulse wasn't running at midnight, it runs when the app starts again, as long as that is on the following day. |
| Last month's energy summary is ready | Trigger | Just after midnight on the first day of a month, for the month that ended. Tags: a ready-made `summary` text, month (`2026-11`), bought, sold, solar, EV (kWh) and `days`, the number of days counted: the first month, and a month with days the app didn't run, are partial. A figure that isn't known is 0 in its tag and left out of the text. If HousePulse wasn't running when the month changed, it runs when the app starts again during the following month. |
| The EV has finished charging | Trigger | For the followed EV chargers. A session starts at 300 W and ends after 15 minutes below it (or an hour without a value; a charger's value counts for 3 hours, because many only report changes); at least 0.5 kWh. A longer pause, such as charging on solar surplus, gives two sessions. Tags: a ready-made `summary` text (*The EV charged 18.2 kWh in 3 h, 74 % solar*), energy (kWh), duration (minutes), solar share (%; 0 without solar). Counted from power, so an estimate. |
| Grid voltage reaches [V] | Trigger | Runs once; again after the voltage has dropped 2 V below the limit, at most every 15 minutes. Tag: voltage. |
| Current on a phase stays at [A] for [min] | Trigger | The highest [phase current](#phase-current). Runs once; again after it has dropped 2 A below the limit. Tags: current (A), phase. |
| Solar production stopped in daylight | Trigger | See [Solar production stopped](#solar-production-stopped). Tags: device, power before (W), minutes. |
| The home battery has stood still for [min] | Trigger | The followed home batteries together charge or discharge less than 50 W. It doesn't count when they are almost empty while the house buys power, or at 95 % or more while power goes out to the grid: then they have a reason to stand still. *Almost empty* is at most 2 % above the reserve level set in the HousePulse Live widget, or 10 % or less without one. Without a battery value the time starts over. Runs once; runs again after the batteries have worked at more than 200 W. A planned pause, such as a battery that waits for a better price, also sets it off: add a time or a condition to the flow. Tags: minutes, battery level (%; 0 when unknown). |
| Solar surplus is / is not above [W] | Condition | The same surplus as in the trigger, right now |
| The home battery gives / does not give the EV more than [W] | Condition | The same estimate as in the trigger, right now |
| The home is / is not exporting to the grid | Condition | More than 10 W goes to the grid, also when the battery sells |
| Home battery is / is not below [%] | Condition | Average of the home batteries |
| Self-sufficiency [right now / today] is / is not above [%] | Condition | The same figures as in the widget. Needs solar. |
| An energy device stopped reporting / reports again | Triggers | See [When devices disappear or go quiet](#when-devices-disappear-or-go-quiet) |

A condition without a value to judge (no widget yet, device missing) stops the flow with an explanation, instead of answering yes or no. After the app restarts, the durations of the surplus, phase current and *home battery to the EV* cards start over, and such a card can run again.

## Free current on the main fuse

The flow tag **Free current on the main fuse (A)** is how many amps are left on the most loaded [phase](#phase-current): the **Main fuse** set in the HousePulse Live widget minus that phase's current, rounded down. It is there when the app follows that widget.

**It does not protect your fuse.** The values come from another app, can be several seconds or minutes late, and a flow reacts later still. Use a load balancer for protection.

- A tag can't be empty, so it is **0 when the app doesn't know**: no main fuse set, a meter unavailable, or any followed phase without a value for 90 seconds (a phase that has not changed counts for up to 5 minutes, while the same meter has reported another phase in the last 90 seconds). It also stays 0 unless **L1, L2 and L3** are all read (one value, a sum or an average could hide a full phase, so it does not work for a one-phase connection), and when the currents come from the same Homey device as the EV charger (also if you chose it), or as the solar or battery, unless you chose that device as the **current meter** (check under *What HousePulse uses* what is read). A meter that reports seldom therefore gives 0 much of the time. Check what your flow does at 0.
- Less room is passed on at once. More room only after it has lasted 10 seconds, as the lowest value seen in that time.
- With several HousePulse Live widgets showing the same grid meter, the **lowest** main fuse set among those seen the last day counts, also after the app restarts.
- It is set to 0 when the app stops.

## Power peaks

For capacity tariffs (used by grid companies in Sweden and Norway, among others): the app works out the average power **bought** in each clock hour, and keeps the month's **three highest hours on three different days**. Rules differ between grid companies, so check yours.

The figures come from the live power of the grid meter, so they are **estimates**: the grid company's meter decides the bill. The last value is held until the next report. Time when the app wasn't running, or the meter was unavailable or hadn't reported for 10 minutes, isn't counted. The triggers use the same rule. The conditions accept a value up to 30 minutes old, because some meters only report when the value changes. Clock hours assume a time zone a whole number of hours from UTC.

## Grid voltage

Solar inverters switch off when the grid voltage gets too high, around 253 V. The app follows the highest phase (`measure_voltage`, also one value per phase) of the **Grid voltage meter** chosen in the widget settings. Without one it uses the grid meter, and otherwise the solar inverter. Choose a meter when neither reports voltage, for example when the grid value comes from a Tibber Pulse or a Huawei SDongle and a separate three-phase meter has the voltage. The HousePulse Live widget shows today's highest value, and a warning from 250 V. Solar string and battery voltages are left out, as are values outside 180–280 V.

## Phase current

To see how close the home comes to its main fuse, for example when the EV and the battery charge from the grid at the same time. The app reads the current per phase (`measure_current` and one value per phase) of the **Phase current meter** chosen in the widget settings. Without one it uses the grid voltage meter if that reports current, otherwise the grid meter. A grid voltage meter that is also your solar, EV or battery device is passed over. If your grid meter is the inverter itself and it reports current, choose the right meter here. Solar string currents, sums and the neutral are left out. A current counts as positive also while exporting, and as old after 10 minutes.

The HousePulse Live widget shows each phase and today's highest value. With a **Main fuse** set, it warns from 90 % of it. This is for information and notifications only: **it does not protect your fuse.** Values arrive when the meter's app reports them.

## Solar production stopped

An inverter that stops in the middle of the day can go unnoticed for weeks. HousePulse checks each followed solar device on its own, so a second inverter doesn't hide the first. The flow card runs when a device that produced at least 500 W drops to (almost) nothing within 15 minutes and stays there for 15 minutes, while the sun is more than 3° above the horizon. It runs at most once a day per device (a restart of HousePulse starts that over), and the event is written to the event log.

Production that fades slowly (evening, thickening clouds) doesn't count. Snow sliding over the panels, sudden shade or an inverter you limit on purpose (for example at negative prices) can still set it off. A device that is unavailable or stops reporting is covered by [**An energy device stopped reporting**](#when-devices-disappear-or-go-quiet). If HousePulse restarts while the inverter is already stopped, it can't know that it produced before.

## Battery health

The Energy History widget shows the home battery's **round-trip efficiency** (discharged ÷ charged) over the last 7 and 30 finished days, from the battery's own kWh meters (otherwise counted from its power). A battery that holds more or less at the end of a period than at its start would distort the figure:

- With the **Home battery capacity** set in the HousePulse Live widget, the difference is counted in, and the number of **full cycles** (discharged ÷ capacity) is shown.
- Without it, the efficiency is only shown when the charge level at the start and the end differ by 5 percentage points or less.

It needs at least 7 finished days in a row with data, counted from the day you install this version. Only days when HousePulse was running over the midnight that ended them count; after a night when it wasn't, the counting starts again. Less than 5 kWh charged, or a result below 40 % or above 105 %, gives no figure. Meters on the battery's direct-current side give a higher figure than what you lose measured at the wall.

**Capacity estimate.** HousePulse also estimates the capacity from the battery's own charges and shows it as a suggestion in the settings page's checklist: *Estimated from 3 charges: about 10.2 kWh*. A charge counts when the level rises at least 30 percentage points without discharging on the way; it is measured between two reports of the battery's *charged* kWh meter, with the level at those moments, so a meter that reports only every half hour still gives the right figure (a charge with fewer than two meter reports doesn't count). The suggestion is the median of the latest five, shown from two charges on. It needs one battery device with a *charged* kWh meter of its own. Charging losses make it a few percent too high, and HousePulse never changes the capacity you entered. Choosing another battery starts it over.

## Virtual home meter

Add the device **HousePulse → Home consumption (calculated)** to get the home's consumption as a device: power now (W) and a kWh counter that only goes up. It has Insights and works in flows.

- **What it counts:** the same as the widget's calculated Home node, from the [followed devices](#which-devices-the-history-and-the-flow-cards-follow): grid + solar − battery charging − EV charging. The EV charger is left out because it is a device of its own. A home consumption meter chosen in the widget is not used.
- **Only complete figures:** if any followed device is missing a value, the meter shows no power and counts nothing for that time, so the counter can be **lower** than the real consumption. (A value near 0 W stays valid, as does no solar from a sleeping inverter at night.) It also shows no value when the result is clearly negative, which means a sign setting is wrong. Time when the app wasn't running isn't counted.
- **Homey Energy:** the device is **excluded from Energy by default**. The home's consumption is already made up of the other devices, so including it would count the same energy twice. Homey's own Energy figures are not changed by it. This default needs Homey 13.6.0 or later; on older firmware, turn on *Exclude from Energy* in the device's settings.
- While the meter is added, the followed devices stay followed without a time limit.

## Today's figures in Insights

Add the device **HousePulse → HousePulse today** to log today's figures in Homey's Insights, which keeps them longer than HousePulse's own 62 days: bought, sold, solar, EV charged, battery charged and discharged (kWh), self-sufficiency and the EV's solar share (%). The values are those of the history widget's **Today**, from the [followed devices](#which-devices-the-history-and-the-flow-cards-follow). They start over at midnight, and a value HousePulse doesn't know is empty. The device has no part in Homey Energy. While it is added, the followed devices stay followed without a time limit.

## Which devices work

HousePulse doesn't depend on a particular brand. It recognises devices through what Homey itself standardises:

| Homey information | Used for |
|---|---|
| Energy settings of the driver (`energyObj`): whole-home meter, generator, home battery, EV charger, electric car | Suggesting devices for each role and choosing the right kWh meters |
| Device class (`solarpanel`, `battery`, `evcharger`, `car`) | The same, for drivers without energy settings |
| `measure_power` and its sub-values (e.g. `measure_power.solar`) | Live power |
| `measure_battery` | State of charge |
| `meter_power` and its sub-values (imported/exported, charged/discharged) | Today's kWh |
| `measure_voltage` and its sub-values | Grid voltage |

**Hybrid inverters and dongles** that report solar, grid and battery in one device are supported: the pickers list each power value of a device separately (e.g. *Inverter – Solar power*), so one device can fill several roles. For batteries there is also a *State of charge only* entry, for when the power comes from another device.

## Automatic device suggestions

A role you haven't touched in the settings is filled automatically. A role where you chose a device, or **— None —**, uses your choice. Choosing one device never removes the suggestions for the other roles.

| Role | Suggested device |
|---|---|
| Grid | A whole-home meter. With several candidates: the one matching Homey's own grid figure (within 5 % or 50 W), otherwise a meter with an export meter over a circuit meter, otherwise the largest load. Sockets, lights and appliances are never suggested. |
| Solar, Home battery, EV charger | Devices marked as generator, home battery or EV charger, or with that device class (up to two each) |
| Car | A device marked as electric car, or with the class *car* |
| Home, extra consumers | Never suggested: always your own choice |
| Fallback | A power sub-value with a matching name (e.g. `measure_power.solar`, `measure_power.grid`, `measure_power.battery`) |

While suggestions are used, the widget shows *Devices you have not chosen are picked automatically*.

## Month and year totals

Under today's totals, the HousePulse Live widget shows **this month** and **this year**: solar, bought, sold and EV in kWh. Each finished day of the history is added once, also a day that ended while the app was stopped, and today is added while it counts. The first time, the days already in the history are included. While the count doesn't cover the whole month or year, it says *since* and the first date. They are counted for the [followed devices](#which-devices-the-history-and-the-flow-cards-follow), so a widget showing another grid meter, solar or EV charger doesn't show them. Changing the followed devices doesn't restart the count. Hidden together with today's totals.

## Compared with yesterday

In the **Today** row of the HousePulse Live widget, ↑ or ↓ after solar, bought, sold and EV says whether today is above or below **yesterday at the same time of day**; hold the pointer over a figure for yesterday's value. An arrow needs a difference of at least 0.1 kWh and 5 %. The app saves today's figures every quarter of an hour for this, so the arrows show from the second day, for the [followed devices](#which-devices-the-history-and-the-flow-cards-follow). On the days the clocks change, the comparison can have a gap or be up to an hour off.

## Today's totals

Today's kWh are counted by the app, per device and direction, and reset at midnight in Homey's time zone.

| Source | When |
|---|---|
| **The device's kWh meter** (exact) | The device has one: chosen from the driver's energy settings, otherwise from common names (`meter_power.imported`, `.exported`, `.charged`, `.discharged`, `meter_power`) |
| **Calculated from power** (marked ≈) | The device has no kWh meter for that direction, or a power sub-value is used. The last reported power is held until the next report, for at most 2 hours. |

- **Midnight:** the meter reading at midnight is estimated between the last reading before and the first one after, so the day boundary is right even when a meter reports rarely.
- **Restarts:** totals and meter readings are saved, so today's figures continue after Homey or the app restarts. Time when the app wasn't running is covered by kWh meters, but not by calculated (≈) figures: gaps longer than 10 minutes are not guessed.
- **When no dashboard is open:** the app keeps counting for every device a widget has shown in the last 7 days (90 days for the [followed devices](#which-devices-the-history-and-the-flow-cards-follow)).

## How data is kept up to date

| What | How |
|---|---|
| Live values | Pushed to the widget as soon as a device reports them, at most once per second per value (the newest value always arrives; today's kWh use every report) |
| Availability | Devices going offline, coming back or being deleted are shown right away |
| Widget refresh | Every minute the widget checks in with the app and gets a fresh snapshot. Paused while the dashboard is not visible (screen off, another app), together with the flow animation; caught up at once when shown again |
| Old values | Re-evaluated every 30 seconds (while visible) |
| Device list for pickers and suggestions | Cached for 30 seconds |
| Saved state | Every 15 minutes, right after midnight and when the app stops, and only when something changed (fewer writes to Homey's flash storage). Today's totals, the solar share, the history, the power peaks and the 24-hour curves change all the time, so the 15-minute save writes them at most once an hour. A restart or an update loses nothing; a sudden power cut can lose up to an hour of today's counting |

The app only listens to the capabilities it needs from the devices your widgets show. A device you remove from a widget is released right away (today's total is kept until the end of the day, in case you add it back); devices no widget has asked for in 7 days are released as well. The [followed devices](#which-devices-the-history-and-the-flow-cards-follow) are the exception: the flow cards and the history need them.

On start, the widget tells Homey it is ready before talking to the app, so the dashboard never hangs on a spinner. While data loads, nodes show *…*. Calls to the app time out after 10 seconds, and suggestions are retried every 15 seconds.

## Waiting for other apps at startup

After a restart Homey starts all apps at the same time, so the apps that own your energy devices (inverter, meter, charger) may still be starting when HousePulse starts. Until they run, their devices report nothing or old values.

Under **Apps → HousePulse → Settings → Wait for apps at startup** you tick the apps to wait for. Only the apps that have devices in a widget (and apps you already ticked) are listed; **Choose the widget’s apps** ticks all of them at once. Other apps with energy devices, and all remaining apps (with search), are behind *Show more* links. At startup HousePulse checks every 5 seconds whether they are *running*, and only then starts listening to devices. Meanwhile the widget shows *Waiting for apps…* with their names.

- The wait runs in the background, so Homey never considers HousePulse hung during boot.
- Apps that are not installed or are disabled are skipped: they will never start.
- After at most 10 minutes HousePulse starts anyway, and the settings page shows which apps did not run.

## When devices disappear or go quiet

The devices in the widget belong to other apps, and those apps sometimes lose their devices for a while: they crash and restart, re-create their devices, or lose contact with the hardware. HousePulse repairs itself instead of staying empty until you restart it.

| What happens | What HousePulse does |
|---|---|
| A device is removed | Shows it as missing but keeps today's totals, looks for it again every 5 minutes, and continues when it is back (same device). Forgotten only after 7 days without a widget showing it. |
| A value is missing when HousePulse connects (the app is still setting up its devices) | Listens again as soon as the device gets the value. |
| The device's app stops and runs again | Notices within a minute and listens to that app's devices afresh. |
| Homey has newer values than HousePulse received | Reconnects to the device; if that happens twice in a row, renews its whole connection to Homey. |
| A device has updated none of its values for 15 minutes (6 hours when it is at rest, below 10 W), although its app runs | Reconnects first. If it stays quiet, the flow card **An energy device stopped reporting** runs once; **An energy device reports again** runs when it is back. |

The flow cards have the device name, the app id and the number of minutes as tags. Use them for a notification, or to restart the device's app from a flow when its connection to the hardware hangs. Devices that only report a battery level (cars) are never called quiet: they sleep for hours. A device at rest (below 10 W, such as a battery that neither charges nor discharges) is given 6 hours instead: many apps write a value only when it changes.

The ten latest events are listed in plain words under **Recent events** on the app's settings page, and the last 50 under **Events** in the diagnostics report, so you can see afterwards why the widget had no data. A device that keeps going unavailable and available again becomes one entry with a count, so it does not fill the log.

## What HousePulse uses

**Apps → HousePulse → Settings → What HousePulse uses** lists the [followed devices](#which-devices-the-history-and-the-flow-cards-follow) by role, and the voltage and current values read. For each device: what it is used for, which power value is read, whether today's kWh come from one of its meters (named) or are calculated from power, and when the value last came. A checklist above says what is in place and what is missing, and warns when the solar value seems to include the battery.

## Diagnostics

Open **Apps → HousePulse → Settings** for the recent events and a diagnostics report: how the app sees your energy devices (class, Homey energy settings, chosen kWh meters, driver), which devices the widgets use and their values, the role each is followed as, the main fuse, battery capacity and sign settings, today's totals, the automatic suggestions, Homey's live energy figures, memory use, the most recent errors and events (devices missing, back, quiet, reconnected; other apps stopping and starting).

- **Hide device and zone names** is on by default, so the report can be shared as it is.
- **Copy report** copies it to the clipboard (or selects the text when copying isn't allowed).
- The page follows your device's light or dark mode.

Include this report when you ask about a device that isn't recognised or shows wrong values.

## Export the history

**Apps → HousePulse → Settings → Export history** makes a CSV file of all days HousePulse has stored (up to 62, today included): bought, sold, solar, EV, self-sufficiency, the EV's solar share, the battery's figures, its charge level, the highest grid voltage, the minutes values were missing, and at the end the minutes without the grid, the battery's lowest level and its minutes below the reserve level, and the night's [base load](#base-load) in watts (`base_load_w`), whether the home battery lasted the night (`battery_lasted_night`, 1 or 0) and when it was empty (`battery_empty_at_min`, minutes after midnight), and as the last column the minutes [Grid Rewards](#grid-rewards) controlled the battery (`grid_rewards_min`). **Copy CSV** copies it; **Download** saves it where the Homey app or browser allows that.

The format is the same in every language: commas between the columns, a dot as the decimal sign, dates as `YYYY-MM-DD` and English column names with units. An unknown figure is empty. `complete` is `no` for today and for a day HousePulse didn't see end. In an Excel set to a decimal comma (Swedish and many others), import the file with *Data → From Text/CSV* and choose the comma as delimiter and English (United States) as locale.

## Backup

**Apps → HousePulse → Settings → Tools → Backup** makes one file with the history, the month and year totals and the records, for a move to a new Homey. Widget and app settings are not in it. **Restore** checks the file first and says what it can add. A day that is stored already is never changed, and no day is counted twice: to a month that overlaps only in part with what is counted here, only the restored days are added.

## Import the history

**Apps → HousePulse → Settings → Tools → Import history** reads a file made by *Export history* again, for example after you have installed the app again or moved to a new Homey. Paste the text into the box, or choose the file.

1. **Check file** reads the whole file and stores nothing. It tells you how many days can be added, and which days are left out.
2. **Import** stores the days. It is only possible after a good check, and changing the text takes it away until you check again.

The checks are strict. If one line is wrong (a date that does not exist, a number that no day can have, the same date twice, a different number of cells), nothing is read, and the first wrong lines are listed. The columns are found by their names, so a file with fewer columns, columns in another order or extra columns still works. A file saved by a spreadsheet with `;` between the cells and a decimal comma works too.

A day that is stored already is **never changed**, so importing the same file twice does nothing. Today and days to come are left out, and so are days older than the 62 that the history keeps. The base load of a night comes back too, from a file that has the `base_load_w` column (files made before it was added have none). A day HousePulse started on after the install is already stored, though only in part: the import leaves it as it is.

## Privacy and permissions

HousePulse needs the `homey:manager:api` permission, because the values it shows belong to devices of other apps. It uses it to **read** devices, zones and Homey's live energy report.

It also uses `homey:manager:geolocation` to know where the sun is at your Homey's location: to spot a solar value that includes the battery, and to tell whether solar panels should be producing. The location never leaves the Homey.

- It never controls other apps' devices or changes anything in Homey. The only devices it writes to are its own: the [virtual home meter](#virtual-home-meter) and [today's figures](#todays-figures-in-insights).
- It makes no network requests: all data stays on your Homey.
- It stores only which devices the widgets use, today's totals, one row of figures per day for 62 days, the power peaks of the last two months, today's highest grid voltage and phase current, the last 24 hours of power in quarter hours, kWh per month (25 months) and year (10 years), an ongoing charging session, the 20 latest finished ones, today's peaks, the count of today's missing minutes, today's and yesterday's totals per quarter of an hour and the event log.

The full justification for Athom's review is in [`docs/PERMISSIONS.md`](docs/PERMISSIONS.md).

## Good to know

- **Signs differ between brands.** HousePulse expects the grid to be positive when importing and the battery to be positive when charging. If the calculated consumption stays negative for 3 minutes, the widget shows a hint, and says which *Invert … sign* setting is most likely needed.
- **Calculated consumption needs a grid value.** Without a home consumption meter, Home is calculated from the grid meter and the other devices. When the grid value is missing or old, Home shows *—* rather than a wrong figure.
- **Old values.** A value that hasn't been updated within the chosen time is dimmed and shows *Last 14:02*. Values close to 0 W never count as old, so solar panels at night aren't marked.
- **≈ means calculated.** A total marked ≈ is calculated from power because the device has no kWh meter. Totals from a kWh meter are exact.
- **The extra consumers are part of Home.** They are fed from Home, so their power is subtracted (both, if you use two) and Home shows the rest of the house. This assumes your home consumption meter (if you use one) measures the whole house, including the extra consumer. Self-sufficiency always uses the whole consumption.
- **Two devices per role are added up.** Power and today's kWh are summed; the state of charge of two batteries is averaged.
- **The "today" figures need grid and solar.** Without a solar device only the figures for right now are shown. Self-consumption is hidden while the solar panels produce nothing.
- **Self-sufficiency, self-consumption and charged from solar are calculated from power.** They use the live power of grid, solar, EV and battery, so they are estimates even when the kWh totals come from meters. Devices that haven't reported for 30 minutes are left out. After an update or a new setup they start counting from that moment.
- **The battery's solar share is an estimate.** The app counts what goes in and out (at most the capacity you have entered, otherwise 40 kWh), without knowing the battery's real contents or losses.
- **HousePulse's own meter is never read.** The [virtual home meter](#virtual-home-meter) isn't offered as a source.
- **Not a billing meter.** Figures come from your devices and may differ slightly from your electricity company's.

## Troubleshooting

| You see | What to do |
|---|---|
| *Looking for energy devices…* for a long time | The app or Homey is still starting. Suggestions are retried every 15 seconds. If it stays, choose devices in the widget settings. |
| *No devices selected* | No energy devices were found, or every role is set to *— None —*. Choose devices in the widget settings. |
| A device is missing from a picker | It doesn't report the needed value (`measure_power`, or `measure_battery` for the car). Check the diagnostics report for its capabilities. |
| The wrong grid meter was picked | Choose your meter under *Grid meter*. |
| *Consumption comes out negative…* | A sign is the wrong way round: use the setting the hint names. |
| *Last 14:02* on a node | The device hasn't reported a new value since then. Check the device in Homey. |
| *Offline* or *Device not found* | The device is unavailable or was deleted in Homey. Choose another device, or *— None —*. |
| Today's totals are marked ≈ | The device has no kWh meter; the figure is calculated from power. |

## Development

The app uses Homey Compose: edit `.homeycompose/` and `widgets/<widget>/widget.compose.json`. `app.json` is generated (by `homey app build`, `run`, `install` and `validate`); don't edit it by hand, but do commit it.

| What | Where |
|---|---|
| App manifest and app API | `.homeycompose/app.json` |
| Flow cards | `.homeycompose/flow/` |
| Widget settings and APIs | `widgets/<widget>/widget.compose.json` |
| Followed devices and their flow cards | `lib/app/home.js`, `lib/HomeSetup.js`, `lib/ThresholdWatch.js` |
| Power peaks, grid voltage, daily history | `lib/app/insights.js`, `lib/PowerPeaks.js`, `lib/GridVoltage.js`, `lib/DayHistory.js` |
| Energy History widget | `widgets/energy_history/` |
| Battery Flows widget (sums and layout in `public/js/battery-flow.js`) | `widgets/battery_flow/` |
| Daily summary and charging session flow cards | `lib/app/reports.js`, `lib/ChargeSession.js`, `lib/FlowTexts.js` |
| Node details: 24 hours of power | `lib/app/details.js`, `lib/PowerHistory.js` |
| Virtual home meter | `drivers/home_meter/`, `lib/app/homeMeter.js`, `lib/MeterCount.js`, images from `tools/make-driver-images.js` |
| Today's figures as a device | `drivers/day_figures/`, `.homeycompose/capabilities/`, `lib/DayValues.js` |
| Phase Current, Compact Energy, Base Load, Day Curve and Records widgets | `widgets/phase_current/`, `widgets/compact_flow/`, `widgets/base_load/`, `widgets/day_curve/`, `widgets/records/`, `lib/app/widgetData.js`, `lib/BaseLoad.js`, `lib/DayCurve.js`, `lib/Records.js` |
| Phase current, solar stopped, battery health | `lib/PhaseCurrent.js`, `lib/SolarDropout.js`, `lib/BatteryHealth.js` |
| App life cycle (start, tick, save), logging, the widget's subscribe call | `app.js` |
| Device listeners, sources, live values, availability | `lib/app/watchers.js` |
| Today's totals and energy mix pushed to the widgets | `lib/app/totals.js` |
| Homey Web API, device pickers, suggestions | `lib/app/devices.js` |
| Waiting for apps at startup, app list for the settings page | `lib/app/startup.js`, `lib/AppDependencies.js` |
| Diagnostics report, debug logging | `lib/app/diagnostics.js` |
| Shared constants (timings, event names, picker labels) | `lib/app/constants.js` |
| App API (events, history export and import, diagnostics, apps to wait for) | `api.js` |
| Role recognition, kWh meter choice, picker entries, suggestions | `lib/EnergyRoles.js` |
| Today's kWh (meters, calculation, midnight) | `lib/EnergyLedger.js` |
| Energy mix: self-sufficiency, self-consumption, charged from solar | `lib/SolarSplit.js`, `energyMix` in `flow-logic.js` |
| Sun position (night check) | `lib/Sun.js` |
| Widget API (`/subscribe`, `/suggest`, `/details`) | `widgets/energy_flow_dash/api.js` |
| Widget view and texts | `widgets/energy_flow_dash/public/index.html` |
| Widget calculations (no DOM, shared with the tests) | `widgets/energy_flow_dash/public/js/flow-logic.js` |
| Widget styling | `widgets/energy_flow_dash/public/css/style.css` |
| Self-repair, watchdog, event log | `lib/app/watchdog.js`, `lib/DeviceHealth.js`, `lib/EventLog.js` |
| Settings page, in three tabs: Overview (what HousePulse uses, events), Startup (apps to wait for), Tools (history export and import, diagnostics) | `settings/index.html`, `settings/settings.js` |
| History as CSV, and reading it again | `lib/HistoryCsv.js` (`historyCsv`, `parseHistoryCsv`), `lib/DayHistory.js` (`importDays`) |

`homey app run --remote` runs the app on your Homey, `homey app install` installs it permanently and `homey app validate --level publish` checks it before publishing.

**Live values:** the app sends live values (power, today's kWh, solar shares, voltage, current, device status) to the HousePulse Live widget only while a widget has subscribed in the last 5 minutes. A widget subscribes every minute while it is shown and gets the whole state in the answer, so nothing is lost while none listens. For the first 5 minutes after the app starts it sends anyway, since open widgets have not subscribed again yet. The diagnostics report counts what was not sent as `realtimeSkipped`, and shows the writes to storage per key under `load.storageWritesByKey`.

**Release:** `npm run release -- 1.2.3` changes the version in every file that holds it (`package.json`, `package-lock.json`, `.homeycompose/app.json`, `app.json`) and turns the CHANGELOG's *Unreleased* part into the new version, with today's date and the comparison links. Then add the store text for the version to `.homeychangelog.json` in every language, run `npm run validate` and `npm test`. The test `test/release.test.js` fails while a file has another version or the store text is missing.

**Tests:** `npm test` runs all tests in `test/` with Node's built-in test runner (Node 22 or later). They use a stand-in for the Homey runtime and devices (`test/helpers/fakeHomey.js`) and run the real widget in [jsdom](https://github.com/jsdom/jsdom), a development dependency that isn't packed into the app. They cover role recognition and suggestions, today's kWh including midnight and restarts, device listeners, releasing and live updates, saving, the widget's start-up, rendering and calculations, the diagnostics page and its load figures, the release files, that every text exists in every language and memory statistics in Homey's sandbox.

**Debug logging:** with `homey app run` (which sets `DEBUG=1`), the app logs, marked `[DEBUG]`:

- on start: every energy-relevant device with its class, Homey energy settings and chosen kWh meters, Homey's live energy figures and the automatic suggestion, and a self-check of the diagnostics report
- every widget subscription with its sources and their values, every source attached or released, and every live value
- every minute: widgets, watched devices, today's totals, counters and memory use

The widget then also shows a debug footer with its sources, events and warnings. An app installed with `homey app install` doesn't log or show any of this.

## Translations

All texts exist in English, Swedish, Norwegian, Danish, German, Dutch, French, Spanish, Italian and Polish:

| Texts | Where |
|---|---|
| Widget | `STRINGS` in `widgets/energy_flow_dash/public/index.html` |
| Widget names, settings, hints and flow cards | `widgets/<widget>/widget.compose.json`, `.homeycompose/flow/` |
| Texts of the other widgets | `STRINGS` in `widgets/<widget>/public/index.html` |
| Message of a flow condition without data | `NO_DATA` in `lib/app/constants.js` |
| Device pickers (*— None —*, *State of charge only*) | `LABELS` in `lib/app/constants.js` |
| Settings page | `locales/*.json` |
| Texts of the daily summary and charging flow cards | `TEXTS` in `lib/FlowTexts.js` |
| Capability and virtual device names | `.homeycompose/capabilities/`, `drivers/<driver>/driver.compose.json` |
| App Store description | `README.txt` / `README.<lang>.txt` |
| Changelog | `.homeychangelog.json` |

When adding a text, add it in every language of `test/helpers/languages.js`. `npm test` checks all the places above (`test/translations.test.js`): that every text exists in each language, that the locale files have the same keys, and that names the app fills in, such as `{name}` and `[[limit]]`, are kept. A new place for texts is added to `test/helpers/texts.js`. The test can't judge the wording.

Finnish is not included: Homey itself has no Finnish texts, so it would most likely never be shown.

The Norwegian, Danish, German and Dutch translations are new, and the French, Spanish, Italian and Polish ones are machine-made and have not been checked by native speakers. Corrections from native speakers are very welcome.

## Disclaimer

This is an unofficial, community-made app. It is not developed, endorsed or supported by Athom, or by the makers of the devices it shows. Brand and product names are used only to describe compatibility.

The figures shown come from your own devices. Totals marked ≈ are calculated, and no figure in the app is meant for billing.

## License

[MIT](LICENSE)
