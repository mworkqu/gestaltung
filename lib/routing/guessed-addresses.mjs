// Addresses people type because other sites use them. Each one answered 404 in
// the access log (2026-12-02/03: /en/register, /en/login, /en/auth/login,
// /en/password/reset, /en/signup, /en/contact-us…). next.config.mjs turns every
// pair into a permanent redirect under both locales: /en/login -> /en/sign-in.
// Only obvious matches belong here; a guess with no page of ours (careers,
// jobs) stays a 404 rather than landing somewhere misleading.

/** @type {ReadonlyArray<readonly [from: string, to: string]>} */
export const GUESSED_ADDRESSES = [
  ["login", "sign-in"],
  ["log-in", "sign-in"],
  ["signin", "sign-in"],
  ["auth/login", "sign-in"],
  ["account/login", "sign-in"],
  ["register", "sign-up"],
  ["signup", "sign-up"],
  ["sign_up", "sign-up"],
  ["registration", "sign-up"],
  ["create-account", "sign-up"],
  ["auth/register", "sign-up"],
  ["auth/signup", "sign-up"],
  ["account/register", "sign-up"],
  ["password/reset", "forgot-password"],
  ["password/forgot", "forgot-password"],
  ["contact-us", "contact"],
];

/** The redirects for next.config.mjs, both locales, permanent (308). */
export function guessedAddressRedirects() {
  return GUESSED_ADDRESSES.map(([from, to]) => ({
    source: `/:locale(en|ar)/${from}`,
    destination: `/:locale/${to}`,
    permanent: true,
  }));
}
