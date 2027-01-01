// A text in another script (Chinese, Russian, Arabic) is not "too short": the detector is made for English.
import assert from "node:assert/strict";
import { test } from "node:test";
import { otherScript } from "../lib/scan/analysis.ts";

test("only a text with mostly letters of another script gets the message about English", () => {
  const long = (s) => Array(60).fill(s).join(" ");
  for (const s of ["机器写的文字。", "Это предложение написал человек.", "هذه جملة كتبها إنسان", "यह वाक्य"]) assert.equal(otherScript(long(s)), true, s);
  for (const s of ["", "Too short.", "Ein kurzer Satz über Öl.", "A word 中文 in an English text.", "12 + 3 = 15"]) assert.equal(otherScript(s), false, s);
  assert.equal(otherScript(long("An English sentence.") + long("机器写的文字很多很多很多很多很多很多。")), false, "40 English words: the detector can check it");
});
