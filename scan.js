// Photos are kept at full scan size so a crop can be redone. Boxes are fractions of the photo.
const canvasOf = (w, h) => Object.assign(document.createElement('canvas'), { width: Math.max(1, Math.round(w)), height: Math.max(1, Math.round(h)) });
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const WHOLE = { x: 0, y: 0, w: 1, h: 1 };

function brightness(source, width) {
  const small = canvasOf(width, width * source.height / source.width);
  const pen = small.getContext('2d', { willReadFrequently: true });
  pen.drawImage(source, 0, 0, small.width, small.height);
  const { data } = pen.getImageData(0, 0, small.width, small.height);
  const grey = new Float32Array(small.width * small.height);
  for (let i = 0; i < grey.length; i++) grey[i] = 0.3 * data[i * 4] + 0.59 * data[i * 4 + 1] + 0.11 * data[i * 4 + 2];
  return { grey, w: small.width, h: small.height };
}

// The paper's own brightness near each spot: brightest neighbour, which skips ink, then smoothed.
function paperLight({ grey, w, h }, reach) {
  const spread = (from, pick) => {
    const pass = (src, dx, dy) => src.map((_, i) => {
      const x = i % w, y = (i / w) | 0;
      const near = [];
      for (let k = -reach; k <= reach; k++) near.push(src[clamp(y + k * dy, 0, h - 1) * w + clamp(x + k * dx, 0, w - 1)]);
      return pick(near);
    });
    return pass(pass(from, 1, 0), 0, 1);
  };
  return spread(spread(grey, n => Math.max(...n)), n => n.reduce((a, b) => a + b) / n.length);
}

function whiten(canvas) {
  const small = brightness(canvas, 120);
  const light = paperLight(small, 4);
  const lamp = canvasOf(small.w, small.h);
  const lampPen = lamp.getContext('2d');
  const dots = lampPen.createImageData(small.w, small.h);
  light.forEach((v, i) => dots.data.set([v, v, v, 255], i * 4));
  lampPen.putImageData(dots, 0, 0);

  const big = canvasOf(canvas.width, canvas.height);
  const bigPen = big.getContext('2d', { willReadFrequently: true });
  bigPen.imageSmoothingQuality = 'high';
  bigPen.drawImage(lamp, 0, 0, big.width, big.height);
  const base = bigPen.getImageData(0, 0, big.width, big.height).data;
  const pen = canvas.getContext('2d', { willReadFrequently: true });
  const image = pen.getImageData(0, 0, canvas.width, canvas.height);
  for (let i = 0; i < image.data.length; i += 4) {
    const gain = 255 / Math.max(base[i], 70);
    for (let c = 0; c < 3; c++) image.data[i + c] = (image.data[i + c] * gain - 20) * 1.2;
  }
  pen.putImageData(image, 0, 0);
}

function longestRun(flags) {
  let best = [0, 0];
  for (let i = 0, start = 0; i <= flags.length; i++) {
    if (flags[i]) continue;
    if (i - start > best[1] - best[0]) best = [start, i];
    start = i + 1;
  }
  return best;
}

// First find a bright sheet on a darker desk, then the writing on it. Falls back to the whole photo when unsure.
export function suggestBox(source) {
  const view = brightness(source, 240);
  const { grey, w, h } = view;
  const sorted = [...grey].sort((a, b) => a - b);
  const dark = sorted[(sorted.length * 0.05) | 0];
  const bright = sorted[(sorted.length * 0.9) | 0];
  let [x0, x1, y0, y1] = [0, w, 0, h];
  const middle = (dark + bright) / 2;
  const share = grey.filter(v => v < middle).length / grey.length;
  if (bright - dark > 60 && share > 0.08) {
    const row = y => { let n = 0; for (let x = 0; x < w; x++) n += grey[y * w + x] > middle; return n / w; };
    const col = x => { let n = 0; for (let y = 0; y < h; y++) n += grey[y * w + x] > middle; return n / h; };
    const ys = longestRun(Array.from({ length: h }, (_, y) => row(y) > 0.4));
    const xs = longestRun(Array.from({ length: w }, (_, x) => col(x) > 0.4));
    if ((ys[1] - ys[0]) * (xs[1] - xs[0]) > 0.15 * w * h) [x0, x1, y0, y1] = [...xs, ...ys];
  }
  const light = paperLight(view, 7);
  const edge = Math.round(w * 0.02);
  const ink = (x, y) => grey[y * w + x] < light[y * w + x] * 0.82;
  const rows = [], cols = [];
  for (let y = y0 + edge; y < y1 - edge; y++) for (let x = x0 + edge; x < x1 - edge; x++) if (ink(x, y)) { rows[y] = (rows[y] ?? 0) + 1; cols[x] = (cols[x] ?? 0) + 1; }
  const used = counts => { const at = Object.keys(counts).map(Number).filter(i => counts[i] >= 2); return at.length ? [at[0], at.at(-1)] : null; };
  const ry = used(rows), rx = used(cols);
  if (!ry || !rx) return WHOLE;
  const pad = w * 0.035;
  const left = clamp(rx[0] - pad, x0, w), right = clamp(rx[1] + pad, 0, x1), top = clamp(ry[0] - pad, y0, h), bottom = clamp(ry[1] + pad, 0, y1);
  if ((right - left) < w * 0.12 || (bottom - top) < h * 0.03) return WHOLE;
  return { x: left / w, y: top / h, w: (right - left) / w, h: (bottom - top) / h };
}

