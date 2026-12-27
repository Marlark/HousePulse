# Changelog

All notable changes to HousePulse. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and versions follow [Semantic Versioning](https://semver.org/).

The text shown in the Homey App Store is kept separately, per language, in `.homeychangelog.json`.

People from the [Homey Community](https://community.homey.app/t/163021) who help to find a bug are named in the version that fixes it, under **Thanks**.

## [Unreleased]

## [1.4.4] – 2026-12-27

### Fixed

- The values of the **HousePulse today** device have icons. Homey showed an empty box instead.

## [1.4.3] – 2026-12-26

### Changed

- The **Energy Flow** widget is now called **HousePulse Live**, in every language. It is the same widget: dashboards and settings are not affected.

### Fixed

- **Explanations of three Flow cards** now say what the app does: "The EV has finished charging" (a charger that only stops reporting can delay the card by about 4 hours), "An energy device stopped reporting" (6 hours for a device at rest) and "Self-sufficiency" (wind and micro-CHP count too).
- **Translations:** the weekly summary card no longer says that it sends a notification itself. Dutch now says Flow where it said electricity ("stroom"). Smaller errors are fixed in Swedish, French and Dutch.

## [1.4.2] – 2026-12-25

### Fixed

- **Calculated (≈) kWh** of a device without a kWh meter no longer grow for ever when the device stops reporting: its last power value is counted for at most 2 hours. A device with a steady power for longer than that, without a new report, is counted too low.
- **Flow triggers no longer run again after a restart** of the app or an update, for example when the solar surplus is still above the limit or a device is still silent. A limit that ran more than 12 hours ago counts as new.
- The flow card for a device that **reports again** now also runs when the app was restarted while the device was silent.
- **The Flow conditions "Solar surplus is above" and "EV charging from the home battery"** accept a grid value up to 30 minutes old, like the other conditions (before: 10 minutes). The triggers are unchanged.
- **Day Curve and Compact Energy** no longer lose solar (and in the curve the battery and the EV) when only the grid value is missing.
- **Day, week and month summaries** are no longer lost when the app isn't running at midnight. The flow cards run after the next start, for yesterday, last week and last month. Nothing older is sent.
- **CSV import** no longer counts imported days twice in the month and year totals. It happened when the days were newer than the last day already counted, for example on the day of the install. Totals that were doubled by an earlier import stay as they are.
- **The battery's solar share** no longer stays too high when the battery's capacity is entered. Charging losses built up to 40 kWh of solar charge that the battery did not hold.
- **Energy around midnight** is no longer lost with a kWh meter that reports seldom. The part of the increase from before midnight is added to the day that ended, and to its month and year. The day summary sent at midnight does not include it.
- **The day's last minute** is no longer lost: energy counted just before midnight is now added to the day that ended, and to its month and year.
- **Week against week** no longer compares a day the app did not see from its start, for example the day it was installed. The comparison therefore needs one more day of history.
- **The anonymized diagnostics report** no longer shows device and zone names or device ids in the list of recent errors and in the events' details.

## [1.4.1] – 2026-12-22

### Fixed

- The flow card for a device that **reports again** no longer runs when a silent device's app stops or the device becomes unavailable. It waits for a new value from the device.
- Energy Flow widget: the calculated **Home** shows — when the grid meter, the home battery, an EV charger or the other production has no current value, instead of counting it as 0 W. Solar without a value still counts as 0.
- Energy History widget: after tapping today's column, the widget follows the new day after midnight.
- A meter read only for the grid voltage or the phase currents is also reconnected when HousePulse misses its updates.
- The main fuse setting of a widget not seen for a day is no longer kept in storage.
- Energy History widget: the **where the solar went** bar stopped short of the full width on days with less than 1 kWh of solar.

## [1.4.0] – 2026-12-21

### Added

- Energy Flow widget: **other own production** besides solar, such as a wind turbine or micro-CHP (settings **Other production**, its type and name). The top node then shows **Production**: solar and the other source together, the ring split between them, and both listed when tapped. It counts in self-sufficiency and own use, also at night. The daily history, the export, the records, the month and year totals, the reports and the other widgets still count solar only.
- Flow cards (conditions) **The solar surplus is above** a number of watts, and **the home battery gives the EV more than** a number of watts.
- Energy History widget: **month by month** (bought, sold, solar, EV and the days counted) for the last 12 months.
- Energy History widget: **did the home battery last the night** (18:00–08:00): when it was empty, and how many of the last nights it lasted. The export has two new last columns, `battery_lasted_night` and `battery_empty_at_min`.
- Day Curve and Battery Flows widgets: **when Tibber Grid Rewards controlled the home battery**, if that app is installed. The export has a new last column, `grid_rewards_min`.
- Settings: **Reset records**. Counting starts again from the next day.
- Settings: **Backup and restore** of the history, the month and year totals and the records, for a move to a new Homey. A restore never changes a day that is stored already.

### Changed

- The day and week summaries **say when figures are incomplete**, with the new tags `missing_minutes` and `incomplete_days`.

### Fixed

- The day curve and the 24-hour curves could have a hole of up to an hour after an install or a Homey update. They are now saved every 5 minutes instead of once an hour.
- Today's kWh of a device could drop to 0 when HousePulse started before the device was ready, for example after a restart of Homey. The total is now kept.
- What HousePulse had counted could be lost when it was stopped. It is now also written to a file at the stop, and saved on Homey's stop event.
- The diagnostics report says when the app last stopped cleanly (`startup.cleanStopAt` for the settings, `startup.stopFileAt` for the file; empty if not).
- The flow card for a **solar surplus** did not run while the home battery had been at rest for more than half an hour (for example when it is full), because a battery then sends no new value.

## [1.3.1] – 2026-12-20

### Added

- The diagnostics report counts the **home updates** and the time they take (`homeUpdates`, `homeUpdateMicros`, `homeUpdatesWithin1s`).

### Fixed

- Phase Current, Compact Energy, Base Load, Day Curve and Records widgets showed **English** when Homey did not tell the widget its language. They now go by the language of the phone or browser, like the other widgets.

## [1.3.0] – 2026-12-16

### Added

- Flow card **Last week's energy summary is ready**: runs just after midnight on Monday, with a ready-made text to send as a notification and tags for bought, sold, solar, EV, the EV's solar share and self-sufficiency.
- Energy Flow widget: under the battery, about when it is **full or empty** at the power it has now. Needs the battery's capacity in the widget settings; empty means down to the reserve level.
- Flow card **The night's base load has risen** by at least a percentage, compared with the week before.
- Flow card **A new energy record**, when a finished day beats one of the Records widget's records.
- Energy History widget: **the last 7 days against the 7 before**, for solar, bought, sold and self-sufficiency.
- Energy History widget: **Where the solar went**, for the picked day and for the days shown: used at home, to the battery, to the car and sold. Estimated from the day's figures.
- Energy History widget: **Car charging** for the last 7 days, this month and last month, with how much came from solar.
- Energy Flow widget: with two batteries or two chargers, the details of the node list **each device** with its power, charge level and today's kWh.
- New widget **Records**: the most solar in a day, the highest self-sufficiency and the most time in one day without buying from the grid, each with its date. Only days that HousePulse followed over both midnights count. The records are kept apart from the 62 days of the history, and the days that are stored when you install this version are counted at once.
- New widget **Day Curve**: solar, home and grid over the day, one average per quarter hour, with a dotted line for now. Tap the chart for the values at a time. Grid below 0 means the home sells. Under the chart: today's bought, sold and solar kWh. Home is the use without the EV charger. Battery and EV charger lines can be shown with a tap on their name. Counting starts with this version, so the first whole curve comes after one day.
- Energy Flow widget: a **second extra consumer** (for example a sauna next to the heat pump), bottom left with its own colour, line, name and icon. Its power is also taken off Home, in the live value and in the 24-hour curve, and its kWh show under *Today*. The settings are the same three as for the first one. When both are used, the solar part of the EV charger's power sits on the charger's line.
- **Import history** (Settings → Tools): reads a CSV file made by *Export history* again, for example after installing the app again or moving to a new Homey. The file is checked whole first, and one wrong line means nothing is read. Days that are stored already are never changed, and today and days older than 62 days are left out.
- **Phase Current:** tap a phase for its curve over the last 24 hours, with the highest value and the red line for 90 % of the main fuse. The app starts saving the curves with this version.
- **Export history** has a new last column, `base_load_w`: the base load of each night. **Import history** reads it back.
- New widget **Phase Current**: a bar per phase with the current now, today's highest, and a warning close to the main fuse.
- New widget **Compact Energy**: grid, solar and home in one row, in three sizes.
- New widget **Base Load**: the lowest quarter-hour of the home's use each night, with the change from the week before and a trend. Counting starts with this version.
- Energy Flow widget: **Mark values as old after** has a new choice, 90 minutes, for devices that report only now and then (a heat pump that reports every 20 to 60 minutes).

### Fixed

- Energy Flow widget: the 24-hour curve of Home is no longer empty while the extra consumer (for example a heat pump) has no value. Like the Home node itself, it then shows the whole consumption of the house.
- The 24-hour curve of a node no longer has a gap after HousePulse starts again, for devices that only report when a value changes (solar at night, a resting charger, a battery). Their value has held since their last report, and the curve now shows that. Devices that report all the time still show a gap for the time HousePulse was not running.

### Changed

- Phase Current, Compact Energy, Base Load and Day Curve widgets: only the language in use is loaded. The other nine languages sit in separate files, as in the Energy Flow widget, and English is used if a file does not load.
- Day Curve asks for new figures every five minutes and when a quarter hour ends, not every minute.
- Base Load and Day Curve share one reading of grid, solar and home each minute, which saves a little work.
- Energy Flow widget: every minute the widget now only tells the app that it is still there. The full renewal (roles, meters and the whole snapshot) runs every 5 minutes, when the widget is shown again, and whenever the app does not know the widget (for example after a restart). Live values still arrive as events. This is much less work for a wall tablet that always shows the widget.
- Energy History and Battery Flows widgets: an answer is kept for 30 seconds, so several dashboards share the work. It is dropped at once when the app records new figures. The widgets also no longer make the app record the history again when it did so less than 30 seconds ago.
- Energy Flow widget: only the language in use is loaded. The other nine languages (about 30 kB of text) sit in separate files and are no longer read and parsed at every start. If a language file does not load, the widget shows English.
- Energy History widget asks only for the days it shows (7 or 30) instead of all 30. If that does not work on a Homey, it asks for all of them as before.

## [1.2.10] – 2026-12-11

### Changed

- The History and Battery Flows widgets do not draw again at the minute refresh when the answer is the same as before. This saves work on wall tablets, and the dashes in the Battery Flows drawing no longer restart every minute.

### Fixed

- Energy History widget: the days in the charts can be picked with the keyboard (Tab, then Enter or Space), and the focus stays on the day. A screen reader no longer reads the day's figures again every minute.
- Energy Flow widget: clock times ("last seen", the time of a reading, the chart readout) use Homey's time zone, like the History widget. A phone in another zone showed different times for the same moment.
- Energy Flow widget: Escape closes the details of a node, and when the close button is used by keyboard the focus goes back to the node instead of being lost.
- The three widgets: on older wall tablets (a WebView before Chrome 111 or Safari 16.2) the rings, lines, chart grid and soft fills were invisible, because they use `color-mix()`. They now have a plain grey fallback, and newer browsers look the same as before.

## [1.2.9] – 2026-12-11

### Changed

- Less work for the app: the date formatter is made once per time zone instead of for every power report, and the arguments of the flow cards are read again every 30 minutes instead of every minute (a flow that changes is still noticed at once).

### Fixed

- Today's kWh, the month and year totals and the history: a source that has no kWh meter of its own (only a power value) went on adding up its last power after it was removed from a widget, and while its device was unavailable or missing. It could add many kWh that never happened. The held power is now forgotten at those moments, and counting starts again with the next report. A released source's entry is also dropped the day after, as intended.
- Energy Flow widget: the battery level badge (and the extra consumer's) was cut off at the right edge, for example "100 %" on a narrow column. It now sits on the left of the ring. Items in the "Today" row, such as the phase current or self-sufficiency in a long translation, ran past both edges on narrow columns. They now wrap inside the widget.
- The health check no longer treats every error as a missing device. A timeout or a dropped connection leaves the device watched and is tried again at the next check. Only an answer that says the device does not exist (status 404) marks it as missing, or an error that repeats in three checks in a row (about 15 minutes).
- A device that is missing for days no longer fills the list of recent errors in the diagnostics report: only the first failure is an error.
- When HousePulse resets its connection to Homey, the old connection is closed. Before, a repeated reset left sockets open.
- One error in a step of the minute tick, or in handling a value from a device, no longer stops the steps after it (the midnight save, the day summary, the clean-up).
- Energy Flow widget: an answer that was on its way while a newer value arrived no longer puts the old power back. A charger that had just stopped could show its old power for up to a minute.
- Energy Flow widget: names and status lines wrap onto a second line instead of being cut at once (for example "Borne de recharge" in French, "z fotowoltaiki" in Polish).
- Energy History widget: the middle figure on the kWh axis was wrong when the top was 5 (it showed 3 instead of 2.5) or 0.5.
- Energy counted across midnight: up to a minute of energy from before midnight was added to the new day (an EV charging at 11 kW moved about 0.18 kWh every night). Only the part after midnight now counts in the new day.
- After a restart or a reconnect, a power value read from storage is no longer treated as if it had just arrived. It keeps the time it was measured, so the age rules apply to it. A value from an unavailable device is not taken at all. When a device comes back without a new report, the value it holds is taken back, so a charger or heat pump that only reports changes is counted again at once.

## [1.2.8] – 2026-12-11

### Fixed

- Energy Flow widget, the 24-hour curve of a node: a device that only reports when its value changes (for example a charger resting at 0 W) left a gap in the curve once its last report was 30 minutes old. The curve now stays on the last value as long as the device is available. It is empty only when the device is unavailable, or the app was not running.
- Energy Flow widget, the 24-hour curve: a small margin at both ends, so the line is not cut in half at the edges.

## [1.2.7] – 2026-12-07

### Added

- The history export (CSV) has three new columns at the end: `without_grid_min`, `battery_lowest_level_pct` and `battery_below_reserve_min`.

### Changed

- The flow card **The home battery has stood still** uses the reserve level set in the Energy Flow widget for "almost empty" (up to 2 % above it). Without a reserve level it stays at 10 %.

## [1.2.6] – 2026-12-07

### Added

- Flow card **The home battery has stood still for [min]**: for a battery that has stopped working. It doesn't run when the battery is almost empty while the house buys power, or almost full while power goes out to the grid. The event is also written to the event log.
- Energy History widget: the time **without the grid** each day: how long the home bought (almost) no power from the grid. Counted with a followed solar inverter or home battery, from this version on.
- Energy History widget: the home battery's lowest level each day, and how long it was below a reserve level that you set in the Energy Flow widget (new setting **Home battery reserve level**).
- Settings page: a suggested **home battery capacity**, estimated from the battery's own long charges. Only a suggestion: the capacity you entered is never changed.
- Energy Flow widget: your own names for the grid, solar, home, battery and EV nodes. Empty fields keep the standard names.
- Energy Flow widget: the setting **Turn off the moving dots**, for older wall tablets.

## [1.2.5] – 2026-12-07

### Changed

- HousePulse writes to Homey's storage about 290 times a day instead of about 720. Today's totals, the solar share, the history and the power peaks changed at almost every 15-minute save; they are now written at most once an hour, and always at midnight and when the app stops. A restart or an update loses nothing. A sudden power cut can lose up to an hour of today's counting, instead of up to 15 minutes.

## [1.2.4] – 2026-12-06

### Changed

- HousePulse sends live values to the Energy Flow widget only while one is open: when no widget has asked for 5 minutes, nothing is sent. A widget gets everything at once when it is shown again. A report from a real home showed that more than 98 % of the messages went to no one.
- The diagnostics report shows how often each value is written to Homey's storage. The note for 1.1.0 says about 100 writes a day: that counted saves, and each save writes about 7 values.

## [1.2.3] – 2026-12-06

### Added

- The diagnostics report shows how much work the app does: messages sent to the widgets, writes to Homey's storage, calls from the widgets, the size of what is stored per key, and how long the start took. It helps to find out whether the app needs to do less.
- `npm run release` changes the version in every file and prepares the changelog, and a test checks that the versions agree and that every language has the store text.

### Changed

- The settings page is divided into three tabs: **Overview** (what HousePulse uses and recent events), **Startup** (apps to wait for) and **Tools** (history export and the diagnostics report). The arrow keys move between the tabs.
- The settings page tells, for a device that keeps switching between available and unavailable, how many changes it made, since when, and whether it is available now. A renamed device shows its new name.

## [1.2.2] – 2026-12-05

### Fixed

- A device at rest is no longer reported as silent. A battery that neither charges nor discharges writes nothing for hours in many apps (such as Huawei's), and HousePulse reconnected to it over and over and could run the flow card **An energy device stopped reporting**. A device at rest (below 10 W) is now called silent only after 6 hours, a working one after 15 minutes.

### Changed

- Free current on the main fuse: a phase that has not changed counts for up to 5 minutes while the same meter has reported another phase in the last 90 seconds. Meters that write a value only when it changes made the tag jump to 0 A. The tag still needs a recent value from all three phases.
- A device that keeps going unavailable and available again becomes one entry with a count in the event log, instead of filling it.
- The diagnostics report shows the main fuse, battery capacity and sign settings, the current meter and number of current values, and the role each source is followed as.

## [1.2.1] – 2026-12-03

### Fixed

- Grid voltage and phase current were not found on meters that name their values with an underscore, such as `measure_voltage_l1` and `measure_current_l1` (the Fronius Smart Meter). The meter did not show in the voltage and current pickers either. Both names now work.
- A grid meter with the device class `socket` (the Fronius Smart Meter) is now suggested automatically when it has meters for imported and exported energy and its power is the figure Homey reports for the grid.

### Changed

- The diagnostics report lists the voltage and current values of each device, whatever their names.
- Phase current: a meter that reports a phase only when it changes no longer loses that phase after 10 minutes. A phase up to 2 hours old counts while the same meter has reported another phase within 10 minutes. The free current on the main fuse is not changed: it still needs a recent value from all three phases.

### Thanks

- **Rammstein** on the Homey Community, who tested HousePulse with a Fronius GEN24 and sent the diagnostics report and the device details that led to the fixes above.

## [1.2.0] – 2026-12-02

### Added

- Flow card **Last month's energy summary is ready**: on the first day of a month, with bought, sold, solar, EV and how many days were counted.
- Flow tag **Free current on the main fuse**: the amps left on the most loaded phase, from the main fuse set in the Energy Flow widget. 0 when unknown. It does not protect the fuse.
- Energy History widget: today's highest solar power, use (home + EV, 5-minute average) and bought power, with the time.
- Energy History widget and CSV export: for how long values were missing each day; days with 30 minutes or more are marked.
- Energy Flow widget: arrows compare today's solar, bought, sold and EV with yesterday at the same time.
- Battery Flows widget: what the battery does right now, with moving lines on the parts that carry power.
- Flow card **The EV is charging from the home battery**: more than a chosen power from the battery goes to the EV for a chosen time. It is an estimate, and HousePulse does not control the charger.
- The daily summary flow card has two new tags: how much of the battery's energy went to the home and to the EV.
- The Energy History widget lists the latest EV charging sessions: when, how much energy and the solar share. The last 20 are kept.
- Energy Flow widget: this month's and this year's solar, bought, sold and EV kWh under today's totals. The count starts with the days already in the history.
- Settings page: **What HousePulse uses** lists the followed devices and values, whether kWh come from a meter or are calculated, when each value last came, and a checklist of what is missing.
- Energy Flow widget: how much of the EV charger's power is solar right now, shown beside its line, with the line's dots coloured by source. For the extra consumer, the same figure is in its details. It is an estimate: every consumer gets the same mix. It is hidden when the solar device reports production at night, since that value includes the battery.
- Export the daily history as a CSV file from the app's settings page.
- French, Spanish, Italian and Polish.
- A test that checks every text the user can see in all languages.
- **Battery Flows** widget: where the home battery's energy came from and where it went, for today, 7 or 30 days.
- Flow card **Solar production stopped in daylight**: each solar device is checked on its own.
- Current per phase: shown in the Energy Flow widget with today's highest, a warning from 90 % of the main fuse set in the widget, and a flow card.
- Battery health in the Energy History widget: round-trip efficiency over 7 and 30 days, and full cycles when the battery's capacity is set. The daily history now keeps all charged and discharged energy and the charge level.
- Virtual device **HousePulse today**: today's figures, logged in Insights.
- The settings page lists the ten latest events in plain words.
- Flow cards: yesterday's energy summary just after midnight, and a finished EV charging session (energy, time and solar share), both with a ready-made text.
- Battery trade per day: charged, charged from the grid and sold to the grid.
- Where the battery's energy goes: to the home, to the EV and to the grid, in the battery's details and in the Energy History widget.
- Energy Flow widget: tap a node for today's kWh, the last 24 hours of power and which devices and values it reads.
- Virtual device **Home consumption (calculated)**: power and a kWh counter, excluded from Homey Energy by default.
- Flow cards: triggers for solar surplus, this hour's power peak forecast and high grid voltage; conditions for exporting, home battery below a level and self-sufficiency above a level.
- Power peaks: the hour's average and forecast, and the month's three highest hours on different days.
- Grid voltage: today's highest value in the Energy Flow widget, and a warning from 250 V.
- **Energy History** widget: 7 or 30 days of bought, solar and sold energy, self-sufficiency and the EV's solar share.
- The home battery shows how much of what it holds came from solar.

### Changed

- The manifest is now built with Homey Compose (`.homeycompose/`); `app.json` is generated.
- The grid, solar, EV and battery devices of one Energy Flow widget are listened to for up to 90 days without an open dashboard, for the flow cards and the history.

## [1.1.1] – 2026-11-26

Fixes for the Homey App Store review.

### Changed

- App description is now a short tagline, in all six languages.
- Store texts (`README*.txt`) are two plain-text paragraphs, without headings, lists or links.
- Widget previews are simplified drawings without text, on a transparent background, in light and dark mode (`tools/make-previews.js`).
- Clearer wording in two setting hints and one German widget hint.

### Fixed

- The app now requires Homey firmware 12.3.0 or later, which dashboard widgets need.

## [1.1.0] – 2026-11-22

### Added

- **Self-repair.** HousePulse keeps working when the apps behind your devices restart or lose their devices:
  - A removed device is shown as missing but keeps today's totals. HousePulse looks for it again every 5 minutes and continues when it is back.
  - A value that is missing when HousePulse connects (the app is still setting up its devices) is picked up as soon as it appears.
  - When a device's app stops and runs again, HousePulse listens to that app's devices afresh.
- **Watchdog.** Every 5 minutes each device is compared with a fresh copy from Homey:
  - Updates HousePulse missed lead to a reconnect; twice in a row renews the whole connection to Homey.
  - A device that updates none of its values for 15 minutes, while its app runs, is reconnected first.
- **Flow cards** *An energy device stopped reporting* and *An energy device reports again*, with the device, app and minutes as tags. Devices that only report a battery level (cars) are never called silent.
- **Event log** in the diagnostics report: the last 50 events (device missing, back, unavailable, silent, reconnected; other apps stopping and starting). Kept across restarts; names hidden when the report is anonymised.
- **Solar production at night check.** When the solar device reports production while the sun is down (calculated from Homey's location), the widget suggests choosing the inverter's PV input instead. A hybrid inverter's own power and kWh meter often include the battery.
- New permission `homey:manager:geolocation`, used only on the Homey for the night check.

### Changed

- **Self-sufficiency and solar self-use are counted moment by moment** with one energy mix, shared by the widget's "now" figures and the app's "today" totals. The battery remembers how much of its contents came from solar, so energy bought from the grid and stored no longer counts as self-sufficient, and an EV charged from a solar-filled battery counts as solar.
- *Self-sufficiency* now means the share of the house's use (home + EV) covered by solar, directly or through the battery.
- *Charged from solar* uses the same energy mix: an EV charged from the battery gets the battery's solar share instead of counting as not solar.
- The "today" figures need only grid and solar; EV and battery are optional.
- Automatic suggestions prefer a hybrid inverter's separate solar value (for example a dongle's *Solar Input Power*) over the inverter itself.
- State is saved every 15 minutes instead of every 5, plus right after midnight and when the app stops: about 100 writes a day to Homey's flash storage instead of about 290.
- The widget pauses its background work and flow animation while the dashboard is not visible, and catches up at once when it is shown again.
- `app.js` is split into modules by responsibility under `lib/app/`.

### Fixed

- Self-sufficiency today showed 0 % on most days with a battery that trades with the grid (buys at night, sells later). The old formula, 1 − bought ÷ consumption from the day's totals, broke down because that energy is bought without being used.
- Solar self-use today showed 0 % when the battery sold more to the grid than the panels produced.
- A source that found nothing to read when HousePulse connected stayed empty until HousePulse was restarted.
- A device that was removed and added again lost today's totals and was only picked up again when a dashboard was open.

## [1.0.0] – 2026-11-10

First build, uploaded to the Homey developer portal for testing (not published in the App Store). Renamed to app id `io.github.marlark.housepulse` the same day.

### Added

- **Energy Flow dashboard widget:** grid, solar, EV charger and home battery around the home's consumption, with an optional extra consumer (heat pump, sauna, pool…) and the state of charge of the battery and car.
- **Today's totals:** solar production, energy bought and sold, EV and battery charging, the extra consumer, self-sufficiency and solar self-use, and how much of the EV and battery charging came from solar.
- **Today's kWh from the devices' own meters** when they have them, otherwise calculated from power (marked ≈). Robust against meter noise, bogus readings, resets and midnight, and kept across restarts.
- **Works with most brands:** devices are recognised through Homey's energy settings, and hybrid inverters can use a single sub-value (solar, grid, battery).
- **Sets itself up:** without configuration the widget suggests the energy devices automatically.
- **Wait for apps at startup:** the settings page lists the apps behind the widget's devices, and HousePulse waits for them before it starts listening.
- **Hints:** values that haven't been updated, offline devices, and likely wrong sign settings.
- **Settings page:** the apps to wait for (tiered list with search) and a diagnostics report to copy.
- Light and dark mode; English, Swedish, Norwegian, Danish, German and Dutch.
- Tests (node:test and jsdom) and a GitHub Actions workflow running them and Homey's publish validation.

[Unreleased]: https://github.com/Marlark/HousePulse/compare/v1.4.4...HEAD
[1.4.4]: https://github.com/Marlark/HousePulse/compare/v1.4.3...v1.4.4
[1.4.3]: https://github.com/Marlark/HousePulse/compare/v1.4.2...v1.4.3
[1.4.2]: https://github.com/Marlark/HousePulse/compare/v1.4.1...v1.4.2
[1.4.1]: https://github.com/Marlark/HousePulse/compare/v1.4.0...v1.4.1
[1.4.0]: https://github.com/Marlark/HousePulse/compare/v1.3.1...v1.4.0
[1.3.1]: https://github.com/Marlark/HousePulse/compare/v1.3.0...v1.3.1
[1.3.0]: https://github.com/Marlark/HousePulse/compare/v1.2.10...v1.3.0
[1.2.10]: https://github.com/Marlark/HousePulse/compare/v1.2.9...v1.2.10
[1.2.9]: https://github.com/Marlark/HousePulse/compare/v1.2.8...v1.2.9
[1.2.8]: https://github.com/Marlark/HousePulse/compare/v1.2.7...v1.2.8
[1.2.7]: https://github.com/Marlark/HousePulse/compare/v1.2.6...v1.2.7
[1.2.6]: https://github.com/Marlark/HousePulse/compare/v1.2.5...v1.2.6
[1.2.5]: https://github.com/Marlark/HousePulse/compare/v1.2.4...v1.2.5
[1.2.4]: https://github.com/Marlark/HousePulse/compare/v1.2.3...v1.2.4
[1.2.3]: https://github.com/Marlark/HousePulse/compare/v1.2.2...v1.2.3
[1.2.2]: https://github.com/Marlark/HousePulse/compare/v1.2.1...v1.2.2
[1.2.1]: https://github.com/Marlark/HousePulse/compare/v1.2.0...v1.2.1
[1.2.0]: https://github.com/Marlark/HousePulse/compare/v1.1.1...v1.2.0
[1.1.1]: https://github.com/Marlark/HousePulse/compare/v1.1.0...v1.1.1
[1.1.0]: https://github.com/Marlark/HousePulse/compare/6c2afc3...v1.1.0
[1.0.0]: https://github.com/Marlark/HousePulse/compare/ce168dc...6c2afc3
