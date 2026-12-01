# Idébank – HousePulse

Idéer på nya funktioner. Ingen av dem bygger på elpris.

## Prioritering

Ett förslag från 2026-12-01. Ordningen bygger på nytta, arbete och risk för fel. Arbetet är en grov uppskattning från idébeskrivningarna. Koden är inte genomgången för varje idé.

Före nya idéer: testa det som är [byggt men inte släppt](#byggt-ännu-inte-släppt) på en riktig Homey.

Prio 1 (idé 19, 16, 14, 22, 7 och 1) och Prio 2 (idé 6, 20, 2, 15, 9 och 18) från den första listan är byggda och finns under [byggt men inte släppt](#byggt-ännu-inte-släppt).

### Kvar att bygga (tidigare Prio 3)

| Idé | Arbete | Varför den väntar |
|---|---|---|
| 3. Timmar utan nät | Litet | Mindre nytta. |
| 8. Batteriets reservnivå | Medel | Nyttig för färre användare. |
| 11. Kompakt widget | Medel | Visar inget nytt. |
| 21. Fasström i en egen widget | Medel | Energy Flow-widgeten visar redan fasströmmen. |
| 5. Rekord | Medel | Kräver egen lagring. Mest för nöjes skull. |
| 17. Batteriet står stilla | Litet–medel | En planerad paus kan ge falsklarm. |
| 4. Grundlast | Medel–stort | Det är svårt att avgöra vilken nivå som är stabil. Batteri och billaddning på natten stör mätningen. |

## Historik och nyckeltal

- **3. Timmar utan nät** – hur länge huset gick utan att köpa el idag.
- **4. Grundlast** – lägsta stabila förbrukning nattetid, med trend.
- **5. Rekord** – bästa soldag, högsta självförsörjning, längsta tid utan köp. Rekorden måste sparas separat från daghistoriken.

## Batteri

- **8. Batteriets reservnivå** – hur lågt batteriet har varit varje dag, och hur länge det låg under en nivå som du väljer.

## Widget och användbarhet

- **11. Kompakt widget** – en rad med nät, sol och hem för små platser.

## Batteri, överblick och komma igång

- **17. Batteriet står stilla** – varning när batteriet varken laddar eller laddar ur under en tid som du väljer. En planerad paus kan ge falsklarm.
- **21. Fasström i en egen widget** – en mätare per fas som visar hur nära huvudsäkringen du är.

## Byggt, ännu inte släppt

Byggt 2026-11-27 och 2026-12-01. Inte testat på en riktig Homey. Detaljer finns i [CHANGELOG.md](../CHANGELOG.md).

- **Flödeskort:** solöverskott, villkor, dagssammanfattning, laddsession klar.
- **Elnät:** effekttoppar, fasbelastning, nätspänning, växelriktarbortfall.
- **Batteri:** solandel på noden, batterihandel per dag, batterihälsa, vart batteriets el går.
- **Widgetar:** historikwidget, tryck på en nod för detaljer, batteriets flöden, solandelen på linjen till laddboxen (idé 12).
- **Enheter:** virtuell hemmamätare, dagens siffror i Insights.
- **Inställningssidan:** händelselogg, CSV-export.
- **Prio 1 (idé 19, 16, 7, 1, 14 och 22):** batteriets el i dagssammanfattningen, flödeskort när bilen laddar ur hembatteriet, laddhistorik i Energy History, månads- och årssummor i kWh (utan självförsörjning), och översikt med kontrollista på inställningssidan.
- **Prio 2 (idé 6, 20, 2, 15, 9 och 18):** månadsrapport som flödeskort, dagens toppar och markering av dagar med saknade värden i Energy History, pilar mot igår, flödestagg med ledig ström på huvudsäkringen, och "just nu" i batteriwidgeten.
- **Språk:** franska, spanska, italienska och polska, med en översättningskontroll för alla texter. Finskan är utelämnad, eftersom Homeys egna texter inte finns på finska.
