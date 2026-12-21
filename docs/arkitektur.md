# referat — arkitektur

## Stack

- **Electron** + **electron-vite** + **React 19** + **TypeScript** (strict).
- **Tailwind CSS v4** för styling. Inga tunga komponentbibliotek — egna komponenter
  enligt `docs/design.md`. Radix-primitives OK för dialog/dropdown/tooltip (headless).
- **Zustand** för renderer-state.
- Inga native Node-moduler (ingen node-gyp) — allt ljud sker i renderer via webb-API:er.

## Processansvar

### Main-process (`src/main/`)

- Fönster- och traylivscykel, IPC-registrering.
- **Storage**: app-datamapp (`app.getPath('userData')/meetings/`). En mapp per möte:
  `<id>/meta.json`, `<id>/audio.webm`, `<id>/transcript.json`, `<id>/levels.json`,
  `<id>/questions.json`, `<id>/action-items.json`, `<id>/summaries.json`
  och en `<id>/protocol-<mall>.md` per sammanfattning. Möten från 0.5 och tidigare har
  en naken `protocol.md` och visas som en sammanfattning vid namn "Protokoll".
  Index byggs genom att lista mappar — ingen databas.
- Vid första sparade redigeringen skapar `minutes.ts` en lokal
  `minutes-<hash av sammanfattnings-id>.json` bredvid dokumentet. Den innehåller
  aktuell version och upp till 20 föregående, med avsnitts-id, lås, kommentarer
  och källor. Filen läses vid redigering och tas bort tillsammans med dokumentet.
  Markdown är fortsatt den publika lästexten. Vanliga mötesanrop, sökning,
  projektöversikt och export läser inte versionsfilens innehåll. Filerna i
  mötesmappen är i klartext. Den som kopierar hela mappen får med historiken.
- Huvudprocessen jämför basversion och lås innan den sparar. Den skriver först
  versionsfilen, sedan Markdown och sist indexet, med atomiskt filbyte per fil.
  Om Markdown avviker öppnas den som en egen version. Historiken finns då kvar
  för återställning. En oläsbar historik blockerar vidare redigering för att
  skydda sparade versioner. Läsning och export av Markdown fungerar fortfarande.
- Huvudprocessen bygger samma delningstext för förhandsgranskning och export.
  Den jämför titel, datum och text när användaren godkänner och skriver den
  godkända kopian även om någon redigerar mötet medan fildialogen är öppen.
- [Källor och svenska kvalitetsprov](kallor.md) beskriver segmentidentitet, versionskontroll,
  uppspelning och hur källhänvisningar lagras separat från lästexten.
- **Pipeline-runner**: kö som kör transkribering → sammanfattning per möte, med
  status persisterad i meta.json (`recorded | transcribing | summarizing | done | error`).
  Överlever appomstart: oavslutade jobb återupptas vid start.
- **Provider-klienter** (`src/main/providers/`): fetch-baserade klienter för
  OpenAI-kompatibel transkribering (multipart till `/v1/audio/transcriptions`),
  OpenAI-kompatibel chat completions, Anthropic messages. Gemensamt interface:
  `TranscriptionProvider { transcribe(file, opts): Promise<Transcript> }`,
  `SummaryProvider { summarize(transcript, template): Promise<string> }`.
  Även `testConnection(): Promise<{ok, message}>` per provider.
- **Agenter för sammanfattning** (`src/main/providers/agent.ts`, `codex.ts`, `claude.ts`):
  Codex via `codex app-server` (JSON-RPC över stdio, en process och en efemär tråd per session)
  och Claude via Claude Agent SDK. En session tar en prompt i taget och minns tidigare turer.
  Agenterna får inga verktyg, inget skal, ingen webb, inga MCP-servrar och kör i en tom
  tillfällig mapp. `codexStatus.ts` jämför den installerade Codex med de metoder och fält
  referat använder, ur Codex eget schema. Claude Code-programmet som SDK:n kör laddas ner vid
  behov (`src/main/claudeRuntime.ts`) i exakt SDK:ns version och kontrolleras mot lockfilens
  integritetshash; det packas inte med i installationen.
