# Permission justification: `homey:manager:api`

Paste the text below into the App Store submission when Athom asks why the app needs this permission.

---

HousePulse is a set of dashboard widgets and flow cards that visualise the energy flows in a home: grid, solar (and wind or micro-CHP), EV charger, home battery, electric car and home consumption. These values come from devices that belong to *other* apps (energy meters, inverters, chargers, batteries and cars from many brands). The Web API is the only way for an app to read them, so `homey:manager:api` is required for the app's core function.

**What the app reads**

- `devices`: the list of devices and the values of energy capabilities only: `measure_power` (and its sub-capabilities, e.g. `measure_power.solar`), `measure_battery`, the `meter_power` capabilities named in the device's `energyObj` (or, without one, the common `meter_power` names such as `meter_power.imported` or `meter_power.charged`), `measure_voltage` (and its sub-capabilities) of the voltage meter the user chose, otherwise of the grid meter or the solar inverter, and `measure_current` (per phase) of the current meter the user chose, otherwise of the voltage meter or the grid meter. It subscribes to these capabilities, and to device availability, for the devices the user selected in the widget settings.
- `devices`: name, `class`, `virtualClass`, `energyObj` and the driver id, to suggest suitable devices in the widget settings, to pick the right kWh meters brand-independently, and to know which app a device belongs to.
- `devices`, only when the app Tibber Grid Rewards is installed: the `grid_reward_state` of that app's home battery device, to mark on two widgets when a Grid Rewards session controlled the battery. No prices or amounts are read.
- `zones`: zone names, to show where a device is in the device picker and in the diagnostics report.
- `apps.getApps`: the names and states of installed apps, to wait for the chosen apps at startup, to notice an app that restarts, and to name apps in the event list.
- `energy.getLiveReport`: Homey's own grid figure, to recognise which of several meters is the whole-home meter. It is also listed in the diagnostics report.

**What the app does not do**

- It never controls other apps' devices or changes any capability, setting, flow, zone or other data of theirs. The only capabilities it sets are those of its own virtual devices (the calculated home consumption and today's figures). It has no flow action cards: its flow cards only start the user's own flows or answer a condition. It also offers one flow tag, the free current on the main fuse.
- It makes no network requests. No data leaves the Homey through the app.
- It stores only its own state, in app settings: which devices the widgets use (with the main fuse, battery size and reserve the user set), which apps to wait for at startup, today's kWh totals per device and today's solar share of EV and battery charging, 62 days of daily totals, kWh totals per month (25 months) and year (10 years), the best days so far, the power peaks of two months, today's peaks, highest grid voltage and highest phase current, today's power curve and the last 24 hours of power and phase current in quarter hours, today's and yesterday's totals per quarter of an hour, an ongoing charging session and the 20 latest finished ones, figures for the battery, its estimated size and the base load, the count of today's missing minutes, an event log and a few timestamps so that the app does not repeat a flow. When the app stops, it also writes this state to a file in its own `/userdata` folder and reads it back at the next start.
- The user can export the history as CSV or a backup file from the app settings page, and import it again. An import changes only the app's own stored history.

**Scope and resource use**

- Listeners are only created for devices the user selected (or that the widget suggested), and released when the user removes them from the widget, or after 7 days without any widget showing them. The grid, solar, EV and battery devices of one widget are the exception: the flow cards and the history need them, so they are listened to until no widget has shown them for 90 days, or as long as one of the app's virtual devices is added. The Tibber Grid Rewards battery device is looked for once an hour and listened to without being selected.
- Capability updates are pushed to the app in real time, and passed on to the widgets only while one is open. In addition, a health check reads each watched device again every 5 minutes, to notice a device that stopped reporting or a listener that stopped working.

**Diagnostics**

The app settings page shows a diagnostics report (device classes, energy metadata, energy, voltage and current values, chosen meters and recent events) so users of other brands can report problems. It is only shown to the user, never sent anywhere, and can hide device and zone names.

---

## `homey:manager:geolocation`

HousePulse reads the Homey's latitude and longitude to calculate the sun's position on the Homey itself. When the device chosen as "solar" reports production while the sun is down, its value most likely includes a home battery (common for hybrid inverters), and the widget tells the user to choose the inverter's PV input instead. The same calculation is used to count no solar at night when an inverter is asleep, to leave night-time readings out of the solar figures, and to tell whether the sun is high enough for the panels to produce, for the flow card that reports solar production stopping in daylight. The location is only used for these calculations: it is not stored and never leaves the Homey.
