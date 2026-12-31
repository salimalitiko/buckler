// Spending counters for the agent. Money is set aside before the model runs and corrected afterwards,
// so parallel requests, dropped connections and crashes can never make the total too low.
import { createHash } from "node:crypto";

export const RESERVE_USD = 0.005; // set aside per request, more than a normal answer costs
const TRIES = 25;

// Adds to one counter without losing parallel writes. Returns false when the limit would be passed.
async function add(store, key, delta, limit = Infinity) {
  for (let i = 0; i < TRIES; i++) {
    const old = await store.getWithMetadata(key), next = Math.max(0, Number(old?.data || 0) + delta);
    if (!Number.isFinite(next)) throw new Error("bad counter " + key);
    if (next > limit + 1e-9) return false;
    if (old && !old.etag) throw new Error("no etag for " + key);
    const { modified } = await store.set(key, String(next), old ? { onlyIfMatch: old.etag } : { onlyIfNew: true });
    if (modified) return true;
    await new Promise((r) => setTimeout(r, Math.random() * 20 * (i + 1)));
  }
  throw new Error("counter is busy " + key);
}

// One IPv6 customer usually holds a whole /64, so those addresses count as one visitor.
export function visitorKey(ip, day) {
  let who = String(ip || "unknown").toLowerCase();
  if (who.includes(":") && !who.includes(".")) {
    const [head, tail] = who.split("::"), a = head ? head.split(":") : [], b = tail ? tail.split(":") : [];
    const full = tail === undefined ? a : [...a, ...Array(Math.max(0, 8 - a.length - b.length)).fill("0"), ...b];
    who = full.slice(0, 4).map((x) => x.replace(/^0+(?=.)/, "")).join(":");
  }
  return `ip/${day}/${createHash("sha256").update(day + who).digest("hex").slice(0, 32)}`;
}

// Resolves to { settle } or to { refused: "visitor" | "budget" }.
export async function reserve(store, { ip, monthly, now = new Date() }) {
  const day = now.toISOString().slice(0, 10), daily = monthly / 5;
  const limits = [[visitorKey(ip, day), daily / 4, "visitor"], ["day-" + day, daily, "budget"], ["month-" + day.slice(0, 7), monthly, "budget"]];
  const taken = [];
  const change = (delta) => Promise.all(taken.map((key) => add(store, key, delta)));
  try {
    for (const [key, limit, refused] of limits) {
      if (!(await add(store, key, RESERVE_USD, limit))) { await change(-RESERVE_USD); return { refused }; }
      taken.push(key);
    }
  } catch (e) { await change(-RESERVE_USD).catch(() => {}); throw e; }
  return { settle: (used) => change(used - RESERVE_USD) };
}

// Visitor counters are only needed on the day itself.
export async function forgetOldVisitors(store, now = new Date()) {
  const today = `ip/${now.toISOString().slice(0, 10)}/`;
  const { blobs } = await store.list({ prefix: "ip/" });
  await Promise.all(blobs.filter((b) => !b.key.startsWith(today)).slice(0, 200).map((b) => store.delete(b.key)));
}
