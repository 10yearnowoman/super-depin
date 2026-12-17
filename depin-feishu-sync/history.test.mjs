import test from 'node:test';
import assert from 'node:assert/strict';
import {historyPlan} from './history.mjs';

const job = (id, date, company, more = {}) => ({record_id:id, 开始时间:date, 公司:company, 岗位:'分析员', ...more});

test('uses latest date in the entire archive and keeps new jobs on that date', () => {
  const a = job('a','2026/10/02','甲');
  const b = job('b','2026/09/03','乙');
  const rows = [job('s1','2026-10-02','甲'),job('s2','2026-10-01T16:00:00Z','丙'),job('s3','2026-10-03','丁'),
    job('s4','2026-09-30','戊'),job('s5','bad date','己')];
  const result = historyPlan([a,b],rows,[]);
  assert.deepEqual(result.selected.map(x=>x.record_id),['s2','s3']);
  assert.deepEqual(result.summary.counts,{in_archive:1,new:2,review_older_unmatched:1,review_missing_identity_or_date:1});
  assert.deepEqual(result.summary.boundary_counts,{in_archive:1,new:1});
});

test('preserves previously mapped records and flags changed, duplicate and unmanaged matches', () => {
  const a = job('a','2026-10-02','甲');
  const b = job('b','2026-10-02','乙');
  const rows = [a,job('s2','2026-10-03','乙'),job('s3','2026-10-04','丙'),job('s4','2025-01-01','丁')];
  const target = [{record_id:'t1'},rows[2],{源记录ID:'s4'}];
  const result = historyPlan([a,a,b],rows,target);
  assert.deepEqual(result.selected.map(x=>x.record_id),['s4']);
  assert.deepEqual(result.summary.counts,{review_multiple:1,review_changed_or_similar:1,review_existing_target:1,mapped:1});
  assert.deepEqual(result.summary.unmanaged_target_checks,[
    {row:1,business_fields_empty:true,archive:null,source:null},
    {row:2,business_fields_empty:false,archive:'unmatched',source:'same_business_values'},
  ]);
});
