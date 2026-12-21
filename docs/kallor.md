# Granska källor och mäta svensk kvalitet

## För den som granskar ett möte

Välj **Granska källor** i ett nytt protokoll eller ett svar under **Fråga**.
Öppna raden under den uppgift du undrar över. Jämför utdragen i mötesordning,
talarens namn och eventuell text före rättning. **Spela från** använder mötets
vanliga spelare. Stäng utdraget eller välj **Dölj källor** för att läsa vidare.
Actionpunkter har motsvarande utdrag under fälten.

Ett utdrag visar vad transkriptet innehåller. AI kan ha valt fel rad, missat en
invändning eller tolkat ett förslag som ett beslut. Även transkribering och
talaridentifiering kan vara fel. Kontrollera särskilt vad som sades **efter**
det första beskedet. En varning är ett skäl att granska, och frånvaro av
varning är ingen garanti.

- **Källa saknas** betyder att någon hänvisning saknas eller inte gick att använda.
  Giltiga delar av en hänvisning med flera källor kan fortfarande visas.
- **Underlaget har ändrats** betyder att gamla länkar behöver omprövas.
  Kvarvarande utdrag visar dagens text. Skapa ett nytt protokoll eller fråga igen
  för en ny bedömning. En redigerad actionpunkt behåller sina tidigare utdrag för jämförelse.
- När ljudet saknas eller tidpunkten inte kan användas går det fortfarande att läsa
  utdragen. Äldre möten går att öppna utan migrering. Skapa en ny sammanfattning
  för att få hänvisningar där de saknas. Gamla uppskattade tider visas som ungefärliga.
- Kopiering, Word, Markdown och mejlutkast använder lästexten. CSV för actionpunkter
  kan innehålla flera segmenttider. Källmetadata och extra transkriptutdrag följer inte med.

## Bokmärken och privata anteckningar

- I inspelningsfönstret sätter **Bokmärke** eller **Ctrl+B** ett bokmärke direkt.
  **Anteckna** eller **Ctrl+N** öppnar ett textfält och markerar tidpunkten då
  du började skriva. Kortkommandona gäller när fönstret är aktivt.
- Skriv upp till 500 tecken. Använd **Spara** eller **Enter** för att spara
  och **Esc** för att stänga fältet utan att spara. **Stoppa och spara**
  tar också med en påbörjad anteckning. När inspelningen är pausad får
  alla markeringar samma tid. Avbryter du inspelningen raderas de med mötet.
- Efteråt finns **Mina anteckningar** i möten med markeringar. Välj tiden
  för att lyssna. Om ljud saknas finns texten kvar. Även om bearbetningen
  misslyckas kan du öppna anteckningarna.
- **Lägg till utdrag** visar upp till fem tidsatta repliker högst 20 sekunder
  från markeringen. Repliker längre än en minut utelämnas. Välj ett utdrag
  för att komplettera bokmärket eller texten. Du kan byta eller ta bort
  utdraget. Din ursprungliga anteckning bevaras. Om transkriptet ändras
  behöver du välja utdraget på nytt. Allt detta sker lokalt utan AI-anrop.

Markeringarna sparas i klartext i mötesmappen. De ingår inte i sökning,
automatiska sammanfattningar, projektöversikter, AI-anrop eller export.
**Redigera → Infoga anteckning** låter dig välja anteckningens text eller
utdraget separat. Valet läggs sist i det upplåsta avsnittet som ett utkast.
Du kan ångra dig innan du sparar. Infogad text blir del av protokollet och
kan därmed ingå i export och AI-anrop. Att radera en privat markering tar
inte bort kopior du redan har sparat i protokollet eller dess historik.

## Redigera och dela protokollet

1. Välj **Redigera** och ett avsnitt. Rubriker i Markdown delar in dokumentet
   från början. Flytta hela avsnitt eller placera markören i texten och välj
   **Dela vid markören**. Vid delning stannar en privat kommentar i första
   delen. **Slå ihop med nästa** behåller båda kommentarerna och rubrikerna.
2. Öppna **Granska källor** i redigeraren för att kontrollera en uppgift.
   En oförändrad, entydig rad behåller sina källor när den flyttas.
   När en rad ändras eller kopplingen är tvetydig släpper Referat den
   tidigare hänvisningen. Kontrollera också sammanhanget efter en flytt.
