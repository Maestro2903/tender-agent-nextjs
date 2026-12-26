import { describe, expect, it } from "vitest";
import type { RunEvent } from "../src/agent/types";
import { inside, jobsOf, plain, words, withDoing } from "../src/lib/run-steps";
import { doing, sayDoing, setDoing, setSpent, withSpent } from "../src/agent/now";

let n = 0;
const ev = (stage: string, message: string, o: Partial<RunEvent> = {}): RunEvent => ({ n: ++n, runId: "r", ts: `2026-12-26T02:38:${String(n % 60).padStart(2, "0")}Z`, level: "info", stage, portal: null, tenderId: null, message, ...o });

describe("a run's log", () => {
  it("says the agent's notes in plain words", () => {
    expect(plain("CPPP eProcure: empty, saw 10, 0 new or changed (10 newest tenders read, 0 match the catalogue keywords (the full list needs a CAPTCHA, so only the newest are visible))")).toBe("10 tenders seen, none new");
    expect(plain("Score 83 (83–83) → review, sent to System 2 [jev]")).toBe("Score 83, Review");
    expect(plain("Write-up: 11 sentences, 91% verified (hidden: under the threshold)")).toBe("Write-up of 11 sentences, 91% found in the PDF, so it is hidden");
    expect(plain("1 tenders to read in full; 1 wait for the next run (limit 1 per run); 10 from portals switched off here are left until the portal is switched on")).toBe("1 tender to read, 1 left for the next run (at most 1 a run), 10 skipped because their portal is off");
    expect(words("gem: down while downloading documents (gem request failed after 3 tries: UND_ERR_SOCKET)")).toBe("GeM: down while downloading documents (GeM did not answer after 3 tries (the connection was cut))");
    expect(plain("atc-1: 4 of 4 pages have no text layer (scanned); a person should read those pages")).toBe("Buyer's terms (ATC): 4 of 4 pages are scans that a person should read");
    expect(plain("Score 0 (0–100) → review, sent to System 2 [none]")).toBe("No score yet, Review");
    expect(plain("Something nobody wrote words for")).toBe("Something nobody wrote words for");
  });
  it("is one row for each portal and tender, and loses no step", () => {
    const events = [
      ev("run", "Run started (scheduled)"), ev("memory", "Read MAP.md and RUNBOOK.md (5 characters), prompts p. Collecting tenders published since 25-12-2026 10:58 IST."),
      ev("collect", "CPPP eProcure: reading the portal's public latest-tenders feed", { portal: "cppp" }), ev("collect", "CPPP eProcure: ok, saw 10, 1 new or changed", { portal: "cppp" }),
      ev("plan", "2 tenders to read in full"),
      ev("classify", "Score 83 (83–83) → review, sent to System 2 [jev]", { tenderId: "a" }), ev("classify", "Score 20 (20–20) → reject [jev]", { tenderId: "b" }),
      ev("explain", "Failed: Model budget is used up", { tenderId: "a", level: "error" }),
      ev("finalize", "Run partial: 2 tenders processed, 0 shortlisted, 1 to review, 0 alerts, $0.10 spent on models"),
    ];
    const jobs = jobsOf(events, { a: { ref: "GEM/1", title: "Steel almirah" } });
    expect(jobs.map((j) => j.name)).toEqual(["Started", "CPPP", "Plan", "Steel almirah", "b", "Finished"]);
    expect(jobs.flatMap((j) => j.steps).length).toBe(events.length);
    expect(jobs[0].result).toBe("Started by the schedule. Looks for tenders published since 25 Dec, 10:58");
    expect(jobs[3]).toMatchObject({ level: "error", result: "Failed: Model budget is used up" });
    expect(jobs.map((j) => inside(j).length)).toEqual([0, 0, 0, 2, 0, 0]); // only the row with more to say opens
  });
});

describe("while a run is going", () => {
  const at = "2026-12-26T14:00:00+05:30";
  const e = (n: number, stage: string, message: string, more = {}) => ({ n, runId: "r", ts: at, level: "info" as const, stage, portal: null, tenderId: null, message, ...more });
  const jobs = jobsOf([e(1, "run", "Run started (started by hand)"), e(2, "collect", "Telangana tenders: reading the tenders on its own site", { portal: "telangana" })]);
  const d = { stage: "collect", portal: null, tenderId: null, ref: "", title: "", text: "x", since: at };
  it("a source's line says how far it is", () => {
    const r = withDoing(jobs, { ...d, portal: "telangana", text: "900 of 2,153 tenders read" });
    expect(r.live).toBe("p:telangana");
    expect(r.jobs.map((j) => j.result).at(-1)).toBe("900 of 2,153 tenders read");
    expect(r.jobs).toHaveLength(jobs.length);
  });
  it("a tender has a line from its first second", () => {
    const r = withDoing(jobs, { ...d, stage: "download", tenderId: "t1", title: "Steel chairs", text: "Downloading its documents" });
    expect(r.jobs.at(-1)).toMatchObject({ key: "t:t1", group: "tenders", name: "Steel chairs", result: "Downloading its documents", start: at });
    expect(inside(r.jobs.at(-1)!)).toEqual([]);
  });
  it("nothing is added when nothing is going on", () => expect(withDoing(jobs, null)).toEqual({ jobs }));
  it("only the source the run is on can speak", () => {
    setDoing("r", { stage: "collect", portal: "uco", text: "Opening it" });
    sayDoing("cppp", "from a daytime check");
    expect(doing("r")?.text).toBe("Opening it");
    sayDoing("uco", "300 tenders read");
    expect([doing("r")?.text, doing("other")]).toEqual(["300 tenders read", null]);
    setDoing("r", null);
  });
  it("spending is shown as it happens, for that run only and never less than what was saved", () => {
    setSpent("r", 0.12345, []);
    const run = { runId: "r", status: "running", costUsd: 0.1, costByModel: [] } as never;
    expect(withSpent(run).costUsd).toBe(0.1235);
    expect(withSpent({ ...(run as object), costUsd: 0.2 } as never).costUsd).toBe(0.2);
    expect(withSpent({ ...(run as object), runId: "other" } as never).costUsd).toBe(0.1);
    expect(withSpent({ ...(run as object), status: "done" } as never).costUsd).toBe(0.1);
  });
});
