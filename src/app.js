import { formatUnits } from "viem";
import { CHAIN, QWAP, TOKENS, makeRpc, directCommand, assess, quote, toUnits, swapTx, approveTx, sendTx, balances, prepare, worst } from "./core.js";
import { validateAction } from "./agent.js";
import { t, LINKS } from "./copy.js";

const rpc = makeRpc();
const $ = (id) => document.getElementById(id);
const S = { provider: null, account: null, bal: null, plan: null, busy: false, planning: false, status: null, error: null, ack: false, history: [], seq: 0, faucet: null, thread: [], thinking: false, steps: [], quiet: false, why: false, copied: null };
const wallets = new Map();

// All text goes through textContent, so names from the explorer cannot inject HTML.
function h(tag, props = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v === null || v === undefined || v === false) continue;
    if (k.startsWith("on")) el.addEventListener(k.slice(2), v); else if (k === "class") el.className = v; else if (k === "checked" || k === "disabled") el[k] = v; else el.setAttribute(k, v);
  }
  el.append(...kids.flat().filter((x) => x !== null && x !== undefined && x !== false));
  return el;
}
const short = (a) => a.slice(0, 6) + "…" + a.slice(-4);
const link = (path, text) => h("a", { href: `${CHAIN.explorer}/${path}`, target: "_blank", rel: "noopener noreferrer" }, text);
function fmt(v, symbol, max = 6) {
  const s = formatUnits(v, TOKENS[symbol].decimals); let [i, d = ""] = s.split(".");
  const cut = d.slice(0, max).replace(/0+$/, "");
  if (i === "0" && !cut && v > 0n) return "<" + "0.000001";
  i = i.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  return i + (cut ? "." + cut : "");
}

/* The shield: one ring per finding, worst ones outermost. */
const COLOR = { ok: "var(--ok)", info: "var(--quiet)", warn: "var(--warn)", high: "var(--high)", unknown: "var(--quiet)" };
function shield(levels, level, loading) {
  const NS = "http://www.w3.org/2000/svg", svg = document.createElementNS(NS, "svg");
  svg.setAttribute("viewBox", "0 0 200 200"); svg.setAttribute("aria-hidden", "true"); svg.setAttribute("class", "shield" + (loading ? " loading" : ""));
  const order = { high: 0, unknown: 1, warn: 2, info: 3, ok: 4 };
  const rings = (loading || !levels.length ? Array(6).fill("info") : [...levels].sort((a, b) => order[a] - order[b])).slice(0, 9);
  const step = 62 / rings.length;
  const circle = (r, a) => { const c = document.createElementNS(NS, "circle"); c.setAttribute("cx", 100); c.setAttribute("cy", 100); c.setAttribute("r", r); for (const k in a) c.setAttribute(k, a[k]); svg.append(c); return c; };
  rings.forEach((l, i) => { const r = 94 - i * step - step / 2; const wrap = Math.max(5, r / 9);
    const c = circle(r, { fill: "none", "stroke-width": Math.max(3, step - 2.5), "stroke-dasharray": `${wrap} 1.6` }); c.style.stroke = COLOR[l]; c.style.setProperty("--i", i); });
  const boss = circle(24, {}); boss.style.fill = loading || !levels.length ? "var(--ink)" : COLOR[level];
  const dot = circle(7, {}); dot.style.fill = "var(--paper)";
  return svg;
}

