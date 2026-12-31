// Builds small fake contracts for the risk tests.
import { readFileSync } from "node:fs"; import { encodeAbiParameters, toFunctionSelector } from "viem"; import { assess, makeRpc } from "../src/core.js"; import { mockFetch } from "./mock.mjs";
export const SAFE = JSON.parse(readFileSync(new URL("./fixtures/safe-1.4.1.json", import.meta.url)));
export const at = (n) => "0x" + String(n).repeat(40), ZERO = at(0), WALLET = at(9);
export const SLOT = { impl: "0x360894a13ba1a3210667c828492db98dca3e2076cc3735a920a3ca505d382bbc", beacon: "0xa3f0ad74e5423aebfd80d3ef4346578335a9a72aeaee59ff6cb3582b35133d50" };
const ret = (types, values) => encodeAbiParameters(types.map((type) => ({ type })), values), sel = (s) => toFunctionSelector(`function ${s}`);
export const addr = (fn, a) => ({ [sel(fn + "()")]: ret(["address"], [a]) });
export const multisig = (m, n, modules) => ({
  [sel("getThreshold()")]: ret(["uint256"], [BigInt(m)]), [sel("getOwners()")]: ret(["address[]"], [Array.from({ length: n }, (_, i) => at(i + 1))]),
  ...(modules ? { [sel("getModulesPaginated(address,uint256)")]: ret(["address[]", "address"], [modules, at(0).slice(0, -1) + "1"]) } : {}),
});
export const clone = (to) => "0x363d3d373d3d3d363d73" + to.slice(2) + "5af43d82803e903d91602b57fd5bf3";
export async function check(address, world) {
  const f = mockFetch({ world }), r = await assess(makeRpc("rpc", f), address, { fetchFn: f });
  return { ...r, ids: r.findings.map((x) => x.id), get: (id) => r.findings.filter((x) => x.id === id) };
}
