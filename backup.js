import { h, button, screen } from './dom.js';
import { plural } from './cards.js';
import * as store from './store.js';

export function backupSection() {
  const said = h('p', { role: 'status' });
  const input = h('input', { type: 'file', id: 'restore', accept: '.json,application/json', hidden: true });
  const save = button('Save a backup', async () => {
    save.disabled = true;
    said.textContent = 'Packing your pages and photos';
    try {
      const downloads = await store.downloadsReady;
      if (!downloads) throw { code: 'unavailable' };
      const { data, missing } = await store.makeBackup();
      await downloads.save({ filename: `scratchwork-backup-${new Date().toLocaleDateString('en-CA')}.json`, data });
      said.textContent = missing ? `Backup saved, but ${plural(missing, 'photo')} could not be included.` : 'Backup saved. Keep the file somewhere safe; it holds your photos.';
    } catch (e) {
      said.textContent = e?.code === 'declined' ? '' : 'The backup did not save. Try again in a desktop browser.';
    }
    save.disabled = false;
  });
  save.disabled = !store.cards.size;
  input.addEventListener('change', async () => {
    const [file] = input.files;
    input.value = '';
    if (!file) return;
    said.textContent = 'Reading the backup';
    try {
      const n = await store.restoreBackup(file);
      const message = [`${plural(n.added, 'page')} added, ${n.updated} updated, ${n.same} already up to date.`,
        n.skipped && `${n.skipped} could not be read.`, n.photosLost && `${plural(n.photosLost, 'photo')} could not be restored.`].filter(Boolean).join(' ');
      screen.redraw();
      document.querySelector('.backup [role=status]').textContent = message;
    } catch (e) {
      said.textContent = e?.code === 'quota_exceeded' ? 'This browser ran out of space partway through. Pages restored so far are kept.' : 'That file is not a Scratchwork backup, or it is damaged. Nothing more was added.';
    }
  });
  const where = store.onClaude ? 'Your pages are saved to your Claude account.'
    : 'Your pages are saved in this browser, on this device. Clearing site data erases them, so save a backup now and then. Restore it on another device to copy your notebook there.';
  return h('section', { className: 'backup' }, h('h2', {}, 'Backup'), h('p', {}, where),
    h('div', { className: 'row' }, save, button('Restore a backup', () => input.click())), input, said);
}
