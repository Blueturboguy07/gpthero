// Map between a ProseMirror document and the plain text that the writing-studio features use.
// Plain text: textblocks joined by "\n\n"; a hard break is "\n"; other inline leaf nodes are U+FFFC.
// Inside one textblock a text offset and a document position move together one to one, because
// ProseMirror counts text in UTF-16 code units like JavaScript strings.

import type { Node as PMNode } from "@tiptap/pm/model";

export interface TextSegment {
  /** offset of the block's first character in the plain text */
  text: number;
  /** document position of the block's first character */
  pos: number;
  /** number of characters in the block */
  len: number;
}

export interface TextMap {
  text: string;
  segs: TextSegment[];
}

export const BLOCK_SEP = "\n\n";

export function docToText(doc: PMNode): TextMap {
  const parts: string[] = [];
  const segs: TextSegment[] = [];
  let t = 0;
  doc.descendants((node, pos) => {
    if (!node.isTextblock) return true;
    if (segs.length) {
      parts.push(BLOCK_SEP);
      t += BLOCK_SEP.length;
    }
    let s = "";
    node.forEach((child) => {
      if (child.isText) s += child.text ?? "";
      else if (child.type.name === "hardBreak") s += "\n";
      else s += "￼".repeat(child.nodeSize);
    });
    segs.push({ text: t, pos: pos + 1, len: s.length });
    parts.push(s);
    t += s.length;
    return false;
  });
  return { text: parts.join(""), segs };
}

/** Plain-text offset -> document position. Offsets inside a block separator snap to the next block. */
export function textToPos(map: TextMap, offset: number, bias: "start" | "end" = "start"): number {
  const segs = map.segs;
  if (!segs.length) return 1;
  for (let i = 0; i < segs.length; i++) {
    const s = segs[i];
    if (offset < s.text) {
      // in the separator before block i
      return bias === "end" && i > 0 ? segs[i - 1].pos + segs[i - 1].len : s.pos;
    }
    if (offset <= s.text + s.len) return s.pos + (offset - s.text);
  }
  const last = segs[segs.length - 1];
  return last.pos + last.len;
}

/** Document position -> plain-text offset. */
export function posToText(map: TextMap, pos: number): number {
  const segs = map.segs;
  for (let i = 0; i < segs.length; i++) {
    const s = segs[i];
    if (pos < s.pos) return s.text;
    if (pos <= s.pos + s.len) return s.text + (pos - s.pos);
  }
  return map.text.length;
}

/** Plain text -> Tiptap JSON content (paragraphs on blank lines, hard breaks on single newlines). */
export function textToDocJSON(text: string) {
  const norm = text.replace(/\r\n?/g, "\n");
  const paras = norm.split(/\n[ \t]*\n+/);
  return {
    type: "doc",
    content: paras.map((p) => {
      const lines = p.split("\n");
      const content: { type: string; text?: string }[] = [];
      lines.forEach((line, i) => {
        if (i > 0) content.push({ type: "hardBreak" });
        if (line) content.push({ type: "text", text: line });
      });
      return content.length ? { type: "paragraph", content } : { type: "paragraph" };
    }),
  };
}

/** Normalize text the same way the editor will (so offsets match before the editor mounts). */
export function normalizeText(text: string): string {
  return text
    .replace(/\r\n?/g, "\n")
    .split(/\n[ \t]*\n+/)
    .join(BLOCK_SEP);
}
