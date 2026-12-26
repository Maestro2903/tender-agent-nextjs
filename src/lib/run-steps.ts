/**
 * A run's log as jobs, not lines: one row for each portal and each tender, with its steps inside. The agent
 * writes its log for itself; `plain` says the same in the words of the people who read it, for old runs too.
 */
import type { EventLevel, RunEvent } from "../agent/types";
import type { Doing } from "../agent/now";
import { DECISION_LABEL, DOC_LABEL, PORTAL_NAME } from "./format";

/** The agent's own names for its steps, in the words a person would use. */
export const STEP: Record<string, string> = {
  run: "Run", memory: "Prepare", collect: "Search portals", plan: "Plan", triage: "First score", download: "Download", read: "Read PDF", extract: "Pull out facts",
  classify: "Score", explain: "Write-up", brief: "Items and terms", finalize: "Finish",
};
const ASIDE: [RegExp, string][] = [[/^Run paused /, "Paused"], [/^Run resumed /, "Resumed"], [/^The server restarted/, "Restarted"]];
export const step = (s: string) => STEP[s] ?? s.charAt(0).toUpperCase() + s.slice(1);

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const few = (n: string | number, one: string, many = `${one}s`) => `${n} ${Number(n) === 1 ? one : many}`;
const NET: [RegExp, string][] = [
  [/(\w+) request failed after 3 tries: (.+?)(?=\. Remaining|\)|$)/, "$1 did not answer after 3 tries ($2)"],
  [/UND_ERR_SOCKET|ECONNRESET/g, "the connection was cut"], [/UND_ERR_CONNECT_TIMEOUT|ETIMEDOUT/g, "it took too long"], [/ENOTFOUND|EAI_AGAIN/g, "its address was not found"],
];
/** Codes of the network, and the portals' short names, put in words. */
const DOC = /^(bid|atc|spec|corrigendum|boq|nit|other|doc)(?:-(\d+))?: /;
export const words = (s: string) => cap(NET.reduce((t, [re, to]) => t.replace(re, to), s).replace(DOC, (_, d: string, k?: string) => `${DOC_LABEL[d] ?? "Document"}${k && k !== "1" ? ` ${k}` : ""}: `).replace(/\b(cppp|tntenders|gem|kerala|maharashtra|puducherry|indiatenders|uco|iob|centralbank|pnb|bob|sai|telangana|nmdc|hal|bpcl)\b(?=:| stopped| did not)/g, (p) => PORTAL_NAME[p] ?? p));

