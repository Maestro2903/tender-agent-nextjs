import { describe, expect, it } from "vitest";
import { extractFields } from "../src/agent/extract/extractor";
import { buildGraph, next, type RunContext, type State } from "../src/agent/graph";
import { BudgetExceeded, ChatRouter, RunBudget } from "../src/agent/models/router";
import { TRIAGE_RULES } from "../src/agent/score/triage";
import { unfinished } from "../src/agent/store";
import { emptyFields, type ReadResult, type Tender } from "../src/agent/types";
import { DEFAULT_SETTINGS } from "../src/agent/settings";

describe("run graph", () => {
  it("builds and compiles (step names never clash with state fields)", () => {
    const g = buildGraph({ settings: DEFAULT_SETTINGS } as unknown as RunContext);
    const app = g.compile();
    const nodes = Object.keys(app.getGraph().nodes);
    for (const n of ["load_memory", "collect", "triage", "plan", "download", "classify", "publish", "finalize"]) expect(nodes).toContain(n);
  });
});

describe("what the next run takes up again", () => {
  const card = { escalate: true, rubricVersion: "r", thresholdVersion: "t", stage: "documents" };
  const tender = (patch: object) => ({ version: 1, steps: { publish: 1 }, documents: [{ fileId: "doc" }], explanation: null, scorecard: card, ...patch }) as unknown as Tender;
  const again = (patch: object) => unfinished(tender(patch), "r", "t");
  it("comes back for a write-up only when there are documents to write from", () => {
    expect(again({})).toBe(true);
    expect(again({ documents: [] })).toBe(false);
    expect(again({ explanation: { summary: "x" } })).toBe(false);
  });
  it("comes back when it was not finished, or the rules changed", () => {
    expect(again({ documents: [], steps: {} })).toBe(true);
    expect(again({ documents: [], scorecard: null })).toBe(true);
    expect(again({ documents: [], scorecard: { ...card, rubricVersion: "old" } })).toBe(true);
    expect(again({ documents: [], scorecard: { ...card, stage: "listing", triageRules: TRIAGE_RULES } })).toBe(false);
  });
});

describe("a run whose budget is used up", () => {
  const spent = (usd: number) => new RunBudget(5, usd);
  it("leaves the rest of the queue for the next run", async () => {
    const said: string[] = [], ctx = (usd: number) => ({ budget: spent(usd), event: async (_s: string, m: string) => void said.push(m) }) as unknown as RunContext;
    const state = { queue: ["a", "b", "c"], total: 10 } as unknown as State;
    expect(await next(ctx(5), state)).toEqual({ current: null, queue: [], total: 7 });
    expect(said[0]).toContain("3 tenders wait for the next run");
    expect(await next(ctx(4.99), state)).toEqual({ current: "a", queue: ["b", "c"] });
  });
  it("does not call a tender extracted when the model was never asked", async () => {
    const router = new ChatRouter({ ANTHROPIC_API_KEY: "x" } as unknown as Env, DEFAULT_SETTINGS, spent(5));
    const text = "Bid document for steel almirah, quantity 12";
    const read = { fileId: "doc", pages: [{ number: 1, text }], chunks: [{ chunkId: "doc-1", fileId: "doc", pageStart: 1, pageEnd: 1, text, chars: text.length }], headerFields: {}, links: [] } as unknown as ReadResult;
    const t = { tenderId: "t", listing: { refNo: "r", title: "Almirah" }, fields: emptyFields() } as unknown as Tender;
    await expect(extractFields(t, [read], router)).rejects.toBeInstanceOf(BudgetExceeded);
  });
});
