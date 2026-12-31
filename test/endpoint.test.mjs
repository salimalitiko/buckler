import test from "node:test"; import assert from "node:assert/strict";
import { createHandler } from "../src/endpoint.js"; import { RESERVE_USD, reserve, visitorKey, forgetOldVisitors } from "../src/budget.js"; import { makeRpc } from "../src/core.js"; import { mockFetch } from "./mock.mjs";
console.error = () => {};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// Behaves like Netlify Blobs: every call takes time, and conditional writes are atomic.
function memoryStore() {
  const m = new Map(); let n = 0; const wait = () => sleep(Math.random() * 3);
  return { m, num: (prefix) => Number([...m].find(([k]) => k.startsWith(prefix))?.[1].data ?? NaN),
    async getWithMetadata(k) { await wait(); return m.has(k) ? { ...m.get(k), metadata: {} } : null; },
    async set(k, data, o = {}) { await wait(); if ((o.onlyIfNew && m.has(k)) || (o.onlyIfMatch && m.get(k)?.etag !== o.onlyIfMatch)) return { modified: false }; m.set(k, { data, etag: String(++n) }); return { modified: true, etag: String(n) }; },
    async list({ prefix }) { return { blobs: [...m.keys()].filter((k) => k.startsWith(prefix)).map((key) => ({ key })) }; }, async delete(k) { m.delete(k); } };
}
const USAGE = { input_tokens: 10000, output_tokens: 1000 }, COST = 0.0015, near = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, `${a} is not ${b}`);
function setup({ create, monthly = 0.5, ...rest } = {}) {
  const store = memoryStore(), f = mockFetch(), s = { store, calls: 0, work: [] };
  const answer = async () => ({ content: [{ type: "text", text: "Hi." }], usage: USAGE });
  const handler = createHandler({ openStore: () => store, monthly, fetchFn: f, makeRpc: () => makeRpc("rpc", f), makeClient: () => ({ messages: { create: async (p) => { s.calls++; return (create || answer)(p, s); } } }), ...rest });
  s.post = (ip = "1.1.1.1", origin = "https://b.app") => handler(new Request("https://b.app/api/agent", { method: "POST", headers: origin === undefined ? {} : { origin }, body: JSON.stringify({ messages: [{ role: "user", text: "hi" }] }) }), { ip, waitUntil: (p) => s.work.push(p) });
  return s;
}
const err = async (r) => [r.status, (await r.json()).error];

test("a normal answer is billed at its real cost", async () => {
  const s = setup(), r = await s.post(); assert.match(await r.text(), /"done":true/);
  for (const k of ["day-", "month-", "ip/"]) near(s.store.num(k), COST);
});
test("a dropped connection is still billed, and no further turn is paid for", async () => {
  const s = setup({ create: async () => { await sleep(30); return { content: [{ type: "tool_use", id: "t", name: "network_status", input: {} }], usage: USAGE }; } });
  const r = await s.post(); await sleep(5); await r.body.cancel(); await Promise.all(s.work);
  assert.equal(s.calls, 1); for (const k of ["day-", "month-"]) near(s.store.num(k), COST);
});
test("parallel requests are all counted", async () => {
  const s = setup(); await Promise.all(Array.from({ length: 10 }, async (_, i) => (await s.post("1.1.1." + i)).text()));
  assert.equal(s.calls, 10); near(s.store.num("day-"), 10 * COST); near(s.store.num("month-"), 10 * COST);
});
test("parallel requests cannot pass the cap", async () => {
  let go; const gate = new Promise((r) => (go = r)); // no answer finishes, so no money comes back, until all ten were decided
  const s = setup({ monthly: 0.1, create: async () => { await gate; return { content: [{ type: "text", text: "Hi." }], usage: USAGE }; } }); // $0.02 a day leaves room for four
  const rs = await Promise.all(Array.from({ length: 10 }, (_, i) => s.post("1.1.1." + i))); go(); await Promise.all(rs.map((r) => r.text()));
  assert.equal(rs.filter((r) => r.status === 503).length, 6); assert.equal(s.calls, 4); near(s.store.num("day-"), 4 * COST); near(s.store.num("month-"), 4 * COST);
});
test("one visitor cannot use up the budget for everyone", async () => {
  const s = setup({ create: async () => ({ content: [{ type: "text", text: "x" }], usage: { input_tokens: 110000, output_tokens: 0 } }) }); let last;
  for (let i = 0; i < 6; i++) { last = await s.post(); if (last.status !== 200) break; await last.text(); }
  assert.deepEqual(await err(last), [429, "visitor"]); assert.equal((await s.post("2.2.2.2")).status, 200);
});
test("a failed call gives the money back, a timed out one does not", async () => {
  const fail = async () => { throw new Error("boom"); };
  const a = setup({ create: fail }); assert.match(await (await a.post()).text(), /unavailable/); near(a.store.num("day-"), 0);
  const b = setup({ create: fail, isTimeout: () => true }); await (await b.post()).text(); near(b.store.num("day-"), RESERVE_USD);
});
test("bad origins get a clean 403", async () => { const s = setup(); for (const o of ["null", "", "nonsense", "https://evil.example"]) assert.deepEqual(await err(await s.post("1.1.1.1", o)), [403, "origin"], o); assert.equal(s.calls, 0); });
test("a broken store stops the agent", async () => { const s = setup({ openStore: () => { throw new Error("down"); } }); assert.deepEqual(await err(await s.post()), [503, "unavailable"]); assert.equal(s.calls, 0); });
test("visitor keys hide the address, join an IPv6 /64 and are deleted later", async () => {
  const d = "2026-12-31"; assert.ok(!visitorKey("1.2.3.4", d).includes("1.2.3.4")); assert.notEqual(visitorKey("1.2.3.4", d), visitorKey("1.2.3.5", d));
  assert.equal(visitorKey("2001:db8::1", d), visitorKey("2001:0db8:0:0:9::7", d)); assert.notEqual(visitorKey("2001:db8:0:1::1", d), visitorKey("2001:db8::1", d));
  const store = memoryStore(); await reserve(store, { ip: "1.2.3.4", monthly: 0.5, now: new Date("2026-12-30") }); await forgetOldVisitors(store, new Date("2026-12-31"));
  assert.deepEqual([...store.m.keys()].sort(), ["day-2026-12-30", "month-2026-12"]);
});
