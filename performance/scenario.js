import assert from 'node:assert/strict';

const button = (page, name) => page.getByRole('button', {name, exact: true});
const heading = (page, name) => page.getByRole('heading', {name, exact: true});
const labeled = (page, name) => page.getByLabel(name, {exact: true});

async function state(page, path) {
  const response = await page.request.get(path);
  assert.equal(response.status(), 200);
  return response.json();
}

export async function cite(page, source, edition, nature, note, interrupt = false) {
  await button(page, '查阅 ' + source + '/' + edition).click();
  await labeled(page, '引用性质').selectOption(nature);
  await labeled(page, '引用说明').fill(note);
  const route = '**/api/apply/attach';
  if (interrupt) {
    await page.route(route, async interception => {
      const original = await interception.fetch();
      assert.equal(original.status(), 201);
      await interception.abort('connectionreset');
    }, {times: 1});
  }
  await button(page, '保存引用').click();
  if (interrupt) {
    await page.getByRole('status').filter({hasText: '未收到回执'}).waitFor();
    await button(page, '重试原操作').click();
    await page.getByRole('status').filter({hasText: '已找回原回执'}).waitFor();
  }
  await page.locator('[data-reference="' + source + ':' + edition + ':1"]').waitFor();
  await button(page, '返回材料目录').click();
}

async function review(page, outcome, note) {
  await labeled(page, '核验结论').selectOption(outcome);
  await labeled(page, '核验员').fill('复核席');
  await labeled(page, '核验说明').fill(note);
  await button(page, '确认核验').click();
  await heading(page, '本版核验').waitFor();
}

async function release(page, title, id) {
  await labeled(page, '公告标题').fill(title);
  await labeled(page, '签发岗位').fill('公共说明席');
  await button(page, '签发公告').click();
  if (id) await button(page, '查看 ' + id).waitFor();
}

async function download(page, id) {
  const event = page.waitForEvent('download');
  await page.getByRole('link', {name: '下载 ' + id + ' 原稿'}).click();
  const item = await event;
  assert.equal(item.suggestedFilename(), 'notice-' + id + '.txt');
  const stream = await item.createReadStream();
  stream.setEncoding('utf8');
  let body = '';
  for await (const chunk of stream) body += chunk;
  return body;
}

async function register(page, statement, district = 'harbor', from = '4', through = '8') {
  await button(page, '待核陈述').click();
  await heading(page, '待核陈述').waitFor();
  const entry = page.locator('details', {hasText: '登记陈述'}).first();
  if (!(await entry.evaluate(node => node.open))) await entry.locator('summary').click();
  await labeled(page, '待核陈述').fill(statement);
  await labeled(page, '适用片区').selectOption(district);
  await labeled(page, '开始日').fill(from);
  await labeled(page, '结束日').fill(through);
  await button(page, '登记待核陈述').click();
}

async function prepareClaim(page, id, citations, outcome, explanation, headingText) {
  const statement = id + ' 服务安排';
  await register(page, statement);
  await heading(page, statement).waitFor();
  await button(page, '查阅 ' + id + ' 材料').click();
  await heading(page, id + ' 材料对照').waitFor();
  for (const [source, nature, note] of citations) {
    await cite(page, source, 1, nature, note);
  }
  await button(page, '转到核验').click();
  await heading(page, id + ' 核验与签发').waitFor();
  await review(page, outcome, explanation);
  await release(page, headingText, null);
}

async function mergeFlow(page, observe) {
  await button(page, '待核陈述').click();
  await heading(page, '待核陈述').waitFor();
  await prepareClaim(page, 'C-002',
    [['notice', 'support', '港湾来件支持晨间开放'], ['rounds', 'support', '志愿者独立印证']],
    'supported', '两份独立来源支持。', '港湾来件核验');
  await prepareClaim(page, 'C-003',
    [['notice', 'contrary', '同版公告段落被本席判为反证'], ['room', 'contrary', '场地停用告示']],
    'contradicted', '现有材料均指向停用。', '松岭补充核验');

  const board = await state(page, '/api/desk');
  const [third, second] = board.claims;
  const left = second.id;
  const right = third.id;
  const merged = 'C-004';
  await button(page, '待核陈述').click();
  await page.getByText('并案两条陈述', {exact: true}).click();
  await labeled(page, '来源陈述一').selectOption(left);
  await labeled(page, '来源陈述二').selectOption(right);
  await button(page, '核对并案材料').click();
  await heading(page, '并案核对 ' + left + ' 与 ' + right).waitFor();
  await page.locator('[data-conflict="notice:1:1"]').waitFor();
  await observe('merge');

  await page.getByLabel(/保留哪一种引用判定/u).selectOption('support');
  await labeled(page, '承接陈述').fill('并案后的同一条服务安排');
  await button(page, '正式并案').click();
  await heading(page, merged + ' 承接关系').waitFor();
  await page.locator('[data-root="' + left + '"]').waitFor();
  await page.locator('[data-root="' + right + '"]').waitFor();
  const leftNotice = (await state(page, '/api/notices?claim=' + left)).items[0].id;
  const rightNotice = (await state(page, '/api/notices?claim=' + right)).items[0].id;
  await page.getByRole('button', {name: '打开 ' + leftNotice}).waitFor();
  await page.getByRole('button', {name: '打开 ' + rightNotice}).waitFor();
  const relation = await state(page, '/api/succession/' + merged);
  assert.deepEqual(relation.roots.map(item => item.id), [left, right]);
  assert.deepEqual(relation.roots.flatMap(item => item.notices.map(item => item.id)),
    [leftNotice, rightNotice]);
  assert.equal(JSON.stringify(relation).includes('周末晨间服务'), false);
  await observe('succession');

  await button(page, '打开 ' + leftNotice).click();
  await heading(page, leftNotice + ' · 港湾来件核验').waitFor();
  await page.getByRole('button', {name: '打开承接关系 ' + merged}).waitFor();
  const old = await state(page, '/api/notices/' + leftNotice);
  assert.equal(old.trace.claimId, merged);
  assert.equal(old.references.length, 2);
  await observe('oldnotice');
  return {left, right, merged, leftNotice, rightNotice};
}

