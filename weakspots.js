import { h, math, strokes, button } from './dom.js';
import { TOPICS, MISTAKES, TRICKS } from './marking.js';
import { DAY, filter, finished, newestFirst, plural, tally } from './cards.js';
import { startQuiz } from './quiz.js';
import * as store from './store.js';

function tallyMarks(n) {
  const wrap = h('span', { className: 'strokes' });
  for (let left = n; left > 0; left -= 5) {
    const paths = Array.from({ length: Math.min(left, 4) }, (_, i) => `M${6 + i * 8} ${3 + (i % 2)} l${i % 2 ? 1 : -1} 24`);
    if (left >= 5) paths.push('M1 24 L35 7');
    wrap.append(strokes(36, 30, paths, 'bars'));
  }
  return wrap;
}

const monthStart = () => { const d = new Date(); return new Date(d.getFullYear(), d.getMonth(), 1).getTime(); };

function findings(pages) {
  const month = monthStart();
  const slips = pages.filter(c => c.mistake !== 'No Slip');
  const recent = slips.filter(c => c.created >= month);
  const [worst] = tally(recent.length ? recent : slips, c => `${c.mistake}|${c.topic}`);
  const out = [];
  if (worst) {
    const [mistake, topic] = worst[0].split('|');
    const these = slips.filter(c => c.mistake === mistake && c.topic === topic);
    out.push(h('div', { className: 'worst' }, h('p', {}, `Your #1 mistake ${recent.length ? 'this month' : 'so far'}`),
      h('p', { className: 'trick' }, `${mistake} in ${topic}, ${worst[1] === 1 ? 'once' : `${worst[1]} times`}`),
      button(`Practice ${these.length === 1 ? 'that page' : 'those pages'}`, () => startQuiz(these), 'main')));
  }
  const uses = (from, to) => new Map(tally(pages.filter(c => finished(c) && c.created >= from && c.created < to).flatMap(c => c.tricks), t => t));
  const now = Date.now();
  const before = uses(now - 60 * DAY, now - 30 * DAY);
  const [growing] = [...uses(now - 30 * DAY, now + DAY)].map(([name, n]) => [name, n, n - (before.get(name) ?? 0)]).filter(t => t[2] > 0).sort((a, b) => b[2] - a[2]);
  const tries = pages.flatMap(c => c.history ?? []).filter(t => t.at >= now - 30 * DAY);
  const topics = TOPICS.map(name => {
    const all = pages.filter(c => c.topic === name);
    return { name, all: all.length, green: all.filter(c => c.status === 'mastered').length };
  });
  const [best] = topics.filter(t => t.all >= 3 && t.green).sort((a, b) => b.green / b.all - a.green / a.all);
  const lines = [
    growing && `Fastest-growing trick: ${growing[0]}, used on ${plural(growing[1], 'problem')} in the last 30 days.`,
    tries.length && `You solved ${tries.filter(t => t.solo).length} of ${plural(tries.length, 'attempt')} solo in the last 30 days.`,
    best && `Strongest topic: ${best.name}, with ${best.green} of ${best.all} green.`,
  ].filter(Boolean);
  if (lines.length) out.push(h('ul', { className: 'facts' }, lines.map(l => h('li', {}, l))));
  return { out, topics: topics.filter(t => t.all) };
}

export function weakSpots() {
  const pages = newestFirst();
  const section = h('section', { className: 'below' }, h('h1', {}, 'Weak spots'));
  if (!pages.length) {
    section.append(h('p', {}, store.status.loaded ? 'Your first marked page starts the count.' : 'Opening your notebook'));
    return [section];
  }
  const { out, topics } = findings(pages);
  const count = (names, of) => names.map(name => [name, pages.filter(c => of(c).includes(name)).length]).filter(r => r[1]).sort((a, b) => b[1] - a[1]);
  const block = (title, rows, empty) => h('section', {}, h('h2', {}, title), rows.length ? h('ul', { className: 'tally' }, rows.map(([name, n, label]) =>
    h('li', {}, h('a', { href: '#notebook', onclick: () => Object.assign(filter, { tag: name, find: '' }) }, name), tallyMarks(n), h('span', {}, label ?? String(n))))) : h('p', { className: 'aside' }, empty));
  section.append(h('div', { className: 'findings' }, ...out),
    h('div', { className: 'tallies' }, block('Mistakes', count(MISTAKES.filter(m => m !== 'No Slip'), c => [c.mistake]), 'None yet.'),
      block('Topics', topics.map(t => [t.name, t.all, `${t.green} of ${t.all} green`])),
      block('Tricks unlocked', count(TRICKS, c => (finished(c) ? c.tricks : [])), 'Finish a page to unlock its trick.')),
    h('div', { className: 'contest' }, h('h2', {}, 'Contest coming up?'), h('p', {}, 'Put your top 10 tricks and top 5 traps on one printed page.'), h('a', { href: '#cheat-sheet' }, 'Make my cheat sheet')));
  return [section];
}

