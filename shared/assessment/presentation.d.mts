export type PresentationPage={id:string;title:string;subtitle:string;rows:string[][]}
export type Presentation={version:string;pages:PresentationPage[]}
export const PRESENTATION_VERSION:string
export const PAGE_IDS:string[]
export function buildPresentation(profile:Record<string,string|undefined>,scores:Record<string,Record<string,number>>):Presentation
export function normalizePresentation(input:unknown):Presentation|null
