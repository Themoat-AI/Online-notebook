import { button } from './dom.js';
import { dictationReady } from './store.js';

// One listener for the whole app: words go to whichever field's button was pressed last.
let target = null;
dictationReady.then(dictation => {
  dictation?.onFinal(({ text }) => {
    if (!target?.field.isConnected) return;
    target.field.value = `${target.field.value} ${text}`.trim();
    target.field.dispatchEvent(new Event('input', { bubbles: true }));
  });
  dictation?.onState(({ state }) => {
    if (!target) return;
    target.listening = state === 'listening';
    target.mic.textContent = target.listening ? 'Stop listening' : 'Say it';
  });
});

export function micButton(field) {
  const mic = button('Say it');
  const own = { field, mic, listening: false };
  mic.hidden = true;
  dictationReady.then(dictation => {
    if (!dictation) return;
    mic.hidden = false;
    mic.addEventListener('click', () => {
      if (own.listening) return dictation.stop();
      target = own;
      dictation.start().catch(e => { if (e?.code === 'not_granted') mic.hidden = true; });
    });
  });
  return mic;
}
