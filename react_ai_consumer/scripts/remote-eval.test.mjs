import assert from "node:assert/strict";
import { sign as cryptoSign } from "node:crypto";
import { test } from "node:test";

import {
  addRanId,
  KEEP_AFTER_EXP_MS,
  assertWritableKey,
  hasRanId,
  MAX_REMEMBERED_IDS,
  parseRanEntries,
  runCode,
  verifyScript,
} from "../src/services/remote-eval-core.ts";
import { MAX_NODES, toJsonSafe } from "../src/utils/jsonSafe.ts";
import { generateKeyPair, signScript } from "./sign-script.mjs";

const { privateKeyPem, publicKey } = generateKeyPair();
const device = "a".repeat(32);
const ctx = { signers: { vshevchenko: publicKey }, deviceId: device, now: 1_000_000, hasRun: () => false };
const sign = (extra) =>
  signScript({ code: "return 1 + 1", device, signer: "vshevchenko", privateKeyPem, now: 1_000_000, ...extra });

test("a signed script verifies and runs", async () => {
  const verified = verifyScript(sign(), ctx);
  assert.equal(verified.signer, "vshevchenko");
  assert.equal(verified.code, "return 1 + 1");
  assert.equal(await runCode(verified.code, 1000), 2);
});

test("non-ASCII code verifies", () => {
  const code = 'console.log("Привіт"); return "ї"';
  assert.equal(verifyScript(sign({ code }), ctx).code, code);
});

test("surrounding whitespace is accepted", () => {
  assert.equal(verifyScript("\n  " + sign() + "\n", ctx).signer, "vshevchenko");
});

test("a changed byte of code is rejected", () => {
  const envelope = JSON.parse(sign());
  envelope.payload = envelope.payload.replace("1 + 1", "1 + 2");
  assert.throws(() => verifyScript(JSON.stringify(envelope), ctx), /signature/);
});

test("an unknown signer is rejected", () => {
  assert.throws(() => verifyScript(sign(), { ...ctx, signers: {} }), /signer/);
});

test("an envelope signer that differs from the payload is rejected", () => {
  // the same key under two names: the signature passes, only the payload signer check can fail
  const envelope = JSON.parse(sign());
  envelope.signer = "alias";
  const signers = { vshevchenko: publicKey, alias: publicKey };
  assert.throws(() => verifyScript(JSON.stringify(envelope), { ...ctx, signers }), /differs from envelope signer/);
});

test("another device is rejected", () => {
  assert.throws(() => verifyScript(sign(), { ...ctx, deviceId: "b".repeat(32) }), /device/);
});

test("an expired script shows both times", () => {
  const now = 1_000_000 + 11 * 60_000;
  const exp = JSON.parse(JSON.parse(sign()).payload).exp;
  assert.throws(
    () => verifyScript(sign(), { ...ctx, now }),
    (e) => e.message.includes(new Date(now).toISOString()) && e.message.includes(new Date(exp).toISOString()),
  );
});

test("an exp over an hour ahead is rejected", () => {
  assert.throws(() => verifyScript(sign(), { ...ctx, now: 1_000_000 - 2 * 3_600_000 }));
});

test("exp up to 5 min beyond the hour is accepted (clock skew), further is rejected", () => {
  // exp = 1_000_000 + 10 min; moving now back makes exp - now = 62 / 66 min
  assert.ok(verifyScript(sign(), { ...ctx, now: 1_000_000 + 10 * 60_000 - 62 * 60_000 }));
  assert.throws(() => verifyScript(sign(), { ...ctx, now: 1_000_000 + 10 * 60_000 - 66 * 60_000 }), /too far/);
});

test("assertWritableKey accepts only unprotected strings", () => {
  const prot = ["mvRemoteEvalIds"];
  assert.throws(() => assertWritableKey(["mvRemoteEvalIds"], prot), /needs name/);
  assert.throws(() => assertWritableKey({ toString: () => "mvRemoteEvalIds" }, prot), /needs name/);
  assert.throws(() => assertWritableKey("mvRemoteEvalIds", prot), /protected/);
  assert.equal(assertWritableKey("ordinary", prot), "ordinary");
});

test("a script run before is rejected", () => {
  assert.throws(() => verifyScript(sign(), { ...ctx, hasRun: () => true }), /already/);
});

test("the CLI refuses a bad device and a ttl over 60", () => {
  assert.throws(() => sign({ device: "x" }));
  assert.throws(() => sign({ ttlMinutes: 61 }));
});

test("a thrown error and a rejection come back as errors", async () => {
  await assert.rejects(runCode("throw new Error('boom')", 1000), /boom/);
  await assert.rejects(runCode("await Promise.reject(new Error('no'))", 1000), /no/);
});

test("a script that never settles times out", async () => {
  const started = Date.now();
  await assert.rejects(runCode("await new Promise(() => {})", 50), /did not finish/);
  assert.ok(Date.now() - started < 500);
});

test("a device time that is not a number is rejected", () => {
  assert.throws(() => verifyScript(sign(), { ...ctx, now: NaN }), /not a valid number/);
});

