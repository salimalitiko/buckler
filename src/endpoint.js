// The agent's HTTP endpoint. Everything it depends on is passed in, so it can be tested without a network.
import { cleanRequest, runAgent } from "./agent.js";
import { RESERVE_USD, forgetOldVisitors, reserve } from "./budget.js";

const cost = (u) => ((u?.input_tokens || 0) * 0.1 + (u?.cache_creation_input_tokens || 0) * 0.125 + (u?.cache_read_input_tokens || 0) * 0.01 + (u?.output_tokens || 0) * 0.5) / 1e6;
const json = (status, error) => new Response(JSON.stringify({ error }), { status, headers: { "content-type": "application/json" } });
const sameOrigin = (req) => {
  try { return new URL(req.headers.get("origin")).host === new URL(req.url).host; } catch { return false; } // "null" and missing origins end up here
};

export const createHandler = ({ openStore, makeClient, makeRpc, fetchFn, monthly, isTimeout = () => false }) => async (req, context) => {
  // Keeps other websites from using this endpoint in their pages. It is not a login.
  if (!sameOrigin(req)) return json(403, "origin");
  const raw = await req.text(); if (raw.length > 20000) return json(413, "size");
  let request; try { request = cleanRequest(JSON.parse(raw)); } catch { request = null; }
  if (!request) return json(400, "request");

  let store, budget;
  try { store = openStore(); budget = await reserve(store, { ip: context?.ip, monthly }); }
  catch (e) { console.error("budget store", e?.message); return json(503, "unavailable"); }
  if (budget.refused) return budget.refused === "visitor" ? json(429, "visitor") : json(503, "budget");

  const enc = new TextEncoder(); let used = 0, open = true;
  return new Response(new ReadableStream({
    start(c) {
      const send = (o) => {
        if (!open) return;
        try { c.enqueue(enc.encode(JSON.stringify(o) + "\n")); } catch { open = false; }
      };
      const work = (async () => {
        try {
          const result = await runAgent({ client: makeClient(), rpc: makeRpc(), fetchFn, request, stopped: () => !open, onStep: (label) => send({ step: label }), onUsage: (u) => { used += cost(u); } });
          send({ done: true, ...result });
        } catch (e) {
          // A call that timed out may still be billed, and we never learn its real cost.
          if (isTimeout(e)) used += RESERVE_USD;
          console.error("agent", e?.status, e?.message); send({ error: "unavailable" });
        } finally {
          await budget.settle(used).catch((e) => console.error("budget write", e?.message));
          await forgetOldVisitors(store).catch((e) => console.error("budget cleanup", e?.message));
          try { c.close(); } catch {}
        }
      })();
      context?.waitUntil?.(work); // keep running after the visitor leaves, so the cost is still written
      return work;
    },
    cancel() { open = false; },
  }), { headers: { "content-type": "application/x-ndjson", "cache-control": "no-store" } });
};
