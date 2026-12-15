import { createHash } from 'node:crypto'
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { type Server, createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { checkScore, render } from '../../src/index.ts'
import { BasicSoundBank } from 'spessasynth_core'
import { afterEach, describe, expect, it } from 'vitest'
import { bindPreset } from '../../src/render/node/presetBinding.ts'
import { cacheDir, fetchSoundfont, listPrograms, planSounds, presetSounds, readPreset, soundfontPath } from '../../src/render/node/presets.ts'

const SCORE = `score 0.3
instruments
  lead     piano
  strings  violins
  low      cello
piece t  T
  tempo  q = 120
  key    C major
  chords c
    C  C3 | E4 G4 C5
  part tune  lead mf
    | C5 h r h |
  part bow  strings p
    | C4 w |
  part pluck  strings pizz. p
    | E4 q r q r h |
  part floor  low p
    | C3 w |
  mix
    pluck  0 dB
  form
    A  c
      tune, bow, pluck, floor
`

const SAMPLE = BasicSoundBank.getSampleSoundBankFile()
const sha = (bytes: ArrayBuffer | Uint8Array) => createHash('sha256').update(new Uint8Array(bytes)).digest('hex')

const dirWith = (files: Record<string, string | ArrayBuffer>) => {
  const dir = mkdtempSync(join(tmpdir(), 'plainscore-preset-'))
  for (const [name, body] of Object.entries(files)) writeFileSync(join(dir, name), typeof body === 'string' ? body : new Uint8Array(body))
  return dir
}

const localPreset = (sounds: Record<string, unknown> = {}) => JSON.stringify({ name: 'local', soundfonts: { sample: { path: './sample.sf2', credit: 'saw by test' } }, sounds })

let servers: Server[] = []
afterEach(() => {
  for (const s of servers) s.close()
  servers = []
})

const serve = async (bytes: Uint8Array) => {
  let hits = 0
  const server = createServer((_, res) => {
    hits++
    res.end(bytes)
  })
  servers.push(server)
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done))
  const address = server.address() as { port: number }
  return { url: `http://127.0.0.1:${address.port}/files/Tiny.sf2`, hits: () => hits }
}

describe('readPreset', () => {
  it('gives the built-in default when nothing else is named', async () => {
    const loaded = await readPreset(undefined)
    expect(loaded.name).toBe('default')
    expect(loaded.file).toBeNull()
    expect(loaded.preset.soundfonts.musescore.url).toMatch(/MuseScore_General\.sf3$/)
  })

  it('takes <score>.preset.json next to the score before the default', async () => {
    const dir = dirWith({ 'song.score': SCORE, 'song.preset.json': localPreset() })
    const loaded = await readPreset(undefined, join(dir, 'song.score'))
    expect(loaded.file).toBe(join(dir, 'song.preset.json'))
    expect(loaded.name).toBe('local')
  })

  it('names the built-ins for an unknown name and the field for a bad file', async () => {
    await expect(readPreset('nope')).rejects.toThrow('built in: default')
    const dir = dirWith({ 'bad.json': JSON.stringify({ soundfonts: { a: { path: 'a.sf2' } }, sounds: { piano: { soundfont: 'b', program: 0 } } }) })
    await expect(readPreset(join(dir, 'bad.json'))).rejects.toThrow('"piano" uses soundfont "b", which "soundfonts" does not list')
  })
})

describe('planSounds', () => {
  it('looks up the instrument, then its family, then falls back to General MIDI', async () => {
    const loaded = await readPreset(join(dirWith({ 'p.json': localPreset({ lead: { soundfont: 'sample', program: 4 }, 'violins pizz.': { soundfont: 'sample', bank: 8, program: 45 } }) }), 'p.json'))
    const r = render(checkScore(SCORE, 't.score'), 't')
    const plan = Object.fromEntries(planSounds(loaded, r).map((p) => [p.key, [p.choice.bank ?? 0, p.choice.program, p.from, p.targets.join(',')]]))
    expect(plan).toEqual({
      lead: [0, 4, 'preset', 'lead'],
      strings: [0, 48, 'gm', 'strings'],
      'strings pizz.': [8, 45, 'preset', 'pluck'],
      low: [0, 42, 'gm', 'low'],
    })
  })
})

