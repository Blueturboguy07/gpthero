// Word diff between two versions of a text: the ranges of `after` that are new or changed.
// Offsets are Unicode code points (like the engine offsets that the document pane reads).

const MAX_CELLS = 4_000_000;

function tokens(s: string): string[] {
  return s.split(/(\s+)/).filter((t) => t.length > 0);
}

/** Ranges [start, end) in `after` (code points) that are not in `before`. Whitespace-only tokens never count. */
export function changedRanges(before: string, after: string): [number, number][] {
  if (before === after) return [];
  const a = tokens(before);
  const b = tokens(after);
  let pre = 0;
  while (pre < a.length && pre < b.length && a[pre] === b[pre]) pre++;
  let suf = 0;
  while (suf < a.length - pre && suf < b.length - pre && a[a.length - 1 - suf] === b[b.length - 1 - suf]) suf++;
  const am = a.slice(pre, a.length - suf);
  const bm = b.slice(pre, b.length - suf);

  // keep[j] = token j of the middle of `after` is also in `before` (longest common subsequence).
  const keep = new Array<boolean>(bm.length).fill(false);
  if (am.length && bm.length && am.length * bm.length <= MAX_CELLS) {
    const n = am.length;
    const m = bm.length;
    const dp = new Uint32Array((n + 1) * (m + 1));
    for (let i = n - 1; i >= 0; i--) {
      for (let j = m - 1; j >= 0; j--) {
        dp[i * (m + 1) + j] = am[i] === bm[j] ? dp[(i + 1) * (m + 1) + j + 1] + 1 : Math.max(dp[(i + 1) * (m + 1) + j], dp[i * (m + 1) + j + 1]);
      }
    }
    let i = 0;
    let j = 0;
    while (i < n && j < m) {
      if (am[i] === bm[j]) {
        keep[j] = true;
        i++;
        j++;
      } else if (dp[(i + 1) * (m + 1) + j] >= dp[i * (m + 1) + j + 1]) i++;
      else j++;
    }
  }

  const out: [number, number][] = [];
  let pos = 0;
  for (let k = 0; k < pre; k++) pos += Array.from(b[k]).length;
  // Neighbour changed words (only whitespace between them) join into one range.
  let joinable = false;
  for (let j = 0; j < bm.length; j++) {
    const len = Array.from(bm[j]).length;
    const word = /\S/.test(bm[j]);
    if (word && !keep[j]) {
      const last = out[out.length - 1];
      if (joinable && last) last[1] = pos + len;
      else out.push([pos, pos + len]);
      joinable = true;
    } else if (word) joinable = false;
    pos += len;
  }
  return out;
}

/** Number of changed words in `after`. */
export function changedWordCount(ranges: [number, number][], after: string): number {
  const cps = Array.from(after);
  let n = 0;
  for (const [s, e] of ranges) n += cps.slice(s, e).join("").split(/\s+/).filter(Boolean).length;
  return n;
}
