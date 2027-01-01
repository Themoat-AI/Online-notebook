import { h, math, strokes, button, announce, screen } from './dom.js';
import { TOPICS, MISTAKES, TRICKS, markWork, writeTwin, checkAnswer, polishTakeaway, solveAgain, explain } from './marking.js';
import { STATUS, finished, keep, startingState, recordTry, related, newestFirst, shortDate, tagLink, badge, tagsOf } from './cards.js';
import { micButton } from './voice.js';
import { progressLine } from './capture.js';
import { indexRow } from './notebook.js';
import * as store from './store.js';

const zoom = document.getElementById('zoom');
zoom.addEventListener('click', () => zoom.close());
const HELP = ['No help', 'Tiny nudge', 'Next line', 'Full solution'];

async function claude() {
  const sample = await store.sampleReady;
  if (!sample) throw { code: 'sampling_disabled' };
  return sample;
}

// Runs a button's request, showing its progress and any failure beside it.
function asking(label, waiting, work) {
  const error = h('p', { className: 'error', role: 'alert' });
  const ask = button(label, async () => {
    ask.disabled = true;
    ask.textContent = waiting;
    error.textContent = '';
    try {
      await work();
    } catch (e) {
      error.textContent = explain(e);
    }
    ask.disabled = false;
    ask.textContent = label;
  });
  return [ask, error];
}

export function photo(id, label) {
  const img = h('img', { src: `/_blob/${id}`, alt: label, loading: 'lazy' });
  const open = h('button', { type: 'button', className: 'photo', 'aria-label': `${label}, view full size`, onclick: () => {
    Object.assign(zoom.querySelector('img'), { src: img.src, alt: label });
    zoom.showModal();
  } }, img);
  img.addEventListener('error', () => open.replaceWith(h('p', { className: 'aside' }, 'This photo is missing.')));
  return open;
}

export function answerBox(target, { onVerdict, id }) {
  const field = h('input', { id, autocomplete: 'off', required: true });
  const verdict = h('p', { className: 'verdict', role: 'status' });
  const check = h('button', {}, 'Check');
  return h('form', { className: 'answer', onsubmit: async e => {
    e.preventDefault();
    check.disabled = true;
    verdict.className = 'verdict';
    verdict.textContent = 'Checking';
    try {
      const result = await checkAnswer(await store.sampleReady, target, field.value);
      if (result.correct === null) verdict.textContent = 'That does not match word for word. Compare it with the solution yourself.';
      else {
        verdict.classList.add(result.correct ? 'yes' : 'no');
        verdict.replaceChildren(result.correct ? 'Correct.' : math('span', result.note || 'Not that one. Check your last step.'));
        onVerdict?.(result.correct);
      }
    } catch (error) {
      verdict.textContent = explain(error);
    } finally {
      check.disabled = false;
    }
  } }, h('label', { htmlFor: id }, 'Your answer'), h('div', {}, field, check), verdict);
}

const penCircle = () => {
  const svg = strokes(200, 50, ['M30 9 C80 -2 196 0 197 24 C198 50 40 52 6 38 C-8 26 20 6 92 4'], 'circle');
  svg.setAttribute('preserveAspectRatio', 'none');
  return svg;
};

function track(card) {
  if (!card.lines.length) return h('p', { className: 'aside' }, 'Nothing written yet, so there is no wrong turn to find. Level 1 below gives you a place to start.');
  return h('ol', { className: 'track' }, card.lines.map(line => {
    const fork = line.mark === 'fork';
    const written = math('span', line.text, { className: 'written' });
    if (fork) written.append(penCircle());
    return h('li', { className: line.mark }, fork && strokes(56, 40, ['M14 0 C14 24 40 14 40 40'], 'branch'), written,
      fork && h('div', { className: 'pen' }, math('strong', card.fork.what), ' ', math('span', card.fork.why)));
  }));
}

function hints(card, redraw) {
  const move = level => {
    card.level = level;
    card.reached = Math.max(card.reached, level);
    if (level && card.status === 'stuck') card.status = 'hint';
    if (level === 3) card.finishedAt ||= Date.now();
    keep(card);
    redraw(`level-${level}`);
  };
  const open = finished(card) ? 3 : card.reached + 1;
  const box = h('section', { className: 'hints' }, h('h3', {}, 'How much help?'),
    h('div', { className: 'levels', role: 'group', 'aria-label': 'Hint level' }, HELP.map((name, level) =>
      h('button', { type: 'button', id: `level-${level}`, className: level <= card.level ? 'on' : '', 'aria-pressed': String(level === card.level), disabled: level > open, onclick: () => move(level) }, name))));
  if (card.level >= 1) box.append(h('h4', {}, 'Nudge'), math('p', card.hint));
  if (card.level >= 2) box.append(h('h4', {}, 'Write this next'), math('p', card.nextLine, { className: 'next' }));
  if (card.level === 1 || card.level === 2) box.append(h('p', { className: 'aside' }, 'Go back to your paper and try it before you slide further.'));
  if (card.level < 3) return box;

  const second = h('div');
  box.append(h('h4', {}, 'From your page to the answer'), h('ol', {}, card.steps.map(s => math('li', s))),
    h('p', { className: 'final' }, 'Answer: ', math('strong', card.answer)));
  if (card.shortcut) box.append(h('h4', {}, 'A faster way'), math('p', card.shortcut));
  if (card.id !== 'example') {
    box.append(...asking('Double-check this answer', 'Solving it again from scratch', async () => {
      const check = await solveAgain(await claude(), card);
      second.replaceChildren(check.agrees
        ? h('p', { className: 'yes' }, 'A second solve got the same answer.')
        : h('p', { className: 'no' }, 'A second solve got ', math('strong', check.answer), '. ', math('span', check.why), ' Ask a teacher or check the official solution before trusting this page.'));
    }), second);
  }
  return box;
}

