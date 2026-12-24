// A long text runs through the humanizer in parts (lib/scan/humanizer-run.ts). Pure functions, no React.

/** The engine's limit for one humanizer request (engine/features/humanizer/router.py MAX_WORDS). The scan takes more. */
export const HUMANIZER_MAX_WORDS = 3000;
/** Size of a part. A rewrite can grow, and the grown part must still fit one request. */
export const PART_TARGET_WORDS = 2600;
/** The scan limit and the scan minimum (engine/litmus_engine/config.py). A part is one request, so it needs both. */
const MAX_CHARS = 60_000;
const MIN_CHARS = 250;
const MIN_WORDS = 40;

/** One part of a text: `body` goes to the engine, `lead` and `trail` are the white space around it. */
export interface TextPart {
  lead: string;
  body: string;
  trail: string;
}

/** Counts like the engine does: runs of characters between white space. */
export function humanizerWords(text: string): number {
  return text.trim() ? text.trim().split(/\s+/).length : 0;
}

/** The text of the parts, with `bodies` in place of the original bodies. */
export function joinParts(parts: TextPart[], bodies?: string[]): string {
  return parts.map((p, i) => p.lead + (bodies?.[i] ?? p.body) + p.trail).join("");
}

const SENTENCE_END = /[.!?…。！？]["'”’»)\]]*$/;
/** A dot that does not end a sentence: an initial or a common short form. */
const SHORT_FORM = /(?:^|[\s("'“‘])(?:[A-Z]|Dr|Mr|Mrs|Ms|Prof|St|Fig|vs|cf|al|etc|e\.g|i\.e)\.$/;

/** One sentence with the white space after it. `para`: a paragraph ends here. */
interface Unit {
  text: string;
  words: number;
  para: boolean;
}

/** Sentences and paragraphs of the text; joined they give the text. */
function units(text: string): Unit[] {
  const out: Unit[] = [];
  let from = 0;
  const push = (to: number, para: boolean) => {
    const t = text.slice(from, to);
    out.push({ text: t, words: humanizerWords(t), para });
    from = to;
  };
  for (const m of text.matchAll(/\s+/g)) {
    const at = m.index;
    const end = at + m[0].length;
    if (at === 0 || end === text.length) continue;
    const before = text.slice(Math.max(0, at - 12), at);
    const sentence = SENTENCE_END.test(before) && !SHORT_FORM.test(before);
    const breaks = m[0].split("\n").length - 1;
    // A blank line ends a paragraph. A single line break ends one only after a sentence (not in wrapped lines).
    if (breaks >= 2 || (breaks === 1 && sentence)) push(end, true);
    else if (sentence) push(end, false);
  }
  if (from < text.length) push(text.length, true);
  return out;
}

const wordsOf = (us: Unit[]) => us.reduce((n, u) => n + u.words, 0);

/** Under the scan minimum: the engine refuses a request for it. */
function tooSmall(us: Unit[]): boolean {
  return wordsOf(us) < MIN_WORDS || us.map((u) => u.text).join("").trim().length < MIN_CHARS;
}

/** Sentences grouped to at most PART_TARGET_WORDS; null when one sentence is over the engine limit. */
function group(all: Unit[]): Unit[][] | null {
  const groups: Unit[][] = [];
  for (let i = 0; i < all.length; ) {
    let j = i;
    let n = 0;
    let para = 0; // end of the last paragraph that keeps the part at least half full
    while (j < all.length && n + all[j].words <= PART_TARGET_WORDS) {
      n += all[j].words;
      if (all[j].para && n >= PART_TARGET_WORDS / 2) para = j + 1;
      j++;
    }
    if (j === i) {
      // One sentence over the part size: its own part when one request can still take it.
      if (all[i].words > HUMANIZER_MAX_WORDS) return null;
      j = i + 1;
    } else if (j < all.length && para) j = para;
    groups.push(all.slice(i, j));
    i = j;
  }
  return groups;
}

/** A part under the scan minimum joins the part before it (the first one: the part after it). */
function mergeSmall(groups: Unit[][]): Unit[][] | null {
  for (let k = groups.length - 1; k >= 0 && groups.length > 1; k--) {
    if (!tooSmall(groups[k])) continue;
    const a = k > 0 ? k - 1 : 0;
    const merged = [...groups[a], ...groups[a + 1]];
    if (wordsOf(merged) <= HUMANIZER_MAX_WORDS) {
      groups.splice(a, 2, merged);
      continue;
    }
    // Too big as one: move sentences from the neighbor until the small part is large enough.
    const small = groups[k];
    const other = groups[k > 0 ? k - 1 : 1];
    while (tooSmall(small) && other.length > 1) {
      if (k > 0) small.unshift(other.pop()!);
      else small.push(other.shift()!);
    }
    if (tooSmall(small) || tooSmall(other) || wordsOf(small) > HUMANIZER_MAX_WORDS) return null;
  }
  return groups;
}

/**
 * The parts of a text. A text that fits one request is one part, unchanged. A longer text is cut at paragraph ends,
 * else at sentence ends; joinParts gives the text again. null: there is no place to cut it.
 */
export function splitForHumanizer(text: string): TextPart[] | null {
  if (humanizerWords(text) <= HUMANIZER_MAX_WORDS) return [{ lead: "", body: text, trail: "" }];
  const grouped = group(units(text));
  const groups = grouped && mergeSmall(grouped);
  if (!groups) return null;
  return groups.map((g) => {
    const raw = g.map((u) => u.text).join("");
    const lead = /^\s*/.exec(raw)![0];
    const body = raw.slice(lead.length).trimEnd();
    return { lead, body, trail: raw.slice(lead.length + body.length) };
  });
}

/** How many parts the run of this text has; null when the humanizer cannot take the text. */
export function humanizerParts(text: string): number | null {
  if (humanizerWords(text) <= HUMANIZER_MAX_WORDS) return 1;
  if (text.trim().length > MAX_CHARS) return null;
  return splitForHumanizer(text)?.length ?? null;
}
