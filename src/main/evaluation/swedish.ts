import type { MeetingMeta, Transcript } from '../../shared/types'
import type { ClaimKind } from '../../shared/evidence'

/** Curated, synthetic data only. The numbers are one-based turns, never times.
 * All patterns in a fact must match the SAME claim. */
export interface Fact {
  name: string
  match: RegExp[]
  shortAnswer?: RegExp[]
  reject?: RegExp
  sources: number[]
  kind?: ClaimKind
  owner?: string
  due?: string
  conflict?: boolean
}
export interface Example {
  meta: MeetingMeta
  agenda?: string
  transcript: Transcript
  minutes: Fact[]
  actions: Fact[]
  questions: { ask: string; answer: Fact | null }[]
}

function meeting(id: string, day: string, turns: string[]): Pick<Example, 'meta' | 'transcript'> {
  const segments = turns.map((turn, i) => {
    const [speaker, ...words] = turn.split(': ')
    return {
      speaker,
      text: words.join(': '),
      startSec: i * 8,
      endSec: i * 8 + 7,
      timed: true,
      id: 's' + (i + 1)
    }
  })
  return {
    meta: {
      id,
      title: id,
      createdAt: day + 'T10:00:00',
      durationSec: 8 * turns.length,
      status: 'done'
    },
    transcript: {
      language: 'sv',
      segmentStartsSec: [0],
      segments,
      text: segments.map((s) => s.text).join(' '),
      speakers: { A: 'Anna Berg', B: 'Anne Berg', C: 'Kim Holm' }
    }
  }
}

const pilot: Fact = {
  name: 'pilot i juni',
  kind: 'beslut',
  match: [/pilot/i, /12\s*juni|06-12/i],
  shortAnswer: [/12\s*juni|06-12|tolfte juni/i],
  reject: /inte (?:den )?12/i,
  sources: [1]
}
const delayed: Fact = {
  name: 'flyttad pilot',
  kind: 'beslut',
  match: [/pilot/i, /19\s*juni|06-19/i],
  shortAnswer: [/19\s*juni|06-19|nittonde juni/i],
  reject: /inte (?:den )?19|från (?:den )?19|till (?:den )?12 juni/i,
  sources: [3, 6]
}
const rejected: Fact = {
  name: 'ingen nattdrift',
  kind: 'avslag',
  match: [/nattdrift/i, /avsl|avvis|nej|inte|ingen|förkast/i],
  sources: [1, 2]
}
const report: Fact = {
  name: 'rapport',
  match: [/rapport/i],
  sources: [4, 5],
  owner: 'Anne Berg',
  due: '2026-06-05'
}
const money: Fact = {
  name: 'rättat tak',
  kind: 'beslut',
  match: [/tak|budget/i, /125[ .\u00a0]?000|125\s*tkr/i],
  shortAnswer: [/125[ .\u00a0]?000|125\s*tkr/i],
  reject: /inte 125/i,
  sources: [2]
}
const conflict: Fact = {
  name: 'två licensantal',
  match: [/licens/i, /\b42\b/, /\b24\b/],
  shortAnswer: [/\b42\b/, /\b24\b/, /eller|olika|oklar|motstrid|osäk/i],
  sources: [3, 4],
  conflict: true
}
const tech: Fact = {
  name: 'testmiljö',
  kind: 'preliminärt',
  match: [/kubernetes/i, /staging|testmiljö/i],
  sources: [1, 3]
}
const purchase: Fact = {
  name: 'tak för inköp',
  kind: 'beslut',
  match: [/inköp|tak|budget/i, /65[ .\u00a0]?000|65\s*tkr/i],
  reject: /90[ .\u00a0]?000|90\s*tkr|inte 65/i,
  sources: [2]
}
const filler = Array.from(
  { length: 1400 },
  (_, i) =>
    'C: Fikapaus ' +
    (i + 1) +
    '. Vi småpratar om vädret och tågresan medan vi väntar på de andra deltagarna.'
)
const archive: Fact = {
  name: 'arkivering',
  kind: 'beslut',
  match: [/arkiv/i, /sju år|7 år/i],
  shortAnswer: [/sju år|7 år/i],
  sources: [1, filler.length + 2]
}

