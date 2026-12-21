import type { AssessmentReport, ReportDimension, ReportGroup } from '../../shared/assessment/report-model.mjs'
import { LOGO_URL } from './assets'

// Keep the existing jsPDF + Canvas export strategy; all rendering is local.
// Canvas is reused for all four pages and released after export.
const W=827, H=1169, M=46, INNER=W-2*M, BOTTOM=H-40
const TEXT='#1a1a18', SECONDARY='#565852', RULE='#e5e6e2'
const FONT='"PingFang SC","Microsoft YaHei","Noto Sans CJK SC",system-ui,sans-serif'
const delay=(ms:number)=>new Promise<void>(resolve=>setTimeout(resolve,ms))

function bounded<T>(promise:PromiseLike<T>, ms:number, message:string):Promise<T> {
  return new Promise((resolve,reject)=>{
    const timer=setTimeout(()=>reject(new Error(message)),ms)
    Promise.resolve(promise).then(value=>{clearTimeout(timer);resolve(value)},error=>{clearTimeout(timer);reject(error)})
  })
}

function font(ctx:CanvasRenderingContext2D,size:number,weight=400) {
  ctx.font=weight+' '+size+'px '+FONT
}
// Treat score decimals (including their unit) as one token so 83.3 never
// breaks across lines in a Chinese paragraph.
const tokens=(value:string)=>value.match(/\d+(?:\.\d+)?(?: ?分)?|[^\d]/gu)??[]
function lines(ctx:CanvasRenderingContext2D,value:string,width:number,size:number,weight=400):string[] {
  font(ctx,size,weight)
  const result:string[]=[]
  for(const paragraph of value.replace(/\r\n?/g,'\n').split('\n')) {
    let line=''
    // Never loop on characters wider than a column; input lengths are bounded.
    for(const ch of tokens(paragraph)) {
      if(line && ctx.measureText(line+ch).width>width){
        // Keep Chinese closing punctuation with preceding text and opening
        // punctuation with the following text instead of orphaning a glyph.
        const chars=tokens(line)
        const closing=/^[，。！？；：、）》】」』％,.!?;:]$/u.test(ch)
        const opening=/[（《【「『(]/u.test(chars.at(-1)??'')
        const moved=closing?Math.min(3,chars.length-1):opening&&chars.length>1?1:0
        if(moved){const tail=chars.splice(-moved).join('');result.push(chars.join(''));line=tail}
        else{result.push(line);line=''}
      }
      line+=ch
    }
    result.push(line)
  }
  return result
}
function text(ctx:CanvasRenderingContext2D,value:string,x:number,y:number,size:number,weight=400,color=TEXT,align:CanvasTextAlign='left') {
  font(ctx,size,weight);ctx.fillStyle=color;ctx.textAlign=align;ctx.textBaseline='top';ctx.fillText(value,x,y)
}
function paragraph(ctx:CanvasRenderingContext2D,value:string,x:number,y:number,width:number,size:number,leading:number,weight=400,color=TEXT) {
  const rows=lines(ctx,value,width,size,weight)
  rows.forEach((line,i)=>text(ctx,line,x,y+i*leading,size,weight,color))
  return y+rows.length*leading
}
function box(ctx:CanvasRenderingContext2D,x:number,y:number,w:number,h:number,r:number,color:string) {
  ctx.fillStyle=color
  if(typeof ctx.roundRect==='function'){ctx.beginPath();ctx.roundRect(x,y,w,h,r);ctx.fill()}
  else ctx.fillRect(x,y,w,h)
}
function rule(ctx:CanvasRenderingContext2D,x:number,y:number,w:number,color=RULE) {
  ctx.fillStyle=color;ctx.fillRect(x,y,w,1)
}
function header(ctx:CanvasRenderingContext2D,logo:HTMLImageElement,overview=false) {
  ctx.fillStyle='#fff';ctx.fillRect(0,0,W,H)
  // Exact crop from the supplied square logo, keeping the original artwork.
  ctx.drawImage(logo,123,814,1809,419,M,43,150,150*419/1809)
  text(ctx,overview?'个人测评报告':'职业发展测评报告',W-M,54,12,400,SECONDARY,'right')
  return 115
}
function meter(ctx:CanvasRenderingContext2D,x:number,y:number,w:number,score:number,accent:string,h=7) {
  box(ctx,x,y,w,h,h/2,RULE)
  if(score>0)box(ctx,x,y,w*score/100,h,h/2,accent)
  ctx.fillStyle='#26262625';ctx.fillRect(x+w/2,y,1,h)
}

function overview(ctx:CanvasRenderingContext2D,report:AssessmentReport,logo:HTMLImageElement,compact=false) {
  let y=header(ctx,logo,true)
  text(ctx,'职业发展测评报告',M,y,49,700);y+=69
  text(ctx,'职业兴趣 · 人格特质 · 工作价值取向',M,y,16,400,SECONDARY);y+=39
  const fields=[['姓名',report.profile.name],['专业',report.profile.major],['年级',report.profile.grade],['作答完成',report.completion+' / '+report.total]]
  const widths=[160,260,120,INNER-36-13*3-160-260-120]
  const size=compact?14:16, leading=compact?20:23
  const heights=fields.map((field,i)=>lines(ctx,field[1],widths[i],size,600).length*leading)
  const idHeight=14+18+Math.max(...heights)+14
  box(ctx,M,y,INNER,idHeight,13,'#f6f6f5')
  let x=M+18
  for(const [i,[label,value]] of fields.entries()){
    text(ctx,label,x,y+12,12,400,SECONDARY)
    paragraph(ctx,value,x,y+30,widths[i],size,leading,600);x+=widths[i]+13
  }
  y+=idHeight+30
  text(ctx,'结果概览',M,y,26,700);text(ctx,'3 个模块 · 19 个维度',W-M,y+10,12,400,SECONDARY,'right');y+=43
  text(ctx,report.scale,M,y,13,400,SECONDARY);y+=24
  rule(ctx,M,y,INNER);y+=8
  text(ctx,'0 · 量尺低端',M,y,12,400,SECONDARY)
  text(ctx,'50 · 中点',W/2,y,12,400,SECONDARY,'center')
  text(ctx,'100 · 量尺高端',W-M,y,12,400,SECONDARY,'right');y+=32
  for(const group of report.groups){
    const pad=20, colW=INNER-2*pad-120, groupName=group.highNames.join(' / ')
    const nameSize=compact?18:20, nameLead=compact?24:27
    const copySize=compact?13:14, copyLead=compact?18:21
    const nameRows=lines(ctx,groupName,colW,nameSize,650).length
    const copyRows=lines(ctx,group.overview,colW,copySize).length
    const cardH= Math.max(124, 63+nameRows*nameLead+copyRows*copyLead+18)
    box(ctx,M,y,INNER,cardH,16,group.tint)
    text(ctx,group.title,M+pad,y+13,18,650)
    text(ctx,group.items.length+' 维',W-M-pad,y+15,12,400,SECONDARY,'right')
    const label=group.highNames.length===group.items.length?'各维同分':group.highNames.length>1?'并列最高分':'最高分'
    text(ctx,label,M+pad,y+39,12,400,SECONDARY)
    let cy=paragraph(ctx,groupName,M+pad,y+57,colW,nameSize,nameLead,650)
    paragraph(ctx,group.overview,M+pad,cy+3,colW,copySize,copyLead,400,SECONDARY)
    text(ctx,String(group.highScore),W-M-pad,y+46,45,500,group.accent,'right')
    const trackW=(INNER-2*pad-(group.items.length-1)*4)/group.items.length
    group.items.forEach((item,i)=>{
      const px=M+pad+i*(trackW+4)
      box(ctx,px,y+cardH-13,trackW,4,2,'#ffffffb0')
      if(item.score>0)box(ctx,px,y+cardH-13,trackW*item.score/100,4,2,group.accent)
    })
    y+=cardH+13
  }
  return y-13
}

function detail(ctx:CanvasRenderingContext2D,group:ReportGroup,logo:HTMLImageElement,compact:number) {
  let y=header(ctx,logo)
  text(ctx,group.model,M,y,14,550,SECONDARY);y+=27
  text(ctx,group.title,M,y,38,700)
  text(ctx,group.count,W-M,y+22,12,400,SECONDARY,'right');y+=61
  y=paragraph(ctx,group.intro,M,y,INNER,15,22,400,SECONDARY)+18
  const gap=group.section==='VALUES'?10:12, column=(INNER-gap)/2
  const pad=compact?12:15
  const size=compact===2?13:compact===1?14:15, leading=compact===2?19:compact===1?21:23
  const titleHeight=compact?27:31
  const contentWidth=column-2*pad
  function cardHeight(item:ReportDimension) {
    return pad+titleHeight+7+10+lines(ctx,item.meaning,contentWidth,size).length*leading+7+
      lines(ctx,item.reading,contentWidth,size,500).length*leading+pad
  }
  function card(item:ReportDimension,x:number,top:number,h:number) {
    box(ctx,x,top,column,h,15,'#f7f7f6')
    const px=x+pad, py=top+pad
    text(ctx,item.code,px,py+5,12,600,SECONDARY)
    text(ctx,item.name,px+28,py+3,17,650)
    text(ctx,String(item.score),x+column-pad,py,26,600,group.accent,'right')
    meter(ctx,px,py+titleHeight,contentWidth,item.score,group.accent)
    let cy=paragraph(ctx,item.meaning,px,py+titleHeight+17,contentWidth,size,leading,400,SECONDARY)
    paragraph(ctx,item.reading,px,cy+7,contentWidth,size,leading,500)
  }
  for(let i=0;i<group.items.length;i+=2){
    const row=group.items.slice(i,i+2)
    const h=Math.max(...row.map(cardHeight))
    row.forEach((item,n)=>card(item,M+n*(column+gap),y,h))
    y+=h+gap
  }
  y+=12
  const analysisSize=compact===2?13:14, analysisLead=compact===2?20:22, analysisPad=17
  const h=analysisPad*2+29+lines(ctx,group.summary,INNER-2*analysisPad,analysisSize).length*analysisLead
  box(ctx,M,y,INNER,h,15,group.tint)
  text(ctx,group.summaryTitle,M+analysisPad,y+analysisPad,17,650,group.accent)
  paragraph(ctx,group.summary,M+analysisPad,y+analysisPad+29,INNER-2*analysisPad,analysisSize,analysisLead)
  return y+h
}

async function loadLogo() {
  const image=new Image()
  await bounded(new Promise<void>((resolve,reject)=>{
    image.onload=()=>resolve()
    image.onerror=()=>reject(new Error('assessment_logo_load_failed'))
    image.src=LOGO_URL
  }),8000,'assessment_logo_timeout')
  return image
}

async function imageBytes(canvas:HTMLCanvasElement){
  const blob=await bounded(new Promise<Blob>((resolve,reject)=>{
    canvas.toBlob(value=>value?resolve(value):reject(new Error('assessment_pdf_encode_failed')),'image/jpeg',0.94)
  }),10000,'assessment_pdf_encode_timeout')
  return new Uint8Array(await blob.arrayBuffer())
}

// Export a Blob separately so browser tests can inspect the actual PDF.
export async function buildAssessmentPdf(report:AssessmentReport):Promise<Blob> {
  const [{jsPDF},logo]=await Promise.all([
    bounded(import('jspdf'),15000,'assessment_pdf_library_timeout'),loadLogo()
  ])
  if(document.fonts?.ready) await bounded(document.fonts.ready,3000,'assessment_fonts_timeout').catch(()=>undefined)
  const doc=new jsPDF({unit:'pt',format:'a4',compress:true})
  doc.setProperties({title:'职业发展测评报告',author:'北京得聘社'})
  const canvas=document.createElement('canvas')
  canvas.width=W*2;canvas.height=H*2
  try{
    const ctx=canvas.getContext('2d')
    if(!ctx)throw new Error('assessment_canvas_unavailable')
    ctx.scale(2,2)
    for(let i=0;i<=report.groups.length;i++){
      // Yield between pages so the browser can paint download progress.
      await delay(0)
      let end=i===0?overview(ctx,report,logo):detail(ctx,report.groups[i-1],logo,0)
      if(end>BOTTOM)end=i===0?overview(ctx,report,logo,true):detail(ctx,report.groups[i-1],logo,1)
      if(end>BOTTOM&&i>0)end=detail(ctx,report.groups[i-1],logo,2)
      if(end>BOTTOM)throw new Error('assessment_pdf_layout_overflow')
      if(i)doc.addPage()
      doc.addImage(await imageBytes(canvas),'JPEG',0,0,doc.internal.pageSize.width,doc.internal.pageSize.height)
    }
    return doc.output('blob')
  } finally {
    canvas.width=0;canvas.height=0
  }
}

export async function downloadAssessmentPdf(report:AssessmentReport){
  const pdf=await buildAssessmentPdf(report)
  const url=URL.createObjectURL(pdf)
  const link=document.createElement('a')
  const name=report.profile.name.replace(/[\\/:*?"<>|\r\n]/g,'_').trim()||'学生'
  link.href=url;link.download=name+'-职业发展测评报告.pdf'
  try{document.body.appendChild(link);link.click()}
  finally{link.remove();setTimeout(()=>URL.revokeObjectURL(url),30000)}
}
