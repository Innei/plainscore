import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const root = new URL('..', import.meta.url)

export const guide = () => {
  const read = (path: string) => readFileSync(new URL(path, root), 'utf8').trimEnd()
  return `${read('docs/guide.md')}\n\nBundled examples: ${fileURLToPath(new URL('examples/', root))}\n\n${read('docs/grammar.md')}\n`
}
