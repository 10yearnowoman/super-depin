export const student = {
  name: 'student',
  version: '1.0.0',
  core: ['knowledge-base/student/conversation.md'],
  topics: {
    background: ['agent/knowledge/student_segmentation.md'],
    resume: ['agent/knowledge/resume_analysis.md', 'agent/examples/01_resume_diagnosis.md'],
    direction: ['knowledge-base/student/direction.md'],
    opening: ['agent/examples/04_non_core_opening.md'],
  },
  references: ['agent/system/identity.md', 'agent/knowledge/career_direction.md'],
  select(text) {
    const topics = []
    if (/简历|作品集|面试|投递/.test(text)) topics.push('resume')
    if (/方向|专业|岗位|转行|职业|做什么|就业/.test(text)) topics.push('direction')
    if (/海外|留学|应届|在职|毕业/.test(text)) topics.push('background')
    if (!text.trim()) topics.push('opening')
    return topics
  },
}
