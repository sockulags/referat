# referat — produktspec

> Mötesanteckningar som stannar hos dig.

## Vad

Windows-desktopapp som spelar in möten (systemljud + mikrofon), transkriberar och
producerar ett färdigt mötesprotokoll — sammanfattning, beslut och actionpunkter.
Användaren väljer själv var AI:n kör: lokalt på datorn, på företagets interna server,
eller hos en molnleverantör. Ingenting lämnar datorn utan att användaren valt det.

## Målgrupp

Den otekniska kontorsanvändaren: HR, jurister, projektledare, chefer, sälj. Personen
har aldrig öppnat en terminal och ska aldrig behöva göra det. Allt konfigureras via
ett vänligt GUI med klarspråk — inga tekniska termer utan förklaring.

## Kärnvärden (i prioritetsordning)

1. **Enkelhet** — från installation till färdigt protokoll utan manual. En stor knapp:
   "Starta inspelning". Resten sker automatiskt.
2. **Integritet** — tydligt var ljud och text tar vägen. Lokal-läget är default-pitchen.
3. **Flexibilitet** — IT-avdelningen kan peka appen mot företagets egen AI-endpoint.

## Användarflöde

### Första start (onboarding-wizard)

1. Välkomstskärm — vad appen gör, 15 sekunder att läsa.
2. "Var ska AI:n köra?" — tre kort med klarspråk:
   - **På den här datorn** (kräver lokal AI-server, guide finns)
   - **På företagets server** (IT ger dig en adress + ev. nyckel)
   - **Molntjänst** (OpenAI, Azure OpenAI — ange nyckel)
3. Anslutningstest med tydlig grön bock / röd förklaring i klarspråk.
4. Mikrofontest — prata, se mätaren röra sig, klart.

Wizarden går att hoppa över och nås igen från inställningar.

### Vardagsflödet

1. Öppna appen → stor "Starta inspelning"-knapp. Valfritt: mötestitel och mall för
   sammanfattningen (den senast använda är förvald).
2. Under inspelning: timer, ljudnivåmätare (mick + systemljud separat), paus/stopp.
   Användaren kan [sätta bokmärken och skriva privata anteckningar](kallor.md)
   med mus eller tangentbord. Tiden följer ljudet även vid pauser.
   Appen kan minimeras till systray med diskret indikator på att inspelning pågår.
3. Stopp → pipeline kör automatiskt: Transkriberar… → Sammanfattar… → Klart.
   Tydliga statussteg med progress. Går att stänga appen; jobbet återupptas.
4. Mötesvy: **Protokoll**-flik (sammanfattning, beslut, öppna frågor) med mötets
   actionpunkter under, och **Transkript**-flik (fulltext, sökbar). Protokollfliken
   listar mötets alla sammanfattningar sida vid sida och kan skapa fler. Användaren
   kan granska källor, [redigera avsnitt och återställa versioner](kallor.md).
   Delning till Markdown, Word (.docx) och urklipp kräver förhandsgranskning och
   godkännande. En spelare spelar upp inspelningen, och en
   tidsstämpel i transkriptet spelar från just det stället.
5. Startsidan listar tidigare möten med statuschip: Inspelad / Transkriberad / Klar /
   Fel (med "försök igen").

### Dagens möten

**Hem** visar dagens möten från klassiska Outlook under den manuella inspelningen.
De tre närmaste mötena visas direkt. Fler möten och tidigare tillfällen går att
fälla ut. **Spela in automatiskt** gäller bara den raden, även i en återkommande
serie. Välj hela serien i **Kalender**. Sidomenyn visar nästa planerade inspelning.

Låt referat vara igång. Med **Vid kalendertid** startar inspelningen vid
utsatt tid även om ingen har anslutit. Befintliga val och fysiska möten följer
kalendertiden. Vid läsfel märks tidigare inlästa möten tydligt. Välj **Läs in
igen** för att hämta ändringar, exempelvis ett inställt möte, direkt.

Med **Bekräfta samtal** kan du följa ett tidigt eller försenat möte i Teams
eller Zoom på datorn. Valet kräver en möteslänk och **Fråga när ett möte
börjar** i Inställningar. När referat hittar ett möjligt möte visas namn och
tid på Hem och i Kalender. Kontrollera mötet, informera deltagarna och välj
**Ja, spela in**. Utan bekräftelse blir det ingen kalenderinspelning.
Vid flera möjliga möten, webbsamtal eller utebliven fråga kan du starta
inspelningen manuellt på Hem.

