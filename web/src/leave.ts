/**
 * Leaving a shared phone. The next person must find nothing of the one before:
 * no clips on their way, no half-written cards, no pages kept in memory. So
 * everything kept here is erased, and then the site loads from the start.
 */
import { ApiError } from './api';
import { eraseDrafts } from './drafts';
import { uploads } from './uploads';

async function forget(to: string) {
  eraseDrafts();
  await uploads.cancelAll();
  location.replace(to);
}

/**
 * Runs the work that ends the session. When the session had already ended, its
 * answer may have been lost, so this still counts as leaving. If it was
 * more than signing out here, the sign-in page asks to check.
 */
export async function leave(work: () => Promise<unknown>, more = false) {
  let unsure = false;
  try {
    await work();
  } catch (error) {
    if (!(error instanceof ApiError && error.code === 'signed_out')) throw error;
    unsure = more;
  }
  try {
    localStorage.setItem('left', String(Date.now())); // Tells the other tabs.
  } catch {
    // Storage may be off. The other tabs find out when they next ask the server.
  }
  await forget(unsure ? '/login?unsure=1' : '/login');
}

addEventListener('storage', (event) => {
  if (event.key === 'left') void forget('/login');
});
