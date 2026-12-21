import type { PresentationPage } from '../../shared/assessment/presentation.mjs'

export const slideSize={w:1280,h:720}
export const colors={bg:'F5F6F2',ink:'1E2420',muted:'616C63',paper:'FFFFFF',soft:'E5EDE5',line:'DCE2DA',accent:'54765F',brown:'9E785E',purple:'7E6C8B'}
type Bounds={x:number;y:number;w:number;h:number}
export type Element=Bounds&(
 {kind:'text';text:string;size:number;bold:boolean;color:string;align:'left'|'center'|'right';name?:string}|
 {kind:'rect';color:string;radius:number}|
 {kind:'logo';variant:'brand'|'mark'}|
 {kind:'ring';color:string;stroke:number}
)
const charWidth=(c:string)=>/[\u3000-\uffff]/u.test(c)?1:/[MW@]/.test(c)?.9:.57
// Shared fit for browser preview and editable PowerPoint. Keep all content, no truncation.
function lineCount(value:string,max:number){
 let count=1,w=0
 for(const c of value){if(c==='\n'){count++;w=0;continue}const k=charWidth(c);if(w+k>max&&w){count++;w=0}w+=k}return count
}
const fit=(v:string,w:number,h:number,preferred:number,min=14)=>{
 let s=preferred
 while(s>min&&lineCount(v,w/s)*s*1.28>h)s--
 return s
}
const t=(text:string,x:number,y:number,w:number,h:number,size:number,bold=false,color:string=colors.ink,align:'left'|'center'|'right'='left',name?:string):Element=>({kind:'text',text,x,y,w,h,size:fit(text,w-2,h,size),bold,color,align,name})
const r=(x:number,y:number,w:number,h:number,color:string=colors.paper,radius=0):Element=>({kind:'rect',x,y,w,h,color,radius})
const l=(variant:'brand'|'mark',x:number,y:number,w:number,h:number):Element=>({kind:'logo',variant,x,y,w,h})
export const getCell=(row:string[],index:number)=>row[index]||''
export const labelsFor=(id:string,index:number)=>id==='scores'?['测评模块','维度一','分数一','维度二','分数二','维度三','分数三']:id==='roles'?['岗位','遇到的事','每天做什么','工作交付','工作节奏']:id==='growth'?['职业方向','未来职责','第一份工作','毕业前经历']:id==='choices'?['毕业去向','目标','考虑因素']:['study','exam','employment'].includes(id)?index===3?['收益标题','收益','取舍标题','取舍']:['阶段','标题','内容']:id==='cover'?['城市','讨论主题']:['项目','讨论内容']
export function layout(page:PresentationPage):Element[]{
 const {id,title,subtitle,rows}=page
 const out:Element[]=[]
 if(id==='cover'){
   // Canvas matches approved A draft: a pale circular arc, a small accent and logo.
   out.push({kind:'ring',x:663,y:24,w:950,h:950,color:'E8EEE6',stroke:100},l('brand',70,58,250,60),r(70,210,73,6,colors.accent,3))
   const cover=title.endsWith('职业规划测评')?title.replace(/职业规划测评$/,'\n职业规划测评'):title
   out.push(t(cover,70,249,1140,190,76,true,colors.ink,'left','Title'),t(subtitle,72,458,1010,45,26,false,colors.muted,'left','Subtitle'))
   out.push(t(getCell(rows[0],0),72,635,265,35,21,false,colors.muted),t(getCell(rows[0],1),350,635,840,35,21,false,colors.muted))
   return out
 }
 out.push(t(title,70,45,1090,60,43,true,colors.ink,'left','Title'),t(subtitle,70,112,1120,37,22,false,colors.muted,'left','Subtitle'),l('mark',1175,54,35,40))
 if(id==='scores'){
   const accent=[colors.accent,colors.brown,colors.purple]
   rows.forEach((row,i)=>{
     const x=68+i*388;out.push(r(x,180,368,470,colors.paper,20),t(getCell(row,0),x+23,199,322,49,29,true))
     for(let j=1,jj=0;j<row.length;j+=2,jj++){
       const y=276+jj*106,val=Math.max(0,Math.min(100,Number(row[j+1])||0))
       out.push(t(row[j],x+23,y,238,42,24,true),t(getCell(row,j+1),x+263,y,82,42,30,true,accent[i],'right'),r(x+23,y+51,322,10,colors.line,5))
       if(val>0)out.push(r(x+23,y+51,322*val/100,10,accent[i],5))
     }
   })
 }else if(id==='roles'){
   const cardW=Math.min(550,(1144-(rows.length-1)*22)/rows.length)
   const start=(1280-(cardW*rows.length+22*(rows.length-1)))/2
   rows.forEach((row,i)=>{
    const x=start+i*(cardW+22);out.push(r(x,179,cardW,474,colors.paper,20),t(getCell(row,0),x+23,194,cardW-46,48,27,true),r(x+23,251,cardW-46,1,colors.line))
    const label=['遇到的事','每天做什么','交付给谁']
    ;[1,2,3].forEach((j,k)=>{if(getCell(row,j)){const y=269+k*110;out.push(t(label[k],x+23,y,cardW-46,25,16,true,colors.accent),t(row[j],x+23,y+25,cardW-46,80,22))}})
    if(getCell(row,4))out.push(r(x+23,580,cardW-46,1,colors.line),t(row[4],x+23,591,cardW-46,50,18,false,colors.muted))
   })
 }else if(id==='choices'){
   rows.forEach((row,i)=>{const y=181+i*132;out.push(r(68,y,1144,115,colors.paper,18),t(getCell(row,0),94,y+15,210,85,31,true,colors.accent),t(getCell(row,1),314,y+15,365,85,25,true),t(getCell(row,2),700,y+15,485,85,21,false,colors.muted))})
   out.push(r(68,588,1144,66,colors.soft,14),t('工作方向与毕业去向，是需要分别讨论的两件事。',91,597,1098,49,24,true,colors.ink,'center'))
 }else if(id==='growth'){
   const xs=[90,332,630,880],ws=[222,265,222,306]
   ;['职业方向','未来承担的职责','第一份工作','毕业前相关经历'].forEach((label,i)=>out.push(t(label,xs[i],169,ws[i],40,20,true,colors.muted)))
   rows.forEach((row,i)=>{const y=213+i*128;out.push(r(68,y,1144,114,colors.paper,16));row.forEach((text,j)=>out.push(t(text,xs[j],y+17,ws[j],80,j===0?25:22,j<3,j===2?colors.accent:j===3?colors.muted:colors.ink)));[611,860].forEach(x=>out.push(t('›',x,y+38,18,40,24,false,'A2B1A2','center')))})
   out.push(t('发展目标',90,609,220,34,19,false,colors.muted),r(215,627,730,1,'AEBBAC'),t('→',938,606,38,40,20,false,'AEBBAC'),t('倒推大学阶段的准备',975,609,235,34,19,false,colors.muted,'right'))
 }else if(['study','exam','employment'].includes(id)){
   rows.slice(0,3).forEach((row,i)=>{
      const x=68+i*388;out.push(r(x,179,368,286,colors.paper,20),t(getCell(row,0),x+25,198,318,40,20,true,colors.accent),t(getCell(row,1),x+25,246,318,58,28,true),t(getCell(row,2),x+25,310,318,130,23,false,colors.muted))
      if(i<2)out.push(t('→',x+368,305,20,43,25,false,'8FA090','center'))
   })
   const row=rows[3]||[]
   for(let i=0;i<2;i++){const x=68+i*584;out.push(r(x,492,560,1,colors.line),t(getCell(row,i*2),x+4,507,552,35,22,true,colors.accent),t(getCell(row,i*2+1),x+4,548,552,95,22))}
 }else{
   rows.forEach((row,i)=>{const y=190+i*132;out.push(r(68,y,1144,112,colors.paper,18),t(getCell(row,0),94,y+15,235,80,27,true,colors.accent),t(getCell(row,1),355,y+15,825,80,24))})
   out.push(t('具体建议在交流后形成',70,605,1140,50,23,false,colors.muted,'center'))
 }
 return out
}