- **Projekt** (`src/main/projects.ts`): `userData/projects.json` (id, namn, standardmall).
  Ett möte pekar på sitt projekt med `projectId` i meta.json — mötesmappen flyttas aldrig,
  så att flytta ett möte är en ändring i metadata. Utan `projectId` är mötet "Utan projekt",
  vilket är där alla äldre möten hamnar utan migrering. Att ta bort ett projekt flyttar först
  ut dess möten och tar sedan bort projektet. Vilken mall en inspelning startar med avgörs av
  `resolveStartTemplateId` (`src/shared/projects.ts`): användarens val > projektets
  standardmall > senast använda mall utanför projekt. Inom ett projekt uppdateras inte den
  globala "senast använda". Ett projekts bakgrundstext skickas till sammanfattningen via
  `{{projekt}}` (`projectPromptBlock`); utan text skickas ingenting.
- **Projektöversikt** (`src/main/projectSummary.ts`): en sammanfattning över ett projekts
  möten, byggd av varje mötes första sammanfattning (inte transkripten — de får inte plats
  tillsammans). Äldst först; får inte allt plats (`MAX_INPUT_CHARS`) utelämnas de äldsta.
  Körs utanför mötenas pipelinekö eftersom den bara läser färdiga sammanfattningar. Sparas i
  `userData/project-summaries/<projektId>.json`.
- **Ordlista** (`src/main/glossary.ts`): `userData/glossary.json`, en lista där varje
  term har en korrekt stavning och flera felhörda varianter. En term gäller alla möten eller,
  med `projectId`, bara ett projekts möten; ett möte får de globala termerna plus sitt
  projekts (`termsForProject`) — i rättningen, i `{{ordlista}}` och i live-texten. Samma
  stavning i två omfång är två termer. Ett borttaget projekts egna termer tas bort med det. Appliceras i pipelinen före
  sammanfattningen och kan köras separat direkt när användaren lägger till en term. Icke
  förstörande: providerns text sparas i `originalText` och varje applicering utgår från den,
  så en borttagen term backar rättningen. Kanoniska stavningar skickas dessutom med i
  prompten via `{{ordlista}}` så modellen inte rättar tillbaka.
- **Settings**: JSON i userData; API-nycklar krypteras med `safeStorage` och lagras
  som base64-ciphertext. Klartextnyckel exponeras aldrig till renderer — renderer
  skickar nyckel EN gång vid spar, main krypterar.

### Preload (`src/preload/`)

Typad `contextBridge`-API-yta: `window.api.*`. contextIsolation på, nodeIntegration av.
All IPC har TypeScript-typer delade via `src/shared/types.ts`.

### Renderer (`src/renderer/`)

- **Ljudinfångst**: mikrofon via `getUserMedia`; systemljud via `desktopCapturer`
  (Electron stöder WASAPI loopback-audio på Windows via `setDisplayMediaRequestHandler`
  i main med `audio: 'loopback'`). Två `MediaStream`s mixas med WebAudio
  (`AudioContext` + `MediaStreamAudioDestinationNode`) till en ström som spelas in med
  `MediaRecorder` (webm/opus). Chunks streamas via IPC till fil (inte i minnet).
  Nivåmätare per källa via `AnalyserNode`.
- **Vyer**: Hem (mötesliste + starta), Inspelning, Mötesdetalj (Protokoll/Transkript/Fråga),
  Inställningar, Onboarding-wizard. Enkel egen router (zustand-state), ingen react-router.

## Ljudformat och providers

MediaRecorder ger webm/opus. OpenAI:s transcriptions-API accepterar webm direkt.
Skicka webm som default. Chunka långa möten (>ca 20 MB) i segment vid transkribering
(spela in i segment om N minuter redan från början — förenklar och gör pipelinen robust).

## Import av WAV, MP3 och MP4

- Filväljaren ger den isolerade renderaren en läsbar `File`. Förhandslyssning
  använder en tillfällig blob-adress, tillåten enbart för media. Sökvägen
  behövs aldrig i huvudprocessen. Filnamnet utan ändelse föreslås som titel.
- `audio/importAudio.ts` laddar Mediabunny vid filval. En `BlobSource` läser
  intervall ur filen. WebCodecs och Mediabunny avkodar huvudljudspåret och
  skapar WebM/Opus i mono, 48 kHz och 64 kbit/s. En komprimerad del i taget
  skickas via IPC. Inga videorutor, inbäddade taggar eller mikrofonprofiler
  skapas vid konverteringen. En import har ingen separat nivåkurva per källa.
