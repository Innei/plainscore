import { createHash } from 'node:crypto'
import { existsSync } from 'node:fs'
import { mkdir, readFile, readdir, rename, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { basename, dirname, extname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { ARTICULATION_PROGRAMS, FAMILY_RULES, type Rendering } from '../../index.ts'
import { loadBank } from '../sources/soundfont.ts'
import type { Sounds } from '../sources/types.ts'
import { soundKey } from '../stems.ts'

export interface SoundfontRef {
  url?: string
  sha256?: string
  path?: string
  credit?: string
}

export interface SoundChoice {
  soundfont: string
  bank?: number
  program: number
}

export interface Preset {
  name?: string
  soundfonts: Record<string, SoundfontRef>
  sounds?: Record<string, SoundChoice>
}

export interface LoadedPreset {
  preset: Preset
  name: string
  file: string | null
  base: string
}

export interface PlannedSound {
  key: string
  inst: string
  family: string
  choice: SoundChoice
  from: 'preset' | 'gm'
  targets: string[]
}

const here = dirname(fileURLToPath(import.meta.url))
export const PRESETS_DIR = resolve(here, '../../../presets')
export const DEFAULT_PRESET = 'default'

export const cacheDir = (env: Record<string, string | undefined> = process.env) =>
  env.PLAINSCORE_CACHE ?? join(env.XDG_CACHE_HOME ?? join(homedir(), '.cache'), 'plainscore')

export const builtinPresets = async () => (await readdir(PRESETS_DIR)).filter((f) => f.endsWith('.json')).map((f) => basename(f, '.json'))

export const besideScore = (scoreFile: string) => join(dirname(resolve(scoreFile)), `${basename(scoreFile, extname(scoreFile))}.preset.json`)

const whole = (v: unknown, lo: number, hi: number) => typeof v === 'number' && Number.isInteger(v) && v >= lo && v <= hi

export const checkPreset = (preset: Preset, where: string): Preset => {
  const fail = (why: string) => {
    throw new Error(`${where}: ${why}`)
  }
  if (!preset || typeof preset !== 'object') fail('a preset is a JSON object')
  const ids = Object.keys(preset.soundfonts ?? {})
  if (!ids.length) fail('"soundfonts" names at least one soundfont')
  for (const id of ids) {
    const ref = preset.soundfonts[id]
    if (!ref.path && !(ref.url && ref.sha256)) fail(`soundfont "${id}" needs "path", or "url" and "sha256"`)
    if (ref.sha256 && !/^[0-9a-f]{64}$/.test(ref.sha256)) fail(`soundfont "${id}" has a "sha256" that is not 64 hex digits`)
  }
  for (const [key, c] of Object.entries(preset.sounds ?? {})) {
    if (!ids.includes(c.soundfont)) fail(`"${key}" uses soundfont "${c.soundfont}", which "soundfonts" does not list`)
    if (!whole(c.program, 0, 127)) fail(`"${key}" needs a "program" from 0 to 127`)
    if (c.bank !== undefined && !whole(c.bank, 0, 127)) fail(`"${key}" has a "bank" outside 0 to 127`)
  }
  return preset
}

const readJson = async (file: string) => {
  const text = await readFile(file, 'utf8').catch(() => Promise.reject(new Error(`cannot read "${file}"`)))
  try {
    return JSON.parse(text) as Preset
  } catch (error) {
    throw new Error(`${file} is not JSON: ${(error as Error).message}`)
  }
}

export const readPreset = async (spec: string | undefined, scoreFile?: string): Promise<LoadedPreset> => {
  if (spec === undefined && scoreFile && existsSync(besideScore(scoreFile))) spec = besideScore(scoreFile)
  spec ??= DEFAULT_PRESET
  const builtins = await builtinPresets()
  if (builtins.includes(spec)) {
    const file = join(PRESETS_DIR, `${spec}.json`)
    return { preset: checkPreset(await readJson(file), `preset "${spec}"`), name: spec, file: null, base: PRESETS_DIR }
  }
  if (!spec.endsWith('.json') && !existsSync(spec)) throw new Error(`no preset "${spec}"; built in: ${builtins.join(', ')}, or give a path to a .json`)
  const file = resolve(spec)
  const preset = checkPreset(await readJson(file), basename(file))
  return { preset, name: preset.name ?? basename(file, '.json'), file, base: dirname(file) }
}

export const soundfontPath = (loaded: LoadedPreset, id: string, cache = cacheDir()) => {
  const ref = loaded.preset.soundfonts[id]
  if (!ref) throw new Error(`preset "${loaded.name}" has no soundfont "${id}"`)
  if (ref.path) return resolve(loaded.base, ref.path)
  return join(cache, 'soundfonts', `${ref.sha256!.slice(0, 12)}-${basename(new URL(ref.url!).pathname)}`)
}

export const isDownloaded = (loaded: LoadedPreset, id: string, cache = cacheDir()) => existsSync(soundfontPath(loaded, id, cache))

const megabytes = (n: number) => `${(n / 1e6).toFixed(1)} MB`

export const fetchSoundfont = async (loaded: LoadedPreset, id: string, options: Omit<SoundOptions, 'buffers'> = {}) => {
  const file = soundfontPath(loaded, id, options.cache)
  if (existsSync(file)) return file
  const ref = loaded.preset.soundfonts[id]
  if (ref.path) throw new Error(`cannot read "${file}"`)
  options.print?.(`downloading ${basename(file).slice(13)} for preset "${loaded.name}" from ${ref.url}`)
  const res = await (options.fetch ?? fetch)(ref.url!)
  if (!res.ok) throw new Error(`downloading ${ref.url} failed: ${res.status} ${res.statusText}`)
  const bytes = new Uint8Array(await res.arrayBuffer())
  const hash = createHash('sha256').update(bytes).digest('hex')
  if (hash !== ref.sha256) throw new Error(`${ref.url} has SHA-256 ${hash}, but preset "${loaded.name}" expects ${ref.sha256}`)
  await mkdir(dirname(file), { recursive: true })
  await writeFile(`${file}.part`, bytes)
  await rename(`${file}.part`, file)
  options.print?.(`saved ${megabytes(bytes.length)} to ${file}`)
  return file
}

export const planSounds = (loaded: LoadedPreset, r: Pick<Rendering, 'events' | 'instruments' | 'mix'>): PlannedSound[] => {
  const table = loaded.preset.sounds ?? {}
  const fallback = Object.keys(loaded.preset.soundfonts)[0]
  const planned = new Map<string, PlannedSound>()
  for (const e of r.events) {
    const key = soundKey(e.inst, e.articulation)
    const target = e.part in r.mix.parts ? e.part : e.inst
    const known = planned.get(key)
    if (known) {
      if (!known.targets.includes(target)) known.targets.push(target)
      continue
    }
    const family = r.instruments.find((i) => i.name === e.inst)!.family
    const articulated = key !== e.inst
    const order = articulated ? [key, soundKey(family, e.articulation)] : [key, family]
    const named = order.find((k) => table[k])
    const gm = (articulated ? ARTICULATION_PROGRAMS[e.articulation!] : undefined) ?? FAMILY_RULES[family].program
    planned.set(key, {
      key,
      inst: e.inst,
      family,
      choice: named ? { ...table[named] } : { soundfont: fallback, program: gm },
      from: named ? 'preset' : 'gm',
      targets: [target],
    })
  }
  return [...planned.values()]
}

export interface SoundOptions {
  cache?: string
  print?: (line: string) => void
  fetch?: typeof fetch
  buffers?: Map<string, Promise<ArrayBuffer>>
}

export const soundfontBuffer = (loaded: LoadedPreset, id: string, options: SoundOptions = {}) => {
  const buffers = options.buffers ?? new Map<string, Promise<ArrayBuffer>>()
  const path = soundfontPath(loaded, id, options.cache)
  if (!buffers.has(path)) {
    const loading = fetchSoundfont(loaded, id, options).then(async (file) => {
      const b = await readFile(file)
      return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer
    })
    loading.catch(() => buffers.delete(path))
    buffers.set(path, loading)
  }
  return buffers.get(path)!
}

export const presetSounds = async (loaded: LoadedPreset, plan: PlannedSound[], options: SoundOptions = {}): Promise<Sounds> => {
  const shared = { ...options, buffers: options.buffers ?? new Map<string, Promise<ArrayBuffer>>() }
  const bufferOf = (id: string) => soundfontBuffer(loaded, id, shared)
  const sounds: Sounds = {}
  for (const p of plan) {
    const credit = loaded.preset.soundfonts[p.choice.soundfont].credit
    sounds[p.key] = {
      soundfont: await bufferOf(p.choice.soundfont),
      preset: p.choice.program,
      ...(p.choice.bank ? { bank: p.choice.bank } : {}),
      ...(credit ? { credit } : {}),
    }
  }
  return sounds
}

export interface Program {
  bank: number
  program: number
  name: string
}

export const listPrograms = async (buffer: ArrayBuffer): Promise<Program[]> =>
  (await loadBank(buffer)).presets
    .filter((p) => !p.isGMGSDrum)
    .map((p) => ({ bank: p.bankMSB, program: p.program, name: p.name }))
    .sort((a, b) => a.program - b.program || a.bank - b.bank)

export const programName = (programs: Program[], choice: SoundChoice) =>
  programs.find((p) => p.program === choice.program && p.bank === (choice.bank ?? 0))?.name ?? programs.find((p) => p.program === choice.program)?.name ?? null

export const savePreset = async (loaded: LoadedPreset, file: string, sounds: Record<string, SoundChoice>) => {
  const soundfonts = Object.fromEntries(
    Object.entries(loaded.preset.soundfonts).map(([id, ref]) => [id, ref.path ? { ...ref, path: resolve(loaded.base, ref.path) } : ref]),
  )
  if (resolve(file) === loaded.file) Object.assign(soundfonts, loaded.preset.soundfonts)
  const keepName = loaded.file !== null && loaded.preset.name
  const preset: Preset = { ...(keepName ? { name: loaded.preset.name } : {}), soundfonts, sounds }
  checkPreset(preset, basename(file))
  await writeFile(file, `${JSON.stringify(preset, null, 2)}\n`)
  return { preset, name: preset.name ?? basename(file, '.json'), file: resolve(file), base: dirname(resolve(file)) } satisfies LoadedPreset
}
