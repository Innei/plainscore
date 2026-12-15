import type { MixerState, SoundChoice, SoundInfo, SoundfontInfo } from './types.ts'

export const DEFAULT_VALUE = 'default'

export const soundValue = (s: Pick<SoundInfo, 'soundfont' | 'bank' | 'program'>) => `${s.soundfont}|${s.bank}|${s.program}`

export const parseSoundValue = (value: string): SoundChoice | null => {
  if (value === DEFAULT_VALUE) return null
  const [soundfont, bank, program] = value.split('|')
  return { soundfont, ...(Number(bank) ? { bank: Number(bank) } : {}), program: Number(program) }
}

export const programLabel = (p: { bank: number; program: number; name: string | null }) => `${p.program}${p.bank ? `.${p.bank}` : ''}  ${p.name ?? '—'}`

export const soundLabel = (all: SoundInfo[], sound: SoundInfo) => {
  if (all.length === 1) return 'Sound'
  if (all.some((s) => s.inst !== sound.inst)) return sound.key
  return sound.key === sound.inst ? 'arco' : sound.key.slice(sound.inst.length + 1)
}

export const soundsOf = (state: MixerState, target: string) => (state.sounds ?? []).filter((s) => s.targets.includes(target))

export const soundOptions = (fonts: SoundfontInfo[], sound: SoundInfo) => {
  const usable = fonts.filter((f) => f.downloaded && f.programs.length)
  const optionsOf = (f: SoundfontInfo) => f.programs.map((p) => ({ value: soundValue({ soundfont: f.id, ...p }), label: programLabel(p) }))
  const reset = sound.from === 'preset' ? [{ value: DEFAULT_VALUE, label: `General MIDI for ${sound.family}` }] : []
  if (usable.length === 1) return [...reset, ...optionsOf(usable[0])]
  return [...reset, ...usable.map((f) => ({ label: f.id, options: optionsOf(f) }))]
}
