/**
 * tender-agent-egress: a private Worker (no public URL) that makes the portal requests for the agent.
 * It is pinned near Mumbai with targeted placement, because GeM and some state portals refuse connections
 * from Cloudflare locations outside India. The agent calls it through a service binding (EGRESS); it only
 * fetches government tender portals.
 */
const ALLOWED = [/(^|\.)gem\.gov\.in$/i, /(^|\.)eprocure\.gov\.in$/i, /(^|\.)tntenders\.gov\.in$/i, /(^|\.)nic\.in$/i, /(^|\.)gov\.in$/i];

export default {
  async fetch(request: Request): Promise<Response> {
    let url: URL;
    try {
      url = new URL(request.url);
    } catch {
      return new Response("Bad request", { status: 400 });
    }
    if (url.protocol !== "https:" || !ALLOWED.some((re) => re.test(url.hostname))) {
      return new Response("Host not allowed", { status: 403 });
    }
    return fetch(request);
  },
};
