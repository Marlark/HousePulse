# Idébank – HousePulse

Idéer på nya funktioner. Ingen av dem bygger på elpris. ★ = rekommenderas först.

## Automation (flödeskort)

1. ★ **Solöverskott-trigger** – "Överskott över X W i Y minuter", för att starta laddbox, varmvattenberedare eller pool på solel.
2. ★ **Villkor** – "Exporterar just nu", "Batteriet under X %", "Självförsörjning över X %".
3. **Dagssammanfattning vid midnatt** – dagens siffror (köpt, sålt, sol, självförsörjning, bilens solandel) som flödestaggar eller Homey-variabler.
4. **Laddsession klar** – "Bilen laddade 18,2 kWh på 3 h, 74 % sol" när bilen slutar ladda.

## Effekt och elnät

5. ★ **Effekttoppar** – timmens snitt och prognos, månadens tre högsta toppar (för effekttariffer i Sverige och Norge), plus en flödestrigger när prognosen går över din gräns.
6. **Fasbelastning** – ström per fas (L1–L3) med varning nära huvudsäkringen.
7. ★ **Nätspänning** – dagens högsta spänning och varning nära 253 V, då växelriktare slår ifrån.
8. **Växelriktarbortfall** – varning när solen plötsligt går till 0 mitt på dagen.

## Batteri (även för batterier som handlar med nätet)

9. ★ **Batteriets solandel på noden** – "81 % · 62 % sol". Appen räknar redan ut den.
10. **Batterihandel per dag** – laddat från nätet jämfört med från sol, och hur mycket som sålts tillbaka.
11. **Batterihälsa** – verkningsgrad (ut ÷ in) per vecka och uppskattat antal cykler.
12. **Tidsestimat** – "Fullt om 1 h 20 min" / "tomt kl. 03:40".

## Historik och nyckeltal

13. ★ **Historikwidget** – 7 eller 30 dagars staplar: köpt, sålt, sol, självförsörjning, bilens solandel.
14. **Månads- och årssummor** – små räknare under "Idag".
15. **Jämförelse med igår** – vid samma klockslag, med ↑/↓.
16. **Timmar utan nät** – hur länge huset gick utan att köpa el idag.
17. **Grundlast** – lägsta stabila förbrukning nattetid, med trend.
18. **Rekord** – bästa soldag, högsta självförsörjning, längsta tid utan köp.
19. **Undvikt CO₂** – med en fast emissionsfaktor per land.
20. **CSV-export** – dagshistorik att ladda ner från inställningssidan.

## Widget och användbarhet

21. ★ **Tryck på en nod för detaljer** – 24-timmarskurva, dagens kWh och vilken enhet och vilket värde som läses.
22. **Kompakt widget** – en rad med nät, sol och hem för små platser.
23. **Minimal layout** – dölj noder som inte används.
24. **Effekt på linjerna** – till exempel hur mycket av solen som går till bilen just nu.
25. **Storskärmsläge** – större text för väggplattor.
26. **Färgblindvänlig palett.**
27. **Animationshastighet eller av.**
28. **Demoläge** – simulerad data innan några enheter är valda, och för skärmdumpar till butiken.

## Integrationer

29. ★ **Virtuell hemmamätare** – den korrekt beräknade hemförbrukningen som en enhet med kWh-mätare, så att Homey Energy visar rätt med sol och batteri.
30. **Virtuell "HousePulse"-enhet** – dagens siffror som capabilities, så att de loggas i Insights.
31. **Solprognos** – avstängd som standard, eftersom det vore appens första nätverksanrop.
32. **Värmepumpens COP** – om den extra förbrukaren är en värmepump som rapporterar värmeeffekt.

## Tillförlitlighet och räckvidd

33. **Händelselogg på inställningssidan** – de senaste 10 händelserna i klartext, inte bara i rapporten.
34. **Starta om en hängd app (valbart)** – om watchdogens flödeskort visar sig inte räcka.
35. **Säkerhetskopiera och återställ widgetinställningar.**
36. **Fler språk** – finska, franska, spanska, italienska, polska.
37. **Översättningskontroll som permanent test i CI.**

## Topp 5

1. **Solöverskott-trigger och villkor (1–2)** – störst vardagsnytta för alla.
2. **Effekttoppar (5)** – direkt nytta i Sverige och Norge.
3. **Historikwidget (13)** – appen räknar redan siffrorna, men de försvinner vid midnatt.
4. **Batteriets solandel på noden (9)** – nästan gratis att bygga och visar batterihandeln.
5. **Nätspänning (7)** – fångar ett vanligt dolt problem för solägare.
