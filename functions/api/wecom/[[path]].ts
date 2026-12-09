import type {PagesFunction} from '../../types'
import {customerRoute} from '../../_lib/customer-runtime'
export const onRequest:PagesFunction=ctx=>customerRoute(ctx.request,ctx.env)
