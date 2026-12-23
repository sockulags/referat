---
intent: 2026-12-agent-summaries
rev: 2
built_on: intent@1
status: accepted
---

# En inspelning har ett färdigt och passande referat direkt när den slutar, och går att fråga om

## Summary

I dag får man vänta när en inspelning stoppas: allt ljud skrivs ut på nytt, och sedan skrivs en
sammanfattning efter en mall som valdes innan man visste vad inspelningen skulle bli. Att använda
Codex för sammanfattningen går sönder när Codex uppdateras.

Efter den här ändringen skrivs texten ut ordentligt redan medan man spelar in, med samma teknik som
dikteringen. När man stoppar är texten klar, felhörda ord rättas, och en AI avgör om det var ett
möte, en intervju, en föreläsning eller något annat och sammanfattar därefter. Man väljer Codex
eller Claude med ett klick i inställningarna. Efteråt kan man ställa frågor om inspelningen i en
egen flik och be om fler format, som protokoll eller uppföljningsmejl.

Det här ändrar inte talaridentifieringen, ger inte AI:n tillgång till filer eller webben, och följer
inte upp uppgifter mellan möten.

## Behavior

Agent för sammanfattning

- Givet att Codex är installerat och inloggat, när användaren väljer Codex under Sammanfattning och
  trycker Testa anslutning, så visas Codex version, kontot och "Fungerar", och nästa sammanfattning
  går genom `codex app-server`.
- Givet att den installerade Codex har en annan version än den referat byggdes mot men samma
  protokollfält som referat använder, när anslutningen testas, så fungerar den och visar en notis om
  versionen.
- Givet att den installerade Codex saknar ett protokollfält referat använder, när anslutningen
  testas, så visas "Codex behöver uppdateras" och knappen Uppdatera Codex. Ett klick kör
  `npm install -g @openai/codex@<version>` när Codex installerades med npm; annars visas kommandot
  att köra själv.
- Givet att Codex inte hittas, när användaren väljer Codex, så visas var referat letade och en länk
  till installationen. Inget möte fastnar: en sammanfattning som inte kan göras får mötesfelet
  "Codex hittades inte" och kan köras om när Codex finns.
- Givet att användaren väljer Claude och är inloggad i Claude Code på datorn, när anslutningen
  testas, så visas Claude-versionen från SDK:n och kontot. Ingen installerad `claude` behövs.
- Givet att användaren väljer Claude och inte är inloggad, när anslutningen testas, så visas "Logga
  in i Claude Code" och hur man loggar in. Hur inloggningen går till när ingen `claude` är
  installerad, bara SDK:ns eget program, kontrolleras i leveransen.
- Givet en sammanfattning genom Codex eller Claude, när agenten svarar, så har den inte kunnat läsa
  filer, köra kommandon eller söka på webben: den har bara fått texten i prompten.
- Givet att användaren hade valt Codex före den här versionen, när appen startar första gången
  efter uppdateringen, så används Codex via app-server med samma modellval, utan att något behöver
  ställas in igen.
- Givet att användaren använder en lokal modell eller en API-nyckel, så fungerar sammanfattning,
  rättning och frågor som i dag, varje anrop som en fristående förfrågan.

Livetranskribering

- Givet att transkriberingen är den inbyggda (dikteringsmotorn), när en inspelning pågår, så visas
  låst text i normal stil och den ännu inte låsta svansen nedtonad. Låst text ändras aldrig.
- Givet en pågående inspelning, när motorn låser ett stycke, så sparas det med tidsstämplar i
  mötesmappen inom en sekund, så att en krasch inte tappar det som redan är utskrivet.
- Givet att inspelningen stoppas, när motorn har skrivit ut den sista biten, så skrivs
  `transcript.json` från de låsta styckena utan att ljudfilerna transkriberas om, och pipelinen går
  vidare till talaridentifiering (om den är på), rättning och sammanfattning.
- Givet att motorn slutade svara under mötet, när inspelningen stoppas, så transkriberas hela
  ljudet från filerna som i dag, och mötet får inget fel för det.
- Givet en annan transkribering än den inbyggda, så fungerar livetexten och efterkörningen precis
  som i dag.
