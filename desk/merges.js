import {elm, button, field, choices, submit, titled, list} from './elements.js';
import {scopeFields, scopeForm} from './inbox.js';
import {read} from './requests.js';

const orientationName = {support: '支持', contrary: '反证', context: '背景'};
const scopeName = {
  applies: '完整适用', partially_applies: '只覆盖部分日期', another_district: '其他片区', another_period: '其他时段',
};

function referenceRows(items) {
  return list('来源引用', ['材料段落', '引用判定', '适用范围', '附注'], items.map(item =>
    [item.key, orientationName[item.orientation], scopeName[item.scope], item.note]));
}

function sourceCard(source) {
  return elm('article', {class: 'record'},
    elm('h3', {}, source.id + ' · ' + source.statement),
    elm('p', {class: 'subtle'}, source.scope.district + ' 第 ' + source.scope.from + ' 至 ' + source.scope.through + ' 日'),
    referenceRows(source.references));
}

function sharedLine(data, key, go) {
  const left = data.sources[0].references.find(item => item.key === key);
  const right = data.sources[1].references.find(item => item.key === key);
  const conflict = data.conflicts.includes(key);
  return elm('article', {class: 'record', 'data-conflict': key},
    elm('h3', {}, key + (conflict ? ' · 引用判定冲突' : ' · 两案判定一致')),
    elm('p', {}, data.sources[0].id + '：' + orientationName[left.orientation] +
      '；' + data.sources[1].id + '：' + orientationName[right.orientation]),
    conflict ? elm('p', {class: 'subtle'}, '请在下方并案表单内明确保留哪一种判定，系统不会默默覆盖。')
      : elm('p', {class: 'subtle'}, '并案时沿用该判定，不接受默默改判。'),
    button('返回待核陈述', () => go({view: 'inbox'})));
}

async function mergeView(target, signal, send, go, dashboard) {
  const data = await read('/api/merge-review', signal, {from: target.from, to: target.to});
  const conflictCards = data.conflicts.map(key => sharedLine(data, key, go));
  const resolutionFields = data.conflicts.map((key, index) => {
    const left = data.sources[0].references.find(item => item.key === key);
    const right = data.sources[1].references.find(item => item.key === key);
    return choices('保留哪一种引用判定（' + key + '）', 'resolution-' + index, [
      {id: left.orientation, name: data.sources[0].id + ' 的「' + orientationName[left.orientation] + '」'},
      {id: right.orientation, name: data.sources[1].id + ' 的「' + orientationName[right.orientation] + '」'},
    ]);
  });
  const aligned = data.aligned.length ? list('判定一致、直接沿用的段落', ['段落'], data.aligned.map(key => [key]))
    : elm('p', {class: 'quiet'}, '无一致共用段落');
  const unique = data.unique.length
    ? list('各自独有、随案保留来源的材料', ['段落', '所在原案'], data.unique.map(key =>
      [key, data.sources.filter(source => source.references.some(item => item.key === key)).map(item => item.id).join('、')]))
    : elm('p', {class: 'quiet'}, '无独有材料');
  const first = data.sources[0];
  return titled('并案核对 ' + first.id + ' 与 ' + data.sources[1].id,
    elm('p', {class: 'subtle'}, '两条原案都会保留并可独立打开；冲突段落必须明确选择一种判定，系统不会默默覆盖。'),
    ...data.sources.map(sourceCard),
    ...conflictCards,
    aligned, unique,
    submit('正式并案', values => {
      const resolutions = {};
      data.conflicts.forEach((key, index) => {
        resolutions[key] = values['resolution-' + index];
      });
      send('merge', {
        idFrom: target.from, idTo: target.to,
        statement: values.statement, ...scopeForm(values), resolutions,
      });
    }, [
      ...resolutionFields,
      field('承接陈述', 'statement', {maxlength: 160, value: first.statement}),
      ...scopeFields(dashboard.districts, first.scope),
    ]));
}

function successionView(data, go) {
  return titled(data.current.id + ' 承接关系',
    elm('p', {}, '现行说明：' + data.current.statement),
    elm('p', {class: 'subtle'}, '本页只列编号与谱系，旧稿全文需逐份打开，不随关系页加载。'),
    ...data.roots.map(root => elm('article', {class: 'record', 'data-root': root.id},
      elm('h3', {}, root.id + ' · ' + root.statement),
      elm('p', {class: 'subtle'}, '已由 ' + root.mergedInto + ' 承接'),
      list(root.id + ' 已签发原稿', ['公告编号', '记录版次', '标题'], root.notices.map(item =>
        [item.id, item.record, item.heading])),
      elm('div', {class: 'row'},
        button('查阅 ' + root.id + ' 原稿', () => go({view: 'evidence', id: root.id})),
        ...root.notices.map(item => button('打开 ' + item.id, () => go({view: 'notices', notice: item.id})))))),
    button('转到现行核验', () => go({view: 'review', id: data.current.id})),
    button('返回待核陈述', () => go({view: 'inbox'})));
}

export async function paint({dashboard, target, signal, send, go}) {
  if (target.view === 'succession') {
    return successionView(await read('/api/succession/' + target.id, signal, {version: dashboard.version}), go);
  }
  return mergeView(target, signal, send, go, dashboard);
}
