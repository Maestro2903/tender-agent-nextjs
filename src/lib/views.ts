/** The JSON each page gets from the backend (server/pages.ts). Types only. */
import type { ClientProfile } from "../agent/kb";
import type { CompanyDoc } from "../agent/kb/company";
import type { Settings } from "../agent/settings-options";
import type { SpaceResult } from "../agent/space";
import type { TenderRow } from "../agent/store";
import type { RunEvent, RunSummary, Tender } from "../agent/types";
import type { Role } from "./auth";
import type { LaneId } from "./lanes";

export interface Shell {
  user: string;
  role: Role;
  run: RunSummary | null;
  lastRun: RunSummary | null;
  waiting: number;
  unread: number;
  lastNote: number;
}
export interface ShellView {
  shell: Shell;
}
export interface BoardItem {
  tender: Tender;
  humanDecision: string | null;
  humanBy: string | null;
  reviewedAt: string | null;
}
export interface BoardView extends ShellView {
  lane: LaneId;
  counts: Record<string, number>;
  portals: string[];
  page: number;
  items: BoardItem[];
  matching: number;
  last: RunSummary | null;
  lastSearch: RunSummary | null;
  closing: { n: number; next: string | null };
  waiting: { n: number; unopened: number };
  decidedBid: number;
  urgent: number;
}
export interface RunsView extends ShellView {
  runs: RunSummary[];
  totals: { n: number; usd: number };
}
export interface RunView extends ShellView {
  run: RunSummary;
  events: RunEvent[];
}
export interface TenderView extends ShellView {
  row: Omit<TenderRow, "data">;
  tender: Tender;
  changes: { version: number; at: string; summary: string }[];
  decisions: { decision: string; reason: string; by: string; at: string }[];
  others: { tender_id: string; title: string; score: number | null }[];
}
export interface DocView extends ShellView {
  tender: Tender;
}
export interface CompareView extends ShellView {
  a: Tender | null;
  b: Tender | null;
}
export interface AskView extends ShellView {
  tenders: Tender[];
  history: { id: string; question: string; answer: SpaceResult; by: string; created_at: string }[];
  pick: { tender_id: string; title: string; score: number | null; bid_end_at: string | null; portal: string }[];
}
export interface NotificationsView extends ShellView {
  notes: { id: number; kind: string; title: string; body: string; tender_id: string | null; created_at: string; read_at: string | null }[];
}
export interface SettingsView extends ShellView {
  settings: Settings;
  keys: Record<string, boolean>;
}
export interface CompanyView extends ShellView {
  company: ClientProfile;
  updated: { at: string; by: string } | null;
  docs: CompanyDoc[];
}
