// Each of these contracts once got "No risk found", or shows that the fix does not raise false alarms.
import test from "node:test"; import assert from "node:assert/strict";
import { t } from "../src/copy.js"; import { SAFE, SLOT, WALLET, ZERO, addr, at, check, clone, multisig } from "./world.mjs";
const X = at("a"), Y = at("b"), Z = at("c"), PLAIN = "0x6080", MINT = "40c10f19", PAUSE = "8456cb59", ROLES = "91d14854";
const bad = (r, level = "warn") => { assert.equal(r.level, level, JSON.stringify(r.findings)); for (const f of r.findings) assert.equal(typeof t.f[f.id](f), "string"); };
const owned = (controller) => ({ [X]: { code: PLAIN, calls: addr("owner", Y) }, [Y]: controller });
const safe = (m, n, modules = []) => ({ ...owned({ code: SAFE.SafeProxy, slots: { "0x0": Z }, calls: multisig(m, n, modules) }), [Z]: { code: SAFE.Safe } });

test("a contract that only claims to be a multisig is not trusted", async () => {
  const r = await check(X, owned({ code: PLAIN, calls: multisig(3, 5) })); bad(r);
  assert.ok(r.ids.includes("multisigUnverified")); assert.ok(!r.ids.includes("multisig"));
});
test("real Safe proxy code in front of another singleton is not trusted", async () => {
  const r = await check(X, { ...safe(3, 5), [Z]: { code: PLAIN } }); bad(r); assert.ok(r.ids.includes("multisigUnverified"));
});
test("another proxy that points at a real singleton is not trusted", async () => {
  const world = safe(3, 5); world[Y].code = PLAIN; bad(await check(X, world));
});
test("a fake multisig owned by one wallet is reported as that wallet", async () => {
  const r = await check(X, owned({ code: PLAIN, calls: { ...multisig(3, 5), ...addr("owner", WALLET) } })); assert.ok(r.ids.includes("singleKey"));
});
test("a real Safe is still accepted", async () => { const r = await check(X, safe(3, 5)); assert.equal(r.level, "ok"); assert.deepEqual(r.get("multisig").map((f) => [f.m, f.n]), [[3, 5]]); });
test("a real Safe with modules, or with modules we cannot read, is a caution", async () => {
  const r = await check(X, safe(3, 5, [WALLET])); bad(r); assert.equal(r.get("safeModules")[0].count, 1);
  const u = await check(X, safe(3, 5, null)); bad(u); assert.equal(u.get("safeModules")[0].count, null);
});

const beacon = (calls) => ({ [X]: { code: PLAIN, slots: { [SLOT.beacon]: Y } }, [Y]: { code: PLAIN, calls }, [Z]: { code: PLAIN + MINT } });
test("a beacon owned by one wallet is high risk, and its code is read", async () => {
  const r = await check(X, beacon({ ...addr("implementation", Z), ...addr("owner", WALLET) })); bad(r, "high");
  assert.ok(!r.ids.includes("noAdminFound")); assert.ok(r.ids.includes("canMint")); assert.equal(r.get("singleKey")[0].role, "beacon");
});
test("a beacon without a readable owner is a caution", async () => { const r = await check(X, beacon(addr("implementation", Z))); bad(r); assert.ok(!r.ids.includes("noAdminFound")); });
test("giving up ownership of a proxy does not prove it cannot change", async () => {
  bad(await check(X, { [X]: { code: PLAIN, slots: { [SLOT.impl]: Y }, calls: addr("owner", ZERO) }, [Y]: { code: PLAIN } }));
});

test("the code behind a clone is read", async () => {
  const r = await check(X, { [X]: { code: clone(Y) }, [Y]: { code: PLAIN + MINT + PAUSE + ROLES, name: "Real" } }); bad(r);
  for (const id of ["canMint", "canPause", "roles"]) assert.ok(r.ids.includes(id), id); assert.equal(r.name, "Real");
});
test("a clone with extra data, a clone of a clone, and a clone as implementation are followed", async () => {
  assert.ok((await check(X, { [X]: { code: clone(Y) + "beef" }, [Y]: { code: PLAIN + MINT } })).ids.includes("canMint"));
  assert.ok((await check(X, { [X]: { code: clone(Y) }, [Y]: { code: clone(Z) }, [Z]: { code: PLAIN + MINT } })).ids.includes("canMint"));
  assert.ok((await check(X, { [X]: { code: PLAIN, slots: { [SLOT.impl]: Y } }, [Y]: { code: clone(Z) }, [Z]: { code: PLAIN + MINT } })).ids.includes("canMint"));
});
test("clones that point at each other do not loop", async () => { await check(X, { [X]: { code: clone(Y) }, [Y]: { code: clone(X) } }); });
test("a harmless clone gets no warning", async () => { assert.equal((await check(X, { [X]: { code: clone(Y), verified: false }, [Y]: { code: PLAIN } })).level, "ok"); });

test("unverified code behind a verified proxy or clone is shown", async () => {
  const p = await check(X, { ...safe(3, 5), [X]: { code: PLAIN, slots: { [SLOT.impl]: at("d") }, calls: addr("owner", Y) }, [at("d")]: { code: PLAIN, verified: false } }); bad(p);
  assert.ok(p.ids.includes("verifiedFull")); assert.match(t.f.notVerified(p.get("notVerified")[0]), /^Logic contract 0x[dD]{4}…[dD]{4}: Source code is not verified/);
  bad(await check(X, { [X]: { code: clone(Y) }, [Y]: { code: PLAIN, verified: false } }));
});
test("a silent explorer for the code behind makes the check incomplete", async () => { bad(await check(X, { [X]: { code: clone(Y) }, [Y]: { code: PLAIN, verified: null } }), "unknown"); });

test("mint and pause stay a caution after ownership is given up", async () => {
  const r = await check(X, { [X]: { code: PLAIN + MINT + PAUSE, calls: addr("owner", ZERO) } }); bad(r);
  assert.equal(r.get("canMint")[0].who, "unknown"); assert.equal(r.get("canMint")[0].level, "warn"); assert.equal(r.get("canPause")[0].level, "warn");
  assert.equal(t.f.canMint(r.get("canMint")[0]), "Ownership is given up, but another address may still mint.");
});
