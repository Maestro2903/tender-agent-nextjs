import { describe, expect, it } from "vitest";
import { clean, fingerprint } from "../src/agent/problems";

describe("problems", () => {
  it("keeps no password, key, email or query", () => {
    const s = clean("connect postgres://tender:hunter2@db.example:5432/x with sk-ant-abcdefgh12345 for a.b@c.in at /x?token=zzz Bearer abcdefghijk", 500);
    for (const x of ["hunter2", "abcdefgh12345", "a.b@c.in", "zzz", "abcdefghijk"]) expect(s).not.toContain(x);
    expect(s).toContain("db.example");
  });
  it("counts the same fault once, whatever it happened to", () => {
    expect(fingerprint("server", "GET /a", "Tender 123 failed")).toBe(fingerprint("server", "GET /a", "Tender 9 failed"));
    expect(fingerprint("server", "GET /a", "x")).not.toBe(fingerprint("server", "GET /b", "x"));
  });
});