describe('soundfont download', () => {
  it('downloads once, checks the SHA-256 and reuses the cached file', async () => {
    const bytes = new Uint8Array(SAMPLE)
    const { url, hits } = await serve(bytes)
    const dir = dirWith({ 'p.json': JSON.stringify({ soundfonts: { tiny: { url, sha256: sha(bytes) } } }) })
    const loaded = await readPreset(join(dir, 'p.json'))
    const cache = join(dir, 'cache')
    const lines: string[] = []
    const file = await fetchSoundfont(loaded, 'tiny', { cache, print: (l) => lines.push(l) })
    expect(file).toBe(join(cache, 'soundfonts', `${sha(bytes).slice(0, 12)}-Tiny.sf2`))
    expect(sha(readFileSync(file))).toBe(sha(bytes))
    await fetchSoundfont(loaded, 'tiny', { cache })
    expect(hits()).toBe(1)
    expect(lines[0]).toContain('downloading Tiny.sf2')
  })

  it('keeps nothing when the bytes do not match', async () => {
    const { url } = await serve(new Uint8Array([1, 2, 3]))
    const dir = dirWith({ 'p.json': JSON.stringify({ soundfonts: { tiny: { url, sha256: sha(SAMPLE) } } }) })
    const loaded = await readPreset(join(dir, 'p.json'))
    const cache = join(dir, 'cache')
    await expect(fetchSoundfont(loaded, 'tiny', { cache })).rejects.toThrow('expects')
    expect(existsSync(soundfontPath(loaded, 'tiny', cache))).toBe(false)
  })

  it('caches under PLAINSCORE_CACHE, else XDG_CACHE_HOME', () => {
    expect(cacheDir({ PLAINSCORE_CACHE: '/x' })).toBe('/x')
    expect(cacheDir({ XDG_CACHE_HOME: '/y' })).toBe(join('/y', 'plainscore'))
  })
})

describe('presetSounds', () => {
  it('builds one soundfont sound per key with its program and credit, sharing the buffer', async () => {
    const dir = dirWith({ 'sample.sf2': SAMPLE, 'p.json': localPreset({ lead: { soundfont: 'sample', program: 4 } }) })
    const loaded = await readPreset(join(dir, 'p.json'))
    const sounds = await presetSounds(loaded, planSounds(loaded, render(checkScore(SCORE, 't.score'), 't')))
    expect(Object.keys(sounds).sort()).toEqual(['lead', 'low', 'strings', 'strings pizz.'])
    expect(sounds.lead).toMatchObject({ preset: 4, credit: 'saw by test' })
    expect(sounds['strings pizz.']).toMatchObject({ preset: 45 })
    expect('soundfont' in sounds.lead && 'soundfont' in sounds.low && sounds.lead.soundfont === sounds.low.soundfont).toBe(true)
    expect(await listPrograms(SAMPLE)).toEqual([{ bank: 0, program: 0, name: 'Saw Wave' }])
  })
})

describe('bindPreset', () => {
  it('saves a choice to <score>.preset.json and reads it back', async () => {
    const dir = dirWith({ 'sample.sf2': SAMPLE, 'p.json': localPreset(), 'song.score': SCORE })
    const loaded = await readPreset(join(dir, 'p.json'))
    const binding = bindPreset({ ...loaded, file: null }, { score: join(dir, 'song.score') })
    const r = render(checkScore(SCORE, 'song.score'), 't')
    expect(await binding.choose(r, 'low', { soundfont: 'sample', program: 0 })).toEqual(['low'])
    await expect(binding.choose(r, 'low', { soundfont: 'sample', program: 9 })).rejects.toThrow('no program 0:9')
    const again = await readPreset(undefined, join(dir, 'song.score'))
    expect(again.file).toBe(join(dir, 'song.preset.json'))
    expect(again.preset.sounds).toEqual({ low: { soundfont: 'sample', program: 0 } })
    expect(again.name).toBe('song.preset')
    expect(soundfontPath(again, 'sample')).toBe(join(dir, 'sample.sf2'))
    const described = await binding.describe(r)
    expect(described.sounds.find((s) => s.key === 'low')).toMatchObject({ name: 'Saw Wave', from: 'preset' })
  })
})
