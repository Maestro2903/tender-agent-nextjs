import { director } from "../src/agent/scheduler";
import { reader } from "../src/agent/reading";
import { loadSettings } from "../src/agent/settings";
import type { Activity } from "../src/lib/views";
import { env } from "./context";

/** What the agent is doing for one tender now; the tender page asks this while something is going on. */
export async function activity(id: string): Promise<Activity> {
  const [read, score, settings] = await Promise.all([reader(env).status(id), director(env).scoring(id), loadSettings(env)]);
  return { read, score, auto: settings.autoRead };
}
