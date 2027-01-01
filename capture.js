import { h, button, announce } from './dom.js';
import { markWork, explain } from './marking.js';
import { load, recrop } from './scan.js';
import { micButton } from './voice.js';
import { newestFirst, keep, startingState, isDue, plural } from './cards.js';
import { cardBody } from './page.js';
import { indexRow } from './notebook.js';
import { example } from './example.js';
import * as store from './store.js';

export const draft = { problem: [], work: [], typedProblem: '', note: '' };
const QUICK_NOTES = ['Totally blanked on step 1', 'Plugged in numbers and got stuck', 'Got an answer but it was wrong', 'Ran out of time'];
let marking = null;
export const busy = () => !!marking;

function photoSlot(kind, label, help, limit) {
  const input = h('input', { type: 'file', id: `${kind}-photo`, accept: 'image/*', multiple: limit > 1 });
  const thumbs = h('div', { className: 'thumbs' });
  const error = h('p', { className: 'error', role: 'alert' });
  const slot = h('div', { className: 'slot' },
    h('label', { htmlFor: input.id }, h('strong', {}, label), h('span', {}, help)), input, thumbs, error);

  const draw = () => {
    slot.classList.toggle('filled', draft[kind].length > 0);
    thumbs.replaceChildren(...draft[kind].map((photo, i) => h('figure', {},
      h('img', { src: photo.url, alt: `${label}, photo ${i + 1}, cropped` }),
      h('figcaption', {}, button('Crop', () => recrop(photo).then(draw)), button('Remove', () => {
        URL.revokeObjectURL(photo.url);
        draft[kind].splice(i, 1);
        draw();
      })))));
  };
  const add = async files => {
    error.textContent = '';
    for (const file of files) {
      if (draft[kind].length >= limit) {
        error.textContent = limit === 1 ? 'One photo fits here. Remove it to use another.' : `Up to ${limit} photos fit here.`;
        break;
      }
      try {
        draft[kind].push(await load(file));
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

const STAGES = [['"steps"', 'Writing the solution you can unlock later'], ['"fork"', 'Finding where it turned'], ['"lines"', 'Going through your lines'], ['"title"', 'Reading the problem']];

export function progressLine(host, stop) {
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

async function markDraft(onText) {
  const sample = await store.sampleReady;
  if (!sample) throw { code: 'sampling_disabled' };
  const problems = draft.problem.map(p => p.blob);
  const work = draft.work.map(p => p.blob);
  const note = draft.note.trim();
  const result = await markWork(sample, {
    typedProblem: draft.typedProblem.trim(), note, traps: knownTraps(),
    photos: [problems.length && 'the problem', work.length && `the student's work (${work.length})`].filter(Boolean).join(', then '),
  }, { images: [...problems, ...work], signal: marking.signal, onText });
  const [problemPhotos, workPhotos] = await Promise.all([store.storePhotos(problems), store.storePhotos(work)]);
  if (problemPhotos.length + workPhotos.length < problems.length + work.length) announce('The marking is saved, but a photo could not be stored with it.');
  return { ...result, ...startingState(result), id: crypto.randomUUID().slice(0, 13), created: Date.now(), note, problemPhotos, workPhotos, twin: null };
}

export function newPage() {
  const error = h('p', { className: 'error', role: 'alert' });
  const progress = h('div');
  const typed = h('textarea', { id: 'typed-problem', rows: 3, value: draft.typedProblem, oninput: e => { draft.typedProblem = e.target.value; } });
  const note = h('textarea', { id: 'note', rows: 2, maxLength: 500, value: draft.note, placeholder: 'I tried plugging in 2 and 3 but got stuck', oninput: e => { draft.note = e.target.value; } });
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
      const card = await markDraft(line.onText);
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

  const quick = h('div', { className: 'quick' }, QUICK_NOTES.map(words => button(words, () => {
    note.value = draft.note = [draft.note.trim(), words].filter(Boolean).join('. ');
  })));
  const pad = h('section', { className: 'pad' }, h('form', { onsubmit: submit },
    h('h1', {}, 'What tripped you up?'),
    h('div', { className: 'slots' },
      photoSlot('problem', 'Add the problem', 'Take or choose a photo of the printed question', 1),
      photoSlot('work', 'Add your scratch work', 'Up to 3 photos. Two messy lines is enough', 3)),
    h('details', { open: !!draft.typedProblem }, h('summary', {}, 'Type the problem instead'), h('label', { htmlFor: 'typed-problem' }, 'Problem text'), typed),
    h('div', { className: 'note' }, h('label', { htmlFor: 'note' }, 'Where did you get stuck? (optional)'), note, micButton(note)), quick,
    go, progress, error));

  const pages = newestFirst();
  const due = pages.filter(isDue).length;
  const below = h('section', { className: 'below' });
  if (pages.length) {
    if (due) below.append(h('p', { className: 'due' }, h('a', { href: '#retry' }, `${plural(due, 'old problem')} ready to retry`), '. Solving these again is what makes the tricks stick.'));
    below.append(h('h2', {}, 'Latest pages'), h('ul', { className: 'index' }, pages.slice(0, 4).map(indexRow)));
  } else if (store.status.loaded) {
    below.append(h('p', { className: 'aside' }, 'Your notebook is empty. This is an example of a marked page; move the hint slider.'), cardBody(structuredClone(example)));
  } else below.append(h('p', { className: 'aside' }, 'Opening your notebook'));
  return [pad, below];
}
