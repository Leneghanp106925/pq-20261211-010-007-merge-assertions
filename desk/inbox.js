import {elm, choices, field, submit, button, titled} from './elements.js';

export function scopeFields(options, scope = {}) {
  return [
    choices('适用片区', 'district', options, scope.district),
    field('开始日', 'from', {type: 'number', min: 1, max: 31, value: scope.from ?? 4}),
    field('结束日', 'through', {type: 'number', min: 1, max: 31, value: scope.through ?? 8}),
  ];
}

export function scopeForm(values) {
  return {...values, from: Number(values.from), through: Number(values.through)};
}

function card(claim, go) {
  const merged = claim.mergedInto;
  return elm('article', {class: 'record', 'data-id': claim.id},
    elm('div', {class: 'row'}, elm('h3', {}, claim.statement),
      elm('span', {class: 'phase'}, claim.phaseLabel)),
    elm('p', {class: 'subtle'}, `${claim.id} · ${claim.area}第 ${claim.scope.from} 至 ${claim.scope.through} 日 · ${claim.referenceCount} 则引用` +
      (merged ? ' · 已由 ' + merged + ' 承接' : claim.mergedFrom ? ' · 承接 ' + claim.mergedFrom.join('、') : '')),
    elm('div', {class: 'row'}, button('查阅 ' + claim.id + ' 材料', () => go({view: 'evidence', id: claim.id})),
      merged ? button('打开承接关系 ' + merged, () => go({view: 'succession', id: merged}))
        : button('核验 ' + claim.id, () => go({view: 'review', id: claim.id}))));
}

function mergeDesk(board, go) {
  const open = board.claims.filter(item => !item.mergedInto && item.phase !== 'closed');
  const options = open.map(item => ({id: item.id, name: item.id + ' · ' + item.statement}));
  if (options.length < 2) return elm('p', {class: 'quiet'}, '至少两条在办陈述才能并案');
  return elm('details', {}, elm('summary', {}, '并案两条陈述'),
    submit('核对并案材料', values => go({view: 'merge', from: values.idFrom, to: values.idTo}), [
      choices('来源陈述一', 'idFrom', options),
      choices('来源陈述二', 'idTo', options, options[1]?.id),
    ]));
}

export function showDesk(board, send, go, filter, choose) {
  const filters = [
    {id: 'all', name: '全部陈述'}, {id: 'active', name: '待办理'},
    {id: 'reviewed', name: '已核验'}, {id: 'closed', name: '已归档'},
    {id: 'merged', name: '已并案'},
  ];
  const selector = choices('查看状态', 'filter', filters, filter);
  selector.querySelector('select').addEventListener('change', event => choose(event.target.value));
  const cards = board.claims.filter(item => filter === 'all' || item.phase === filter ||
    (filter === 'active' && ['collecting', 'needs_review'].includes(item.phase)));
  return titled('待核陈述', elm('details', {open: !board.claims.length}, elm('summary', {}, '登记陈述'),
    submit('登记待核陈述', values => send('open', scopeForm(values)), [
      field('待核陈述', 'statement', {maxlength: 160}), scopeFields(board.districts),
    ])), mergeDesk(board, go), selector,
    cards.length ? cards.map(item => card(item, go)) : elm('p', {class: 'quiet'}, '暂无符合条件的陈述'));
}
