import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { basename, dirname, extname, join } from 'node:path'
import { parseArgs } from 'node:util'
import { BAR, DEFAULT_SEED, checkScore, render } from '../../index.ts'
import { toMidi } from '../../midi.ts'
import { encodeWav } from '../dsp/wav.ts'
import { credits, masterStems, RATE } from '../offline.ts'
import { formatReport } from '../report.ts'
import { renderStems, timeline } from '../stems.ts'
import { encodeWith } from './encode.ts'
import { bindPreset } from './presetBinding.ts'
import { builtinPresets, cacheDir, fetchSoundfont, isDownloaded, listPrograms, planSounds, presetSounds, programName, readPreset, soundfontBuffer, soundfontPath } from './presets.ts'

export const USAGE = `usage:
  plainscore render <file> -o out.mp3 [--preset p] [--piece id] [--variant v] [--seed n] [--passes n] [--loop] [--stems]
  plainscore mixer <file> [--preset p] [--piece id] [--variant v] [--port 4747] [-o out/name] [--open]
  plainscore sounds [<file>] [--preset p] [--piece id] [--variant v]
  plainscore sounds fetch [--preset p]
  plainscore sounds programs <soundfont> [--preset p]

-o picks the format: .mid (no sounds needed), .wav, .flac or .mp3 (flac and mp3 need ffmpeg).
--preset is a built-in name or a .json file. Without it, <score>.preset.json next to the
score is used when it exists, else the built-in "default". Soundfonts download on first use
into ~/.cache/plainscore; set PLAINSCORE_CACHE to keep them elsewhere.`

const OPTIONS = {
  preset: { type: 'string' },
  piece: { type: 'string' },
  variant: { type: 'string' },
  seed: { type: 'string' },
  passes: { type: 'string' },
  port: { type: 'string' },
  output: { type: 'string', short: 'o' },
  loop: { type: 'boolean' },
  stems: { type: 'boolean' },
  flac: { type: 'boolean' },
  mp3: { type: 'boolean' },
  open: { type: 'boolean' },
} as const

const AUDIO = ['wav', 'flac', 'mp3'] as const

const whole = (value: string | undefined, name: string) => {
  if (value === undefined) return undefined
  if (!/^\d+$/.test(value)) throw new Error(`--${name} takes a whole number`)
  return Number(value)
}

export const sectionTable = (r: ReturnType<typeof render>) => {
  const at = timeline(r)
  return {
    title: r.title,
    piece: r.piece.id,
    tempo: r.tempo,
    bars: r.bars,
    seconds: at(r.bars * BAR),
    sections: r.sections.map((s, i, all) => ({
      mark: s.mark,
      label: s.label,
      bar: s.bar,
      bars: (all[i + 1]?.bar ?? r.bars) - s.bar,
      start: at(s.bar * BAR),
      tonic: s.tonic,
      loudness: s.loudness,
    })),
  }
}

const outputOf = (output: string, values: { flac?: boolean; mp3?: boolean }) => {
  const ext = extname(output).slice(1).toLowerCase()
  if (ext === 'mid' || ext === 'midi') return { base: output, formats: ['mid'] }
  if ((AUDIO as readonly string[]).includes(ext)) return { base: output.slice(0, -ext.length - 1), formats: [ext] }
  if (ext) throw new Error(`-o ${basename(output)}: write .mid, .wav, .flac or .mp3`)
  return { base: output, formats: ['wav', ...(values.flac ? ['flac'] : []), ...(values.mp3 ? ['mp3'] : [])] }
}

