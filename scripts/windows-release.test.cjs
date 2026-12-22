const assert = require('node:assert/strict')
const { createHash } = require('node:crypto')
const { mkdtempSync, rmSync, writeFileSync } = require('node:fs')
const { tmpdir } = require('node:os')
const { join } = require('node:path')
const { test } = require('node:test')
const yaml = require('js-yaml')
const { releaseConfig, verifyMetadata } = require('./windows-release.cjs')
const { version } = require('../package.json')

const env = {
  WINDOWS_PUBLISHER: 'CN=Example AB, O=Example AB, C=SE',
  SIGNING_ENDPOINT: 'https://neu.codesigning.azure.net/',
  SIGNING_ACCOUNT: 'test-account',
  SIGNING_PROFILE: 'test-profile'
}

test('release config requires complete signing details, publisher and timestamp', () => {
  for (const key of Object.keys(env)) {
    assert.throws(() => releaseConfig({ ...env, [key]: '' }))
  }
  assert.throws(() => releaseConfig({ ...env, SIGNING_ENDPOINT: 'https://untrusted.invalid/' }))
  assert.throws(() => releaseConfig({ ...env, WINDOWS_PUBLISHER: 'Example AB' }))
  const config = releaseConfig(env)
  assert.equal(config.forceCodeSigning, true)
  assert.equal(config.win.signExecutable, true)
  assert.equal(config.win.signtoolOptions, undefined)
  assert.equal(config.win.azureSignOptions.publisherName, env.WINDOWS_PUBLISHER)
  assert.equal(config.win.azureSignOptions.timestampRfc3161, 'http://timestamp.acs.microsoft.com')
  assert.equal(config.win.verifyUpdateCodeSignature, true)
})

test('metadata must describe the final signed bytes and pin exactly the expected publisher', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'referat-test-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const path = 'referat-setup.exe'
  const setup = Buffer.from('final bytes')
  const sha512 = createHash('sha512').update(setup).digest('base64')
  const files = [{ url: path, sha512, size: setup.length }]
  const feed = { provider: 'github', owner: 'sockulags', repo: 'referat' }
  const verify = () => verifyMetadata(dir, dir, env.WINDOWS_PUBLISHER)
  writeFileSync(join(dir, path), setup)
  writeFileSync(join(dir, path + '.blockmap'), 'map')
  writeFileSync(join(dir, 'latest.yml'), yaml.dump({ version, path, sha512, files }))
  writeFileSync(join(dir, 'app-update.yml'), yaml.dump(feed))
  assert.throws(verify)
  feed.publisherName = [env.WINDOWS_PUBLISHER]
  writeFileSync(join(dir, 'app-update.yml'), yaml.dump(feed))
  verify()
  assert.throws(() => verifyMetadata(dir, dir, 'CN=Other, C=SE'))
  writeFileSync(join(dir, path), 'other bytes')
  assert.throws(verify)
})
