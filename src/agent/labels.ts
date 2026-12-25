/** Names shown to people, shared by the agent and the web app. */
export const FIELD_LABELS: Record<string, string> = {
  bidEndAt: "Bid closes",
  bidOpenAt: "Bid opens",
  prebidAt: "Pre-bid meeting",
  emdAmountInr: "EMD",
  emdExemptMse: "EMD exempt for MSE",
  estimatedValueInr: "Estimated value",
  minTurnoverInr: "Minimum turnover",
  oemTurnoverInr: "OEM turnover",
  pastExperienceYears: "Past experience",
  mseRelaxation: "MSE relaxation",
  startupRelaxation: "Startup relaxation",
  bisIsiRequired: "BIS / ISI required",
  oemAuthorisationRequired: "OEM authorisation",
  deliveryLocation: "Delivery location",
  deliveryDays: "Delivery period",
  totalQuantity: "Total quantity",
  itemsSummary: "Items",
  boq: "BoQ line",
};

/** Headings of a write-up, in order. */
export const SECTIONS = ["What is being asked", "What fits", "What doesn't", "Why this decision"] as const;

/** Kinds of company document. */
export const DOC_KINDS: Record<string, string> = {
  brochure: "Brochure or catalogue",
  certificate: "Certificate or licence",
  work_order: "Work order or completion",
  financial: "Financial statement",
  test_report: "Test report",
  other: "Other",
};

/** What a term of the agreement is about, in the order a bid team works through them. */
export const TERM_TOPICS = {
  documents: "Documents to submit",
  eligibility: "Who may bid",
  sample: "Samples",
  delivery: "Delivery",
  installation: "Installation",
  inspection: "Inspection and testing",
  payment: "Payment",
  warranty: "Warranty",
  support: "Service and support",
  penalty: "Penalties",
  security: "Security deposit",
  legal: "Legal",
  other: "Other terms",
} as const;
export type TermTopic = keyof typeof TERM_TOPICS;
