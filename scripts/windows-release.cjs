// Configuration and post-build checks for electron-builder. No network calls.
const assert = require('node:assert/strict')
const { createHash } = require('node:crypto')
const { readFileSync, statSync, writeFileSync } = require('node:fs')
const { join } = require('node:path')
const yaml = require('js-yaml')
const { version } = require('../package.json')

const readYaml = (path) => yaml.load(readFileSync(path, 'utf8'))
const installer = 'referat-setup.exe'

function releaseConfig(env) {
  const config = readYaml('electron-builder.yml')
  const { WINDOWS_PUBLISHER, SIGNING_ENDPOINT, SIGNING_ACCOUNT, SIGNING_PROFILE } = env
  assert.match(WINDOWS_PUBLISHER, /^CN=.+, .+=.+$/u, 'Expected full Windows publisher subject')
  assert.match(SIGNING_ENDPOINT, /^https:\/\/[a-z0-9]+\.codesigning\.azure\.net\/?$/i)
  assert.match(SIGNING_ACCOUNT, /^[a-z0-9-]+$/i)
  assert.match(SIGNING_PROFILE, /^[a-z0-9-]+$/i)

  // Sign inner binaries before NSIS packages them, then sign the installer
  // before electron-builder writes the blockmap and update metadata.
  delete config.win.signtoolOptions
  config.forceCodeSigning = true
  config.win.signExecutable = true
  config.win.verifyUpdateCodeSignature = true
  config.win.azureSignOptions = {
    endpoint: SIGNING_ENDPOINT,
    codeSigningAccountName: SIGNING_ACCOUNT,
    certificateProfileName: SIGNING_PROFILE,
    publisherName: WINDOWS_PUBLISHER,
    fileDigest: 'SHA256',
    timestampDigest: 'SHA256',
    timestampRfc3161: 'http://timestamp.acs.microsoft.com'
  }
  return config
}

function verifyMetadata(dir, resources, publisher) {
  const feed = readYaml(join(resources, 'app-update.yml'))
  assert.equal(feed.provider, 'github')
  assert.equal(feed.owner, 'sockulags')
  assert.equal(feed.repo, 'referat')
  if (publisher) assert.deepEqual(feed.publisherName, [publisher])
  else assert.equal(feed.publisherName, undefined)

  const manifest = readYaml(join(dir, 'latest.yml'))
  const setup = readFileSync(join(dir, installer))
  const hash = createHash('sha512').update(setup).digest('base64')
  assert.equal(manifest.version, version)
  assert.equal(manifest.path, installer)
  assert.equal(manifest.sha512, hash)
  assert.equal(manifest.files.length, 1)
  assert.equal(manifest.files[0].url, installer)
  assert.equal(manifest.files[0].sha512, hash)
  assert.equal(manifest.files[0].size, setup.length)
  assert.ok(statSync(join(dir, installer + '.blockmap')).size > 0)
}

if (require.main === module) {
  const [, , command, dir, resources] = process.argv
  switch (command) {
    case 'baseline': {
      const config = readYaml('electron-builder.yml')
      config.extraMetadata = { version: '0.0.1' }
      writeFileSync('electron-builder.ci.yml', yaml.dump(config))
      break
    }
    case 'signed':
      writeFileSync('electron-builder.ci.yml', yaml.dump(releaseConfig(process.env)))
      break
    case 'verify':
      verifyMetadata(dir, resources, process.env.WINDOWS_PUBLISHER)
      break
    default:
      throw new Error('Expected baseline, signed or verify')
  }
}

module.exports = { releaseConfig, verifyMetadata }