- Första avkodade ljudprovet är nollpunkten. Delar bryts vid första ljudblocket
  efter cirka tio minuter. Uppmätta gränser sparas i `recordingStartsSec` och
  används vid såväl transkribering som uppspelning. Större hopp i tidslinjen
  avbryter importen. Talaridentifiering skickar ljuddelarna i samma anrop med
  filbaserade blobbar så att huvudprocessen slipper läsa allt till minnet.
- `main/mediaImport.ts` skriver under `meetings/.import-<id>`. Huvudprocessen
  validerar projekt, mall och mottagare före och efter konvertering. Först
  när alla delar finns skrivs `meta.json` med status `recorded`. Ett namnbyte
  gör mötet synligt för den vanliga kön. Avbrutna kopior rensas vid avbrott
  och nästa start. En saknad del spärrar uppspelning och ny transkribering
  så att senare tal aldrig kopplas till fel fil.
- Under den första bearbetningen jämförs en kontrollsumma av mottagarna
  med aktuella inställningar, även efter omstart. Om en tjänst eller valet
  av röstigenkänning ändras krävs ett nytt aktivt val vid **Försök igen**.
  Kontrollsumman tas bort när jobbet är klart. Redan startade anrop kan
  slutföras hos den tidigare valda tjänsten.

## Talardiarisering ("vem sa vad")

Diarisering är en **valfri provider** vid sidan av transkriberingen, avstängd som
default. Den körs av en lokal följeslagarserver (`diarization-server/`, Python +
pyannote.audio via uv, GPU med CPU-fallback) som appen pratar med över HTTP —
samma modell som speaches/Ollama: användaren (eller IT) startar servern, appen
konfigureras med en bas-URL och en "Testa anslutning"-knapp.

- **HTTP-kontrakt**: `GET /health` (status/modell/enhet) och `POST /diarize` med
  ljudfilerna som multipart (`files`, i inspelningsordning). Servern avkodar och
  konkatenerar segmenten till en gemensam tidslinje och svarar med
  `{ turns: [{ start, end, speaker: "S1" }] }` — talaretiketter är globalt
  konsekventa över alla filer och normaliserade till `S1`, `S2`, … i
  förstagångsordning. Att skicka alla segmentfiler i EN request är det som gör
  etiketterna konsekventa; klientvis per-fil-diarisering hade gett olika
  talarrymder per fil.
- **Pipeline-steg**: `transcribing → diarizing → summarizing`. Diarisering körs
  bara när den är påslagen i inställningarna. Ett fel i steget degraderar mjukt:
  mötet får en `warning` i meta.json (klarspråk + rå detalj) och pipelinen går
  vidare till sammanfattningen — protokollet kommer alltid fram. Avbrutna
  `diarizing`-jobb återupptas vid appstart (transkript finns → kör om
  diarisering + sammanfattning).
- **Merge-logik** (`src/main/diarize.ts`, ren och enhetstestad): varje
  transkriptsegment tilldelas talaren med störst tidsöverlapp; segment utan
  överlapp faller tillbaka på närmaste tur. Transkript-typen utökas additivt:
  segment får valfritt `speaker`-id och `Transcript` får en valfri
  `speakers`-karta (id → visningsnamn, default "Talare N"). Möten utan
  diarisering är byte-identiska i beteende.
- **Namnbyten**: klick på en talaretikett i transkriptfliken byter visningsnamn;
  det persisteras i transcript.json och används i protokollmallen vid
  omsammanfattning (transkripttexten blir talarattribuerad: "Anna: …").
- Transkribering av nya inspelningar använder uppmätta filgränser när de
  stämmer med antalet ljudfiler. Äldre inspelningar använder som tidigare
  serverns längd, sista replikens sluttid eller en uppskattad längd per fil.
  Diarisering utgår från avkodat ljud. Små skillnader vid filgränser kan
  fortfarande uppstå och hanteras med överlappsmatchning.
