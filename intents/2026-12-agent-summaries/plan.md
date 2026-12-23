---
intent: 2026-12-agent-summaries
rev: 2
built_on: spec@2
status: accepted
source: files
---

# Plan: En inspelning har ett färdigt och passande referat direkt när den slutar, och går att fråga om

## Units

- [U1] Codex via app-server och Claude via Agent SDK som backends för sammanfattning
- [U2] Mallen Automatisk som ny standard
- [U3] AI-rättning av transkriptet före sammanfattningen
- [U4] Fliken Fråga i mötesvyn — depends on U1
- [U5] Dikteringsmotorns mötesläge för livetranskribering
- [U6] Livetranskriptet blir mötets transkript, och Transkribera om — depends on U5

## Epic contract

Epic outcome: ett tio minuters möte inspelat med den inbyggda transkriberingen och Codex eller
Claude har en anpassad, rättad sammanfattning inom 30 sekunder efter stopp, och en följdfråga
besvaras i fliken Fråga.
Acceptance: spec.md, avsnittet Behavior.
Children or delivery units: U1 till U6. U2 och U3 är egna enheter eftersom de fungerar med alla
backends och går att bedöma var för sig; U5 är en egen enhet eftersom den levereras i
dikteringsmotorn med egna tester och eget protokoll; U6 är bytet i referat som använder den.
Aggregate verification: den manuella kontrollen i spec.md, Ground truth, på Windows med riktig
Codex och riktig Claude-inloggning, plus en samlad agent-video över hela flödet.
Final verification owner: Lucas.

### U1 Codex via app-server och Claude via Agent SDK som backends för sammanfattning

Outcome: Under Inställningar → Sammanfattning väljer användaren Codex eller Claude som kort, ser
status, version och konto, testar anslutningen och får sina sammanfattningar, actionpunkter och
projektöversikter genom vald agent. `codex exec` används inte längre.

Boundaries: Inga verktyg, filer, skal, webb, plugins, MCP eller användarens egen agentkonfiguration
för agenten. Ingen frågeflik (U4). Prompterna och mallarna ändras inte (U2, U3). HTTP-backends
fungerar som i dag.

Change surface: `src/main/providers/codex.ts` ersätts av en app-server-klient; en ny Claude-klient
i `src/main/providers/`; `summarize()` i `providers/summary.ts` väljer klient efter backend.
`SummaryBackend` och `SummaryPreset` i `src/shared/types.ts`, migreringen i `src/main/settings.ts`.
Sammanfattningsdelen av `views/Settings.tsx`, `views/Onboarding.tsx`, `components/ConnectionTest.tsx`.
Förebild: `../wow/packages/provider-codex` (connection, process, compat, install) och
`../wow/packages/provider-claude` (sdk, adapter). Packning: `electron-builder.yml` utesluter
SDK:ns program, som laddas ner vid behov (spec rev 2).

Acceptance:

- Givet installerad och inloggad Codex, när Testa anslutning körs, så visas version, konto och
  Fungerar, och en sammanfattning går genom `codex app-server` (spec: Agent, exempel 1).
- Givet en Codex vars schema har alla fält referat använder men annan version, så fungerar den med
  en notis; saknas ett fält visas "Codex behöver uppdateras" och Uppdatera Codex, som kör npm bara
  vid npm-installation och annars visar kommandot (spec: Agent, exempel 2 och 3).
- Givet att Codex inte hittas, så listar felet var referat letade, och mötet kan köras om senare
  (spec: Agent, exempel 4).
- Givet Claude med inloggning, så visar testet SDK:ns Claude-version och konto utan installerad
  `claude`; utan inloggning visas "Logga in i Claude Code" (spec: Agent, exempel 5 och 6).
- Givet en körning med någon av agenterna, så startade den i en tom tillfällig mapp utan verktyg
  och utan användarens konfiguration, med undantaget för Codex globala `AGENTS.md` i spec,
  Boundaries (spec: Agent, exempel 7).
- Givet sparade inställningar med `backend: 'codex-cli'`, när appen startar, så är valet Codex via
  app-server med samma modell (spec: Agent, exempel 8).
- Klienterna har ett sessionsgränssnitt: öppna en session med en systemprompt, skicka en tur, få
  text strömmad, skicka nästa tur i samma session, stäng. `summarize()` använder en tur.

