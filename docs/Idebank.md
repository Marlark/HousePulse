# Idébank – HousePulse

Idéer på nya funktioner. Ingen av dem bygger på elpris.

## Historik och nyckeltal

1. **Månads- och årssummor** – små räknare under "Idag". Daghistoriken sparar bara 62 dagar, så årssummor kräver egna räknare.
2. **Jämförelse med igår** – vid samma klockslag, med ↑/↓.
3. **Timmar utan nät** – hur länge huset gick utan att köpa el idag.
4. **Grundlast** – lägsta stabila förbrukning nattetid, med trend.
5. **Rekord** – bästa soldag, högsta självförsörjning, längsta tid utan köp. Rekorden måste sparas separat från daghistoriken.
6. **Månadsrapport** – ett flödeskort den första varje månad med förra månadens köpta, sålda och producerade energi. Kräver samma sparade månadssummor som idé 1.
7. **Laddhistorik** – de senaste laddningarna med tid, kWh och solandel. Appen mäter redan varje laddning men sparar ingen lista.

## Batteri

8. **Batteriets reservnivå** – hur lågt batteriet har varit varje dag, och hur länge det låg under en nivå som du väljer.

## Elnät och säkring

9. **Ledig ström på huvudsäkringen** – en flödestagg med hur många ampere som är kvar på den mest belastade fasen. Ska inte användas som skydd för säkringen.
10. **Svag solsträng** – varning när en solsträng ger sämre resultat än tidigare. Strängar i olika väderstreck gör jämförelsen svårare.

## Widget och användbarhet

11. **Kompakt widget** – en rad med nät, sol och hem för små platser.
12. **Effekt på linjerna** – till exempel hur mycket av solen som går till bilen just nu.

## Tillförlitlighet och felsökning

13. **Fyll luckor efter omstart** – hämta värden från Homeys Insights, så att dagens kWh inte tappar tiden då appen var avstängd. Först behöver det kontrolleras att appen kan läsa dem.
14. **Visa hur siffrorna räknas** – inställningssidan visar vilka enheter och värden som används, också av flödeskorten och historiken, om kWh kommer från en mätare eller räknas från effekten, och när värdet senast kom.
15. **Datakvalitet per dag** – historiken markerar dagar där värden saknas under en längre tid.

## Batteri, överblick och komma igång

16. **Bilen laddar ur hembatteriet** – flödeskort när en tydlig del av billaddningen kommer från batteriet, till exempel för att pausa laddboxen. Appen räknar redan batteriets effekt till bilen.
17. **Batteriet står stilla** – varning när batteriet varken laddar eller laddar ur under en tid som du väljer. En planerad paus kan ge falsklarm.
18. **Just nu i batteriwidgeten** – rörliga linjer som visar var strömmen kommer från och vart den går i denna stund.
19. **Batteriets el i dagssammanfattningen** – flödestaggar för hur mycket som gick till huset och bilen. Siffrorna finns redan.
20. **Dagens toppar** – högsta soleffekt, förbrukning och köpta effekt för dagen, med klockslag.
21. **Fasström i en egen widget** – en mätare per fas som visar hur nära huvudsäkringen du är.
22. **Kontrollista för inställningen** – inställningssidan visar vad som saknas för att varje funktion ska fungera, till exempel en solenhet för batteriflödena. Kan byggas ihop med idé 14.

## Byggt, ännu inte släppt

Byggt 2026-11-27. Inte testat på en riktig Homey. Detaljer finns i [CHANGELOG.md](../CHANGELOG.md).

- **Flödeskort:** solöverskott, villkor, dagssammanfattning, laddsession klar.
- **Elnät:** effekttoppar, fasbelastning, nätspänning, växelriktarbortfall.
- **Batteri:** solandel på noden, batterihandel per dag, batterihälsa, vart batteriets el går.
- **Widgetar:** historikwidget, tryck på en nod för detaljer, batteriets flöden.
- **Enheter:** virtuell hemmamätare, dagens siffror i Insights.
- **Inställningssidan:** händelselogg, CSV-export.
- **Språk:** franska, spanska, italienska och polska, med en översättningskontroll för alla texter. Finskan är utelämnad, eftersom Homeys egna texter inte finns på finska.
