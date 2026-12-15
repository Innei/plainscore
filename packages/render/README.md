# plainscore-render

Renders a [plainscore](https://github.com/Innei/plainscore) `.score` to MIDI, or to mastered audio: one stem per mix target from a SoundFont, the score's `mix`, `space` and `master`, each section brought to its `loudness` target, and a true-peak limiter. The same mix runs live in the browser.

```bash
npx plainscore-render render song.score -o song.mp3     # or .wav, .flac, .mid
npx plainscore-render mixer song.score --open
```

`-o` picks the format. `.mid` needs no sounds. `.wav` is 48 kHz, 24-bit; `.flac` and `.mp3` are encoded from it with ffmpeg. Audio also writes `song.report.json`, and `--stems` writes one WAV per stem. `render` prints integrated loudness, true peak, each section's target, gain and measured loudness, and any hole at a section seam.

`mixer` serves a local page to audition stems, move faders, pan, sends, the room and the master, set section targets, measure, and write the changes back into the score. It shows the diff first and touches only those lines. Open a track to pick its sound from the soundfont; the choice is saved in the preset, never in the score.

## Presets

A preset says which sound each instrument plays: a soundfont (downloaded once and checked against its SHA-256, or a local file) and a bank and program in it.

```json
{
  "name": "warm",
  "soundfonts": {
    "musescore": { "url": "https://…/MuseScore_General.sf3", "sha256": "5b85…6fa3" },
    "mine": { "path": "./Upright.sf2" }
  },
  "sounds": {
    "piano": { "soundfont": "mine", "program": 0 },
    "violins": { "soundfont": "musescore", "program": 49 },
    "violins pizz.": { "soundfont": "musescore", "program": 45 }
  }
}
```

Keys are an instrument's name from the score, or a family (`piano harp violins violas cello bass flute oboe clarinet bassoon horn trumpet voice synth`), with the articulation after a space. An instrument is looked up by its name, then by its family; one the preset does not name plays its family's General MIDI program from the first soundfont, so a preset only lists what it changes.

`--preset` takes a built-in name or a `.json` path. Without it, `song.preset.json` next to `song.score` is used when it exists, else the built-in `default`, which is MuseScore_General.sf3 (MIT, 40 MB). The mixer writes its choices to the preset file it was given, or to `song.preset.json` when it started from a built-in.

```bash
npx plainscore-render sounds song.score          # the soundfonts, whether they are downloaded, and the sound each instrument gets
npx plainscore-render sounds fetch               # download now, for CI or offline work
npx plainscore-render sounds programs musescore  # every bank:program in a soundfont, to write a preset from
```

Soundfonts are cached in `~/.cache/plainscore` (`$XDG_CACHE_HOME/plainscore` when set, or `PLAINSCORE_CACHE`).

From code: `renderOffline(text, sounds)` in Node or the browser; in Node, `readPreset`, `planSounds` and `presetSounds` from `plainscore-render/node` turn a preset into those sounds. `liveGraph(ctx, rendering)` from `plainscore-render/live` builds a WebAudio graph that matches the offline mix.

## The mixer on the web

The same page also builds as a static site that renders in the browser: drop in a `.score`, or open an example, and mix it with the samples in [`sounds/`](sounds/); MuseScore_General.sf3 is fetched only for instruments they don't cover. Nothing is uploaded. The samples are Salamander Grand Piano (CC BY 3.0) and VSCO 2 CE strings and harp (CC0); `node scripts/bake-samples.ts <dir>` rebuilds them from the source WAVs and `sprites.json`. The CLI and the local mixer don't use them.

```bash
pnpm -C packages/render site:assets   # copies the samples and examples into site-public/ and downloads MuseScore_General.sf3 (40 MB)
pnpm -C packages/render dev:site      # or build:site, which writes site/
```

`.github/workflows/pages.yml` publishes it to GitHub Pages on every push to `main`. The site saves by download, or in place in Chrome and Edge, and exports WAV only.