export async function develop(photo) {
  const { source, box, clean } = photo;
  const w = box.w * source.width, h = box.h * source.height;
  const scale = Math.min(1, 1800 / Math.max(w, h));
  const out = canvasOf(w * scale, h * scale);
  out.getContext('2d').drawImage(source, box.x * source.width, box.y * source.height, w, h, 0, 0, out.width, out.height);
  if (clean) whiten(out);
  const blob = await new Promise((ok, no) => out.toBlob(b => (b ? ok(b) : no(new Error('encode'))), 'image/jpeg', 0.88));
  if (photo.url) URL.revokeObjectURL(photo.url);
  return Object.assign(photo, { blob, url: URL.createObjectURL(blob) });
}

export async function load(file) {
  const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
  const scale = Math.min(1, 2600 / Math.max(bitmap.width, bitmap.height));
  const source = canvasOf(bitmap.width * scale, bitmap.height * scale);
  const pen = source.getContext('2d');
  pen.fillStyle = '#fff';
  pen.fillRect(0, 0, source.width, source.height);
  pen.drawImage(bitmap, 0, 0, source.width, source.height);
  bitmap.close();
  return develop({ source, box: suggestBox(source), clean: true });
}

const dialog = document.getElementById('crop');
const stage = dialog.querySelector('.stage');
const preview = stage.querySelector('canvas');
const frame = stage.querySelector('.box');
const cleanBox = dialog.querySelector('#clean');
let box = { ...WHOLE };

const place = () => Object.assign(frame.style, { left: `${box.x * 100}%`, top: `${box.y * 100}%`, width: `${box.w * 100}%`, height: `${box.h * 100}%` });

function moveCorner(corner, dx, dy) {
  const [v, side] = corner;
  let [l, t, r, b] = [box.x, box.y, box.x + box.w, box.y + box.h];
  if (side === 'l') l = clamp(l + dx, 0, r - 0.05); else r = clamp(r + dx, l + 0.05, 1);
  if (v === 't') t = clamp(t + dy, 0, b - 0.03); else b = clamp(b + dy, t + 0.03, 1);
  box = { x: l, y: t, w: r - l, h: b - t };
  place();
}

for (const [corner, name] of [['tl', 'Top left'], ['tr', 'Top right'], ['bl', 'Bottom left'], ['br', 'Bottom right']]) {
  const grip = Object.assign(document.createElement('button'), { type: 'button', className: corner });
  grip.setAttribute('aria-label', `${name} corner, arrow keys move it`);
  grip.addEventListener('pointerdown', e => { e.preventDefault(); grip.setPointerCapture(e.pointerId); grip.focus(); });
  grip.addEventListener('pointermove', e => {
    if (!grip.hasPointerCapture(e.pointerId)) return;
    const area = stage.getBoundingClientRect();
    const own = grip.getBoundingClientRect();
    moveCorner(corner, (e.clientX - own.left - own.width / 2) / area.width, (e.clientY - own.top - own.height / 2) / area.height);
  });
  grip.addEventListener('keydown', e => {
    const step = { ArrowLeft: [-0.01, 0], ArrowRight: [0.01, 0], ArrowUp: [0, -0.01], ArrowDown: [0, 0.01] }[e.key];
    if (!step) return;
    e.preventDefault();
    moveCorner(corner, ...step);
  });
  frame.append(grip);
}

export function recrop(photo) {
  box = { ...photo.box };
  cleanBox.checked = photo.clean;
  const scale = Math.min(1, 1000 / photo.source.width);
  preview.width = photo.source.width * scale;
  preview.height = photo.source.height * scale;
  stage.style.setProperty('--shape', photo.source.width / photo.source.height);
  preview.getContext('2d').drawImage(photo.source, 0, 0, preview.width, preview.height);
  place();
  dialog.returnValue = 'cancel';
  dialog.showModal();
  return new Promise(done => dialog.addEventListener('close', async () => {
    if (dialog.returnValue === 'cancel') return done(photo);
    done(await develop(Object.assign(photo, { box: dialog.returnValue === 'all' ? { ...WHOLE } : box, clean: cleanBox.checked })));
  }, { once: true }));
}
dialog.querySelectorAll('.row button').forEach(b => b.addEventListener('click', () => dialog.close(b.value)));
