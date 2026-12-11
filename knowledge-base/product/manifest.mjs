export const product = {
  name: 'product',
  version: '1.0.0',
  core: ['knowledge-base/product/consultation.md'],
  topics: {
    service: ['agent/knowledge/career_coaching.md'],
    internship: ['knowledge-base/product/internship.md'],
    aftersales: ['knowledge-base/product/aftersales.md'],
    matching: ['knowledge-base/product/matching.md'],
  },
  // Reference materials stay local to the product module. The rule engine owns quotes.
  references: [
    'agent/system/sales_boundaries.md',
    'agent/knowledge/products.md',
    'agent/knowledge/pricing.md',
    'agent/knowledge/internship_services.md',
    'agent/knowledge/fulltime_job_matching.md',
    'agent/knowledge/aftersales_rules.md',
    'agent/examples/05_process_price_fit.md',
    'agent/examples/08_internship_matching.md',
    'agent/examples/11_aftersales_handoff.md',
    'agent/examples/12_pricing_response.md',
  ],
  select(text) {
    if (/退款|退出|重配|重新匹配|售后|取消|争议/.test(text)) return ['aftersales']
    if (/实习|PTA/i.test(text)) return ['internship']
    if (/全职|内推/.test(text)) return ['matching']
    if (/职业规划|规划咨询/.test(text)) return ['service']
    return []
  },
}
