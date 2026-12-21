export type ReportDimension = { code:string; name:string; meaning:string; focus:string; score:number; reading:string }
export type ReportGroup = {
  section:'RIASEC'|'BIG5'|'VALUES'; id:string; title:string; model:string; count:string
  intro:string; summaryTitle:string; accent:string; tint:string; items:ReportDimension[]
  highScore:number; highNames:string[]; overview:string; summary:string
}
export type AssessmentReport = {
  version:string; scoreVersion:string; profile:{name:string; major:string; grade:string}
  completion:number; total:number; scale:string; groups:ReportGroup[]
}
export const REPORT_TEMPLATE_VERSION: string
export const REPORT_SCORE_VERSION: string
export const REPORT_SCALE: string
export function buildAssessmentReport(record:{
  profile:{name?:string; major?:string; grade?:string}
  result:{version:string; scores:Record<string,Record<string,number>>}
  answers?:Record<string,number>
}): AssessmentReport
