// @ts-check
import { defineConfig } from "astro/config";
import cloudflare from "@astrojs/cloudflare";

export default defineConfig({
  output: "server",
  adapter: cloudflare({
    imageService: "passthrough",
    // Workers AI reaches Cloudflare's network from local dev only through a remote dev session, which needs
    // a token allowed to create Worker previews. Opt in with CF_REMOTE_DEV=1; otherwise dev runs fully local
    // and the agent reports Workers AI as unavailable (it works natively once deployed).
    remoteBindings: process.env.CF_REMOTE_DEV === "1",
  }),
  session: false,
  devToolbar: { enabled: false }, // the floating dev pill sits over the page in local development
  // Pages load on hover (or touch) so a click shows them at once; the ClientRouter swaps them in place.
  prefetch: { prefetchAll: true, defaultStrategy: "hover" },
  security: { checkOrigin: true },
});
