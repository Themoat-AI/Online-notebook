// Storage and Claude access when the notebook runs as a claude.ai artifact.
// Each person's pages live under data/users/<their id>, which nobody else can read.
const use = name => window.claude.use(name).catch(() => null);
const assetsReady = use('assets');
let shelf = null;

export const sampleReady = use('sample');
export const downloadsReady = use('downloads');
export const dictationReady = use('dictation');

export async function open(onPages, onTrouble) {
  const [db, user] = await Promise.all([use('db'), use('user')]);
  const id = user && await user.id().catch(() => null);
  if (!db || !id) {
    onTrouble('Saving is not available in this view. You can still mark work, but pages disappear when you close it.');
    return onPages([]);
  }
  shelf = db.collection(`data/users/${id}`);
  const slow = setTimeout(() => onTrouble('Your notebook is taking a while to load. New pages are not lost; they appear once it connects.'), 10000);
  shelf.onSnapshot(snap => {
    if (!snap.metadata.fromCache) {
      clearTimeout(slow);
      onTrouble('');
    }
    onPages(snap.docs.map(d => ({ ...structuredClone(d.data()), id: d.id })));
  }, () => {
    clearTimeout(slow);
    shelf = null;
    onTrouble('The notebook lost its connection. Reload before adding anything new.');
    onPages(null);
  });
}

export async function writePage({ id, ...body }) { await shelf?.doc(id).set(body); }
export async function deletePage(id) { await shelf?.doc(id).delete(); }

export async function addPhoto(blob) {
  const assets = await assetsReady;
  if (!assets || !shelf) throw new Error('photos unavailable');
  return (await assets.upload(blob, { type: 'image/jpeg' })).id;
}
export async function deletePhoto(id) { await (await assetsReady)?.delete(id); }
export const photoUrl = async id => `/_blob/${id}`;
