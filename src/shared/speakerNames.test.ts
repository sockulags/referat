import { describe, expect, it } from 'vitest'
import { speakerChoices } from './speakerNames'

describe('invited speaker names', () => {
  const speakers = { S1: 'Talare 1', S2: 'Talare 2' }
  const roster = ['Linnea Öst', 'Linnea Ås', 'Anna Berg', 'Anne Berg']
  it('offers the same Swedish list to unidentified speakers without assigning it', () => {
    const choices = speakerChoices({ speakers }, roster)
    expect(choices.get('S1')?.names).toEqual(['Anna Berg', 'Anne Berg', 'Linnea Ås', 'Linnea Öst'])
    expect(choices.get('S1')).toEqual(choices.get('S2'))
    expect(choices.get('S1')?.voice).toBeUndefined()
    expect(
      speakerChoices({ speakers: { S1: 'Talare 1' } }, ['Anna']).get('S1')?.voice
    ).toBeUndefined()
    expect(speakers).toEqual({ S1: 'Talare 1', S2: 'Talare 2' })
    expect(roster[0]).toBe('Linnea Öst')
  })
  it('ranks only a full, unique match first and retains the local profile spelling', () => {
    const choices = speakerChoices(
      { speakers, speakerSuggestions: { S1: 'Linnea Öst', S2: 'Anna' } },
      ['  LINNEA   O\u0308st ', 'Anna Berg', 'Anne Berg']
    )
    expect(choices.get('S1')).toMatchObject({
      voice: 'Linnea Öst',
      invitedVoice: true,
      names: ['Linnea Öst', 'Anna Berg', 'Anne Berg']
    })
    expect(choices.get('S2')).toMatchObject({
      voice: 'Anna',
      invitedVoice: false,
      names: ['Anna Berg', 'Anne Berg', 'LINNEA Öst']
    })
  })
  it('does not infer an identity for indistinguishable names, addresses or placeholders', () => {
    const choices = speakerChoices({ speakers, speakerSuggestions: { S1: 'Anna Berg' } }, [
      'Anna Berg',
      'ANNA BERG',
      '',
      '  ',
      'a@example.org',
      'https://exempel.test',
      'Talare 3',
      'Anne Berg'
    ])
    expect(choices.get('S1')).toEqual({
      voice: undefined,
      invitedVoice: false,
      ambiguous: true,
      names: ['Anne Berg']
    })
  })
  it('protects named speakers, microphone and system channels, and removes used names across suggestions', () => {
    const choices = speakerChoices(
      {
        speakers: { ...speakers, S1: 'Anna Berg', MIC: 'Talare 3', SYS: 'Talare 4' },
        speakerSuggestions: { S1: 'Anne Berg', S2: 'ANNA BERG' }
      },
      roster
    )
    expect([...choices.keys()]).toEqual(['S2'])
    expect(choices.get('S2')?.voice).toBeUndefined()
    expect(choices.get('S2')?.names).toEqual(['Anne Berg', 'Linnea Ås', 'Linnea Öst'])
  })
  it('ignores malformed labels and reserves no voice guess for an absent speaker', () => {
    const choices = speakerChoices(
      {
        speakers: { ...speakers, broken: null as unknown as string },
        speakerSuggestions: { absent: 'Anna' }
      },
      ['Anna']
    )
    expect([...choices.keys()]).toEqual(['S1', 'S2'])
    expect(choices.get('S2')?.names).toEqual(['Anna'])
  })
  it('works with missing or removed invitations, dismissed voice suggestions and old transcripts', () => {
    expect(speakerChoices(undefined, roster).size).toBe(0)
    expect(speakerChoices({}, roster).size).toBe(0)
    expect(
      speakerChoices({ speakers, speakerSuggestions: { S1: 'Anna' } }).get('S1')
    ).toMatchObject({ names: [], voice: 'Anna', invitedVoice: false })
    expect(speakerChoices({ speakers }, ['Anna']).get('S1')).toMatchObject({
      names: ['Anna'],
      voice: undefined
    })
  })
})
