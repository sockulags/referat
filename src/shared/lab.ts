export type LabLanguage = 'en' | 'sv'
export type LabMode = LabLanguage | 'auto'
export type LabWord = { text: string; start: number; end: number }
export type Detection = { language: LabLanguage; confidence: number }
export type LabRequest =
  | { type: 'prepare'; language: LabMode }
  | { type: 'start'; language: LabMode; initial: LabLanguage }
  | { type: 'chunk' | 'detect'; audio: ArrayBuffer }
  | { type: 'finish' | 'dispose' | 'close' }
  | {
      type: 'file'
      language: LabLanguage
      audio: ArrayBuffer
      phrases: string[]
      beam: 1 | 4
      more: boolean
      score: number
    }

export type LabReply = {
  threads: number
  words?: LabWord[]
  language?: LabLanguage
  detection?: Detection | null
  ms?: number
}
