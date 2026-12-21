// Presentation-only content; script generation, score calculation and knowledge files are unchanged.
import { brief } from '../career-knowledge/brief.mjs'
import { fields } from '../career-knowledge/fields.mjs'

const LABELS=[
 ['RIASEC','职业兴趣',{R:'现实型',I:'研究型',A:'艺术型',S:'社会型',E:'企业型',C:'常规型'}],
 ['BIG5','人格特质',{E:'外向性',A:'宜人性',C:'尽责性',N:'情绪敏感性',O:'开放性'}],
 ['VALUES','工作价值取向',{TF:'专业技术',GM:'综合管理',AU:'自主独立',SE:'安全稳定',EC:'创业创造',SV:'社会服务',CH:'追求挑战',LS:'生活平衡'}],
]
export const PRESENTATION_VERSION='depin-presentation-a-v1'
export const PAGE_IDS=['cover','scores','roles','choices','growth','study','exam','employment','closing']
const allRoles=fields.flatMap(group=>group.roles)
const roleByTitle=title=>allRoles.find(role=>role.title===title)
const clean=(value)=>String(value??'').replace(/[\r\n]+/g,' ').trim()
const page=(id,title,subtitle,rows)=>({id,title,subtitle,rows:rows.map(row=>row.map(clean))})
// Approved sample scenario for public-administration students; presentation illustration,
// not a new recruitment claim or change to the underlying occupational knowledge.
const PUBLIC_EXAMPLE={title:'事业单位综合事务',incident:'多个部门需要汇总工作进展',work:'收齐材料、核对信息、跟进会议事项，向负责人提交进度汇总表',cost:'流程较多，也可能遇到临时任务',growth:'从协助材料及进度协调到独立协调一项综合事务',entry:'部门事务、材料整理、活动协调'}
function selectRoles(profile){
 const roles=brief({...profile,replies:[]}).roles
 const text=[profile.direction,profile.question,profile.experience].join(' ')
 const explicitlyNamed=allRoles.some(r=>text.includes(r.title))
 if(/公共事业管理|公共管理|行政管理/.test(profile.major)&&!explicitlyNamed&&!/不考编|不想考编|不考虑考编/.test(text)){
   return [PUBLIC_EXAMPLE,roleByTitle('社区项目专员'),roleByTitle('招聘运营')].filter(Boolean)
 }
 return roles.slice(0,3)
}
function roleRows(roles){
 return roles.map(r=>{
   const pieces=clean(r.work).split(/[，；]/)
   const last=pieces.at(-1)||''
   const separate=pieces.length>1&&/交|给|写|整理|更新|提交|列出|发出|汇报|报告|底稿|方案|清单|材料|简报|记录/.test(last)
   return [r.title,r.incident,separate?pieces.slice(0,-1).join('，'):r.work,separate?last:'',r.cost]
 })
}
function growthRows(roles){
 return roles.map(r=>{
   const future=clean(r.growth).match(/(?:到|直至)([^到]+)$/)?.[1]||r.growth||'逐步独立承担相关业务'
   const entry=r.entry||clean(r.work).split(/[，；]/)[0]||'与岗位相关的课程或项目经历'
   const firstJob=({'事业单位综合事务':'综合事务相关岗位','社区项目专员':'社区项目助理 / 专员','招聘运营':'招聘助理 / 运营'})[r.title]||r.title
   return [r.title,future,firstJob,entry]
 })
}
function routeDetails(profile){
 const context=[profile.direction,profile.question,profile.experience].join(' ')
 const abroad=/留学|出国|海外|国外|港澳|港硕|港校/.test(context)
 const domestic=/考研|保研|推免|国内读研/.test(context)
 const legal=/法考|律师|法律职业资格/.test(context)
 const teaching=/教编|教师编|教师资格|师范/.test(context)
 const gov=/考公|公务员/.test(context)
 const exam=legal?'法考与法律职业':teaching?'教师资格与招考':gov?'考公与考编':'考编'
 const study=abroad?(domestic?'国内考研 / 海外深造':'海外深造'):'考研'
 const grade=/大四|大五|毕业/.test(profile.grade)?'现阶段':profile.grade||'现在'
 const city=profile.city?('目标地区：'+profile.city+'；'):''
 const studyRows=[
   [grade,'明确学习方向',abroad?'结合目标工作，比较课程、研究项目、语言与预算':'结合目标工作，比较相关学习方向与研究兴趣'],
   ['毕业前',abroad?'准备升学申请':'安排升学准备',abroad?'按目标项目的实际要求安排申请；如也考虑国内升学，比较时间投入':'根据实际选择安排推免或统考准备与申请'],
   ['读研期间','连接未来工作','通过课程、课题或实习补充专业、研究与分析能力'],
   ['这条路能带来什么','可能补充目标工作所需的专业或研究能力','选择前需要想清楚','是否愿意进一步学习？目标工作是否需要深造？']
 ]
 const examRows=[
   [grade,'确定关注的岗位',city+(legal?'先看取得资格后想在什么单位做哪类法律工作':teaching?'先看想教什么、在哪类学校和学段工作':'比较具体业务与综合事务岗位')],
   ['毕业前','安排准备',legal?'按实际资格条件安排法考准备':teaching?'按目标岗位和学段要求安排资格与招聘准备':'根据岗位的专业、学历、毕业时间等实际条件准备'],
   ['毕业阶段','选择进入方式',legal?'取得资格后仍需匹配具体岗位和单位':teaching?'按资格考试及具体教师招聘公告参加相应程序':'按具体招录或招聘公告选择报考'],
   ['这条路能带来什么','有机会进入自己关注的具体工作领域','选择前需要想清楚','喜欢实际工作吗？是否接受地区、资格和考试准备的取舍？']
 ]
 const employmentRows=[
   [grade,'积累相关经历','根据感兴趣的岗位参与对应项目或实习，接触真实业务'],
   ['毕业前','准备求职材料','整理经历，说明自己承担的具体任务与成果'],
   ['第一份工作','进入所选业务','逐步积累执行、协作与独立负责的能力'],
   ['这条路能带来什么','更早接触业务日常、积累实际工作经验','选择前需要想清楚','工作内容、地区、节奏与发展空间是否符合自己的取舍？']
 ]
 return {study,exam,studyRows,examRows,employmentRows}
}

