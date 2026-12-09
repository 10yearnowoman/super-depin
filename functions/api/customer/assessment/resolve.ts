import type { PagesFunction } from '../../../types'
import { resolveAssessmentForAgent } from '../../../_lib/assessment-resolve'

export const onRequest: PagesFunction = async ({ request, env }) => resolveAssessmentForAgent(request, env)