- **Röstigenkänning mellan möten** (featureflagga, av som default —
  röstavtryck är biometriska uppgifter): när flaggan är på skickar klienten
  `embeddings=true` i `/diarize`-anropet och servern svarar även med en
  embedding-vektor per talare (`embeddings: { "S1": [...] }`). Utan flaggan
  beräknas inga röstavtryck alls. Namnger användaren en talare sparas/uppdateras
  en lokal röstprofil (`userData/speaker-profiles.json`, centroid +
  sampleCount). Vid nästa diarisering matchas mötets talare mot profilerna
  (cosinuslikhet, tröskel + unik tilldelning via bäst-först) och träffar blir
  **förslag** (`speakerSuggestions`, visas som "Anna?" i transkriptet) — aldrig
  tysta namnsättningar; användaren bekräftar eller avfärdar. Profiler kan
  raderas enskilt eller alla på en gång från inställningarna ("glöm rösten").
  Embeddings persisteras per möte i transcript.json endast när flaggan är på;
  dimensionsmismatch (t.ex. efter modellbyte på servern) ignoreras defensivt.

## Dagens möten och schemalagda inspelningar

`src/main/calendar.ts` håller den senaste lyckade Outlook-läsningen i minnet.
`getCalendarSnapshot` hämtar samma möten som timern använder, aktuell markering
från `calendar.json` och eventuellt läsfel. Ett lyckat svar ersätter hela listan,
även om den är tom. Vid läsfel ligger den senast kända planen kvar med en varning.
`calendar:changed` får vyerna att läsa det lokala läget utan ett nytt Outlook-anrop.

- Hem och Kalender uppdaterar klockan varje minut när vyn syns samt vid återkomst.
  Huvudprocessen delar en tiominutersgräns för passiva läsningar med
  inspelningstimern. Vid lokalt datumbyte hämtas en ny vecka. I bakgrunden
  kontrollerar timern kalendern bara om inspelningar är valda.
- Enbart öppning av Kalender och **Läs in igen** tillåter start av klassiska
  Outlook. Manuella läsningar har företräde. Ett försenat svar får inte lägga
  tillbaka inställda möten. Timern väntar in en pågående läsning och kontrollerar
  sparade val igen före påminnelse och start.
- Hem visar enskilda tillfällen som överlappar dagens lokala dygn. Kalender
  grupperar serier. Båda använder `isRecorded` och samma nyckel av serie-id och
  starttid i UTC. Flyttad starttid ger ett nytt tillfälle. Ett enskilt val eller
  undantag följer därför inte med, medan ett serieval fortfarande gäller.

### Projekt, mall och uppgifter från inbjudan

`calendar.json` innehåller val och id:n. `occurrenceDefaults` gäller för en
specifik starttid och har företräde framför `seriesDefaults`. Ett undantag
sparar alla fältval så att en ändring av serien inte kan utöka läsbehörigheten
för det tillfället. Inspelningens startval, undantag och tidigare kopplingar i
`seriesProjects` är fristående. Äldre filer behåller rubriken och den automatiska
projektkopplingen. Ett raderat uttryckligen valt projekt ger ”Utan projekt”.
`resolveStartTemplateId` använder i tur och ordning vald mall, projektets
standard, senast använda mall och första tillgängliga mall.

Vid kalenderläsning får PowerShell enbart undantagen för rubrik via
standardindata. Outlook läser varken mottagare eller brödtext under synkronisering.
Huvudprocessen filtrerar bort dolda rubriker även om valet ändras under
läsningen. Vid den första lyckade ljudskrivningen kontrolleras att inspelnings-id
stämmer och att respektive fält var valt både vid start och vid skrivning.
`readOutlookInvitation` frågar då en redan öppen Outlook-instans efter exakt
serie-id och starttid i UTC. Avslag, avbruten läsning eller saknade fält
blockerar inte inspelningen.

`invitation.json` ligger separat i mötesmappen. Mötesvyn läser den via egen
IPC. Varken `MeetingMeta` eller `MeetingDetail` innehåller inbjudningsuppgifterna.
Sökning och export läser aldrig själva inbjudan. En försenad läsning
skriver aldrig över rubrik, projekt eller mall. Radering av inbjudningsuppgifter
eller möte förhindrar att svaret återskapar dem. Rubriken som används som
mötesnamn och projektets vanliga bakgrund följer sina tidigare dataflöden.

### Talarnamn från kalendern

