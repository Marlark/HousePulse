# Idébank – HousePulse

Idéer på nya funktioner. Ingen av dem bygger på elpris.

## Historik och nyckeltal

1. **Månads- och årssummor** – små räknare under "Idag". Daghistoriken sparar bara 62 dagar, så årssummor kräver egna räknare.
2. **Jämförelse med igår** – vid samma klockslag, med ↑/↓.
3. **Timmar utan nät** – hur länge huset gick utan att köpa el idag.
4. **Grundlast** – lägsta stabila förbrukning nattetid, med trend.
5. **Rekord** – bästa soldag, högsta självförsörjning, längsta tid utan köp. Rekorden måste sparas separat från daghistoriken.
6. **CSV-export** – dagshistorik att ladda ner från inställningssidan.

## Widget och användbarhet

7. **Kompakt widget** – en rad med nät, sol och hem för små platser.
8. **Effekt på linjerna** – till exempel hur mycket av solen som går till bilen just nu.

## Tillförlitlighet och räckvidd

9. **Fler språk** – finska, franska, spanska, italienska, polska.
10. **Översättningskontroll för alla texter** – CI testar redan inställningssidans texter på alla språk. Utöka testet till widgetar, flödeskort och drivrutiner.

## Byggt, ännu inte släppt

Byggt 2026-11-27. Inte testat på en riktig Homey. Detaljer finns i [CHANGELOG.md](../CHANGELOG.md).

- **Flödeskort:** solöverskott, villkor, dagssammanfattning, laddsession klar.
- **Elnät:** effekttoppar, fasbelastning, nätspänning, växelriktarbortfall.
- **Batteri:** solandel på noden, batterihandel per dag, batterihälsa, vart batteriets el går.
- **Widgetar:** historikwidget, tryck på en nod för detaljer.
- **Enheter:** virtuell hemmamätare, dagens siffror i Insights.
- **Inställningssidan:** händelselogg.
