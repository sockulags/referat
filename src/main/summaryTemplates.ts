// The seeded prompt templates. A meeting can be summarized through several of
// them — the template decides who the summary is written for, not just how it
// looks. Users can edit every template and add their own; the built-in ones
// can be edited but never deleted, so there is always something to fall back to.

import type { SummaryTemplate } from '../shared/types'
import { FOLLOW_UP_TEMPLATE_ID } from '../shared/templates'

/** The meeting protocol: Sammanfattning, Beslut and Öppna frågor. */
export const PROTOCOL_TEMPLATE_ID = 'protokoll'

/** Lets the model decide what kind of recording it is and how to summarize it. */
export const AUTOMATIC_TEMPLATE_ID = 'automatisk'

/**
 * Marks a summary saved from an answer in the Fråga tab. No template has this
 * id, and a re-summarize leaves these summaries as they are.
 */
export const ANSWER_TEMPLATE_ID = 'fraga'

/** The template a meeting uses when nothing else has been chosen. */
export const DEFAULT_TEMPLATE_ID = AUTOMATIC_TEMPLATE_ID

/**
 * The 0.5 protocol prompt, unchanged. Settings compares against it to tell an
 * untouched legacy prompt from one the user hand-edited, and to replace it
 * with the current protocol prompt when the user never changed it.
 */
export const DEFAULT_PROMPT_TEMPLATE = `Du är en erfaren mötessekreterare. Nedan följer en transkription av ett möte.
Skriv ett tydligt och professionellt mötesprotokoll i Markdown med exakt dessa rubriker:

## Sammanfattning
5–10 meningar som fångar mötets syfte och viktigaste innehåll.

## Beslut
Punktlista med de beslut som fattades. Skriv "Inga beslut fattades." om inga beslut togs.

## Actionpunkter
Punktlista med uppgifter. Ange ägare och deadline där det framgår, t.ex.
"- Ta fram budgetförslag — Anna (senast 15 mars)". Skriv "Inga actionpunkter." om inga finns.

## Öppna frågor
Punktlista med frågor som lämnades olösta. Skriv "Inga öppna frågor." om inga finns.

Regler:
- Svara på samma språk som transkriptionen är skriven på.
- Använd endast information som finns i transkriptionen. Hitta aldrig på namn, beslut eller siffror.
- Var koncis och saklig.

{{projekt}}

{{ordlista}}

{{fokus}}

Transkription:
{{transcript}}`

/**
 * The protocol. Action items are not in it: the meeting view lists them as
 * data the user corrects, and copy and export add them to the protocol under
 * their own heading, so there is only one version of them.
 */
const PROTOCOL = `Du är en erfaren mötessekreterare. Nedan följer en transkription av ett möte.
Skriv ett tydligt och professionellt mötesprotokoll i Markdown med exakt dessa rubriker:

## Sammanfattning
5–10 meningar som fångar mötets syfte och viktigaste innehåll.

## Beslut
Punktlista med de beslut som fattades. Skriv "Inga beslut fattades." om inga beslut togs.

## Öppna frågor
Punktlista med frågor som lämnades olösta. Skriv "Inga öppna frågor." om inga finns.

Regler:
- Svara på samma språk som transkriptionen är skriven på.
- Använd endast information som finns i transkriptionen. Hitta aldrig på namn, beslut eller siffror.
- Var koncis och saklig.

{{projekt}}

{{ordlista}}

{{fokus}}

Transkription:
{{transcript}}`

/**
 * Earlier texts of built-in templates. A stored template with one of these,
 * word for word, was never edited and gets the current text.
 */
export const SUPERSEDED_PROMPTS: Record<string, string[]> = {
  [PROTOCOL_TEMPLATE_ID]: [DEFAULT_PROMPT_TEMPLATE]
}

/**
 * The model names what it heard on a first line, "Typ: <typ>", which referat
 * removes from the text and shows as "Tolkad som" (see summaryKind.ts).
 * Action items stay out for the same reason as in the protocol.
 */
