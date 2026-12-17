// Word-level diff for suggestion cards: removed words are struck through, new words are bold.

export interface DiffPart {
  text: string;
  op: "same" | "del" | "ins";
}

const TOK = /\s+|[A-Za-z0-9'’]+|[^\sA-Za-z0-9'’]/g;

export function wordDiff(a: string, b: string): DiffPart[] {
  const x = a.match(TOK) ?? [];
  const y = b.match(TOK) ?? [];
  const n = x.length;
  const m = y.length;
  // LCS table (texts are short: one sentence or less)
  const dp: number[][] = Array.from({ length: n + 1 }, () => new Array<number>(m + 1).fill(0));
  for (let i = n - 1; i >= 0; i--)
    for (let j = m - 1; j >= 0; j--) dp[i][j] = x[i] === y[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
  const out: DiffPart[] = [];
  const push = (text: string, op: DiffPart["op"]) => {
    const last = out[out.length - 1];
    if (last && last.op === op) last.text += text;
    else out.push({ text, op });
  };
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (x[i] === y[j]) {
      push(x[i], "same");
      i++;
      j++;
    } else if (dp[i + 1][j] >= dp[i][j + 1]) push(x[i++], "del");
    else push(y[j++], "ins");
  }
  while (i < n) push(x[i++], "del");
  while (j < m) push(y[j++], "ins");
  return out;
}

/** Short context around a range of a longer text (for cards). */
export function contextAround(text: string, start: number, end: number, words = 5): { before: string; after: string } {
  const before = text.slice(Math.max(0, start - 120), start);
  const after = text.slice(end, end + 120);
  const bw = before.split(/(\s+)/);
  const aw = after.split(/(\s+)/);
  const b = bw.slice(Math.max(0, bw.length - words * 2)).join("");
  const a = aw.slice(0, words * 2).join("");
  const nl = (s: string) => s.replace(/\n+/g, " ");
  return { before: (bw.length > words * 2 ? "…" : "") + nl(b), after: nl(a) + (aw.length > words * 2 ? "…" : "") };
}