- Givet ett färdigt möte, när användaren väljer Transkribera om, så transkriberas hela ljudet från
  filerna, rättningen körs igen och alla sammanfattningar görs om.
- Givet att användaren dikterar medan ett möte spelas in, så får dikteringen fortsatt sin text, och
  mötets livetext kommer ikapp efteråt utan att ljud tappas.

Rättning av transkriptet

- Givet ett transkript där "kuber netes" sades om Kubernetes, när rättningen körs, så står
  "Kubernetes" i texten, och det ursprungliga ordet finns kvar i `originalText` för segmentet.
- Givet ett transkript med utfyllnadsord och omtag, när rättningen körs, så står de kvar: rättningen
  ändrar bara ord som hörts fel och sätter skiljetecken.
- Givet ett transkript med N segment, när rättningen körs, så har resultatet N segment med samma
  tider. Ett svar som inte stämmer i antal kastas och transkriptet behålls orättat, med en varning
  på mötet.
- Givet att användaren tar bort en ordlisteterm, så räknas ordlistans rättning om från
  `originalText` som i dag, och AI-rättningen ligger kvar.

Anpassad sammanfattning

- Givet en ny inspelning utan projekt och utan aktivt mallval, när den sammanfattas, så används
  mallen Automatisk.
- Givet en inspelning av en föreläsning, när Automatisk körs, så får sammanfattningen en rubrik som
  säger vad agenten tolkade den som ("Föreläsning") och en struktur för innehållet, inte
  protokollrubriker som Beslut och Öppna frågor.
- Givet ett projekt med standardmallen Protokoll, när en inspelning i projektet sammanfattas, så
  används Protokoll.
- Givet ett äldre möte, så ändras inget med dess sammanfattningar.

Frågor om inspelningen

- Givet ett färdigt möte, när användaren öppnar fliken Fråga och skriver "Vad sa Anna om budgeten?",
  så svarar agenten utifrån transkriptet och anger ungefär var i inspelningen det sades.
- Givet en fråga om något som inte togs upp, så svarar agenten att det inte nämndes.
- Givet tidigare frågor, när användaren öppnar mötet igen dagen efter, så finns frågor och svar kvar,
  och en följdfråga får de tidigare svaren som sammanhang.
- Givet ett svar, när användaren väljer Spara som sammanfattning, så blir svaret en ny sammanfattning
  med frågan som namn.
- Givet ett möte, när användaren väljer en mall under Fråga (till exempel Uppföljningsmejl), så görs
  en ny sammanfattning med den mallen, som Lägg till sammanfattning gör i dag.

## Interface

- Användare, Inställningar → Sammanfattning. Decided: valen visas som kort i ordningen Codex,
  Claude, Lokal modell, API-nyckel (OpenAI, Azure, Anthropic, egen). Codex- och Claude-korten visar
  status, version, konto, en modellväljare och Testa anslutning; Codex-kortet visar Uppdatera Codex
  när versionen inte räcker. Inget fält för API-nyckel på dessa kort. Reason: de flesta har en
  prenumeration, och nyckelfälten var det som krånglade. Rejected: en rullgardinsmeny som i dag,
  eftersom status och uppdatering inte får plats i den. Sketch: ingen; visas i agent-video.
- Användare, Onboarding → steget för sammanfattning. Decided: samma kort, och ett kort för en
  Codex eller Claude som redan hittats på datorn är förvalt. Sketch: ingen; visas i agent-video.
- Användare, Inspelning → livetext. Decided: låst text i normal färg, osäker svans nedtonad i
  samma stycke, automatisk rullning som i dag. Statuschippet behåller sina lägen. Sketch: ingen;
  visas i agent-video.
- Användare, Mötesvyn → flikarna. Decided: tre flikar, Sammanfattning, Transkript och Fråga.
  Sammanfattningar från Automatisk visar "Tolkad som: <typ>" under rubriken. Sketch: ingen; visas i
  agent-video.
- Användare, Mötesvyn → Fråga. Decided: fråga och svar som en lista, äldst överst, ett textfält
  nederst, och en rad med mallarna ovanför fältet. Varje svar har Kopiera och Spara som
  sammanfattning. Under tiden agenten svarar visas svaret när det strömmar in. Rejected: panel under
  sammanfattningen och sidopanel (ägarens val). Sketch: ingen; visas i agent-video.
