import type { Role } from "../src/lib/auth";

export const env = process.env as Env;
export type App = { Variables: { user: string; role: Role; perms: string[]; person: string | undefined } }; // person: the id of a staff login

/** Where people open the dashboard (links in notifications, the cookie's Secure flag). */
export const publicUrl = (env.PUBLIC_URL ?? "http://localhost:3100").split(",")[0].trim().replace(/\/$/, "");

/** Something the caller got wrong. The message is shown to them as it is (index.ts answers with it). */
export class Refused extends Error {
  constructor(message: string, readonly status: 400 | 403 | 404 = 400) {
    super(message);
  }
}

/** The form that was sent; anything else is refused, not a server error. */
export const formOf = (c: { req: { raw: Request } }): Promise<FormData> =>
  c.req.raw.formData().catch(() => {
    throw new Refused("Send this as a form");
  });

export const COOKIE_FLAGS = `Path=/; HttpOnly; SameSite=Lax${publicUrl.startsWith("https:") ? "; Secure" : ""}`;

export const can = (c: { get: (k: "perms") => string[] }, perm: string): boolean => c.get("perms").includes(perm);
