import type { Master, Mix, MixRowValue, MixSetting, Space } from 'plainscore'
import type { Report } from '../../../src/render/report.ts'

export type { Master, Mix, MixRowValue, MixSetting, Report, Space }

export interface Edits {
  mix: Record<string, MixRowValue>
  space: Space
  master: Master
  loudness: Record<string, number | null>
}

export interface Section {
  mark: string
  label: string
  start: number
  end: number
  tonic: string
  keyChange: boolean
  parts: string[]
}

export interface StemInfo {
  index: number
  target: string
  kind: 'instrument' | 'part'
  insts: string[]
}

export interface Curve {
  step: number
  window: number
  values: number[]
}

export interface Lane {
  target: string
  spans: [number, number][]
}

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

export interface SoundChoice {
  soundfont: string
  bank?: number
  program: number
}

export interface SoundfontInfo {
  id: string
  credit: string | null
  downloaded: boolean
  programs: { bank: number; program: number; name: string }[]
}

export interface MixerState {
  file: string
  version: number
  title: string
  piece: { id: string; title: string }
  variant: string | null
  tempo: number
  bars: number
  sections: Section[]
  stems: StemInfo[]
  edits: Edits
  mix: Mix
  partInst: Record<string, string>
  report: Report
  curve: Curve
  lanes: Lane[]
  text: string
  sounds?: SoundInfo[]
  preset?: { name: string; file: string }
}

export interface View {
  report: Report
  comp: number[]
  gain: number
}
