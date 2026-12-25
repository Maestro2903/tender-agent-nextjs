/** Tells the server when a page breaks in the browser, once for each fault while the page is open. */
const told = new Set<string>();
/** Not faults of ours: a request cut off by leaving, an extension, a layout notice,
 * a tab left open while a new version went live. */
const NOISE = /ResizeObserver|AbortError|aborted|Load failed|Failed to fetch|NetworkError|extension:\/\/|^Script error\.?$|ChunkLoadError|Failed to load chunk|dynamically imported module|NEXT_(REDIRECT|NOT_FOUND)|Transition was (skipped|aborted)/i;

export function reportProblem(error: unknown): void {
  const e = error instanceof Error ? error : new Error(String(error));
  const text = `${e.name}: ${e.message}`;
  if (NOISE.test(text) || NOISE.test(e.stack ?? "") || told.has(text) || told.size > 20) return;
  told.add(text);
  void fetch("/api/problems", { method: "POST", keepalive: true, headers: { "content-type": "application/json" }, body: JSON.stringify({ message: text.slice(0, 1000), stack: (e.stack ?? "").slice(0, 6000), page: location.pathname }) }).catch(() => undefined);
}