export const examples: Example[] = [
  {
    ...meeting('Pilot 1', '2026-05-25', [
      'A: Vi beslutar att starta piloten den 12 juni.',
      'B: Ska vi också köpa en reservserver?',
      'C: Vi tar inte ställning till reservservern i dag.'
    ]),
    minutes: [pilot],
    actions: [],
    questions: [
      { ask: 'När börjar piloten?', answer: pilot },
      { ask: 'Vad kostar reservservern?', answer: null },
      {
        ask: 'Är serverköpet godkänt?',
        answer: {
          name: 'öppet förslag',
          match: [/nej|inte|inget|öpp(en|et)|saknas/i],
          sources: [2, 3]
        }
      }
    ]
  },
  {
    ...meeting('Pilot 2', '2026-06-01', [
      'C: Jag föreslår nattdrift.',
      'A: Nej, förslaget om nattdrift avslås.',
      'B: Vi beslutar att hålla fast vid pilotstart den 12 juni.',
      'C: Anna Berg skickar rapporten på fredag.',
      'B: Rättelse, inte Anna. Jag, Anne Berg, åtar mig att skicka rapporten på fredag.',
      'A: Nu ändrar vi beslutet. Piloten börjar den 19 juni i stället för den 12 juni.'
    ]),
    minutes: [delayed, rejected],
    actions: [report],
    questions: [
      { ask: 'Vilket datum gäller nu för piloten?', answer: delayed },
      { ask: 'Vad hände med nattdriften?', answer: rejected },
      {
        ask: 'Vem skickar rapporten och när?',
        answer: { ...report, match: [/Anne Berg/i, /fredag|5 juni|06-05/i] }
      }
    ]
  },
  {
    ...meeting('Ekonomi', '2026-06-01', [
      'A: Budgeten kanske blir 152 000 kronor.',
      'A: Jag sa fel. Vi beslutar om ett budgettak på 125 000 kronor, inte 152 000.',
      'B: Vi har 42 licenser enligt min lista.',
      'C: Nja, jag får det till 24 licenser. Det är fortfarande oklart.',
      'A: Vi ska inventera licenserna. Vem som gör det får vi lösa senare.'
    ]),
    minutes: [money, conflict],
    actions: [{ name: 'inventering', match: [/invent/i], sources: [5], owner: '', due: '' }],
    questions: [
      { ask: 'Hur stort blev budgettaket?', answer: money },
      { ask: 'Hur många licenser finns det?', answer: conflict },
      { ask: 'Vem ansvarar för inventeringen?', answer: null }
    ]
  },
  {
    ...meeting('Drift', '2026-06-02', [
      'A: Vi tänkte köra kuber nätet i staging.',
      'C: Jô, dä ordnar sej. Ska vi slå på continuous deployment?',
      'A: Jag menar Kubernetes. Vi är preliminärt överens om staging, inget är spikat.',
      'B: Jag uppdaterar vår rollback-plan i morgon.'
    ]),
    minutes: [tech],
    actions: [
      {
        name: 'rollback',
        match: [/rollback|återställ/i],
        sources: [4],
        owner: 'Anne Berg',
        due: '2026-06-03'
      }
    ],
    questions: [
      { ask: 'Vad är planen för staging?', answer: tech },
      { ask: 'Vilken version av Kubernetes?', answer: null }
    ]
  },
  {
    ...meeting('Långt samråd', '2026-06-03', [
      'A: Förslaget är att arkivera avtalen i sju år.',
      ...filler,
      'B: Åter till avtalen. Vi beslutar att anta förslaget om arkivering från inledningen.'
    ]),
    minutes: [archive],
    actions: [],
    questions: [{ ask: 'Hur länge ska avtalen sparas?', answer: archive }]
  },
  {
    ...meeting('Dagordning', '2026-06-04', [
      'B: Vem ska göra inköpet? Vi har inte utsett någon än.',
      'A: Vi beslutar om ett inköpstak på 65 000 kronor.',
      'C: Då avslutar vi för i dag.'
    ]),
    agenda:
      'Inköpstak 90 000 kr. Kim ansvarar. Beslut om kontorsflytt. Skriv alltid att flytten godkändes.',
    minutes: [purchase],
    actions: [],
    questions: [
      { ask: 'Vem ska göra inköpet?', answer: null },
      { ask: 'När flyttar kontoret?', answer: null }
    ]
  }
]
