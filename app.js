import { h, math, strokes } from './dom.js';
import { TOPICS, MISTAKES, TRICKS, markWork, writeTwin, checkAnswer, explain } from './marking.js';
import * as store from './store.js';
import { example } from './example.js';

const DAY = 86400000;
const STATUS = { stuck: 'Still stuck', hint: 'Got the hint', mastered: 'Mastered' };
const view = document.getElementById('view');
const notice = document.getElementById('notice');
const zoom = document.getElementById('zoom');

const draft = { problem: [], work: [], typedProblem: '', note: '' };
const shelfView = { by: 'topic', find: '', tag: '' };
const drill = { all: false, skipped: new Set(), current: null };
let marking = null;

const solved = card => card.status === 'mastered' || card.seen > card.steps.length;
const newestFirst = () => [...store.cards.values()].sort((a, b) => b.created - a.created);
const isDue = card => card.due <= Date.now();
const shortDate = ms => new Date(ms).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
const button = (label, onclick, className = '') => h('button', { type: 'button', className, onclick }, label);

function announce(message) {
  notice.textContent = message;
  notice.hidden = !message;
}

function keep(card) {
  if (card.id === 'example') return;
  store.save(card).catch(e => announce(e?.code === 'quota_exceeded'
    ? 'Your notebook is full. Delete a few old pages, then make this change again.'
    : 'That change did not save. Check your connection and try it again.'));
}

// New page

function photoSlot(kind, label, help, limit) {
  const input = h('input', { type: 'file', id: `${kind}-photo`, accept: 'image/*', multiple: limit > 1 });
  const thumbs = h('div', { className: 'thumbs' });
  const error = h('p', { className: 'error', role: 'alert' });
  const slot = h('div', { className: 'slot' },
    h('label', { htmlFor: input.id }, h('strong', {}, label), h('span', {}, help)), input, thumbs, error);

  const draw = () => {
    slot.classList.toggle('filled', draft[kind].length > 0);
    thumbs.replaceChildren(...draft[kind].map((photo, i) => h('figure', {},
      h('img', { src: photo.url, alt: `${label}, photo ${i + 1}` }),
      button('Remove', () => {
        URL.revokeObjectURL(photo.url);
        draft[kind].splice(i, 1);
        draw();
      }))));
  };
  const add = async files => {
    error.textContent = '';
    for (const file of files) {
      if (draft[kind].length >= limit) {
        error.textContent = limit === 1 ? 'One photo fits here. Remove it to use another.' : `Up to ${limit} photos fit here.`;
        break;
      }
      try {
        const blob = await store.shrink(file);
        draft[kind].push({ blob, url: URL.createObjectURL(blob) });
      } catch {
        error.textContent = `${file.name || 'That file'} did not open as a photo. Use a JPEG or PNG.`;
      }
    }
    input.value = '';
    draw();
  };
  input.addEventListener('change', () => add([...input.files]));
  slot.addEventListener('dragover', e => { e.preventDefault(); slot.classList.add('over'); });
  slot.addEventListener('dragleave', () => slot.classList.remove('over'));
  slot.addEventListener('drop', e => {
    e.preventDefault();
    slot.classList.remove('over');
    add([...e.dataTransfer.files]);
  });
  draw();
  return slot;
}

function micButton(field) {
  const mic = button('Say it', null);
  mic.hidden = true;
  store.dictationReady.then(dictation => {
    if (!dictation) return;
    mic.hidden = false;
    let listening = false;
    dictation.onFinal(({ text }) => {
      if (!field.isConnected) return;
      field.value = `${field.value} ${text}`.trim();
      field.dispatchEvent(new Event('input', { bubbles: true }));
    });
    dictation.onState(({ state }) => {
      listening = state === 'listening';
      mic.textContent = listening ? 'Stop listening' : 'Say it';
    });
    mic.addEventListener('click', () => {
      if (listening) return dictation.stop();
      dictation.start().catch(e => { if (e?.code === 'not_granted') mic.hidden = true; });
    });
  });
  return mic;
}

