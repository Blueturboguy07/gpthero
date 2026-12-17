// ProseMirror plugin for the writing-studio editor: named highlight layers (grammar suggestions,
// AI vocabulary, review comments, AI sentences, ...). Items are stored as document ranges and mapped
// through every transaction. An item whose text changed is dropped (the suggestion is stale).

import { Plugin, PluginKey, type EditorState, type Transaction } from "@tiptap/pm/state";
import { Decoration, DecorationSet, type EditorView } from "@tiptap/pm/view";

export interface LayerItem {
  id: string;
  from: number;
  to: number;
  /** the document text of the range when the item was set */
  text: string;
  className?: string;
  style?: string;
  title?: string;
}

interface LayerState {
  layers: Record<string, LayerItem[]>;
  active: { layer: string; id: string } | null;
  /** layers whose items cannot be clicked (for example the replay paste overlay) */
  passive: Record<string, boolean>;
  deco: DecorationSet;
}

export const highlightKey = new PluginKey<LayerState>("litmusHighlights");

type Meta =
  | { kind: "set"; layer: string; items: LayerItem[]; passive?: boolean }
  | { kind: "clear"; layer: string }
  | { kind: "active"; layer: string; id: string } | { kind: "active"; layer: null; id: null };

function build(doc: EditorState["doc"], s: Omit<LayerState, "deco">): DecorationSet {
  const decos: Decoration[] = [];
  for (const [layer, items] of Object.entries(s.layers)) {
    for (const it of items) {
      if (it.to <= it.from) continue;
      const isActive = s.active?.layer === layer && s.active.id === it.id;
      decos.push(
        Decoration.inline(
          it.from,
          it.to,
          {
            class: [it.className, isActive ? "ws-active" : "", s.passive[layer] ? "" : "cursor-pointer"].filter(Boolean).join(" "),
            style: [it.style, isActive ? "box-shadow: 0 0 0 2px rgba(25,84,233,.55); border-radius: 2px;" : ""].filter(Boolean).join(" "),
            "data-ws-layer": layer,
            "data-ws-id": it.id,
            ...(it.title ? { title: it.title } : {}),
          },
          { layer, id: it.id },
        ),
      );
    }
  }
  return DecorationSet.create(doc, decos);
}

export interface HighlightCallbacks {
  onClick?: (layer: string, id: string) => void;
  onDropped?: (layer: string, ids: string[]) => void;
  /** only visible layers react to clicks */
  visible?: (layer: string) => boolean;
}

export function highlightPlugin(cb: { current: HighlightCallbacks }) {
  return new Plugin<LayerState>({
    key: highlightKey,
    state: {
      init: (_, state) => ({ layers: {}, active: null, passive: {}, deco: DecorationSet.create(state.doc, []) }),
      apply(tr: Transaction, prev: LayerState, _old, newState): LayerState {
        const meta = tr.getMeta(highlightKey) as Meta | undefined;
        let layers = prev.layers;
        let active = prev.active;
        let passive = prev.passive;
        let changed = false;
        if (tr.docChanged) {
          const dropped: Record<string, string[]> = {};
          const next: Record<string, LayerItem[]> = {};
          for (const [layer, items] of Object.entries(layers)) {
            next[layer] = [];
            for (const it of items) {
              const from = tr.mapping.map(it.from, 1);
              const to = tr.mapping.map(it.to, -1);
              const nowText = to > from ? newState.doc.textBetween(from, to, "\n\n", "\n") : "";
              if (to <= from || nowText !== it.text) {
                (dropped[layer] ||= []).push(it.id);
                continue;
              }
              next[layer].push({ ...it, from, to });
            }
          }
          layers = next;
          changed = true;
          const fire = Object.entries(dropped);
          if (fire.length && cb.current.onDropped) {
            // after the state update finishes
            queueMicrotask(() => fire.forEach(([l, ids]) => cb.current.onDropped?.(l, ids)));
          }
        }
        if (meta) {
          changed = true;
          if (meta.kind === "set") {
            layers = { ...layers, [meta.layer]: meta.items };
            passive = { ...passive, [meta.layer]: !!meta.passive };
          } else if (meta.kind === "clear") {
            const { [meta.layer]: _gone, ...rest } = layers;
            void _gone;
            layers = rest;
            if (active?.layer === meta.layer) active = null;
          } else if (meta.kind === "active") {
            active = meta.layer ? { layer: meta.layer, id: meta.id! } : null;
          }
        }
        if (!changed) return prev;
        return { layers, active, passive, deco: build(newState.doc, { layers, active, passive }) };
      },
    },
    props: {
      decorations(state) {
        return highlightKey.getState(state)?.deco;
      },
      handleClick(view: EditorView, pos: number) {
        const st = highlightKey.getState(view.state);
        if (!st || !cb.current.onClick) return false;
        // innermost (shortest) clickable item that contains the position
        let best: { layer: string; id: string; len: number } | null = null;
        for (const [layer, items] of Object.entries(st.layers)) {
          if (st.passive[layer]) continue;
          if (cb.current.visible && !cb.current.visible(layer)) continue;
          for (const it of items) {
            if (it.from <= pos && pos <= it.to) {
              const len = it.to - it.from;
              if (!best || len < best.len) best = { layer, id: it.id, len };
            }
          }
        }
        if (best) {
          cb.current.onClick(best.layer, best.id);
          return false; // keep the normal caret placement
        }
        return false;
      },
    },
  });
}

export function setLayerMeta(tr: Transaction, layer: string, items: LayerItem[], passive?: boolean) {
  return tr.setMeta(highlightKey, { kind: "set", layer, items, passive } satisfies Meta);
}

export function clearLayerMeta(tr: Transaction, layer: string) {
  return tr.setMeta(highlightKey, { kind: "clear", layer } satisfies Meta);
}

export function setActiveMeta(tr: Transaction, layer: string | null, id: string | null) {
  return tr.setMeta(highlightKey, (layer ? { kind: "active", layer, id: id! } : { kind: "active", layer: null, id: null }) as Meta);
}

export function findItem(state: EditorState, layer: string, id: string): LayerItem | null {
  const st = highlightKey.getState(state);
  return st?.layers[layer]?.find((it) => it.id === id) ?? null;
}