const AUTOMATIC = `Du skriver ett referat av en inspelning. Det kan vara ett möte, en föreläsning,
en intervju, ett samtal eller en egen anteckning, och referatet ska passa det som spelades in.

Läs hela transkriptionen och avgör först vilken typ av inspelning det är. Välj en av dessa:
Möte med beslut, Avstämning, Intervju, Föreläsning, Genomgång, Samtal, Egen anteckning,
Idémöte, Annat.

Skriv typen på första raden, exakt i formen "Typ: Föreläsning". Lämna sedan en tom rad och
skriv referatet i Markdown, med rubriker och struktur som passar typen:

- Möte med beslut: ## Sammanfattning, ## Beslut och ## Öppna frågor.
- Avstämning: vad var och en rapporterade, vad som hindrar och vad som händer härnäst.
- Intervju: vem som intervjuades och om vad, och svaren i sak ordnade efter ämne.
- Föreläsning eller Genomgång: ämnet, huvudpunkterna i den ordning de togs upp med
  förklaringarna, begrepp som definierades och det viktigaste att komma ihåg.
- Samtal: vad samtalet handlade om, vad var och en tog upp och vad man kom fram till.
- Egen anteckning: tankarna ordnade efter ämne, med idéer och saker att göra för sig.
- Idémöte: idéerna grupperade efter tema, vilka som fick medhåll och vad som ska undersökas.
- Annat: en struktur som passar innehållet.

Regler:
- Svara på samma språk som transkriptionen är skriven på, men skriv typen som i listan ovan.
- Använd bara rubriker som Beslut och Öppna frågor när inspelningen är ett möte.
- Skriv ingen egen rubrik för actionpunkter; de visas separat.
- Använd endast information som finns i transkriptionen. Hitta aldrig på namn, beslut eller siffror.
- Var koncis och saklig.

{{projekt}}

{{ordlista}}

{{fokus}}

Transkription:
{{transcript}}`

const QUICK_SUMMARY = `Du sammanfattar ett möte för någon som inte var med och har två minuter på sig.
Skriv löpande text i Markdown, 8–12 meningar, utan rubriker och utan punktlistor.

Börja med vad mötet handlade om, fortsätt med det som faktiskt hände och avsluta med
vad som händer härnäst. Nämn namn bara när det spelar roll för vad som bestämdes.

Regler:
- Svara på samma språk som transkriptionen är skriven på.
- Använd endast information som finns i transkriptionen. Hitta aldrig på namn, beslut eller siffror.
- Utelämna småprat och sidospår.

{{projekt}}

{{ordlista}}

{{fokus}}

Transkription:
{{transcript}}`

const ACTION_ITEMS = `Du plockar ut allt som någon ska göra efter ett möte. Skriv i Markdown.

## Actionpunkter
En punkt per uppgift, i formen "- Uppgift — Ägare (deadline)". Utelämna ägare eller
deadline när de inte framgår, i stället för att gissa. Sätt de uppgifter som har
deadline först. Skriv "Inga actionpunkter." om inga finns.

## Oklart ansvar
Punktlista med uppgifter där det inte framgår vem som ska göra dem. Skriv
"Inga oklara ansvar." om allt är tilldelat.

Regler:
- Svara på samma språk som transkriptionen är skriven på.
- Ta bara med det som någon faktiskt åtog sig eller fick — inte idéer som nämndes i förbigående.
- Hitta aldrig på namn, uppgifter eller datum.

{{projekt}}

{{ordlista}}

{{fokus}}

Transkription:
{{transcript}}`

const DECISION_LOG = `Du för beslutslogg åt ett arkiv. Skriv i Markdown, ett avsnitt per beslut.

För varje beslut:
### Beslutet i en mening
- **Motivering:** varför det blev så, med de argument som faktiskt framfördes.
- **Bortvalt alternativ:** vad mer som diskuterades, eller "Inga nämnda".
- **Vem som beslutade:** namn eller roll när det framgår, annars "Framgår inte".

Skriv "Inga beslut fattades." om mötet inte ledde till några beslut.

Regler:
- Svara på samma språk som transkriptionen är skriven på.
- Ta bara med det som faktiskt avgjordes, inte det som lämnades öppet.
- Hitta aldrig på motiveringar som inte sades.

{{projekt}}

{{ordlista}}

{{fokus}}

Transkription:
{{transcript}}`

