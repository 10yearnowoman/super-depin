import type { PagesFunction } from '../types'
import { json, methodNotAllowed, options, sameOrigin, originError } from '../_lib/http'
import { knowledgeFor } from '../_lib/runtime'
import { modelFor } from '../_lib/agent-engine'
import { buildMeta } from '../_generated/build-meta'
import { loadWorkbenchCatalog } from '../_lib/sales-catalog'

export const onRequest: PagesFunction = async (context) => {
  if (context.request.method === 'OPTIONS') return options(context)
  if (context.request.method !== 'GET') return methodNotAllowed(context)
  if (!sameOrigin(context.request, context.env)) return originError(context)

  const knowledge = knowledgeFor('student_reply')
  const catalog = await loadWorkbenchCatalog(context.env)
  const buildCommit = context.env.BUILD_VERSION || buildMeta.commit
  return json(context.request, context.env, 200, {
    ok: true,
    runtime: 'cloudflare-pages-functions',
    demo_mode: !Boolean(context.env.DEEPSEEK_API_KEY),
    deepseek_configured: Boolean(context.env.DEEPSEEK_API_KEY),
    model: modelFor(context.env),
    model_call_made: false,
    runtime_knowledge_files: knowledge.files.length,
    build_commit: buildCommit,
    build_source: context.env.BUILD_VERSION ? 'pages-env' : buildMeta.source,
    catalog_status: catalog.status,
    private_jobs_loaded: catalog.jobs.length,
    industry_templates_loaded: catalog.templates.length,
    industry_templates_status: catalog.templatesStatus,
  })
}
