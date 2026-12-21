from fontTools.ttLib import TTFont,newTable
from fontTools import subset
from fontTools.pens.ttGlyphPen import TTGlyphPen
from fontTools.pens.cu2quPen import Cu2QuPen
from pathlib import Path
import gzip,json,re,sys
repo=Path(__file__).resolve().parents[1]
root=repo/'public/assets/assessment-report-fonts'
manifest_path=repo/'src/assessment-report/fonts/manifest.json'
root.mkdir(parents=True,exist_ok=True)
manifest_path.parent.mkdir(parents=True,exist_ok=True)
src=Path(sys.argv[1] if len(sys.argv)>1 else '/usr/share/fonts/opentype/noto')
# The font package is derived ONLY from publicly installed Noto CJK,
# using standard Unicode / GB2312 coverage (no student/business data).
cs=set(range(32,127))|set(range(0x00a0,0x0250))|set(range(0x2000,0x2070))|set(range(0x3000,0x3040))|set(range(0xff00,0xfff0))
for a in range(0xa1,0xf8):
 for b in range(0xa1,0xff):
  try:cs.add(ord(bytes([a,b]).decode('gb2312')))
  except:pass
def ranges(nums):
 out=[]
 for n in sorted(nums):
  if out and n==out[-1][1]+1:out[-1][1]=n
  else:out.append([n,n])
 return out
manifest={}
for name,weight,part in [('regular','Regular','core'),('bold','Bold','core'),('extended','Regular','extended')]:
 f=TTFont(src/f'NotoSansCJK-{weight}.ttc',fontNumber=2)
 cmap=set(f.getBestCmap())
 # jsPDF has UTF-16 code-unit mapping. Include all font-covered BMP chars, plus
 # supplementary-plane characters are not supported by jsPDF text mapping.
 chosen=(cmap&cs) if part=='core' else ((cmap-cs)&set(range(0x20,0x10000)))
 options=subset.Options()
 options.drop_tables += ['BASE','GPOS','GSUB','GDEF','VORG','vhea','vmtx','DSIG']
 options.name_IDs=['*']
 sub=subset.Subsetter(options=options);sub.populate(unicodes=chosen);sub.subset(f)
 gs=f.getGlyphSet();glyphs={}
 for n in gs.keys():
  pen=TTGlyphPen(None);gs[n].draw(Cu2QuPen(pen,1,reverse_direction=True));glyphs[n]=pen.glyph()
 f['glyf']=newTable('glyf');f['glyf'].glyphs=glyphs;f['glyf'].glyphOrder=f.getGlyphOrder()
 f['loca']=newTable('loca');del f['CFF '];f.sfntVersion='\x00\x01\x00\x00'
 m=f['maxp'];m.tableVersion=65536
 for k in 'maxZones maxTwilightPoints maxFunctionDefs maxStorage maxInstructionDefs maxStackElements maxSizeOfInstructions'.split():setattr(m,k,0)
 m.maxZones=1
 family='Depin Report Chinese '+('Extended' if part=='extended' else 'Core')
 style='Bold' if weight=='Bold' else 'Regular'
 for record in f['name'].names:
  v={1:family,2:style,3:family+' '+style,4:family+' '+style,6:family.replace(' ','')+'-'+style,16:family,17:style}.get(record.nameID)
  if v:record.string=v.encode(record.getEncoding(),errors='replace')
 import io
 buf=io.BytesIO();f.save(buf)
 compressed=gzip.compress(buf.getvalue(),compresslevel=9,mtime=0)
 files=[]
 for i in range(0,len(compressed),650000):
  fn=f'{name}-{i//650000+1}.bin'
  (root/fn).write_bytes(compressed[i:i+650000]);files.append(fn)
 manifest[name]={'files':files,'ranges':ranges(f.getBestCmap()),'bytes':len(buf.getvalue())}
 print(name,len(chosen),len(buf.getvalue()),len(compressed),files,flush=True)
manifest_path.write_text(json.dumps(manifest,separators=(',',':')))
license=Path('/usr/share/doc/fonts-noto-cjk/copyright').read_text()
lic=license[license.index('License: SIL-1.1\n -----------------------------------------------------------'):]
lic=lic.split('\nLicense: GPL-3+')[0]
(root/'OFL.txt').write_text('Derived from Noto Sans CJK SC (Debian fonts-noto-cjk). Copyright 2010-2012 Google Corporation. Converted to TrueType and subset; renamed Depin Report Chinese.\nSource: https://github.com/notofonts/noto-cjk\n\n'+lic)
