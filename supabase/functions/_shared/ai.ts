// Lovable AI Gateway wrapper (decision D2). One forced tool call, bounded tokens, untrusted output.
export const AI_URL = "https://ai.gateway.lovable.dev/v1/chat/completions";
export const AI_MODEL = "google/gemini-2.5-flash";

export type ToolSpec = { name: string; description: string; parameters: Record<string, unknown> };

export class AiUnavailableError extends Error {}

export async function callTool<T>(
  { system, user, tool, apiKey = Deno.env.get("LOVABLE_API_KEY") ?? "", fetchFn = fetch, maxTokens = 2500 }:
  { system: string; user: string; tool: ToolSpec; apiKey?: string; fetchFn?: typeof fetch; maxTokens?: number },
): Promise<T> {
  if (!apiKey) throw new AiUnavailableError("LOVABLE_API_KEY is not configured");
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
