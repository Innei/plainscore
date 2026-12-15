import { describe, expect, it } from 'vitest'
import { parseSoundValue, soundLabel, soundOptions, soundValue, soundsOf } from './sounds.ts'
import type { MixerState, SoundInfo, SoundfontInfo } from './types.ts'

const sound = (patch: Partial<SoundInfo> = {}): SoundInfo => ({ key: 'piano', inst: 'piano', family: 'piano', soundfont: 'msg', bank: 0, program: 0, name: 'Grand Piano', from: 'gm', targets: ['tune'], ...patch })
const font = (id: string, downloaded = true): SoundfontInfo => ({ id, credit: null, downloaded, programs: downloaded ? [{ bank: 0, program: 0, name: 'Grand Piano' }, { bank: 8, program: 0, name: 'Mellow Grand Piano' }] : [] })

describe('sound picker values', () => {
  it('round-trips a choice and leaves bank 0 out', () => {
    expect(parseSoundValue(soundValue({ soundfont: 'msg', bank: 8, program: 0 }))).toEqual({ soundfont: 'msg', bank: 8, program: 0 })
    expect(parseSoundValue(soundValue({ soundfont: 'msg', bank: 0, program: 48 }))).toEqual({ soundfont: 'msg', program: 48 })
    expect(parseSoundValue('default')).toBeNull()
  })

  it('lists one flat soundfont, groups several, and skips what is not downloaded', () => {
    expect(soundOptions([font('msg'), font('far', false)], sound())).toEqual([
      { value: 'msg|0|0', label: '0  Grand Piano' },
      { value: 'msg|8|0', label: '0.8  Mellow Grand Piano' },
    ])
    expect(soundOptions([font('a'), font('b')], sound()).map((o) => o.label)).toEqual(['a', 'b'])
  })

  it('offers the General MIDI default back once the preset names a sound', () => {
    expect(soundOptions([font('msg')], sound({ from: 'preset' }))[0]).toEqual({ value: 'default', label: 'General MIDI for piano' })
  })

  it('labels a stem by articulation when one instrument plays it, by key when several do', () => {
    const arco = sound({ key: 'strings', inst: 'strings' })
    const pizz = sound({ key: 'strings pizz.', inst: 'strings' })
    expect([soundLabel([arco, pizz], arco), soundLabel([arco, pizz], pizz)]).toEqual(['arco', 'pizz.'])
    expect(soundLabel([arco], arco)).toBe('Sound')
    expect(soundLabel([arco, sound()], arco)).toBe('strings')
  })

  it('finds the sounds that play in a stem', () => {
    const state = { sounds: [sound(), sound({ key: 'harp', targets: ['harp', 'tune'] })] } as MixerState
    expect(soundsOf(state, 'tune').map((s) => s.key)).toEqual(['piano', 'harp'])
    expect(soundsOf({} as MixerState, 'tune')).toEqual([])
  })
})
