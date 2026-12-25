import { describe, expect, it } from "vitest";
import { splitNext } from "../src/agent/assistant";
import { getKb } from "../src/agent/kb";
import { DEFAULT_SETTINGS } from "../src/agent/settings";
import { ranked, toolsFor, type Step } from "../src/agent/tools";
import { READY, tidy } from "../src/lib/access";
import { renderAnswer } from "../src/lib/format";

const desk = (perms: string[], step: (s: Step) => void = () => undefined) =>
  toolsFor({ env: {} as Env, settings: DEFAULT_SETTINGS, kb: getKb(), perms, readers: 6, step, calendar: async () => [], awards: async () => [{ id: "1", item: "Steel almirah", product_id: null, quantity: 10, amount: 100_000, winner: "Godavari", buyer: null, ref_no: null, awarded_on: "2026-01-01", by: "a", created_at: "" }] });
const names = (perms: string[]) => desk(perms).tools.map((t) => t.name);
const run = (d: ReturnType<typeof desk>, name: string, input: unknown) => (d.tools.find((t) => t.name === name) as unknown as { run: (i: unknown) => Promise<string> }).run(input);

describe("the assistant's tools", () => {
  it("offers only what a person's role may see or do", () => {
    const bare = names(tidy(["assistant.edit"]));
    for (const x of ["orders_and_deposits", "past_prices", "tender_costs", "suggest_action"]) expect(bare).not.toContain(x);
    expect(names(READY[0].perms)).toEqual(expect.arrayContaining(["orders_and_deposits", "past_prices", "tender_costs", "suggest_action", "study_tenders"]));
    expect(names(READY.find((r) => r.id === "viewer")!.perms)).not.toContain("suggest_action");
  });
  it("shows each look-up, and what it found", async () => {
    const seen: Step[] = [], d = desk(READY[0].perms, (s) => seen.push(s));
    expect(JSON.parse(await run(d, "past_prices", { item: "almirah" }))[0]).toMatchObject({ each: 10_000, won_by: "Godavari" });
    expect(seen.map((s) => [s.state, s.result])).toEqual([["run", undefined], ["done", "1 found"]]);
  });
  it("finds a word that is in every one of a few texts", () => {
    expect(ranked(["steel almirah", "steel desk"], (x) => x, "steel desk")).toEqual(["steel desk", "steel almirah"]);
    expect(ranked(["warranty two years"], (x) => x, "warranty period")).toHaveLength(1);
    expect(ranked(["bed"], (x) => x, "desk")).toEqual([]);
  });
  it("keeps our own dates when a month is full", async () => {
    const item = (id: number, kind: "closes" | "renew") => ({ id: String(id), kind, day: "2027-01-05", at: "2027-01-05", title: `${kind} ${id}` });
    const d = toolsFor({ env: {} as Env, settings: DEFAULT_SETTINGS, kb: getKb(), perms: READY[0].perms, readers: 6, step: () => undefined, awards: async () => [], calendar: async () => [...Array.from({ length: 200 }, (_, i) => item(i, "closes")), item(999, "renew")] });
    const got = JSON.parse(await run(d, "calendar", { from: "2027-01-01", to: "2027-01-31", mine_only: false }));
    expect(got.items[0].title).toBe("renew 999");
    expect([got.total, got.items.length, got.left_out]).toEqual([201, 80, "121 tenders we have not chosen to bid on"]);
  });
  it("stops looking when a question has cost enough", async () => {
    const d = desk(READY[0].perms);
    d.spend(5);
    expect(await run(d, "past_prices", { item: "almirah" })).toMatch(/enough for one question/);
  });
  it("says a failed look-up failed", async () => {
    const seen: Step[] = [], d = desk(READY[0].perms, (s) => seen.push(s));
    await expect(run(d, "calendar", { from: "2027-01-10", to: "2027-01-01", mine_only: false })).rejects.toThrow("100 days");
    expect(seen.at(-1)).toMatchObject({ state: "fail" });
  });
});

describe("answers", () => {
  it("takes the next questions off the end", () => {
    expect(splitNext("Two are late.\n\nNEXT: Who owes most? | Which close today? | ok")).toEqual({ text: "Two are late.", next: ["Who owes most?", "Which close today?"] });
    expect(splitNext("The NEXT: step is yours")).toEqual({ text: "The NEXT: step is yours", next: [] });
  });
  it("draws a table, and nothing a model writes becomes a tag", () => {
    const html = renderAnswer("Here:\n| Point | A |\n|---|:--|\n| <b>EMD</b> | **₹2 L** |\n\nDone", [], false);
    expect(html).toBe('<p>Here:</p><div class="answer-table"><table><thead><tr><th>Point</th><th>A</th></tr></thead><tbody><tr><td>&lt;b&gt;EMD&lt;/b&gt;</td><td><strong>₹2 L</strong></td></tr></tbody></table></div><p>Done</p>');
  });
});