Inspelningen fortsätter om mötet drar över. När appen släpper mikrofonen
stoppas inspelningen efter en kort stund. Håll ett öga på inspelningsindikatorn
om du stänger av mikrofonen eller byter möte i samma app. Windows visar bara
mikrofonaktiviteten. Du kan alltid stoppa själv.

### Serieval och mötesval

Välj **Kalender → Serieval** för att ange projekt, protokollmall och vilka fält
som får hämtas från inbjudan. Välj ett enskilt datum under **Gäller** eller
öppna **Mötesval** med kugghjulet på Hem. Valet av inspelningstid görs separat.
Ett sparat undantag behåller alla sina val även när serien ändras. Välj **Följ
serien** och **Spara** för att ta bort undantaget. Kontrollera valet igen om
mötet flyttas till en ny tid.

Som standard får inspelningen mötets rubrik. Om du stänger av **Mötesrubrik**
döljs den och kommande inspelningar får namnet ”Möte från kalendern”.
Namnen på inbjudna och dagordningen hämtas bara om du väljer dem. Outlook kan
fråga om lov under inspelningen. **Dagordning** omfattar inbjudningens text,
även länkar och känsliga uppgifter. Läs uppgifterna under **Från inbjudan**
i det sparade mötet. Där kan du radera dem utan att ändra rubriken,
inspelningen, befintliga sammanfattningar eller Outlook. Namnlistan stannar
på datorn. En inbjudan bekräftar varken närvaro eller vem som talade.

**Så använder du dagordningen**

Att spara dagordningen ger inget tillstånd att skicka den. I **Serieval** eller
**Mötesval** kan du också slå på **Använd i första sammanfattningen**. Valet
gäller den visade AI-tjänsten och modellen. Om du byter tjänst eller modell
behöver du göra valet för den nya mottagaren. Om du hellre vill granska texten
först, välj **Ny sammanfattning** i det sparade mötet. Slå på **Använd
dagordningen den här gången** och läs texten innan du väljer **Skapa
sammanfattning**. Det fungerar även på äldre möten med sparad dagordning.

Upp till 4 000 tecken ur inbjudan följer då med till den valda tjänsten.
Vanliga möteslänkar och anslutningsuppgifter filtreras bort, men känsliga
uppgifter kan finnas kvar. Dagordningen får hjälpa modellen att ordna ämnen
som togs upp. Kontrollera påståenden och beslut mot samtalet. Du ser en
upplysning i just de protokoll som fick dagordningen och i deras exporter.
En vanlig uppdatering behåller dessa versioner och gör en sammanfattning utan
dagordning. Att radera inbjudan kan inte återkalla redan skickad text.

### Importera en befintlig inspelning

Välj **Importera inspelning** bredvid **Tidigare möten** på Hem. Välj en WAV-,
MP3- eller MP4-fil och förhandslyssna. Kontrollera titel och tid, särskilt
för inspelningar som har kopierats eller exporterats i efterhand. Tidpunkten
föreslås från filens senaste ändring och används bland annat för relativa
deadlines. Det valda projektets standardmall föreslås vid projektbyte.
Projekt, mall och datum kan ändras före start.

Granska vart ljud och text går innan du väljer **Importera och bearbeta**.
Samma inställningar för talare, transkribering och sammanfattning gäller som
för en ny inspelning. Referat förbereder en lokal ljudkopia. **Avbryt** under
kopieringen lämnar inga möten i listan. Om du stänger appen i det steget
väljer du filen på nytt. När mötet syns i listan kan bearbetningen återupptas
utan originalfilen. Vid fel använder du **Försök igen** på det befintliga mötet.
Att starta en separat import skapar ett nytt möte.

Referat använder huvudljudspåret från dess början. Video, övriga ljudspår
och inbäddade taggar följer inte med. Om filen saknar ett läsbart ljudspår,
prova att exportera ljudet till WAV. Radering av mötet tar bort den lokala
kopian. Originalfilen lämnas alltid orörd.

### Actionpunkter: rätta och lämna över

