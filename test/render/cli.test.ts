import { execFileSync, spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { BasicSoundBank } from 'spessasynth_core'
import { decodeWav } from '../../src/render/dsp/wav.ts'
import { main } from '../../src/render/node/cli.ts'
import { encodeWith } from '../../src/render/node/encode.ts'

const SCORE = `score 0.3
title  Little
by     Tester
instruments
  piano  piano
piece t  Little Piece
  tempo  q = 120
  key    C major
  chords c
    C  C3 | E4 G4 C5
  part tune  piano mf
    | C4 q E4 q G4 q C5 q |
  form
    A  c  loudness -16
      tune
    B  c
      tune
`

const setup = () => {
  const dir = mkdtempSync(join(tmpdir(), 'plainscore-render-'))
  writeFileSync(join(dir, 'sample.sf2'), new Uint8Array(BasicSoundBank.getSampleSoundBankFile()))
  writeFileSync(join(dir, 'preset.json'), JSON.stringify({ soundfonts: { sample: { path: './sample.sf2', credit: 'saw by test' } } }))
  writeFileSync(join(dir, 'little.score'), SCORE)
  return dir
}

describe('plainscore render', () => {
  it('writes a 48 kHz 24-bit WAV, the report and the section table', async () => {
    const dir = setup()
    const out = join(dir, 'out', 'little')
    const log: string[] = []
    await main(['render', join(dir, 'little.score'), '--preset', join(dir, 'preset.json'), '-o', out, '--stems'], (s) => log.push(s))
    const wav = readFileSync(`${out}.wav`)
    expect(wav.readUInt16LE(34)).toBe(24)
    const { rate: r, channels } = decodeWav(new Uint8Array(wav))
    expect([r, channels.length]).toEqual([48000, 2])
    const report = JSON.parse(readFileSync(`${out}.report.json`, 'utf8'))
    expect(report.sections.map((s: { mark: string }) => s.mark)).toEqual(['A', 'B'])
    expect(report.credits).toEqual([{ sound: 'piano', credit: 'saw by test' }])
    const sections = JSON.parse(readFileSync(`${out}.sections.json`, 'utf8'))
    expect(sections.sections[1]).toMatchObject({ mark: 'B', bar: 1, start: expect.closeTo(2, 0) })
    expect(existsSync(join(`${out}.stems`, 'piano.wav'))).toBe(true)
    expect(log.join('\n')).toContain('integrated')
  })

  it('encodes an MP3 with the title and author', async () => {
    const dir = setup()
    const out = join(dir, 'little')
    await main(['render', join(dir, 'little.score'), '--preset', join(dir, 'preset.json'), '-o', out, '--mp3', '--flac'], () => {})
    const tags = execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format_tags=title,artist', '-of', 'json', `${out}.mp3`], { encoding: 'utf8' })
    expect(JSON.parse(tags).format.tags).toMatchObject({ title: 'Little', artist: 'Tester' })
    expect(existsSync(`${out}.flac`)).toBe(true)
  })

  it('takes the format from -o, and writes only that file and the report', async () => {
    const dir = setup()
    await main(['render', join(dir, 'little.score'), '--preset', join(dir, 'preset.json'), '-o', join(dir, 'little.mp3')], () => {})
    expect(readFileSync(join(dir, 'little.mp3')).subarray(0, 3).toString()).toBe('ID3')
    expect(existsSync(join(dir, 'little.wav'))).toBe(false)
    expect(existsSync(join(dir, 'little.report.json'))).toBe(true)
    await expect(main(['render', join(dir, 'little.score'), '-o', join(dir, 'little.ogg')], () => {})).rejects.toThrow('write .mid, .wav, .flac or .mp3')
  })

  it('writes MIDI without reading any preset', async () => {
    const dir = setup()
    const log: string[] = []
    await main(['render', join(dir, 'little.score'), '--preset', join(dir, 'missing.json'), '-o', join(dir, 'little.mid')], (s) => log.push(s))
    expect(readFileSync(join(dir, 'little.mid')).subarray(0, 4).toString()).toBe('MThd')
    expect(log).toEqual([`wrote ${join(dir, 'little.mid')}`])
  })

  it('asks for ffmpeg when it is not on the PATH', () => {
    const path = process.env.PATH
    process.env.PATH = mkdtempSync(join(tmpdir(), 'no-ffmpeg-'))
    try {
      expect(() => encodeWith('in.wav', 'out.mp3', { title: 'x', artist: '' }, 'mp3')).toThrow('--mp3 needs ffmpeg on the PATH')
    } finally {
      process.env.PATH = path
    }
  })

  it('explains its usage', async () => {
    await expect(main(['render'], () => {})).rejects.toThrow('usage')
    const dir = setup()
    await expect(main(['render', join(dir, 'little.score')], () => {})).rejects.toThrow('render needs -o out.mp3')
  })
})

describe('plainscore sounds', () => {
  it('lists the programs of a soundfont and the sound each instrument gets', async () => {
    const dir = setup()
    const log: string[] = []
    await main(['sounds', 'programs', 'sample', '--preset', join(dir, 'preset.json')], (s) => log.push(s))
    expect(log).toEqual(['  0:0    Saw Wave'])
    log.length = 0
    await main(['sounds', join(dir, 'little.score'), '--preset', join(dir, 'preset.json')], (s) => log.push(s))
    expect(log.at(-1)).toBe('  piano            sample 0:0 Saw Wave  (General MIDI for piano)')
  })
})

describe('one plainscore command', () => {
  const root = new URL('../..', import.meta.url)
  const run = (...args: string[]) => spawnSync(process.execPath, ['src/cli.ts', ...args], { cwd: root, encoding: 'utf8' })

  it('renders from the same command that checks', () => {
    const dir = setup()
    const out = run('render', join(dir, 'little.score'), '-o', join(dir, 'little.mid'))
    expect(out.stderr).toBe('')
    expect(out.stdout).toBe(`wrote ${join(dir, 'little.mid')}\n`)
    expect(readFileSync(join(dir, 'little.mid')).subarray(0, 4).toString()).toBe('MThd')
  })

  it('points agents to the guide, which holds the workflow, the examples and the grammar', () => {
    expect(run('--help').stdout.split('\n')[1]).toContain('plainscore guide')
    const guide = run('guide').stdout
    expect(guide).toContain('plainscore mixer song.score --open')
    expect(guide).toContain(`Bundled examples: ${join(fileURLToPath(root), 'examples')}/`)
    expect(guide).toContain('# score 0.3 grammar')
  })
})
