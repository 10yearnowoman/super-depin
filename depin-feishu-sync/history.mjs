// Both the archive and incoming source are read in full. Start dates describe
// the recruitment, so an older date is not proof that a row was already imported.
const columns = ['公司','公司行业','招聘类型','工作地点','开始时间','截止日期','是否免笔试','岗位','公告链接','投递链接','届次','学历要求','备注','标记','招聘亮点'];
const linkFields = ['公告链接','投递链接'];
const formatter = new Intl.DateTimeFormat('en-CA', {timeZone:'Asia/Shanghai', year:'numeric', month:'2-digit', day:'2-digit'});

export const masterStartDay = '2026-02-25';
export function retention(value) {
  if (value == null || (typeof value === 'string' && !value.trim()) || (Array.isArray(value) && !value.length)) return 'undated';
  const date=day(value);
  if (!date) return 'unrecognized';
  return date < masterStartDay ? 'older' : 'keep';
}

function day(value) {
  if (typeof value === 'number' && value >= 1e9 && value < 1e14) {
    return formatter.format(new Date(value < 1e11 ? value * 1000 : value));
  }
  if (typeof value !== 'string') return '';
  const text = value.trim();
  if (/^\d{4}-\d\d-\d\dT.*(?:Z|[+-]\d\d:\d\d)$/i.test(text)) {
    const date = new Date(text);
    return Number.isFinite(+date) ? formatter.format(date) : '';
  }
  const m = /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})(?:[ T]\d\d:\d\d(?::\d\d)?)?$/.exec(text);
  if (!m) return '';
  const iso = [m[1], m[2].padStart(2,'0'), m[3].padStart(2,'0')].join('-');
  const date = new Date(iso+'T00:00:00Z');
  return Number.isFinite(+date) && date.toISOString().slice(0,10) === iso ? iso : '';
}

function cell(value) {
  if (value == null) return '';
  if (Array.isArray(value)) return value.map(cell).join(',').trim();
  if (typeof value === 'object') return cell(value.link || value.url || value.text || value.name || value.label || JSON.stringify(value));
  return String(value).trim();
}

const optionFields = new Set(['公司行业','招聘类型','工作地点','是否免笔试','届次','学历要求']);

function comparisonCell(field, raw, original) {
  if (optionFields.has(field) && Array.isArray(raw)) {
    const labels = raw.map(option => {
      if (typeof option === 'string') return option;
      return option?.text ?? option?.name ?? option?.label ?? option?.value;
    });
    // Excel renders these lists as space-separated labels. Keep the order and
    // leave compound/unknown labels untouched to avoid guessing token boundaries.
    if (labels.length && labels.every(v => typeof v === 'string' && /^\S+$/u.test(v))) return labels.join(' ');
  }
  if (linkFields.includes(field)) {
    const item = Array.isArray(raw) && raw.length === 1 ? raw[0] : raw;
    const value = typeof item === 'string' ? item : item?.link ?? item?.url ?? item?.href;
    if (typeof value === 'string') {
      const markdown = /^\[[^\]\r\n]*\]\((https?:\/\/[^\s]+)\)$/i.exec(value.trim());
      if (markdown) return markdown[1];
      if (/^https?:\/\/\S+$/i.test(value.trim())) return value.trim();
    }
  }
  return original.replace(/\r\n/g, '\n');
}

