import type { Cipher } from '../crm/crypto.mjs'
import type { CrmDatabase } from '../crm/store.mjs'
export function deliveryRequest(body: Record<string, unknown>, services: {
  db: CrmDatabase
  cipher: Cipher
  secret: string
  resolve: (code: string) => Promise<unknown>
  generate: (form: Record<string, unknown>, action: 'reanalyze' | 'shorter' | 'warmer' | 'professional', script: string) => Promise<Record<string, unknown>>
}): Promise<Record<string, unknown>>