const soundsCommand = async (rest: string[], values: Record<string, string | boolean | undefined>, print: (line: string) => void) => {
  const [what, arg] = rest
  const preset = values.preset as string | undefined
  if (what === 'fetch') {
    const loaded = await readPreset(preset)
    for (const id of Object.keys(loaded.preset.soundfonts)) print(`${id}: ${await fetchSoundfont(loaded, id, { print })}`)
    return
  }
  if (what === 'programs') {
    const loaded = await readPreset(preset)
    if (!arg) throw new Error(`sounds programs needs a soundfont: ${Object.keys(loaded.preset.soundfonts).join(', ')}`)
    for (const p of await listPrograms(await soundfontBuffer(loaded, arg, { print }))) print(`${String(p.bank).padStart(3)}:${String(p.program).padEnd(3)}  ${p.name}`)
    return
  }
  const loaded = await readPreset(preset, what)
  print(`preset "${loaded.name}"${loaded.file ? ` (${loaded.file})` : ' (built in)'}; built in: ${(await builtinPresets()).join(', ')}`)
  for (const [id, ref] of Object.entries(loaded.preset.soundfonts))
    print(`  ${id}  ${isDownloaded(loaded, id) ? soundfontPath(loaded, id) : `not downloaded yet, from ${ref.url}`}`)
  if (!what) return void print(`cache: ${cacheDir()}`)
  const score = checkScore(readFileSync(what, 'utf8'), basename(what))
  const r = render(score, (values.piece as string | undefined) ?? score.pieces[0].id, { variant: values.variant as string | undefined })
  const plan = planSounds(loaded, r)
  const names = new Map<string, Awaited<ReturnType<typeof listPrograms>>>()
  for (const id of new Set(plan.map((p) => p.choice.soundfont)))
    if (isDownloaded(loaded, id)) names.set(id, await listPrograms(await soundfontBuffer(loaded, id)))
  for (const p of plan) {
    const name = programName(names.get(p.choice.soundfont) ?? [], p.choice)
    print(`  ${p.key.padEnd(16)} ${p.choice.soundfont} ${p.choice.bank ?? 0}:${p.choice.program}${name ? ` ${name}` : ''}${p.from === 'gm' ? '  (General MIDI for ' + p.family + ')' : ''}`)
  }
}

export const main = async (argv: string[], print: (line: string) => void = console.log) => {
  const { positionals, values } = parseArgs({ args: argv, allowPositionals: true, options: OPTIONS })
  const [command, file] = positionals
  if (command === 'sounds') return soundsCommand(positionals.slice(1), values, print)
  if (command !== 'render' && command !== 'mixer') throw new Error(USAGE)
  if (!file) throw new Error(`${command} needs a score file\n${USAGE}`)
  const score = checkScore(readFileSync(file, 'utf8'), basename(file))
  const piece = values.piece ?? score.pieces[0].id
  if (command === 'mixer') {
    const binding = bindPreset(await readPreset(values.preset, file), { score: file, print })
    const { startMixer } = await import('./mixer.ts')
    const mixer = await startMixer({ file, sounds: binding.sounds, preset: binding, piece, variant: values.variant ?? null, port: whole(values.port, 'port'), out: values.output?.replace(/\.wav$/, ''), open: values.open })
    print(`mixer for ${basename(file)} at ${mixer.url}, preset "${binding.loaded.name}" — Ctrl-C to stop`)
    return mixer
  }
  if (!values.output) throw new Error(`render needs -o out.mp3 (or .mid, .wav, .flac)\n${USAGE}`)
  const { base, formats } = outputOf(values.output, values)
  const r = render(score, piece, { variant: values.variant, seed: whole(values.seed, 'seed') ?? DEFAULT_SEED, passes: whole(values.passes, 'passes'), perform: true })
  mkdirSync(dirname(base) || '.', { recursive: true })
  if (formats[0] === 'mid') {
    writeFileSync(base, toMidi(r))
    print(`wrote ${base}`)
    return null
  }
  const loaded = await readPreset(values.preset, file)
  const sounds = await presetSounds(loaded, planSounds(loaded, r), { print })
  const { stems } = await renderStems(r, sounds, RATE)
  const { audio, report } = masterStems(stems, r, RATE, { loop: values.loop, credits: await credits(r, sounds) })
  writeFileSync(`${base}.wav`, encodeWav(audio, RATE, 24))
  writeFileSync(`${base}.report.json`, `${JSON.stringify(report, null, 2)}\n`)
  const tags = { title: score.pieces.length > 1 ? r.piece.title : r.title || r.piece.title, artist: r.by, ...(score.pieces.length > 1 ? { album: r.title } : {}) }
  for (const f of formats) if (f === 'flac' || f === 'mp3') encodeWith(`${base}.wav`, `${base}.${f}`, tags, f)
  if (!formats.includes('wav')) rmSync(`${base}.wav`)
  if (values.stems) {
    mkdirSync(`${base}.stems`, { recursive: true })
    for (const stem of stems) writeFileSync(join(`${base}.stems`, `${stem.target}.wav`), encodeWav(stem.channels, RATE, 24))
    writeFileSync(`${base}.sections.json`, `${JSON.stringify({ ...sectionTable(r), stems: stems.map((s) => s.target) }, null, 2)}\n`)
  }
  print(formatReport(report))
  print(`wrote ${formats.map((f) => `${base}.${f}`).join(', ')}`)
  return report
}