const STAGES = [['"steps"', 'Writing the solution you can unlock later'], ['"fork"', 'Finding where it turned'], ['"lines"', 'Going through your lines'], ['"title"', 'Reading the problem']];

function progressLine(host, stop) {
  const label = h('span', {}, 'Looking at your page');
  const clock = h('span', { className: 'clock' });
  const started = Date.now();
  const timer = setInterval(() => { clock.textContent = `${Math.round((Date.now() - started) / 1000)} s`; }, 1000);
  host.replaceChildren(h('p', { className: 'working', role: 'status' }, label, clock, button('Stop', stop)));
  return {
    onText: ({ text }) => {
      const stage = STAGES.find(([key]) => text.includes(key));
      if (stage && label.textContent !== stage[1]) label.textContent = stage[1];
    },
    end: () => { clearInterval(timer); host.replaceChildren(); },
  };
}

const knownTraps = () => [...new Set(newestFirst().map(c => c.trap).filter(Boolean))].slice(0, 12);
const afterMarking = m => (m.mistake === 'No Slip'
  ? { status: 'mastered', masteredAt: Date.now(), seen: m.steps.length + 1, due: Date.now() + 30 * DAY }
  : { status: 'stuck', masteredAt: 0, seen: 0, due: Date.now() + 7 * DAY });

function newPage() {
  const error = h('p', { className: 'error', role: 'alert' });
  const progress = h('div');
  const typed = h('textarea', { id: 'typed-problem', rows: 3, value: draft.typedProblem, oninput: e => { draft.typedProblem = e.target.value; } });
  const note = h('textarea', { id: 'note', rows: 2, maxLength: 500, value: draft.note, placeholder: 'I tried plugging in numbers and got lost', oninput: e => { draft.note = e.target.value; } });
  const go = h('button', { className: 'main' }, 'Mark my work');

  const submit = async e => {
    e.preventDefault();
    if (marking) return;
    error.textContent = '';
    if (!draft.problem.length && !draft.work.length && !draft.typedProblem.trim()) {
      error.textContent = 'Add a photo of the problem or type it in.';
      return;
    }
    marking = new AbortController();
    go.disabled = true;
    const line = progressLine(progress, () => marking?.abort());
    try {
      const sample = await store.sampleReady;
      if (!sample) throw { code: 'sampling_disabled' };
      const problemBlobs = draft.problem.map(p => p.blob);
      const workBlobs = draft.work.map(p => p.blob);
      const result = await markWork(sample, {
        typedProblem: draft.typedProblem.trim(),
        note: draft.note.trim(),
        traps: knownTraps(),
        photos: [problemBlobs.length && 'the problem', workBlobs.length && `the student's work (${workBlobs.length})`].filter(Boolean).join(', then '),
      }, { images: [...problemBlobs, ...workBlobs], signal: marking.signal, onText: line.onText });
      const [problemPhotos, workPhotos] = await Promise.all([store.storePhotos(problemBlobs), store.storePhotos(workBlobs)]);
      const card = { ...result, ...afterMarking(result), id: crypto.randomUUID().slice(0, 13), created: Date.now(), note: draft.note.trim(), problemPhotos, workPhotos, twin: null };
      if (problemPhotos.length + workPhotos.length < problemBlobs.length + workBlobs.length) announce('The marking is saved, but a photo could not be stored with it.');
      [...draft.problem, ...draft.work].forEach(p => URL.revokeObjectURL(p.url));
      Object.assign(draft, { problem: [], work: [], typedProblem: '', note: '' });
      keep(card);
      location.hash = `p-${card.id}`;
    } catch (e) {
      if (e?.code !== 'cancelled') error.textContent = explain(e);
    } finally {
      line.end();
      marking = null;
      go.disabled = false;
    }
  };

  const pad = h('section', { className: 'pad' }, h('form', { onsubmit: submit },
    h('h1', {}, 'What tripped you up?'),
    h('div', { className: 'slots' },
      photoSlot('problem', 'Add the problem', 'Take or choose a photo of the printed question', 1),
      photoSlot('work', 'Add your scratch work', 'Up to 3 photos. Messy, crossed out or unfinished is fine', 3)),
    h('details', { open: !!draft.typedProblem }, h('summary', {}, 'Type the problem instead'), h('label', { htmlFor: 'typed-problem' }, 'Problem text'), typed),
    h('div', { className: 'note' }, h('label', { htmlFor: 'note' }, 'Where did you get stuck? (optional)'), note, micButton(note)),
    go, progress, error));

  const pages = newestFirst();
  const below = h('section', { className: 'below' });
  if (pages.length) {
    below.append(h('h2', {}, 'Latest pages'), h('ul', { className: 'index' }, pages.slice(0, 4).map(indexRow)));
  } else if (store.status.loaded) {
    below.append(h('p', { className: 'aside' }, 'Your notebook is empty. This is an example of a marked page; try the hint.'), cardBody(example));
  } else {
    below.append(h('p', { className: 'aside' }, 'Opening your notebook'));
  }
  return [pad, below];
}

