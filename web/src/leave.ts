/**
 * Leaving a shared phone. The next person must find nothing of the one before:
 * no clips on their way, no half-written cards, no pages kept in memory. So
 * everything kept here is erased, and then the site loads from the start.
 */
import { ApiError } from './api';
import { eraseDrafts } from './drafts';
import { unsaved } from './ui/ask';
import { uploads } from './uploads';
import { noteWaiting } from './waiting';

/** Left in this tab when an account was really erased here, so that a link can't claim it. */
export const erased = 'erased';

async function forget(to: string) {
  unsaved.here = false; // Nothing may hold the next person up.
  eraseDrafts();
  await uploads.cancelAll();
  location.replace(to);
}

/**
 * Runs the work that ends the session. When the session had already ended, its
 * answer may have been lost, so this still counts as leaving. If it was
 * more than signing out here, the sign-in page asks to check.
 */
export async function leave(work: () => Promise<unknown>, more = false, to = '/login') {
  let unsure = false;
  try {
    await work();
    noteWaiting(false); // Leaving on purpose needs no explanation.
  } catch (error) {
    if (!(error instanceof ApiError && error.code === 'signed_out')) throw error;
    unsure = more;
  }
  try {
    localStorage.setItem('left', String(Date.now())); // Tells the other tabs.
  } catch {
    // Storage may be off. The other tabs find out when they next ask the server.
  }
  await forget(unsure ? '/login?unsure=1' : to);
}

let whose: string | undefined;

/** Says who is signed in. A tab that still shows somebody else must not go on, or their words would be saved under the wrong account. */
export function here(id: string) {
  whose = id;
  try {
    sessionStorage.removeItem(erased); // It was about somebody before.
    if (localStorage.getItem('here') !== id) localStorage.setItem('here', id);
  } catch {
    // See leave().
  }
}

/** No account has been used on this browser. When storage is off nobody can tell, so this says no. */
export function newHere() {
  try {
    return localStorage.getItem('here') === null;
  } catch {
    return false;
  }
}

addEventListener('storage', (event) => {
  if (event.key === 'left') void forget('/login');
  // The clips kept here belong to the new person by now, so only this tab is emptied.
  if (event.key === 'here' && whose && event.newValue && event.newValue !== whose) {
    eraseDrafts();
    uploads.stop();
    unsaved.here = false; // Or the browser asks, and whoever stays keeps the words of the person before.
    location.replace('/');
  }
});
