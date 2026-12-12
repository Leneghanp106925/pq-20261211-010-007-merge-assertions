import assert from 'node:assert/strict';
import test from 'node:test';
import {readFile, writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {compile, verifyBundle} from '../performance/compile.js';
import {confirmStages} from '../performance/checkpoints.js';
import {spare} from './support.js';

test('双构建入口一致，拆包的四个工作区均由交互按需引入', async t => {
  const target = await spare(t);
  const bundle = await compile(target);
  assert.deepEqual(await verifyBundle(target), bundle);
  assert.equal(bundle.single.length, 1);
  assert.equal(bundle.split.length, 5);
  const first = bundle.split.find(item => item.entry);
  const later = bundle.split.filter(item => item.lazy);
  assert.deepEqual(later.map(item => item.source).sort(), ['materials.js', 'merges.js', 'notices.js', 'review.js']);
  assert.deepEqual(first.direct, []);
  assert.deepEqual([...new Set(first.dynamic)].sort(), later.map(item => item.file).sort());
  assert.ok(first.actual <= bundle.single[0].actual * 0.8);
  for (const item of later) {
    assert.match(item.file, /^parts\/[a-z]+-[\w-]+\.js$/u);
    const compiled = await readFile(join(target, 'split', item.file));
    assert.equal(compiled.length, item.actual);
    assert.ok(item.compressed <= item.actual);
  }
  const single = await readFile(join(target, 'single', 'index.html'), 'utf8');
  const split = await readFile(join(target, 'split', 'index.html'), 'utf8');
  assert.equal(split, single);
  assert.match(single, /type="module" src="\/main.js"/u);
  assert.doesNotMatch(split, /modulepreload/u);
});

test('实际字节校验识别同长度被篡改的输出', async t => {
  const folder = await spare(t);
  const result = await compile(folder);
  const item = result.split.find(chunk => chunk.lazy);
  const filename = join(folder, 'split', item.file);
  const bytes = await readFile(filename);
  bytes[3] ^= 8;
  await writeFile(filename, bytes);
  await assert.rejects(verifyBundle(folder), /构建字节与清单不符/u);
});

test('浏览器验收不接受延后阶段才计算首屏限制或混入无关 API', () => {
  const measured = {
    stages: [
      {name: 'inbox', api: ['/api/desk'], shift: 0, paint: 420},
      {name: 'materials', api: ['/api/evidence/C-001', '/api/sources', '/api/source-pair/notice'], shift: 0},
      {name: 'review', api: ['/api/decision/C-001', '/api/apply/review', '/api/apply/release'], shift: 0},
      {name: 'notice', api: ['/api/notices/N-001'], shift: 0},
      {name: 'revisit', api: ['/api/delta', '/api/notices/N-001'], shift: 0},
      {name: 'merge', api: ['/api/merge-review'], shift: 0},
      {name: 'succession', api: ['/api/apply/merge', '/api/succession/C-004'], shift: 0},
      {name: 'oldnotice', api: ['/api/notices/N-003'], shift: 0},
    ],
  };
  assert.doesNotThrow(() => confirmStages(measured, measured));
  const prefetched = structuredClone(measured);
  prefetched.stages[0].api.push('/api/sources');
  assert.throws(() => confirmStages(measured, prefetched), /不需要的资料/u);
  const overflow = structuredClone(measured);
  overflow.stages[4].shift = 0.1;
  assert.throws(() => confirmStages(measured, overflow), /布局变化/u);
  const leaked = structuredClone(measured);
  leaked.stages[6].api.push('/api/sources');
  assert.throws(() => confirmStages(measured, leaked), /不需要的资料/u);
});
