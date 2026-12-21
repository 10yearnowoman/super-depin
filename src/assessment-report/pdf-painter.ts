import type { jsPDF as PdfDoc } from 'jspdf'
import manifest from './fonts/manifest.json'

export const S=595.28/827
export type Alignment='left'|'center'|'right'
type Family=keyof typeof manifest
type Operation=(doc:PdfDoc)=>void
const familyName=(family:Family)=>'DepinReport'+family
// Sorted, disjoint Unicode intervals; binary lookup avoids a linear scan for every glyph.
function covers(family:Family,point:number){
  const rows=manifest[family].ranges
  let low=0,high=rows.length-1
  while(low<=high){const mid=(low+high)>>1,[a,b]=rows[mid];if(point<a)high=mid-1;else if(point>b)low=mid+1;else return true}
  return false
}
function runs(value:string,weight:number){
  const primary:Family=weight>=550?'bold':'regular'
  const result:Array<{family:Family;text:string}>=[]
  for(const c of value.replace(/[\r\t]/g,' ').replace(/[\u0000-\u001f]/g,'')){
    const point=c.codePointAt(0)!
    const family=covers(primary,point)?primary:covers('regular',point)?'regular':covers('extended',point)?'extended':null
    if(!family)throw new Error('assessment_pdf_unsupported_character')
    const last=result.at(-1)
    if(last?.family===family)last.text+=c;else result.push({family,text:c})
  }
  return result
}
const fontCache=new Map<Family,Promise<string>>()
function fontBytes(family:Family){
  const existing=fontCache.get(family);if(existing)return existing
  const promise=(async()=>{
    const abort=new AbortController(),timer=setTimeout(()=>abort.abort(),25000)
    try{
      const parts=await Promise.all(manifest[family].files.map(async file=>{
        const response=await fetch('/assets/assessment-report-fonts/'+file,{signal:abort.signal})
        if(!response.ok)throw new Error('assessment_pdf_font_load_failed')
        return response.arrayBuffer()
      }))
      const stream=new Blob(parts).stream().pipeThrough(new DecompressionStream('gzip'))
      const bytes=new Uint8Array(await new Response(stream).arrayBuffer())
      if(bytes.length!==manifest[family].bytes)throw new Error('assessment_pdf_font_incomplete')
      let binary='';for(let i=0;i<bytes.length;i+=16384)binary+=String.fromCharCode(...bytes.subarray(i,i+16384))
      return binary
    }finally{clearTimeout(timer);abort.abort()}
  })()
  fontCache.set(family,promise);promise.catch(()=>fontCache.delete(family));return promise
}
export async function installFonts(doc:PdfDoc,strings:string[]){
  const families:Family[]=['regular','bold']
  for(const value of strings){
    for(const run of runs(value.replace(/\n/g,''),400))if(!families.includes(run.family))families.push(run.family)
  }
  const binaries=await Promise.all(families.map(fontBytes))
  for(const [i,family] of families.entries()){
    const file=familyName(family)+'.ttf'
    doc.addFileToVFS(file,binaries[i]);doc.addFont(file,familyName(family),'normal','Identity-H')
  }
}
export class Painter {
  operations:Operation[]=[]
  constructor(readonly doc:PdfDoc){}
  private width(text:string,family:Family,size:number){
    this.doc.setFont(familyName(family),'normal');this.doc.setFontSize(size*S);return this.doc.getTextWidth(text)/S
  }
  measure(value:string,size:number,weight=400){return runs(value,weight).reduce((w,run)=>w+this.width(run.text,run.family,size),0)}
  draw(value:string,x:number,y:number,size:number,weight:number,color:string,align:Alignment){
    const pieces=runs(value,weight).map(run=>({...run,width:this.width(run.text,run.family,size)}))
    const width=pieces.reduce((sum,r)=>sum+r.width,0)
    let at=x-(align==='right'?width:align==='center'?width/2:0)
    for(const piece of pieces){
      const px=at
      this.operations.push(doc=>{
        doc.setFont(familyName(piece.family),'normal');doc.setFontSize(size*S);doc.setTextColor(color)
        doc.text(piece.text,px*S,y*S,{baseline:'top'})
      })
      at+=piece.width
    }
  }
  flush(){for(const operation of this.operations)operation(this.doc);this.operations=[]}
}
