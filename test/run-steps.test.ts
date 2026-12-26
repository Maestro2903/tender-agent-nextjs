import { describe, expect, it } from "vitest";
import type { RunEvent } from "../src/agent/types";
import { inside, jobsOf, plain, words } from "../src/lib/run-steps";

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