- Användare, Mötesvyn → Transkript. Decided: Transkribera om i flikens meny, med en bekräftelse
  som säger att sammanfattningarna görs om. Ord som AI-rättningen ändrat visar det ursprungliga
  ordet när man håller pekaren över dem, som ordlistans rättningar. Sketch: ingen; visas i
  agent-video.
- Användare, mötesfel och varningar. Decided: "Codex hittades inte", "Codex behöver uppdateras",
  "Logga in i Claude Code" och "Rättningen hoppades över" använder den befintliga fel- och
  varningsrutan med rå detalj bakom Visa detaljer.

## Boundaries and non-goals

- Oförändrat: talardiariseringen och dess server, `transcription-server`, lagringsformatet för
  befintliga filer i mötesmappen, mötesmappar från tidigare versioner, utdraget av actionpunkter,
  projektöversikten (den får bara den nya agenten som backend).
- Nya filer i mötesmappen: `live-transcript.jsonl` (låsta stycken under inspelning) och
  `questions.json` (frågor och svar).
- Agenten får aldrig verktyg, filer, skal, webb, plugins, MCP-servrar eller användarens egen
  Codex- eller Claude-konfiguration. Varje körning sker i en tom tillfällig mapp. Undantag:
  Codex läser användarens globala instruktionsfil `$CODEX_HOME/AGENTS.md`, eftersom ingen
  inställning i app-servern stänger av den utan att också ta bort inloggningen. Den är text, inte
  en förmåga; allt i `config.toml` som kan göra något (`notify`, MCP-servrar, verktyg, webb,
  historik) stängs av för tråden.
- Inga nycklar för Codex eller Claude lagras av referat; inloggningen är verktygets egen.
- Frågor över flera möten, uppföljning av uppgifter och ändrad talaridentifiering ingår inte.
- `codex exec`-vägen tas bort när app-server-vägen finns; den behålls inte som reserv.

## Decisions

- Agentkopplingen följer wow: Codex via `codex app-server` (JSON-RPC över stdio) med protokollkoll
  mot det installerade programmets schema, Claude via `@anthropic-ai/claude-agent-sdk` med exakt
  låst version. Reason: SDK:n har med sig sitt eget Claude-program för Windows, och app-servern har
  ett versionerat protokoll som går att kontrollera, medan `codex exec` styrs av flaggor som ändras
  mellan versioner. Rejected: att importera wows paket som beroende, eftersom wow inte publicerar
  dem och referat bara behöver text in och text ut; koden kopieras och skärs ner.
- Claude Code-programmet som SDK:n kör (335 MB) packas inte med i installationen. referat laddar
  ner det första gången Claude väljs, från npm, och kontrollerar det mot lockfilens
  integritetshash. Rejected: att packa med det, eftersom installationen och varje uppdatering
  då blir ungefär dubbelt så stora även för den som aldrig använder Claude; och att köra en
  installerad `claude`, eftersom sammanfattningen då åter beror på användarens version.
- Codex kräver fortfarande ett installerat `codex`. Referat letar efter det som i dag
  (`codexInstallCandidates`) och erbjuder uppdatering via npm bara när det installerats med npm.
  Rejected: att paketera Codex i installationen, eftersom inloggning och uppdateringar då skulle
  skilja sig från användarens egen Codex.
- HTTP-backends finns kvar för lokala modeller och API-nycklar. Frågor med dem skickar transkript
  och tidigare frågor i varje anrop. Reason: alla ska kunna använda referat utan prenumeration.
- Med Codex och Claude får ett möte en agentsession som hålls öppen medan fliken Fråga används;
  efter omstart byggs den upp igen från `questions.json`. Reason: följdfrågor blir snabbare och
  billigare när transkriptet redan finns i sessionen.
- Rättningen körs efter stopp, i ett pass före sammanfattningen, med samma backend som
  sammanfattningen och samma ordlista och projekttext. Reason: ingen ny trafik till molnet under
  mötet, transkriptet skickas redan till samma backend för sammanfattningen, och ett pass tar
  sekunder. Rejected: rättning av låsta stycken under mötet, eftersom det skickar text medan mötet
  pågår och sparar bara några sekunder.