`useInvitation` läser den lokala inbjudan en gång för mötesvyn. Bara namnlistan
skickas vidare till transkriptfliken. `speakerChoices` i `src/shared/speakerNames.ts`
tar fram val för diariserade talare med standardnamn. Den kopplar aldrig en
person till en röst utifrån ordning, förnamn eller hur många namn som återstår.
Den jämför hela namn efter normalisering av Unicode, blanksteg och skiftläge.
Dubbletter och redan använda namn utelämnas. En unik träff för ett befintligt
röstförslag visas först med röstprofilens stavning.

`getMeeting` tar bort röstavtryck från svaret. Vid aktiv röstigenkänning
får vyn id:n för de talare som har röstavtryck och bara förslag med en kvarvarande
profil. Inbjudan skapar inga nya avtryck. Den ger inga extra modellanrop.

`SpeakerNameEditor` håller förslaget lokalt tills användaren bekräftar.
`renameSpeaker` kontrollerar transkriptets revision före skrivning. Först då
kan kopplingen mellan namn och röst sparas lokalt. Samma revisionskontroll
för källor gäller som vid manuell namngivning. Att radera inbjudan påverkar
inga bekräftade namn, röstprofiler eller befintliga protokoll.

### Dagordning i sammanfattningen

Lokal lagring och användning som bakgrund är skilda val. Ett uttryckligt val i
kalendern sparar `agendaRoute`, ett fingeravtryck av aktiv backend, modell och
för HTTP även API-typ och basadress. Det måste vara samma val vid inspelningsstart
och första ljudskrivningen. Första sammanfattningen väntar bara på en pågående
Outlook-läsning om bakgrunden valts. Saknad text, äldre regler och avvikande
mottagare ger ett vanligt protokoll. Efter ett fel eller avbrott i bearbetningen
används inte kalenderns val igen. Inga API-nycklar lagras i regeln.

För en extra sammanfattning levererar `getAgendaPreview` den begränsade texten
och ett fingeravtryck av text och mottagare. Bara fingeravtrycket följer med
i kön. `summaryAgenda` läser filen igen och kontrollerar valet mot den konfiguration
som används vid anropet. Ändring eller radering stoppar ett sådant manuellt jobb
med en varning. `src/main/agenda.ts` tar bort vanliga länkar, e-postadresser och
rader med möteskoder och begränsar texten till 4 000 tecken. Det är ingen
garanti för anonymisering.

Alla modeller får samma avgränsade bakgrund intill projektet, även om mallen
saknar `{{projekt}}`. Texten citeras som data, utan egna källnummer. Bara
transkriptet kan vara källa. Modellen kan ändå misstolka inbjudan. Varken
namnlistan eller dagordningen hämtas till rättning, actionpunkter, frågor eller
projektöversikter. Genererad text kan däremot återanvändas som vanligt.

`agendaUsed` sparas per sammanfattning i indexet och bevaras vid redigering.
Vyn och protokollexporten lägger till upplysningen utanför modellens Markdown
så att radankare i källgranskningen fortsätter fungera. En omsammanfattning
skapar eller uppdaterar en separat version utan dagordning.

### När inspelningen följer ett samtal

`calendarTiming` använder tillfällets val i `occurrenceTiming`, därefter
`callSeries` och annars kalendertid. Äldre `calendar.json` fungerar oförändrat.
Klockans påminnelse, start och stopp efter fem minuters svarstid gäller bara
kalendertid. Ett valt samtal startas aldrig av klockan, även om länken försvinner.

`callDetection.ts` läser Windows lokala mikrofonstatus var femte sekund när
samtalsdetektering är på. Huvudprocessen använder app och `LastUsedTimeStart`
för att skilja mikrofonsessioner åt. Signalen innehåller inget mötes-id.
`calendarCalls.ts` kräver två färska avläsningar, en ensam Teams- eller
Zoom-session och en entydig möteslänk i befintliga Outlook-fält. Startfönstret
går från tio minuter före mötet till dess slut. Även andra inbjudningar som
användaren inte valt kan göra träffen tvetydig. Vid läsfel i Outlook visas
inga nya förslag från den sparade listan. Ingen samtalshistorik skrivs till disk.