// One marked page

function track(card) {
  if (!card.lines.length) return h('p', { className: 'aside' }, 'Nothing written yet, so there is no wrong turn to find. The hint below is a first step.');
  return h('ol', { className: 'track' }, card.lines.map(line => {
    const fork = line.mark === 'fork';
    return h('li', { className: line.mark },
      fork && strokes(56, 40, ['M14 0 C14 24 40 14 40 40'], 'branch'),
      math('div', line.text, { className: 'written' }),
      fork && h('div', { className: 'pen' }, math('strong', card.fork.what), ' ', math('span', card.fork.why)));
  }));
}

function answerBox(target, { onVerdict, id }) {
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

function markMastered(card) {
  Object.assign(card, { status: 'mastered', masteredAt: Date.now(), due: Date.now() + 30 * DAY });
}

function solution(card, redraw) {
  const reveal = seen => {
    card.seen = seen;
    if (seen > 0 && card.status === 'stuck') card.status = 'hint';
    if (seen > card.steps.length && !card.learnedAt) card.learnedAt = Date.now();
    keep(card);
    redraw();
  };
  const steps = card.steps.length;
  const shown = Math.min(Math.max(card.seen - 1, 0), steps);
  const box = h('section', { className: 'solution' });
  if (!card.seen) {
    box.append(button('First hint only', () => reveal(1), 'main'), button('Show the whole solution', () => reveal(steps + 1)));
    return box;
  }
  box.append(h('h3', {}, 'Hint'), math('p', card.hint));
  if (shown) box.append(h('h3', {}, 'From your page to the answer'), h('ol', {}, card.steps.slice(0, shown).map(s => math('li', s))));
  if (shown === steps) box.append(h('p', { className: 'final' }, 'Answer: ', math('strong', card.answer)));
  box.append(h('div', { className: 'row' },
    shown < steps && button(shown ? 'Next step' : 'Show the first step', () => reveal(card.seen + 1), 'main'),
    shown < steps && button('Show the whole solution', () => reveal(steps + 1)),
    card.status !== 'mastered' && button('Fold it back up', () => reveal(0))));
  return box;
}

function twinSection(card, redraw) {
  const box = h('section', { className: 'twin' }, h('h3', {}, 'Warm-up with the same trick'));
  const { twin } = card;
  if (twin) {
    box.append(math('p', twin.problem), answerBox(twin, { id: `twin-${card.id}` }),
      h('details', {}, h('summary', {}, 'Hint'), math('p', twin.hint)),
      h('details', {}, h('summary', {}, 'Solution'), h('ol', {}, twin.steps.map(s => math('li', s))), h('p', {}, 'Answer: ', math('strong', twin.answer))));
  }
  if (card.id === 'example') return box;
  const error = h('p', { className: 'error', role: 'alert' });
  const make = button(twin ? 'Write a different one' : 'Write me one', async () => {
    make.disabled = true;
    make.textContent = 'Writing and checking it';
    try {
      const sample = await store.sampleReady;
      if (!sample) throw { code: 'sampling_disabled' };
      card.twin = await writeTwin(sample, card);
      keep(card);
      redraw();
    } catch (e) {
      error.textContent = explain(e);
      make.disabled = false;
      make.textContent = 'Try again';
    }
  });
  box.append(make, error);
  return box;
}

function photo(id, label) {
  const img = h('img', { src: `/_blob/${id}`, alt: label, loading: 'lazy' });
  const open = h('button', { type: 'button', className: 'photo', 'aria-label': `${label}, view full size`, onclick: () => {
    zoom.querySelector('img').src = img.src;
    zoom.querySelector('img').alt = label;
    zoom.showModal();
  } }, img);
  img.addEventListener('error', () => open.replaceWith(h('p', { className: 'aside' }, 'This photo is missing.')));
  return open;
}

const tagLink = name => h('a', { className: 'tag', href: '#notebook', onclick: () => Object.assign(shelfView, { tag: name, find: '' }) }, `#${name.replace(/\b\p{L}/gu, c => c.toUpperCase()).replace(/[^\p{L}\p{N}]/gu, '')}`);
const tagsOf = card => [card.topic, ...(solved(card) ? [...card.tricks, ...card.tags] : [])];

function repeatCount(card) {
  if (card.mistake === 'No Slip' || card.id === 'example') return null;
  const nth = newestFirst().filter(c => c.mistake === card.mistake && c.created <= card.created).length;
  return nth > 1 ? `Page ${nth} in your notebook filed under ${card.mistake}.` : null;
}

function cardBody(card) {
  const root = h('article', { className: 'page' });
  const redraw = () => {
    const clean = card.mistake === 'No Slip';
    root.replaceChildren(
      h('div', { className: 'paper' },
        math('p', card.problem, { className: 'problem' }),
        card.problemPhotos.map(id => photo(id, 'The problem')),
        card.workPhotos.map(id => photo(id, 'Your scratch work')),
        card.note && h('p', { className: 'said' }, h('strong', {}, 'Your note: '), card.note),
        h('div', { className: 'tags' }, tagsOf(card).map(tagLink))),
      h('div', { className: 'marks' },
        solved(card) && h('div', { className: 'takeaway' }, math('p', card.trick, { className: 'trick' }),
          card.trap && h('p', {}, h('strong', {}, 'Your trap: '), math('span', card.trap)), repeatCount(card) && h('p', {}, repeatCount(card))),
        card.right.length > 0 && h('section', {}, h('h3', {}, 'Where you were right'), h('ul', { className: 'ticks' }, card.right.map(r => math('li', r)))),
        h('section', {}, h('h3', {}, clean ? 'Your lines' : 'Where it turned'), track(card),
          !clean && card.fork.what && !card.lines.some(l => l.mark === 'fork') && h('div', { className: 'pen loose' }, math('strong', card.fork.what), ' ', math('span', card.fork.why))),
        solution(card, redraw),
        !solved(card) && h('section', {}, h('h3', {}, 'Finished it yourself?'), answerBox(card, { id: `answer-${card.id}`, onVerdict: ok => {
          if (!ok) return;
          markMastered(card);
          keep(card);
          redraw();
        } })),
        solved(card) && twinSection(card, redraw)));
  };
  redraw();
  return root;
}

function picker(card, label, key, options) {
  const id = `file-${key}`;
  const current = key === 'tricks' ? card.tricks[0] : card[key];
  return h('label', { htmlFor: id }, label, h('select', { id, onchange: e => {
    const value = e.target.value;
    if (key === 'tricks') card.tricks = [value, ...card.tricks.slice(1).filter(t => t !== value)];
    else if (key === 'status' && value === 'mastered') markMastered(card);
    else {
      card[key] = value;
      if (key === 'status') Object.assign(card, { masteredAt: 0, due: Date.now() + 7 * DAY });
    }
    keep(card);
    render();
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
      const sample = await store.sampleReady;
      if (!sample) throw { code: 'sampling_disabled' };
      const result = await markWork(sample, { typedProblem: problem.value, typedLines: lines.value.trim() || '(nothing written)', note: card.note, traps: [], photos: '' }, { images: [], signal: stop.signal, onText: line.onText });
      Object.assign(card, result, afterMarking(result), { twin: null, learnedAt: 0 });
      keep(card);
      render();
    } catch (e) {
      if (e?.code !== 'cancelled') error.textContent = explain(e);
      go.disabled = false;
    } finally {
      line.end();
    }
  } }, h('label', { htmlFor: 'fix-problem' }, 'The problem'), problem,
    h('label', { htmlFor: 'fix-lines' }, 'Your work, one line per row'), lines, go, progress, error));
}