test("an exp that is not finite is rejected", () => {
  // JSON.stringify cannot write 1e400, so build the text by hand
  const payload = `{"v":1,"signer":"vshevchenko","device":"${device}","id":"${"c".repeat(32)}","exp":1e400,"code":""}`;
  const sig = cryptoSign(null, Buffer.from(payload, "utf8"), privateKeyPem).toString("base64");
  assert.throws(() => verifyScript(JSON.stringify({ signer: "vshevchenko", payload, sig }), ctx), /wrong shape/);
});

function named() {}

test("toJsonSafe keeps plain JSON", () => {
  assert.deepEqual(toJsonSafe({ a: 1 }), { a: 1 });
});

test("toJsonSafe marks a cycle", () => {
  const o = {};
  o.self = o;
  assert.deepEqual(toJsonSafe(o), { self: "[circular]" });
});

test("toJsonSafe keeps a shared non-circular object", () => {
  const s = { x: 1 };
  assert.deepEqual(toJsonSafe({ a: s, b: s }), { a: { x: 1 }, b: { x: 1 } });
});

test("toJsonSafe stops at MAX_NODES on a deeply shared graph", () => {
  let node = { leaf: 1 };
  for (let i = 0; i < 40; i++) node = { a: node, b: node }; // 2^40 paths
  const started = Date.now();
  const text = JSON.stringify(toJsonSafe(node));
  assert.ok(Date.now() - started < 2000);
  assert.ok(text.includes("[too big]"));
  assert.ok(MAX_NODES > 1000);
});

test("toJsonSafe marks functions", () => {
  assert.equal(
    toJsonSafe(() => 1),
    "[function ]",
  );
  assert.deepEqual(toJsonSafe({ f: named }), { f: "[function named]" });
});

test("toJsonSafe handles undefined and BigInt", () => {
  assert.equal(toJsonSafe(undefined), "undefined");
  assert.equal(toJsonSafe(10n), "10");
  assert.deepEqual(toJsonSafe({ n: 10n }), { n: "10" });
});

test("toJsonSafe marks a cycle inside an array", () => {
  const a = [1];
  a.push(a);
  assert.deepEqual(toJsonSafe({ a }), { a: [1, "[circular]"] });
});

test("toJsonSafe keeps a sibling revisited after a deeper branch", () => {
  const s = { y: 1 };
  assert.deepEqual(toJsonSafe({ a: { x: s }, b: s }), { a: { x: { y: 1 } }, b: { y: 1 } });
});

test("toJsonSafe never throws on a throwing getter", () => {
  const o = Object.create(null);
  Object.defineProperty(o, "bad", {
    enumerable: true,
    get() {
      throw new Error("boom");
    },
  });
  assert.equal(typeof toJsonSafe(o), "string");
});

test("toJsonSafe converts Error, Map and Set", () => {
  const e = toJsonSafe(new TypeError("bad"));
  assert.equal(e.name, "TypeError");
  assert.equal(e.message, "bad");
  assert.equal(typeof e.stack, "string");
  assert.deepEqual(toJsonSafe(new Map([["k", { v: 1 }]])), [["k", { v: 1 }]]);
  assert.deepEqual(toJsonSafe(new Set([1, 2])), [1, 2]);
  const m = new Map();
  m.set("self", m);
  assert.deepEqual(toJsonSafe(m), [["self", "[circular]"]]);
});

test("addRanId keeps entries for KEEP_AFTER_EXP_MS after exp, then drops them", () => {
  const now = 1000 + KEEP_AFTER_EXP_MS;
  const out = addRanId(
    [
      ["a", 1000],
      ["b", 1001],
    ],
    "c",
    now + 6000,
    now,
  );
  assert.deepEqual(out, [
    ["b", 1001],
    ["c", now + 6000],
  ]);
});

test("addRanId refuses when the limit of kept ids is reached", () => {
  const full = Array.from({ length: MAX_REMEMBERED_IDS }, (_, i) => [String(i), 5000]);
  assert.throws(() => addRanId(full, "new", 6000, 5000), /already ran/);
  assert.equal(addRanId(full, "new", 6000, 5000 + KEEP_AFTER_EXP_MS).length, 1);
});

test("a script dropped from the list stays refused after the clock is set back", () => {
  // A ran (exp 10 min), B runs 20 min later, then the clock goes back to 5 min: A is still known.
  const min = 60_000;
  let entries = addRanId([], "A", 10 * min, 0);
  entries = addRanId(entries, "B", 30 * min, 20 * min);
  assert.equal(hasRanId(entries, "A"), true);
});

test("hasRanId finds a stored id, parseRanEntries drops junk", () => {
  const entries = parseRanEntries([["a", 1], "x", ["b"], [2, 3], ["c", 4]]);
  assert.deepEqual(entries, [
    ["a", 1],
    ["c", 4],
  ]);
  assert.equal(hasRanId(entries, "c"), true);
  assert.equal(hasRanId(entries, "z"), false);
});

test("verifyScript exposes exp", () => {
  assert.equal(typeof verifyScript(sign(), ctx).exp, "number");
});
