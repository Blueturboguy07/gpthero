"use client";

import { useEffect, useMemo, useRef } from "react";
import { EditorContent, useEditor, type Editor } from "@tiptap/react";
import { Extension } from "@tiptap/core";
import StarterKit from "@tiptap/starter-kit";
import { Plugin, PluginKey, TextSelection } from "@tiptap/pm/state";
import { Decoration, DecorationSet } from "@tiptap/pm/view";
import { cn } from "@/lib/cn";
import { docToText, posToText, textToDocJSON, textToPos, type TextMap } from "@/lib/writing-studio/text-map";
import {
  clearLayerMeta,
  findItem,
  highlightPlugin,
  setActiveMeta,
  setLayerMeta,
  type HighlightCallbacks,
  type LayerItem,
} from "./highlight-plugin";

/** A highlight in plain-text offsets (UTF-16, as JavaScript strings). */
export interface HighlightItem {
  id: string;
  start: number;
  end: number;
  className?: string;
  style?: string;
  title?: string;
}

/** One change of the document, in plain-text offsets (for the Writing Replay recorder). */
export interface EditorChange {
  /** epoch ms */
  at: number;
  /** offset in the text before the change */
  pos: number;
  /** removed text */
  del: string;
  /** inserted text */
  ins: string;
  /** how the change happened */
  via: "type" | "paste" | "drop" | "cut" | "undo" | "redo" | "suggestion" | "load" | "other";
}

export interface StudioEditorApi {
  editor: Editor;
  getText(): string;
  getMap(): TextMap;
  /** Replace the whole document (not recorded as typing). */
  setText(text: string, opts?: { record?: boolean; via?: EditorChange["via"] }): void;
  setLayer(layer: string, items: HighlightItem[], opts?: { passive?: boolean }): void;
  clearLayer(layer: string): void;
  setActive(layer: string | null, id?: string | null): void;
  /** Current text range of a layer item, or null when it was dropped. */
  getRange(layer: string, id: string): { start: number; end: number; text: string } | null;
  /** Replace the range of a layer item. Returns false when the item is gone (stale). */
  replaceItem(layer: string, id: string, replacement: string): boolean;
  replaceText(start: number, end: number, replacement: string): void;
  /** Select a text range and scroll it into view. */
  focusRange(start: number, end: number, opts?: { select?: boolean }): void;
}

const placeholderKey = new PluginKey("litmusPlaceholder");

/** Layers that stay visible whatever tab is open. */
const ALWAYS_VISIBLE = new Set(["focus"]);
/** Layers that the studio uses; each is hidden unless it is the shown layer. */
export const LAYERS = ["grammar", "vocab", "review", "ai", "paste"] as const;

function placeholderPlugin(text: string) {
  return new Plugin({
    key: placeholderKey,
    props: {
      decorations(state) {
        const doc = state.doc;
        if (doc.childCount !== 1 || !doc.firstChild?.isTextblock || doc.firstChild.content.size) return null;
        return DecorationSet.create(doc, [
          Decoration.node(0, doc.firstChild.nodeSize, { class: "ws-empty", "data-placeholder": text }),
        ]);
      },
    },
  });
}

/**
 * The shared document editor of the writing studio (Tiptap / ProseMirror, MIT).
 * Highlights come in named layers; every document change is reported for the replay recorder.
 */
