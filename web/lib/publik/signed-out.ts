// "Sign out of publik" in one tab clears every open tab of this browser: the texts and the rewrites of the person go away,
// and no request of the person goes on (it costs credit, and its answer can bring the old sign-in cookie back).
//
// A mark in localStorage tells the other tabs: "<id>" when the button is pressed, "<id> done" when this browser has its
// new sign-in record. At the press, a tab forgets everything. At "done" each tab, also the one with the button, loads
// again and shows the signed-out page (a tab that loads earlier makes a second record, and then a sign-in with the first
// one does not count). Work that no store knows (a list of papers) ends with the page.
// "<id> failed": the sign-out did not reach the server, so the person is still signed in and each tab goes on.
// A tab looks at the mark when it changes, when the tab wakes up, before each request that costs credit or stores a text,
// and when the page loads. The sessionStorage of a tab holds the last mark that it followed. A sign-in writes no mark, so
// it clears nothing.

const KEY = "gpthero:signed-out";
/** Every text that a tab keeps in sessionStorage has a key that starts like this. */
const TEXTS = "litmus:";

const stores = new Set<() => void>();
let watching = false;
let seen: string | undefined;
/** The person of this page signs out: the page only waits to load again. */
let gone = false;
let loading = false;

/** The mark of the last sign-out in this browser ("": none). */
export const lastSignOut = () => localStorage.getItem(KEY)?.split(" ")[0] ?? "";

/** A store with texts of the person in memory: `forget` ends its requests and empties it. */
export function onSignOut(forget: () => void) {
  stores.add(forget);
}

function forgetAll() {
  for (const forget of stores) forget();
  for (const k of Object.keys(sessionStorage)) if (k.startsWith(TEXTS)) sessionStorage.removeItem(k);
}

/** Each page calls this before it shows anything (initPublik): a tab that was closed, or dropped by the browser, can come
 *  back with its old sessionStorage. */
export function watchSignOut() {
  if (watching || typeof window === "undefined") return;
  watching = true;
  try {
    seen = localStorage.getItem(KEY)?.split(" ")[0];
    if (seen && sessionStorage.getItem(KEY) !== seen) {
      forgetAll();
      sessionStorage.setItem(KEY, seen);
    }
  } catch {
    /* storage is blocked: nothing is kept */
  }
  for (const wake of ["storage", "focus", "pageshow", "visibilitychange", "resume"]) window.addEventListener(wake, lookForSignOut);
}

export function lookForSignOut() {
  if (!watching) return;
  try {
    const [id, done] = (localStorage.getItem(KEY) ?? "").split(" ");
    if (!id) return;
    if (id !== seen) {
      seen = id;
      gone = done !== "failed";
      // "Back" can show a page that the browser kept since before the sign-out in this same tab. What the tab stores now
      // is of the time after it.
      if (sessionStorage.getItem(KEY) !== id) {
        forgetAll();
        window.stop();
      }
      if (!done) setTimeout(() => seen === id && load(), 15_000); // the tab with the button can close before "done"
    }
    if (done === "failed") gone = false;
    else if (done) load();
  } catch {
    /* storage is blocked */
  }
}

/** Before a request that costs credit or stores a text: the next person must not pay for it or get it. */
export function stopIfSignedOut() {
  lookForSignOut();
  if (gone) throw new DOMException("The person of this page signed out.", "AbortError");
}

/** Not reload(): a browser can put the typed text back into the fields of a page that reloads. */
function load() {
  if (gone && !loading) window.location.replace(window.location.pathname + window.location.search);
  loading = gone;
}

/** The button was pressed in this tab. Call the answer when this browser has its new sign-in record, or with "failed". */
export function startSignOut(): (end: "done" | "failed") => void {
  const id = Date.now().toString(36);
  seen = id;
  gone = true;
  const tell = (mark: string) => {
    try {
      localStorage.setItem(KEY, mark);
    } catch {
      /* storage is blocked: the other tabs do not know it */
    }
  };
  try {
    forgetAll();
    sessionStorage.setItem(KEY, id);
  } catch {
    /* storage is blocked */
  }
  window.stop();
  tell(id);
  return (end) => {
    tell(`${id} ${end}`);
    if (end === "failed") gone = false;
    else load();
  };
}
