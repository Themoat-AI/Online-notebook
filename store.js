export const onClaude = !!window.claude?.use;
const home = await (onClaude ? import('./home-claude.js') : import('./home-browser.js'));
export const { sampleReady, downloadsReady, dictationReady } = home;

export const cards = new Map();
export const status = { loaded: false };
const listeners = new Set();
const pendingWrites = new Map();
let prepare = card => card;

export const onChange = fn => listeners.add(fn);
const tell = () => listeners.forEach(fn => fn());

export function open(onTrouble, upgrade) {
  prepare = upgrade;
  return home.open(pages => {
    if (pages) {
      cards.clear();
      pages.forEach(page => cards.set(page.id, upgrade(page)));
    }
    status.loaded = true;
    tell();
  }, onTrouble);
}

function write(card) {
  cards.set(card.id, card);
  tell();
  const page = structuredClone(card);
  const done = (pendingWrites.get(card.id) ?? Promise.resolve()).catch(() => {}).then(() => home.writePage(page));
  pendingWrites.set(card.id, done);
  return done;
}

export function save(card) {
  card.updated = Date.now();
  return write(card);
}

const photosOf = card => [...card.problemPhotos, ...card.workPhotos];
const dropPhotos = ids => Promise.allSettled(ids.map(home.deletePhoto));

export async function remove(card) {
  await pendingWrites.get(card.id)?.catch(() => {});
  await home.deletePage(card.id);
  cards.delete(card.id);
  tell();
  await dropPhotos(photosOf(card));
}

export async function storePhotos(blobs) {
  const done = await Promise.allSettled(blobs.map(home.addPhoto));
  return done.filter(r => r.status === 'fulfilled').map(r => r.value);
}

export function showPhoto(img, id) {
  home.photoUrl(id).then(url => { img.src = url; }, () => img.dispatchEvent(new Event('error')));
  return img;
}

// Backups hold every page with its photos in one file, and open in either home.

const toDataUrl = blob => new Promise((ok, no) => {
  const reader = new FileReader();
  reader.onload = () => ok(reader.result);
  reader.onerror = no;
  reader.readAsDataURL(blob);
});

function fromDataUrl(url) {
  if (typeof url !== 'string' || !url.startsWith('data:image/jpeg;base64,')) return null;
  const bytes = Uint8Array.from(atob(url.slice(url.indexOf(',') + 1)), c => c.charCodeAt(0));
  return new Blob([bytes], { type: 'image/jpeg' });
}

export async function makeBackup() {
  const photos = {};
  let missing = 0;
  for (const id of [...cards.values()].flatMap(photosOf)) {
    try {
      const response = await fetch(await home.photoUrl(id));
      if (!response.ok) throw new Error('missing photo');
      photos[id] = await toDataUrl(new Blob([await response.blob()], { type: 'image/jpeg' }));
    } catch {
      missing++;
    }
  }
  return { missing, data: JSON.stringify({ scratchwork: 1, saved: Date.now(), pages: [...cards.values()], photos }) };
}

const isPage = p => p && typeof p.id === 'string' && /^[\w-]{1,64}$/.test(p.id)
  && ['title', 'problem', 'topic', 'mistake', 'status', 'hint', 'answer', 'trick'].every(k => typeof p[k] === 'string')
  && ['lines', 'right', 'steps', 'tricks', 'tags', 'problemPhotos', 'workPhotos'].every(k => Array.isArray(p[k]))
  && ['created', 'due'].every(k => Number.isFinite(p[k])) && p.fork && typeof p.fork === 'object';

export async function restoreBackup(file) {
  const backup = JSON.parse(await file.text());
  if (backup?.scratchwork !== 1 || !Array.isArray(backup.pages)) throw new Error('not a backup');
  const count = { added: 0, updated: 0, same: 0, skipped: 0, photosLost: 0 };
  for (const raw of backup.pages) {
    if (!isPage(raw)) { count.skipped++; continue; }
    const card = prepare(structuredClone(raw));
    const mine = cards.get(card.id);
    if (mine && (mine.updated ?? mine.created) >= (card.updated ?? card.created)) { count.same++; continue; }
    const added = [];
    for (const key of ['problemPhotos', 'workPhotos']) {
      const ids = [];
      for (const old of card[key]) {
        try {
          const blob = fromDataUrl(Object.hasOwn(backup.photos ?? {}, old) ? backup.photos[old] : null);
          if (!blob) throw new Error('no photo');
          ids.push(await home.addPhoto(blob));
        } catch {
          count.photosLost++;
        }
      }
      card[key] = ids;
      added.push(...ids);
    }
    try {
      await write(card);
    } catch (error) {
      await dropPhotos(added);
      if (mine) cards.set(mine.id, mine); else cards.delete(card.id);
      tell();
      throw error;
    }
    if (mine) await dropPhotos(photosOf(mine));
    count[mine ? 'updated' : 'added']++;
  }
  return count;
}
