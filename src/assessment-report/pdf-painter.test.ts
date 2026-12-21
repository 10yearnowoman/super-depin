import {describe,it,expect,vi} from 'vitest'
import {jsPDF} from 'jspdf'
import {installFonts,Painter} from './pdf-painter'
import {readFile} from 'node:fs/promises'
describe('native PDF typography',()=>{
 it('embeds Unicode fonts and writes native text, not page images',async()=>{
  vi.stubGlobal('fetch',async (url:string)=>new Response(await readFile('public'+url)))
  try{
   const doc=new jsPDF({unit:'pt',format:'a4',putOnlyUsedFonts:true,compress:false})
   await installFonts(doc,['林龘遥','安全稳定 91.7','生活平衡 91.7'])
   const painter=new Painter(doc)
   painter.draw('林龘遥',10,10,20,650,'#000000','left')
   painter.draw('安全稳定 91.7',10,50,18,400,'#000000','left')
   painter.flush()
   const output=doc.output()
   expect(output).toContain('/ToUnicode')
   expect(output).toContain('/FontFile2')
   expect(output).toContain('BT')
   expect(output).not.toContain('/Subtype /Image')
   await expect(installFonts(doc,['𠮷'])).rejects.toThrow('assessment_pdf_unsupported_character')
  }finally{vi.unstubAllGlobals()}
 },20000)
})
