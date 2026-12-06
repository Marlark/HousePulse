# Idébank – HousePulse

Idéer på nya funktioner. Ingen av dem bygger på elpris.

Före nya idéer: samla in felrapporter och synpunkter om det som är [byggt och släppt som testversion](#byggt-och-släppt-som-testversion), i [tråden på Homey Community](https://community.homey.app/t/163021).

## Prioritetslista

En gemensam ordning för idéerna nedan och optimeringarna (O1–O10), uppdaterad 2026-12-05. Ordningen bygger på nytta för användarna, litet arbete och låg risk. Idéer som inte står här väntar tills någon ber om dem.

| Plats | Idé | Arbete | Varför här |
|---|---|---|---|
| 1 | O1. Mät först | Litet | Gör alla optimeringar mätbara. Utan den är O2–O8 gissningar. |
| 2 | Rester från granskningen av 1.2.2 | Litet | Händelseloggen ska visa om en enhet som växlar fortfarande är otillgänglig, och när växlandet började. Det saknas också tester för tiden som ledig ström räknar med, och för en enhet som saknar effektvärde. |
| 3 | 15. Release-skript med versionstest | Litet | En release ändrar versionen i fem filer och butikstexten på 10 språk. Det är lätt att glömma något. |
| 4 | 6. Batteriet står stilla | Litet–medel | Fångar ett batteri som slutat arbeta, vilket vilofallet i 1.2.2 inte gör. Se till att en planerad paus inte ger falsklarm. |
| 5 | 12. Egna namn på noderna | Litet | Syns direkt för alla som använder widgeten. |
| 6 | 1. Timmar utan nät | Litet | En enkel siffra med tydlig nytta. |
| 7 | O9. Inställningen "Animationer av" | Litet | Hjälper gamla väggplattor. |
| 8 | O6. Skicka bara när någon lyssnar | Litet | Kontrollera först med O1 att det behövs. |
| 9 | O2. Spara historiksvaret en kort stund | Litet–medel | Mest värt när flera dashboards är öppna. Gör den före O4. |
| 10 | 2. Batteriets reservnivå | Medel | Nyttig för användare med batteri. |
| 11 | 11. Batteriets kapacitet uppskattas automatiskt | Medel | Gör batterihälsan enklare, men värdet är osäkert. Bygg den med en tydlig markering att det är en uppskattning. |

Efter plats 11 följer resten i den ordning som tabellerna nedan har.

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
| 8. Dagens kurva | En egen widget med ett diagram över dagen: sol, förbrukning och nät över tid. | Medel–stort | Störst av idéerna, med ett eget diagram. Att trycka på en nod i Energy Flow visar redan de senaste 24 timmarna för en enhet. |
| 9. Importera CSV | Läs in en exporterad historikfil igen, till exempel efter en ominstallation eller vid byte till en ny Homey. | Medel | Filen måste kontrolleras noga, och dagar som redan finns får inte skrivas över av misstag. Exporten har inte alla uppgifter som appen sparar. |
| 10. Behåll historiken vid byte av mätare | När du byter elmätare eller växelriktare frågar appen om effekttoppar och spänningsmaximum ska följa med, i stället för att börja om. | Medel | Det är svårt att veta om den nya enheten mäter på samma sätt som den gamla. Det är ovanligt, och ett fel ger felaktiga toppar. |
| 11. Batteriets kapacitet uppskattas automatiskt | Räkna ut kapaciteten i kWh från hur mycket energi som behövs för att höja laddnivån, och föreslå värdet i stället för att användaren fyller i det. Det visar också batteriets åldrande. | Medel | Det är bara rätt för långa, jämna laddningar, och laddnivån avrundas ofta. Ett felaktigt värde ger felaktiga cykler i batterihälsan. |
| 12. Egna namn på noderna | Döp om Nät, Sol, Hem, Batteri och Elbil i Energy Flow. Idag kan bara den extra förbrukaren döpas om. | Litet | Namnen måste översättas och få plats i alla språk. |
| 13. Fler extra förbrukare | Visa mer än en extra förbrukare i Energy Flow, till exempel värmepump, bastu och pool. | Medel | Widgeten har plats för en. Layouten blir trång på små platser, och varje förbrukare behöver egna värden för dagens kWh. |
| 14. Annan produktion än sol | En nod för vindkraft eller mikro-kraftvärme, med egna kWh och med i självförsörjningen. Idag finns bara sol. | Medel | Sällsynt hos användarna. Självförsörjning och egenanvändning räknas idag bara på solen, och måste byggas om för en annan källa. |
| 15. Release-skript med versionstest | Ett skript som ändrar versionen på alla ställen, och ett test som kontrollerar att versionerna stämmer överens och att butikstexten finns på alla 10 språk för den aktuella versionen. | Litet | Ändrar inte appen för användarna. Sparar tid och förhindrar att en fil glöms vid en release. |

## Optimeringar

Idéer för att göra appen snabbare och lättare. Appen är redan väl optimerad på flera sätt: realtidsvärden skickas högst en gång per sekund, sparningen skriver bara det som har ändrats, widgetarna skriver bara till sidan när något har ändrats, och enhetslistan sparas i 30 sekunder. En användares rapport visade 26 MB minne efter 383 minuters drift. Vinsterna här är därför små, och det är bäst att mäta först (O1). Numren O1–O10 är en egen lista och hör inte ihop med numren ovan. Förslaget är från 2026-12-03.

| Idé | Beskrivning | Arbete | Notering |
|---|---|---|---|
| O1. Mät först | Diagnostikrapporten räknar realtidsmeddelanden per minut, skrivningar till lagringen per dygn och anrop från widgetar per minut, förutom minnet. | Litet | Gör de andra idéerna mätbara. Bör göras först. |
| O2. Spara historiksvaret en kort stund | Historik- och batteri-widgetarna uppdateras var 60:e sekund. Varje gång räknar appen om dagens siffror, sparar dem och går igenom 62 dagar. Ett svar som sparas i 30–60 sekunder tar bort det dubbla arbetet. | Litet–medel | Mest värt när flera dashboards eller väggplattor är öppna. Svaret får inte bli så gammalt att siffrorna ser fel ut. |
| O3. Skicka bara de dagar widgeten visar | Appen skickar alltid 62 dagar, och widgeten klipper bort resten. Widgeten kan be om 7 eller 30 dagar. | Litet | Liten vinst per anrop. |
| O4. Skicka en signal i stället för att fråga | Historik- och batteri-widgetarna hämtar data varje minut, även när inget har ändrats. Appen kan skicka en signal när siffrorna ändras. | Medel | Mer kod än O2 för ungefär samma vinst. Gör O2 först. |
| O5. Dela upp språken i separata filer | Energy Flow-widgeten bär alla 10 språken inbyggda, ungefär 45 kB text, och använder bara ett. Varje språk kan ligga i en egen fil som läses in vid behov. | Medel | Går snabbare att starta på väggplattor. Översättningstestet måste också läsa de nya filerna. |
| O6. Skicka bara när någon lyssnar | Appen skickar realtidsvärden även när ingen widget är öppen. Skicka bara när det finns en aktiv widget-instans. | Litet | Kostnaden när ingen lyssnar är okänd. Kontrollera med O1 att det behövs. |
| O7. Lätt förnyelse i stället för full prenumeration | Energy Flow förnyar sin prenumeration var 60:e sekund. Varje gång konfigurerar appen om rollerna, kontrollerar mätarna och bygger om hela svaret. När inget är ändrat räcker en lätt signal som visar att widgeten lever. | Litet–medel | Den fulla förnyelsen rättar missade händelser och klockskillnader, så den behövs ändå då och då, till exempel var femte minut. |
| O8. Samla hemuppdateringen | Varje värde från varje följd enhet kör åtta kontroller: effekttoppar, laddning, dagens toppar, solstopp och flödeskort. Kontrollerna körs högst en gång per sekund i stället. | Litet–medel | Effekttopparna räknas på tid och måste testas noga så att de inte blir fel. Mät med O1 först. |
| O9. Inställningen "Animationer av" | Prickarna på linjerna rör sig hela tiden, och det kostar på gamla väggplattor. En inställning i widgeten stänger av dem. Idag stängs animationen bara av om enheten ber om minskad rörelse. | Litet | Texten måste översättas till alla 10 språk. |
| O10. Mät starttid och lagringens storlek | Utvidgar O1: hur lång tid appen tar att starta, och hur stor lagringen är (historik, kvartar och händelselogg). | Litet | Ingen ändring för användarna, men ger underlag för de andra idéerna. |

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
