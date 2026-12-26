/**
 * What the run is doing this second, for whoever is watching its log. It is kept in memory only: a run goes on in
 * one process, and the log in the database has what was done.
 */
import type { ModelCost, RunSummary } from "./types";

export interface Doing {
  stage: string;
  portal: string | null;
  tenderId: string | null;
  ref: string;
  title: string;
  text: string;
  since: string;
}
let spent: { runId: string; usd: number; byModel: ModelCost[] } | null = null;
let now: (Doing & { runId: string }) | null = null;

export const doing = (runId: string): Doing | null => (now?.runId === runId ? now : null);
export function setDoing(runId: string, d: Partial<Doing> & Pick<Doing, "stage" | "text"> | null): void {
  now = d && { runId, portal: null, tenderId: null, ref: "", title: "", since: new Date().toISOString(), ...d };
}
/** Only for the source the run is on: a check outside a run says nothing. */
export function sayDoing(portal: string, text: string): void {
  if (now?.portal === portal) now = { ...now, text };
}

/** What the run has paid models for so far, told at every answer; the database hears it only between steps. */
export function setSpent(runId: string, usd: number, byModel: ModelCost[]): void {
  spent = { runId, usd: Math.round(usd * 10_000) / 10_000, byModel };
}
export const withSpent = (r: RunSummary): RunSummary => (spent?.runId === r.runId && r.status === "running" && spent.usd > r.costUsd ? { ...r, costUsd: spent.usd, costByModel: spent.byModel } : r);
