import { assertEquals } from "jsr:@std/assert@1";
import { aiConfig } from "./ai.ts";

const env = (m: Record<string, string>) => (k: string) => m[k];

Deno.test("defaults to the Lovable AI Gateway", () => {
  const c = aiConfig(env({ LOVABLE_API_KEY: "lk" }));
  assertEquals([c.provider, c.url, c.apiKey, c.model], ["lovable", "https://ai.gateway.lovable.dev/v1/chat/completions", "lk", "google/gemini-2.5-flash"]);
});

Deno.test("a custom OpenAI-compatible endpoint needs both an https base URL and a key", () => {
  const c = aiConfig(env({ AI_BASE_URL: "https://api.example.com/v1/", AI_API_KEY: "k", AI_MODEL: "m-1", AI_MODEL_DRAFTING: "m-2", LOVABLE_API_KEY: "lk" }));
  assertEquals([c.provider, c.url, c.apiKey, c.model, c.draftingModel], ["custom", "https://api.example.com/v1/chat/completions", "k", "m-1", "m-2"]);
  assertEquals(aiConfig(env({ AI_BASE_URL: "http://api.example.com/v1", AI_API_KEY: "k", LOVABLE_API_KEY: "lk" })).provider, "lovable", "plain http refused");
  assertEquals(aiConfig(env({ AI_BASE_URL: "https://api.example.com/v1", LOVABLE_API_KEY: "lk" })).provider, "lovable", "no key, no switch");
});

Deno.test("no key at all means AI is off (rules only)", () => {
  assertEquals(aiConfig(env({})).apiKey, "");
});
