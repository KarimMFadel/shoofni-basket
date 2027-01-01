/**
 * After a no, no answer in time, or a guardian who withdraws, the player's account is
 * erased and the server knows nothing of it any more. Only "a player was signed in" is
 * kept here, never a name or a phone, so that they aren't left without a word.
 */
const key = 'waiting',
  phone = "player's phone";

export function noteWaiting(waiting: boolean) {
  try {
    if (waiting) {
      localStorage.setItem(key, '1');
      localStorage.setItem(phone, '1'); // This one stays after they sign out.
    } else localStorage.removeItem(key);
  } catch {
    // Storage may be off. The sentence is then missing, nothing else.
  }
}

const has = (what: string) => {
  try {
    return localStorage.getItem(what) === '1';
  } catch {
    return false;
  }
};
export const wasWaiting = () => has(key);
const young = 'guardian needed',
  youngLasts = 90 * 86_400_000;
/** Somebody here gave a date of birth that needs a guardian. Only the day they did is kept, not the date they gave. */
export function noteYoung() {
  try {
    localStorage.setItem(young, String(Date.now()));
  } catch {
    // See noteWaiting().
  }
}
/** An older date after that, in the same browser, is for the reviewer to look at. */
export function wasYoung() {
  try {
    return Date.now() - Number(localStorage.getItem(young)) < youngLasts;
  } catch {
    return false;
  }
}
/** A player has been signed in on this browser, so a guardian had better not be. If it is the same player, the server signs no guardian in. */
export const playersPhone = () => has(phone);
