import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { ALL, READY, covers, mayHear, needs, tidy, unheard, withLevel } from "../src/lib/access";
import { makeSession, readSession } from "../src/lib/auth";

const role = (id: string) => READY.find((r) => r.id === id)!.perms;

describe("access", () => {
  it("has a rule for every change the server offers", () => {
    const open: string[] = [];
    for (const f of readdirSync("server")) for (const [, method, path] of readFileSync(`server/${f}`, "utf8").matchAll(/\.(post|put|patch|delete)\("(\/api\/[^"]+)"/g)) {
      if (/^\/api\/(login|tick|helper)/.test(path)) continue; // these have their own check, before the gate
      if (needs(method.toUpperCase(), path.replace(/:\w+/g, "x")) === undefined) open.push(`${method} ${path}`);
    }
    expect(open).toEqual([]);
  });
  it("refuses a change nobody listed", () => expect(needs("POST", "/api/something-new")).toBeUndefined());
  it("asks for the right thing", () => {
    expect([["POST", "/api/bids/1/approve"], ["POST", "/api/tenders/1/decide"], ["POST", "/api/tenders/decide"], ["PUT", "/api/tenders/1/costs"], ["DELETE", "/api/tenders/1/read"], ["PATCH", "/api/tenders/1"], ["GET", "/api/backup"], ["HEAD", "/data/bids"], ["GET", "/company/docs/1"], ["POST", "/api/settings/models"], ["DELETE", "/api/roles/1"]].map(([m, p]) => needs(m, p)))
      .toEqual(["approve", "decide", "decide", "costs.edit", "read", "tenders.edit", "backup", "bids.see", "company.see", "settings.edit", "people"]);
  });
  it("keeps each ready-made role to its job", () => {
    expect(role("member")).not.toEqual(expect.arrayContaining(["approve"]));
    expect(role("member")).toEqual(expect.arrayContaining(["bids.edit", "decide", "settings.see"]));
    expect(["people", "backup", "settings.edit"].some((p) => role("manager").includes(p))).toBe(false);
    expect(role("viewer").filter((p) => p.endsWith(".edit"))).toEqual(["assistant.edit"]);
  });
  it("adds what a permission needs, and drops what is unknown", () => {
    expect(tidy(["approve", "nonsense"])).toEqual(expect.arrayContaining(["approve", "bids.edit", "bids.see", "tenders.see"]));
    expect(tidy(["assistant.edit"])).toEqual(expect.arrayContaining(["company.see", "products.see", "bids.see"]));
    expect(tidy(["nonsense"])).toEqual(["tenders.see"]);
  });
  it("takes away what depended on an area", () => {
    const p = withLevel(role("admin"), "bids", "none");
    for (const x of ["bids.see", "bids.edit", "approve", "assistant.edit"]) expect(p).not.toContain(x);
    expect(withLevel(role("admin"), "bids", "see")).not.toContain("approve");
  });
  it("compares two sets", () => expect([covers(role("admin"), role("member")), covers(role("member"), role("admin"))]).toEqual([true, false]));
  it("never trusts the role written in a staff cookie", async () => {
    const env = { SESSION_SECRET: "test-secret-for-this-file-only" } as unknown as Env;
    expect((await readSession(env, await makeSession(env, "A", "admin", { id: "p", version: 1 })))!.role).toBe("none");
  });
});

describe("who sees which notification", () => {
  const without = (...no: string[]) => ALL.filter((p) => !no.includes(p));
  it("keeps money, bids, runs and licences to the roles that may see them", () => {
    expect(mayHear(without("orders.see"), "pay:gem-1:2026-12-08:late0")).toBe(false);
    expect(mayHear(without("bids.see"), "bid:b1:x")).toBe(false);
    expect(mayHear(without("activity.see"), "run:run-1")).toBe(false);
    expect(mayHear(without("company.see"), "expiry:IS 3314:2027-01-31:30")).toBe(false);
    expect(mayHear(ALL, "pay:gem-1:2026-12-08:late0")).toBe(true);
  });
  it("lets everyone hear about tenders", () => {
    for (const key of ["deadline:gem-1:2026-12-26", "changed:gem-1:x", "mine:r1", "shortlist:gem-1:v1", null]) expect(mayHear([], key)).toBe(true);
    expect(unheard(ALL)).toBe("");
    expect(unheard([]).split(",")).toContain("deliver");
  });
});

