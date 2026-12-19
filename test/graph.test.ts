import { describe, expect, it } from "vitest";
import { buildGraph, type RunContext } from "../src/agent/graph";
import { DEFAULT_SETTINGS } from "../src/agent/settings";

describe("run graph", () => {
  it("builds and compiles (step names never clash with state fields)", () => {
    const g = buildGraph({ settings: DEFAULT_SETTINGS } as unknown as RunContext);
    const app = g.compile();
    const nodes = Object.keys(app.getGraph().nodes);
    for (const n of ["load_memory", "collect", "triage", "plan", "download", "classify", "publish", "finalize"]) expect(nodes).toContain(n);
  });
});
