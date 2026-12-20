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
uppdateras oförändrade genererade dokument på plats. För en manuellt ändrad
eller äldre fil utan kontrollsumma sparas en separat version om det inte redan
finns en uppdateringsbar med samma mall och fokus. Sparade svar och befintliga
actionpunkter bevaras. En ändrad actionpunkt hämtar källorna från disk via sitt
id. Klienten kan inte välja nya källor genom att redigera en punkt.

- **#187** behöver identifiera delar av dokumentet även när de flyttas, delas
  eller låses. En radposition är för kortlivad för det.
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
innehåller fem syntetiska möten med tolv frågor och facit för protokoll,
actionpunkter och källställen. Pilot 1 och 2 hör ihop men prövas var för sig.
Ekonomi har rättat belopp, två licensantal och oklart ansvar. Drift blandar
dialekt, felhörning och teknikord. Långt samråd skiljer förslaget från beslutet
med 1 400 irrelevanta turer. Vitest provar även ändrad och borttagen källa.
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
22 anrop. Varje fråga körs fristående. Upprepa samma körning och spara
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
