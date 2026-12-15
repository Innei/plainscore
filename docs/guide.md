# plainscore guide

plainscore is one CLI for a plain-text music score. Write a `.score`, check it, export MIDI or mastered audio, and open a local mixer page where a person listens and adjusts it. `plainscore guide` prints this page, the path of the bundled examples and the whole grammar.

## Workflow

1. Write `song.score` by the grammar below. Start from a bundled example: `bgm.score` has two pieces with variants and a loop, `road.score` is a full single for piano, harp and strings, `ma.score` is a piano single with strings and harp, mixed and mastered in the score.
2. `plainscore check song.score` prints `ok` and the piece ids, or the line and what is wrong with it. Fix it and check again.
3. `plainscore render song.score -o song.mp3` renders the first piece. `-o` picks the format: `.mid` needs nothing else; `.wav` (48 kHz, 24-bit), `.flac` and `.mp3` render every instrument from a soundfont. The first audio render downloads MuseScore_General.sf3 (40 MB) into `~/.cache/plainscore`. `.flac` and `.mp3` need ffmpeg on the PATH. Audio also writes `song.report.json` and prints each section's target and measured loudness and any hole at a section seam.
4. `plainscore mixer song.score --open` serves the mixer at http://127.0.0.1:4747 and opens it in the browser. It runs until Ctrl-C, so start it in the background and give the person the URL. There they play the stems, set level, pan and send per track, the room and the master, drag each section's loudness target, and pick each instrument's sound. Levels, targets, room and master are written back into `song.score` after a diff; sounds go to `song.preset.json`. `--port` picks another port; `-o out/name` sets where its Export writes.
5. `plainscore sounds song.score` lists the sound each instrument gets. `plainscore sounds programs musescore` lists every bank and program in the soundfont, to write a preset from.

`render`, `mixer`, `midi`, `events` and `abc` take `--piece id` (default: the first piece) and `--variant name`. `render` also takes `--loop` (fold the tail onto the start for a seamless loop) and `--stems` (one WAV per track and a section table).

## Presets

A preset says which sound each instrument plays: a soundfont, downloaded once and checked against its SHA-256 or read from a local path, and a bank and program in it.

```json
{
  "soundfonts": {
    "musescore": { "url": "https://ftp.osuosl.org/pub/musescore/soundfont/MuseScore_General/MuseScore_General.sf3", "sha256": "5b85b6c2c61d10b2b91cddd41efcce7b25cd31c8271d511c73afafbef20b6fa3" },
    "mine": { "path": "./Upright.sf2" }
  },
  "sounds": {
    "piano": { "soundfont": "mine", "program": 0 },
    "violins": { "soundfont": "musescore", "bank": 20, "program": 49 },
    "violins pizz.": { "soundfont": "musescore", "program": 45 }
  }
}
```

- A key is an instrument's name from the score, or a family, with the articulation after a space. An instrument is looked up by its name, then by its family.
- An instrument the preset does not name plays its family's General MIDI program from the first soundfont, so a preset lists only what it changes.
- `--preset` takes a built-in name or a `.json` path. Without it, `song.preset.json` next to `song.score` is used when it exists, else the built-in `default` (MuseScore_General.sf3, MIT).
- The mixer saves a pick to the preset file it was given, or to `song.preset.json` when it started from a built-in. A pick never changes the score.
- `plainscore sounds fetch` downloads a preset's soundfonts ahead of time. `PLAINSCORE_CACHE` or `XDG_CACHE_HOME` moves the cache.