function takeaway(card, redraw) {
  const settle = sentence => {
    card.takeaway = sentence;
    keep(card);
    redraw();
  };
  if (card.takeaway) {
    const own = card.takeaway !== card.trick;
    return h('section', { className: 'takeaway' }, math('p', card.takeaway, { className: 'trick' }),
      own && h('details', {}, h('summary', {}, "Claude's version"), math('p', card.trick)),
      button('Rewrite it', () => settle('')));
  }
  const field = h('textarea', { id: `takeaway-${card.id}`, rows: 2, maxLength: 300, required: true });
  const reply = h('div', { role: 'status' });
  const send = h('button', { className: 'main' }, 'Save my trick');
  return h('form', { className: 'takeaway', onsubmit: async e => {
    e.preventDefault();
    const sentence = field.value.trim();
    send.disabled = true;
    reply.textContent = 'Reading it';
    try {
      const sample = await store.sampleReady;
      if (!sample) return settle(sentence);
      const result = await polishTakeaway(sample, card, sentence);
      if (result.useful) return settle(result.clean || sentence);
      reply.replaceChildren(math('p', result.missing || 'Would that help on a different problem? Name the move, not the answer.'),
        h('div', { className: 'row' }, button('Save mine anyway', () => settle(sentence)), button("Use Claude's version", () => settle(card.trick))));
    } catch (error) {
      reply.replaceChildren(h('p', {}, explain(error)), button('Save mine as written', () => settle(sentence)));
    }
    send.disabled = false;
  } }, h('label', { htmlFor: field.id }, "In one sentence, what is the trick you'll remember next time?"),
    h('div', { className: 'note' }, field, micButton(field)), send, reply);
}

function trapBox(card) {
  if (!card.trap) return null;
  const same = newestFirst().filter(c => c.mistake === card.mistake && c.created <= card.created).length;
  return h('section', { className: 'trapbox' }, h('h3', {}, 'My personal trap'), math('p', card.trap),
    same > 1 && h('p', {}, `This is page ${same} filed under ${card.mistake}.`));
}

function warmUp(card, redraw) {
  const { twin } = card;
  const box = h('section', { className: 'twin' }, h('h3', {}, finished(card) ? 'Warm-up with the same trick' : 'Too hard? Try a smaller one first'));
  if (twin) {
    box.append(math('p', twin.problem), answerBox(twin, { id: `twin-${card.id}` }),
      h('details', {}, h('summary', {}, 'Hint'), math('p', twin.hint)),
      h('details', {}, h('summary', {}, 'Solution'), h('ol', {}, twin.steps.map(s => math('li', s))), h('p', {}, 'Answer: ', math('strong', twin.answer))));
  }
  if (card.id !== 'example') {
    box.append(...asking(twin ? 'Write a different one' : 'Write me a warm-up', 'Writing and checking it', async () => {
      card.twin = await writeTwin(await claude(), card);
      keep(card);
      redraw();
    }));
  }
  return box;
}

function solveIt(card, redraw) {
  const solo = card.reached === 0;
  return h('section', {}, h('h3', {}, 'Finished it yourself?'), answerBox(card, { id: `answer-${card.id}`, onVerdict: ok => {
    if (!ok) return;
    recordTry(card, { solo, answered: true });
    keep(card);
    redraw();
  } }));
}

