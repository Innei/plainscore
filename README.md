# plainscore

> A plain-text music score. One `.score` file reads like a composer's sketch, edits line by line, and compiles to ABC notation, MIDI, timed note events and mastered audio, with a local mixer page to tune it by ear. TypeScript, Node 20+.

![Manuscript paper and a fountain pen](docs/images/hero.jpg)

![song.score on the left; the sheet plainscore engraves from it on the right](docs/images/score-to-sheet.png)

<details>
<summary><code>song.score</code> as text</summary>

```
score 0.2

title   Evening Song
by      You

instruments
  piano  piano
  cello  cello

piece song  Evening Song
  tempo  q = 72
  key    G major

  chords verse  — bass | voicing
    G      G2 | B3 D4 G4
    D/F#   F#2 | A3 D4 F#4
    Em     E2 | B3 E4 G4
    C      C3 | C4 E4 G4

  part tune  piano  mf  overlap e  lead
    | B4 h   A4 q   G4 q | A4 w | G4 h   B4 h | C5 w |

  part comp  piano
    1    bass   w   >
    2    upper  q   soft
    3&   upper  e   softer

  part pad  cello  mp
    1    bass+8va  w

  part pedal
    1    Ped.

  form  loop
    A  verse
      tune, comp p, pad 80%, pedal
```

</details>

![The form of examples/bgm.score: each section row names the parts that play, and how loud](docs/images/form.png)

![One file, four outputs: check, events, ABC, MIDI](docs/images/outputs.png)

- Install: `pnpm add -D plainscore` (Node 20+), or run it with `npx plainscore`.
- CLI: `plainscore guide` prints the workflow and the whole grammar, for agents. `plainscore check|abc|midi|events|legend <file>`, `plainscore render <file> -o song.mp3` (or `.wav`, `.flac`, `.mid`), `plainscore mixer <file> --open`, `plainscore sounds`.
- API: `render(parseScore(text, file), piece, { variant, seed })`, then `toAbc(r)` or `toMidi(r)`.
- Staves follow `instruments`. The family (`piano harp violins violas cello bass flute oboe clarinet bassoon horn trumpet voice synth`) sets clef, MIDI program and pedal. A piano `lead` gets a Melody staff; `pizz.` gets its own staff.
- New in 0.2: sixteenth counts, chords shorter than a bar, hairpins, rit./accel./a tempo/fermata, and a `perform` block that shapes timing and touch like a pianist.
- New in 0.3: `pan` and `send` in the mix, a `space` (reverb) and a `master` block, and a `loudness` target per section, rendered by `plainscore render`.
- Not yet: meters other than 4/4, tuplets, ties across barlines, repeats with endings, imports, percussion.

## Docs

- [Guide](docs/guide.md): write, check, render, mix; presets and sounds. `plainscore guide` prints it with the grammar
- [Grammar](docs/grammar.md): every keyword of score 0.3, with examples
- [Legend](src/legend.ts): the legend a score can carry so readers need no docs; `plainscore legend`
- [llms.txt](llms.txt): this index, for agents

## Render and mix

```bash
npx plainscore render song.score -o song.mp3     # or .wav, .flac, .mid
npx plainscore mixer song.score --open
```

Audio is one stem per track from a soundfont, the score's `mix`, `space` and `master`, each section brought to its `loudness` target, and a true-peak limiter. The first audio render downloads MuseScore_General.sf3 (40 MB) into `~/.cache/plainscore`; `.flac` and `.mp3` need ffmpeg. A preset picks each instrument's sound; the mixer writes levels and targets back into the score and sounds into `song.preset.json`. See the [guide](docs/guide.md).

### The mixer on the web

The same page also builds as a static site that renders in the browser: drop in a `.score`, or open an example, and mix it with the samples in [`sounds/`](sounds/); MuseScore_General.sf3 is fetched only for instruments they don't cover. Nothing is uploaded. The samples are Salamander Grand Piano (CC BY 3.0) and VSCO 2 CE strings and harp (CC0); `node scripts/bake-samples.ts <dir>` rebuilds them from the source WAVs and `sprites.json`. The CLI and the local mixer don't use them.

```bash
pnpm site:assets   # copies the samples and examples into site-public/ and downloads MuseScore_General.sf3 (40 MB)
pnpm dev:site      # or build:site, which writes site/
```

`.github/workflows/pages.yml` publishes it to GitHub Pages on every push to `main`. The site saves by download, or in place in Chrome and Edge, and exports WAV only.

## Examples

- [bgm.score](examples/bgm.score): two pieces with variants, loop, ad lib. and mix
- [road.score](examples/road.score): a full single for piano, harp and strings
- [ma.score](examples/ma.score): 間 Ma, a piano single in D with strings and harp, mixed and mastered in the score; `npx plainscore render examples/ma.score -o examples/out/ma.mp3`

## API

- [plainscore](src/index.ts): `parseScore`, `render`, `checkScore`, `layout`, `seeded`
- [plainscore/abc](src/abc/index.ts): `toAbc(rendering)`, ABC for abcjs 6
- [plainscore/midi](src/midi.ts): `toMidi(rendering)`, SMF type 1, 480 PPQ, pedal as CC64
- [plainscore/legend](src/legend.ts): `LEGEND`
- [plainscore/render](src/render/index.ts): `renderOffline(text, sounds)`, `createSession`, the DSP, in Node or the browser
- [plainscore/render/node](src/render/node/index.ts): `readPreset`, `planSounds`, `presetSounds`, `startMixer`
- [plainscore/render/live](src/render/live.ts): `liveGraph(ctx, rendering)`, a WebAudio graph that matches the offline mix

## Optional

- [Fixtures](fixtures): expected ABC, MIDI and events for the examples; run `pnpm test -u` after an intended change
- [package.json](package.json): `pnpm test`, `pnpm typecheck`, `pnpm build`
- [License](LICENSE): MIT