referat är ett protokollverktyg, inte ett ärendesystem. Pipelinen tar fram mötets
actionpunkter som en lista: vad som ska göras, vem, när och var i mötet det bestämdes.
Användaren rättar listan i mötesvyn (text, ansvarig, datum, ta bort, lägg till) och
lämnar över den: som lista att klistra in i Teams, mejl eller To Do, eller som CSV för
Jira och Excel. Protokollet visar samma punkter; vid kopiering och export läggs den
rättade listan in under rubriken Actionpunkter.

Det finns medvetet ingen status, inga bockar och ingen uppföljning mellan möten. Den som
vill följa upp gör det i verktygen teamet redan använder.

### Synkat med dina möten

Inspelningen ska börja utan att användaren behöver komma ihåg det. referat känner igen
när ett samtal i Teams, Zoom eller Google Meet börjar och frågar om det ska spelas in,
med en påminnelse om att berätta för deltagarna. Kopplat till kalendern hämtar referat
titel, deltagare och dagordning, sätter projekt och mall utifrån mötesserien och kan
spela in valda möten automatiskt. Deltagarna blir förslag på talarnamn, aldrig tysta
beslut, och dagordningen blir underlag för sammanfattningen.

Kalendern läses på datorn. För att använda dagordningen hos den valda
AI-tjänsten krävs ett separat val.

### Ordlista för felhörda termer

Transkriberingen hör fel på tekniska ord, produktnamn och interna begrepp — särskilt på
svenska, där termerna sällan är svenska ord. I transkriptet markerar användaren ordet som
blev fel och väljer "Lägg till i ordlistan", anger korrekt stavning och får transkriptet
rättat direkt. En term samlar flera varianter, eftersom samma ord blir olika beroende på vem
som talar. Listan är global och gäller alla möten. Rättningarna följer med till protokollet,
och de korrekta stavningarna skickas med i prompten så att modellen behåller dem.

## AI-provider-modell (säljargumentet)

Två provider-slots, konfigurerade oberoende av varandra:

- **Transkribering**: OpenAI-kompatibel `/v1/audio/transcriptions`-endpoint.
  Presets: Lokal server, OpenAI, Azure OpenAI, Egen endpoint. Fält: bas-URL,
  API-nyckel (valfri), modellnamn, språk.
- **Sammanfattning**: OpenAI-kompatibel chat completions ELLER Anthropic API.
  Presets: Lokal server (Ollama m.fl.), OpenAI, Azure OpenAI, Anthropic, Egen endpoint.

Varje provider har en "Testa anslutning"-knapp med begripliga felmeddelanden
("Fel nyckel", "Servern svarar inte — kontrollera adressen med IT").
Nycklar lagras krypterat via Electron safeStorage, aldrig i klartext.

## Sammanfattningsmallar

En mall är instruktionen som styr vad sammanfattningen blir — inte bara hur den ser ut,
utan vem den är skriven för. Appen levererar fem: **Protokoll** (sammanfattning, beslut,
actionpunkter med ägare, öppna frågor), **Snabbt sammandrag** för den som missade mötet,
**Actionpunkter**, **Beslutslogg** för arkivet och **Uppföljningsmejl** till en extern
mottagare. Alla går att skriva om i inställningar och användaren kan lägga till egna;
de inbyggda går inte att ta bort, så en mallista är aldrig tom.

Mallen väljs när inspelningen startar och avgör protokollet som skapas automatiskt.
I mötesvyn går det att skapa fler sammanfattningar av samma möte. Varje sammanfattning
sparas som en egen fil i mötesmappen (`protocol-uppfoljningsmejl.md`).

Ett långt möte avhandlar flera saker, och en sammanfattning av alltihop blir ofta för
tunn för var och en av dem. Därför har dialogen en fokusruta: fritext som avgränsar
sammanfattningen till en del av mötet ("bara upphandlingen"), med samma mall.

En sammanfattning går att ta bort efter en bekräftelse, den sista med. Transkriptet blir
kvar, så en ny går alltid att skapa — den som experimenterar med mallar och fokus ska
inte tvingas leva med resultatet.

## Jag och de andra (automatiskt)

Spelas systemljudet in vet appen redan vilken källa som lät när: nivåmätarna mäter
mikrofon och systemljud var för sig. Den kurvan sparas nu vid sidan av ljudet, och
varje transkriptsegment märks upp efter vilken sida som faktiskt hördes — **Jag**
för mikrofonen, **Övriga** för systemljudet. Namnen byts som vilka talarnamn som
helst och följer med in i protokollet.