export function cardBody(card) {
  const root = h('article');
  const redraw = focusId => {
    const clean = card.mistake === 'No Slip';
    const done = finished(card);
    const links = related(card);
    root.replaceChildren(
      h('div', { className: 'topbar' }, badge(card), tagsOf(card).map(tagLink)),
      h('div', { className: 'page' },
        h('div', { className: 'paper' }, math('p', card.problem, { className: 'problem' }),
          card.problemPhotos.map(id => photo(id, 'The problem')), card.workPhotos.map(id => photo(id, 'Your scratch work')),
          card.note && h('p', {}, h('strong', {}, 'Your note: '), card.note)),
        h('div', { className: 'marks' },
          done && takeaway(card, redraw),
          done && card.status === 'hint' && h('p', { className: 'aside' }, `You had help on this one, so it stays yellow. Solve it solo in Retry${card.due > Date.now() ? ` on ${shortDate(card.due)}` : ''} to turn it green.`),
          card.doubts.length > 0 && h('p', { className: 'doubt' }, h('strong', {}, 'Hard to read: '), math('span', card.doubts.join('. ')), '. If that is wrong, fix it at the bottom of this page.'),
          card.right.length > 0 && h('section', {}, h('h3', {}, 'What you already got right'), h('ul', { className: 'ticks' }, card.right.map(r => math('li', r)))),
          h('section', {}, h('h3', {}, clean ? 'Your lines' : 'Where it turned'), track(card),
            !clean && card.fork.what && !card.lines.some(l => l.mark === 'fork') && h('div', { className: 'pen' }, math('strong', card.fork.what), ' ', math('span', card.fork.why))),
          trapBox(card),
          hints(card, redraw),
          !done && solveIt(card, redraw),
          warmUp(card, redraw))),
      links.length ? h('section', { className: 'related' }, h('h2', {}, 'Related pages'), h('ul', { className: 'index' }, links.map(({ other, why }) => indexRow(other, why.join('. '))))) : '');
    if (focusId) document.getElementById(focusId)?.focus();
  };
  redraw();
  return root;
}

function picker(card, label, key, options) {
  const id = `file-${key}`;
  const current = key === 'tricks' ? card.tricks[0] : card[key];
  return h('label', { htmlFor: id }, label, h('select', { id, onchange: e => {
    const { value } = e.target;
    if (key === 'tricks') card.tricks = [value, ...card.tricks.slice(1).filter(t => t !== value)];
    else if (key === 'status') Object.assign(card, { status: value, masteredAt: value === 'mastered' ? Date.now() : 0 });
    else card[key] = value;
    keep(card);
    screen.redraw();
  } }, options.map(([value, text]) => h('option', { value, selected: value === current }, text))));
}

function correctionForm(card) {
  const problem = h('textarea', { id: 'fix-problem', rows: 4, required: true, value: card.problem });
  const lines = h('textarea', { id: 'fix-lines', rows: Math.max(4, card.lines.length), value: card.lines.map(l => l.text).join('\n') });
  const error = h('p', { className: 'error', role: 'alert' });
  const progress = h('div');
  const go = h('button', {}, 'Mark it again');
  return h('details', {}, h('summary', {}, 'Claude misread something'), h('form', { onsubmit: async e => {
    e.preventDefault();
    const stop = new AbortController();
    const line = progressLine(progress, () => stop.abort());
    go.disabled = true;
    error.textContent = '';
    try {
      const work = { typedProblem: problem.value, typedLines: lines.value.trim() || '(nothing written)', note: card.note, traps: [], photos: '' };
      const result = await markWork(await claude(), work, { images: [], signal: stop.signal, onText: line.onText });
      Object.assign(card, result, startingState(result), { twin: null });
      keep(card);
      screen.redraw();
    } catch (e) {
      if (e?.code !== 'cancelled') error.textContent = explain(e);
      go.disabled = false;
    } finally {
      line.end();
    }
  } }, h('label', { htmlFor: 'fix-problem' }, 'The problem'), problem,
    h('label', { htmlFor: 'fix-lines' }, 'Your work, one line per row'), lines, go, progress, error));
}

export function cardPage(id) {
  const saved = store.cards.get(id);
  if (!saved) return [h('section', { className: 'below' }, h('h1', {}, store.status.loaded ? 'That page is not in this notebook' : 'Opening your notebook'), h('a', { href: '#notebook' }, 'Go to the notebook'))];
  const card = structuredClone(saved);
  const pairs = names => names.map(n => [n, n]);
  const sure = h('span', { hidden: true }, 'Delete this page and its photos? ',
    button('Delete it', () => store.remove(card).then(() => { location.hash = 'notebook'; }, () => announce('The page was not deleted. Try again.')), 'danger'), ' ', button('Keep it', () => { sure.hidden = true; }));
  return [h('section', { className: 'below' }, h('h1', {}, card.title), cardBody(card),
    h('footer', { className: 'filing' }, h('h2', {}, 'Filed under'),
      h('div', { className: 'pickers' }, picker(card, 'Topic', 'topic', pairs(TOPICS)), picker(card, 'Mistake', 'mistake', pairs(MISTAKES)),
        finished(card) && picker(card, 'Trick', 'tricks', pairs(TRICKS)), picker(card, 'Status', 'status', Object.entries(STATUS))),
      correctionForm(card), h('div', { className: 'row' }, button('Delete page', () => { sure.hidden = false; }), sure)))];
}
