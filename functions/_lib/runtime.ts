import { assembleKnowledge, filesFor, type RuntimeMode } from '../../shared/runtime-knowledge-manifest.mjs'

const loaders = {
  student_reply: () => import('../_generated/student-knowledge'),
  product_consultation: () => import('../_generated/product-knowledge'),
  career_script: () => import('../_generated/career-knowledge'),
}

export async function knowledgeFor(mode: RuntimeMode, form: Record<string, unknown>) {
  const { default: bundle } = await loaders[mode]()
  if (bundle.mode !== mode) throw new Error('知识库入口不匹配')
  return assembleKnowledge(filesFor(mode, form), bundle.documents)
}
