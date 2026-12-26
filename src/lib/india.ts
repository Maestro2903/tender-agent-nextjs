/**
 * Two public sites answer visitors in India and drop every connection from abroad. The agent's server is in Singapore,
 * so on Render it asks for their pages through /api/india, a route of the dashboard, which Vercel runs in Mumbai.
 * Only these two hosts: the route fetches nothing else.
 */
export const INDIA_ONLY = ["pnb.bank.in", "pudutenders.gov.in"];
export const indiaOnly = (url: string): boolean => {
  const u = URL.canParse(url) ? new URL(url) : null;
  return !!u && u.protocol === "https:" && !u.port && !u.username && INDIA_ONLY.includes(u.hostname);
};
export interface Asked { url: string; method: "GET" | "POST"; headers: Record<string, string>; body?: string }
