import type { CrmDatabase } from '../crm/store.mjs'
import type { Cipher } from '../crm/crypto.mjs'

export class AssessmentError extends Error {
  code: string
  status: number
  constructor(code: string, status?: number)
}

export function makeAccessCode(submissionId: string, secret: string): Promise<string>
export function accessCodeDigest(value: string, secret: string): Promise<string>
export function normalizeAccessCode(value: unknown): string | null
export function submitAssessment(
  db: CrmDatabase,
  cipher: Cipher,
  accessCodeSecret: string,
  payload: unknown,
  now?: () => number,
): Promise<{ access_code: string; submitted_at: number }>
export function resolveAssessment(
  db: CrmDatabase,
  cipher: Cipher,
  accessCodeSecret: string,
  accessCode: string,
  employee: { corp_id: string; user_id: string },
  now?: () => number,
): Promise<unknown>
export function handleStudentAssessmentRequest(
  request: Request,
  config: { db: CrmDatabase; cipher: Cipher; accessCodeSecret: string; allowedOrigin: string; remoteAddress?: string },
): Promise<Response>
