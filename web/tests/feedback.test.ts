import { afterEach, describe, expect, it, vi } from "vitest";
import { commentBody, fileNote, screenOf, testerId } from "@/feedback/github";

describe("the ✎ button's notes", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("gives each person a stable tester ID that isn't their account ID", () => {
    expect(testerId("user-abc")).toBe(testerId("user-abc"));
    expect(testerId("user-abc")).not.toBe(testerId("user-abd"));
    expect(testerId("user-abc")).toMatch(/^[0-9a-f]{8}$/);
  });

  it("names the screen without the club's ID", () => {
    expect(screenOf("/clubs/3f2a9c1e-5b7d-4e8a-9c21-7d4e5f6a8b90/company/COST/sell?x=1")).toBe("/clubs/:id/company/COST/sell");
    expect(screenOf("/clubs/Kq2b7w3m9paXyZ12345678/board")).toBe("/clubs/:id/board");
  });

  it("quotes the note, can't ping anyone, and keeps the snapshot in a code block", () => {
    const body = commentBody({ tester: "ab12cd34", note: "hey @jkeltner\nsecond line", screen: "/clubs/:id/board", context: ["role: player `x`"], at: new Date("2026-11-28T19:05:00Z") });
    expect(body).toContain("**/clubs/:id/board** · 19:05 UTC");
    expect(body).toContain("> hey @​jkeltner\n> second line");
    expect(body).toContain("role: player 'x'");
    expect(body).not.toMatch(/@jkeltner/);
  });

  function fakeGitHub(open: { number: number; title: string; labels: { name: string }[] }[]) {
    const calls: { url: string; method: string; body?: unknown }[] = [];
    vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
      const method = init?.method ?? "GET";
      calls.push({ url, method, body: init?.body ? JSON.parse(String(init.body)) : undefined });
      if (method === "GET") return new Response(JSON.stringify(open));
      if (url.endsWith("/issues")) return new Response(JSON.stringify({ number: 99 }), { status: 201 });
      return new Response("{}", { status: 201 });
    });
    return calls;
  }
  const note = { tester: "ab12cd34", note: "confusing", screen: "/clubs/:id/board", context: [], at: new Date("2026-11-28T19:05:00Z") };

  it("adds to the tester's issue for the day while the review hasn't read it", async () => {
    const calls = fakeGitHub([{ number: 41, title: "Playtest notes: tester ab12cd34, 2026-11-28", labels: [{ name: "playtest-feedback" }] }]);
    expect(await fileNote(note, "t")).toBe(41);
    expect(calls.map((c) => c.method)).toEqual(["GET", "POST"]);
    expect(calls[1].url).toMatch(/\/issues\/41\/comments$/);
  });

  it("starts a new issue once the day's issue has been reviewed", async () => {
    const calls = fakeGitHub([{ number: 41, title: "Playtest notes: tester ab12cd34, 2026-11-28", labels: [{ name: "playtest-feedback" }, { name: "reviewed" }] }]);
    expect(await fileNote(note, "t")).toBe(99);
    expect(calls[1].body).toMatchObject({ title: "Playtest notes: tester ab12cd34, 2026-11-28", labels: ["playtest-feedback"] });
    expect(calls[2].url).toMatch(/\/issues\/99\/comments$/);
  });

  it("refuses without a token, so the app keeps the note instead", async () => {
    await expect(fileNote(note, "")).rejects.toThrow(/GITHUB_TOKEN/);
  });
});
