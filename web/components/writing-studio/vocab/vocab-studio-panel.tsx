"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { mayScroll } from "@/lib/scan/focus-scroll";
import { codePointToUtf16 } from "@/lib/scan/offsets";
import { useStudio } from "../studio/context";
import { BAND_STYLE, VocabPanel, type VocabMark } from "./vocab-panel";

const LAYER = "vocab";

/** AI Vocab tab of the writing studio: highlights matches in the editor and replaces them in place. */
export function VocabStudioPanel({ active }: { active: boolean }) {
  const { api, text, onLayerClick } = useStudio();
  const [clicked, setClicked] = useState<string | null>(null);
  const textRef = useRef(text);
  useEffect(() => {
    textRef.current = text;
  });

  useEffect(() => {
    onLayerClick(LAYER, (id) => {
      setClicked(null);
      setTimeout(() => setClicked(id), 0);
      api?.setActive(LAYER, id);
    });
    return () => onLayerClick(LAYER, null);
  }, [api, onLayerClick]);

  const onMarks = useCallback(
    (marks: VocabMark[] | null) => {
      if (!api) return;
      const f = codePointToUtf16(api.getText());
      api.setLayer(
        LAYER,
        (marks ?? []).map((m) => ({
          id: m.id,
          start: f(m.start),
          end: f(m.end),
          style: `background-color:${BAND_STYLE[m.band].fill};border-bottom:2px solid ${BAND_STYLE[m.band].line};border-radius:2px;cursor:pointer;`,
          title: m.label,
        })),
      );
    },
    [api],
  );

  const focusRange = (start: number, end: number) => {
    if (!api) return;
    const f = codePointToUtf16(api.getText());
    api.focusRange(f(start), f(end), { select: false });
  };

  return (
    <VocabPanel
      text={text}
      active={active}
      auto
      onMarks={onMarks}
      activeMarkId={clicked}
      onFocus={(start, end, id) => {
        setClicked(null);
        if (mayScroll("beside")) focusRange(start, end);
        api?.setActive(LAYER, id);
      }}
      onShowInText={focusRange}
      onReplace={(m, replacement) => {
        if (!api) return false;
        const ok = api.replaceItem(LAYER, m.id, replacement);
        if (!ok) {
          const f = codePointToUtf16(api.getText());
          const s = f(m.start);
          const e = f(m.end);
          if (api.getText().slice(s, e) === m.text) api.replaceText(s, e, replacement);
          else return false;
        }
        return true;
      }}
    />
  );
}
