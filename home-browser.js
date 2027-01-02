// Storage and Claude access on an ordinary website such as Vercel.
// Pages and photos stay in this browser's IndexedDB; marking goes through api/ask.js.
const PASSCODE = 'scratchwork-passcode';
const PHOTO_BYTES = 2900000; // Vercel rejects request bodies over 4.5 MB, and base64 adds a third.

const ask = request => new Promise((ok, no) => {
  request.onsuccess = () => ok(request.result);
  request.onerror = () => no(request.error);
});
let database = null;

const connect = () => new Promise((ok, no) => {
  const request = indexedDB.open('scratchwork', 1);
  request.onupgradeneeded = () => {
    request.result.createObjectStore('pages', { keyPath: 'id' });
    request.result.createObjectStore('photos');
  };
  request.onsuccess = () => ok(request.result);
  request.onerror = () => no(request.error);
});

// Resolves once the transaction is on disk, not when the request is merely accepted.
const change = (name, work) => new Promise((ok, no) => {
  if (!database) return no(new Error('storage unavailable'));
  const transaction = database.transaction(name, 'readwrite');
  work(transaction.objectStore(name));
  transaction.oncomplete = () => ok();
  transaction.onabort = transaction.onerror = () => no({ code: transaction.error?.name === 'QuotaExceededError' ? 'quota_exceeded' : 'unavailable' });
});

export async function open(onPages, onTrouble) {
  try {
    database = await connect();
    const load = async () => onPages(await ask(database.transaction('pages').objectStore('pages').getAll()));
    await load();
    // Another tab saved something.
    channel?.addEventListener('message', load);
  } catch {
    onTrouble('This browser is blocking storage, often because of a private window. Pages will disappear when you close the tab.');
    onPages([]);
  }
}

const channel = 'BroadcastChannel' in window ? new BroadcastChannel('scratchwork') : null;

export async function writePage(page) {
  await change('pages', pages => pages.put(page));
  channel?.postMessage('saved');
  navigator.storage?.persist?.().catch(() => {});
}
export async function deletePage(id) {
  await change('pages', pages => pages.delete(id));
  channel?.postMessage('saved');
}

const urls = new Map();
export async function addPhoto(blob) {
  const id = crypto.randomUUID();
  await change('photos', photos => photos.put(blob, id));
  return id;
}
export async function deletePhoto(id) {
  URL.revokeObjectURL(urls.get(id));
  urls.delete(id);
  await change('photos', photos => photos.delete(id));
}
export async function photoUrl(id) {
  if (!urls.has(id)) {
    const blob = await ask(database.transaction('photos').objectStore('photos').get(id));
    if (!blob) throw new Error('missing photo');
    if (!urls.has(id)) urls.set(id, URL.createObjectURL(blob));
  }
  return urls.get(id);
}

const dialog = document.getElementById('passcode');
function askPasscode(wrong) {
  const field = dialog.querySelector('input');
  dialog.querySelector('[role=alert]').textContent = wrong ? 'That passcode did not match.' : '';
  dialog.returnValue = '';
  field.value = '';
  dialog.showModal();
  return new Promise(done => dialog.addEventListener('close', () => done(dialog.returnValue === 'ok' ? field.value.trim() : ''), { once: true }));
}
dialog.querySelector('[value=cancel]').addEventListener('click', () => dialog.close('cancel'));

async function asBase64(blob) {
  const url = await new Promise((ok, no) => {
    const reader = new FileReader();
    reader.onload = () => ok(reader.result);
    reader.onerror = () => no({ code: 'image_rejected' });
    reader.readAsDataURL(blob);
  });
  return url.slice(url.indexOf(',') + 1);
}

async function fit(blob, limit) {
  let current = blob;
  for (let side = 1600; current.size > limit && side >= 700; side -= 300) {
    const bitmap = await createImageBitmap(blob);
    const scale = Math.min(1, side / Math.max(bitmap.width, bitmap.height));
    const canvas = Object.assign(document.createElement('canvas'), { width: Math.round(bitmap.width * scale), height: Math.round(bitmap.height * scale) });
    canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    bitmap.close();
    current = await new Promise(ok => canvas.toBlob(ok, 'image/jpeg', 0.8));
  }
  return current;
}

const recall = () => { try { return localStorage.getItem(PASSCODE) ?? ''; } catch { return ''; } };
const remember = code => { try { localStorage.setItem(PASSCODE, code); } catch { /* asked again next visit */ } };

async function send(body, signal) {
  let code = recall();
  for (let wrong = false; ; wrong = true) {
    code ||= await askPasscode(wrong);
    if (!code) throw { code: 'cancelled' };
    const response = await fetch('/api/ask', { method: 'POST', signal, body, headers: { 'content-type': 'application/json', 'x-passcode': encodeURIComponent(code) } });
    if (response.status !== 401) {
      if (response.ok) remember(code);
      return response;
    }
    code = '';
  }
}

async function sample(prompt, { images = [], signal, onText, modelTier } = {}) {
  let text = '';
  try {
    const photos = await Promise.all(images.map(async image => asBase64(await fit(image, PHOTO_BYTES / images.length))));
    const response = await send(JSON.stringify({ prompt, images: photos, hard: modelTier === 'complex' }), signal);
    if (!response.ok) {
      const { code } = await response.json().catch(() => ({}));
      throw { code: code ?? (response.status === 413 ? 'image_rejected' : response.status === 404 ? 'needs_setup' : 'upstream_error') };
    }
    const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
    for (let waiting = ''; ;) {
      const { value, done } = await reader.read();
      if (done) break;
      const lines = (waiting + value).split('\n');
      waiting = lines.pop();
      for (const line of lines.filter(Boolean).map(l => JSON.parse(l))) {
        if (line.error) throw { code: line.error };
        if (line.done) return { text, truncated: line.truncated };
        if (line.text) {
          text += line.text;
          onText?.({ text, delta: line.text });
        }
      }
    }
    throw { code: 'upstream_error' };
  } catch (error) {
    if (signal?.aborted) throw { code: 'cancelled' };
    throw error?.code && typeof error.code === 'string' ? error : { code: 'upstream_error' };
  }
}

export const sampleReady = Promise.resolve(sample);
export const dictationReady = Promise.resolve(null);
export const downloadsReady = Promise.resolve({
  async save({ filename, data }) {
    const link = Object.assign(document.createElement('a'), { href: URL.createObjectURL(new Blob([data])), download: filename });
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 60000);
  },
});
