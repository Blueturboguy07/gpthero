// Hosted mode flag, for server code only (route handlers, server components).
// The hosted version runs on Vercel and signs every person in with publik. It is on when the server has a publik
// app token (PUBLIK_APP_TOKEN). The local version (no token) runs on the person's own computer with no account.
// Client components get the flag from the root layout (a boolean prop of PublikProvider), never the token.

/** True when the server runs the hosted version (PUBLIK_APP_TOKEN is set). */
export function isHosted(): boolean {
  return Boolean(process.env.PUBLIK_APP_TOKEN?.trim());
}
