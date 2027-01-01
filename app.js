import { announce, screen } from './dom.js';
import { newestFirst, isDue, upgrade } from './cards.js';
import { newPage, draft, busy } from './capture.js';
import { cardPage } from './page.js';
import { notebook } from './notebook.js';
import { retry } from './quiz.js';
import { weakSpots, cheatSheet } from './weakspots.js';
import * as store from './store.js';

const view = document.getElementById('view');
const ROUTES = { new: newPage, notebook, retry, 'weak-spots': weakSpots, 'cheat-sheet': cheatSheet };

function countDue() {
  document.getElementById('due-count').textContent = newestFirst().filter(isDue).length || '';
}

function render() {
  const asked = location.hash.slice(1);
  const onCard = asked.startsWith('p-');
  const name = ROUTES[asked] ? asked : 'new';
  view.replaceChildren(...(onCard ? cardPage(asked.slice(2)) : ROUTES[name]()));
  const section = onCard ? 'notebook' : name === 'cheat-sheet' ? 'weak-spots' : name;
  document.querySelectorAll('nav a').forEach(a => a.toggleAttribute('aria-current', a.hash === `#${section}`));
  countDue();
}
screen.redraw = render;

window.addEventListener('hashchange', () => {
  render();
  window.scrollTo(0, 0);
  view.focus({ preventScroll: true });
});

// The first load fills the current view. Later saves leave it alone so nothing typed or half read is redrawn.
let filled = false;
store.onChange(() => {
  countDue();
  if (filled || !store.status.loaded || busy()) return;
  filled = true;
  const field = document.activeElement?.id;
  const open = !!view.querySelector('.pad details[open]');
  render();
  if (open) view.querySelector('.pad details')?.setAttribute('open', '');
  if (field) document.getElementById(field)?.focus();
});

const start = saved => {
  Object.assign(draft, { typedProblem: saved?.typedProblem ?? '', note: saved?.note ?? '' });
  render();
  store.open(announce, upgrade);
};
const hot = window.claude?.hot;
hot?.snapshot?.(() => ({ typedProblem: draft.typedProblem, note: draft.note }));
const begin = () => (hot?.ready ? hot.ready(start) : start(hot?.data));
if (document.readyState === 'complete') begin();
else window.addEventListener('DOMContentLoaded', begin, { once: true });
