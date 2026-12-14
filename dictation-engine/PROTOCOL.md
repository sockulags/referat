# Motorläget: `viska --engine`

Dikteringsmotorn kan köras utan fönster och trayikon, styrd av en annan app
(Referat) över stdin och stdout. Varje rad i båda riktningarna är ett
JSON-objekt i UTF-8. stdout används bara för protokollet. Loggen skrivs till
`%APPDATA%\viska\engine.log` och stderr.

```bash
viska --engine
```

Motorn startar med standardinställningarna. Den laddar ingen modell och tar
ingen tangent förrän värden skickat `configure`. Viskas egen
`config.json` läses inte, och historiken sparas inte på disk; det gör värden.

## Kommandon (värden → motorn)

Varje kommando kan ha ett `id`. Svaret har samma `id`.

| Kommando | Fält | Svar (`ok`) |
| --- | --- | --- |
| `configure` | `config`: inställningar med nycklarna i `src/viska/config.py`, t.ex. `hotkey_mode` (`auto`, `hold` eller `toggle`) | `ignored`: okända nycklar, om några |
| `set_language` | `language`: `sv` eller `en` | |
| `start` | | `started`: om en inspelning startade |
| `stop` | | `stopped`: om något stoppades (utskriften fortsätter med händelser) |
| `cancel` | | `cancelled`: inspelning eller polering avbröts, inget skrivs in |
| `insert_raw` | | `inserted`: under en polering, skriv in råtexten nu |
| `history` | | `items`: senaste dikteringarna, nyast först; `last` |
| `list_mics` | | `mics`: `[{name, bluetooth, default}]`, där `name` kan sparas som `input_device` |
| `current_mic` | | `name`, `bluetooth`, `avoided`, `in_call`: mikrofonen motorn skulle välja just nu |
| `polished` | `request`, `text` | `accepted`: svar på en `polish_request` med den omskrivna texten |
| `polish_failed` | `request`, `message` | `accepted`: svar på en `polish_request` som inte gick; råtexten skrivs in |
| `serve_transcription` | `port` (valfri) | `port`, `url`: en OpenAI-kompatibel `/v1/audio/transcriptions` på 127.0.0.1 som använder motorns modell |
| `meeting_start` | `meeting`: värdens id för mötet, `language` (valfri): `sv` eller `en`, annars motorns språk | `started`. Se [Livetranskribering av ett möte](#livetranskribering-av-ett-möte). |
| `meeting_audio` | `pcm`: 16 kHz mono 16-bitars PCM (little endian) i base64 | Inget svar; bara `error` om något är fel |
| `meeting_stop` | `meeting` (valfri): bara det angivna mötet kan stoppas. `discard` (valfri): `true` vid avbruten inspelning, då kastas svansen och svaret saknar längd | `stopped`, `duration_s`: kommer när svansen är utskriven och låst. `stopped: false` direkt om inget möte pågick. |
| `quit` | | motorn avslutar efter svaret |

Den första `configure` tar dikteringstangenten och laddar modellen. Senare
`configure` gör bara det som krävs: ny tangent binds om, ny modell laddas om,
mikrofonläget byts direkt.

Fel: `{"event": "error", "cmd": ..., "id": ..., "message": ...}`. En trasig
rad ger ett fel med `cmd: null`, och motorn fortsätter.

## Händelser (motorn → värden)

| Händelse | Fält | Betyder |
| --- | --- | --- |
| `hello` | `version`, `protocol` | Motorn har startat. Protokollversion 1. |
| `bye` | | Motorn avslutar. |
| `status` | `text` | Kort tillståndsrad. |
| `model_loading` | `language` | En modell laddas (första gången laddas den ner). |
| `model_ready` | `device` | `cuda` eller `cpu`. |
| `model_failed` | | Modellen kunde inte laddas. |
| `hotkey_failed` | `hotkey`, `message` | Tangenten var upptagen. `start`/`stop` fungerar ändå. |
| `mic` | `name`, `bluetooth`, `avoided`, `in_call`, `description` | Mikrofonen som används har bytts. `avoided` är headsetet som Windows hade som standard men som inte används. |
| `not_ready` | | Tangenten trycktes innan modellen var laddad. |
| `busy` | | Förra dikteringen skrivs fortfarande ut. |
| `mic_failed` | | Mikrofonen gick inte att öppna. |
| `recording` | `active` | Inspelningen började eller slutade. |
| `connecting` | | Headsetets mikrofon ansluter. Vänta med startsignalen. |
| `listening` | | Inspelningen tar emot ljud. |
| `level` | `value` | Ljudnivå (RMS), ungefär 20 gånger per sekund medan inspelningen pågår. |
| `partial` | `text` | Ofärdig livetext, bara för förhandsvisning. |
| `transcribing` | | Tangenten är släppt och ljudet skrivs ut. |
| `history` | `last`, `app` | En diktering är klar och finns i historiken. `app` är programmets namn ("Microsoft Outlook"), eller `null` om det inte gick att läsa. |
| `nothing_heard` | | Det fanns ljud men inget tal. |
| `idle` | | Klart; inget mer att visa. |
| `failed` | | Utskriften misslyckades. |
| `polish_request` | `request`, `text`, `style`, `language`, `timeout_s` | Med `flow: true`: skriv om `text` och svara med `polished` eller `polish_failed` och samma `request`. |
| `polishing` | | Flow-polering pågår. Värden kan visa "infoga råtext" (`insert_raw`) och "avbryt" (`cancel`). |
| `inserting` | | Poleringen är avgjord och texten skrivs in. |
| `flow_done` | `message` | Vad som hamnade i dokumentet efter flow-läget. |
| `notice` | `message` | Kort upplysning, till exempel "Avbruten". |
| `meeting_segment` | `meeting`, `start`, `end`, `text` | En låst mening. Tiderna är sekunder från mötets början (det första ljudet i `meeting_audio`). Låst text ändras aldrig, och segmenten kommer i ordning. |
| `meeting_partial` | `meeting`, `text`, `behind_s` | Den ännu inte låsta svansen, bara för förhandsvisning (`""` när den är tom). `behind_s` är inmatat ljud som inte är låst än. |
| `meeting_failed` | `meeting`, `message` | Modellen kunde inte laddas. Mötet skrivs inte ut; `meeting_stop` avslutar det. |

Händelserna kan komma från olika trådar men skrivs alltid som hela rader.

## Mötesljud med samma modell

`serve_transcription` startar en lokal server som tar emot ljudfiler precis som
Referats egen transkriberingsserver (`multipart/form-data` med `file`, `language` och
`response_format`, svar som `verbose_json` med `segments`). Den använder motorns varma
modell, så ett möte på en dator med grafikkort skrivs ut med samma large-modell som
dikteringen.

Ljudet skrivs ut i bitar på ungefär 30 sekunder, med snittet i den tystaste stunden nära
gränsen. Modellen tas med låg prioritet för varje bit, så en diktering som väntar går
före och väntar som mest på biten som redan pågår.

## Livetranskribering av ett möte

Värden spelar in mötet själv (mikrofon och systemljud, mixat) och matar motorn
med ljudet. Motorns egen mikrofon används inte, och dikteringen fungerar som
vanligt under tiden.

```
→ {"cmd": "meeting_start", "id": 7, "meeting": "m-42", "language": "sv"}
← {"event": "ok", "cmd": "meeting_start", "id": 7, "started": true}
→ {"cmd": "meeting_audio", "pcm": "AAD//wEA..."}          (fyra gånger i sekunden)
← {"event": "meeting_partial", "meeting": "m-42", "text": "Okej, då kör vi", "behind_s": 1.0}
← {"event": "meeting_segment", "meeting": "m-42", "start": 0.0, "end": 2.38, "text": "Okej, då kör vi igång med veckans driftmöte."}
→ {"cmd": "meeting_stop", "id": 8, "meeting": "m-42"}
← {"event": "meeting_segment", "meeting": "m-42", "start": 3601.2, "end": 3603.9, "text": "Tack för i dag."}
← {"event": "meeting_partial", "meeting": "m-42", "text": "", "behind_s": 0.0}
← {"event": "ok", "cmd": "meeting_stop", "id": 8, "stopped": true, "duration_s": 3605.1}
```

Ett möte i taget. Motorn skriver om ljudet efter det som redan låsts ungefär en
gång i sekunden, som mest 20 sekunder åt gången, med tider per ord. En mening
låses när ljudet efter den är tyst: 0,2 sekunder efter ett meningsslut, annars
0,45. Snittet läggs i pausen, så ett ord delas aldrig. Pratar någon längre än
fönstret utan paus låses det som slutar minst två sekunder före fönstrets slut.

Modellen tas med låg prioritet. En diktering som väntar går före och väntar som
mest på mötespasset som redan pågår. Mötesljudet buffras under tiden, och texten
kommer ikapp efteråt; inget ljud hoppas över. Det gäller hur länge det än dröjer:
blir mötet mer än 30 sekunder efter går dikteringen ändå före, och mötet tar igen
det i fönster om 20 sekunder. `behind_s` visar hur långt efter det ligger.

Vid `meeting_stop` skrivs resten av ljudet ut och låses, som `meeting_segment`,
innan svaret kommer. Under tiden tar motorn emot andra kommandon.

Om orden och texten går att matcha innehåller `meeting_segment` även
`word_times`, ett par [start, slut] i sekunder per ord i den låsta texten.
Tiderna utgår från inspelningens början. Vid transkribering från fil har
segmenten samma fält med tider från filens början. Värden kan då skilja på
talare även om ett svar hamnar i samma stycke som frågan. Saknas ordtider
används hela styckets tid.

### Transporten

Ljudet går som base64 i JSON-rader på stdin, inte över en egen socket. Mätt för
en timme ljud i rader om 100 ms: 36 000 rader om 4,3 kB (155 MB), 0,45 s CPU för
att koda och 0,55 s för att avkoda i Python, och 0,06 s för att koda i Node.
Kostnaden är försumbar mot transkriberingen, och en socket skulle kräva en port,
en anslutning och felhantering till ingen nytta.

Appen skickar 250 ms åt gången, med ett kortare sista paket vid stopp.
Värden jämför antalet skickade ljudprov med motorns `duration_s` innan den
använder texten. Vid fel används de sparade ljudfilerna.

På en RTX 5060 Ti med KB-Whisper large gav 90 sekunder upprepat svenskt tal
i realtid och fem samtidiga dikteringar en median på 2,0 sekunder från
meningsslut till låsning (95:e percentilen 5,8 sekunder). Som mest väntade
10,5 sekunder ljud. Provet matade en sekund i taget i fyra paket, så
tidsupplösningen är en sekund. Dikteringarna anropade den delade modellen
direkt utan tangent eller mikrofon.

I ett separat belastningsprov matades en timmes ljud i fyrdubbel hastighet.
Kodning, JSON och inmatning i Python tog 0,30 CPU-sekunder på matartråden.
Kön växte till 102 sekunder. Efter ändringen som bearbetar fulla fönster
utan väntetid var den största kön 52 sekunder för tio minuters ljud i samma
hastighet med tio dikteringar. Båda proven tömde kön vid stopp.

## Polering

Med `flow: true` i `configure` skrivs varje diktering om innan den skrivs in, och
omskrivningen görs av värden. Med `flow_key` (`ctrl` eller `shift`) avgör knappen
det för varje diktering: den läses när dikteringen startar, och med
`flow_key_means: "polish"` skrivs dikteringen om bara när knappen hålls, med
`"raw"` utom när den hålls. Motorn skickar `polishing` och `polish_request` och
väntar så länge som `timeout_s` i förfrågan säger: tio sekunder plus 0,15 per ord,
som mest 90. Svarar värden inte i tid, eller med `polish_failed`, skrivs
råtexten in. Ett svar som kommer efter det ger `accepted: false` och används inte.
Under väntan avbryter `cancel` dikteringen helt och `insert_raw` skriver in råtexten
direkt.

## Exempel

```
→ {"cmd": "configure", "id": 1, "config": {"hotkey": "f9", "language": "sv"}}
← {"event": "status", "text": "laddar svensk modell…"}
← {"event": "model_loading", "language": "svensk"}
← {"event": "ok", "cmd": "configure", "id": 1}
← {"event": "model_ready", "device": "cuda"}
   (användaren håller F9 och pratar)
← {"event": "mic", "name": "Mikrofonmatris (Realtek(R) Audio)", "bluetooth": false, ...}
← {"event": "recording", "active": true}
← {"event": "listening"}
← {"event": "level", "value": 0.0213}
← {"event": "recording", "active": false}
← {"event": "transcribing"}
← {"event": "history", "last": "Vi ses på torsdag.", "app": "Microsoft Outlook"}
← {"event": "idle"}
```
