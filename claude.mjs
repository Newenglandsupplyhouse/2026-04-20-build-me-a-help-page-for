// The finders' answers come from Claude (Anthropic) when ANTHROPIC_API_KEY is set.
// OpenAI ran out of credits on 2026-12-19 and every finder chat failed with HTTP 500, so
// Claude is now the first choice and OpenAI the second (server.mjs tries the other one when
// the first fails before any words reach the customer). AI_PROVIDER=openai puts OpenAI first.
import Anthropic from "@anthropic-ai/sdk";

export const DEFAULT_CLAUDE_MODEL = "claude-opus-5-5";

let client = null;
export function claudeClient() {
  if (!client) client = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY, maxRetries: 1 });
  return client;
}

export const claudeAvailable = () => Boolean(process.env.ANTHROPIC_API_KEY);
export const openaiAvailable = () => Boolean(process.env.OPENAI_API_KEY);

// Which engine answers first. Claude unless AI_PROVIDER=openai (or there is no Anthropic key).
export function providerOrder() {
  const openaiFirst = String(process.env.AI_PROVIDER || "").trim().toLowerCase() === "openai";
  const order = openaiFirst ? ["openai", "claude"] : ["claude", "openai"];
  return order.filter((p) => (p === "claude" ? claudeAvailable() : openaiAvailable()));
}

// The first candidate that names a Claude model; the saved finder config still names an
// OpenAI model, which only the OpenAI path reads.
export function claudeModel(...candidates) {
  for (const c of [...candidates, process.env.ANTHROPIC_MODEL]) {
    const m = String(c || "").trim();
    if (/^claude-[a-z0-9.-]+$/i.test(m)) return m;
  }
  return DEFAULT_CLAUDE_MODEL;
}

// /admin stores OpenAI's reasoning levels (minimal|low|medium|high). Unknown values fall to "low",
// which is what the finders ran at on OpenAI: a catalog lookup is not a puzzle.
export function claudeEffort(value) {
  const v = String(value || "").trim().toLowerCase();
  return v === "medium" || v === "high" ? v : "low";
}

// Every Claude call asks for a server-side fallback model if the first one declines, so a
// customer's question isn't dropped by an over-cautious safety check.
const FALLBACK = { betas: ["server-side-fallback-2026-07-01"], fallbacks: "default" };

const IMAGE_TYPES = new Set(["image/jpeg", "image/png", "image/gif", "image/webp"]);

// "data:image/png;base64,AAAA" -> a Claude image block; null for anything Claude can't read.
export function imageBlock(dataUrl) {
  const m = /^data:(image\/[a-z0-9+.-]+);base64,([A-Za-z0-9+/=\s]+)$/i.exec(String(dataUrl || ""));
  if (!m) return null;
  const mediaType = m[1].toLowerCase().replace("image/jpg", "image/jpeg");
  if (!IMAGE_TYPES.has(mediaType)) return null;
  return { type: "image", source: { type: "base64", media_type: mediaType, data: m[2].replace(/\s+/g, "") } };
}

// The page's conversation [{ role, content, images? }] as Claude messages. Claude needs the
// first message to be the customer's and the last one too (it won't continue its own reply).
export function claudeMessages(conversation, { images = true } = {}) {
  const out = [];
  for (const m of Array.isArray(conversation) ? conversation : []) {
    const role = m?.role === "assistant" ? "assistant" : m?.role === "user" ? "user" : null;
    if (!role) continue;
    const text = String(m.content || "").trim();
    const pics = images && role === "user" && Array.isArray(m.images)
      ? m.images.slice(0, 3).map(imageBlock).filter(Boolean)
      : [];
    if (!text && !pics.length) continue;
    out.push({ role, content: [...pics, ...(text ? [{ type: "text", text }] : [])] });
  }
  while (out.length && out[0].role !== "user") out.shift();
  while (out.length && out[out.length - 1].role !== "user") out.pop();
  return out;
}

const textOf = (message) => (message?.content || [])
  .filter((b) => b.type === "text")
  .map((b) => b.text)
  .join("");