const finding = (f) => h("li", { class: "f " + f.level }, h("span", { class: "tick", "aria-hidden": "true" }), h("span", {}, t.f[f.id](f)));
const ORDER = { high: 0, unknown: 1, warn: 2, info: 3, ok: 4 };
function copyButton(address) {
  return h("button", { type: "button", class: "copy", "aria-label": `${t.copy} ${address}`, onclick: async () => {
    try { await navigator.clipboard.writeText(address); } catch { return; }
    S.copied = address; render(); setTimeout(() => { if (S.copied === address) { S.copied = null; render(); } }, 1600);
  } }, S.copied === address ? t.copied : t.copy);
}
function reportBlock(r) {
  const ctl = r.controllers.find((c) => c.type !== "renounced");
  const title = r.token ? `${r.token.name} (${r.token.symbol})` : r.label || r.name || t.address;
  const facts = [r.token && h("span", { class: r.token.listed ? "tag" : "tag odd" }, r.token.listed ? t.testToken : t.unlisted),
    r.name && h("span", {}, `${t.contractName}: ${r.name}`),
    ctl && h("span", {}, t.controller + " ", h("span", { class: "mono" }, link("address/" + ctl.address, short(ctl.address))))].filter(Boolean);
  return h("section", { class: "report" },
    h("h3", {}, title, " ", h("span", { class: "mono" }, link("address/" + r.address, short(r.address)))),
    facts.length ? h("p", { class: "ctl" }, facts) : null,
    h("ul", {}, [...r.findings].sort((x, y) => ORDER[x.level] - ORDER[y.level]).map(finding)));
}
function whyBlock(p) {
  const seen = new Set();
  const items = p.reports.flatMap((r) => r.findings).filter((f) => f.level === p.level && ORDER[f.level] < 3)
    .map((f) => ({ level: f.level, text: t.w[f.id]?.(f) })).filter((x) => x.text && !seen.has(x.text) && seen.add(x.text));
  return h("details", { class: "why", open: S.why ? "open" : null, ontoggle: (e) => { S.why = e.currentTarget.open; } }, h("summary", {}, t.why),
    h("p", {}, t.whyIntro),
    items.length ? h("h4", {}, t.whySet) : h("p", {}, t.whyNone),
    items.length ? h("ul", {}, items.map((x) => h("li", { class: "f " + x.level }, h("span", { class: "tick", "aria-hidden": "true" }), h("span", {}, x.text)))) : null,
    h("dl", {}, t.whyScale.map(([k, v]) => h("div", {}, h("dt", {}, k), h("dd", {}, v)))));
}
function stamp(p) {
  const r = p.reports.find((x) => x.block); if (!r) return null;
  const when = new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeStyle: "short" }).format(r.time);
  return h("p", { class: "stamp" }, `${t.checkedAt} ${r.block.toLocaleString("en-US")}, ${when}. ${t.later}`);
}
function nextSteps() {
  const p = S.plan; if (!p || p.done || S.planning || S.busy || S.thinking) return null;
  const listed = p.type === "check" && Object.values(TOKENS).find((x) => x.address === p.address)?.symbol, chips = [];
  if (listed) chips.push([listed === "USDC" ? t.next.cmpUsdt : t.next.cmpUsdc, t.next.cmpText]);
  chips.push([p.type === "check" ? t.next.safer : t.next.why], [t.next.simple]);
  const asked = new Set(S.thread.filter((m) => m.kind === "user").map((m) => m.text));
  const left = chips.filter(([label, text]) => !asked.has(text || label));
  return left.length ? h("div", { class: "next" }, left.map(([label, text]) => h("button", { type: "button", onclick: () => submit(text || label) }, label))) : null;
}
function example() {
  return h("section", { class: "sample", "aria-label": t.exTitle }, h("p", { class: "muted" }, t.exTitle),
    h("div", { class: "samplecard" }, h("p", { class: "strip" }, t.exLevel), h("div", { class: "body" }, h("h3", {}, t.exName),
      h("ul", {}, t.exLines.map(([l, x]) => h("li", { class: "f " + l }, h("span", { class: "tick", "aria-hidden": "true" }), h("span", {}, x)))),
      h("button", { type: "button", class: "text", disabled: S.planning || S.thinking, onclick: () => submit(TOKENS.USDC.address) }, t.exRun))));
}
function openPrivacy() {
  const d = $("dlg"); d.className = "wide";
  d.replaceChildren(h("h2", {}, t.privacyTitle), ...t.privacyText.map((x) => h("p", {}, x)), h("button", { type: "button", onclick: () => d.close() }, t.close)); d.showModal();
}