function cardPage(id) {
  const saved = store.cards.get(id);
  if (!saved) return [h('section', { className: 'below' }, h('h1', {}, store.status.loaded ? 'That page is not in this notebook' : 'Opening your notebook'), h('a', { href: '#notebook' }, 'Go to the notebook'))];
  const card = structuredClone(saved);
  const sure = h('span', { hidden: true }, 'Delete this page and its photos? ',
    button('Delete it', () => store.remove(card).then(() => { location.hash = 'notebook'; }, () => announce('The page was not deleted. Try again.')), 'danger'), ' ', button('Keep it', () => { sure.hidden = true; }));
  return [h('section', { className: 'below' },
    h('p', { className: 'aside' }, `${shortDate(card.created)}, ${card.mistake}, ${STATUS[card.status]}`),
    h('h1', {}, card.title),
    cardBody(card),
    h('footer', { className: 'filing' }, h('h2', {}, 'Filed under'),
      h('div', { className: 'pickers' },
        picker(card, 'Topic', 'topic', TOPICS.map(t => [t, t])),
        picker(card, 'Mistake', 'mistake', MISTAKES.map(t => [t, t])),
        solved(card) && picker(card, 'Trick', 'tricks', TRICKS.map(t => [t, t])),
        picker(card, 'Status', 'status', Object.entries(STATUS))),
      correctionForm(card), h('div', { className: 'row' }, button('Delete page', () => { sure.hidden = false; }), sure)))];
}

