// Word diff between two versions of a text: the ranges of `after` that are new or changed.
// Offsets are Unicode code points (like the engine offsets that the document pane reads).

const MAX_CELLS = 4_000_000;

function tokens(s: string): string[] {
  return s.split(/(\s+)/).filter((t) => t.length > 0);
}

/** Longest common subsequence of a and b: sets keep[at + j] for each token b[j] that is in it. */
function keepCommon(a: string[], b: string[], keep: boolean[], at: number) {
  const n = a.length;
  const m = b.length;
  const dp = new Uint32Array((n + 1) * (m + 1));
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      dp[i * (m + 1) + j] = a[i] === b[j] ? dp[(i + 1) * (m + 1) + j + 1] + 1 : Math.max(dp[(i + 1) * (m + 1) + j], dp[i * (m + 1) + j + 1]);
    }
  }
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (a[i] === b[j]) {
      keep[at + j] = true;
      i++;
      j++;
    } else if (dp[(i + 1) * (m + 1) + j] >= dp[i * (m + 1) + j + 1]) i++;
    else j++;
  }
}

/**
 * For a middle too large for one table: words that are once in a and once in b, in the same order, cut both into
 * small pieces, and each piece gets its own table.
 */
function keepByAnchors(a: string[], b: string[], keep: boolean[], at: number) {
  if (!a.length || !b.length) return;
  if (a.length * b.length <= MAX_CELLS) return keepCommon(a, b, keep, at);
  const once = (xs: string[]) => {
    const seen = new Map<string, number>();
    xs.forEach((x, i) => {
      if (/\S/.test(x)) seen.set(x, seen.has(x) ? -1 : i);
    });
    return seen;
  };
  const inA = once(a);
  const pairs: [number, number][] = [];
  once(b).forEach((j, word) => {
    const i = inA.get(word);
    if (j >= 0 && i !== undefined && i >= 0) pairs.push([i, j]);
  });
  pairs.sort((x, y) => x[1] - y[1]);
  // Longest run of pairs that rises in a (patience sorting).
  const tails: number[] = [];
  const back: number[] = [];
  pairs.forEach(([i], k) => {
    let lo = 0;
    let hi = tails.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (pairs[tails[mid]][0] < i) lo = mid + 1;
      else hi = mid;
    }
    back[k] = lo ? tails[lo - 1] : -1;
    tails[lo] = k;
  });
  const anchors: [number, number][] = [];
  for (let k = tails.length ? tails[tails.length - 1] : -1; k >= 0; k = back[k]) anchors.push(pairs[k]);
  if (!anchors.length) return;
  anchors.reverse();
  let i0 = 0;
  let j0 = 0;
  for (const [i, j] of anchors) {
    keep[at + j] = true;
    keepByAnchors(a.slice(i0, i), b.slice(j0, j), keep, at + j0);
    i0 = i + 1;
    j0 = j + 1;
  }
  keepByAnchors(a.slice(i0), b.slice(j0), keep, at + j0);
}

/**
 * Ranges [start, end) in `after` (code points) that are not in `before`. Whitespace-only tokens never count.
 * `long` (a text that runs in parts): a large change is compared piece by piece, not marked as one block.
 */
export function changedRanges(before: string, after: string, long = false): [number, number][] {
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
  if (am.length && bm.length && am.length * bm.length <= MAX_CELLS) keepCommon(am, bm, keep, 0);
  else if (long) keepByAnchors(am, bm, keep, 0);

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
