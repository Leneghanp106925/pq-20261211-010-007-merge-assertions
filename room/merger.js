import {applies} from '../sources/citations.js';
import {check, phrase, scope} from './criteria.js';
import {history, number} from './state.js';

const NOTE_LIMIT = 160;
const COMBINED_LIMIT = NOTE_LIMIT * 2 + 1;

function combineNote(left, right) {
  if (left === right) return left;
  const joined = left + '；' + right;
  check(joined.length <= COMBINED_LIMIT, 'note_too_long', '合并后的引用说明超出长度，请先在原案精简附注', 422);
  return joined;
}

function sourceLine(claim, targetScope) {
  return Object.values(claim.references).map(reference => ({
    key: reference.key,
    title: reference.title,
    edition: reference.edition,
    paragraph: reference.paragraph,
    orientation: reference.orientation,
    note: reference.note,
    scope: applies(targetScope, reference),
  }));
}

export function mergePreview(state, idFrom, idTo) {
  const from = state.claims[idFrom];
  const to = state.claims[idTo];
  check(from && to && idFrom !== idTo, 'not_found', '请选择两条不同的在办陈述', 404);
  check(!from.mergedInto && !to.mergedInto, 'already_merged', '已并案陈述只能作为并案来源查阅', 409);
  check(!from.retired && !to.retired, 'archived', '归档陈述不参与并案', 409);
  const byKey = new Map();
  for (const [key, item] of Object.entries(from.references)) byKey.set(key, {from: item});
  for (const [key, item] of Object.entries(to.references)) {
    const pair = byKey.get(key) ?? {};
    pair.to = item;
    byKey.set(key, pair);
  }
  for (const [key, pair] of byKey) {
    if (pair.from && pair.to) {
      pair.shared = true;
      pair.conflict = pair.from.orientation !== pair.to.orientation;
    }
  }
  const conflicts = [...byKey].filter(([, pair]) => pair.conflict).map(([key]) => key);
  const aligned = [...byKey].filter(([, pair]) => pair.shared && !pair.conflict).map(([key]) => key);
  const unique = [...byKey].filter(([, pair]) => !pair.shared).map(([key]) => key);
  return {
    sources: [
      {id: from.id, statement: from.statement, scope: from.scope, references: sourceLine(from, from.scope)},
      {id: to.id, statement: to.statement, scope: to.scope, references: sourceLine(to, to.scope)},
    ],
    keys: [...byKey.keys()], conflicts, aligned, unique,
  };
}

function resolveKey(pair, key, resolutions) {
  const left = pair.from;
  const right = pair.to;
  const shared = Boolean(left && right);
  const chosen = shared ? resolutions[key] : null;
  if (shared) {
    if (left.orientation === right.orientation) {
      check(!chosen || chosen === left.orientation, 'bad_resolution',
        key + ' 的两案判定一致，不接受改判', 422);
      return {...left, note: combineNote(left.note, right.note)};
    }
    check(chosen === left.orientation || chosen === right.orientation,
      'merge_conflict', '同一段落存在不同引用判定，请明确保留哪一种', 409,
      {key, options: [left.orientation, right.orientation]});
    const kept = chosen === left.orientation ? left : right;
    const dropped = chosen === left.orientation ? right : left;
    return {...kept, note: combineNote(kept.note, dropped.note)};
  }
  check(!resolutions[key], 'bad_resolution', key + ' 只在一个原案中，无需指定判定', 422);
  return left ?? right;
}

export function mergeCases(state, input, at) {
  const statement = phrase(input.statement, '待核陈述', 160);
  const region = scope(input);
  const resolutions = checkResolutions(input.resolutions);
  const preview = mergePreview(state, String(input.idFrom), String(input.idTo));
  const from = state.claims[input.idFrom];
  const to = state.claims[input.idTo];
  const byKey = new Map();
  for (const [key, item] of Object.entries(from.references)) byKey.set(key, {from: item});
  for (const [key, item] of Object.entries(to.references)) {
    const pair = byKey.get(key) ?? {};
    pair.to = item;
    byKey.set(key, pair);
  }
  for (const key of Object.keys(resolutions)) {
    check(preview.keys.includes(key), 'bad_resolution', '存在不属于两案材料的引用判定', 422, {key});
  }
  for (const key of preview.conflicts) {
    check(Object.hasOwn(resolutions, key), 'merge_conflict',
      '同一段落存在不同引用判定，不能默默覆盖任一原案', 409,
      {key, options: [byKey.get(key).from.orientation, byKey.get(key).to.orientation]});
  }
  const references = {};
  for (const [key, pair] of byKey) references[key] = resolveKey(pair, key, resolutions);
  const id = number('C', state.nextCase++);
  const claim = {
    id, statement, scope: region, record: 1, references, review: null,
    retired: null, mergedInto: null, mergedFrom: [from.id, to.id], events: [],
  };
  state.claims[id] = claim;
  history(claim, 'opened', at, {record: 1});
  history(claim, 'merged', at, {record: 1, sources: [from.id, to.id]});
  from.mergedInto = id;
  to.mergedInto = id;
  history(from, 'merged', at, {into: id});
  history(to, 'merged', at, {into: id});
  return {claimId: id, mergedFrom: [from.id, to.id], conflicts: preview.conflicts};
}

function checkResolutions(value) {
  check(value && typeof value === 'object' && !Array.isArray(value), 'bad_packet', '引用判定须以对象提交', 400);
  return value;
}
