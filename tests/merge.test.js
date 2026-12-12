import assert from 'node:assert/strict';
import test from 'node:test';
import {evidence, decision, announcement, announcements, mergeReview, succession} from '../app/readings.js';
import {integrity} from '../room/verify.js';
import {desk, notice, reference, review} from './support.js';

function pairWithConflict(app) {
  const left = app.create({statement: '港湾周末晨间服务安排'});
  app.cite(left, 'notice', 1, 'support');
  app.cite(left, 'rounds', 1, 'support');
  app.act('review', {id: left, ...review});
  app.act('release', {id: left, ...notice, heading: '港湾来件说明'});
  const right = app.create({statement: '同一服务安排的松岭补充'});
  app.cite(right, 'notice', 1, 'contrary');
  app.cite(right, 'room', 1, 'contrary');
  app.act('review', {id: right, ...review, outcome: 'contradicted', explanation: '现有材料均指向停用。'});
  app.act('release', {id: right, ...notice, heading: '松岭补充说明'});
  return [left, right];
}

const mergedStatement = {
  statement: '港湾与松岭合并后的服务安排', district: 'harbor', from: 4, through: 8,
};

test('并案保留两案全部材料来源，同段不同判定必须显式裁定且原案不归档', t => {
  const app = desk(t);
  const [left, right] = pairWithConflict(app);
  const preview = mergeReview(app.load(), left, right);
  assert.deepEqual(preview.conflicts, ['notice:1:1']);
  assert.deepEqual(preview.aligned, []);
  assert.deepEqual(preview.unique.sort(), ['room:1:1', 'rounds:1:1']);
  const before = app.load();
  assert.throws(() => app.act('merge', {idFrom: left, idTo: right, ...mergedStatement, resolutions: {}}),
    {code: 'merge_conflict'});
  assert.throws(() => app.act('merge', {idFrom: left, idTo: right, ...mergedStatement,
    resolutions: {'notice:1:1': 'context'}}), {code: 'merge_conflict'});
  assert.throws(() => app.act('merge', {idFrom: left, idTo: right, ...mergedStatement,
    resolutions: {'notice:1:1': 'support', 'unknown:1:1': 'support'}}), {code: 'bad_resolution'});
  assert.deepEqual(app.load(), before);
  assert.equal(before.claims[left].retired, null);
  assert.equal(before.claims[right].retired, null);

  const receipt = app.act('merge', {idFrom: left, idTo: right, ...mergedStatement,
    resolutions: {'notice:1:1': 'support'}});
  const merged = receipt.claimId;
  assert.equal(merged, 'C-003');
  const state = app.load();
  assert.equal(state.claims[left].mergedInto, merged);
  assert.equal(state.claims[right].mergedInto, merged);
  assert.equal(state.claims[left].retired, null);
  assert.equal(state.claims[right].retired, null);
  assert.equal(decision(state, left).summary.phase, 'merged');
  assert.equal(decision(state, right).summary.phase, 'merged');
  assert.equal(evidence(state, merged).summary.phase, 'collecting');

  const combined = evidence(state, merged);
  assert.deepEqual(combined.references.map(item => item.key).sort(),
    ['notice:1:1', 'room:1:1', 'rounds:1:1']);
  const chosen = combined.references.find(item => item.key === 'notice:1:1');
  assert.equal(chosen.orientation, 'support');
  assert.match(chosen.note, /原文用作核对/u);
  assert.equal(integrity(state), true);
});

