# Permission justification: `homey:manager:api`

Paste the text below into the App Store submission when Athom asks why the app needs this permission.

---

HousePulse is a set of dashboard widgets and flow cards that visualise the energy flows in a home: grid, solar, EV charger, home battery, electric car and home consumption. These values come from devices that belong to *other* apps (energy meters, inverters, chargers, batteries and cars from many brands). The Web API is the only way for an app to read them, so `homey:manager:api` is required for the app's core function.

**What the app reads**

- `devices`: the list of devices and the values of energy capabilities only: `measure_power` (and its sub-capabilities, e.g. `measure_power.solar`), `measure_battery`, the `meter_power` capabilities named in the device's `energyObj`, and `measure_voltage` (and its sub-capabilities) of the voltage meter the user chose, otherwise of the grid meter or the solar inverter, and `measure_current` (per phase) of the current meter the user chose, otherwise of the voltage meter or the grid meter. It subscribes to these capabilities, and to device availability, for the devices the user selected in the widget settings.
- `devices`: `class`, `virtualClass` and `energyObj`, to suggest suitable devices in the widget settings and to pick the right kWh meters, brand-independently.
- `zones`: zone names, only to show where a device is in the device picker.
- `apps.getApps`: the names and states of installed apps, to wait for the chosen apps at startup, to notice an app that restarts, and to name apps in the event list.
- `energy.getLiveReport`: Homey's own grid figure, only to recognise which of several meters is the whole-home meter.

**What the app does not do**

- It never controls other apps' devices or changes any capability, setting, flow, zone or other data in Homey. The only capabilities it sets are those of its own virtual devices (the calculated home consumption and today's figures). Its flow cards only start the user's own flows or answer a condition.
- It makes no network requests. All data stays on the Homey.
- It stores only its own state in app settings: which devices the widgets use, today's kWh totals per device, 62 days of daily totals, the power peaks of two months, today's highest grid voltage and phase current, the last 24 hours of power in quarter hours, kWh totals per month (25 months) and year (10 years), an ongoing charging session, the 20 latest finished ones, today's peaks, the count of today's missing minutes, today's and yesterday's totals per quarter of an hour and an event log.

**Scope and resource use**

- Listeners are only created for devices the user selected (or that the widget suggested), and released when the user removes them from the widget, or after 7 days without any widget showing them. The grid, solar, EV and battery devices of one widget are the exception: the flow cards and the history need them, so they are listened to until no widget has shown them for 90 days, or as long as one of the app's virtual devices is added.
- Capability updates are pushed to the widget in real time; there is no polling of devices.

**Diagnostics**

The app settings page shows a diagnostics report (device classes, energy metadata and chosen meters) so users of other brands can report problems. It is only shown to the user, never sent anywhere, and can hide device and zone names.

---

## `homey:manager:geolocation`

HousePulse reads the Homey's latitude and longitude to calculate the sun's position on the Homey itself. When the device chosen as "solar" reports production while the sun is down, its value most likely includes a home battery (common for hybrid inverters), and the widget tells the user to choose the inverter's PV input instead. The same calculation tells whether the sun is high enough for the panels to produce, for the flow card that reports solar production stopping in daylight. The location is only used for these calculations: it is not stored and never leaves the Homey.
