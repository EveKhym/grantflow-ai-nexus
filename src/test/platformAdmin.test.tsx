import { act, renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { usePlatformAdmin } from "@/hooks/usePlatformAdmin";
import { supabase } from "@/integrations/supabase/client";

vi.mock("@/contexts/AuthContext", () => ({
  useAuth: () => ({ user: { id: "founder-id" } }),
}));

vi.mock("@/integrations/supabase/client", () => ({
  supabase: { from: vi.fn() },
}));

const maybeSingle = vi.fn();
const eq = vi.fn(() => ({ maybeSingle }));
const select = vi.fn(() => ({ eq }));

describe("platform admin access refresh", () => {
  beforeEach(() => {
    vi.mocked(supabase.from).mockReturnValue({ select } as never);
    maybeSingle.mockReset();
  });

  it("recognizes newly granted admin access without requiring a new account", async () => {
    maybeSingle
      .mockResolvedValueOnce({ data: null })
      .mockResolvedValueOnce({ data: { user_id: "founder-id" } });

    const { result } = renderHook(() => usePlatformAdmin());
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.isAdmin).toBe(false);

    await act(async () => { await result.current.refresh(); });
    expect(result.current.isAdmin).toBe(true);
  });
});
