import { assembleKnowledge, filesFor } from '../shared/runtime-knowledge-manifest.mjs'
import { readDocuments } from '../scripts/knowledge-source.mjs'

export async function loadKnowledge(mode, form) {
  const files = filesFor(mode, form)
  return assembleKnowledge(files, await readDocuments(files))
}
