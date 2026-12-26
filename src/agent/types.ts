/**
 * Shared data contracts for every module of the tender agent.
 *
 * - Datetimes are ISO 8601 strings with an offset. Portal times are IST (+05:30).
 * - A tender's canonical id is `${portal}-${portalId}` (e.g. "gem-10253393").
 */
import type { TermTopic } from "./labels";

// ---------------------------------------------------------------- collect

export type PortalStatus =
  | "ok" // ran, found >= 1 new listing
  | "empty" // ran cleanly, genuinely 0 new listings
  | "challenged" // bot wall / CAPTCHA: stop, alert a person, never solve
  | "login_required" // page needs an account we must not use
  | "down" // maintenance notice, 5xx, timeout
  | "drifted" // page structure changed
  | "rate_limited" // request budget used up or HTTP 429
  | "failed" // anything else (bug, parse error)
  | "skipped"; // disabled in settings

export interface Listing {
  portal: string;
  portalId: string;
  refNo: string;
  title: string;
  buyerOrg: string;
  buyerDept: string;
  buyerOffice: string;
  location: string;
  categoryIds: string[];
  quantity: number | null;
  publishedAt: string | null;
  bidEndAt: string | null;
  bidOpenAt: string | null;
  detailUrl: string;
  documentUrls: string[];
  matchedTerms: string[];
  isReverseAuction: boolean;
  parentPortalId: string | null;
  feedId?: string; // the portal's own handle for asking about this tender again
}

export interface PortalResult {
  portal: string;
  status: PortalStatus;
  seen: number;
  candidates: number;
  downloaded: number;
  queries: string[];
  message: string;
  needsHuman: boolean;
  startedAt: string | null;
  finishedAt: string | null;
}

export type DocKind = "bid" | "atc" | "spec" | "corrigendum" | "boq" | "nit" | "other";

export interface DocumentFile {
  tenderId: string;
  fileId: string; // stable within a tender: "bid", "atc-1", "spec-1"
  kind: DocKind;
  sourceUrl: string;
  key: string; // key in the files table
  sha256: string;
  mime: string;
  bytes: number;
  pages: number | null;
  fetchedAt: string;
  version: number;
}

export interface SkippedLink {
  url: string;
  reason: string;
}

// ---------------------------------------------------------------- read

export interface PageText {
  number: number; // 1-based PDF page
  text: string; // plain text the quote verifier checks against
  noTextLayer?: boolean;
  looked?: boolean; // a model looked at this page's picture
  figures?: Figure[];
  /** Set when the text came from reading a scan: the second model's own text, and how far the two agree. */
  ocr?: { second: string; agree: number };
}

/** A drawing or photo on a page. The box is a share of the page after turning it, from the top left. */
export interface Figure {
  id: string;
  fileId: string;
  page: number;
  turn: number;
  kind: "drawing" | "photo" | "diagram";
  title: string;
  drawingNo: string;
  box: [number, number, number, number];
}

export interface Evidence {
  quote: string;
  fileId: string;
  page: number;
  ok: boolean; // found on the page; for a scan, by both readers
  scan: boolean;
}
/** What the buyer wants built and what the agreement says (extract/brief.ts). */
export interface Brief {
  model: string;
  figures: Figure[];
  total: { added: number; printed: number | null }; // our sum of the quantities, and the total the bid prints
  items: { name: string; quantity: number | null; counts: ({ count: number } & Evidence)[]; unit: string; width: number | null; depth: number | null; height: number | null; figures: string[]; specs: ({ label: string; value: string } & Evidence)[] }[];
  terms: ({ topic: TermTopic; summary: string } & Evidence)[];
}

export interface Chunk {
  tenderId: string;
  fileId: string;
  chunkId: string; // `${fileId}-c${index:03}`
  index: number;
  total: number;
  pageStart: number;
  pageEnd: number;
  text: string; // markdown with <!-- page: N --> anchors, <= the cap
  chars: number;
  truncated: boolean;
}

export interface ReadResult {
  tenderId: string;
  fileId: string;
  sha256: string;
  pages: PageText[];
  chunks: Chunk[];
  headerFields: Record<string, string>; // GeM header regex fields (+ __page / __quote)
  links: string[]; // URI link annotations found in the PDF
  warnings: string[];
}

// ---------------------------------------------------------------- claims

export type VerifyStatus =
  | "verified" // exact or normalised match on the claimed page
  | "moved" // found on a different page (page corrected)
  | "fuzzy" // near match: shown with a warning, never trusted for gates
  | "not_found"
  | "value_mismatch" // quote found but the number in the value is not in it
  | "unchecked";

export type ClaimSource = "header_regex" | "extractor" | "system1" | "system2" | "listing" | "person";

export interface Claim {
  claimId: string;
  tenderId: string;
  field: string;
  value: string;
  text: string;
  quote: string;
  fileId: string;
  page: number;
  charStart: number | null;
  charEnd: number | null;
  status: VerifyStatus;
  source: ClaimSource;
  model: string;
}

export const isVerified = (c: Pick<Claim, "status">) => c.status === "verified" || c.status === "moved";

// ---------------------------------------------------------------- extraction

export interface BoqLine {
  item: string;
  description: string;
  quantity: number | null;
  unit: string;
  claimId: string;
}