export function StudioEditor({
  initialText,
  editable = true,
  placeholder = "Type here, or paste your text",
  onReady,
  onTextChange,
  onChange,
  onMarkClick,
  onMarksDropped,
  onSelectionChange,
  showLayer = null,
  className,
  contentClassName,
}: {
  initialText: string;
  editable?: boolean;
  placeholder?: string;
  onReady?: (api: StudioEditorApi) => void;
  onTextChange?: (text: string) => void;
  onChange?: (change: EditorChange) => void;
  onMarkClick?: (layer: string, id: string) => void;
  onMarksDropped?: (layer: string, ids: string[]) => void;
  onSelectionChange?: (sel: { start: number; end: number; text: string } | null) => void;
  /** the highlight layer that is visible and clickable (others are hidden); null = all visible */
  showLayer?: string | null;
  className?: string;
  contentClassName?: string;
}) {
  const cbs = useRef<HighlightCallbacks>({});
  const handlers = useRef({ onTextChange, onChange, onSelectionChange, onReady });
  useEffect(() => {
    cbs.current = {
      onClick: onMarkClick,
      onDropped: onMarksDropped,
      visible: (layer) => showLayer === null || layer === showLayer || ALWAYS_VISIBLE.has(layer),
    };
    handlers.current = { onTextChange, onChange, onSelectionChange, onReady };
  });

  const lastText = useRef<TextMap | null>(null);
  const viaRef = useRef<EditorChange["via"] | null>(null);

  const extensions = useMemo(
    () => [
      StarterKit.configure({
        heading: { levels: [1, 2, 3] },
        codeBlock: false,
        code: false,
        horizontalRule: false,
        link: { openOnClick: false, autolink: true },
      }),
      // The plugin keeps the ref object and reads .current only in event handlers, never during render.
      // eslint-disable-next-line react-hooks/refs
      Extension.create({
        name: "litmusStudio",
        addProseMirrorPlugins() {
          return [highlightPlugin(cbs), placeholderPlugin(placeholder)];
        },
      }),
    ],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );

  const editor = useEditor({
    extensions,
    content: textToDocJSON(initialText),
    editable,
    immediatelyRender: false,
    editorProps: {
      attributes: {
        class: cn("ws-prose outline-none", contentClassName),
        spellcheck: "false",
        "aria-label": "Document",
      },
      handlePaste: () => {
        viaRef.current = "paste";
        return false;
      },
      handleDrop: () => {
        viaRef.current = "drop";
        return false;
      },
      handleDOMEvents: {
        cut: () => {
          viaRef.current = "cut";
          return false;
        },
      },
      // Paste plain text only: formatting from other apps would break the plain-text features.
      transformPastedHTML: (html) => html.replace(/<(?!\/?(p|br|div)\b)[^>]*>/gi, ""),
    },
    onCreate: ({ editor: ed }) => {
      lastText.current = docToText(ed.state.doc);
    },
    onTransaction: ({ editor: ed, transaction: tr }) => {
      if (!tr.docChanged) return;
      const prev = lastText.current ?? docToText(tr.before);
      const next = docToText(ed.state.doc);
      lastText.current = next;
      handlers.current.onTextChange?.(next.text);
      const a = prev.text;
      const b = next.text;
      if (a === b) return;
      let p = 0;
      const max = Math.min(a.length, b.length);
      while (p < max && a.charCodeAt(p) === b.charCodeAt(p)) p++;
      let s = 0;
      while (s < max - p && a.charCodeAt(a.length - 1 - s) === b.charCodeAt(b.length - 1 - s)) s++;
      const uiEvent = tr.getMeta("uiEvent") as string | undefined;
      const hist = tr.getMeta("history$") as { redo?: boolean } | undefined;
      const custom = tr.getMeta("litmus:via") as EditorChange["via"] | undefined;
      let via: EditorChange["via"] = custom ?? "type";
      if (!custom) {
        if (uiEvent === "paste" || viaRef.current === "paste") via = "paste";
        else if (uiEvent === "drop" || viaRef.current === "drop") via = "drop";
        else if (uiEvent === "cut" || viaRef.current === "cut") via = "cut";
        else if (hist) via = hist.redo ? "redo" : "undo";
      }
      viaRef.current = null;
      if (tr.getMeta("litmus:norecord")) return;
      handlers.current.onChange?.({ at: Date.now(), pos: p, del: a.slice(p, a.length - s), ins: b.slice(p, b.length - s), via });
    },
    onSelectionUpdate: ({ editor: ed }) => {
      const { from, to } = ed.state.selection;
      if (from === to) return handlers.current.onSelectionChange?.(null);
      const map = lastText.current ?? docToText(ed.state.doc);
      const start = posToText(map, from);
      const end = posToText(map, to);
      handlers.current.onSelectionChange?.({ start, end, text: map.text.slice(start, end) });
    },
  });

  useEffect(() => {
    editor?.setEditable(editable);
  }, [editor, editable]);

  // Hand the API to the parent once the editor exists.
  useEffect(() => {
    if (!editor) return;
    const map = () => lastText.current ?? (lastText.current = docToText(editor.state.doc));
    const toItems = (items: HighlightItem[]): LayerItem[] => {
      const m = map();
      const doc = editor.state.doc;
      const out: LayerItem[] = [];
      for (const it of items) {
        const from = textToPos(m, it.start, "start");
        const to = textToPos(m, it.end, "end");
        if (to <= from || to > doc.content.size) continue;
        out.push({ id: it.id, from, to, text: doc.textBetween(from, to, "\n\n", "\n"), className: it.className, style: it.style, title: it.title });
      }
      return out;
    };
    const api: StudioEditorApi = {
      editor,
      getText: () => map().text,
      getMap: () => map(),
      setText: (text, opts) => {
        const doc = editor.schema.nodeFromJSON(textToDocJSON(text));
        const tr = editor.state.tr.replaceWith(0, editor.state.doc.content.size, doc.content);
        tr.setMeta("litmus:via", opts?.via ?? "load");
        if (!opts?.record) tr.setMeta("litmus:norecord", true);
        tr.setMeta("addToHistory", false);
        editor.view.dispatch(tr);
      },
      setLayer: (layer, items, opts) => {
        editor.view.dispatch(setLayerMeta(editor.state.tr, layer, toItems(items), opts?.passive));
      },
      clearLayer: (layer) => editor.view.dispatch(clearLayerMeta(editor.state.tr, layer)),
      setActive: (layer, id) => editor.view.dispatch(setActiveMeta(editor.state.tr, layer, id ?? null)),
      getRange: (layer, id) => {
        const it = findItem(editor.state, layer, id);
        if (!it) return null;
        const m = map();
        return { start: posToText(m, it.from), end: posToText(m, it.to), text: it.text };
      },
      replaceItem: (layer, id, replacement) => {
        const it = findItem(editor.state, layer, id);
        if (!it) return false;
        const tr = editor.state.tr.insertText(replacement, it.from, it.to);
        tr.setMeta("litmus:via", "suggestion");
        editor.view.dispatch(tr);
        return true;
      },
      replaceText: (start, end, replacement) => {
        const m = map();
        const from = textToPos(m, start, "start");
        const to = textToPos(m, end, "end");
        const tr = editor.state.tr.insertText(replacement, from, to);
        tr.setMeta("litmus:via", "suggestion");
        editor.view.dispatch(tr);
      },
      focusRange: (start, end, opts) => {
        const m = map();
        const from = textToPos(m, start, "start");
        const to = textToPos(m, end, "end");
        const tr = editor.state.tr;
        if (opts?.select !== false) tr.setSelection(TextSelection.create(editor.state.doc, from, Math.max(from, to)));
        editor.view.dispatch(tr.scrollIntoView());
        try {
          const dom = editor.view.domAtPos(from);
          const el = (dom.node.nodeType === 1 ? dom.node : dom.node.parentElement) as HTMLElement | null;
          el?.scrollIntoView({ block: "center", behavior: "smooth" });
        } catch {
          /* position outside the view */
        }
      },
    };
    handlers.current.onReady?.(api);
  }, [editor]);

  return <EditorContent editor={editor} className={cn("ws-editor", className)} data-show={showLayer ?? "all"} />;
}

