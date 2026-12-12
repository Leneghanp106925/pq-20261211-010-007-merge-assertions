import assert from 'node:assert/strict';
import test from 'node:test';
import {http, notice, reference, review} from './support.js';

test('并案预览、冲突裁定与承接关系走同一 HTTP 路径，旧稿全文不随关系页返回', async t => {
  const app = await http(t);
  const left = app.create({statement: '港湾来件的服务安排'});
  app.cite(left, 'notice', 1, 'support');
  app.cite(left, 'rounds', 1, 'support');
  app.act('review', {id: left, ...review});
  app.act('release', {id: left, ...notice, heading: '港湾来件说明'});
  const right = app.create({statement: '松岭补充的服务安排'});
  app.cite(right, 'notice', 1, 'contrary');
  app.cite(right, 'room', 1, 'contrary');
  app.act('review', {id: right, ...review, outcome: 'contradicted', explanation: '材料指向停用。'});
  app.act('release', {id: right, ...notice, heading: '松岭补充说明'});

  const preview = await (await app.get('/api/merge-review?from=' + left + '&to=' + right)).json();
  assert.deepEqual(preview.conflicts, ['notice:1:1']);
  assert.equal(preview.sources.length, 2);

  const missing = await app.get('/api/merge-review?from=' + left + '&to=' + left);
  assert.equal(missing.status, 404);
  const bad = await app.get('/api/merge-review?from=' + left);
  assert.equal(bad.status, 400);

  const conflict = await app.post('merge', 'http_merge_conflict', {
    idFrom: left, idTo: right, statement: '合并陈述', district: 'harbor', from: 4, through: 8,
    resolutions: {},
  });
  assert.equal(conflict.status, 409);
  const body = await conflict.json();
  assert.equal(body.error, 'merge_conflict');
  assert.deepEqual(body.details.options, ['support', 'contrary']);

  const done = await app.post('merge', 'http_merge_ok', {
    idFrom: left, idTo: right, statement: '合并陈述', district: 'harbor', from: 4, through: 8,
    resolutions: {'notice:1:1': 'support'},
  });
  assert.equal(done.status, 201);
  const merged = (await done.json()).claimId;

  const relation = await (await app.get('/api/succession/' + merged)).json();
  assert.deepEqual(relation.roots.map(item => item.id), [left, right]);
  const ids = relation.roots.flatMap(item => item.notices.map(item => item.id));
  assert.deepEqual(ids, ['N-001', 'N-002']);
  const raw = JSON.stringify(relation);
  assert.equal(raw.includes('quote'), false);
  assert.equal(raw.includes('paragraphs'), false);
  assert.equal(raw.includes('周末晨间'), false);

  const frozen = await (await app.get('/api/notices/N-001')).json();
  assert.equal(frozen.trace.claimId, merged);
  assert.equal(frozen.references.length, 2);

  const stale = await app.post('attach', 'http_after_merge', {id: left, ...reference('survey')});
  assert.equal(stale.status, 409);
  assert.equal((await stale.json()).error, 'already_merged');
});