const dropped = new Set();

// Shaky pages outrank green ones, then whatever comes up most often.
function sheetLines() {
  const pages = newestFirst();
  const often = key => new Map(tally(pages.flatMap(key), x => x));
  const byTrick = often(c => c.tricks), byMistake = often(c => [c.mistake]), byTrap = often(c => (c.trap ? [c.trap] : []));
  const shaky = c => (c.status === 'mastered' ? 0 : 2);
  const top = (list, field, score, limit) => [...new Map([...list].sort((a, b) => score(b) - score(a)).map(c => [c[field], c[field]]).filter(([t]) => t && !dropped.has(t))).keys()].slice(0, limit);
  return {
    tricks: top(pages.filter(c => c.takeaway), 'takeaway', c => shaky(c) + byTrick.get(c.tricks[0]), 10),
    traps: top(pages.filter(c => c.trap), 'trap', c => shaky(c) + byMistake.get(c.mistake) + 2 * byTrap.get(c.trap), 5),
  };
}

function printable(sheet) {
  const copy = sheet.cloneNode(true);
  copy.querySelectorAll('button').forEach(b => b.remove());
  return `<!DOCTYPE html><html lang="en"><meta charset="utf-8"><title>Contest cheat sheet</title>
<link rel="stylesheet" href="https://cdnjs.cloudflare.com/ajax/libs/KaTeX/0.16.9/katex.min.css">
<style>@page{margin:14mm}body{font:12pt/1.35 Verdana,sans-serif;max-width:185mm;margin:8mm auto;color:#111}h2{font-size:16pt;margin:0 0 3mm}ol{margin:0 0 7mm;padding-left:8mm}li{margin-bottom:2mm;break-inside:avoid}section+section{border-top:2px solid #c91d28;padding-top:5mm}@media print{body{margin:0}}</style>
<body>${copy.innerHTML}</body></html>`;
}

export function cheatSheet() {
  const section = h('section', { className: 'below narrow' }, h('h1', {}, 'Cheat sheet'));
  const draw = () => {
    const { tricks, traps } = sheetLines();
    section.replaceChildren(section.firstChild);
    if (!tricks.length && !traps.length) {
      section.append(h('p', {}, store.status.loaded ? 'Nothing to print yet. Finish a page and write its trick, and it lands here.' : 'Opening your notebook'));
      return;
    }
    const lines = items => h('ol', {}, items.map(t => h('li', {}, math('span', t), button('Leave out', () => { dropped.add(t); draw(); }))));
    const sheet = h('div', { className: 'sheet' }, tricks.length > 0 && h('section', {}, h('h2', {}, 'Tricks to try'), lines(tricks)), traps.length > 0 && h('section', {}, h('h2', {}, 'Traps to watch for'), lines(traps)));
    const said = h('p', { className: 'aside', role: 'status' }, 'Shaky pages come first. Open the saved file and print it. Check your contest rules before bringing notes in.');
    const save = button('Save to print', null, 'main');
    save.hidden = true;
    store.downloadsReady.then(downloads => {
      if (!downloads) {
        said.textContent = 'This view cannot save files. Open the app in a browser to print the sheet.';
        return;
      }
      save.hidden = false;
      save.addEventListener('click', () => downloads.save({ filename: 'contest-cheat-sheet.html', data: printable(sheet) })
        .then(() => { said.textContent = 'Saved. Open the file and print it; it fits one page.'; }, e => { if (e?.code !== 'declined') said.textContent = 'The file did not save. Try again, or open the app in a browser.'; }));
    });
    section.append(sheet, h('div', { className: 'row' }, save, dropped.size > 0 && button('Put back what I left out', () => { dropped.clear(); draw(); })), said);
  };
  draw();
  return [section];
}