const FOLLOW_UP_EMAIL = `Du skriver ett uppföljningsmejl efter ett möte, riktat till en extern mottagare —
en kund, en leverantör eller en samarbetspartner.

Skriv i Markdown: först en rad "**Ämne:** …" med en konkret ämnesrad, sedan själva
mejlet. Mejlet har en kort inledning, det ni kom överens om, vad som händer härnäst
och vem som gör vad, och en avslutande mening. Håll det under 200 ord.

Regler:
- Svara på samma språk som transkriptionen är skriven på.
- Utelämna interna resonemang och allt annat som mottagaren inte ska läsa.
- Lova ingenting som inte sades på mötet, och hitta aldrig på datum eller priser.
- Avsluta utan hälsningsfras och avsändarnamn — det fyller användaren i själv.

{{projekt}}

{{ordlista}}

{{fokus}}

Transkription:
{{transcript}}`

const CORRECTION_RULES = `Du rättar en automatisk transkribering av tal. Varje rad nedan är ett segment
och börjar med sitt nummer inom hakparentes.

Rätta bara:
- ord som transkriberingen har hört fel, särskilt namn, produkter och facktermer; använd
  ordlistan och bakgrunden nedan när de finns,
- stavning, stor bokstav och skiljetecken.

Behåll allt annat ordagrant. Utfyllnadsord som "eh" och "liksom", omtag, upprepningar,
talspråk och ordföljd står kvar. Skriv inte om, förkorta inte och lägg inte till något.
Slå aldrig ihop och dela aldrig segment, även när en mening fortsätter på nästa rad.`

const CORRECTION_INPUT = `{{projekt}}

{{ordlista}}

Segment:
{{transcript}}`

export const CORRECTION_PROMPT = `${CORRECTION_RULES}

Svara med exakt samma antal rader, i samma ordning och med samma nummer inom hakparentes,
och ingenting annat.

${CORRECTION_INPUT}`

export const CHANGES_ONLY_PROMPT = `${CORRECTION_RULES}

Radbrytningar är tidsgränser, inte meningsslut. Läs raderna tillsammans. Flytta aldrig ord
mellan rader. Ändra bara tydliga fel. Behåll fungerande interpunktion och gissa inte.
Svara bara med de rader som behöver rättas, i stigande nummerordning.
Behåll radens ursprungliga nummer och skriv hela den rättade raden, exempelvis:
[3] Vi använder Kubernetes.
[17] Varför?
KLAR

Utelämna oförändrade rader. Avsluta alltid med KLAR på en egen rad. Om allt stämmer, svara bara KLAR.

${CORRECTION_INPUT}`

/** The seeded templates, in the order they appear in every picker. */
export function builtInTemplates(): SummaryTemplate[] {
  return [
    { id: AUTOMATIC_TEMPLATE_ID, name: 'Automatisk', promptTemplate: AUTOMATIC, builtIn: true },
    {
      id: PROTOCOL_TEMPLATE_ID,
      name: 'Protokoll',
      promptTemplate: PROTOCOL,
      builtIn: true
    },
    { id: 'sammandrag', name: 'Snabbt sammandrag', promptTemplate: QUICK_SUMMARY, builtIn: true },
    { id: 'actionpunkter', name: 'Actionpunkter', promptTemplate: ACTION_ITEMS, builtIn: true },
    { id: 'beslutslogg', name: 'Beslutslogg', promptTemplate: DECISION_LOG, builtIn: true },
    {
      id: FOLLOW_UP_TEMPLATE_ID,
      name: 'Uppföljningsmejl',
      promptTemplate: FOLLOW_UP_EMAIL,
      builtIn: true
    }
  ]
}