export interface TenderFields {
  bidEndAt: string | null;
  bidOpenAt: string | null;
  prebidAt: string | null;
  emdAmountInr: number | null;
  emdExemptMse: boolean | null;
  estimatedValueInr: number | null;
  minTurnoverInr: number | null;
  oemTurnoverInr: number | null;
  pastExperienceYears: number | null;
  mseRelaxation: boolean | null;
  startupRelaxation: boolean | null;
  bisIsiRequired: boolean | null;
  oemAuthorisationRequired: boolean | null;
  deliveryLocation: string;
  deliveryDays: number | null;
  totalQuantity: number | null;
  boq: BoqLine[];
  itemsSummary: string;
  claimIds: Record<string, string>; // field -> claimId
}

export const emptyFields = (): TenderFields => ({
  bidEndAt: null,
  bidOpenAt: null,
  prebidAt: null,
  emdAmountInr: null,
  emdExemptMse: null,
  estimatedValueInr: null,
  minTurnoverInr: null,
  oemTurnoverInr: null,
  pastExperienceYears: null,
  mseRelaxation: null,
  startupRelaxation: null,
  bisIsiRequired: null,
  oemAuthorisationRequired: null,
  deliveryLocation: "",
  deliveryDays: null,
  totalQuantity: null,
  boq: [],
  itemsSummary: "",
  claimIds: {},
});

// ---------------------------------------------------------------- System 1

export type Primitive = "choice" | "noul" | "score";

export interface Answer {
  questionId: string;
  primitive: Primitive;
  value: string;
  probabilities: Record<string, number>;
  pAct: number; // probability of the option we act on
  confidence: number;
  score: number | null; // expected level for score primitives
  reasonCode: string;
  model: string;
  latencyMs: number | null;
}

export type GateStatus = "pass" | "pass_exempt" | "fail" | "unknown";

export interface Gate {
  gateId: string;
  status: GateStatus;
  label: string;
  required: string;
  ours: string;
  claimIds: string[];
}

export type Decision = "shortlist" | "review" | "expiring" | "ineligible" | "reject" | "spot_check" | "queued";

export interface ScoreCard {
  tenderId: string;
  score: number;
  scoreMin: number;
  scoreMax: number;
  fit: number;
  cMin: number;
  decision: Decision;
  escalate: boolean;
  reasons: string[];
  answers: Answer[];
  gates: Gate[];
  rubricVersion: string;
  thresholdVersion: string;
  matchedProducts: string[];
  scorer: string; // "jev" | "llm" | "none"
  // "listing": System 1 scored it from the portal listing alone (title, buyer, place, quantity), before the
  // documents were read. "documents" (or unset): scored after the full read, with the gates checked.
  stage?: "listing" | "documents";
  triageRules?: string; // the set-aside rule a listing score was judged under
}

// ---------------------------------------------------------------- System 2

export interface ExplanationSection {
  heading: string;
  claimIds: string[];
}

export interface Explanation {
  tenderId: string;
  summary: string;
  sections: ExplanationSection[];
  verifiedRatio: number;
  hidden: boolean;
  model: string;
}

// ---------------------------------------------------------------- tender

export type TenderStatus = "new" | "updated" | "scored" | "error";
export type HumanDecision = "bid" | "no_bid" | "hold";

export interface Tender {
  tenderId: string;
  listing: Listing;
  seenOn: string[];
  duplicateOf: string | null;
  documents: DocumentFile[];
  skippedLinks: SkippedLink[];
  fields: TenderFields;
  claims: Claim[];
  scorecard: ScoreCard | null;
  explanation: Explanation | null;
  brief?: Brief | null;
  briefProblem?: string | null; // why the last try to read the items and terms failed
  briefAt?: string | null;
  briefKey?: string | null; // the documents it was read from (docsKey)
  status: TenderStatus;
  version: number;
  corrigenda: string[];
  chunksRead: string[];
  errors: string[];
  steps: Record<string, number>; // step -> version it last completed for (idempotent resume)
}

// ---------------------------------------------------------------- run

export type RunStatus = "running" | "done" | "partial" | "failed" | "cancelled";
export type RunTrigger = "schedule" | "manual" | "check"; // check: a daytime look at the portals found something

/** What one model cost in a run: every call to it, its tokens and dollars. */
export interface ModelCost {
  model: string;
  calls: number;
  inputTokens: number;
  outputTokens: number;
  cachedTokens?: number; // input tokens read from the prompt cache
  usd: number;
}

export interface RunSummary {
  runId: string;
  runDate: string;
  slot: string | null;
  trigger: RunTrigger;
  status: RunStatus;
  portals: PortalResult[];
  tendersNew: number;
  tendersUpdated: number;
  processed: number;
  shortlisted: number;
  review: number;
  escalated: number;
  costUsd: number;
  costByModel?: ModelCost[]; // absent on runs from before it was recorded
  alerts: string[];
  startedAt: string;
  finishedAt: string | null;
  stage: string;
  progress: { done: number; total: number };
  pause?: "asked" | "paused"; // asked: it pauses after the step it is on
}

export type EventLevel = "info" | "warning" | "error";

export interface RunEvent {
  n: number;
  runId: string;
  ts: string;
  level: EventLevel;
  stage: string;
  portal: string | null;
  tenderId: string | null;
  message: string;
}

/** Notes recorded on a tender that are not processing failures (a missing key, a model fallback). */
export const isSoftNote = (e: string) => e.startsWith("Field extraction model unavailable") || e.includes("has no key set");

/** Names the exact files a tender has now; a changed or added file gives another key. */
export const docsKey = (t: Pick<Tender, "documents">) => t.documents.map((d) => d.sha256.slice(0, 12)).sort().join("-");
