/**
 * For what is done the moment it's tapped, with nothing to wait for: tells a
 * double tap from a second wish. Returns whether this tap counts.
 */
export function createRepeatGuard(ms = 1000) {
  let last = -Infinity;
  return () => {
    const now = Date.now();
    if (now - last < ms) return false;
    last = now;
    return true;
  };
}
