// Replays answers recorded from QMS Testnet on 2026-12-27.
import { TOKENS, QWAP } from "../src/core.js";
export const OWNER = "0xd83a953b8af73e9198e58f23f0ca46c0a8d87dff";
export const USER = "0x1111111111111111111111111111111111111111";
const w = (v) => BigInt(v).toString(16).padStart(64, "0");
const lc = (s) => s.toLowerCase();
const PAIR = "0x4b27678442acd1c273dba99e250efdc6feebdb10";
export function answer(method, params, opt = {}) {
  const rev = { error: { code: 3, message: "execution reverted" } }, ok = (result) => ({ result });
  const st = opt.state || {};
  // Extra contracts for one test: { "0x…": { code, slots: { slot: address }, calls: { selector: hex } } }
  const own = opt.world?.[lc((method === "eth_call" ? params[0].to : params[0]) || "")];
  if (own) {
    if (method === "eth_getCode") return ok(own.code);
    if (method === "eth_getStorageAt") return ok("0x" + w(own.slots?.[params[1]] ?? 0));
    if (method === "eth_call") { const hit = own.calls?.[params[0].data.slice(0, 10)]; return hit ? ok(hit) : rev; }
  }
  if (method === "eth_chainId") return ok("0x4c18");
  if (method === "eth_getCode") { const a = lc(params[0]);
    if (opt.fake?.[a]) return ok("0x6080"); if ([lc(TOKENS.USDC.address), lc(TOKENS.USDT.address)].includes(a)) return ok("0x608040" + "40c10f19" + "d505accf");
    return ok([QWAP.router, QWAP.factory, QWAP.wqms].map(lc).includes(a) ? "0x6080" : "0x"); }
  if (method === "eth_getTransactionCount") return ok(lc(params[0]) === OWNER ? "0x21" : "0x0");
  if (method === "eth_getStorageAt") return ok("0x" + w(0));
  if (method === "eth_getBalance") return ok("0x" + (globalThis.__bal ?? 5n * 10n ** 18n).toString(16));
  if (method === "eth_estimateGas") return ok("0x249f0");
  if (method === "eth_maxPriorityFeePerGas") return ok("0x66a36a2");
  if (method === "eth_getBlockByNumber") return ok({ number: "0x394d4", baseFeePerGas: "0x7", timestamp: "0x6b34c4cc" });
  if (method === "eth_getTransactionReceipt") return ok({ status: "0x1", blockNumber: "0x394d3" });
  if (method === "eth_call") { const to = lc(params[0].to), d = params[0].data, sel = d.slice(0, 10);
    const tok = [lc(TOKENS.USDC.address), lc(TOKENS.USDT.address)].includes(to);
    const text = (s) => ok("0x" + w(32) + w(s.length) + Buffer.from(s).toString("hex").padEnd(64, "0"));
    if (sel === "0x06fdde03") return to === lc(TOKENS.USDC.address) ? text("USD Coin") : tok ? text("Tether USD") : opt.fake?.[to] ? text(opt.fake[to][0]) : rev;
    if (sel === "0x95d89b41") return to === lc(TOKENS.USDC.address) ? text("USDC") : tok ? text("USDT") : opt.fake?.[to] ? text(opt.fake[to][1]) : rev;
    if (sel === "0x355274ea") return rev;
    if (sel === "0x3644e515" || sel === "0x7ecebe00") return tok ? ok("0x" + w(0)) : rev;
    if (sel === "0x40c10f19") return tok && (opt.openMint || lc(params[0].from || "") === OWNER) ? ok("0x") : rev;
    if (sel === "0x8da5cb5b") return tok ? ok("0x" + w(OWNER)) : rev;
    if (sel === "0x094b7415") return to === lc(QWAP.factory) ? ok("0x" + w(OWNER)) : rev;
    if (sel === "0x70a08231") return ok("0x" + w(25000000));
    if (sel === "0xdd62ed3e") return ok("0x" + w(st.approved ? 10n ** 30n : 0));
    if (sel === "0x095ea7b3" || sel === "0xa9059cbb") return ok("0x" + w(1));
    if (sel === "0xe6a43905") return ok("0x" + w(PAIR));
    if (sel === "0x0902f1ac") return ok("0x000000000000000000000000000000000000000000007b99f63b9f409cd8aaf400000000000000000000000000000000000000000000000000000043bdc721b6000000000000000000000000000000000000000000000000000000006b3155ac");
    if (sel === "0x0dfe1681") return ok("0x" + w(QWAP.wqms));
    if (sel === "0xd06ca61f") { const amt = BigInt("0x" + d.slice(10, 74)); const R0 = 0x7b99f63b9f409cd8aaf4n, R1 = 0x43bdc721b6n;
      const hops = parseInt(d.slice(10 + 128, 10 + 192), 16); const first = "0x" + d.slice(10 + 192 + 24, 10 + 256);
      const f = (x, a, b) => (x * 997n * b) / (a * 1000n + x * 997n); const outs = [amt];
      if (first === lc(QWAP.wqms)) outs.push(f(amt, R0, R1)); else outs.push(f(amt, R1, R0)); if (hops === 3) outs.push(f(outs[1], R0, R1));
      return ok("0x" + w(32) + w(hops) + outs.map(w).join("")); }
    if (["0x7ff36ab5", "0x18cbafe5", "0x38ed1739"].includes(sel)) return opt.revertSim ? rev : ok("0x");
    return tok || to === lc(QWAP.router) ? rev : ok("0x"); }
  return { error: { code: -32601, message: "no " + method } };
}
export const mockFetch = (opt) => async (url, init) => {
  if (String(url).includes("/api/v2/")) {
    if (opt?.explorerDown) return { ok: false, status: 500, json: async () => ({}) };
    const custom = opt?.world?.[lc(String(url).split("/").pop())];
    if (custom) return custom.verified === null ? { ok: false, status: 500, json: async () => ({}) } : { ok: true, status: 200, json: async () => ({ is_verified: custom.verified ?? true, is_fully_verified: true, name: custom.name }) };
    const full = lc(String(url)).includes(lc(QWAP.factory));
    return { ok: true, status: 200, json: async () => ({ is_verified: true, is_fully_verified: full, is_partially_verified: !full, name: full ? "QwapFactory" : lc(String(url)).includes(lc(QWAP.router)) ? "QwapRouter" : "MintableERC20" }) };
  }
  const b = JSON.parse(init.body); return { ok: true, status: 200, json: async () => ({ id: b.id, ...answer(b.method, b.params, opt) }) };
};
