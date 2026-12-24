# Idébank – HousePulse

Idéer på nya funktioner. Ingen av dem bygger på elpris.

Före nya idéer: samla in felrapporter och synpunkter om det som är [byggt och släppt som testversion](#byggt-och-släppt-som-testversion), i [tråden på Homey Community](https://community.homey.app/t/163021).

**Innehåll:** [Prioritetslista](#prioritetslista) · [Kvar att bygga](#kvar-att-bygga) · [Optimeringar](#optimeringar) · [Byggt](#byggt-och-släppt-som-testversion)

## Prioritetslista

Ordningen är ett förslag från 2026-12-24. Den bygger på två saker: luckor i det som redan är släppt, och att appen ska gå djupare i hur elen fördelas. Tråden på Homey Community hade då inga synpunkter på 1.4.0, så ändra ordningen när de kommer.

**Först, innan något nytt byggs:** samla in felrapporter. Det viktigaste att få bekräftat på riktiga hem är att kWh räknas rätt.

| Ordning | Idé | Arbete | Varför just här |
|---|---|---|---|
| 1 | 33. Annan produktion i historiken | Medel | Rättar en lucka i en släppt funktion: historiken och widgetarna visar bara sol, men självförsörjningen räknar båda. |
| 2 | 22. Värmepumpen i historiken | Medel | Visar vart elen går, dag för dag. Behöver nya fält i historiken, precis som nr 33, så gör dem efter varandra. |
| 3 | 30. Laddningen i efterhand | Medel | Visar varifrån bilens el kom. Bygger vidare på laddhistoriken. |
| 4 | 25. Gårdagen i Dagens kurva | Litet–medel | Synlig nytta för lite arbete. Första steget mot att spara kurvor i flera dagar. |
| 5 | 26. Bästa timmarna för sol | Medel | Kräver kurvor för flera dagar, så den kommer efter nr 25. |
| 6 | 27. Obalans mellan faserna | Litet | Litet arbete, men bara för den som har en mätare med ström per fas. |

**Strukna efter mätning 2026-12-21:** O8 och O4, se [Optimeringar](#optimeringar).

**Övriga idéer** väntar tills någon ber om dem.

## Kvar att bygga

Idéerna är ordnade efter område. Numren är namn på idéerna och säger inget om ordningen: den står i [prioritetslistan](#prioritetslista). Arbetet är en grov uppskattning från idébeskrivningarna. Koden är inte genomgången för varje idé. Bara nr 34 kommer från en användare.

### Historik och uppföljning

| Idé | Beskrivning | Arbete | Varför den väntar / notering |
|---|---|---|---|
| 22. Värmepumpen i historiken | Hur stor del av hemmets förbrukning som gick till de extra förbrukarna, dag för dag. Idag visas deras kWh bara för dagen. | Medel | Förslag 2026-12-20. Historiken behöver nya fält, och appen följer extra förbrukare bara i Energy Flow-widgeten. |
| 25. Gårdagen i Dagens kurva | En svag linje för gårdagen bakom dagens, så att man ser vad som skiljer. | Litet–medel | Förslag 2026-12-20. Idag sparas bara dagens kurva. |
| 26. Bästa timmarna för sol | När på dagen överskottet brukar vara störst, räknat på den senaste veckan. Hjälper vid val av tid för tvätt, pool eller billaddning. | Medel | Förslag 2026-12-20. Kräver att kurvorna sparas i flera dagar. Beskriver vad som har hänt och är ingen prognos. |
| 31. Flytta en värmekrävande förbrukare | Hur mycket såld sol som varmvatten eller pool hade kunnat använda den senaste veckan, i kWh. | Medel | Förslag 2026-12-20. En uppskattning efteråt, ingen styrning och inga priser. |

### Bil och laddning

| Idé | Beskrivning | Arbete | Varför den väntar / notering |
|---|---|---|---|
| 30. Laddningen i efterhand | Tryck på en tidigare laddning och se varifrån elen kom timme för timme: sol, nät och batteri. | Medel | Förslag 2026-12-20. Kräver att varje laddning sparas med mer detaljer än idag. |

### Flow-kort och notiser

| Idé | Beskrivning | Arbete | Varför den väntar / notering |
|---|---|---|---|
| 27. Obalans mellan faserna | Ett flow-kort när en fas drar klart mer än de andra, till exempel när bilen laddar. | Litet | Förslag 2026-12-20. Kräver en mätare med ström per fas. |
| 32. "Vad har hänt?" | En kort veckolista i klartext: nytt rekord, högre grundlast, batteriet stod stilla, en enhet slutade rapportera. | Litet–medel | Förslag 2026-12-20. Händelseloggen finns redan, men allt i listan loggas inte idag. |

### Data och underhåll

| Idé | Beskrivning | Arbete | Varför den väntar / notering |
|---|---|---|---|
| 18. Importen ersätter en delvis dag | Importen låter en dag som redan finns vara. Den kunde i stället byta ut en dag som är ofullständig (appen startade mitt på dagen) mot en hel dag ur filen. | Litet | Går emot regeln att en lagrad dag aldrig ändras. Bör bara göras om användare ber om det, och med en tydlig kontroll först. |
| 10. Behåll historiken vid byte av mätare | När du byter elmätare eller växelriktare frågar appen om effekttoppar och spänningsmaximum ska följa med, i stället för att börja om. | Medel | Det är svårt att veta om den nya enheten mäter på samma sätt som den gamla. Det är ovanligt, och ett fel ger felaktiga toppar. |

### Andra energikällor och appar

| Idé | Beskrivning | Arbete | Varför den väntar / notering |
|---|---|---|---|
| 33. Annan produktion i historiken | Vind och kraftvärme (byggt i Energiflöde, nr 14) räknas även i Energihistorik, CSV, rekord, månads- och årssummor, sammanfattningar och de andra widgetarna. | Medel | Förslag 2026-12-21. Historiken behöver nya fält. Idag visar de bara sol, medan självförsörjningen räknar med båda. |

### Visning utanför Homey

| Idé | Beskrivning | Arbete | Varför den väntar / notering |
|---|---|---|---|
| 34. Webbversion | Visa HousePulse i en webbläsare eller i andra dashboards. | Inte uppskattat | En användare frågade i tråden 2026-12-08. Det är inte klart om det ska vara en hel webbsida eller widgetar att bädda in. |

## Optimeringar

Idéer för att göra appen snabbare och lättare. Appen är redan väl optimerad på flera sätt: realtidsvärden skickas högst en gång per sekund, sparningen skriver bara det som har ändrats, widgetarna skriver bara till sidan när något har ändrats, och enhetslistan sparas i 30 sekunder. En användares rapport visade 26 MB minne efter 383 minuters drift. Vinsterna här är därför små, och mätningen (O1) är gjord och visas i diagnostikrapporten, så mät först. Numren O2–O11 är en egen lista (O1, O2, O3, O6, O7, O9, O10 och O11 är byggda) och hör inte ihop med numren ovan. Förslaget är från 2026-12-03.

Inga optimeringar väntar. O8 (köra hemuppdateringen högst en gång per sekund) och O4 (signal i stället för att widgeten frågar) ströks efter mätningen nedan.

**Mätning 2026-12-21** (en användare, 1.3.0 med räknare, 32 timmar):
- Hemuppdateringen kördes cirka 4 100 gånger per dygn, i snitt 1,0 ms per gång, tillsammans cirka 4 sekunder per dygn. Bara 89 av 5 469 (1,6 %) kom inom en sekund efter den förra, så O8 hade sparat under en tiondels sekund per dygn.
- Historik- och batteri-widgetarna frågade vardera cirka 33 gånger per dygn. O4 skulle ge nästan ingenting.
- Cirka 310 skrivningar till lagringen per dygn, 24 MB minne och inga fel.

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

Byggt 2026-12-21, med i 1.4.0 (inte publicerad än):

- **Annan produktion än sol (14):** en valfri källa (vind, mikro-kraftvärme eller övrigt) i Energiflöde. Toppnoden heter då Produktion, ringen delas mellan sol och den andra källan och ett tryck visar båda. Egen roll `other`: räknas som egen produktion i självförsörjning och egenanvändning, medan nattskydden gäller bara sol. Skisser i `docs/mockups/14-*.png`.
- **Saknade värden i sammanfattningen (29):** dags- och veckosammanfattningen säger till när siffrorna är ofullständiga.
- **Två nya "Och"-kort (19):** solöverskottet är över X W, och hembatteriet ger bilen mer än X W.
- **Månad för månad (24):** en tabell i Energy History-widgeten. Appen sparade redan 25 månader, så bara visningen behövde byggas.
- **Nollställ rekorden (20):** en knapp under Verktyg. Räkningen börjar om från nästa dag.
- **Säkerhetskopia av allt (28):** historik, månads- och årssummor och rekord. Återläsningen kontrolleras först, ändrar ingen lagrad dag och räknar ingen dag två gånger.
- **Räckte batteriet natten? (21):** i Energy History-widgeten, och två nya kolumner i CSV-exporten. Natten är 18:00–08:00.
- **Grid Rewards märks ut (23):** Dagens kurva skuggar när appen Tibber Grid Rewards styrde hembatteriet, och Batteriets flöden visar hur länge. Bara batteriets tillstånd läses.

Byggt 2026-12-21, med i 1.4.0:

- **Hål i kurvorna efter installation eller Homey-uppdatering:** dagskurvan och 24-timmarskurvorna sparades en gång i timmen och räknade med sparningen vid stopp. De sparas nu var femte minut. Möjligt nästa steg: fyll även själva stopptiden från Homeys Insights efter start.

- **Historik vid omstart:** dagens kWh nollställdes om en enhet inte var klar när appen startade. Rättat. Öppet: vid en omstart av Homey är det inte känt om appen får stoppa rent (om inte kan upp till en timme av dagens räkning försvinna). Fältet `startup.cleanStopAt` i diagnostikrapporten visar det efter nästa omstart.
- **Bekräftat 2026-12-21 (Homey 13.7.0):** vid `homey app install` anropas appen vid stopp, men `settings.set` då går förlorat (`cleanStopAt` tomt, `stopFileAt` satt). Filen i `/userdata` räddar läget. Inte kontrollerat: omstart av Homey och firmware-uppgradering. Om filen räcker även där kan femminuterssparningen av kurvorna glesas ut.