Ground truth: `npm run typecheck`, `npm run lint`, `npm test` med tester för app-server-klienten mot
inspelade JSON-RPC-utbyten, schemajämförelsen, migreringen och Claude-klienten mot en låtsas-`query`.
`npm run test:e2e` med låtsas-app-server. `npm run build:unpack` lyckas och storleken före och efter
noteras i pull requesten. En agent-video av Sammanfattning i inställningarna och onboarding.

Dependencies: none.

Evidence and settled decisions:

- Kopiera och skär ner wows kod, importera den inte (spec: Decisions, första punkten).
- `codex exec`-vägen tas bort, ingen reserv (spec: Boundaries).
- Rösten i agent-video: `provider: chatterbox`, `voice: C:/Users/lucas/Code/video/out/min-rost-2.webm`.

Delivery target: pull request mot `main`.

Open risks:

- agent-video spelar in webbsidor; prova först att spela in renderern via `npm run dev` med
  låtsasdata. Fungerar det inte, stoppa och rapportera innan gränssnittet byggs vidare.
- Inloggning för Claude när bara SDK:ns program finns: kontrollera hur SDK:n rapporterar saknad
  inloggning och vad användaren ska göra, och skriv det i felet.
- SDK:n i asar: kontrollera att den laddas ur den packade appen.

### U2 Mallen Automatisk som ny standard

Outcome: Nya inspelningar sammanfattas med mallen Automatisk, där modellen väljer typ av inspelning
och struktur, och mötesvyn visar "Tolkad som: <typ>" under sammanfattningens rubrik.

Boundaries: Gamla mötens sammanfattningar ändras inte. Ingen ändring av backends (U1) eller
transkriptet (U3). Projektets standardmall och ett aktivt val vinner som i dag.

Change surface: `src/main/summaryTemplates.ts` (ny inbyggd mall, `DEFAULT_TEMPLATE_ID`),
`src/shared/projects.ts` (`resolveStartTemplateId`), sparandet av sammanfattningar i
`src/main/storage.ts` och `pipeline.ts` (`generateSummaryText`) för att ta bort och spara
`Typ:`-raden, `SummaryTemplate`/sammanfattningstyper i `src/shared/types.ts`, `ProtocolTab` i
`views/Meeting.tsx`.

Acceptance:

- Givet en ny inspelning utan projekt och utan aktivt mallval, så används Automatisk (spec:
  Anpassad, exempel 1).
- Givet ett svar som börjar med `Typ: Föreläsning`, så sparas typen på sammanfattningen, raden
  syns inte i texten, och mötesvyn visar "Tolkad som: Föreläsning" (spec: Anpassad, exempel 2).
- Givet ett svar utan `Typ:`-rad, så sparas texten oförändrad och ingen typ visas.
- Givet ett projekt med standardmallen Protokoll, så används Protokoll (spec: Anpassad, exempel 3).
- Givet en användare vars senast använda mall är sparad, så behålls den.
- Givet ett äldre möte, så ändras inget (spec: Anpassad, exempel 4).

Ground truth: `npm test` med tester för `Typ:`-raden och mallvalet, `npm run typecheck`,
`npm run lint`. Ett prov med `scripts/mock-ai-server.mjs` och ett med en riktig modell på en
föreläsning och ett möte, där sammanfattningarna har olika struktur. En agent-video av mötesvyn.

Dependencies: none.

Evidence and settled decisions:

- Typerna och `Typ:`-raden: spec, Decisions, punkten om Automatisk.

Delivery target: pull request mot `main`.

Open risks: none.

### U3 AI-rättning av transkriptet före sammanfattningen

Outcome: Efter transkribering (och diarisering) rättar sammanfattningens backend felhörda ord, namn
och termer och sätter skiljetecken, ordagrant i övrigt, innan sammanfattningen skrivs. Ord som
ändrats visar det ursprungliga ordet när man håller pekaren över dem.

Boundaries: Ingen tvätt av talspråk. Ingen rättning under inspelningen. Ordlistans funktion ändras
inte utöver var den hämtar sin text.