Det kostar ingenting vid transkriberingen: ingen extra modell, inget extra anrop,
fungerar likadant lokalt som i molnet. Det är också den enda identitet i kedjan som
är känd i stället för gissad — mikrofonen är användaren.

Fyller användaren i sitt namn under **Inställningar → Talare** används det i stället
för "Jag", vilket läser sig bättre i ett protokoll. Fältet gäller oavsett om
talaridentifieringen är på.

Uppskattningen vägrar gissa. Ligger sidorna för nära varandra, vilket händer med
öppna högtalare trots ekosläckningen, lämnas segmentet omärkt. Ett saknat namn är
ärligt, ett felaktigt namn i ett protokoll är det inte. Spelades inget systemljud in
— ett fysiskt möte i ett rum — görs ingen uppmärkning alls, eftersom allt då vore
"Jag". Körs talardiarisering står uppmärkningen tillbaka — men mikrofonsignalen används
ändå, se nedan.

## Talardiarisering (tillval)

"Vem sa vad" — transkriptet kan märkas upp per talare ("Talare 1", "Talare 2") och
namnen kan bytas i efterhand ("Anna"), vilket följer med in i protokollet. Diariseringen
delar upp röster men kan inte veta vilken klunga som är användaren; det kan
mikrofonkurvan. Den talare som mest kom från mikrofonen får därför användarens namn
direkt, och övriga numreras om — man slipper lista ut vilken av "Talare 1–4" som är en
själv. Kräver en
lokal talarserver (guide finns i wikin) och är avstängt som default — en
kraftanvändarfunktion som inte rör onboardingen.

### Välj ett namn från inbjudan

Har du sparat **Namn på inbjudna** i kalendern kan du använda listan även
utan röstigenkänning. Öppna **Transkript** och välj till exempel **Talare 2**.
Lyssna gärna på repliken med tidsknappen. En inbjudan visar vem som bjöds
in och säger inget säkert om vem som deltog eller talade.

Välj ett namn eller skriv i fältet för att filtrera listan. Du kan också skriva
ett eget namn. Namn som redan används utelämnas. Om flera inbjudna har
identiska namn behöver du skriva ett särskiljande namn. Om en röstprofil
ger ett förslag och samma namn finns i inbjudan visas det först. **Jag** och
**Övriga** från ljudkanalerna får inga förslag från inbjudan.

Bekräfta med **Bekräfta namn** eller Enter i fältet. **Avbryt** eller Escape
lämnar talaren oförändrad. Ett bekräftat namn gäller alla repliker med samma
talar-id. Namnet blir en del av transkriptet och kan följa med till din valda
AI-tjänst, exempelvis när du väljer **Uppdatera protokollet**. Tidigare
protokoll ändras inte vid namnbytet. Tar du bort inbjudan försvinner
namnlistan. Bekräftade namn och sparade röstprofiler finns kvar.

### Röstigenkänning mellan möten (tillval i tillvalet)

Egen featureflagga, av som default. När den är på sparas ett lokalt röstavtryck när
användaren namnger en talare — och, om namnfältet är ifyllt, även för användarens egen
röst automatiskt, eftersom appen då vet med säkerhet vilken talare det är. Utan ifyllt
namn sparas inget eget avtryck: ett avtryck arkiverat under "Jag" skulle matcha
främlingar i senare möten; nästa möte där rösten hörs föreslås namnet som
"Anna?" — alltid ett förslag som användaren bekräftar, aldrig ett tyst beslut (ett
felaktigt "Anna sa X" i ett HR-protokoll är värre än ett anonymt "Talare 2").
Röstavtryck är biometriska personuppgifter (GDPR art. 9): allt lagras lokalt,
avtryck kan raderas enskilt eller alla på en gång, och inställningstexten uppmanar
till att informera deltagarna. Wikin dokumenterar ansvaret för IT/DPO.

## Utanför scope

Ärendehantering och uppföljning av actionpunkter (se ovan). Parkerat tills vidare:
team-delning av protokoll, förkonfiguration via företagspolicy, engelskt gränssnitt,
macOS och Linux. Arkitekturen ska inte blockera dessa senare.

## Distribution

- NSIS för Windows via electron-builder. [Signering och kontroll av utgivare](signering.md)
  kräver en verifierad utgivare innan den första signerade versionen kan distribueras.
- Landningssida (statisk, i `site/`) med nedladdningsknapp, produktpitch och
  3-stegs "kom igång". Deploybar till GitHub Pages.
