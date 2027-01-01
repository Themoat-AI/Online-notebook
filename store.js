// Each person's pages live under data/users/<their id>, which nobody else can read.
const use = name => window.claude?.use ? window.claude.use(name).catch(() => null) : Promise.resolve(null);

export const sampleReady = use('sample');
export const dictationReady = use('dictation');
const assetsReady = use('assets');

export const cards = new Map();
const listeners = new Set();
const pendingWrites = new Map();
let shelf = null;

export const status = { saving: false, loaded: false };
export const onChange = fn => listeners.add(fn);
const tell = () => listeners.forEach(fn => fn());

export async function open(onTrouble) {
  const [db, user] = await Promise.all([use('db'), use('user')]);
  const id = user && await user.id().catch(() => null);
  if (!db || !id) {
    status.loaded = true;
    onTrouble('Saving is not available in this view. You can still mark work, but pages disappear when you close it.');
    return tell();
  }
  shelf = db.collection(`data/users/${id}`);
  const slow = setTimeout(() => onTrouble('Your notebook is taking a while to load. New pages are not lost; they appear once it connects.'), 10000);
  shelf.onSnapshot(snap => {
    if (!snap.metadata.fromCache) {
      clearTimeout(slow);
      onTrouble('');
    }
    cards.clear();
    snap.docs.forEach(d => cards.set(d.id, { ...structuredClone(d.data()), id: d.id }));
    status.loaded = true;
    status.saving = true;
    tell();
  }, () => {
    clearTimeout(slow);
    status.loaded = true;
    shelf = null;
    onTrouble('The notebook lost its connection. Reload before adding anything new.');
    tell();
  });
}

export function save(card) {
  cards.set(card.id, card);
  tell();
  if (!shelf) return Promise.resolve();
  const { id, ...body } = structuredClone(card);
  const write = (pendingWrites.get(id) ?? Promise.resolve()).catch(() => {}).then(() => shelf.doc(id).set(body));
  pendingWrites.set(id, write);
  return write;
}

export async function remove(card) {
  await pendingWrites.get(card.id)?.catch(() => {});
  if (shelf) await shelf.doc(card.id).delete();
  cards.delete(card.id);
  tell();
  const assets = await assetsReady;
  if (assets) await Promise.allSettled([...card.problemPhotos, ...card.workPhotos].map(id => assets.delete(id)));
}

export async function storePhotos(blobs) {
  const assets = await assetsReady;
  if (!assets || !shelf) return [];
  const done = await Promise.allSettled(blobs.map(b => assets.upload(b, { type: 'image/jpeg' })));
  return done.filter(r => r.status === 'fulfilled').map(r => r.value.id);
}

export async function shrink(file) {
  const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
  const scale = Math.min(1, 1800 / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  const pen = canvas.getContext('2d');
  pen.fillStyle = '#fff';
  pen.fillRect(0, 0, canvas.width, canvas.height);
  pen.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  return new Promise((ok, no) => canvas.toBlob(b => (b ? ok(b) : no(new Error('encode'))), 'image/jpeg', 0.86));
}