Change surface: ett nytt steg i `src/main/pipeline.ts` mellan diarisering och sammanfattning (och
i läget `summarize` bara om transkriptet saknar rättning), prompten bredvid mallarna i
`summaryTemplates.ts`, `Segment`/`Transcript` i `src/shared/types.ts`, `applyGlossary` i
`src/main/glossary.ts`, transkriptfliken i `views/Meeting.tsx`.

Acceptance:

- Givet "kuber netes" i ett segment och Kubernetes i ordlistan eller projekttexten, så står
  "Kubernetes" efter rättningen, och providerns text finns kvar (spec: Rättning, exempel 1).
- Givet utfyllnadsord och omtag, så står de kvar (spec: Rättning, exempel 2).
- Givet N segment, så har svaret N segment med samma tider; annars behålls transkriptet orättat
  och mötet får varningen "Rättningen hoppades över" (spec: Rättning, exempel 3).
- Givet en borttagen ordlisteterm, så räknas ordlistan om och AI-rättningen ligger kvar (spec:
  Rättning, exempel 4).
- Givet att rättningen misslyckas helt, så skrivs sammanfattningen ändå, med varning.

Ground truth: `npm test` med tester för antalskontrollen, lagringen och samspelet med ordlistan;
`npm run test:e2e` med mockservern; en agent-video av transkriptfliken med en rättad term.

Dependencies: none.

Evidence and settled decisions:

- Ordlistan räknar i dag om från `originalText` (providerns text). Rättningen måste sparas som ett
  eget lager som ordlistan utgår från, annars raderar nästa ordlisteändring rättningen.
- Rättningen skickas till samma backend som sammanfattningen och körs efter stopp (spec: Decisions).

Delivery target: pull request mot `main`.

Open risks:

- Långa möten får inte plats i ett anrop: rätta i bitar om några hundra segment och kontrollera
  antalet per bit.

### U4 Fliken Fråga i mötesvyn

Outcome: Mötesvyn har en tredje flik, Fråga, där användaren ställer frågor om inspelningen, får
strömmade svar med ungefärlig tid, sparar ett svar som sammanfattning och tar fram en mall som ny
sammanfattning. Frågorna finns kvar mellan omstarter.

Boundaries: Bara en inspelning åt gången; inga frågor över flera möten. Agenten får inga verktyg.

Change surface: ny flik i `views/Meeting.tsx` med komponenter enligt `docs/design.md`; IPC i
`src/main/ipc.ts`, `ipcHandlers.ts`, `src/preload/index.ts`; `<id>/questions.json` via
`src/main/storage.ts`; sessionsgränssnittet från U1; HTTP-vägen i `providers/summary.ts`;
`enqueue(meetingId, 'add-summary', …)` i `pipeline.ts` för mallarna.

Acceptance:

- Givet ett färdigt möte, när användaren frågar "Vad sa Anna om budgeten?", så svarar agenten
  utifrån transkriptet med ungefärlig tid (spec: Frågor, exempel 1).
- Givet en fråga om något som inte togs upp, så säger svaret det (spec: Frågor, exempel 2).
- Givet tidigare frågor, efter omstart, så visas de och en följdfråga får dem som sammanhang
  (spec: Frågor, exempel 3).
- Givet ett svar, när Spara som sammanfattning väljs, så blir det en sammanfattning med frågan som
  namn (spec: Frågor, exempel 4).
- Givet en mall vald under Fråga, så läggs en ny sammanfattning till (spec: Frågor, exempel 5).
- Givet en HTTP-backend, så fungerar frågor genom att transkript och historik skickas varje gång.

Ground truth: `npm test` med tester för `questions.json` och historikbygget; `npm run test:e2e`
med en fråga mot mockservern; en agent-video av fliken.

Dependencies: U1, för sessionsgränssnittet med strömmade svar.

Evidence and settled decisions:

- Layout: spec, Interface, Mötesvyn → Fråga.

Delivery target: pull request mot `main`.

Open risks:

- Codex-sessioner som stängs efter en tid: starta om och bygg upp från `questions.json`, som wow
  gör vid timeout.

### U5 Dikteringsmotorns mötesläge för livetranskribering

Outcome: Värden kan starta ett mötesläge i motorn, mata det med 16 kHz mono PCM, få händelser för
låsta stycken (med start- och sluttid i inspelningens tid) och preliminär svans, och stoppa det så
att svansen skrivs ut och låses. Dikteringen fungerar samtidigt.

