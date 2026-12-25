import type { Role } from "../src/lib/auth";

export const env = process.env as Env;
export type App = { Variables: { user: string; role: Role } };

/** Where people open the dashboard (links in notifications, the cookie's Secure flag). */
export const publicUrl = (env.PUBLIC_URL ?? "http://localhost:3100").split(",")[0].trim().replace(/\/$/, "");