export function buildPresentation(profile,scores){
 const roles=selectRoles(profile)
 const r=routeDetails(profile)
 const roleContent=roleRows(roles)
 const growthContent=growthRows(roles)
 // No invented jobs when the knowledge base has no relevant example.
 if(!roleContent.length){
   roleContent.push(['本专业相关岗位','面谈中结合所学课程与经历介绍','讨论典型工作任务及协作对象','',''])
   growthContent.push(['本专业相关岗位','面谈中确认职责','面谈中确认入口','结合目标岗位讨论经历'])
 }
 const scoreRows=LABELS.map(([section,title,labels])=>[title,...Object.entries(labels)
   .map(([code,label])=>[label,scores?.[section]?.[code]])
   .filter(([,v])=>typeof v==='number'&&Number.isFinite(v)&&v>=0&&v<=100)
   .sort((a,b)=>b[1]-a[1]).slice(0,3).flatMap(([label,v])=>[label,String(v)])])
 const name=clean(profile.name)||'学生'
 return {version:PRESENTATION_VERSION,pages:[
   page('cover',name+'同学职业规划测评',[profile.major,profile.grade].filter(Boolean).join('　'),[[profile.city||'',r.study+'、'+r.exam+'与直接就业的选择']]),
   page('scores','你的兴趣与工作偏好','各组分数相对靠前的三项（同分并列） · 0–100 展示分',scoreRows),
   page('roles','这些工作的日常有什么不同？','典型工作场景',roleContent),
   page('choices','毕业后的三条路，分别通向什么？','先认识不同工作，再讨论毕业后怎样进入',[
     [r.exam,'进入具体工作岗位','先看想做的业务、目标地区与实际条件'],
     [r.study,'通过进一步学习补充能力','先想清楚深造能否帮助目标方向'],
     ['直接就业','从第一份工作积累经验','先判断愿意做哪类工作，再匹配机会']]),
   page('growth','这些职业方向，可以怎样发展？','从未来希望承担的职责，倒推第一份工作与毕业前经历',growthContent),
   page('study','如果考虑'+r.study,'结合目标工作讨论进一步学习',r.studyRows),
   page('exam','如果考虑'+r.exam,'先看工作内容与地区，再看实际进入方式',r.examRows),
   page('employment','如果考虑直接就业','从愿意做的第一份工作倒推',r.employmentRows),
   page('closing','把今天的讨论，转化为你的选择','老师听完你的想法后，再一起确定',[
     ['职业方向','你更愿意做哪类工作？'],
     ['毕业去向',r.study+'、'+r.exam+'、就业，哪条路更符合现阶段的考虑？'],
     ['大学阶段的重点','接下来优先积累什么经历或准备哪条路径？']]),
 ]}
}

// Shape/length validation only, not a content or fact-review gate.
export function normalizePresentation(input){
 if(!input||input.version!==PRESENTATION_VERSION||!Array.isArray(input.pages)||input.pages.length!==9)return null
 const limits=[[1,2],[3,7],[3,5],[3,3],[3,4],[4,4],[4,4],[4,4],[3,2]]
 const pages=[]
 for(const [i,p] of input.pages.entries()){
   const [rowLimit,colLimit]=limits[i]
   if(!p||p.id!==PAGE_IDS[i]||typeof p.title!=='string'||p.title.length>250||typeof p.subtitle!=='string'||p.subtitle.length>350||!Array.isArray(p.rows)||!p.rows.length||p.rows.length>rowLimit)return null
   if((i===0&&p.rows.length!==1)||([1,3,8].includes(i)&&p.rows.length!==3)||([5,6,7].includes(i)&&p.rows.length!==4))return null
   if(p.rows.some(row=>!Array.isArray(row)||!row.length||row.length>colLimit||row.some(x=>typeof x!=='string'||x.length>600)))return null
   if(i===1&&p.rows.some(row=>row.length%2!==1||row.filter((_,j)=>j>0&&j%2===0).some(v=>!v.trim()||!Number.isFinite(Number(v))||Number(v)<0||Number(v)>100)))return null
   pages.push({id:p.id,title:p.title,subtitle:p.subtitle,rows:p.rows.map(row=>row.slice())})
 }
 return {version:PRESENTATION_VERSION,pages}
}
