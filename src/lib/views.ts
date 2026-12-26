/** The JSON each page gets from the backend (server/pages.ts). Types only. */
import type { Part } from "../agent/paperwork";
import type { Check, Problem } from "../agent/problems";
import type { Diff, Line } from "../agent/audit";
import type { DepositRow, OrderRow } from "../agent/orders";
import type { Device } from "../agent/push";
import type { Watch } from "../agent/watch";
import type { Order } from "./orders";
import type { Person } from "../agent/people";
import type { RoleDef } from "./access";
import type { CostSheet } from "./cost";
import type { Reading } from "@/agent/reading";
import type { Pricing } from "../agent/bids/pricing";
import type { Bid, BidEvent } from "../agent/bids/store";
import type { Edits } from "../agent/edits";
import type { ClientProfile, Product } from "../agent/kb";
import type { CompanyDoc } from "../agent/kb/company";
import type { Settings } from "../agent/settings-options";
import type { SpaceResult } from "../agent/space";
import type { TenderRow } from "../agent/store";
import type { RunEvent, RunSummary, Tender } from "../agent/types";
import type { Role } from "./auth";
import type { LaneId } from "./lanes";

/** What the agent is doing for one tender right now. */
export interface Activity {
  read: Reading | null;
  score: { state: "running" | "queued"; runId: string } | null;
  auto: boolean; // reading starts by itself when the tender is opened
}
export interface Shell {
  company: string; // from the company profile
  user: string;
  role: Role;
  roleName: string;
  can: string[];
  own?: boolean; // a staff login, which can change its own password
  run: RunSummary | null;
  lastRun: RunSummary | null;
  nextRun: string | null;
  waiting: number;
  unread: number;
  inbox: number; // things waiting for a person
  bids: number; // waiting for a person
  lastNote: number;
}
/** A tender in a picker. */
export interface TenderOption {
  tender_id: string;
  title: string;
  ref_no: string;
  buyer_org: string;
  score: number | null;
  bid_end_at: string | null;
}
export interface BoardItem {
  tender: Tender;
  humanDecision: string | null;
  humanBy: string | null;
  reviewedAt: string | null;
}
export interface BoardView {
  viewer: boolean;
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
export interface RunsView {
  runs: RunSummary[];
  totals: { n: number; usd: number };
  check: { at: string; seen: number; found: number; failed: string[] } | null; // the last daytime look at the portals
}
export interface RunView {
  run: RunSummary;
  events: RunEvent[];
  tenders?: Record<string, { ref: string; title: string }>; // the ones its steps name
}
export interface TenderView {
  row: Omit<TenderRow, "data">;
  tender: Tender;
  changes: { version: number; at: string; summary: string }[];
  decisions: { decision: string; reason: string; by: string; at: string }[];
  others: TenderOption[];
  me: string;
  edits: Edits;
  notes: { id: string; body: string; by: string; at: string; edited_at: string | null }[];
  tasks: { id: string; title: string; by: string; at: string; done_at: string | null; done_by: string | null }[];
  products: Product[]; // ours that fit, or the closest by wording when nothing is scored
  matched: boolean;
  activity: Activity;
  fits: (Product | null)[]; // our closest product for each item of the brief
  bid: { bid: Bid; events: BidEvent[] } | null;
  viewer: boolean;
  can?: string[]; // what this person may do (access.ts)
  office?: OfficeView;
  after?: AfterView;
  needsTwoStep?: boolean; // before this person may approve a price
  pricing: Pricing | null; // only once the tender is marked Bid
}
export interface Award {
  id: string;
  item: string;
  product_id: string | null;
  product?: string | null;
  quantity: number;
  amount: number; // the whole winning bid, as the portal shows it
  winner: string | null;
  ours?: boolean; // we won it
  buyer: string | null;
  ref_no: string | null;
  awarded_on: string | null;
  by: string;
  created_at: string;
}
/** A bid of ours with a result, but no winning price kept yet. */
export interface PriceWanted { tender_id: string; item: string; quantity: number | null; amount: number | null; winner: string | null; buyer: string | null; ref_no: string; outcome: "won" | "lost" }
export interface PricesView {
  viewer: boolean;
  wanted: PriceWanted[];
  awards: Award[];
  products: { id: string; name: string; price: [number, number] }[];
}
export interface OfficeView {
  people: string[]; // who a tender can be given to
  costs: { sheet: CostSheet; at: string; by: string } | null;
  blank: CostSheet; // a new sheet, with the costs we already know
  ranges: { id: string; name: string; price: [number, number] }[];
  estimate: number | null;
  similar: Award[]; // past winning prices for the products this tender needs
  papers: Part[];
  attachable: { id: string; name: string; kind: string; pages: number; pdf: boolean }[];
}
export interface PeopleView {
  me: string | null;
  main: string;
  people: (Person & { two_step?: boolean })[];
  mine: string[]; // what the person looking may do, and so may hand out
  roles: RoleDef[];
  main_two_step?: boolean;
}
/** What happened to a tender since we read it, and after we won it. */
export interface AfterView { today: string; automatic: boolean; watch: Omit<Watch, "seen"> | null; order: Order | null; deposits: DepositRow[]; seen: boolean }
/** One order with all that hangs on it. `order` is null for a bid with a deposit but no order. */
export interface OrderView {
  viewer: boolean; today: string; order: Order | null; won: boolean; deposits: DepositRow[]; ids: string[];
  tender: { id: string; title: string; ref: string; buyer: string; dept: string; place: string; emd: number | null; docs: { id: string; label: string }[] };
  items: { item: string; description: string; quantity: number | null; unit: string }[];
  history: { at: string; by: string; what: string; diff: Diff[] }[];
}
export interface OrdersView { viewer: boolean; today: string; orders: OrderRow[]; deposits: DepositRow[]; tenders: { tender_id: string; title: string; ref_no: string }[] }
export interface MeView {
  kind: "person" | "main" | "local" | "demo"; user: string; twoStep: { on: boolean; since: string | null; left: number };
  approves: boolean; rule: boolean; mayRule: boolean; devices: Device[]; pushKey: string | null;
}
export interface HistoryView { total: number; page: number; size: number; by: string; area: string; rows: (Omit<Line, "diff"> & { diff: Diff[] })[]; names: string[]; areas: string[] }
export interface HealthView {
  checks: Check[];
  problems: Problem[];
  ways: string[]; // how problems reach people
  mayFix: boolean;
}
export interface DocView {
  tender: Tender;
}
export interface CompareView {
  a: Tender | null;
  b: Tender | null;
}
export interface AskView {
  tenders: Tender[];
  thread: string;
  fresh: string; // an unused id for the next new chat
  chats: { thread: string; title: string; at: string }[]; // this person's, newest first
  about: { tender_id: string; title: string; ref_no: string; score: number | null; bid_end_at: string | null; human_decision: string | null }[]; // tenders the chat names
  history: { id: string; question: string; answer: SpaceResult; by: string; created_at: string }[];
  pick: TenderOption[];
}
export interface ProductTender {
  tender_id: string;
  title: string;
  ref_no: string;
  score: number | null;
  decision: string | null;
  bid_end_at: string | null;
}
export interface ProductsView {
  products: Product[];
  tenders: Record<string, number>; // open tenders matched to each
  viewer: boolean;
}
export interface ProductView {
  product: Product;
  standards: { name: string; held: boolean; validTill: string | null }[];
  tenders: ProductTender[];
  viewer: boolean;
}
export interface TrashView {
  items: { kind: "tender" | "product" | "document" | "chat" | "award" | "deposit"; id: string; title: string; note: string; at: string }[];
  viewer: boolean;
}
export interface InboxItem {
  kind: "fix" | "bid" | "decide" | "renew";
  id: string;
  title: string;
  note: string;
  due: string | null;
  href: string;
  ref?: string;
  score?: number | null;
  buyer?: string;
  ref_id?: string; // the tender, when it can be decided from here
  owner?: string; // who has it
  snoozed?: string; // when it comes back
}
export interface InboxView {
  viewer: boolean;
  me?: string;
  items: InboxItem[];
}
export interface CalendarItem {
  id: string;
  kind: "closes" | "opens" | "prebid" | "renew" | "reminder" | "deliver" | "pay" | "deposit";
  day: string; // YYYY-MM-DD in India
  at: string; // the time, or the day alone
  title: string;
  href?: string;
  ref?: string;
  buyer?: string;
  score?: number | null;
  bid?: boolean; // someone decided to bid on it
  by?: string; // who set the reminder
}
export interface CalendarView {
  viewer: boolean;
  today: string;
  items: CalendarItem[];
  next: CalendarItem[]; // what comes up first, whatever month is shown
}
export interface NotificationsView {
  viewer: boolean;
  notes: { id: number; key: string | null; kind: string; title: string; body: string; tender_id: string | null; created_at: string; read_at: string | null }[];
}
export interface DataView {
  bytes: number;
  tenders: number;
  files: number;
  lastBackup: { at: string; by: string; bytes: number } | null;
  expires: string | null; // the day a free database is deleted by its host
}
export interface SettingsView {
  settings: Settings;
  keys: Record<string, boolean>;
  admin?: boolean;
  data: DataView;
  calendar: string | null;
}
export interface CompanyView {
  viewer: boolean;
  company: ClientProfile;
  updated: { at: string; by: string } | null;
  docs: CompanyDoc[];
}
/** One bid with its tender. `bid` is null while nobody has chosen who submits it. */
export interface BidView {
  viewer: boolean; admin: boolean; needsTwoStep: boolean; now: number; ids: string[]; bid: Bid | null; events: BidEvent[]; pricing: Pricing | null; order: boolean;
  tender: { id: string; title: string; ref: string; gem: boolean; version: number; ends: string | null; buyer: string; dept: string; place: string; estimate: number | null; emd: number | null; quantity: number | null; score: number | null; docs: { id: string; label: string }[] };
}
export interface BidsView {
  viewer: boolean;
  now: number;
  bids: (Bid & { title: string; ref_no: string; portal: string; bid_end_at: string | null; version: number; buyer: string })[];
  /** Marked Bid, but nobody has chosen who submits it. */
  undecided: { tender_id: string; title: string; ref_no: string; bid_end_at: string | null; buyer: string }[];
}