export async function exercise(page, observe) {
  await page.goto('/', {waitUntil: 'networkidle'});
  await heading(page, '待核陈述').waitFor();
  assert.ok(await labeled(page, '待核陈述').isEditable());
  await observe('inbox');
  await labeled(page, '待核陈述').fill('港湾阅读点周末晨间开放');
  await labeled(page, '适用片区').selectOption('harbor');
  await button(page, '登记待核陈述').click();
  await heading(page, '港湾阅读点周末晨间开放').waitFor();

  await button(page, '查阅 C-001 材料').click();
  await heading(page, 'C-001 材料对照').waitFor();
  await button(page, '比较 notice 原文版次').click();
  await heading(page, 'notice · 版次 1 → 2').waitFor();
  await page.getByRole('table', {name: '原文变动'}).waitFor();
  await button(page, '返回材料目录').click();
  await cite(page, 'notice', 1, 'support', '原公告表述', true);
  await cite(page, 'digest', 1, 'support', '转述同一公告');
  const sameRoot = await state(page, '/api/evidence/C-001');
  assert.deepEqual(sameRoot.supports, ['library']);
  assert.equal(sameRoot.outcome, 'insufficient');
  await cite(page, 'rounds', 1, 'support', '现场记录可独立印证');
  await cite(page, 'hill', 1, 'contrary', '另一片区的通告');
  const valid = await state(page, '/api/evidence/C-001');
  assert.equal(valid.outcome, 'supported');
  assert.equal(valid.excluded, 1);
  await observe('materials');

  await button(page, '转到核验').click();
  await heading(page, 'C-001 核验与签发').waitFor();
  await review(page, 'supported', '两组各自独立，另一区域不适用。');
  await release(page, '第一期核验', 'N-001');
  await observe('review');
  await button(page, '查看 N-001').click();
  await heading(page, 'N-001 · 第一期核验').waitFor();
  const original = await download(page, 'N-001');
  assert.match(original, /有独立支持/u);
  await observe('notice');

  await button(page, '待核陈述').click();
  await button(page, '查阅 C-001 材料').click();
  await heading(page, 'C-001 材料对照').waitFor();
  await cite(page, 'room', 1, 'contrary', '适用范围内另有停用公告');
  await button(page, '转到核验').click();
  await page.getByText(/待重审.*存在冲突/u).waitFor();
  assert.equal(await button(page, '签发公告').count(), 0);
  await review(page, 'disputed', '新加入的场地管理记录与原结论抵触。');
  await release(page, '第二期核验', 'N-002');

  await button(page, '核验公告').click();
  await heading(page, '核验公告').waitFor();
  await page.getByText('比较 C-001 公开版次', {exact: true}).click();
  await button(page, '比较 C-001').click();
  await heading(page, 'N-001 → N-002').waitFor();
  const delta = await state(page, '/api/delta?earlier=N-001&later=N-002');
  assert.deepEqual(delta.conclusion, {before: 'supported', after: 'disputed'});
  assert.equal(delta.added[0].key, 'room:1:1');
  await button(page, '返回公告列表').click();
  await button(page, '打开 N-001').click();
  await heading(page, 'N-001 · 第一期核验').waitFor();
  assert.equal(await download(page, 'N-001'), original);
  const current = await state(page, '/api/notices/N-002');
  await observe('revisit');

  await mergeFlow(page, observe);
  const lineage = await state(page, '/api/succession/C-004');
  return {original, delta, current, sameRoot: sameRoot.outcome, lineage};
}
