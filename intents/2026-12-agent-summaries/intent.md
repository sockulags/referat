---
id: 2026-12-agent-summaries
status: accepted
rev: 1
supersedes: null
---

# En inspelning har ett färdigt och passande referat direkt när den slutar, och går att fråga om

## Who and why

Den som spelar in möten, intervjuer, föreläsningar och egna anteckningar i referat väntar i dag på
två saker efter att inspelningen stoppats. Först transkriberas hela ljudet om från filerna, eftersom
texten under mötet bara är en förhandsvisning i fönster om 10 till 25 sekunder. Sedan skrivs en
sammanfattning efter den mall som valdes innan inspelningen, oavsett vad inspelningen blev. Det
ger ett protokoll med tomma rubriker för en föreläsning, och ett tunt resultat för en intervju.

Sammanfattningen via Codex går i dag genom `codex exec` med en lång lista flaggor. Det bryts när den
installerade CLI:n har en annan version än den referat skrevs mot, och felet syns först när ett
möte ska sammanfattas. Användaren har redan löst samma sak i wow, där Codex nås via
`codex app-server` och Claude via Claude Agent SDK.

Dikteringsmotorn som följer med referat transkriberar redan live med bra kvalitet: den låser text
när talaren gör en paus och skriver om bara den del som ännu inte är låst. Samma teknik används inte
för möten.

## Desired outcome

- Under inspelningen växer ett transkript som håller samma kvalitet som det slutliga, och när
  inspelningen stoppas finns transkriptet redan, så att sammanfattningen kan börja direkt.
- Användaren väljer Codex eller Claude som agent för sammanfattningen med ett enkelt val i
  inställningarna, utan att behöva veta vilken CLI-version som är installerad. Den som inte har
  en sådan prenumeration kan fortfarande använda en lokal modell eller en API-nyckel.
- Agenten avgör vad inspelningen är och skriver sammanfattningen i en form som passar just den.
- Efteråt kan användaren ställa frågor om inspelningen och be om fler format, till exempel
  de befintliga mallarna.

## Out of scope

- Uppgiftshantering: referat följer inte upp actionpunkter mellan möten (se produktriktningen).
- Agenten får inga verktyg: inga filer, inget skal, ingen webb. Den läser text och skriver text.
- Frågor över flera inspelningar ("Fråga dina möten") är en egen funktion och ingår inte här.
- Talardiariseringen ändras inte.

## Settled with the owner (2026-12-05)

- Omskrivningen rättar felhörda ord, namn och termer och sätter skiljetecken, men behåller vad som
  sades ordagrant. Utesluten: en tvätt av talspråk till läsbar text, eftersom transkriptet då inte
  längre går att lita på som källa och inte matchar ljudet.
- Livetranskriptet ersätter transkriberingen efter mötet. "Transkribera om" kör hela ljudet i
  efterhand när användaren vill. Utesluten: en automatisk efterkörning, eftersom den dubblar
  arbetet och byter ut en sammanfattning användaren redan läst.
- Den anpassade sammanfattningen blir standard för nya inspelningar; mallarna finns kvar som
  tillägg, och ett projekts standardmall vinner fortfarande.
- Frågor om inspelningen får en egen flik i mötesvyn.
- Gränssnittet byggs direkt utan skisser och visas för ägaren som video inspelad med agent-video.
  Allt i gränssnittet går att göra om.

## Decision log
