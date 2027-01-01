import { h, math, button, screen } from './dom.js';
import { TRICKS } from './marking.js';
import { newestFirst, isDue, keep, recordTry, shortDate, plural, badge } from './cards.js';
import { answerBox, photo } from './page.js';
import * as store from './store.js';

const SIZE = 5;
const round = { ids: [], at: 0, results: [] };

// Red and yellow pages first, oldest first, taking turns between topics so the trick has to be recognised each time.
function pick(pool) {
  const line = [...pool].sort((a, b) => (a.status === 'mastered') - (b.status === 'mastered') || a.due - b.due);
  const chosen = [];
  while (line.length && chosen.length < SIZE) {
    const last = chosen.at(-1)?.topic;
    const green = line[0].status === 'mastered';
    const other = line.findIndex(c => c.topic !== last && (c.status === 'mastered') === green);
    chosen.push(...line.splice(Math.max(other, 0), 1));
  }
  return chosen.map(c => c.id);
}

export function startQuiz(pool) {
  Object.assign(round, { ids: pick(pool), at: 0, results: [] });
  if (location.hash === '#retry') screen.redraw();
  else location.hash = 'retry';
}

function lobby(section) {
  const pages = newestFirst();
  const due = pages.filter(isDue);
  const size = Math.min(due.length, SIZE);
  if (!pages.length) section.append(h('p', {}, 'Pages come back here a week after you add them, with your notes and the solution hidden.'));
  else if (due.length) section.append(h('p', { className: 'lead' }, `${plural(size, 'problem')} from your red and yellow pages. Notes hidden. Solve one solo and it turns green.`), button('Start', () => startQuiz(due), 'main'));
  else section.append(h('p', { className: 'lead' }, `Nothing is due yet. The next page comes back ${shortDate(Math.min(...pages.map(c => c.due)))}.`));
  if (pages.length > size) section.append(h('div', { className: 'row' }, button('Contest coming up? Quiz me on everything', () => startQuiz(pages))));
}

function summary(section) {
  const solo = round.results.filter(r => r.solo).length;
  section.append(h('p', { className: 'lead' }, `${solo} of ${round.results.length} solved solo.`),
    h('ul', { className: 'index plain' }, round.results.map(({ id }) => {
      const card = store.cards.get(id);
      return card && h('li', {}, h('a', { href: `#p-${id}` }, h('span', { className: 'gist' }, h('strong', {}, card.title), h('span', { className: 'small' }, `Comes back ${shortDate(card.due)}`)), badge(card)));
    })),
    h('div', { className: 'row' }, button('Done', () => { round.ids = []; screen.redraw(); }, 'main')));
}

function question(section, card) {
  const after = h('div', { role: 'status' });
  const tools = h('div', { className: 'quick', role: 'group', 'aria-label': 'First tool to try' });
  const work = h('div');
  let tool = '';
  tools.append(...TRICKS.map(name => h('button', { type: 'button', 'aria-pressed': 'false', onclick: e => {
    tool = name;
    tools.querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', String(b === e.target)));
  } }, name)));
  const finish = solo => {
    const done = structuredClone(card);
    recordTry(done, { solo, answered: solo, tool });
    keep(done);
    round.results.push({ id: card.id, solo });
    tools.querySelectorAll('button').forEach(b => { b.disabled = true; });
    work.querySelectorAll('button, input').forEach(el => { el.disabled = true; });
    const verdict = !tool ? '' : card.tricks.includes(tool) ? `You spotted the tool too: ${tool}.` : `You reached for ${tool}. This page used ${card.tricks.join(' and ')}.`;
    const last = round.at === round.ids.length - 1;
    const next = button(last ? 'See how you did' : 'Next problem', () => { round.at++; screen.redraw(); }, 'main');
    after.replaceChildren(h('div', { className: 'takeaway' }, h('p', {}, `${solo ? 'Solved solo, so this page is green.' : 'Read the trick, then open the page and redo it on paper.'} It comes back ${shortDate(done.due)}.`),
      math('p', card.takeaway || card.trick, { className: 'trick' }), verdict && h('p', {}, verdict)),
      h('div', { className: 'row' }, next, h('a', { href: `#p-${card.id}` }, 'Open the page')));
    next.focus();
  };
  work.append(answerBox(card, { id: 'retry-answer', onVerdict: ok => ok && finish(true) }),
    h('div', { className: 'row' }, button('I forgot this one', () => finish(false))));
  section.append(h('p', { className: 'aside' }, `Problem ${round.at + 1} of ${round.ids.length}, saved ${shortDate(card.created)}`),
    math('p', card.problem, { className: 'problem big' }), ...card.problemPhotos.map(id => photo(id, 'The problem')),
    h('h3', {}, 'Which tool would you try first?'), tools, work, after);
}

export function retry() {
  const section = h('section', { className: 'below narrow' }, h('h1', {}, 'Retry old mistakes'));
  if (!store.status.loaded) section.append(h('p', { className: 'aside' }, 'Opening your notebook'));
  else if (!round.ids.length) lobby(section);
  else {
    // Skip pages already answered this round or deleted since it began.
    while (round.at < round.ids.length && (!store.cards.has(round.ids[round.at]) || round.results.some(r => r.id === round.ids[round.at]))) round.at++;
    if (round.at >= round.ids.length) summary(section);
    else question(section, store.cards.get(round.ids[round.at]));
  }
  return [section];
}
