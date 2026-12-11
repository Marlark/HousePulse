# Idébank – HousePulse

Idéer på nya funktioner. Ingen av dem bygger på elpris.

Före nya idéer: samla in felrapporter och synpunkter om det som är [byggt och släppt som testversion](#byggt-och-släppt-som-testversion), i [tråden på Homey Community](https://community.homey.app/t/163021).

## Prioritetslista

En gemensam ordning för idéerna nedan och optimeringarna (O-numren), uppdaterad 2026-12-11. Ordningen bygger på nytta för användarna, litet arbete och låg risk. Idéer som inte står här väntar tills någon ber om dem.

Listan från 2026-12-06 är byggd, se [Byggt och släppt som testversion](#byggt-och-släppt-som-testversion). Den här listan är ny och bygger på en genomgång av koden 2026-12-11, inte på önskemål från användare: ingen användare har ännu bett om något av det som står här. Gör om listan när tråden på Homey Community har gett synpunkter. Numren är samma som i tabellerna nedan.

**Först, innan något nytt byggs:** samla in felrapporter om 1.2.10. Den versionen rättar flera fel i hur kWh räknas, och det är det som är viktigast att få bekräftat på riktiga hem.

| Plats | Idé | Varför här | Arbete |
|---|---|---|---|
| 1 | **O7. Lätt förnyelse i stället för full prenumeration** | Det är det största återkommande arbetet för en väggplatta som alltid visar Energy Flow: varje minut konfigurerar appen om rollerna, kontrollerar mätarna och bygger om hela svaret. Den fulla förnyelsen behövs ändå var femte minut. Det är inte mätt: användaren i mätningarna nedan hade bara cirka 20 anrop per dygn. | Litet–medel |
| 2 | **O2. Spara historiksvaret en kort stund** | Tar bort det dubbla arbetet när flera dashboards är öppna. Widgetarna ritar redan inte om när svaret är lika (1.2.10), så vinsten är nu på appens sida. Svaret får inte bli så gammalt att siffrorna ser fel ut. | Litet–medel |
| 3 | **O3. Skicka bara de dagar widgeten visar** | Mycket litet arbete och ingen risk. Vinsten per anrop är liten, men den kan göras tillsammans med O2 i samma ändring. | Litet |
| 4 | **9. Importera CSV** | Den enda idén som skyddar användarens data: efter en ominstallation eller vid byte till en ny Homey försvinner historiken i dag. Kräver noggrann kontroll av filen och får inte skriva över dagar som redan finns. Exporten saknar vissa uppgifter, så importen återställer inte allt. | Medel |
| 5 | **13. Fler extra förbrukare** | Min gissning är att många hem har flera egna förbrukare: värmepump, bastu och pool finns ofta tillsammans. Det är inte bekräftat av någon användare. Layouten är trång på små platser, så den bör provas på smala kolumner. Varje förbrukare behöver egna värden för dagens kWh. | Medel |
| 6 | **8. Dagens kurva** | Ger en översikt över dagen som inget annat i appen ger. Störst av idéerna, och 24-timmarsdiagrammet i detaljpanelen täcker en del av behovet. Bygg efter att 9 och 13 har visat vad användarna ber om. | Medel–stort |
| 7 | **O8. Samla hemuppdateringen** | Mät först med diagnostikrapportens belastningssiffror. Effekttopparna räknas på tid och måste testas noga. Datumformateraren är redan gjord en gång per tidszon (1.2.10), så vinsten kan vara mindre än den var. | Litet–medel |
| 8 | **5. Rekord** | Billigt att visa men mest för nöjes skull. Rekorden måste sparas separat från daghistoriken. | Medel |
| 9 | **O4. Skicka en signal i stället för att fråga** | Mer kod än O2 för ungefär samma vinst. Gör O2 först, och bygg den här bara om O2 inte räcker. | Medel |
| 10 | **O5. Dela upp språken i separata filer** | Snabbare start på väggplattor, men medför ett nytt steg i översättningstestet. | Medel |
| 11 | **4. Fasström i en egen widget** | Energy Flow visar redan fasströmmen. | Medel |
| 12 | **3. Kompakt widget** | Visar inget nytt. Bygg bara om någon ber om en mindre widget. | Medel |
| 13 | **7. Grundlast** | Svår att räkna rätt: batteri och billaddning på natten stör mätningen. | Medel–stort |
| 14 | **10. Behåll historiken vid byte av mätare** | Ovanligt, och ett fel ger felaktiga toppar. | Medel |
| 15 | **14. Annan produktion än sol** | Sällsynt, och självförsörjningen måste byggas om för en annan källa. | Medel |

**Hur ordningen är satt**
- Plats 1–3 är optimeringar med litet arbete och låg risk. De ger mest för hem med en väggplatta som alltid visar widgetarna. För hem där dashboarden sällan är öppen (se mätningarna nedan) ger de lite.
- Plats 4–6 är de funktioner som ger användaren mest: data som inte går förlorad, fler förbrukare och en dagsöversikt.
- Plats 7–15 väntar tills någon ber om dem eller tills mätningar visar ett behov.
- Optimeringarna O1, O6, O9, O10 och O11 är byggda och står inte med.

## Kvar att bygga

Numren följer prioriteten. Förslaget är från 2026-12-01. Ordningen bygger på nytta, arbete och risk för fel. Arbetet är en grov uppskattning från idébeskrivningarna. Koden är inte genomgången för varje idé.

| Idé | Beskrivning | Arbete | Varför den väntar |
|---|---|---|---|
| 3. Kompakt widget | En rad med nät, sol och hem för små platser. | Medel | Visar inget nytt. |
| 4. Fasström i en egen widget | En mätare per fas som visar hur nära huvudsäkringen du är. | Medel | Energy Flow-widgeten visar redan fasströmmen. |
| 5. Rekord | Bästa soldag, högsta självförsörjning och längsta tid utan köp. | Medel | Rekorden måste sparas separat från daghistoriken. Mest för nöjes skull. |
| 7. Grundlast | Lägsta stabila förbrukning nattetid, med trend. | Medel–stort | Det är svårt att avgöra vilken nivå som är stabil. Batteri och billaddning på natten stör mätningen. |
| 8. Dagens kurva | En egen widget med ett diagram över dagen: sol, förbrukning och nät över tid. | Medel–stort | Störst av idéerna, med ett eget diagram. Att trycka på en nod i Energy Flow visar redan de senaste 24 timmarna för en enhet. |
| 9. Importera CSV | Läs in en exporterad historikfil igen, till exempel efter en ominstallation eller vid byte till en ny Homey. | Medel | Filen måste kontrolleras noga, och dagar som redan finns får inte skrivas över av misstag. Exporten har inte alla uppgifter som appen sparar. |
| 10. Behåll historiken vid byte av mätare | När du byter elmätare eller växelriktare frågar appen om effekttoppar och spänningsmaximum ska följa med, i stället för att börja om. | Medel | Det är svårt att veta om den nya enheten mäter på samma sätt som den gamla. Det är ovanligt, och ett fel ger felaktiga toppar. |
| 13. Fler extra förbrukare | Visa mer än en extra förbrukare i Energy Flow, till exempel värmepump, bastu och pool. | Medel | Widgeten har plats för en. Layouten blir trång på små platser, och varje förbrukare behöver egna värden för dagens kWh. |
| 14. Annan produktion än sol | En nod för vindkraft eller mikro-kraftvärme, med egna kWh och med i självförsörjningen. Idag finns bara sol. | Medel | Sällsynt hos användarna. Självförsörjning och egenanvändning räknas idag bara på solen, och måste byggas om för en annan källa. |

## Optimeringar

Idéer för att göra appen snabbare och lättare. Appen är redan väl optimerad på flera sätt: realtidsvärden skickas högst en gång per sekund, sparningen skriver bara det som har ändrats, widgetarna skriver bara till sidan när något har ändrats, och enhetslistan sparas i 30 sekunder. En användares rapport visade 26 MB minne efter 383 minuters drift. Vinsterna här är därför små, och mätningen (O1) är gjord och visas i diagnostikrapporten, så mät först. Numren O2–O11 är en egen lista (O1, O6, O9, O10 och O11 är byggda) och hör inte ihop med numren ovan. Förslaget är från 2026-12-03.

| Idé | Beskrivning | Arbete | Notering |
|---|---|---|---|
| O2. Spara historiksvaret en kort stund | Historik- och batteri-widgetarna uppdateras var 60:e sekund. Varje gång räknar appen om dagens siffror, sparar dem och går igenom 62 dagar. Ett svar som sparas i 30–60 sekunder tar bort det dubbla arbetet. | Litet–medel | Mest värt när flera dashboards eller väggplattor är öppna. Svaret får inte bli så gammalt att siffrorna ser fel ut. |
| O3. Skicka bara de dagar widgeten visar | Appen skickar alltid 62 dagar, och widgeten klipper bort resten. Widgeten kan be om 7 eller 30 dagar. | Litet | Liten vinst per anrop. |
| O4. Skicka en signal i stället för att fråga | Historik- och batteri-widgetarna hämtar data varje minut, även när inget har ändrats. Appen kan skicka en signal när siffrorna ändras. | Medel | Mer kod än O2 för ungefär samma vinst. Gör O2 först. |
| O5. Dela upp språken i separata filer | Energy Flow-widgeten bär alla 10 språken inbyggda, ungefär 45 kB text, och använder bara ett. Varje språk kan ligga i en egen fil som läses in vid behov. | Medel | Går snabbare att starta på väggplattor. Översättningstestet måste också läsa de nya filerna. |
| O7. Lätt förnyelse i stället för full prenumeration | Energy Flow förnyar sin prenumeration var 60:e sekund. Varje gång konfigurerar appen om rollerna, kontrollerar mätarna och bygger om hela svaret. När inget är ändrat räcker en lätt signal som visar att widgeten lever. | Litet–medel | Den fulla förnyelsen rättar missade händelser och klockskillnader, så den behövs ändå då och då, till exempel var femte minut. |
| O8. Samla hemuppdateringen | Varje värde från varje följd enhet kör åtta kontroller: effekttoppar, laddning, dagens toppar, solstopp och flödeskort. Kontrollerna körs högst en gång per sekund i stället. | Litet–medel | Effekttopparna räknas på tid och måste testas noga så att de inte blir fel. Mät först med diagnostikrapportens belastningssiffror. |

**Mätning 2026-12-06** (en användare, 11 timmar, dashboarden sällan öppen):
- Cirka 8 500 realtidsmeddelanden per dygn. Mer än 98 % skickades när ingen widget lyssnade. Därför byggdes O6.
- Cirka 640 skrivningar till lagringen per dygn, inte 100 som CHANGELOG för 1.1.0 säger. Den siffran räknade sparningar, inte nycklar. Se O11.
- Cirka 20 anrop från widgetarna per dygn. O2, O3, O4 och O7 ger därför lite för den här användaren. De kan ge mer med en väggplatta som alltid visar widgetarna.
- Minnet låg kvar på 22 MB efter 11 timmar, och starten tog 0,3 sekunder.

**Mätning 2026-12-07** (samma användare, 1.2.4, 9,5 timmar):
- Cirka 840 realtidsmeddelanden per dygn i stället för 8 500. Cirka 6 700 hoppades över när ingen widget lyssnade. O6 fungerar.
- Cirka 720 skrivningar per dygn. Sex nycklar skrevs vid nästan varje sparning, cirka 96 gånger per dygn var: ledger, solarSplit, dayHistory, daySnapshots, dayGaps och powerPeaks. Därför byggdes O11.

## Byggt och släppt som testversion

Byggt 2026-11-27 till 2026-12-01 och släppt som testversion i 1.2.0 (2026-12-02). En användare med Fronius GEN24 har testat det på en riktig Homey. Felen som visade sig, bland annat spänning och ström som inte hittades, är rättade i 1.2.1. Detaljer finns i [CHANGELOG.md](../CHANGELOG.md).

- **Flödeskort:** solöverskott, villkor, dagssammanfattning med batteriets el, laddsession klar, bilen laddar ur hembatteriet, månadsrapport.
- **Flödestaggar:** ledig ström på huvudsäkringen.
- **Elnät:** effekttoppar, fasbelastning, nätspänning, växelriktarbortfall.
- **Batteri:** solandel på noden, batterihandel per dag, batterihälsa, vart batteriets el går.
- **Widgetar:** historikwidget, tryck på en nod för detaljer, batteriets flöden med "just nu", solandelen på linjen till laddboxen, månads- och årssummor i kWh (utan självförsörjning) och pilar mot igår i Energy Flow.
- **Energy History:** laddhistorik, dagens toppar och markering av dagar med saknade värden.
- **Enheter:** virtuell hemmamätare, dagens siffror i Insights.
- **Inställningssidan:** händelselogg, CSV-export, översikt med kontrollista.
- **Språk:** franska, spanska, italienska och polska, med en översättningskontroll för alla texter. Finskan är utelämnad, eftersom Homeys egna texter inte finns på finska.

Byggt 2026-12-06 och släppt i 1.2.3:

- **Belastning i diagnostikrapporten (O1, O10):** realtidsmeddelanden, skrivningar till lagringen, anrop från widgetar, lagringens storlek per nyckel och starttid.
- **Händelseloggen:** en enhet som växlar visar antal ändringar, sedan när och om den är tillgänglig nu.
- **Release-skript (15):** `npm run release -- 1.2.3` och ett test av versionerna och butikstexten.

Byggt 2026-12-06 och släppt i 1.2.4:

- **Skicka bara när någon lyssnar (O6):** inga realtidsmeddelanden när ingen Energy Flow-widget har hört av sig på 5 minuter.
- **Skrivningar per nyckel:** diagnostikrapporten visar hur ofta varje nyckel skrivs till lagringen, som underlag för O11.

Byggt 2026-12-07 och släppt i 1.2.5:

- **Färre skrivningar till lagringen (O11):** de sex nycklar som ändras vid nästan varje sparning skrivs högst en gång i timmen av 15-minuterssparningen, och alltid vid midnatt och när appen stoppas. Det ger cirka 290 skrivningar per dygn i stället för 720. De andra åtta nycklarna skrivs cirka 140 gånger per dygn och ändras inte.

Byggt 2026-12-07 och släppt i 1.2.6 (prioritetslistan):

- **Batteriet står stilla (6):** flödeskortet "Hembatteriet har stått stilla i [min]". Det körs inte när batteriet är på 10 % eller lägre och huset köper el, eller på 95 % eller mer och el går ut på nätet. En planerad paus kan ändå utlösa det.
- **Egna namn på noderna (12):** fem textfält i Energy Flow-widgetens inställningar. Tomt fält ger standardnamnet.
- **Animationer av (O9):** inställningen "Stäng av de rörliga prickarna" i Energy Flow-widgeten.
- **Timmar utan nät (1):** "Utan nät" per dag i Energy History-widgeten: hur länge huset köpte högst 50 W. Räknas bara med sol eller batteri. Inte med i CSV-exporten än.
- **Batteriets reservnivå (2):** lägsta laddnivån per dag, och tiden under en reservnivå som väljs i Energy Flow-widgeten. Båda visas i Energy History-widgeten.
- **Batteriets kapacitet uppskattas (11):** från batteriets egna långa laddningar (minst 30 procentenheter), median av de fem senaste. Visas som förslag i kontrollistan på inställningssidan och i diagnostikrapporten. Skriver aldrig över kapaciteten som användaren angett.

Byggt 2026-12-07 och släppt i 1.2.7:

- **CSV-exporten** har tre nya kolumner sist: tid utan nät, batteriets lägsta nivå och tid under reservnivån.
- **Batteriet står stilla** använder reservnivån från Energy Flow-widgeten som gräns för "nästan tomt" (upp till 2 procentenheter över), och 10 % utan reservnivå.
