import type { Rendering } from '../../index.ts'
import { type LoadedPreset, type Program, type SoundChoice, type SoundOptions, besideScore, isDownloaded, listPrograms, planSounds, presetSounds, programName, savePreset, soundfontBuffer } from './presets.ts'

type Played = Pick<Rendering, 'events' | 'instruments' | 'mix'>

export interface SoundInfo {
  key: string
  inst: string
  family: string
  soundfont: string
  bank: number
  program: number
  name: string | null
  from: 'preset' | 'gm'
  targets: string[]
}

export interface SoundfontInfo {
  id: string
  credit: string | null
  downloaded: boolean
  programs: Program[]
}

export const bindPreset = (initial: LoadedPreset, options: SoundOptions & { score: string }) => {
  let loaded = initial
  const buffers = new Map<string, Promise<ArrayBuffer>>()
  const saveTo = initial.file ?? besideScore(options.score)
  const sounds = (r: Played) => presetSounds(loaded, planSounds(loaded, r), { ...options, buffers })

  const programsOf = async (id: string) => {
    if (!isDownloaded(loaded, id, options.cache)) return []
    return listPrograms(await soundfontBuffer(loaded, id, { ...options, buffers }))
  }

  return {
    get loaded() {
      return loaded
    },
    saveTo,
    sounds,
    async describe(r: Played) {
      const names = new Map<string, Program[]>()
      for (const id of Object.keys(loaded.preset.soundfonts)) names.set(id, await programsOf(id))
      const list: SoundInfo[] = planSounds(loaded, r).map((p) => ({
        key: p.key,
        inst: p.inst,
        family: p.family,
        soundfont: p.choice.soundfont,
        bank: p.choice.bank ?? 0,
        program: p.choice.program,
        name: programName(names.get(p.choice.soundfont) ?? [], p.choice),
        from: p.from,
        targets: p.targets,
      }))
      return { sounds: list, preset: { name: loaded.name, file: saveTo } }
    },
    async soundfonts(): Promise<SoundfontInfo[]> {
      return Promise.all(
        Object.entries(loaded.preset.soundfonts).map(async ([id, ref]) => ({
          id,
          credit: ref.credit ?? null,
          downloaded: isDownloaded(loaded, id, options.cache),
          programs: await programsOf(id),
        })),
      )
    },
    async choose(r: Played, key: string, choice: SoundChoice | null) {
      const planned = planSounds(loaded, r).find((p) => p.key === key)
      if (!planned) throw new Error(`no instrument sounds as "${key}" in this piece`)
      if (choice) {
        const programs = await programsOf(choice.soundfont)
        if (!(choice.soundfont in loaded.preset.soundfonts)) throw new Error(`preset "${loaded.name}" has no soundfont "${choice.soundfont}"`)
        if (!programName(programs, choice)) throw new Error(`soundfont "${choice.soundfont}" has no program ${choice.bank ?? 0}:${choice.program}`)
      }
      const table = { ...loaded.preset.sounds }
      if (choice) table[key] = { soundfont: choice.soundfont, ...(choice.bank ? { bank: choice.bank } : {}), program: choice.program }
      else delete table[key]
      loaded = await savePreset(loaded, saveTo, table)
      return planned.targets
    },
  }
}

export type PresetBinding = ReturnType<typeof bindPreset>