test('已并案两编号仍可独立打开原稿并追到现行说明，关系页不含旧稿全文', t => {
  const app = desk(t);
  const [left, right] = pairWithConflict(app);
  const {claimId: merged} = app.act('merge', {idFrom: left, idTo: right, ...mergedStatement,
    resolutions: {'notice:1:1': 'support'}});
  const state = app.load();
  assert.throws(() => app.cite(left, 'survey', 1, 'context'), {code: 'already_merged'});
  assert.throws(() => app.act('detach', {id: left, key: 'notice:1:1', reason: '调整'}), {code: 'already_merged'});
  assert.throws(() => app.act('review', {id: left, ...review}), {code: 'already_merged'});
  assert.throws(() => app.act('release', {id: left, ...notice}), {code: 'already_merged'});
  assert.throws(() => app.act('archive', {id: left, reason: '尝试归档'}), {code: 'already_merged'});
  const oldEvidence = evidence(state, left);
  assert.equal(oldEvidence.summary.id, left);
  assert.equal(oldEvidence.references.length, 2);
  const oldNotice = announcement(state, 'N-001');
  assert.equal(oldNotice.claimId, left);
  assert.equal(oldNotice.trace.claimId, merged);
  assert.deepEqual(oldNotice.trace.notices, []);
  const links = succession(state, merged);
  assert.deepEqual(links.roots.map(item => item.id), [left, right]);
  assert.deepEqual(links.roots.flatMap(item => item.notices.map(note => note.id)), ['N-001', 'N-002']);
  assert.equal(JSON.stringify(links).includes(oldNotice.references[0].quote), false);
  assert.deepEqual(announcements(state, left).items[0].trace.claimId, merged);
  assert.equal(state.claims[merged].events.some(event => event.type === 'merged'), true);
  assert.equal(state.claims[left].events.at(-1).into, merged);
});

test('另一窗口先改了引用范围时，旧版并案操作报冲突且两原案均不归档', t => {
  const app = desk(t);
  const [left, right] = pairWithConflict(app);
  const snapshot = app.load();
  app.cite(left, 'survey', 1, 'context');
  assert.throws(() => app.apply('merge', 'stale_merge_01', {
    version: snapshot.version, idFrom: left, idTo: right, ...mergedStatement,
    resolutions: {'notice:1:1': 'support'},
  }), {code: 'stale'});
  const state = app.load();
  assert.equal(state.claims[left].mergedInto, null);
  assert.equal(state.claims[right].mergedInto, null);
  assert.equal(state.claims[left].retired, null);
  assert.equal(state.claims[right].retired, null);
  const fresh = app.act('merge', {idFrom: left, idTo: right, ...mergedStatement,
    resolutions: {'notice:1:1': 'support'}});
  assert.equal(fresh.claimId, 'C-003');
});

test('归档案、已并案和同一陈述不能再次并案，一致判定不接受改判', t => {
  const app = desk(t);
  const [left, right] = pairWithConflict(app);
  assert.throws(() => mergeReview(app.load(), left, left), {code: 'not_found'});
  const {claimId: merged} = app.act('merge', {idFrom: left, idTo: right, ...mergedStatement,
    resolutions: {'notice:1:1': 'support'}});
  assert.throws(() => app.act('merge', {idFrom: left, idTo: merged, ...mergedStatement, resolutions: {}}),
    {code: 'already_merged'});
  const another = app.create();
  app.cite(another, 'digest', 1, 'support');
  app.cite(another, 'rounds', 1, 'support');
  app.act('review', {id: another, ...review});
  app.act('archive', {id: another, reason: '单独交档'});
  const third = app.create();
  assert.throws(() => app.act('merge', {idFrom: another, idTo: third, ...mergedStatement, resolutions: {}}),
    {code: 'archived'});
  const aligned = app.create({statement: '两侧判定一致的并案'});
  app.cite(aligned, 'notice', 1, 'support');
  assert.throws(() => app.act('merge', {idFrom: aligned, idTo: third, ...mergedStatement,
    resolutions: {'notice:1:1': 'contrary'}}), {code: 'bad_resolution'});
});

test('并案后承接案可独立核验签发，旧公告谱系与原稿保持不变', t => {
  const app = desk(t);
  const [left, right] = pairWithConflict(app);
  const frozen = announcement(app.load(), 'N-001');
  const {claimId: merged} = app.act('merge', {idFrom: left, idTo: right, ...mergedStatement,
    resolutions: {'notice:1:1': 'support'}});
  app.act('detach', {id: merged, key: 'room:1:1', reason: '该停用告示与现行范围无关'});
  app.cite(merged, 'digest', 1, 'support');
  const basis = evidence(app.load(), merged);
  assert.deepEqual(basis.supports, ['library', 'volunteer']);
  assert.equal(basis.outcome, 'supported');
  app.act('review', {id: merged, ...review});
  const published = app.act('release', {id: merged, ...notice, heading: '合并后现行说明'});
  const state = app.load();
  assert.deepEqual(announcement(state, 'N-001').references, frozen.references);
  const current = announcement(state, published.noticeId);
  assert.equal(current.supersedes, null);
  assert.equal(succession(state, merged).roots[0].notices[0].id, 'N-001');
  assert.equal(integrity(state), true);
});
