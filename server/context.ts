import type { z } from "zod";
import type { Entry } from "../src/agent/audit";
import type { Role } from "../src/lib/auth";

export const env = process.env as Env;
export type App = { Variables: { user: string; role: Role; perms: string[]; person: string | undefined; audit: Entry | null | undefined } }; // person: the id of a staff login

/** Where people open the dashboard (links in notifications, the cookie's Secure flag). */
export const publicUrl = (env.PUBLIC_URL ?? "http://localhost:3100").split(",")[0].trim().replace(/\/$/, "");

/** Something the caller got wrong. The message is shown to them as it is (index.ts answers with it). */
export class Refused extends Error {
  constructor(message: string, readonly status: 400 | 403 | 404 = 400) {
    super(message);
  }
}

/** What was sent, checked. The first thing wrong with it is said in words. */
export const read = async <T>(c: { req: { json: () => Promise<unknown> } }, schema: z.ZodType<T>): Promise<T> => {
  return checked(schema, await c.req.json().catch(() => ({})));
};
export const checked = <T>(schema: z.ZodType<T>, value: unknown): T => {
  const r = schema.safeParse(value);
  if (r.success) return r.data;
  const i = r.error.issues[0];
  throw new Refused(i.message.startsWith("Invalid") ? `${String(i.path.at(-1) ?? "That")}: ${i.message}` : i.message);
};

/** The form that was sent; anything else is refused, not a server error. */
export const formOf = (c: { req: { raw: Request } }): Promise<FormData> =>
  c.req.raw.formData().catch(() => {
    throw new Refused("Send this as a form");
  });

export const COOKIE_FLAGS = `Path=/; HttpOnly; SameSite=Lax${publicUrl.startsWith("https:") ? "; Secure" : ""}`;

export const can = (c: { get: (k: "perms") => string[] }, perm: string): boolean => c.get("perms").includes(perm);
