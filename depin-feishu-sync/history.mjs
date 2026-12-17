// Both the archive and incoming source are read in full. Start dates describe
// the recruitment, so an older date is not proof that a row was already imported.
const columns = ['公司','公司行业','招聘类型','工作地点','开始时间','截止日期','是否免笔试','岗位','公告链接','投递链接','届次','学历要求','备注','标记','招聘亮点'];
const linkFields = ['公告链接','投递链接'];
const formatter = new Intl.DateTimeFormat('en-CA', {timeZone:'Asia/Shanghai', year:'numeric', month:'2-digit', day:'2-digit'});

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

function describe(row) {
  const start = day(row['开始时间']);
  const values = columns.map(k => {
    if (k === '开始时间' || k === '截止日期') return day(row[k]) || cell(row[k]);
    return cell(row[k]);
  });
  const company = cell(row['公司']), position = cell(row['岗位']);
  const keys = [];
  // Link-only matches are weak. A shared company portal is never sufficient
  // to declare that two vacancies are identical.
  if (company && position) keys.push(JSON.stringify([company,position]));
  for (const field of linkFields) {
    const link = cell(row[field]);
    if (company && /^https?:\/\//i.test(link)) keys.push(JSON.stringify([company,link]));
  }
  return {start, keys, exact:JSON.stringify(values), populated:values.some(Boolean), identified:Boolean(company && (position || keys.length))};
}

function index(rows) {
  const exact = new Map(), keys = new Set();
  for (const row of rows) {
    exact.set(row.exact, (exact.get(row.exact) || 0) + 1);
    for (const key of row.keys) keys.add(key);
  }
  return {exact, keys};
}

export function historyPlan(history, source, target) {
  const archived = history.map(describe);
  const dates = archived.map(r => r.start).filter(Boolean);
  if (!dates.length) throw new Error('历史快照缺少可解析的开始时间');
  const cutoff = dates.reduce((max, d) => d > max ? d : max);
  const historical = index(archived);
  const incoming = source.map(describe);
  const current = index(incoming);
  const unmanaged = target.filter(row => !cell(row['源记录ID'])).map(describe);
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
  incoming.forEach((r, i) => {
    let reason;
    if (mapped.has(source[i].record_id)) reason = 'mapped';
    else if (!r.identified || !r.start) reason = 'review_missing_identity_or_date';
    else if (candidate(r, existing) || existing.exact.has(r.exact)) reason = 'review_existing_target';
    else if (historical.exact.has(r.exact)) {
      reason = historical.exact.get(r.exact) === 1 && current.exact.get(r.exact) === 1 ? 'in_archive' : 'review_multiple';
    } else if (candidate(r, historical)) reason = 'review_changed_or_similar';
    else if (r.start < cutoff) reason = 'review_older_unmatched';
    else reason = 'new';
    counts[reason] = (counts[reason] || 0) + 1;
    if (r.start === cutoff) boundaryCounts[reason] = (boundaryCounts[reason] || 0) + 1;
    if (reason === 'new' || reason === 'mapped') selected.push(source[i]);
  });
  return {selected, summary:{cutoff, archive_rows:history.length, archive_boundary_rows:dates.filter(d=>d===cutoff).length,
    archive_missing_date:history.length-dates.length, counts, boundary_counts:boundaryCounts, unmanaged_target_checks:checks}};
}