function render() {
  document.title = "Buckler · " + t.title;
  for (const el of document.querySelectorAll("[data-t]")) el.textContent = t[el.dataset.t];
  $("cmd").placeholder = t.ph;
  const busy = S.planning || S.busy || S.thinking;
  $("go").textContent = busy ? t.working : t.go; $("go").disabled = busy;
  $("new").hidden = !S.thread.length; $("new").disabled = busy;
  $("hero").hidden = S.thread.length > 0;
  $("connect").textContent = S.account ? short(S.account) : t.connect; $("connect").disabled = S.busy;
  $("connect").title = S.account ? t.disconnect : "";
  $("examples").replaceChildren(...t.ex.map((c) => h("button", { type: "button", disabled: busy, onclick: () => submit(c) }, c)));
  $("bal").replaceChildren(S.account
    ? h("dl", {}, Object.keys(TOKENS).map((s) => h("div", {}, h("dt", {}, s), h("dd", {}, S.bal && S.bal[s] !== null ? fmt(S.bal[s], s, 4) : "–"))))
    : h("p", { class: "muted" }, t.noWallet));
  $("sample").replaceChildren(example());
  const ext = (url, text) => (/^(https:|mailto:)/.test(url) ? h("a", { href: url, target: "_blank", rel: "noopener noreferrer" }, text) : null);
  $("links").replaceChildren(...[h("button", { type: "button", class: "text", onclick: openPrivacy }, t.links.privacy), ext(LINKS.github, t.links.github), ext(LINKS.contact, t.links.contact), LINKS.team ? h("span", {}, LINKS.team) : null].filter(Boolean));
  renderFaucet();
  $("hist").replaceChildren(S.history.length ? h("ul", {}, S.history.map((x) => h("li", {}, h("span", {}, x.text), h("span", { class: "muted" }, t.s[x.state] || t.e[x.state]), link("tx/" + x.hash, t.view)))) : h("p", { class: "muted" }, t.noActivity));
  $("notice").textContent = S.error ? t.e[S.error] : ""; $("notice").hidden = !S.error;
  renderPlan();
}
function renderFaucet() {
  const f = S.faucet;
  const note = f && { waiting: t.fWaiting, blocked: t.fBlocked, arrived: f.got ? t.fArrived.replace("{n}", fmt(f.got, "QMS", 4)) : "" }[f.state];
  $("faucet").replaceChildren(
    h("p", { class: "muted" }, S.account ? t.fHow : t.fConnect),
    S.account ? h("button", { type: "button", class: "second", onclick: openFaucet }, t.fButton)
      : h("a", { class: "fa", href: CHAIN.faucet, target: "_blank", rel: "noopener noreferrer" }, t.fOpen),
    ...(note ? [h("p", { class: "fnote " + f.state, role: "status" }, note)] : []));
}
// The official faucet has its own bot check, so it opens in its own tab. We only copy the address and watch the balance.
function openFaucet() {
  const account = S.account; if (!account) return;
  const from = S.bal?.QMS ?? null, run = { account, from, state: "waiting", until: Date.now() + 20 * 60000 };
  const copied = navigator.clipboard?.writeText(account) ?? Promise.reject();
  window.open(CHAIN.faucet, "_blank", "noopener,noreferrer");
  S.faucet = run; render();
  copied.catch(() => { if (S.faucet === run && run.state === "waiting") { run.state = "blocked"; render(); } });
  watchFaucet(run);
}
async function watchFaucet(run) {
  while (S.faucet === run && S.account === run.account && Date.now() < run.until) {
    try {
      const now = BigInt(await rpc.call("eth_getBalance", [run.account, "latest"]));
      if (run.from === null) run.from = now;
      if (now > run.from && S.faucet === run) { run.got = now - run.from; run.state = "arrived"; if (S.bal) S.bal.QMS = now; render(); return refresh(); }
    } catch {}
    await sleep(6000);
  }
  if (S.faucet === run) { S.faucet = null; render(); }
}
const planTitle = (p) => (p.type === "swap" ? `${fmt(p.amountIn, p.from)} ${p.from} → ${p.to}` : p.type === "send" ? `${fmt(p.amountIn, p.token)} ${p.token} → ${short(p.toAddr)}` : `${t.check} ${short(p.address)}`);
function renderPlan() {
  const p = S.plan, levels = p ? p.reports.flatMap((r) => r.findings.map((f) => f.level)) : [];
  $("dial").replaceChildren(shield(levels, p?.level, S.planning || S.thinking));
  const nodes = S.thread.map((m) => {
    if (m.kind === "user") return h("div", { class: "msg user" }, h("span", { class: "sr" }, t.you + ": "), m.text);
    if (m.kind === "plan") return m.plan === p ? h("div", { class: "card", id: "plan" }) : h("p", { class: "old" }, `${t.replaced}: ${planTitle(m.plan)} (${t.level[m.plan.level]})`);
    return h("div", { class: "msg bot" }, m.steps?.length ? h("ul", { class: "steps" }, m.steps.map((x) => h("li", {}, x))) : null, m.text ? h("p", {}, m.text) : null, m.pending ? h("p", { class: "muted" }, t.thinking) : null);
  });
  if (S.planning) nodes.push(h("div", { class: "msg bot" }, S.steps.length ? h("ul", { class: "steps" }, S.steps.map((x) => h("li", {}, x))) : null, h("p", { class: "muted" }, S.quiet ? t.building : t.checking)));
  const more = nextSteps(); if (more) nodes.push(more);
  $("thread").replaceChildren(...nodes);
  const box = $("plan"); if (!box || !p) return;
  const row = (k, ...v) => h("div", {}, h("dt", {}, k), h("dd", {}, ...v));
  const rows = p.type === "swap" ? [row(t.pay, `${fmt(p.amountIn, p.from)} ${p.from}`), row(t.get, `${fmt(p.q.out, p.to)} ${p.to}`), row(t.min, `${fmt(p.q.minOut, p.to)} ${p.to}`), row(t.impact, (p.q.impactBps < 1 ? "<0.01" : (p.q.impactBps / 100).toFixed(2)) + "%"), row(t.via, "QWAP Router ", h("span", { class: "mono" }, link("address/" + QWAP.router, short(QWAP.router)))), row(t.approval, p.from === "QMS" ? t.approvalNone : `${fmt(p.amountIn, p.from)} ${p.from}, ${t.approvalExact}`), row(t.network, t.networkName)]
    : p.type === "send" ? [row(t.amount, `${fmt(p.amountIn, p.token)} ${p.token}`), row(t.to, h("span", { class: "mono wrap" }, p.toAddr), " ", copyButton(p.toAddr)), row(t.network, t.networkName)]
    : [row(t.address, h("span", { class: "mono wrap" }, p.address), " ", copyButton(p.address))];
  const spend = p.type === "swap" ? p.from : p.token;
  const lacking = S.account && S.bal && p.type !== "check" && S.bal[spend] !== null && (S.bal[spend] < p.amountIn || (spend === "QMS" && S.bal.QMS === p.amountIn));
  const needAck = p.level === "high" || p.level === "unknown";
  let action = null;
  if (p.type !== "check" && !p.done) {
    const label = !S.account ? t.needWallet : lacking ? (spend === "QMS" ? t.lowQms : t.low) : p.type === "swap" && p.from !== "QMS" ? t.approveSign : t.sign;
    action = h("div", { class: "act" },
      needAck && S.account && !lacking && h("label", { class: "ack" }, h("input", { type: "checkbox", checked: S.ack, disabled: S.busy, onchange: (e) => { S.ack = e.target.checked; renderPlan(); $("plan")?.querySelector("input")?.focus(); } }), t.ack),
      h("button", { type: "button", class: "primary", disabled: S.busy || (lacking && spend !== "QMS") || (S.account && !lacking && needAck && !S.ack), onclick: () => (!S.account ? connect() : lacking ? openFaucet() : execute()) }, label));
  }
  box.replaceChildren(
    h("div", { class: "verdict " + p.level }, h("h2", {}, t.level[p.level]), h("p", {}, t.levelSub[p.level === "info" ? "ok" : p.level])),
    h("h3", { class: "kind" }, t[p.type]), h("dl", { class: "facts" }, rows), ...p.reports.map(reportBlock), whyBlock(p), ...[stamp(p)].filter(Boolean),
    ...(action ? [action] : []),
    ...(S.status ? [h("p", { class: "status", role: "status" }, t.s[S.status], S.hash ? " " : "", S.hash ? link("tx/" + S.hash, t.view) : "")] : []));
}

