import type { CSSProperties } from 'react'
import type { AssessmentReport, ReportDimension, ReportGroup } from '../../shared/assessment/report-model.mjs'
import './report.css'

import { LOGO_URL } from './assets'

function Logo() {
  return <span className="ar-logo" role="img" aria-label="北京得聘社"><img src={LOGO_URL} alt=""/></span>
}

function SheetHeader({overview=false}:{overview?:boolean}) {
  return <header className="ar-header"><Logo/><span>{overview?'个人测评报告':'职业发展测评报告'}</span></header>
}

function theme(group:ReportGroup):CSSProperties {
  return {'--ar-accent':group.accent,'--ar-tint':group.tint} as CSSProperties
}

function Dimension({item}:{item:ReportDimension}) {
  return <section className="ar-dim">
    <div className="ar-dim-head"><div><span>{item.code}</span><h3>{item.name}</h3></div><b>{item.score}</b></div>
    <div className="ar-track" role="meter" aria-label={item.name} aria-valuemin={0} aria-valuemax={100} aria-valuenow={item.score}>
      <span style={{width:item.score+'%'}}/>
    </div>
    <p className="ar-meaning">{item.meaning}</p>
    <p className="ar-reading">{item.reading}</p>
  </section>
}

export default function ReportView({report}:{report:AssessmentReport}) {
  const identity = [['姓名',report.profile.name],['专业',report.profile.major],['年级',report.profile.grade],['作答完成',report.completion+' / '+report.total]]
  return <div className="ar-report" lang="zh-CN">
    <article className="ar-sheet ar-overview">
      <SheetHeader overview/>
      <section className="ar-hero"><h1>职业发展测评报告</h1><p>职业兴趣 · 人格特质 · 工作价值取向</p></section>
      <div className="ar-identity">{identity.map(([label,value])=><div key={label}><span>{label}</span><b>{value}</b></div>)}</div>
      <div className="ar-overview-title"><h2>结果概览</h2><span>3 个模块 · 19 个维度</span></div>
      <div className="ar-scale"><p>{report.scale}</p><div><span>0 · 量尺低端</span><span>50 · 中点</span><span>100 · 量尺高端</span></div></div>
      <div className="ar-cards">{report.groups.map(group=><section className="ar-summary" key={group.id} style={theme(group)}>
        <div className="ar-summary-top"><h3>{group.title}</h3><span>{group.items.length} 维</span></div>
        <div className="ar-summary-inner"><div><p className="ar-top-label">{group.highNames.length===group.items.length?'各维同分':group.highNames.length>1?'并列最高分':'最高分'}</p>
          <strong>{group.highNames.join(' / ')}</strong><p>{group.overview}</p></div><b className="ar-big-stat">{group.highScore}</b></div>
        <div className="ar-mini-profile" aria-hidden="true">{group.items.map(item=><i key={item.code} style={{background:`linear-gradient(90deg, var(--ar-accent) ${item.score}%, #ffffffb0 ${item.score}%)`}}/>)}</div>
      </section>)}</div>
    </article>
    {report.groups.map(group=><article className={'ar-sheet ar-detail ar-'+group.id} key={group.id} style={theme(group)}>
      <SheetHeader/>
      <div className="ar-detail-title"><div><p>{group.model}</p><h2>{group.title}</h2></div><span>{group.count}</span></div>
      <p className="ar-intro">{group.intro}</p>
      <div className="ar-dimensions">{group.items.map(item=><Dimension key={item.code} item={item}/>)}</div>
      <section className="ar-analysis"><h3>{group.summaryTitle}</h3><p>{group.summary}</p></section>
    </article>)}
  </div>
}
