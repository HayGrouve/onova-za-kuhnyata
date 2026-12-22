import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { createSessionToken, FIRST_TOKEN_MS } from "./session-token";

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

const jwt = (sid: string, n: number) => `h.${btoa(JSON.stringify({ sid, n }))}.s`;
const refusal = (status: number) => Object.assign(new Error("Clerk said no"), { status });

/** A browser with Clerk in it, signed in as Ana. */
function browser() {
  const listeners = { session: new Set<() => void>(), wake: new Set<() => void>() };
  const on = (set: Set<() => void>) => (listener: () => void) => {
    set.add(listener);
    return () => void set.delete(listener);
  };
  const clerk = {
    current: "ana" as string | null | undefined,
    isOnline: true,
    /** What Clerk's server answers with, instead of a token */
    fails: null as Error | null,
    delay: 0,
    calls: 0,
  };
  const late = vi.fn();
  const open = (sessionId: string) =>
    createSessionToken({
      sessionId,
      session: {
        currentId: () => clerk.current,
        // Like clerk-js 5: tells a new listener at once how things are
        onChange: (listener) => {
          const stop = on(listeners.session)(listener);
          listener();
          return stop;
        },
        // Like clerk-js 5: whoever is signed in now, and null without a network
        getToken: async () => {
          const [who, n] = [clerk.current, ++clerk.calls];
          if (clerk.delay) await new Promise((done) => setTimeout(done, clerk.delay));
          if (!who || !clerk.isOnline) return null;
          if (clerk.fails) throw clerk.fails;
          return jwt(who, n);
        },
      },
      network: { isOnline: () => clerk.isOnline, onWake: on(listeners.wake) },
      onLateToken: late,
    });
  /** Asks, and keeps what was answered; "waiting" until then. */
  const ask = (token: ReturnType<typeof open>, forceRefreshToken = true) => {
    const answer = { is: "waiting" as string | null };
    void token.fetch({ forceRefreshToken }).then((value) => (answer.is = value));
    return answer;
  };
  const goOnline = (isOnline: boolean) => {
    clerk.isOnline = isOnline;
    if (isOnline) listeners.wake.forEach((listener) => listener());
  };
  const signIn = (id: string | null) => {
    clerk.current = id;
    listeners.session.forEach((listener) => listener());
  };
  const listening = () => listeners.session.size + listeners.wake.size;
  return { clerk, open, ask, goOnline, signIn, late, listening };
}
const pass = (ms = 0) => vi.advanceTimersByTimeAsync(ms);

/** Signed in and connected, then the network goes. */
async function signedInThenOffline() {
  const phone = browser();
  const ana = phone.open("ana");
  phone.ask(ana, false);
  await pass();
  phone.goOnline(false);
  return { ...phone, ana };
}

test("a session that is already over answers null and leaves nothing behind", async () => {
  const { open, ask, signIn, listening, clerk } = browser();
  const ana = open("ana");
  signIn(null);
  const answer = ask(ana);
  await pass();
  expect(answer.is).toBe(null);
  expect(listening()).toBe(0);
  expect(clerk.calls).toBe(0);
});

test("an outage longer than the token's life is waited out, and ends at once with the network", async () => {
  const { ana, ask, goOnline, late, listening } = await signedInThenOffline();
  const answer = ask(ana);
  await pass(10 * 60_000);
  expect(answer.is).toBe("waiting");
  goOnline(true);
  await pass();
  expect(answer.is).toContain("h.");
  expect(late).not.toHaveBeenCalled();
  expect(listening()).toBe(0);
});

test("a network that comes back without telling is found by trying", async () => {
  const { ana, ask, clerk } = await signedInThenOffline();
  const answer = ask(ana);
  await pass(5 * 60_000);
  clerk.isOnline = true;
  await pass(30_000);
  expect(answer.is).toContain("h.");
});

