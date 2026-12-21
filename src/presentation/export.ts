import type {Presentation} from '../../shared/assessment/presentation.mjs'
import {layout,colors} from './layout'
const factor=1/96
const logos={brand:new URL('./brand.png',import.meta.url).href,mark:new URL('./mark.png',import.meta.url).href}
async function dataUrl(url:string){
 const response=await fetch(url);if(!response.ok)throw new Error('presentation_logo_load_failed')
 const blob=await response.blob()
 return await new Promise<string>((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(String(reader.result));reader.onerror=reject;reader.readAsDataURL(blob)})
}
export async function buildEditablePresentation(presentation:Presentation){
 const {default:PptxGenJS}=await import('pptxgenjs')
 const [brand,mark]=await Promise.all([dataUrl(logos.brand),dataUrl(logos.mark)])
 const images={brand,mark}
 const deck=new PptxGenJS();deck.layout='LAYOUT_WIDE';deck.author='北京得聘社';deck.subject='职业规划测评';deck.title=presentation.pages[0].title
 for(const page of presentation.pages){
   const slide=deck.addSlide();slide.background={color:colors.bg}
   for(const element of layout(page)){
     const {kind,x,y,w,h}=element,position={x:x*factor,y:y*factor,w:w*factor,h:h*factor}
     if(kind==='rect'){
       slide.addShape(element.radius?deck.ShapeType.roundRect:deck.ShapeType.rect,{...position,rectRadius:Math.min(element.radius,w/2,h/2)*factor,line:{color:element.color,transparency:100},fill:{color:element.color}})
     }else if(kind==='ring'){
       // Keep the decorative arc fully outside the slide content. Use a clipped
       // ring background via overlapping editable circles rather than a raster.
       slide.addShape(deck.ShapeType.ellipse,{...position,line:{color:element.color,width:element.stroke*.75,transparency:0},fill:{color:colors.bg,transparency:100}})
     }else if(kind==='logo'){
       slide.addImage({data:images[element.variant],...position})
     }else{
       slide.addText(element.text,{...position,fontFace:'Microsoft YaHei',fontSize:element.size*.75,bold:element.bold,color:element.color,margin:0,valign:'middle',align:element.align,breakLine:false,fit:'shrink',objectName:element.name})
     }
   }
 }
 return deck
}
export async function exportEditablePresentation(presentation:Presentation,name:string){
 const deck=await buildEditablePresentation(presentation);await deck.writeFile({fileName:name+'.pptx',compression:true})
}
