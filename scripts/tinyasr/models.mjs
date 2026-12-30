// Bundle the same models as the demo. No downloads or network permissions at run time.
import { createHash } from 'node:crypto'
import { mkdir, readFile, writeFile } from 'node:fs/promises'

const revision = 'c2e03f26442ab2e4b9e14c3919a85eede2f86d84'
const base = `https://raw.githubusercontent.com/dkaraush/tinyasr/${revision}/models/`
const dir = new URL('../../resources/tinyasr/models/', import.meta.url)
const files = {
  'tinylid.bin.gz': '3c5a84e8ef21c8245f07a9fe1f3ea2c0bf1366b2a2db7ecc26668d491ecf8e79',
  'tinypar.tpar.gz': 'e8b35212b43fd673de7fd86ced813fe44a2b126132a52b1c394d227e04917f4c',
  'en-ru-uk.tzf.gz': '5215d4e6c90b9c119f1267862d83833ba5b6ea9c28c5df4ebefe4265e26f2f53',
  'nl-sv-no-da-is-af.tzf.gz': 'f3953e13b986071c11fc333ae6d9ca973fc0a67e9364fb5203e4ac7082e8d234',
  'silero_vad.onnx.gz': '4f4fd094f7d05a852d037c5c190c91fd2c0b87047f4f788da63ad7322e7fbc13'
}

await mkdir(dir, { recursive: true })
for (const [name, expected] of Object.entries(files)) {
  const path = new URL(name, dir)
  const valid = bytes => createHash('sha256').update(bytes).digest('hex') === expected
  const existing = await readFile(path).catch(() => null)
  if (existing && valid(existing)) continue
  console.log('Downloading', name)
  const response = await fetch(base + name, { signal: AbortSignal.timeout(120000) })
  if (!response.ok) throw new Error(`${name}: HTTP ${response.status}`)
  const bytes = new Uint8Array(await response.arrayBuffer())
  if (!valid(bytes)) throw new Error(`Invalid checksum for ${name}`)
  await writeFile(path, bytes)
}