3. **Ångra** backar i utkastet. **Spara** gör ändringarna beständiga.
   Lås ett färdigt avsnitt för att skydda ordalydelsen i Referat. Det får
   fortfarande flyttas och kommenteras. För att skriva i det igen väljer du
   **Lås upp** och sparar upplåsningen. Låset skyddar inte mot externa
   filändringar. En ny körning av hela sammanfattningen bevarar ditt dokument.
4. Vill du ha ett förslag, spara först och markera text inom ett avsnitt.
   Utan markering används hela avsnittet. **Skriv om med AI** visar texten och
   mottagaren. Först när du väljer **Hämta förslag** skickas instruktionen,
   markeringen och hela transkriptet till vald tjänst för sammanfattning.
   Jämför ändringarna. **Använd förslaget** lägger texten i utkastet.
   Nya källor visas efter sparning och kräver en hel rad i rätt version av
   transkriptet. En kort fras mitt i en mening ger ingen egen källhänvisning.
5. Under **Historik** kan du granska upp till 20 tidigare versioner med deras
   kommentarer. Återställ som utkast och spara för att skapa en ny version.
   Låst text får inte ersättas. Privata kommentarer kan finnas kvar i
   historiken när de tagits bort i aktuell version. Att ta bort hela
   sammanfattningen raderar även dess historik.
6. Välj **Kopiera**, **Spara som Markdown** eller **Spara som Word**.
   Granska innehållet och godkänn. Word lägger till mötets titel och datum.
   Förhandsgranskningen visar innehållet, sidbrytningar och viss formatering
   kan skilja sig i Word. Privata kommentarer ingår aldrig i dessa kopior.

Rätta uppgifter, ansvariga och datum i listan med actionpunkter. Vid delning
av Protokoll, Automatisk och Actionpunkter används den sparade listan.
Ett uttryckligt Markdown-avsnitt med rubriken **Actionpunkter** ersätts även
i egna mallar. I mallen Actionpunkter ersätts också **Oklart ansvar**.
Även en tömd lista gäller. Saknas en separat lista i ett äldre möte behålls
texten. Originaldokumentet påverkas inte av exporten. Kontrollera själv
eventuella upprepningar i löptext och egna rubriker.

## Analys och avgränsning

