import * as store from './store.js';
import { announce, h } from './dom.js';

export const DAY = 86400000;
export const STATUS = { stuck: 'Still stuck', hint: 'Needed a hint', mastered: 'Re-solved solo' };
const SOLO_GAPS = [14, 30, 60];

export const newestFirst = () => [...store.cards.values()].sort((a, b) => b.created - a.created);
export const isDue = card => card.due <= Date.now();
export const finished = card => !!card.finishedAt;
export const shortDate = ms => new Date(ms).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
export const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
export const squash = name => name.replace(/\b\p{L}/gu, c => c.toUpperCase()).replace(/[^\p{L}\p{N}]/gu, '');

export function keep(card) {
  if (card.id === 'example') return;
  store.save(card).catch(e => announce(e?.code === 'quota_exceeded'
    ? 'Your notebook is full. Delete a few old pages, then make this change again.'
    : 'That change did not save. Check your connection and try it again.'));
}

export function startingState(marking) {
  const now = Date.now();
  const clean = marking.mistake === 'No Slip';
  return {
    status: clean ? 'mastered' : 'stuck', masteredAt: clean ? now : 0, finishedAt: clean ? now : 0,
    level: 0, reached: 0, streak: 0, takeaway: '', history: [], due: now + (clean ? 30 : 7) * DAY,
  };
}

// A page only turns green when the answer came without hints. Gaps grow while that keeps happening.
export function recordTry(card, { solo, answered, tool }) {
  const now = Date.now();
  card.history = [...(card.history ?? []), { at: now, solo, ...(tool && { tool }) }].slice(-30);
  card.finishedAt ||= now;
  if (solo) {
    Object.assign(card, { status: 'mastered', masteredAt: now, due: now + SOLO_GAPS[Math.min(card.streak ?? 0, 2)] * DAY, streak: (card.streak ?? 0) + 1 });
  } else {
    Object.assign(card, { status: answered || card.status !== 'stuck' ? 'hint' : 'stuck', masteredAt: 0, streak: 0, due: now + 7 * DAY });
  }
}

const RENAMED = { 'Arithmetic Slip': 'Arithmetic / Sign Slip', 'Add a Line': 'Draw a Diagram' };

// Pages saved by the first version counted revealed steps in `seen` and had no takeaway of their own.
export function upgrade(card) {
  if (card.reached !== undefined) return card;
  const { seen = 0, ...rest } = card;
  const all = seen > card.steps.length;
  const level = all ? 3 : Math.min(seen, 2);
  const done = all || card.status === 'mastered';
  return {
    ...rest, level, reached: level, streak: card.status === 'mastered' ? 1 : 0, history: [],
    mistake: RENAMED[card.mistake] ?? card.mistake,
    tricks: card.tricks.map(t => RENAMED[t] ?? t),
    finishedAt: done ? card.learnedAt || card.masteredAt || card.created : 0,
    takeaway: done ? card.trick : '',
    nextLine: card.nextLine ?? card.steps[0] ?? '', shortcut: card.shortcut ?? '', doubts: card.doubts ?? [],
  };
}

export const tagsOf = card => [card.topic, ...(finished(card) ? [...card.tricks, ...card.tags] : []), card.mistake];

export function related(card) {
  return newestFirst().filter(c => c.id !== card.id).map(other => {
    const trick = finished(card) && finished(other) && card.tricks.find(t => other.tricks.includes(t));
    const slip = card.mistake !== 'No Slip' && other.mistake === card.mistake;
    const why = [trick && `Same trick: ${trick}`, slip && `Same mistake: ${card.mistake}`].filter(Boolean);
    return { other, why };
  }).filter(r => r.why.length).sort((a, b) => b.why.length - a.why.length).slice(0, 6);
}

export const tally = (items, key) => {
  const counts = new Map();
  for (const item of items) counts.set(key(item), (counts.get(key(item)) ?? 0) + 1);
  return [...counts].sort((a, b) => b[1] - a[1]);
};

export const filter = { by: 'topic', find: '', tag: '' };
export const tagLink = name => h('a', { className: 'tag', href: '#notebook', onclick: () => Object.assign(filter, { tag: name, find: '' }) }, `#${squash(name)}`);
export const badge = card => h('span', { className: `badge ${card.status}` }, STATUS[card.status]);