Boundaries: Inga ändringar i referat utöver att protokolltyperna kan läggas till (U6 använder dem).
Motorns egen mikrofon används inte i mötesläget. Dikteringens beteende ändras inte.

Change surface: `dictation-engine/src/viska/stream.py` (`LiveWorker` med en ljudkälla som matas
utifrån i stället för `recorder`), `stdio.py` (nya kommandon och händelser), `engine.py`,
`PROTOCOL.md`, tester under `dictation-engine/tests/`.

Acceptance:

- Givet inmatat ljud med tal och pauser, så kommer låsta stycken med tider som stämmer mot ljudets
  position inom 0,5 sekunder, och låst text ändras aldrig (spec: Live, exempel 1 och 2).
- Givet stopp, så skrivs svansen ut och låses innan stoppet svarar (spec: Live, exempel 3).
- Givet en diktering under mötesläget, så får dikteringen sin text och mötet tappar inget ljud
  (spec: Live, exempel 7).
- Givet att motorn inte hinner med, så buffras ljudet och texten kommer ikapp; inget hoppas över.

Ground truth: `uv run pytest` i `dictation-engine` med de nya testerna. En mätning av ett 60
minuters prov med GPU: fördröjning till låst text, processorlast för transporten och eftersläpning
under en samtidig diktering, med siffrorna i pull requesten.

Dependencies: none.

Evidence and settled decisions:

- Transporten (rader i stdio med base64 eller en lokal socket) väljs efter mätningen (spec:
  Decisions). Siffrorna avgör, och valet skrivs i `PROTOCOL.md`.

Delivery target: pull request mot `main`.

Open risks:

- Om dikteringen och mötet tillsammans gör att mötet halkar mer än 30 sekunder efter: låt
  dikteringen gå före och mötet köa, och skriv det i protokollet.

### U6 Livetranskriptet blir mötets transkript, och Transkribera om

Outcome: Med den inbyggda transkriberingen visar inspelningsvyn låst text och nedtonad svans från
motorn, låsta stycken sparas löpande, och när inspelningen stoppas skrivs transkriptet från dem utan
efterkörning. Transkribera om i transkriptfliken kör hela ljudet igen.

Boundaries: Andra transkriberingar behåller dagens fönster och efterkörning. Diarisering, rättning
och sammanfattning körs som förut efter transkriptet.

Change surface: `src/renderer/src/audio/recorder.ts` (PCM ur mixen), `audio/live.ts`,
`views/Recording.tsx`; IPC till `src/main/dictationService.ts`; `<id>/live-transcript.jsonl` via
`storage.ts`; `pipeline.ts` (nytt läge för att hoppa över transkriberingen, reserv till filerna,
och Transkribera om); `views/Meeting.tsx`, transkriptfliken.

Acceptance:

- Givet inbyggd transkribering under inspelning, så visas låst text normal och svansen nedtonad
  (spec: Live, exempel 1).
- Givet ett låst stycke, så finns det i `live-transcript.jsonl` inom en sekund (spec: Live,
  exempel 2).
- Givet stopp, så skrivs `transcript.json` från de låsta styckena och pipelinen går vidare utan
  efterkörning (spec: Live, exempel 3).
- Givet att motorn slutade svara, så transkriberas filerna som i dag utan fel på mötet (spec:
  Live, exempel 4).
- Givet en annan transkribering, så är allt som i dag (spec: Live, exempel 5).
- Givet Transkribera om med bekräftelse, så transkriberas allt om och sammanfattningarna görs om
  (spec: Live, exempel 6).

Ground truth: `npm test` med tester för bygget av transkriptet från låsta stycken och reserven;
`npm run test:e2e`; manuellt ett tio minuters möte på Windows där tiden från stopp till färdigt
transkript mäts. En agent-video av inspelningsvyn och Transkribera om.

Dependencies: U5, för möteslägets kommandon och händelser.

Evidence and settled decisions:

- Låsta styckens tider ska vara i inspelningens tid, så att diariseringens matchning fungerar som
  för dagens transkript.

Delivery target: pull request mot `main`.

Open risks:

- PCM ur WebAudio i renderer: om ett AudioWorklet inte går att ladda under Electrons
  säkerhetsinställningar, rapportera innan en annan väg väljs.