Användaren bekräftar ett bestämt tillfälle. Huvudprocessen kontrollerar valet
och mikrofonsessionen igen efter mallvalet. Ett unikt start-id kopplar sedan
kalendern till den skapade inspelningens id. En gammal avisering kan därför
inte stoppa ett annat möte. Två lyckade avläsningar utan sessionen ger stopp.
En ersättande session ger stopp direkt vid avläsning och kräver en egen
bekräftelse. Upprepade läsfel och passerad sluttid ger en varning. Användaren
kan överta stoppet manuellt. Vid ett samtalsbyte utan ändring i Windows
mikrofonstatus kan referat inte upptäcka bytet.

## Inspelningstid och privata markeringar

`MeetingRecorder` använder en monoton klocka för timer, markeringar och
live-text. Den står still under pauser och vid byten av ljudfil. Inspelarens
filstarter i sekunder sparas i `meta.json` som `recordingStartsSec` vid
avslut och används av både transkribering och spelare. En markering kräver
ingen modellgenererad tid. Om antal filer avviker från kända gränser
inaktiveras uppspelning från markeringar.

Huvudprocessen sparar varje markering atomiskt i `private-notes.json` i
mötesmappen. Den läses via egna IPC-anrop och ingår inte i `MeetingDetail`.
Tom text betyder bokmärke. Ett valt utdrag lagras som segment-id och
transkriptversion. Originaltexten skrivs aldrig över. Huvudprocessen
kontrollerar avstånd, segment och version. I protokollredigeraren blir
en infogad anteckning en manuell ändring. Ett infogat utdrag kan få en
citatkälla efter kontroll mot vald replik och exakt, entydig text i
protokollet. Det privata id:t följer inte med. Ett skadat
anteckningsdokument blockerar skrivning till just den filen.

## Live-text under inspelning

En förhandsvisning av transkriptet medan mötet pågår. Det riktiga transkriptet görs
som förut från segmentfilerna när inspelningen stoppas — live-texten sparas aldrig och
får aldrig störa inspelningen.

- **Fönster** (`MeetingRecorder`): en andra `MediaRecorder` på samma mixade ström
  startas om för varje fönster, så varje fönster blir en egen komplett webm-fil.
  Fönstret klipps vid en paus (≥ 400 ms under en låg nivå) någonstans mellan 10 och
  25 s, annars vid 25 s. Nästa fönster startas innan det förra stoppas. Tiden räknas
  bara när inspelningen inte är pausad, som nivåkurvan. Fönster utan ljud över en
  tröskel skickas inte (sparar anrop och hindrar Whisper från att hitta på ord).
- **Kö** (`LiveQueue`, ren och enhetstestad): högst ett anrop i taget och ett som väntar;
  ett nytt fönster ersätter det väntande så att texten följer mötet i stället för att
  halka efter. Det som hoppas över visas som en lucka. Efter tre fel i rad vilar
  live-texten en minut.
- **Main** (`recording:transcribe-live`): kontrollerar inställningen igen — det är main
  som avgör om ljud lämnar datorn under mötet — skickar fönstret till samma
  `/audio/transcriptions` som pipelinen (60 s timeout) och kör ordlistan på texten.
- **Inställning** (`transcription.live`): `null` tills användaren väljer. Standard är på
  för den inbyggda modellen och servrar på loopback, av för allt annat
  (`src/shared/live.ts`).

## Export

Markdown, Word och kopiering utgår från samma godkända förhandsvisning
med aktuella actionpunkter och eventuell upplysning om dagordningen.
Word skapas med `docx`. Kopiering använder Electrons klippbord.

## Bygg & distribution

- `npm run dev` — electron-vite dev med HMR.
- `npm run build:win` bygger en osignerad NSIS-förhandsversion i `dist/`.
- [Signering för Windows](signering.md) beskriver GitHub Actions, verifieringen av
  installerare och installerad app, samt hur uppdateraren kontrollerar utgivaren.

## Kodstandard

- Svenska i UI-strängar, engelska i kod/kommentarer/commits.
- Commits som `Lucas Skog <lucasskog@gmail.com>`, inga Co-Authored-By-trailers,
  inga AI-omnämnanden i commit-meddelanden.
- UI-strängar centraliserade i `src/renderer/src/strings.ts` (förbereder engelska).
