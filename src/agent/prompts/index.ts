/**
 * Every system prompt the agent uses, in one place and versioned.
 *
 * A system prompt is built from stable parts only, in a fixed order, so Claude's prompt cache can reuse it
 * across every tender in a run and every question in Ask:
 *
 *   agent.md (who we are, how we work, the words we use)
 *   + the company profile, for the jobs that need it (write-ups, Ask)
 *   + the task prompt (extract.md, explain.md, ask.md, ...)
 *
 * The tender text, the catalogue matches and the question go in the user turn, after the cached prefix.
 * Change a prompt file and bump PROMPT_VERSION, so results can be traced to the prompt that made them.
 */
import agent from "./agent.md?raw";
import ask from "./ask.md?raw";
import browser from "./browser.md?raw";
import explain from "./explain.md?raw";
import extract from "./extract.md?raw";
import score from "./score.md?raw";

export const PROMPT_VERSION = "p-2026-12-19";

const TASKS = { extract, explain, ask, score, browser } as const;
export type PromptTask = keyof typeof TASKS;

/** The full system prompt for a task. `company` is the company profile text, for tasks that need it. */
export function systemPrompt(task: PromptTask, company?: string): string {
  const parts = [agent.trim()];
  if (company) parts.push(`# Our company (the profile people keep on the Company page)\n\n${company.trim()}`);
  parts.push(TASKS[task].trim());
  return parts.join("\n\n");
}
