# Buckler

**Ask before you sign.** Buckler is an AI agent for QMS Testnet. Ask it in plain English who controls a contract, what a transaction did, or to prepare a swap. It reads the chain, explains the risk and leaves the signature to your wallet.

A buckler is a small round shield.

## What works

- An AI agent that chooses its own steps: checks contracts, reads balances, gets quotes, looks up transactions and prepares one action
- Direct commands that skip the model: `swap 1 QMS to USDC`, `send 1 QMS to 0x…`, or just a contract address
- Swaps through QWAP, with 1% slippage protection and token approvals for the exact amount only
- Control checks: owner, upgrade admin, multisig threshold, mint, pause and role functions, verified source
- Quantum exposure: shows whether a controlling wallet's public key is already visible on QMS
- Faucet helper: copies your address, opens the official QMS faucet and tells you when the test QMS arrives
- A dry run before every signature
- Tracks each transaction to QMS finality, not just block inclusion

If the network cannot be read, the result is "Check incomplete", never "No risk found".

## How the agent is kept safe

- The model never builds a transaction. It proposes an action, and fixed code checks it on the server and again in the browser, then rebuilds it from live chain data.
- Fixed rules set the risk level. The model can only explain it.
- A transfer is refused unless the person typed the recipient address in the chat.
- Contract names and transaction data are treated as untrusted.
- Every transaction still needs a dry run and a signature in the person's own wallet.
- Requests are limited per visitor, and model spending has a daily cap per visitor, plus a daily and a monthly cap for everyone. The money is set aside before the model runs, so parallel or dropped requests are still counted.

## How the risk level is set

The most serious finding decides the result. The app shows the rule under "Why this rating?".

| Result | When |
| --- | --- |
| High risk | One wallet can mint, pause or replace the code, anyone can mint, or a swap moves the price by 15% or more |
| Check incomplete | The network or QMSScan did not answer |
| Be careful | For example a visible controller key, unverified code, a copied token symbol, a mint or pause function, a multisig we could not verify, or a multisig with modules |
| No risk found | None of the rules matched |

The code behind a proxy, a beacon or an EIP-1167 clone is checked too, and so is its verified source. A multisig counts as one only when its code matches an official Safe release (1.1.1, 1.3.0, 1.4.1 or 1.5.0).

Who can mint is tested with read-only calls. A partial source match is shown as partial, never as full. Verified source means the code can be read, not that it is safe.

## Limits

- The model can be wrong. This is not an audit.
- It recognises common control patterns. Custom admin logic can be missed.
- "Not visible" covers QMS only. The same key may be exposed on another chain.
- The QWAP and token addresses in `src/core.js` were checked on 2026-12-27. Re-check them after a testnet reset.

## Run

```
npm install
npm test
npm run build
```

The site is one file, `dist/index.html`. The agent is a Netlify Function in `netlify/functions/agent.mjs` and uses Netlify AI Gateway, so it needs no API key there. `AGENT_MONTHLY_USD` changes the spending cap (default 0.5).

## Next

1. Alerts when a contract's controller changes
2. Check summaries recorded on QMS

Built by Ferhat_N and Melkor. Contact: [@Salimalitiko7](https://x.com/Salimalitiko7). Live at https://buckler-qms.netlify.app

QMS Testnet: chain ID 19480. Buckler is independent and not an official QMS product.
