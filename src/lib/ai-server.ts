import "server-only";

/**
 * Server-side AI client. Talks to any OpenAI-compatible chat API.
 * Defaults to Google Gemini; set AI_BASE_URL / AI_MODEL to use Groq, OpenAI, etc.
 * The key never reaches the browser.
 */

const BASE = (process.env.AI_BASE_URL || "https://generativelanguage.googleapis.com/v1beta/openai").replace(/\/$/, "");
const KEY = process.env.AI_API_KEY || process.env.GEMINI_API_KEY || "";
const MODELS = [process.env.AI_MODEL || "gemini-flash-latest", "gemini-3.8-flash", "gemini-3.6-flash"].filter(
  (m, i, a) => a.indexOf(m) === i,
);

export const aiConfigured = Boolean(KEY);

type ChatMessage = { role: "system" | "user" | "assistant"; content: string };

export class AIError extends Error {
  constructor(message: string, public status = 500) {
    super(message);
  }
}

async function call(model: string, messages: ChatMessage[], json: boolean) {
  const res = await fetch(`${BASE}/chat/completions`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${KEY}` },
    body: JSON.stringify({
      model,
      messages,
      temperature: 0.3,
      ...(json ? { response_format: { type: "json_object" } } : {}),
    }),
  });
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    return { ok: false as const, status: res.status, text };
  }
  const data = await res.json();
  const content: string = data?.choices?.[0]?.message?.content ?? "";
  return { ok: true as const, content };
}

/** Runs a chat completion, trying fallback models if the first isn't available. */
export async function complete(messages: ChatMessage[], json = false): Promise<string> {
  if (!aiConfigured) throw new AIError("AI isn't set up yet: add an AI_API_KEY in your hosting settings.", 503);
  let last = "";
  for (const model of MODELS) {
    let r = await call(model, messages, json);
    if (!r.ok && json && r.status === 400 && /response_format|json/i.test(r.text)) r = await call(model, messages, false);
    if (r.ok) return r.content;
    last = `${r.status} ${r.text.slice(0, 300)}`;
    if (r.status === 429) throw new AIError("The AI is busy right now (rate limit). Try again in a minute.", 429);
    if (r.status === 401 || r.status === 403) throw new AIError("The AI key was rejected. Check AI_API_KEY.", 502);
    if (r.status !== 404 && r.status !== 400) break; // only fall back when the model name is the problem
  }
  console.error("[ai] request failed:", last);
  throw new AIError("The AI request failed. Please try again.", 502);
}

/** Like complete(), but parses a JSON object out of the reply. */
export async function completeJSON<T>(messages: ChatMessage[]): Promise<T> {
  const raw = await complete(messages, true);
  const cleaned = raw.trim().replace(/^```(?:json)?\s*/i, "").replace(/```$/, "").trim();
  const start = cleaned.indexOf("{");
  const end = cleaned.lastIndexOf("}");
  try {
    return JSON.parse(cleaned.slice(start, end + 1)) as T;
  } catch {
    console.error("[ai] bad JSON:", raw.slice(0, 500));
    throw new AIError("The AI returned something unexpected. Please try again.", 502);
  }
}
