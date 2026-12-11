export const career = {
  name: 'career',
  version: '1.2.0',
  sources: ['arts','arts-cards','arts-scenes','arts-questions'].map(key=>'knowledge-base/career/03-roles/'+key+'.mjs'),
  core: [
    'knowledge-base/assessment/consultation.md',
    'knowledge-base/assessment/conversation-style.md',
    'knowledge-base/career/07-conversation/choices.md',
  ],
  topics: {
    study: ['knowledge-base/career/04-study/domestic.md'],
    abroad: ['knowledge-base/career/04-study/abroad.md'],
    public: ['knowledge-base/career/05-exams/public.md'],
    teaching: ['knowledge-base/career/05-exams/teaching.md'],
    law: ['knowledge-base/career/05-exams/law.md'],
    path: ['knowledge-base/career/06-development/path.md'],
    assessment: ['knowledge-base/career/08-assessment/interpretation.md', 'knowledge-base/career/08-assessment/source-methods.md'],
  },
  references: [],
  select(text, form) {
    const topics = []
    if (form.scores && !['roles','paths'].includes(form.segment)) topics.push('assessment')
    if (form.segment !== 'opening' || form.includeMaterials) topics.push('path')
    if (/考研|保研|推免|国内读研|国内升学/.test(text)) topics.push('study')
    if (/出国|海外读研|海外升学|留学|港研|港校|港硕|港澳|香港|澳门|英国|新加坡|国外读研|美国读研/.test(text)) topics.push('abroad')
    if (/考编|编制|事业单位|考公|公考|公务员|选调/.test(text)) topics.push('public')
    if (/教编|教师|教资|师范/.test(text)) topics.push('teaching')
    if (/法考|法律职业资格|律师|法学/.test(text)) topics.push('law')
    return topics
  },
}
