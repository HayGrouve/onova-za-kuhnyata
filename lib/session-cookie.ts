/**
 * Whether the browser says someone is signed in, even with a token that has
 * run out (a phone waking up). Not proof of who it is: only a reason not to
 * tell them a recipe doesn't exist before the browser has signed in again.
 *
 * Clerk keeps the token in `__session` and the time of the last sign-in in
 * `__client_uat`, "0" when signed out; both also come with a suffix.
 */
export function hasSessionCookie(cookies: { name: string; value: string }[]): boolean {
  return cookies.some(
    ({ name, value }) =>
      (/^__session(_|$)/.test(name) && value !== "") ||
      (/^__client_uat(_|$)/.test(name) && value !== "" && value !== "0")
  );
}
