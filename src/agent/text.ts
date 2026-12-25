/** The agent's markdown files (prompts, map, runbook), read once at start. */
import { readFileSync } from "node:fs";

export const readText = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");

export const memoryMap = readText("memory/MAP.md");
export const runbook = readText("memory/RUNBOOK.md");
