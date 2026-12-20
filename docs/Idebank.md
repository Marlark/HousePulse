# Idébank – HousePulse

Idéer på nya funktioner. Ingen av dem bygger på elpris.

Före nya idéer: samla in felrapporter och synpunkter om det som är [byggt och släppt som testversion](#byggt-och-släppt-som-testversion), i [tråden på Homey Community](https://community.homey.app/t/163021).

**Innehåll:** [Prioritetslista](#prioritetslista) · [Kvar att bygga](#kvar-att-bygga) · [Optimeringar](#optimeringar) · [Byggt](#byggt-och-släppt-som-testversion)

## Prioritetslista

En gemensam ordning för idéerna nedan och optimeringarna (O-numren), uppdaterad 2026-12-11. Ordningen bygger på nytta för användarna, litet arbete och låg risk. Idéer som inte står här väntar tills någon ber om dem.

Listan från 2026-12-06 är byggd, se [Byggt och släppt som testversion](#byggt-och-släppt-som-testversion). Den här listan är ny och bygger på en genomgång av koden 2026-12-11, inte på önskemål från användare: ingen användare har ännu bett om något av det som står här. Gör om listan när tråden på Homey Community har gett synpunkter. Numren är samma som i tabellerna nedan.

**Först, innan något nytt byggs:** få ut version 1.3.1 (med språkrättningen för de små widgetarna) och samla in felrapporter. Det viktigaste att få bekräftat på riktiga hem är att kWh räknas rätt.

| Plats | Idé | Varför här | Arbete |
|---|---|---|---|
| 1 | **O8. Samla hemuppdateringen** | Mät först med diagnostikrapportens belastningssiffror. Effekttopparna räknas på tid och måste testas noga. Datumformateraren är redan gjord en gång per tidszon (1.2.10), så vinsten kan vara mindre än den var. | Litet–medel |
| 2 | **O4. Skicka en signal i stället för att fråga** | Mer kod än O2 för ungefär samma vinst. O2 är byggd: bygg den här bara om den inte räcker. | Medel |
| 3 | **10. Behåll historiken vid byte av mätare** | Ovanligt, och ett fel ger felaktiga toppar. | Medel |
| 4 | **14. Annan produktion än sol** | Sällsynt, och självförsörjningen måste byggas om för en annan källa. | Medel |

**Hur ordningen är satt**
- Dagens kurva (tidigare plats 1) är byggd, se nedan.
- Plats 1–4 väntar tills någon ber om dem eller tills mätningar visar ett behov.
- Optimeringarna O1, O2, O3, O6, O7, O9, O10 och O11 är byggda och står inte med. O2, O3 och O7 byggdes 2026-12-11 och är inte mätta på riktiga hem än, se [Byggt och släppt som testversion](#byggt-och-släppt-som-testversion).

## Kvar att bygga

Idéerna är ordnade efter område. Numren är namn på idéerna och säger inget om ordningen: den står i [prioritetslistan](#prioritetslista). Arbetet är en grov uppskattning från idébeskrivningarna. Koden är inte genomgången för varje idé. Ingen användare har ännu bett om någon av idéerna.

### Historik och uppföljning

| Idé | Beskrivning | Arbete | Varför den väntar / notering |
|---|---|---|---|
| 22. Värmepumpen i historiken | Hur stor del av hemmets förbrukning som gick till de extra förbrukarna, dag för dag. Idag visas deras kWh bara för dagen. | Medel | Förslag 2026-12-20. Historiken behöver nya fält, och appen följer extra förbrukare bara i Energy Flow-widgeten. |
| 24. Månad för månad | Sol, köpt, sålt och billaddning per månad under ett år. Idag sparas dagar i 62 dagar, och bara summor för innevarande månad och år. | Medel | Förslag 2026-12-20. Börjar samlas från installationen. |
| 25. Gårdagen i Dagens kurva | En svag linje för gårdagen bakom dagens, så att man ser vad som skiljer. | Litet–medel | Förslag 2026-12-20. Idag sparas bara dagens kurva. |
| 26. Bästa timmarna för sol | När på dagen överskottet brukar vara störst, räknat på den senaste veckan. Hjälper vid val av tid för tvätt, pool eller billaddning. | Medel | Förslag 2026-12-20. Kräver att kurvorna sparas i flera dagar. Beskriver vad som har hänt och är ingen prognos. |
| 31. Flytta en värmekrävande förbrukare | Hur mycket såld sol som varmvatten eller pool hade kunnat använda den senaste veckan, i kWh. | Medel | Förslag 2026-12-20. En uppskattning efteråt, ingen styrning och inga priser. |
| 21. Räckte batteriet natten? | Klockslaget då batteriet nådde reservnivån, och hur många nätter det räckte den senaste veckan. Hjälper den som funderar på batteriets storlek eller reserv. | Litet–medel | Förslag 2026-12-20. Idag sparas tiden under reservnivån, inte klockslaget. |

### Bil och laddning

| Idé | Beskrivning | Arbete | Varför den väntar / notering |
|---|---|---|---|
| 30. Laddningen i efterhand | Tryck på en tidigare laddning och se varifrån elen kom timme för timme: sol, nät och batteri. | Medel | Förslag 2026-12-20. Kräver att varje laddning sparas med mer detaljer än idag. |

### Flow-kort och notiser

| Idé | Beskrivning | Arbete | Varför den väntar / notering |
|---|---|---|---|
| 19. Fler "Och"-kort | "Solöverskottet är över X W" och "Bilen laddar från hembatteriet" som villkor. Idag finns bara tre villkorskort, så flows får svårt att kombinera HousePulse med andra appar, till exempel Grid Rewards och MelPump. | Litet | Förslag 2026-12-20. Ingen användare har bett om det. |
| 27. Obalans mellan faserna | Ett flow-kort när en fas drar klart mer än de andra, till exempel när bilen laddar. | Litet | Förslag 2026-12-20. Kräver en mätare med ström per fas. |
| 29. Saknade värden i sammanfattningen | Dags- och veckosammanfattningen säger till när siffrorna är ofullständiga, så att man inte litar på en för låg siffra. | Litet | Förslag 2026-12-20. Historiken vet redan hur många minuter som saknas. |
| 32. "Vad har hänt?" | En kort veckolista i klartext: nytt rekord, högre grundlast, batteriet stod stilla, en enhet slutade rapportera. | Litet–medel | Förslag 2026-12-20. Händelseloggen finns redan, men allt i listan loggas inte idag. |

### Data och underhåll

| Idé | Beskrivning | Arbete | Varför den väntar / notering |
|---|---|---|---|
| 28. Säkerhetskopia av allt | En fil med rekord, månads- och årssummor och historik, för flytt till en ny Homey. Idag kan bara dagarna exporteras. | Medel | Förslag 2026-12-20. Återläsningen får inte skriva över något utan en tydlig kontroll. |
| 18. Importen ersätter en delvis dag | Importen låter en dag som redan finns vara. Den kunde i stället byta ut en dag som är ofullständig (appen startade mitt på dagen) mot en hel dag ur filen. | Litet | Går emot regeln att en lagrad dag aldrig ändras. Bör bara göras om användare ber om det, och med en tydlig kontroll först. |
| 20. Nollställ rekorden | En knapp i inställningarna, till exempel efter byte av mätare eller ett felaktigt värde. Idag sänks ett rekord aldrig. | Litet | Förslag 2026-12-20. Kräver en tydlig bekräftelse, eftersom rekorden inte går att få tillbaka. |
| 10. Behåll historiken vid byte av mätare | När du byter elmätare eller växelriktare frågar appen om effekttoppar och spänningsmaximum ska följa med, i stället för att börja om. | Medel | Det är svårt att veta om den nya enheten mäter på samma sätt som den gamla. Det är ovanligt, och ett fel ger felaktiga toppar. |

### Andra energikällor och appar

| Idé | Beskrivning | Arbete | Varför den väntar / notering |
|---|---|---|---|
| 14. Annan produktion än sol | En nod för vindkraft eller mikro-kraftvärme, med egna kWh och med i självförsörjningen. Idag finns bara sol. | Medel | Sällsynt hos användarna. Självförsörjning och egenanvändning räknas idag bara på solen, och måste byggas om för en annan källa. |
| 23. Grid Rewards märks ut | Batteriets flöden och Dagens kurva visar när batteriet styrdes av en session i appen Tibber Grid Rewards. Läser den appens enheter, utan ny behörighet. Bara tillstånd och tider, inga pengar. | Medel | Förslag 2026-12-20. Hjälper bara den som har den appen, och den finns inte i butiken. HousePulse måste fungera lika bra utan den. |

## Optimeringar

Idéer för att göra appen snabbare och lättare. Appen är redan väl optimerad på flera sätt: realtidsvärden skickas högst en gång per sekund, sparningen skriver bara det som har ändrats, widgetarna skriver bara till sidan när något har ändrats, och enhetslistan sparas i 30 sekunder. En användares rapport visade 26 MB minne efter 383 minuters drift. Vinsterna här är därför små, och mätningen (O1) är gjord och visas i diagnostikrapporten, så mät först. Numren O2–O11 är en egen lista (O1, O2, O3, O6, O7, O9, O10 och O11 är byggda) och hör inte ihop med numren ovan. Förslaget är från 2026-12-03.

| Idé | Beskrivning | Arbete | Notering |
|---|---|---|---|
| O8. Samla hemuppdateringen | Varje värde från varje följd enhet kör åtta kontroller: effekttoppar, laddning, dagens toppar, solstopp och flödeskort. Kontrollerna körs högst en gång per sekund i stället. | Litet–medel | Effekttopparna räknas på tid och måste testas noga så att de inte blir fel. Mät först med diagnostikrapportens belastningssiffror. |
| O4. Skicka en signal i stället för att fråga | Historik- och batteri-widgetarna hämtar data varje minut, även när inget har ändrats. Appen kan skicka en signal när siffrorna ändras. | Medel | Mer kod än O2 för ungefär samma vinst. O2 är byggd: bygg den här bara om den inte räcker. |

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

Byggt 2026-12-11, efter 1.2.10 (med i version 1.3.0, som inte är publicerad i butiken):

- **Lätt förnyelse (O7):** Energy Flow säger varje minut bara "jag är kvar". Månads- och årssummorna och jämförelsen med igår följer med i svaret. Hela förnyelsen körs var femte minut, när widgeten visas igen och när appen inte känner widgeten, till exempel efter en omstart.
- **Svaret sparas en kort stund (O2):** Historik- och batteri-widgetarna får samma svar i 30 sekunder, och det slängs vid varje ny sparning av siffrorna. Appen sparar inte historiken igen om det gjordes för mindre än 30 sekunder sedan.
- **Bara de dagar widgeten visar (O3):** Historikwidgeten ber om 7 eller 30 dagar. Fungerar inte frågan på en Homey ber den om alla som förut. Batteri-widgeten ber fortfarande om 30, eftersom den kan växla mellan 7 och 30 dagar.
- **Bara det språk som används (O5):** Energy Flow-widgeten läser nu bara texterna för det språk som används. Engelska ligger kvar i sidan som reserv, de andra nio ligger i egna filer (cirka 30 kB som inte längre läses vid varje start). Saknas en språkfil visas engelska.
- **Tre små widgetar** (tidigare 3, 4 och 7): Fasström (en stapel per fas med dagens högsta och varning nära huvudsäkringen), Energi i korthet (nät, sol och hem i tre storlekar) och Grundlast (nattens lägsta kvart, jämförd med veckan innan). De följer samma enheter som Energiflöde. Kurvan per fas kom senare, se nedan.
- **Importera CSV** (tidigare 9): Inställningar → Verktyg → Importera historik. Filen kontrolleras hel först och en felaktig rad stoppar allt. Dagar som redan finns ändras aldrig. Idag, kommande dagar och dagar äldre än 62 hoppas över. Grundlast kommer tillbaka om filen har kolumnen `base_load_w` (se nedan).
- **Grundlast i CSV-exporten och kurva per fas** (tidigare 16 och 17): exporten har sist kolumnen `base_load_w`, som importen läser tillbaka. Tryck på en fas i Fasström för dess kurva senaste 24 timmarna (medelvärde per kvart, sparas högst en gång i timmen och börjar samlas från installationen).
- **Andra extra förbrukaren** (tidigare 13): Energiflöde har en andra extra förbrukare nere till vänster, med egen färg, linje, namn och ikon, tre egna inställningar och egen dagssiffra. Hem drar bort båda. En tredje är inte byggd: den skulle kräva en ny rad i rutnätet. Att slå ihop förbrukarna till en ruta på smala plattor är inte gjort, eftersom de två får plats som de är.
- **Dagens kurva** (tidigare 8): en ny widget med sol, hem och nät över dagen, ett medelvärde per kvart, med en prickad linje för nu. Tryck på diagrammet för värdena vid en tid. Under diagrammet står dagens köpta, sålda och producerade kWh. Hem är förbrukningen utan laddboxen. Kurvan sparas högst en gång i timmen och börjar samlas från installationen, så den första hela kurvan kommer efter ett dygn. Batteri och laddbox kan visas som linjer med ett tryck på namnet. Extra förbrukare saknas, eftersom appen följer dem bara i Energiflöde-widgeten.
- **Mindre arbete varje minut och färre anrop från Dagens kurva** (två optimeringsförslag från 2026-12-15): Grundlast och Dagens kurva delar en och samma avläsning av nät, sol och hem varje minut, i stället för att räkna om den var för sig. Dagens kurva frågar var femte minut och när en kvart tar slut, i stället för varje minut, eftersom kurvan bara får en ny punkt var kvart. Inget av det är mätt på riktiga hem.
- **Rekord** (tidigare 5): en ny widget med mest sol på en dag, högsta självförsörjning och mest tid på en dag utan att köpa el (minuterna adderade, inte en sammanhängande period), var och en med sitt datum. Bara hela dagar räknas, inte dagar med en timme eller mer av saknade värden. Rekorden sparas skilt från de 62 dagarna i historiken och räknas direkt från de dagar som redan finns när versionen installeras. Importerade dagar räknas också. Ett rekord sänks aldrig, inte heller om en dags siffra rättas senare.
- **Se varje batteri och laddbox** (tidigare 15): med två enheter i en roll listar detaljpanelen var och en med effekt, läge, laddnivå och dagens kWh.
- **Vart solelen gick** (Energihistorik): dagens sol delad på hemmet, batteriet, bilen och såld el, för vald dag och för visade dagar. Uppskattat från dagens siffror.
- **Laddrapport för bilen** (Energihistorik): senaste 7 dagarna, denna och förra månaden, med solandel.
- **Batteriets tid** (Energiflöde): ungefär när batteriet är fullt eller tomt vid effekten just nu, när kapaciteten är angiven.
- **Vecka mot vecka** (Energihistorik): de senaste 7 avslutade dagarna mot de 7 före, för sol, köpt, sålt och självförsörjning.
- **Flödeskort för grundlast och rekord:** ett kort när nattens grundlast har stigit jämfört med veckan före, och ett när en dag slår ett rekord.
- **Veckosammanfattning:** ett flödeskort som körs natten mot måndag med en färdig text att skicka som notis.
