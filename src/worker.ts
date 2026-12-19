/**
 * Worker entry: the Astro dashboard handles HTTP; the cron trigger runs the schedule check; the
 * TenderAgent Durable Object runs the LangGraph pipeline.
 */
import { handle } from "@astrojs/cloudflare/handler";
import { tick } from "./agent/scheduler";

export { TenderAgent } from "./agent/director";

export default {
  fetch: handle,
  async scheduled(controller, env, ctx) {
    ctx.waitUntil(
      tick(env, new Date(controller.scheduledTime)).then(
        (log) => log.length && console.log("tick", log.join("; ")),
        (e) => console.error("tick failed", e),
      ),
    );
  },
} satisfies ExportedHandler<Env>;
