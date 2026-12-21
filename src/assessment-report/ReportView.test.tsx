import { describe, expect, it } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { buildAssessmentReport } from '../../shared/assessment/report-model.mjs'
import ReportView from './ReportView'

describe('A report preview',()=>{
  it('renders four fixed sections, all 19 accessible score meters, and no footer metadata',()=>{
    const report=buildAssessmentReport({profile:{name:'虚拟学生',major:'示例专业',grade:'大三'},
      result:{version:'depin-standard-104-v1.0',scores:{RIASEC:{R:25,I:50,A:75,S:90,E:50,C:70},BIG5:{E:52.5,A:75,C:80,N:62.5,O:77.5},VALUES:{TF:50,GM:41.7,AU:58.3,SE:91.7,EC:50,SV:83.3,CH:50,LS:91.7}}}})
    const html=renderToStaticMarkup(<ReportView report={report}/>)
    expect(html.match(/class="ar-sheet/g)).toHaveLength(4)
    expect(html.match(/role="meter"/g)).toHaveLength(19)
    expect(html.match(/aria-valuenow="91.7"/g)).toHaveLength(2)
    expect(html.match(/aria-label="北京得聘社"/g)).toHaveLength(4)
    expect(html).toContain('职业发展测评报告')
    expect(html).not.toContain('depin-standard-104')
    expect(html).not.toContain('<footer')
  })
})