/* ---------- Planning ---------- */
async function build(cmd) {
  const onProgress = (s) => { const x = t.prog[s]; if (S.planning && !S.quiet && !S.steps.includes(x)) { S.steps.push(x); render(); } };
  if (cmd.type === "check") { const r = await assess(rpc, cmd.address, { onProgress }); return { ...cmd, reports: [r], level: r.level }; }
  const symbol = cmd.type === "swap" ? cmd.from : cmd.token, amountIn = toUnits(cmd.amount, symbol);
  if (!amountIn) throw { key: "units" };
  const tokenReport = (s) => assess(rpc, TOKENS[s].address, { label: "Test " + s, onProgress });
  if (cmd.type === "swap") {
    const q = await quote(rpc, cmd.from, cmd.to, amountIn); if (!q) throw { key: "noQuote" }; onProgress("price");
    const reports = await Promise.all([...[cmd.to, cmd.from].filter((s) => s !== "QMS").map(tokenReport), assess(rpc, QWAP.router, { label: "QWAP Router" })]);
    if (q.impactBps >= 300) reports[0].findings.unshift({ id: "highImpact", level: q.impactBps >= 1500 ? "high" : "warn", pct: (q.impactBps / 100).toFixed(1) });
    return { ...cmd, amountIn, q, reports, level: worst(reports.flatMap((r) => r.findings.map((f) => f.level))) };
  }
  const to = await assess(rpc, cmd.to); to.label = t.to;
  if (to.kind === "contract") to.findings.unshift({ id: "toContract", level: "warn" });
  else {
    // For a recipient wallet the key note is background, not a reason to stop.
    to.findings = to.findings.filter((f) => !["explorerDown", "notVerified"].includes(f.id)).map((f) => (f.id === "keyExposed" ? { ...f, level: "info" } : f));
    if (S.account && S.account.toLowerCase() === cmd.to.toLowerCase()) to.findings.unshift({ id: "toSelf", level: "info" });
    else if (to.findings.some((f) => f.id === "keyNotSeen") && BigInt(await rpc.call("eth_getBalance", [cmd.to, "latest"])) === 0n) to.findings.unshift({ id: "newAddress", level: "warn" });
  }
  if (cmd.token === "QMS") to.findings.push({ id: "plainSend", level: "ok" });
  const reports = [to]; if (cmd.token !== "QMS") reports.push(await tokenReport(cmd.token));
  return { type: "send", token: cmd.token, toAddr: cmd.to, amount: cmd.amount, cmd, amountIn, reports, level: worst(reports.flatMap((r) => r.findings.map((f) => f.level))) };
}
const toEnd = () => requestAnimationFrame(() => $("end").scrollIntoView({ block: "end", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" }));
async function planFor(cmd, note = null, quiet = false) {
  const seq = ++S.seq; S.steps = []; S.quiet = quiet; S.why = false; S.planning = true; S.error = null; S.plan = null; S.status = null; S.hash = null; S.ack = false; render();
  try { const plan = await build(cmd); if (seq !== S.seq) return; plan.cmd = cmd; plan.at = Date.now(); S.plan = plan; S.error = note; S.thread.push({ kind: "plan", plan }); }
  catch (e) { if (seq === S.seq) S.error = e.key || "network"; }
  if (seq === S.seq) { S.planning = false; render(); toEnd(); }
}

/* ---------- Agent ---------- */
// What the model hears back about cards, so follow-up questions make sense.
const history = () => S.thread.filter((m) => m.kind !== "plan" && m.text && !m.pending).slice(-12).map((m) => ({ role: m.kind === "user" ? "user" : "assistant", text: m.text }));
async function ask() {
  const seq = ++S.seq, bot = { kind: "bot", text: "", steps: [], pending: true };
  const body = { messages: history(), account: S.account, card: S.plan && { type: S.plan.type, level: S.plan.level, detail: planTitle(S.plan).replace("→", "to").replace("…", "..") + (S.plan.done ? ", already submitted by the person" : ", not signed") } };
  S.thread.push(bot); S.thinking = true; S.error = null; render(); toEnd();
  let result = null, error = null;
  try {
    const res = await fetch("/api/agent", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body), signal: AbortSignal.timeout(60000) });
    if (!res.ok || !res.body) { const j = await res.json().catch(() => ({})); throw { key: j.error === "visitor" ? "agentVisitor" : res.status === 429 ? "agentBusy" : j.error === "budget" ? "agentBudget" : "agentDown" }; }
    const reader = res.body.pipeThrough(new TextDecoderStream()).getReader(); let buf = "";
    for (;;) {
      const { value, done } = await reader.read(); if (value) buf += value;
      const lines = buf.split("\n"); buf = done ? "" : lines.pop();
      for (const l of lines) { if (!l.trim()) continue; const o = JSON.parse(l); if (o.step) { bot.steps.push(String(o.step).slice(0, 80)); if (seq === S.seq) render(); } else if (o.done) result = o; else if (o.error) throw { key: "agentDown" }; }
      if (done) break;
    }
    if (!result) throw { key: "agentDown" };
  } catch (e) { error = e.key || "agentDown"; }
  if (seq !== S.seq) return;
  bot.pending = false; S.thinking = false;
  if (error) { if (!bot.steps.length) S.thread.splice(S.thread.indexOf(bot), 1); S.error = error; render(); return toEnd(); }
  // The card comes first and the agent's short comment goes under it.
  const text = String(result.text || "").replace(/\*\*/g, "").slice(0, 3000), act = result.action;
  if (act) {
    // Never trust the reply: check the proposal again here, then rebuild it from live chain data.
    let cmd = null;
    try {
      const typed = S.thread.filter((m) => m.kind === "user").map((m) => m.text);
      cmd = act.type === "check" ? directCommand(String(act.address)) : validateAction(act.type === "swap" ? { action: "swap", amount: act.amount, from: act.from, to_token: act.to } : { action: "send", amount: act.amount, from: act.token, recipient: act.to }, typed);
    } catch { S.error = "agentDown"; }
    if (cmd) await planFor(cmd, null, true);
    if (text) S.thread.push({ kind: "bot", text });
  } else bot.text = text;
  render(); toEnd();
}
async function submit(value) {
  if (S.busy || S.planning || S.thinking) return;
  const text = String(value ?? $("cmd").value).trim().slice(0, 800);
  if (!text) { S.error = "empty"; render(); return $("cmd").focus(); }
  $("cmd").value = ""; S.thread.push({ kind: "user", text });
  const direct = directCommand(text);
  if (!direct) return ask();
  await planFor(direct);
}

/* ---------- Wallet ---------- */
window.addEventListener("eip6963:announceProvider", (e) => { if (e.detail?.info?.uuid) wallets.set(e.detail.info.uuid, { name: e.detail.info.name, provider: e.detail.provider }); });
window.dispatchEvent(new Event("eip6963:requestProvider"));
const req = (method, params) => S.provider.request(params ? { method, params } : { method });
async function connect() {
  if (S.account) { S.account = null; S.bal = null; S.provider = null; S.faucet = null; return render(); }
  const list = [...wallets.values()]; if (!list.length && window.ethereum) list.push({ name: "Wallet", provider: window.ethereum });
  if (list.length === 1) return useWallet(list[0].provider);
  const d = $("dlg"); d.className = "";
  d.replaceChildren(h("h2", {}, t.choose), ...(list.length ? list.map((w) => h("button", { type: "button", onclick: () => { d.close(); useWallet(w.provider); } }, String(w.name).slice(0, 40))) : [h("p", {}, t.installWallet)]), h("button", { type: "button", class: "quiet", onclick: () => d.close() }, t.close));
  d.showModal();
}
async function useWallet(provider) {
  S.provider = provider; S.error = null;
  try {
    const [a] = await req("eth_requestAccounts"); if (!a) throw { code: 4001 };
    S.account = a; await ensureChain();
    if (!provider.__buckler) { try { provider.__buckler = true; } catch {} provider.on?.("accountsChanged", (x) => { if (S.provider !== provider) return; S.account = x[0] || null; S.bal = null; S.faucet = null; S.ack = false; render(); refresh(); }); }
  } catch (e) { S.error = e.key || (e.code === 4001 ? "rejected" : "wallet"); }
  render(); refresh();
}
async function ensureChain() {
  if (BigInt(await req("eth_chainId")) === BigInt(CHAIN.id)) return;
  try { await req("wallet_switchEthereumChain", [{ chainId: CHAIN.hex }]); }
  catch (e) {
    if (e.code === 4001) throw e;
    await req("wallet_addEthereumChain", [{ chainId: CHAIN.hex, chainName: CHAIN.name, nativeCurrency: { name: "QMS", symbol: "QMS", decimals: 18 }, rpcUrls: [CHAIN.rpc], blockExplorerUrls: [CHAIN.explorer] }]);
  }
  if (BigInt(await req("eth_chainId")) !== BigInt(CHAIN.id)) throw { key: "chain" };
}
async function refresh() {
  const a = S.account; if (!a) return;
  try { const b = await balances(rpc, a); if (S.account === a) { S.bal = b; render(); } } catch {}
}

/* ---------- Signing ---------- */
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const say = (s) => { S.status = s; render(); };
async function receipt(hash, tries = 60) {
  for (let i = 0; i < tries; i++) { const r = await rpc.call("eth_getTransactionReceipt", [hash]).catch(() => null); if (r) return r; await sleep(3000); }
  return null;
}
async function submitTx(tx, account) {
  let ready;
  try { ready = await prepare(rpc, tx, account); } catch (e) { throw { key: e.reverted ? "dry" : /insufficient/i.test(e.message) ? "dry" : "network" }; }
  const [now] = await req("eth_accounts"); if (!now || now.toLowerCase() !== account.toLowerCase()) throw { key: "account" };
  await ensureChain();
  say(tx.approve ? "approving" : "signing");
  const { approve, ...clean } = ready;
  return req("eth_sendTransaction", [clean]);
}
async function execute() {
  const p = S.plan, account = S.account; if (!p || S.busy) return;
  if (Date.now() - p.at > 120000) return planFor(p.cmd, "stale");
  S.busy = true; S.error = null; S.hash = null; say("dry"); let item = null;
  try {
    await ensureChain();
    let tx;
    if (p.type === "swap") {
      if (p.from !== "QMS") {
        const allowed = await rpc.read(TOKENS[p.from].address, "allowance", [account, QWAP.router]);
        if (allowed === undefined || allowed < p.amountIn) {
          const ah = await submitTx({ ...approveTx(p.from, p.amountIn), approve: true }, account);
          S.hash = ah; say("approveWait");
          const r = await receipt(ah); if (!r) { say("slow"); return; } if (BigInt(r.status) !== 1n) throw { key: "failed" };
          S.hash = null; say("dry");
        }
      }
      const q = await quote(rpc, p.from, p.to, p.amountIn); if (!q) throw { key: "noQuote" };
      if (q.out < p.q.minOut) { S.busy = false; return planFor(p.cmd, "moved"); }
      tx = swapTx({ ...p, path: p.q.path, minOut: p.q.minOut, account });
    } else tx = sendTx(p.token, p.toAddr, p.amountIn);
    const hash = await submitTx(tx, account);
    p.done = true; S.hash = hash;
    item = { hash, state: "sent", text: p.type === "swap" ? `${fmt(p.amountIn, p.from)} ${p.from} → ${p.to}` : `${fmt(p.amountIn, p.token)} ${p.token} → ${short(p.toAddr)}` };
    S.history.unshift(item); const step = (s) => { item.state = s; say(s); };
    step("sent");
    const r = await receipt(hash); if (!r) return step("slow");
    if (BigInt(r.status) !== 1n) throw { key: "failed" };
    step("confirmed"); refresh();
    for (let i = 0; i < 60; i++) {
      const f = await rpc.call("eth_getBlockByNumber", ["finalized", false]).catch(() => null);
      if (f && BigInt(f.number) >= BigInt(r.blockNumber)) {
        const again = await rpc.call("eth_getTransactionReceipt", [hash]).catch(() => null);
        if (again && BigInt(again.blockNumber) <= BigInt(f.number)) return step("final");
      }
      await sleep(3000);
    }
    step("slow");
  } catch (e) {
    S.status = null; S.error = e.key || (e.code === 4001 ? "rejected" : e.reverted === undefined ? "wallet" : "network"); if (item) item.state = S.error;
  } finally { S.busy = false; render(); }
}

$("form").addEventListener("submit", (e) => { e.preventDefault(); submit(); });
$("cmd").addEventListener("keydown", (e) => { if (e.key === "Enter" && !e.shiftKey && !e.isComposing) { e.preventDefault(); submit(); } });
$("new").addEventListener("click", () => { S.seq++; Object.assign(S, { thread: [], plan: null, error: null, status: null, hash: null, ack: false }); render(); $("cmd").focus(); });
$("connect").addEventListener("click", connect);
setInterval(() => { if (!document.hidden && !S.busy) refresh(); }, 20000);
render();