/** Styles for the editor content (scoped by the .ws-editor class). */
export const EDITOR_CSS = `
.ws-editor .ProseMirror{outline:none;min-height:100%;font-size:15px;line-height:28px;color:#3B3A3B;caret-color:#141414}
.ws-editor .ProseMirror p{margin:0 0 16px}
.ws-editor .ProseMirror h1{font-size:26px;line-height:32px;font-weight:600;margin:8px 0 16px}
.ws-editor .ProseMirror h2{font-size:20px;line-height:28px;font-weight:600;margin:8px 0 12px}
.ws-editor .ProseMirror h3{font-size:16px;line-height:24px;font-weight:600;margin:8px 0 8px}
.ws-editor .ProseMirror ul{list-style:disc;padding-left:24px;margin:0 0 16px}
.ws-editor .ProseMirror ol{list-style:decimal;padding-left:24px;margin:0 0 16px}
.ws-editor .ProseMirror li p{margin:0 0 4px}
.ws-editor .ProseMirror blockquote{border-left:3px solid #DCDCDC;padding-left:12px;color:#727172}
.ws-editor .ProseMirror a{color:#1954E9;text-decoration:underline}
.ws-editor .ProseMirror .ws-empty::before{content:attr(data-placeholder);color:#9CA3AF;pointer-events:none;float:left;height:0}
.ws-editor .ProseMirror [data-ws-layer]{transition:background-color .15s, box-shadow .15s}
${LAYERS.map(
  (l) =>
    `.ws-editor:not([data-show="${l}"]):not([data-show="all"]) [data-ws-layer="${l}"]{background:none!important;border-bottom-color:transparent!important;box-shadow:none!important;cursor:text!important}`,
).join("\n")}
`;
