import type { Draft } from './CareerDeliveryPanel'

export type ExportKind = 'PDF'|'PPTX'|'TXT'

function wrap(text:string, width:number) {
  const lines:string[] = []
  for(const paragraph of text.split('\n')) {
    let line = ''
    let used = 0
    for(const char of paragraph) {
      const size = char.charCodeAt(0)<128 ? 0.62 : 1
      if (used + size > width) {lines.push(line); line='';used=0}
      line += char
      used += size
    }
    lines.push(line)
  }
  return lines
}

export function slidePages(draft:Draft) {
  if(draft.slides?.length) return draft.slides
  const {name,school,major,grade}=draft.profile
  const slides=[{title:name+'的职业规划',body:[school,major,grade].join(' · ')}]
  for(const section of draft.sections) {
    const lines=wrap(section.body,36)
    for(let start=0;start<lines.length;start+=8) {
      slides.push({title:section.title+(start?'（续）':''),body:lines.slice(start,start+8).join('\n')})
    }
  }
  if(draft.source) slides.push({title:'资料来源',body:draft.source})
  return slides
}

async function presentation(draft:Draft,name:string) {
  const {default:PptxGenJS}=await import('pptxgenjs')
  const deck=new PptxGenJS()
  deck.layout='LAYOUT_WIDE'
  deck.author='得聘'
  for(const [i,page] of slidePages(draft).entries()){
    const slide=deck.addSlide()
    slide.background={color:'F6F8FC'}
    const font={fontFace:'Microsoft YaHei',margin:0,fit:'shrink' as const}
    slide.addText('得聘    /    职业规划', {...font,x:0.8,y:0.52,w:10,h:0.35,color:'1265DA',fontSize:15,bold:true})
    slide.addText(page.title,{...font,x:0.8,y:1.15,w:11.7,h:0.85,fontSize:32,bold:true,color:'171B23'})
    slide.addText(page.body,{...font,x:0.8,y:2.3,w:11.7,h:4.4,fontSize:20,lineSpacingMultiple:1.25,color:'384451',valign:'top'})
    slide.addText(String(i+1),{...font,x:11.6,y:6.9,w:0.9,h:0.28,align:'right',fontSize:12,color:'667080'})
  }
  await deck.writeFile({fileName:name+'.pptx',compression:true})
}

async function pdf(draft:Draft,name:string) {
  const {jsPDF}=await import('jspdf')
  await document.fonts.ready
  const doc=new jsPDF({unit:'pt',format:'a4',compress:true})
  const canvas=document.createElement('canvas')
  canvas.width=1654
  canvas.height=2338
  const ctx=canvas.getContext('2d')!
  ctx.scale(2,2)
  let y=0
  let count=0
  const draw=(value:string,size:number,weight=400,color='#293443')=>{
    ctx.fillStyle=color
    ctx.font=weight+' '+size+'px system-ui,"PingFang SC","Microsoft YaHei",sans-serif'
    ctx.fillText(value,62,y,701)
  }
  function start(){
    count++
    ctx.fillStyle='#fff';ctx.fillRect(0,0,827,1169)
    y=62;draw('得聘    /    职业规划                                        '+count,16,600,'#1265da')
    y=125
  }
  function end(){
    if(count>1)doc.addPage()
    doc.addImage(canvas.toDataURL('image/jpeg',0.95),'JPEG',0,0,doc.internal.pageSize.width,doc.internal.pageSize.height)
  }
  start()
  draw(draft.profile.name+'的职业规划',32,700)
  y+=58
  for(const chapter of draft.source ? [...draft.sections,{title:'资料来源',body:draft.source}] : draft.sections){
    if(y>990){end();start()}
    draw(chapter.title,23,600,'#172134')
    y+=42
    for(const line of wrap(chapter.body,36)){
      if(y>1100){end();start()}
      draw(line,18)
      y+=30
    }
    y+=29
  }
  end()
  doc.save(name+'.pdf')
}

export async function exportFile(draft:Draft,kind:ExportKind) {
  const name=draft.profile.name.replace(/[\\/:*?"<>|]/g,'_')+'-职业规划'
  if(kind==='PPTX'&&draft.presentation){const {exportEditablePresentation}=await import('./presentation/export');return exportEditablePresentation(draft.presentation,name)}
  if(kind==='PPTX')return presentation(draft,name)
  if(kind==='PDF')return pdf(draft,name)
  const url=URL.createObjectURL(new Blob(['\uFEFF',draft.script],{type:'text/plain;charset=utf-8'}))
  const a=document.createElement('a')
  a.href=url
  a.download=name+'-'+draft.duration+'分钟逐字稿.txt'
  a.click()
  setTimeout(()=>URL.revokeObjectURL(url),30000)
}
