/**
 * After a no, or no answer in time, the waiting account is erased and the server
 * knows nothing of it any more. Only "a request was waiting" is kept here, never a
 * name or a phone, so that the player isn't sent to the sign-in page without a word.
 */
const key = 'waiting';

export function noteWaiting(waiting: boolean) {
  try {
    if (waiting) localStorage.setItem(key, '1');
    else localStorage.removeItem(key);
  } catch {
    // Storage may be off. The sentence is then missing, nothing else.
  }
}

export function wasWaiting() {
  try {
    return localStorage.getItem(key) === '1';
  } catch {
    return false;
  }
}
