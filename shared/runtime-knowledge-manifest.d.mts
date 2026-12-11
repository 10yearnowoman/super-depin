export type RuntimeMode = 'student_reply' | 'product_consultation' | 'career_script'
export function filesFor(mode: RuntimeMode, form?: Record<string, unknown>): string[]
export function assembleKnowledge(files: string[], documents: Record<string, string>): {files:string[], text:string}
