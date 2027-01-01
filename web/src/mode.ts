import { store } from './ui/store';

/** Dark or light. "device" follows the phone's own setting, also when that changes at sunset. */
export type Mode = 'device' | 'dark' | 'light';

const root = document.documentElement,
  device = matchMedia('(prefers-color-scheme: dark)');

function saved(): Mode {
  try {
    const mode = localStorage.getItem('mode');
    return mode === 'dark' || mode === 'light' ? mode : 'device';
  } catch {
    return 'device'; // Storage may be off. The choice then lasts until the page closes.
  }
}
export const mode = store<Mode>(saved());
/** What is on the screen now. */
export const dark = store(false);

/** theme.css holds both looks; this only says which one counts. */
function show() {
  const m = mode.get();
  if (m === 'device') delete root.dataset.mode;
  else root.dataset.mode = m;
  dark.set(m === 'device' ? device.matches : m === 'dark');
  // The browser's own bar takes the colour of the page.
  let meta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
  if (!meta) document.head.append((meta = Object.assign(document.createElement('meta'), { name: 'theme-color' })));
  meta.content = getComputedStyle(root).backgroundColor;
}

export function setMode(next: Mode) {
  mode.set(next);
  show();
  try {
    if (next === 'device') localStorage.removeItem('mode');
    else localStorage.setItem('mode', next);
  } catch {
    // See saved().
  }
}

show();
device.addEventListener('change', show);
addEventListener('storage', (e) => {
  if (e.key !== 'mode' && e.key !== null) return;
  mode.set(saved());
  show();
});