function describe(row, normalized) {
  const start = day(row['开始时间']);
  const values = columns.map(k => {
    if (k === '开始时间' || k === '截止日期') return day(row[k]) || cell(row[k]);
    const original = cell(row[k]);
    return normalized ? comparisonCell(k,row[k],original) : original;
  });
  const company = cell(row['公司']), position = cell(row['岗位']);
  const keys = [];
  // Link-only matches are weak. A shared company portal is never sufficient
  // to declare that two vacancies are identical.
  if (company && position) keys.push(JSON.stringify([company,position]));
  for (const field of linkFields) {
    const link = values[columns.indexOf(field)];
    if (company && /^https?:\/\//i.test(link)) keys.push(JSON.stringify([company,link]));
  }
  const valueOf = field => values[columns.indexOf(field)];
  let posting = '';
  if (normalized && company && position && start && valueOf('招聘类型') && valueOf('工作地点')) {
    try {
      const url = new URL(valueOf('公告链接'));
      // Only an item-specific announcement can support a probable update.
      if (['http:', 'https:'].includes(url.protocol) &&
          (/\d{3,}|[a-z0-9_-]{14,}/i.test(url.pathname) || [...url.searchParams].some(([k,v]) => /^(?:id|jobid|mid|articleid)$/i.test(k) && v.length >= 3))) {
        posting = JSON.stringify([company,position,start,valueOf('工作地点'),valueOf('招聘类型'),valueOf('届次'),url.href]);
      }
    } catch { /* A text label does not identify a posting. */ }
  }
  return {raw:row, start, keys, values, posting, exact:JSON.stringify(values), populated:values.some(Boolean), identified:Boolean(company && (position || keys.length))};
}

function index(rows) {
  const exact = new Map(), keys = new Set(), postings = new Map();
  for (const row of rows) {
    exact.set(row.exact, (exact.get(row.exact) || 0) + 1);
    for (const key of row.keys) keys.add(key);
    if (row.posting) postings.set(row.posting,(postings.get(row.posting) || 0) + 1);
  }
  return {exact, keys, postings};
}

function classify(history, source, target, normalized) {
  const archived = history.map(row => describe(row,normalized));
  const dates = archived.map(r => r.start).filter(Boolean);
  if (!dates.length) throw new Error('历史快照缺少可解析的开始时间');
  const cutoff = dates.reduce((max, d) => d > max ? d : max);
  const historical = index(archived);
  const incoming = source.map(row => describe(row,normalized));
  const current = index(incoming);
  const unmanaged = target.filter(row => !cell(row['源记录ID'])).map(row => describe(row,normalized));
  const existing = index(unmanaged);
  const mapped = new Set(target.map(r => r['源记录ID']).filter(Boolean));
  const candidate = (r, db) => r.keys.some(key => db.keys.has(key));
  const match = (r, db) => db.exact.has(r.exact) ? 'same_business_values' :
    candidate(r,db) ? 'possible_match' : 'unmatched';
  const checks = unmanaged.map((r,i) => ({row:i+1, business_fields_empty:!r.populated,
    archive:r.populated ? match(r,historical) : null, source:r.populated ? match(r,current) : null}));
  const counts = {};
  const boundaryCounts = {};
  const selected = [];
  const reasons = [];
  incoming.forEach((r, i) => {
    let reason;
    if (mapped.has(source[i].record_id)) reason = 'mapped';
    else if (!r.identified || !r.start) reason = 'review_missing_identity_or_date';
    else if (candidate(r, existing) || existing.exact.has(r.exact)) reason = 'review_existing_target';
    else if (historical.exact.has(r.exact)) {
      reason = historical.exact.get(r.exact) === 1 && current.exact.get(r.exact) === 1 ? 'in_archive' : 'review_multiple';
    } else if (normalized && historical.postings.get(r.posting) === 1 && current.postings.get(r.posting) === 1) {
      reason = 'review_probable_update';
    } else if (normalized && current.exact.get(r.exact) > 1) reason = 'review_multiple';
    else if (candidate(r, historical)) reason = 'review_changed_or_similar';
    else if (r.start < cutoff) reason = 'review_older_unmatched';
    else reason = 'new';
    reasons.push(reason);
    counts[reason] = (counts[reason] || 0) + 1;
    if (r.start === cutoff) boundaryCounts[reason] = (boundaryCounts[reason] || 0) + 1;
    if (reason === 'new' || reason === 'mapped') selected.push(source[i]);
  });
  return {selected, reasons, archived, incoming, summary:{cutoff, archive_rows:history.length, archive_boundary_rows:dates.filter(d=>d===cutoff).length,
    archive_missing_date:history.length-dates.length, counts, boundary_counts:boundaryCounts, unmanaged_target_checks:checks}};
}

function increment(counts, key) {
  counts[key] = (counts[key] || 0) + 1;
}

function diffGroup() {
  return {rows:0, unambiguous_pairs:0, ambiguous_pairs:0, fields:{}, outcomes:{}};
}

// Pick a comparison partner only for diagnostics. Never promote a row to
// "in archive" based on distance, a shared URL or a company/position pair.
export function historyPlan(history, source, target) {
  const original = classify(history, source, target, false);
  const revised = classify(history, source, target, true);
  const byKey = new Map();
  original.archived.forEach((r, i) => {
    for (const key of new Set(r.keys)) {
      if (!byKey.has(key)) byKey.set(key, []);
      byKey.get(key).push(i);
    }
  });
  const all = diffGroup(), boundary = diffGroup();
  const transitions = {};
  original.incoming.forEach((row, i) => {
    const before = original.reasons[i], after = revised.reasons[i];
    if (!transitions[before]) transitions[before] = {};
    increment(transitions[before], after);
    if (before !== 'review_changed_or_similar') return;
    const candidates = new Set(row.keys.flatMap(key => byKey.get(key) || []));
    let best = [], distance = Infinity;
    for (const j of candidates) {
      const other = original.archived[j];
      const differences = columns.filter((_, k) => other.values[k] !== row.values[k]);
      if (differences.length < distance) {
        best = [differences];
        distance = differences.length;
      } else if (differences.length === distance) best.push(differences);
    }
    const groups = row.start === original.summary.cutoff ? [all,boundary] : [all];
    for (const group of groups) {
      group.rows++;
      increment(group.outcomes, after);
      if (best.length === 1) {
        group.unambiguous_pairs++;
        for (const field of best[0]) increment(group.fields, field);
      } else group.ambiguous_pairs++;
    }
  });
  return {selected:revised.selected, summary:{...revised.summary,
    master_preview:preview(revised,target), previous_counts:original.summary.counts, transitions, similar_differences:{all,boundary}}};
}

// A projection of the initial master table, separate from the existing write
// planner. Each source row gets one outcome. Multiple source IDs may describe
// one business row; arbitrarily choosing a winning ID would lose that fact.
function groupBy(rows, keyOf) {
  const groups = new Map();
  for (const row of rows) {
    const key = keyOf(row);
    if (!key) continue;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(row);
  }
  return groups;
}

function detailUrl(value) {
  try {
    const url = new URL(value);
    if (!['http:', 'https:'].includes(url.protocol)) return '';
    const detail = url.hostname === 'mp.weixin.qq.com' &&
      (/^\/s\/[\w-]+\/?$/.test(url.pathname) ||
      (url.pathname === '/s' && ['__biz','mid','idx'].every(k => url.searchParams.get(k))));
    if (detail || /\/(?:jobs?|posts?|notices?|articles?)\/[\w-]*\d[\w-]*\/?$/i.test(url.pathname)) return url.href;
    return '';
  } catch { return ''; }
}

const field = (row, name) => row.values[columns.indexOf(name)];
function distinctSeasons(left, right) {
  return (left === '春招' && right === '秋招') || (left === '秋招' && right === '春招');
}
const mutable = new Set(['截止日期','是否免笔试','备注','招聘亮点','标记','公司行业']);
function preview(revised, targets, onDecision) {
  const {archived, incoming, reasons, summary} = revised;
  const archiveGroups = groupBy(archived, r => r.exact);
  const sourceGroups = groupBy(incoming, r => r.exact);
  const archive = [...archiveGroups.values()].map(group => group[0]);
  const sources = [...sourceGroups.values()].map(group => group[0]);
  const announcement = r => detailUrl(field(r,'公告链接'));
  const archiveLinks = groupBy(archive, announcement);
  const sourceLinks = groupBy(sources, announcement);
  const application = r => detailUrl(field(r,'投递链接'));
  const archiveApplications = groupBy(archive,application);
  const sourceApplications = groupBy(sources,application);
  const archiveKeys = new Map();
  for (const row of archive) {
    for (const key of new Set(row.keys)) {
      if (!archiveKeys.has(key)) archiveKeys.set(key, []);
      archiveKeys.get(key).push(row);
    }
  }

  const history = {raw_rows:archived.length, business_rows:0, duplicate_surplus:0, insufficient_rows:0};
  for (const group of archiveGroups.values()) {
    if (!group[0].identified) history.insufficient_rows += group.length;
    else {
      history.business_rows++;
      history.duplicate_surplus += group.length-1;
    }
  }

  const sourceReasons = groupBy(incoming.map((row,i)=>({row,reason:reasons[i]})), item=>item.row.exact);
  const outcomes = {}, reviewOutcomes = {}, pending = {}, changedFields = {}, unresolvedDifferences = {};
  const pendingByRetention = {keep:0, older:0, undated:0, unrecognized:0};
  let pendingGroupsInWindow = 0;
  let added = 0, updated = 0;
  for (const [exact, entries] of sourceReasons) {
    const row = entries[0].row, before = entries[0].reason;
    const link = announcement(row);
    const archivePeers = link ? archiveLinks.get(link) || [] : [];
    const exactArchive = archiveGroups.get(exact);
    const close = [...new Set(row.keys.flatMap(key => archiveKeys.get(key) || []))];
    let outcome;
    let updatedArchive = archivePeers[0];
    const applyKey=application(row);
    const applyPeers=applyKey ? archiveApplications.get(applyKey) || [] : [];
    const validUrl = text => { try { const url=new URL(text); return url.protocol==='https:' && !url.username && !url.password; } catch { return false; } };
    const sameExcept=(old,excluded)=>columns.every((k,i)=>k===excluded || row.values[i]===old.values[i]);
    if (entries.some(e=>e.reason==='mapped' || e.reason==='review_existing_target')) outcome = 'hold_existing_target';
    else if (!row.identified) outcome = 'hold_insufficient_identity';
    else if (exactArchive) outcome = 'already_in_history';
    else if (!row.start) outcome = 'hold_missing_start';
    else if (applyPeers.length===1 && sourceApplications.get(applyKey)?.length===1 &&
             row.identified && field(row,'公司') && field(row,'岗位') && field(row,'工作地点') && field(row,'招聘类型') &&
             validUrl(field(row,'公告链接')) && sameExcept(applyPeers[0],'公告链接') &&
             !sourceGroups.has(applyPeers[0].exact) &&
             !(sourceLinks.get(announcement(applyPeers[0])) || []).some(peer=>peer.exact!==row.exact)) {
      updatedArchive=applyPeers[0];
      outcome='update_history_in_place';
      updated++;
      increment(changedFields,'公告链接');
    }
    else if (row.posting && archivePeers.length===1 && sourceLinks.get(link)?.length===1 &&
             row.posting === archivePeers[0].posting) {
      const old = archivePeers[0];
      const differences = columns.filter((k,i)=>row.values[i]!==old.values[i]);
      // Preserve archive values when the source cell is empty.
      const applyLink = field(row,'投递链接');
      const oldApply = field(old,'投递链接');
      // Stable one-to-one announcement, unchanged job identity and all other
      // columns. Never equate two different application URLs by domain alone.
      const onlyTracking = differences.length === 1 && differences[0] === '投递链接' &&
        trackingFreeUrl(applyLink) && trackingFreeUrl(applyLink) === trackingFreeUrl(oldApply);
      const sameRecruitment = differences.length===1 && differences[0]==='投递链接' &&
        validUrl(applyLink) && (onlyTracking || !oldApply || (!validUrl(oldApply) && !/^https?:/i.test(oldApply)));
      if (differences.every(k=>mutable.has(k)) || sameRecruitment) {
        const changes = differences.filter(k=>field(row,k));
        for (const k of changes) increment(changedFields,k);
        outcome = changes.length ? 'update_history_in_place' : 'preserve_history';
        if (changes.length) updated++;
      } else outcome = 'hold_changed_business_fields';
    } else if (before === 'new' || (before === 'review_multiple' && !close.length && !archivePeers.length && row.start >= summary.cutoff)) {
      outcome = archivePeers.length || sourceLinks.get(link)?.length > 1 ? 'hold_shared_announcement' : 'new';
    } else if (row.start >= summary.cutoff && link && sourceLinks.get(link)?.length===1 && !archivePeers.length &&
               close.length && close.every(old => announcement(old) && old.start && old.start < row.start &&
                 field(old,'公司') === field(row,'公司') && distinctSeasons(field(old,'招聘类型'),field(row,'招聘类型')))) {
      outcome = 'new_distinct_round';
    } else if (before==='review_older_unmatched') outcome='hold_older_unmatched';
    else if (archivePeers.length>1 || close.length>1 || sourceLinks.get(link)?.length>1) outcome='hold_multiple_candidates';
    else outcome='hold_identity_or_round';
    if (outcome.startsWith('hold_')) {
      const statuses = entries.map(e=>retention(e.row.raw['开始时间']));
      for (const status of statuses) pendingByRetention[status]++;
      if (statuses.includes('keep')) pendingGroupsInWindow++;
    }
    if (onDecision) onDecision(outcome, entries.map(e=>e.row), exactArchive?.[0] ?? updatedArchive);
    if (outcome.startsWith('hold_') && close.length===1) {
      const diff = columns.filter((k,i)=>row.values[i]!==close[0].values[i]).join('、') || '无字段差异';
      unresolvedDifferences[diff]=(unresolvedDifferences[diff] || 0)+entries.length;
    }
    if (outcome==='new' || outcome==='new_distinct_round') added++;
    entries.forEach(({reason},i)=>{
      let result = outcome;
      if (i && !outcome.startsWith('hold_')) result = 'source_duplicate';
      increment(outcomes,result);
      if (reason.startsWith('review_')) {
        if (!reviewOutcomes[reason]) reviewOutcomes[reason]={};
        increment(reviewOutcomes[reason],result);
      }
      if (result.startsWith('hold_')) increment(pending,result);
    });
  }
  const nonemptyTarget = targets.filter(r=>r['源记录ID'] || describe(r,true).populated).length;
  return {history,source_rows:incoming.length,source_outcomes:outcomes,previous_review:reviewOutcomes,
    pending,pending_by_retention:pendingByRetention,pending_groups_in_window:pendingGroupsInWindow,
    frequent_single_candidate_differences:Object.entries(unresolvedDifferences).sort((a,b)=>b[1]-a[1]).slice(0,8),
    changed_fields:changedFields,updates_within_history:updated,new_business_rows:added,
    projected_business_rows:history.business_rows+added,
    target_business_rows_before:nonemptyTarget,target_other_rows_before:targets.length-nonemptyTarget,
    initial_projection_applicable:nonemptyTarget===0};
}


function trackingFreeUrl(text) {
  try {
    const url = new URL(text);
    if (!['http:','https:'].includes(url.protocol) || url.username || url.password) return '';
    for (const name of [...url.searchParams.keys()]) if (/^utm_(source|medium|campaign|term|content)$/i.test(name)) url.searchParams.delete(name);
    return url.href;
  } catch { return ''; }
}

// This local plan carries actual values. Only its numeric summary may be logged.
export function masterRows(history, source, target = [], primary = '同步主键') {
  const revised = classify(history,source,[],true);
  const groups = groupBy(revised.archived,r=>r.exact);
  const records = new Map();
  for (const [exact,group] of groups) {
    if (!group[0].identified) continue;
    const anchor = [...group].sort((a,b)=>String(a.raw.record_id).localeCompare(String(b.raw.record_id),'en'))[0];
    if (!anchor.raw.record_id) throw new Error('归档缺少记录标识');
    records.set(exact,{key:'archive:'+anchor.raw.record_id, archive:anchor, source:null, aliases:[]});
  }
  const result = preview(revised,[],(outcome,rows,old)=>{
    if (outcome.startsWith('hold_')) return;
    const ordered = [...rows].sort((a,b)=>String(a.raw.record_id).localeCompare(String(b.raw.record_id),'en'));
    const first = ordered[0];
    const ids = ordered.map(r=>r.raw.record_id);
    if (ids.some(id=>!id)) throw new Error('源表缺少记录标识');
    if (outcome==='new' || outcome==='new_distinct_round') {
      records.set(first.exact,{key:'source:'+ids[0],archive:null,source:first,aliases:ids});
    } else {
      const entry=records.get(old?.exact);
      if (!entry || entry.source) throw new Error('同一历史记录的来源对应关系不唯一');
      entry.source=first;
      entry.aliases=ids;
    }
  });
  if (records.size!==result.projected_business_rows) throw new Error('总表明细与预览数量不一致');
  // A stored source ID is stronger evidence than a heuristic match on the next run.
  const byKey = new Map([...records.values()].map(row=>[row.key,row]));
  const byAlias = new Map([...records.values()].flatMap(row=>row.aliases.map(id=>[id,row])));
  const liveById = new Map(revised.incoming.map(row=>[row.raw.record_id,row]));
  for (const row of target) {
    const key=row[primary], id=row['源记录ID'], live=liveById.get(id);
    if (!live || typeof key!=='string' || !(key.startsWith('archive:') || key==='source:'+id)) continue;
    const existing=byKey.get(key), classified=byAlias.get(id);
    if (classified?.key===key) continue;
    if (classified || existing?.source) throw new Error('已绑定的源记录与新的匹配冲突');
    if (existing) {existing.source=live; existing.aliases=[id];}
    else if (key==='source:'+id) byKey.set(key,{key,archive:null,source:live,aliases:[id]});
  }
  const withoutDate=row=>JSON.stringify(row.values.filter((_,i)=>columns[i]!=='开始时间'));
  const liveByContent=groupBy(revised.incoming,withoutDate);
  const historicByContent=groupBy([...groups.values()].map(group=>group[0]),withoutDate);
  const retained=[], excluded={older:0,undated:0,unrecognized:0};
  let historical=0, fresh=0;
  for (const entry of byKey.values()) {
    let status=retention((entry.source || entry.archive).raw['开始时间']);
    if (!entry.source && status==='keep') {
      const identity=withoutDate(entry.archive);
      const peers=liveByContent.get(identity) || [];
      if (historicByContent.get(identity)?.length===1 && peers.length===1 &&
          (entry.archive.posting || detailUrl(field(entry.archive,'公告链接')))) {
        const evidence=retention(peers[0].raw['开始时间']);
        if (evidence==='older' || evidence==='undated') status=evidence;
      }
    }
    if (status!=='keep') {excluded[status]++;continue;}
    retained.push(entry);
    if (entry.archive) historical++; else fresh++;
  }
  retained.sort((a,b)=>(a.source || a.archive).start.localeCompare((b.source || b.archive).start) || a.key.localeCompare(b.key));
  return {records:retained,summary:{...result, before_retention_business_rows:records.size,
    retained_history:historical,retained_new:fresh,retention_excluded:excluded,
    keep_from:masterStartDay,projected_business_rows:retained.length},cutoff:revised.summary.cutoff};
}
