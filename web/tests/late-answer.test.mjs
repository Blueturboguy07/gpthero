// An answer that was on its way at the sign-out sets the old sign-in cookies again (lib/publik/cookie-store.ts): it must not
// bring the person back.
import assert from "node:assert/strict";
import { test } from "node:test";
import { sessionFrom, withCookies } from "../lib/publik/cookie-store.ts";

process.env.PUBLIK_INSTALL_SECRET = "a made-up secret of this test, 32 characters";
const person = (key) => ({ key, installId: "i", claimed: true, checkedAt: 1 });

/** One browser: its cookies, and requests that carry them. */
function browser() {
  const jar = new Map();
  const request = () => sessionFrom(new Request("https://gpthero.example/", { headers: { cookie: [...jar].map((c) => c.join("=")).join("; ") } }));
  const answer = (session) => {
    for (const line of withCookies(session, new Response()).headers.getSetCookie()) {
      assert.match(line, /; HttpOnly; SameSite=Lax; Secure$/);
      const [, name, value, age] = line.match(/^(\w+)=([^;]*); Path=\/; Max-Age=(\d+)/);
      if (age === "0") jar.delete(name);
      else jar.set(name, value);
    }
  };
  /** A request whose answer writes the record: a new sign-in, or the normal check of the one that is there. */
  const check = async (key) => {
    const s = request();
    await s.store.set(s.userId, key ? person(key) : s.store.current());
    return s;
  };
  const signOut = () => answer(Object.assign(request(), { clear: true }));
  return { jar, request, answer, check, signOut, key: () => request().store.current()?.key ?? null };
}

test("an answer that comes after the sign-out does not bring the person back", async () => {
  const b = browser();
  b.answer(await b.check("first"));
  const old = b.request().userId;
  const late = await b.check();
  b.signOut();
  assert.equal(b.key(), null);
  b.answer(late);
  assert.equal(b.key(), null, "the old sign-in stays ended");
  assert.notEqual(b.request().userId, old, "nor the scans of the person");
  assert.doesNotMatch([...b.jar.values()].at(-1), /first/);
});

test("the next person signs in as always, before or after the late answer", async () => {
  const b = browser();
  b.answer(await b.check("first"));
  const late = await b.check();
  b.signOut();
  b.answer(await b.check("second"));
  assert.equal(b.key(), "second");
  b.answer(await b.check());
  assert.equal(b.key(), "second", "a normal answer keeps the sign-in");
  b.answer(late);
  assert.equal(b.key(), null, "never the first person");
  b.answer(await b.check("second"));
  assert.equal(b.key(), "second");
});

test("the last sign-outs of a browser are remembered, and nothing else in that cookie counts", async () => {
  const b = browser();
  const late = [];
  for (let i = 0; i < 7; i++) {
    b.answer(await b.check(`person ${i}`));
    late.push(await b.check());
    b.signOut();
  }
  for (const l of late.slice(-5)) {
    b.answer(l);
    assert.equal(b.key(), null);
  }
  assert.ok(b.jar.get("gpthero_out").length < 200, "the cookie stays small");
  b.answer(await b.check("the last one"));
  for (const junk of ["", "....", "x".repeat(4000), "%00"]) {
    b.jar.set("gpthero_out", junk);
    assert.equal(b.key(), "the last one");
  }
  b.signOut();
  assert.equal(b.key(), null);
  assert.match(b.jar.get("gpthero_out"), /^[0-9a-f-]{36}$/);
});
