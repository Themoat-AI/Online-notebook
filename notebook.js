import { h, math, button } from './dom.js';
import { TOPICS, MISTAKES, TRICKS } from './marking.js';
import { STATUS, filter, finished, newestFirst, tagsOf, squash, shortDate, plural, badge } from './cards.js';
import { backupSection } from './backup.js';
import * as store from './store.js';

export function indexRow(card, why) {
  const cover = card.workPhotos[0] ?? card.problemPhotos[0];
  const reason = typeof why === 'string' ? why : '';
  const headline = card.takeaway ? math('strong', card.takeaway) : h('strong', {}, finished(card) ? 'Finished. Now write down the trick.' : 'Trick still hidden. Go finish this one.');
  return h('li', {}, h('a', { href: `#p-${card.id}` },
    cover ? store.showPhoto(h('img', { alt: '' }), cover) : math('span', card.problem, { className: 'cover' }),
    h('span', { className: 'gist' }, h('span', { className: 'small' }, card.title), headline,
      reason ? h('span', { className: 'small' }, reason) : finished(card) && card.trap && math('span', card.trap, { className: 'trap' })),
    h('span', { className: 'state' }, badge(card), h('span', { className: 'small' }, shortDate(card.created)))));
}

const LOCKED = 'Not unlocked yet';
const FOLDERS = {
  topic: ['Topic', c => [c.topic], TOPICS],
  mistake: ['Mistake', c => [c.mistake], MISTAKES],
  trick: ['Trick', c => (finished(c) ? c.tricks : [LOCKED]), [...TRICKS, LOCKED]],
  status: ['Status', c => [STATUS[c.status]], Object.values(STATUS)],
};

function matches(card) {
  if (filter.tag && !tagsOf(card).includes(filter.tag)) return false;
  const hay = [card.title, card.problem, card.note, STATUS[card.status], ...tagsOf(card), ...tagsOf(card).map(squash), card.takeaway, ...(finished(card) ? [card.trick, card.trap] : [])].join(' ').toLowerCase();
  return filter.find.toLowerCase().split(/\s+/).every(word => hay.includes(word.replace(/^#/, '')));
}

export function notebook() {
  const results = h('div');
  const tabs = h('div', { className: 'folders', role: 'group', 'aria-label': 'Sort pages by' });
  const draw = () => {
    const found = newestFirst().filter(matches);
    tabs.replaceChildren(...Object.entries(FOLDERS).map(([key, [label]]) =>
      h('button', { type: 'button', 'aria-pressed': String(filter.by === key), onclick: () => { filter.by = key; draw(); } }, label)));
    const [, folderOf, order] = FOLDERS[filter.by];
    const folders = order.map(name => [name, found.filter(c => folderOf(c).includes(name))]).filter(([, pages]) => pages.length);
    const nothing = store.cards.size ? 'No page matches that.' : store.status.loaded ? 'No pages yet. Mark one piece of scratch work and it files itself here.' : 'Opening your notebook';
    results.replaceChildren(
      filter.tag ? h('p', {}, `Only pages tagged ${filter.tag}. `, button('Show all pages', () => { filter.tag = ''; draw(); })) : '',
      ...folders.map(([name, pages]) => h('section', { className: 'folder' }, h('h2', {}, name, h('span', { className: 'small' }, plural(pages.length, 'page'))), h('ul', { className: 'index' }, pages.map(c => indexRow(c))))),
      found.length ? '' : h('p', { className: 'aside' }, nothing));
  };
  draw();
  return [h('section', { className: 'below' }, h('h1', {}, 'Notebook'),
    h('div', { className: 'finder' }, tabs, h('label', { htmlFor: 'find' }, 'Search'),
      h('input', { id: 'find', type: 'search', value: filter.find, placeholder: 'remainder, triangles, #Parity', oninput: e => { filter.find = e.target.value; draw(); } })), results, backupSection())];
}
