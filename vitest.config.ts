import { defineConfig } from 'vitest/config'

export default defineConfig({
  resolve: {
    alias: [
      { find: /^plainscore$/, replacement: new URL('./src/index.ts', import.meta.url).pathname },
      { find: /^plainscore\/midi$/, replacement: new URL('./src/midi.ts', import.meta.url).pathname },
    ],
  },
})