// Dollars per million tokens (input, cache read, cache write, output), to log what each answer
// costs against the monthly API credit. A model not listed logs tokens only.
const PRICES = {
  "claude-opus-5-5": [4, 0.2, 5, 20],
  "claude-sonnet-5-5": [2, 0.1, 2.5, 10],
  "claude-haiku-5-5": [0.1, 0.01, 0.125, 0.5]
};
function logUsage(model, used) {
  const p = PRICES[model];
  const cost = p
    ? (used.input * p[0] + used.cacheRead * p[1] + used.cacheWrite * p[2] + used.output * p[3]) / 1e6 + used.searches * 0.01
    : null;
  console.log(`claude usage ${model}: in ${used.input}, cache read ${used.cacheRead}, cache write ${used.cacheWrite}, out ${used.output}, searches ${used.searches}${cost === null ? "" : `, about $${cost.toFixed(4)}`}`);
}

const searched = (message) => (message?.content || []).some((b) => b.type === "server_tool_use");

// One finder answer. system: [stable instructions, ...this turn's notes]; the instructions are
// cached so each chat doesn't pay for the whole prompt again. onDelta streams the words as they
// come. Returns { text, usedWebSearch }.
export async function claudeAnswer({ instructions, notes = [], messages, effort = "low", webSearch = false, model, onDelta = null, signal } = {}) {
  if (!messages?.length) throw new Error("Nothing to answer.");
  const system = [
    { type: "text", text: String(instructions || ""), cache_control: { type: "ephemeral" } },
    ...notes.filter(Boolean).map((text) => ({ type: "text", text: String(text) }))
  ].filter((b) => b.text);
  const params = {
    model: claudeModel(model),
    max_tokens: 16000,
    system,
    messages,
    output_config: { effort: claudeEffort(effort) },
    ...FALLBACK,
    ...(webSearch ? { tools: [{ type: "web_search_20260318", name: "web_search", max_uses: 3 }] } : {})
  };
  let text = "";
  let usedWebSearch = false;
  const used = { input: 0, cacheRead: 0, cacheWrite: 0, output: 0, searches: 0 };
  // A web search can pause a long turn (stop_reason "pause_turn"); it is picked up where it stopped.
  for (let round = 0; round < 3; round += 1) {
    const stream = claudeClient().beta.messages.stream(params, { signal });
    if (onDelta) stream.on("text", (delta) => onDelta(delta));
    const message = await stream.finalMessage();
    text += textOf(message);
    usedWebSearch ||= searched(message);
    const u = message.usage || {};
    used.input += u.input_tokens || 0;
    used.cacheRead += u.cache_read_input_tokens || 0;
    used.cacheWrite += u.cache_creation_input_tokens || 0;
    used.output += u.output_tokens || 0;
    used.searches += u.server_tool_use?.web_search_requests || 0;
    if (message.stop_reason === "pause_turn") {
      params.messages = [...params.messages, { role: "assistant", content: message.content }];
      continue;
    }
    if (message.stop_reason === "refusal" && !text.trim()) {
      throw new Error(`Claude declined to answer (${message.stop_details?.category || "no category"}).`);
    }
    break;
  }
  logUsage(params.model, used);
  if (!text.trim()) throw new Error("Claude returned no text.");
  return { text, usedWebSearch };
}

// A short non-streaming call that must come back as JSON (photo and link readers).
// schema: a JSON schema for structured output, or null to read the first {...} in the reply.
export async function claudeJson({ system, content, schema = null, webSearch = false, timeoutMs = 20000, model } = {}) {
  const params = {
    model: claudeModel(model),
    max_tokens: 4000,
    system,
    messages: [{ role: "user", content }],
    output_config: { effort: "low", ...(schema ? { format: { type: "json_schema", schema } } : {}) },
    ...FALLBACK,
    ...(webSearch ? { tools: [{ type: "web_search_20260318", name: "web_search", max_uses: 2 }] } : {})
  };
  const message = await claudeClient().beta.messages.create(params, { signal: AbortSignal.timeout(timeoutMs) });
  return JSON.parse(textOf(message).match(/\{[\s\S]*\}/)?.[0] || "{}");
}