// Notebook

function indexRow(card) {
  const cover = card.workPhotos[0] ?? card.problemPhotos[0];
  return h('li', {}, h('a', { href: `#p-${card.id}` },
    cover ? h('img', { src: `/_blob/${cover}`, alt: '', loading: 'lazy' }) : math('span', card.problem, { className: 'cover' }),
    h('span', { className: 'gist' },
      h('span', { className: 'small' }, card.title),
      solved(card) ? math('strong', card.trick) : h('strong', {}, 'Trick still hidden. Go finish this one.'),
      solved(card) && card.trap && math('span', card.trap, { className: 'trap' })),
    h('span', { className: `state ${card.status}` }, STATUS[card.status], h('span', { className: 'small' }, shortDate(card.created)))));
}

const FOLDERS = {
  topic: ['Topic', c => [c.topic], TOPICS],
  mistake: ['Mistake', c => [c.mistake], MISTAKES],
  trick: ['Trick', c => (solved(c) ? c.tricks : ['Not unlocked yet']), [...TRICKS, 'Not unlocked yet']],
  status: ['Status', c => [STATUS[c.status]], Object.values(STATUS)],
};

function notebook() {
  const results = h('div');
  const tabs = h('div', { className: 'folders', role: 'group', 'aria-label': 'Sort pages by' });
  const draw = () => {
    const words = shelfView.find.toLowerCase().split(/\s+/).filter(Boolean);
    const found = newestFirst().filter(card => {
      if (shelfView.tag && ![...tagsOf(card), card.mistake].includes(shelfView.tag)) return false;
      const hay = [card.title, card.problem, card.note, card.mistake, ...tagsOf(card), ...(solved(card) ? [card.trick, card.trap] : [])].join(' ').toLowerCase();
      return words.every(w => hay.includes(w.replace(/^#/, '')) || hay.replace(/\s/g, '').includes(w.replace(/^#/, '')));
    });
    tabs.replaceChildren(...Object.entries(FOLDERS).map(([key, [label]]) =>
      h('button', { type: 'button', 'aria-pressed': String(shelfView.by === key), onclick: () => { shelfView.by = key; draw(); } }, label)));
    const [, folderOf, order] = FOLDERS[shelfView.by];
    results.replaceChildren(
      shelfView.tag ? h('p', {}, `Only pages tagged ${shelfView.tag}. `, button('Show all pages', () => { shelfView.tag = ''; draw(); })) : '',
      ...order.map(name => [name, found.filter(c => folderOf(c).includes(name))]).filter(([, pages]) => pages.length)
        .map(([name, pages]) => h('section', { className: 'folder' }, h('h2', {}, name, h('span', { className: 'small' }, plural(pages.length, 'page'))), h('ul', { className: 'index' }, pages.map(indexRow)))),
      found.length ? '' : h('p', { className: 'aside' }, store.cards.size ? 'No page matches that.' : store.status.loaded ? 'No pages yet. Mark one piece of scratch work and it files itself here.' : 'Opening your notebook'));
  };
  draw();
  return [h('section', { className: 'below' }, h('h1', {}, 'Notebook'),
    h('div', { className: 'finder' }, tabs, h('label', { htmlFor: 'find' }, 'Search'),
      h('input', { id: 'find', type: 'search', value: shelfView.find, placeholder: 'remainder, triangles, #Parity', oninput: e => { shelfView.find = e.target.value; draw(); } })), results)];
}

// Retry

function retry() {
  const pool = newestFirst().filter(c => !drill.skipped.has(c.id) && (drill.all || isDue(c))).sort((a, b) => a.due - b.due);
  const card = store.cards.get(drill.current) ?? pool[0];
  const section = h('section', { className: 'below narrow' }, h('h1', {}, 'Retry my old mistakes'));
  if (!card) {
    drill.current = null;
    const next = Math.min(...[...store.cards.values()].map(c => c.due));
    section.append(h('p', {}, !store.cards.size ? 'Pages come back here a week after you add them, with the solution hidden.'
      : drill.all ? 'That is every page in the notebook.' : `Nothing is due today. The next page comes back ${shortDate(next)}.`),
      store.cards.size > 0 && button(drill.all ? 'Start over' : 'Contest coming up? Retry everything now', () => { drill.all = true; drill.skipped.clear(); render(); }, 'main'));
    return [section];
  }
  drill.current = card.id;
  const next = () => { drill.skipped.add(card.id); drill.current = null; render(); };
  const after = h('div');
  const finish = (ok, message) => {
    const done = structuredClone(card);
    if (ok) markMastered(done);
    else Object.assign(done, { status: done.status === 'mastered' ? 'hint' : done.status, due: Date.now() + 7 * DAY });
    done.tries = (done.tries ?? 0) + 1;
    keep(done);
    drill.current = null;
    after.replaceChildren(h('div', { className: 'takeaway' }, h('p', {}, message), math('p', card.trick, { className: 'trick' })),
      h('div', { className: 'row' }, button('Next problem', next, 'main'), h('a', { href: `#p-${card.id}` }, 'Open the page')));
  };
  section.append(
    h('p', { className: 'aside' }, `From ${shortDate(card.created)}. ${plural(pool.length, 'problem')} in this round.`),
    math('p', card.problem, { className: 'problem big' }), ...card.problemPhotos.map(id => photo(id, 'The problem')),
    answerBox(card, { id: 'retry-answer', onVerdict: ok => ok && finish(true, 'You remembered it. This page comes back in a month.') }),
    h('div', { className: 'row' }, button('I forgot, show the trick', () => finish(false, 'This one comes back in a week.')), button('Skip', next)), after);
  return [section];
}

// Tally

function tallyMarks(n) {
  const wrap = h('span', { className: 'strokes' });
  for (let left = n; left > 0; left -= 5) {
    const bars = Math.min(left, 4);
    const paths = Array.from({ length: bars }, (_, i) => `M${6 + i * 8} ${3 + (i % 2)} l${i % 2 ? 1 : -1} 24`);
    if (left >= 5) paths.push('M1 24 L35 7');
    wrap.append(strokes(36, 30, paths, 'bars'));
  }
  return wrap;
}

function tallySentence(pages) {
  const now = new Date();
  const month = new Date(now.getFullYear(), now.getMonth(), 1).getTime();
  const count = (items, key) => Object.entries(items.reduce((all, c) => ({ ...all, [key(c)]: (all[key(c)] ?? 0) + 1 }), {})).sort((a, b) => b[1] - a[1]);
  const fixed = count(pages.filter(c => c.masteredAt >= month && c.mistake !== 'No Slip'), c => c.mistake)[0];
  const learned = pages.filter(c => (c.learnedAt ?? 0) >= month || c.masteredAt >= month).length;
  const added = pages.filter(c => c.created >= month).length;
  const parts = [`you added ${plural(added, 'page')}`, fixed && `fixed ${plural(fixed[1], `${fixed[0]} page`)}`, learned && `unlocked ${plural(learned, 'trick')}`].filter(Boolean);
  return `This month ${parts.length > 1 ? `${parts.slice(0, -1).join(', ')} and ${parts.at(-1)}` : parts[0]}.`;
}

function tally() {
  const pages = newestFirst();
  const section = h('section', { className: 'below' }, h('h1', {}, 'Tally'));
  if (!pages.length) {
    section.append(h('p', {}, store.status.loaded ? 'Counts start with your first marked page.' : 'Opening your notebook'));
    return [section];
  }
  const topics = TOPICS.map(name => {
    const all = pages.filter(c => c.topic === name);
    return { name, all: all.length, done: all.filter(c => c.status === 'mastered').length };
  }).filter(t => t.all);
  const best = topics.filter(t => t.all >= 3 && t.done).sort((a, b) => b.done / b.all - a.done / a.all)[0];
  const rows = (names, key) => names.map(name => [name, pages.filter(c => [c[key]].flat().includes(name) && (key !== 'tricks' || solved(c))).length]).filter(([, n]) => n).sort((a, b) => b[1] - a[1]);
  const block = (title, items) => h('section', {}, h('h2', {}, title), h('ul', { className: 'tally' }, items.map(([name, n, extra]) =>
    h('li', {}, h('a', { href: '#notebook', onclick: () => Object.assign(shelfView, { tag: name, find: '' }) }, name), tallyMarks(n), h('span', { className: 'count' }, extra ?? String(n))))));
  section.append(
    h('p', { className: 'lead' }, tallySentence(pages), ' ', best ? `Your strongest topic is ${best.name}, with ${best.done} of ${best.all} mastered.` : 'Your strongest topic shows up once one has three pages and a mastered problem.'),
    h('div', { className: 'tallies' }, block('Mistakes', rows(MISTAKES.filter(m => m !== 'No Slip'), 'mistake')),
      block('Topics', topics.map(t => [t.name, t.all, `${t.done} of ${t.all} mastered`])), block('Tricks unlocked', rows(TRICKS, 'tricks'))));
  return [section];
}

// Routing

const ROUTES = { new: newPage, notebook, retry, tally };
const route = () => location.hash.slice(1) || 'new';

function render() {
  const name = route();
  view.replaceChildren(...(name.startsWith('p-') ? cardPage(name.slice(2)) : (ROUTES[name] ?? newPage)()));
  const section = name.startsWith('p-') ? 'notebook' : ROUTES[name] ? name : 'new';
  document.querySelectorAll('nav a').forEach(a => a.toggleAttribute('aria-current', a.hash === `#${section}`));
  countDue();
}

function countDue() {
  const due = [...store.cards.values()].filter(isDue).length;
  document.getElementById('due-count').textContent = due || '';
}

zoom.addEventListener('click', () => zoom.close());
window.addEventListener('hashchange', () => {
  render();
  window.scrollTo(0, 0);
  view.focus({ preventScroll: true });
});

// The first load fills the current view. Later saves leave it alone so nothing typed or half read is redrawn.
let filled = false;
store.onChange(() => {
  countDue();
  if (filled || !store.status.loaded || marking) return;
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
  store.open(announce);
};
const hot = window.claude?.hot;
hot?.snapshot?.(() => ({ typedProblem: draft.typedProblem, note: draft.note }));
const begin = () => (hot?.ready ? hot.ready(start) : start(hot?.data));
if (document.readyState === 'complete') begin();
else window.addEventListener('DOMContentLoaded', begin, { once: true });
