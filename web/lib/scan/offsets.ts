// The engine returns Python string offsets (Unicode code points). JavaScript
// strings index UTF-16 code units. Characters outside the Basic Multilingual
// Plane (emoji and others) take 2 units, so the indexes differ after them.

/** Returns a function that maps a code point offset to a UTF-16 index. */
export function codePointToUtf16(text: string): (cp: number) => number {
  // Fast path: no surrogate pairs in the text.
  if (!/[\uD800-\uDBFF]/.test(text)) return (cp) => cp;
  const map: number[] = [];
  let unit = 0;
  for (const ch of text) {
    map.push(unit);
    unit += ch.length;
  }
  map.push(unit);
  return (cp) => (cp <= 0 ? 0 : cp >= map.length ? text.length : map[cp]);
}

export interface Range {
  start: number;
  end: number;
}

/** Convert a list of engine ranges to UTF-16 ranges for the given text. */
export function toUtf16Ranges<T extends Range>(text: string, ranges: T[]): T[] {
  const f = codePointToUtf16(text);
  return ranges.map((r) => ({ ...r, start: f(r.start), end: f(r.end) }));
}