- Rättningen lagras som ordlistans: providerns text ligger kvar i `originalText`, och ordlistan
  appliceras ovanpå den rättade texten.
- Mallen Automatisk är en vanlig inbyggd mall. Prompten låter agenten välja typ bland möte med
  beslut, avstämning, intervju, föreläsning eller genomgång, samtal mellan två, egen anteckning,
  idémöte och annat, och skriva första raden `Typ: <typ>`, som referat tar bort ur texten och sparar
  på sammanfattningen. Den fungerar med alla backends. `DEFAULT_TEMPLATE_ID` blir `automatisk`; den
  som redan valt en mall senast behåller sitt val.
- Livetranskribering för möten körs i dikteringsmotorn med `LiveWorker`, matad med referats
  mixade ljud (mikrofon och systemljud) som 16 kHz mono PCM, inte med motorns egen mikrofon.
  Motorns protokoll får kommandon för att starta, mata och stoppa ett mötes livetranskribering och
  händelser för låsta och preliminära stycken. Hur ljudet transporteras (rader i stdio eller en
  lokal socket) avgörs i leveransen efter en mätning. Reason: mixningen finns redan i renderer, och
  motorn har redan modellen laddad för den inbyggda transkriberingen.
- Livetranskribering med den nya tekniken gäller bara den inbyggda transkriberingen. Reason: andra
  servrar tar emot hela filer, inte en ström.

## Ground truth

- `npm run typecheck`, `npm run lint`, `npm test` och `npm run test:e2e` (mot
  `scripts/mock-ai-server.mjs`, utökad med en låtsas-app-server och en låtsas-SDK) går igenom.
- `uv run pytest` i `dictation-engine` går igenom, med nya tester för motorns mötesläge: inmatat
  ljud ger låsta stycken med tider, stopp skriver ut svansen, och dikteringen samtidigt tappar inget.
- Enhetstester för: app-server-klienten mot inspelade protokollutbyten, versionskollen,
  migreringen från `codex`-valet, rättningens kontroll av antal segment, `Typ:`-raden, `questions.json`
  och att `transcript.json` byggs från de låsta styckena.
- Manuell kontroll på Windows med riktig Codex och riktig Claude-inloggning: ett tio minuters möte
  spelas in, sammanfattningen är klar inom 30 sekunder efter stopp, och en följdfråga besvaras.
- En video per synlig del inspelad med agent-video (rösten `chatterbox` med
  `C:/Users/lucas/Code/video/out/min-rost-2.webm`), som visar inställningarna, livetexten,
  mötesvyn med Automatisk och fliken Fråga. Ägaren godkänner gränssnittet genom videorna.

## Open risks

- agent-video spelar in webbappar. Referat är en Electron-app; om renderern inte går att spela in
  via electron-vite-servern med låtsasdata behövs ett annat sätt. Avgörs med en provinspelning av
  inställningsvyn innan den första gränssnittsdelen byggs.
- Ljudströmmen till motorn: 16 kHz mono PCM är cirka 32 kB/s, i base64 över stdio cirka 43 kB/s.
  Avgörs med en mätning av fördröjning och processorlast under ett 60 minuters prov.
- GPU-belastning när dikteringen och mötet transkriberas samtidigt. Avgörs med samma prov plus
  diktering under mötet; faller mötets text efter mer än 30 sekunder behöver dikteringen gå före och
  mötet köa.
- Claude Agent SDK:s program för Windows ökar installationens storlek. Avgörs genom att bygga
  `build:unpack` och jämföra storleken; programmet måste också packas upp ur asar.
- Hur länge en Codex app-server-session får vara öppen innan den behöver startas om. Wow startar om
  vid timeout; samma hantering kopieras.

## Decision log

rev 2 (2026-12-05): under leveransen av U1 bestämde ägaren att Claude-programmet laddas ner vid
behov i stället för att packas med (det är 335 MB mot en installation på 118 MB), och att Codex
får läsa den globala `AGENTS.md` eftersom app-servern inte kan stänga av den utan en egen
`CODEX_HOME`, som skulle riskera användarens Codex-inloggning.
