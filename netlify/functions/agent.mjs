import Anthropic from "@anthropic-ai/sdk";
import { getStore } from "@netlify/blobs";
import { makeRpc } from "../../src/core.js";
import { createHandler } from "../../src/endpoint.js";

// Netlify's free plan pauses the whole site when its credits run out, so the agent stops well before that.
// $1 of model use is 180 credits: $0.50 a month is about 90 of the 300 free credits.
export default createHandler({
  monthly: Number(process.env.AGENT_MONTHLY_USD || 0.5),
  openStore: () => getStore({ name: "agent-budget", consistency: "strong" }),
  makeClient: () => new Anthropic({ timeout: 25000, maxRetries: 1 }),
  isTimeout: (e) => e instanceof Anthropic.APIConnectionTimeoutError,
  makeRpc: () => makeRpc(),
  fetchFn: fetch,
});

export const config = { path: "/api/agent", method: "POST", rateLimit: { windowLimit: 12, windowSize: 60, aggregateBy: ["ip", "domain"] } };
