import { supabase } from "@/integrations/supabase/client";

/**
 * Calls an edge function and returns its JSON. On a non-2xx answer it throws an Error carrying the function's own
 * message ({ error: "..." }) instead of supabase-js's generic "Edge Function returned a non-2xx status code".
 */
export async function callFunction<T = Record<string, unknown>>(name: string, body: unknown): Promise<T> {
  const { data, error } = await supabase.functions.invoke(name, { body: body as Record<string, unknown> });
  if (error) {
    let message = error.message;
    const ctx = (error as { context?: unknown }).context;
    if (ctx instanceof Response) {
      try {
        const j = await ctx.clone().json();
        if (j && typeof j.error === "string") message = j.error;
      } catch { /* not JSON */ }
    }
    throw new Error(message);
  }
  return data as T;
}
