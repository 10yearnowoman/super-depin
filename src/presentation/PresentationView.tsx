import { useEffect,useRef,useState } from 'react'
import {layout,colors} from './layout'
import type {PresentationPage} from '../../shared/assessment/presentation.mjs'
const images={brand:new URL('./brand.png',import.meta.url).href,mark:new URL('./mark.png',import.meta.url).href}
export function PresentationView({page}:{page:PresentationPage}){
 const ref=useRef<HTMLDivElement>(null)
 const [scale,setScale]=useState(1)
 useEffect(()=>{const node=ref.current;if(!node)return;const update=()=>setScale(node.clientWidth/1280);update();const observer=new ResizeObserver(update);observer.observe(node);return()=>observer.disconnect()},[])
 return <div ref={ref} style={{position:'relative',width:'100%',aspectRatio:'16/9',overflow:'hidden',background:'#'+colors.bg,borderRadius:8,marginBottom:12}}>
  <div style={{width:1280,height:720,position:'absolute',transformOrigin:'top left',transform:'scale('+scale+')',fontFamily:'"Microsoft YaHei","PingFang SC","Noto Sans CJK SC",sans-serif'}}>
   {layout(page).map((e,i)=>{
     const pos={position:'absolute' as const,left:e.x,top:e.y,width:e.w,height:e.h,boxSizing:'border-box' as const}
     if(e.kind==='rect')return <div key={i} style={{...pos,background:'#'+e.color,borderRadius:e.radius}}/>
     if(e.kind==='ring')return <div key={i} style={{...pos,border:e.stroke+'px solid #'+e.color,borderRadius:'50%'}}/>
     if(e.kind==='logo')return <img key={i} alt={e.variant==='brand'?'北京得聘社':''} src={images[e.variant]} style={{...pos,objectFit:'contain'}}/>
     return <div key={i} style={{...pos,display:'flex',flexDirection:'column',justifyContent:'center',fontSize:e.size,fontWeight:e.bold?700:400,color:'#'+e.color,lineHeight:1.28,textAlign:e.align,whiteSpace:'pre-wrap',overflowWrap:'anywhere'}}>{e.text}</div>
   })}
  </div>
 </div>
}
