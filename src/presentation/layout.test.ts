import {describe,it,expect} from 'vitest'
import {buildPresentation} from '../../shared/assessment/presentation.mjs'
import {layout,slideSize} from './layout'
describe('presentation layouts',()=>{
 it('generates native editable text and shapes for all nine pages within the content area',()=>{
   const p=buildPresentation({name:'林知遥',major:'公共事业管理',grade:'大三'},{RIASEC:{S:90,A:75,C:70},BIG5:{C:80,O:77.5,A:75},VALUES:{SE:91.7,LS:91.7,SV:83.3}})
   for(const page of p.pages){
    const elements=layout(page);expect(elements.some(e=>e.kind==='text')).toBe(true)
    for(const e of elements.filter(e=>e.kind!=='ring')){
      expect(e.x).toBeGreaterThanOrEqual(0);expect(e.y).toBeGreaterThanOrEqual(0)
      expect(e.x+e.w).toBeLessThanOrEqual(slideSize.w);expect(e.y+e.h).toBeLessThanOrEqual(slideSize.h)
    }
   }
   expect(layout(p.pages[1]).filter(e=>e.kind==='text'&&e.text==='91.7')).toHaveLength(2)
 })
})
