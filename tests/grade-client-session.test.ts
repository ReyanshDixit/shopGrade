import { afterEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { GRADE_LEGACY_THREAD_KEY, GRADE_SESSION_EVENT, GRADE_SESSION_SIGNAL_KEY, readGradeOwner, resetGradeClientSession } from "@/lib/grade-client-session";

afterEach(() => vi.unstubAllGlobals());

describe("Grade browser account boundaries", () => {
  it("verifies the current server account without reading browser history", async () => {
    const fetcher = vi.fn().mockResolvedValue(new Response(JSON.stringify({ user: { id: "own-account" } }), { status: 200 }));
    vi.stubGlobal("fetch", fetcher);
    await expect(readGradeOwner()).resolves.toBe("own-account");
    expect(fetcher).toHaveBeenCalledWith("/api/auth/me", expect.objectContaining({ credentials: "same-origin", cache: "no-store" }));
    fetcher.mockResolvedValueOnce(new Response(null, { status: 401 }));
    await expect(readGradeOwner()).resolves.toBeNull();
    fetcher.mockResolvedValueOnce(new Response(null, { status: 503 }));
    await expect(readGradeOwner()).rejects.toThrow("Could not verify");
    fetcher.mockResolvedValueOnce(new Response(JSON.stringify({ user: {} }), { status: 200 }));
    await expect(readGradeOwner()).rejects.toThrow("Could not verify");
  });

  it("purges legacy private thread data and broadcasts only a reset signal", () => {
    const removeItem = vi.fn();
    const setItem = vi.fn();
    const dispatchEvent = vi.fn();
    vi.stubGlobal("window", { sessionStorage: { removeItem }, localStorage: { setItem }, dispatchEvent });
    resetGradeClientSession();
    expect(removeItem).toHaveBeenCalledExactlyOnceWith(GRADE_LEGACY_THREAD_KEY);
    expect(setItem).toHaveBeenCalledExactlyOnceWith(GRADE_SESSION_SIGNAL_KEY, expect.stringMatching(/^[a-f0-9-]{36}$/));
    expect(dispatchEvent.mock.calls[0]?.[0].type).toBe(GRADE_SESSION_EVENT);
  });

  it("does not restore or persist browser messages or automatically replay a forbidden request", () => {
    const source = readFileSync("src/components/store/assistant-chat.tsx", "utf8");
    expect(source).not.toContain("sessionStorage.setItem");
    expect(source).not.toContain("sessionStorage.getItem");
    expect(source).not.toContain("requestAgent()");
    expect(source).toContain("requestRef.current?.abort()");
    expect(source).toContain("readGradeOwner(controller.signal)");
    expect(source).toContain('window.addEventListener("storage", onStorage)');
    for (const path of ["auth-forms.tsx", "logout-button.tsx", "account-security.tsx"]) {
      expect(readFileSync(`src/components/store/${path}`, "utf8")).toContain("resetGradeClientSession()");
    }
  });
});
