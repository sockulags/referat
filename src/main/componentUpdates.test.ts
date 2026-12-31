import { describe, expect, it } from 'vitest'
import {
  componentFolder,
  componentReleaseTag,
  parseSha256,
  updateDecision
} from './componentUpdates'

const A = 'a'.repeat(64)
const B = 'b'.repeat(64)

describe('updateDecision', () => {
  it('leaves a component that is the one in this release', () => {
    expect(updateDecision('transcription-gpu', A, A)).toBe('current')
    expect(updateDecision('dictation-cpu', A, A)).toBe('current')
  })

  it('updates a component that was rebuilt for this release', () => {
    expect(updateDecision('dictation-gpu', A, B)).toBe('update')
  })

  it('updates a dictation engine installed before installs were recorded', () => {
    expect(updateDecision('dictation-cpu', null, A)).toBe('update')
    expect(updateDecision('dictation-gpu', null, A)).toBe('update')
  })

  it('keeps transcription installed before installs were recorded', () => {
    expect(updateDecision('transcription-cpu', null, A)).toBe('adopt')
  })
})

describe('parseSha256', () => {
  it('reads the checksum from a sha256sum line, with Windows line endings', () => {
    expect(parseSha256(`${A.toUpperCase()}  referat-dictation-cpu-win-x64.zip\r\n`)).toBe(A)
    expect(parseSha256(`${B}\n`)).toBe(B)
  })

  it('turns down anything else', () => {
    expect(parseSha256('Not Found')).toBeNull()
    expect(parseSha256('')).toBeNull()
  })
})

describe('speech components in beta 4', () => {
  it('isolates preview installations and checksums from stable ones', () => {
    for (const component of ['dictation-cpu', 'dictation-gpu'] as const) {
      expect(componentFolder('0.15.0-beta.4', component)).not.toBe(component)
      expect(componentFolder('0.14.0', component)).toBe(component)
      const zip = `referat-${component}-win-x64.zip`
      for (const asset of [zip, zip + '.sha256']) {
        expect(componentReleaseTag('0.15.0-beta.4', asset)).toBe('beta-0.15.0.4')
        expect(componentReleaseTag('0.15.0-beta.3', asset)).toBe('v0.14.0')
        expect(componentReleaseTag('0.15.0', asset)).toBe('v0.15.0')
      }
    }
  })
})

it('keeps beta 5 binaries separate from beta 4 and pins both engines to the new beta', () => {
  for (const component of ['dictation-cpu', 'dictation-gpu'] as const) {
    expect(componentFolder('0.15.0-beta.5', component)).toBe(component + '.beta5')
    expect(componentFolder('0.15.0-beta.4', component)).toBe(component + '.beta4')
    const zip = `referat-${component}-win-x64.zip`
    for (const asset of [zip, zip + '.sha256']) {
      expect(componentReleaseTag('0.15.0-beta.5', asset)).toBe('beta-0.15.0.5')
    }
  }
  expect(componentReleaseTag('0.15.0-beta.5', 'referat-transcription-cpu-win-x64.zip')).toBe(
    'v0.14.0'
  )
})