const seen = (n: number, fresh: number) => `${few(n, "tender")} seen, ${fresh ? `${fresh} new or changed` : "none new"}`;
const SAY: [RegExp, (m: RegExpExecArray) => string][] = [
  [/^Run started \((.+)\)$/, (m) => ({ scheduled: "Started by the schedule", "started by hand": "Started by hand" })[m[1]] ?? `Started ${m[1].startsWith("for") ? m[1] : `because ${m[1]}`}`],
  [/^Read MAP\.md.*published since (\d\d)-(\d\d)-\d{4} (\d\d:\d\d) IST/, (m) => `Looks for tenders published since ${Number(m[1])} ${["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"][Number(m[2]) - 1]}, ${m[3]}`],
  [/^.+?: reading the portal's public latest-tenders feed$/, () => "Asked for the newest tenders"],
  [/^.+?: asking for tenders from (.+)$/, (m) => `Asked for tenders from ${m[1]}`],
  [/^.+?: searching (\d+) keywords$/, (m) => `Searched for ${few(m[1], "keyword")}`],
  [/^.+?: (\d+)\/(\d+) keywords searched, (\d+) listings seen$/, (m) => `${m[1]} of ${m[2]} keywords done, ${m[3]} listings seen`],
  [/^.+?: stored (\d+) new or changed tenders$/, (m) => `Saved ${few(m[1], "new or changed tender")}`],
  [/^.+?: (?:(?:ok|empty), )?saw (\d+), (\d+) new or changed/, (m) => seen(Number(m[1]), Number(m[2]))],
  [/^Portal search skipped/, () => "Not searched: this run is only for tenders added by hand"],
  [/^(\d+) tenders? to score from the listing/, (m) => `${few(m[1], "listing")} to score`],
  [/^Scored (\d+) listings: (\d+) to read, (\d+) set aside as not our product(.*)$/, (m) => `${few(m[1], "listing")} scored: ${m[2]} worth reading, ${m[3]} not our product${m[4]}`],
  [/^(\d+) tenders? to read in full(?: \((\d+) set aside[^)]*\))?(.*)$/, (m) => {
    const wait = /; (\d+) waits? for the next run(?: \(limit (\d+))?/.exec(m[3]), off = /; (\d+) from portals switched off/.exec(m[3]);
    return [m[1] === "0" ? "No tenders to read" : `${few(m[1], "tender")} to read`, wait && `${wait[1]} left for the next run${wait[2] ? ` (at most ${wait[2]} a run)` : ""}`, off && `${off[1]} skipped because their portal is off`].filter(Boolean).join(", ");
  }],
  [/^(\d+) tenders? to process$/, (m) => `${few(m[1], "tender")} to read`],
  [/^Saved (\d+) documents? \((.+)\)(?:; (\d+) links? left for a person)?$/, (m) => `Saved ${few(m[1], "document")}${m[3] ? `, ${few(m[3], "link")} left for a person to open` : ""}`],
  [/^Read (\d+) documents, (\d+) pages/, (m) => `Read ${few(m[1], "document")}, ${few(m[2], "page")}`],
  [/^Documents unchanged since/, () => "The documents have not changed, so they were not read again"],
  [/^(\S+: )(\d+) of (\d+) pages (?:have no text layer|are scans)/, (m) => `${m[1]}${m[2]} of ${m[3]} pages are scans that a person should read`],
  [/^\S+: Removed GeM's unrelated/, () => "Left out a block GeM adds that is not about this tender"],
  [/^(\d+) field claims, (\d+) verified against the PDF text(.*)$/, (m) => `${m[2]} of ${few(m[1], "fact")} found in the PDF${m[3]}`],
  [/^Score (\d+) \((\d+)–(\d+)\) → (\w+)/, (m) => `${m[2] === "0" && m[3] === "100" ? "No score yet" : `Score ${m[2] === m[3] ? m[1] : `${m[2]} to ${m[3]}`}`}, ${DECISION_LABEL[m[4] as keyof typeof DECISION_LABEL] ?? m[4]}`],
  [/^System \d (\w+) (?:is )?unavailable(.*)$/, (m) => `The scoring model did not answer${m[2]}`],
  [/^Write-up: (\d+) sentences, (\d+)% verified( \(hidden)?/, (m) => `Write-up of ${few(m[1], "sentence")}, ${m[2]}% found in the PDF${m[3] ? ", so it is hidden" : ""}`],
  [/^Write-up queued for the next run/, () => "Write-up left for the next run"],
  [/^Run \w+: (\d+) tenders? processed, (\d+) shortlisted, (\d+) to review, (\d+) alerts?, (\$[\d.]+)/, (m) => `${few(m[1], "tender")} read: ${m[2]} shortlisted, ${m[3]} to review${m[4] === "0" ? "" : `. ${few(m[4], "alert")}`}. Models cost ${m[5]}`],
];
export function plain(message: string): string {
  for (const [re, say] of SAY) {
    const m = re.exec(message);
    if (m) return words(say(m));
  }
  return words(message);
}

export interface Job {
  key: string;
  group: "" | "portals" | "tenders";
  name: string;
  tenderId: string | null;
  result: string;
  level: EventLevel;
  start: string;
  end: string;
  steps: RunEvent[];
}
const ORDER: Record<string, number> = { start: 0, portals: 1, collect: 1, triage: 2, plan: 3, tenders: 4, brief: 5, end: 6 };
const rank = (place: string) => (/^(Paused|Resumed|Restarted):/.test(place) ? ORDER.tenders : ORDER[place] ?? 5); // among the tenders, by time
const RANK: Record<EventLevel, number> = { info: 0, warning: 1, error: 2 };

/** What came of one job: a problem first, else its score and write-up, else its last word. */
function resultOf(group: Job["group"], steps: RunEvent[]): string {
  const worst = steps.reduce((a, e) => (RANK[e.level] > RANK[a.level] ? e : a)), last = steps.at(-1)!;
  if (group === "tenders") {
    const said = (stage: string) => steps.findLast((e) => e.stage === stage && e.level === "info");
    const got = [said("classify"), said("explain")].filter((e) => !!e).map((e) => plain(e.message));
    const bad = worst.level === "info" ? "" : plain(worst.message);
    return worst.level === "error" ? bad : [...got, bad].filter(Boolean).join(". ") || plain(last.message);
  }
  if (worst.level === "error") return plain(worst.message);
  return worst.level === "warning" && worst !== last ? `${plain(last.message)}. ${plain(worst.message)}` : plain(last.message);
}

export function jobsOf(events: RunEvent[], names: Record<string, { ref: string; title: string }> = {}): Job[] {
  const found = new Map<string, { group: Job["group"]; place: string; name: string; start: string; steps: RunEvent[] }>();
  events.forEach((e, i) => {
    const group = e.tenderId && e.stage !== "collect" ? "tenders" : e.portal ? "portals" : "";
    const aside = e.stage === "run" ? ASIDE.find(([re]) => re.test(e.message))?.[1] : undefined; // each has a line of its own
    const place = group || (aside ? `${aside}:${e.n}` : "") || (e.stage === "memory" || (e.stage === "run" && i === 0) ? "start" : e.stage === "run" || e.stage === "finalize" ? "end" : e.stage);
    const key = group === "tenders" ? `t:${e.tenderId}` : group === "portals" ? `p:${e.portal}` : place;
    const job = found.get(key);
    if (job) return void job.steps.push(e);
    const name = group === "tenders" ? names[e.tenderId!]?.title || e.tenderId! : group === "portals" ? PORTAL_NAME[e.portal!] ?? e.portal! : place === "start" ? "Started" : aside ? aside : place === "end" ? "Finished" : step(e.stage);
    // a line is written when its step ends, so a tender's work began at the line before
    found.set(key, { group, place, name, start: group === "tenders" || place === "plan" ? events[i - 1]?.ts ?? e.ts : e.ts, steps: [e] });
  });
  return [...found].map(([key, j]) => ({
    key, group: j.group, name: j.name, tenderId: j.group === "tenders" ? j.steps[0].tenderId : null, start: j.start, end: j.steps.at(-1)!.ts, steps: j.steps, place: j.place,
    level: j.steps.reduce<EventLevel>((a, e) => (RANK[e.level] > RANK[a] ? e.level : a), "info"),
    // the start also says how far back it looks, when it searches at all
    result: j.place === "start" && !/added by hand|daytime check/.test(j.steps[0].message) ? j.steps.map((e) => plain(e.message)).join(". ") : j.place === "start" ? plain(j.steps[0].message) : resultOf(j.group, j.steps),
  })).sort((a, b) => rank(a.place) - rank(b.place)).map(({ place: _, ...j }) => j);
}

/** The log with the step that is going on now: its own line if it has none yet, else in the words of this second. */
export function withDoing(jobs: Job[], d: Doing | null): { jobs: Job[]; live?: string } {
  if (!d) return { jobs };
  const key = d.tenderId ? `t:${d.tenderId}` : d.portal ? `p:${d.portal}` : d.stage, at = jobs.findIndex((j) => j.key === key);
  if (at >= 0) return { jobs: jobs.map((j, i) => (i === at ? { ...j, result: d.text } : j)), live: key };
  const name = d.tenderId ? d.title || d.tenderId : d.portal ? PORTAL_NAME[d.portal] ?? d.portal : step(d.stage);
  return { jobs: [...jobs, { key, group: d.tenderId ? "tenders" : d.portal ? "portals" : "", name, tenderId: d.tenderId, result: d.text, level: "info", start: d.since, end: d.since, steps: [] }], live: key };
}

/** Steps worth opening a row for: more than its result already says. */
export const inside = (j: Job): RunEvent[] => {
  const s = j.group === "portals" ? j.steps.filter((e) => !/reading the portal's public|asking for tenders/.test(e.message)) : j.steps;
  return j.key !== "start" && s.length > 1 ? s : [];
};