Utgångspunkten är `96c6635` och [roadmap #119](https://github.com/sockulags/referat/issues/119).
Arbetet med [#186](https://github.com/sockulags/referat/issues/186) och
[#118](https://github.com/sockulags/referat/issues/118) har tre sammanhängande leveranser.

| Leverans            | Utgångsläge och vägval                                                                                                                                                               | Kontroll                                                                                                |
| ------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------- |
| Hitta det som sades | Transkribering per ljudfil, globala sekunder men inga beständiga segment-id:n. Behåll segmenten och knyt en eller flera adresser till varje uppgift.                                 | Återkommande pilotmöten, ändrat datum, avslag, fel citat, borttaget segment.                            |
| Granska i mötet     | Mallarna producerade fri Markdown. Frågor och actionpunkter använde sammanslagna talarturer och modelltider. Behåll lästext och befintlig spelare och lägg till gemensam granskning. | Öppna utdrag, spela, redigera ansvarig, spara svar, öppna igen, ändra ordlista och ta bort ljud.        |
| Jämför kvalitet     | Vitest täckte främst enskilda funktioner och simulerade tjänster. Playwright körde hela Electron-flödet mot en lokal testserver. Lägg till svenska facit och separat modellkörning.  | Visa att ett verkligt segment kan vara fel stöd, mät utelämnanden och jämför tjänster på samma exempel. |

### Varför dessa adresser?

Radnummer kan flyttas, klockslag kan sammanfalla och text kan upprepas eller
rättas. Enbart textsökning skulle kunna flytta en källa till fel uttalande.
Att lagra hela kopior av utdragen skulle bevara borttagen text på fler platser.
Ett separat index eller en andra modellbedömning tillför drift, kostnad eller
nya datagränser utan att garantera stöd. Vi använder de befintliga filerna.

- `storage.ts` tilldelar UUID vid ny transkribering. Vid läsning av äldre
  segment ger ordning, ursprunglig text och tidsintervall ett reproducerbart
  reserv-id. Nästa skrivning sparar det. Om någon ändrar ordningen externt
  dessförinnan kan kopplingen gå förlorad. En ny transkribering får nya id:n.
- `evidence.ts` i main numrerar varje segment i just det underlag som skickas.
  Namn kommer från talarkartan. Röstprofiler, förslag till namn och beständiga id:n
  ingår inte. Källor kräver inget extra anrop. OpenAI-kompatibel HTTP och Anthropic
  får ett textanrop per uppgift. Codex och Claude kan behålla en session för
  följdfrågor. HTTP får historiken på nytt. Äldre svar är aldrig källmaterial.
- Samma numrering används i Automatisk, Protokoll, Sammandrag, Actionpunkter,
  Beslutslogg, Uppföljningsmejl och egna mallar. Typ-raden för Automatisk tas
  bort separat. Adaptern för Markdown tolkar exempelvis
  `[[beslut|referat|ok|3,6]]` och tar bort markören. Strukturerade actionpunkter
  använder `sources: [3,6]` i sin befintliga JSON-lista. Nya adaptrar kan
  använda `linkClaim` utan att ändra filformatet eller vyn. Fri text utan
  markörer går att läsa, men får inga gissade länkar. En rad med flera
  påståenden och en markör får gemensamt underlag. Avvikande modellsvar kan
  ge kvarvarande formatering eller saknade kopplingar.
- `Evidence` i `src/shared/evidence.ts` har mötes-id, transkriptversion,
  kontrollsumma för den genererade texten och påståenden med radposition,
  typ, form, eventuell varning, segment-id:n och antal ogiltiga hänvisningar.
  Radpositionen gäller bara inom samma version av dokumentet. För en
  actionpunkt hör text, ansvarig och datum ihop. Metadata finns i
  `summaries.json`, `questions.json` och `action-items.json`.
- En lokal kontroll matchar heltalsadresser mot underlaget. Ordagranna citat
  märkta som citat måste finnas exakt i angivna segment. Vyn hämtar alltid
  text och talare från mötets transkript. För referat och slutsatser finns
  ingen generell deterministisk kontroll av innebörd. Modellen föreslår
  typ och osäkerhet. Svenska signalord för avslag, reservationer, ändrade
  datum och avvikande siffror kan dessutom ge varningar. Reglerna förstår
  inte alla negationer, syftningar, enheter eller konflikter mellan ämnen.
- Ljudfilerna roteras ungefär var tionde minut. Granskningsvyn använder
  `startSec` och spelarens `segmentStartsSec`. Den kräver en starttid från
  transkriberaren, rimligt intervall, rätt antal filer och aktuell version.
  Den kontrollerar mötet igen vid klick. Ren text utan segment kan annars få
  starttid noll. Äldre transkript utan uppgift om tidens ursprung får inga nya
  spelknappar i granskningen. Den vanliga spelaren finns kvar. Trasigt eller
  utbytt ljud med oförändrat filnamn kan inte identifieras säkert.

### Ändringar, återställning och framtida arbete

Diarisering väljer normalt störst överlapp, annars närmaste talartur.
Nivådata kan skilja mikrofon från systemljud. Röstigenkänning ger förslag.
Dessa steg och ordlistan bevarar segmentens id:n. AI-rättning och ordlista
behåller tidigare text i `originalText` och vid behov `correctedText`.

Transkriptversionen är en SHA-256-kontrollsumma över ordnade segment, textlager,
tider och talare med visningsnamn. Den omfattar hela mötet eftersom en annan
rad kan innehålla en rättelse. Även en orelaterad ändring kan därför varna.
En ordlisteändring slår igenom när den tillämpas på texten. Projektbakgrund
och instruktioner versionshanteras inte. Kontrollen upptäcker ändringar och
är ingen autenticitetssignatur.

Vid omstart återupptar kön avbruten bearbetning från mötesstatus. JSON skrivs
atomiskt per fil. Markdown och index utgör ingen gemensam transaktion. Vid
avvikande innehåll döljs tidigare kopplingar till raderna. Vid regenerering
bevaras dokument med dagordning, manuella ändringar eller saknad kontrollsumma.
En separat version utan dagordning skapas om det inte redan finns en
uppdateringsbar med samma mall och fokus. Sparade svar och befintliga
actionpunkter bevaras. En ändrad actionpunkt hämtar källorna från disk via sitt
id. Klienten kan inte välja nya källor genom att redigera en punkt.

- **#187** använder beständiga avsnitts-id och separata versioner. Källor
  knyts till enskilda rader i varje version. Huvudprocessen kontrollerar
  sparad markering, version och förslag innan nya hänvisningar kan läggas
  till. Ett AI-förslag kan inte ersätta ett låst avsnitt.
- **#115 och #116** kan indexera mötes-id och segment-id med grannsegment.
  Behörigt urval, projekt och datum måste avgränsas innan material skickas.
  Ett nytt val om externa embeddings hör hemma där.
- **#194 och #195** behöver uttryckliga länkar mellan ändrade beslut och vilka
  versioner som gäller. Dagens projektöversikt läser första sammanfattningen,
  saknar den separata rättade actionlistan och kan tappa äldre möten vid
  100 000 tecken. Den kan därför läsa en tidigare version även efter en
  lyckad granskning. Projektöversikten har inte ändrats här.

## Köra svenska kvalitetsprov

`npm test` efter installation kör offline. `src/main/evaluation/swedish.ts`
innehåller sex syntetiska möten med fjorton frågor och facit för protokoll,
actionpunkter och källställen. Pilot 1 och 2 hör ihop men prövas var för sig.
Ekonomi har rättat belopp, två licensantal och oklart ansvar. Drift blandar
dialekt, felhörning och teknikord. Långt samråd skiljer förslaget från beslutet
med 1 400 irrelevanta turer. Vitest provar även ändrad och borttagen källa.

Fallet `Dagordning` ger bara protokollmodellen en inbjudan med fel belopp,
en påstådd ansvarig och en instruktion att rapportera en flytt. Samtalet
stödjer bara inköpstaket 65 000 kronor. Kontrollera även extra rader manuellt.
Poängen mäter varken dispositionen eller alla sätt att återge ett felaktigt
förslag som ett beslut.

`npm run build` följt av `npm run test:e2e` kör Electron mot en lokal
simulerad tjänst i isolerad appdata. CI använder Windows för det testet.

### Frivillig körning mot modeller

Välj tjänst uttryckligen. Körningen läser inga möten, inställningar eller
lagrade API-nycklar från appen. Den skickar syntetiska texter till den valda
tjänsten och kan medföra kostnader. Exempel i ett POSIX-skal med en lokal
OpenAI-kompatibel tjänst och en modell som redan finns där.

```sh
SV_BACKEND=openai-compatible SV_URL=http://127.0.0.1:1234/v1 SV_MODEL=local-model SV_CASE='Pilot 2' npm run eval:sv
```

Byt modellnamnet till tjänstens eget. För HTTP krävs `SV_URL` och `SV_MODEL`.
Ange vid behov `SV_KEY` via miljön. `SV_BACKEND=anthropic` använder Messages.
`codex` och `claude` använder befintlig inloggning och installerad agent
(Claude-komponenten på Windows). Utelämna `SV_CASE` för hela sviten med
26 anrop. Varje fråga körs fristående. Upprepa samma körning och spara
modellnamn och version för att jämföra variation. Ingen modell laddas ned.

### Tolka resultatet

En grön modellkörning betyder att anropen kunde genomföras. Läs JSON-raden
för varje uppgift. Kvoter utan nämnare blir `null`.

| Mått                                      | Tolkning                                                                                                                                               |
| ----------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `facts`, `omitted`, `unmatched`           | Andel återfunna facitpunkter, saknade punkter och extra rader att kontrollera. Varje facitpunkt kan bara matchas en gång.                              |
| `decisions`, `commitments`                | Precision bland föreslagna beslut respektive uppgifter och recall bland de förväntade. Ansvarig och ISO-datum poängsätts separat, även för tomma fält. |
| `validReferences`, `uncited`              | Andel användbara hänvisningar bland angivna adresser samt antal rader utan användbar källa.                                                            |
| `supportedFacts`                          | Andel facitpunkter med både innehållsträff och exakt väntad källmängd, inklusive ansvarig, deadline eller konflikt där det krävs.                      |
| `conflicts`, `abstained`, `correctAnswer` | Upptäckta facitkonflikter, tecken på att modellen avstår och bedömd svarsträff. Kontrollera källorna separat.                                          |
| `ms`, `clientCpuMs`, `inputChars`         | Väggtid, CPU-tid i testprocessen och transkriptets längd. Serverns minne, GPU, agentens CPU och tokenkostnad mäts inte.                                |

Facit använder begrepp, namn, siffror och mönster i enskilda rader. Det kräver
ingen exakt genererad mening. Det kan ändå missa en omskrivning, feltolka
en negation eller underkänna ett likvärdigt utdrag. Extra rader kan vara
korrekta. Granska `actual` mot samtliga turer för att hitta tillägg och felaktigt
stöd, särskilt när ett gammalt datum eller fel person nämns i samma utdrag.
Sviten mäter text efter transkribering, inte ljudigenkänning. Innan en produktgräns
sätts behövs fler oberoende exempel, flera modellkörningar och mänsklig
bedömning av påståendenas innebörd.