test("a flapping network neither signs out nor floods Clerk", async () => {
  const { ana, ask, goOnline, clerk } = await signedInThenOffline();
  clerk.delay = 3_000; // never enough time to answer
  const before = clerk.calls;
  const answer = ask(ana);
  for (let i = 0; i < 40; i++) {
    goOnline(true);
    await pass(500);
    goOnline(false);
    await pass(500);
  }
  expect(answer.is).toBe("waiting");
  expect(clerk.calls - before).toBeLessThan(45);
  goOnline(true);
  await pass(10_000);
  expect(answer.is).toContain("h.");
});

test("Clerk's server being down for a while signs nobody out", async () => {
  const { ana, ask, goOnline, clerk } = await signedInThenOffline();
  goOnline(true);
  for (const error of [new TypeError("Failed to fetch"), refusal(503), refusal(429)]) {
    clerk.fails = error;
    const answer = ask(ana);
    await pass(3 * 60_000);
    expect(answer.is).toBe("waiting");
    clerk.fails = null;
    await pass(30_000);
    expect(answer.is).toContain("h.");
  }
});

test("signing out without a connection is told at once", async () => {
  const { ana, ask, signIn, goOnline, listening } = await signedInThenOffline();
  const answer = ask(ana);
  await pass(60_000);
  signIn(null);
  await pass();
  expect(answer.is).toBeNull();
  expect(listening()).toBe(0);
  // Nor does the network bring it back
  goOnline(true);
  const again = ask(ana);
  await pass(60_000);
  expect(again.is).toBeNull();
});

test("a session that expired during the outage ends with it", async () => {
  const { ana, ask, goOnline, clerk, signIn, late, listening } = await signedInThenOffline();
  const answer = ask(ana);
  await pass(90_000);
  clerk.fails = refusal(401);
  goOnline(true);
  await pass();
  expect(answer.is).toBeNull();
  signIn(null); // what Clerk does next
  await pass(5 * 60_000);
  expect(late).not.toHaveBeenCalled();
  expect(listening()).toBe(0);
});

test("after a refusal that didn't end the session Convex is asked to try again", async () => {
  const { ana, ask, goOnline, clerk, late } = await signedInThenOffline();
  clerk.fails = refusal(404);
  goOnline(true);
  const answer = ask(ana);
  await pass();
  expect(answer.is).toBeNull();
  clerk.fails = null;
  await pass(30_000);
  expect(late).toHaveBeenCalledTimes(1);
});

test("another account never gets the last one's token, nor the other way round", async () => {
  const { ana, open, ask, goOnline, clerk, signIn } = await signedInThenOffline();
  clerk.delay = 1_000;
  goOnline(true);
  const forAna = ask(ana);
  await pass(500);
  // Ana's token is on its way when Boris signs in
  signIn("boris");
  await pass();
  expect(forAna.is).toBeNull();
  const forBoris = ask(open("boris"), false);
  const again = ask(ana);
  await pass(5_000);
  expect(forBoris.is).toBe(jwt("boris", clerk.calls));
  expect(forAna.is).toBeNull();
  expect(again.is).toBeNull();
});

test("a token that names another session isn't passed on", async () => {
  const token = createSessionToken({
    sessionId: "ana",
    session: { currentId: () => "ana", onChange: () => () => {}, getToken: async () => jwt("boris", 1) },
    network: { isOnline: () => true, onWake: () => () => {} },
    onLateToken: () => {},
  });
  const answer = token.fetch({ forceRefreshToken: false });
  await pass(FIRST_TOKEN_MS);
  expect(await answer).toBeNull();
});

test("without a first token public pages still open, and it is used when it comes", async () => {
  const { open, ask, clerk, late } = browser();
  const ana = open("ana");
  clerk.fails = refusal(503);
  const answer = ask(ana, false);
  await pass(FIRST_TOKEN_MS - 1);
  expect(answer.is).toBe("waiting");
  await pass(1);
  expect(answer.is).toBeNull();
  clerk.fails = null;
  await pass(30_000);
  expect(late).toHaveBeenCalledTimes(1);
});

test("Clerk still loading is no sign-out", async () => {
  const { open, ask, clerk } = browser();
  clerk.current = undefined;
  const answer = ask(open("ana"), false);
  await pass(1_500);
  expect(answer.is).toBe("waiting");
  clerk.current = "ana";
  await pass(5_000);
  expect(answer.is).toContain("h.");
});
