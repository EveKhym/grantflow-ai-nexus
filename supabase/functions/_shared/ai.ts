// AI provider wrapper. One forced tool call, bounded tokens, untrusted output. Server-side only: keys never reach the browser.
// Provider-independent: any OpenAI-compatible chat-completions endpoint.
//   Default (decision D2): Lovable AI Gateway with LOVABLE_API_KEY (auto-provisioned in Lovable Cloud).
//   Override: AI_BASE_URL (https, e.g. https://api.openai.com/v1 or another gateway) + AI_API_KEY, both secrets.
//   AI_MODEL picks the model for every feature; AI_MODEL_DRAFTING overrides it for long-form drafting.
// Cost controls stay in the database (claim_ai_budget: per-feature caps, per-plan allowance, global daily cap).
export type AiConfig = { provider: "lovable" | "custom"; url: string; apiKey: string; model: string; draftingModel: string };

export function aiConfig(env: (k: string) => string | undefined = (k) => Deno.env.get(k)): AiConfig {
  const base = (env("AI_BASE_URL") ?? "").trim().replace(/\/+$/, "");
  const custom = base !== "" && /^https:\/\/[a-z0-9.-]+(:\d+)?(\/[\w.-]+)*$/i.test(base) && !!env("AI_API_KEY");
  const model = (env("AI_MODEL") ?? "").trim() || "google/gemini-2.5-flash";
  return {
    provider: custom ? "custom" : "lovable",
    url: custom ? `${base}/chat/completions` : "https://ai.gateway.lovable.dev/v1/chat/completions",
    apiKey: (custom ? env("AI_API_KEY") : env("LOVABLE_API_KEY")) ?? "",
    model,
    draftingModel: (env("AI_MODEL_DRAFTING") ?? "").trim() || model,
  };
}

const CONFIG = aiConfig();
export const AI_URL = CONFIG.url;
export const AI_MODEL = CONFIG.model;
export const AI_DRAFTING_MODEL = CONFIG.draftingModel;
export const AI_PROVIDER = CONFIG.provider;
/** The key for the configured provider ("" when AI isn't set up; callers then fall back to rules only). */
export const aiApiKey = (): string => CONFIG.apiKey;
export const aiConfigured = (): boolean => CONFIG.apiKey !== "";

export type ToolSpec = { name: string; description: string; parameters: Record<string, unknown> };

export class AiUnavailableError extends Error {}

export async function callTool<T>(
  { system, user, tool, apiKey = aiApiKey(), fetchFn = fetch, maxTokens = 2500 }:
  { system: string; user: string; tool: ToolSpec; apiKey?: string; fetchFn?: typeof fetch; maxTokens?: number },
): Promise<T> {
  if (!apiKey) throw new AiUnavailableError("AI is not configured (LOVABLE_API_KEY, or AI_BASE_URL + AI_API_KEY)");
  const res = await fetchFn(AI_URL, {
    method: "POST",
    headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      model: AI_MODEL,
      max_tokens: maxTokens,
      messages: [{ role: "system", content: system }, { role: "user", content: user }],
      tools: [{ type: "function", function: tool }],
      tool_choice: { type: "function", function: { name: tool.name } },
    }),
  });
  if (res.status === 402 || res.status === 429) throw new AiUnavailableError(`AI gateway ${res.status} (credits or rate limit)`);
  if (!res.ok) throw new Error(`AI gateway ${res.status}: ${(await res.text()).slice(0, 300)}`);
  const body = await res.json();
  const args = body?.choices?.[0]?.message?.tool_calls?.[0]?.function?.arguments;
  if (typeof args !== "string") throw new Error("AI gateway returned no tool call");
  return JSON.parse(args) as T;
}
