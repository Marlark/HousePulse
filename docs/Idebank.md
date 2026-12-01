# Idébank – HousePulse

Idéer på nya funktioner. Ingen av dem bygger på elpris.

Före nya idéer: testa det som är [byggt men inte släppt](#byggt-ännu-inte-släppt) på en riktig Homey.

## Kvar att bygga

Numren följer prioriteten. Förslaget är från 2026-12-01. Ordningen bygger på nytta, arbete och risk för fel. Arbetet är en grov uppskattning från idébeskrivningarna. Koden är inte genomgången för varje idé.

| Idé | Beskrivning | Arbete | Varför den väntar |
|---|---|---|---|
| 1. Timmar utan nät | Hur länge huset gick utan att köpa el idag. | Litet | Mindre nytta. |
| 2. Batteriets reservnivå | Hur lågt batteriet har varit varje dag, och hur länge det låg under en nivå som du väljer. | Medel | Nyttig för färre användare. |
| 3. Kompakt widget | En rad med nät, sol och hem för små platser. | Medel | Visar inget nytt. |
| 4. Fasström i en egen widget | En mätare per fas som visar hur nära huvudsäkringen du är. | Medel | Energy Flow-widgeten visar redan fasströmmen. |
| 5. Rekord | Bästa soldag, högsta självförsörjning och längsta tid utan köp. | Medel | Rekorden måste sparas separat från daghistoriken. Mest för nöjes skull. |
| 6. Batteriet står stilla | Varning när batteriet varken laddar eller laddar ur under en tid som du väljer. | Litet–medel | En planerad paus kan ge falsklarm. |
| 7. Grundlast | Lägsta stabila förbrukning nattetid, med trend. | Medel–stort | Det är svårt att avgöra vilken nivå som är stabil. Batteri och billaddning på natten stör mätningen. |

## Byggt, ännu inte släppt

Byggt 2026-11-27 och 2026-12-01. Inte testat på en riktig Homey. Detaljer finns i [CHANGELOG.md](../CHANGELOG.md).

- **Flödeskort:** solöverskott, villkor, dagssammanfattning med batteriets el, laddsession klar, bilen laddar ur hembatteriet, månadsrapport.
- **Flödestaggar:** ledig ström på huvudsäkringen.
- **Elnät:** effekttoppar, fasbelastning, nätspänning, växelriktarbortfall.
- **Batteri:** solandel på noden, batterihandel per dag, batterihälsa, vart batteriets el går.
- **Widgetar:** historikwidget, tryck på en nod för detaljer, batteriets flöden med "just nu", solandelen på linjen till laddboxen, månads- och årssummor i kWh (utan självförsörjning) och pilar mot igår i Energy Flow.
- **Energy History:** laddhistorik, dagens toppar och markering av dagar med saknade värden.
- **Enheter:** virtuell hemmamätare, dagens siffror i Insights.
- **Inställningssidan:** händelselogg, CSV-export, översikt med kontrollista.
- **Språk:** franska, spanska, italienska och polska, med en översättningskontroll för alla texter. Finskan är utelämnad, eftersom Homeys egna texter inte finns på finska.
