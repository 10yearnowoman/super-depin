export function advisorInstruction(mode: 'student_reply' | 'product_consultation', form: Record<string, unknown>, knowledge: {text:string}): string
export function planningService<T extends {facts_used:string[], internal_analysis:object}>(form:Record<string,unknown>, knowledge:{text:string}, result:T): T
export function advisorInput(mode:'student_reply' | 'product_consultation', brain:import('./sales.mjs').Brain, studentMessage:unknown): Record<string, unknown>
