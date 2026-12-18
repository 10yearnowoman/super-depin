import json, importlib.util, pathlib
BASE=pathlib.Path(__file__).parent
q_path=BASE/'questions.py'
spec=importlib.util.spec_from_file_location('depin_questions_source',q_path)
q=importlib.util.module_from_spec(spec);spec.loader.exec_module(q)
# Stable IDs and six-factor interleaving. Each category appears five times per module.
sections=[]
for sec,order in [('RIASEC',['R','I','A','S','E','C']),('BIG5',None),('VALUES',['TF','GM','AU','SE','EC','SV','CH','LS'])]:
    qs=[x for x in q.QS if x['section']==sec]
    if order:
        buckets={domain:[x for x in qs if x['domain']==domain] for domain in order}
        qs=[buckets[domain][i] for i in range(len(buckets[order[0]])) for domain in order]
    sections+=qs
assert len(sections)==104 and len({x['id'] for x in sections})==104
html=BASE.joinpath('template.html').read_text(encoding='utf-8')
html=html.replace('__QUESTIONS_JSON__',json.dumps([{k:x[k] for k in ('id','section','text')} for x in sections],ensure_ascii=False,separators=(',',':')))
(BASE/'index.html').write_text(html,encoding='utf-8')
(BASE/'questions.server.json').write_text(json.dumps({'instrument_id':'depin-standard-104-v1.0','questions':sections,'modules':q.SECTION_NAMES},ensure_ascii=False,indent=2),encoding='utf-8')
print('Generated',len(html),'bytes,',len(sections),'questions, first:',[x['id'] for x in sections[:12]])
