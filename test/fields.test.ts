import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

/** A hint inside a field may be a search, a format, a zero or what happens when it is empty; never a made-up value. */
const FINE = /^(Search|Find|Title, buyer|Add an item|Write a note|Type and press Enter|Ask about|Same as below|0$|hh:mm|dd\/mm|name@company\.com|https:\/\/)/;
const files = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap((f) => (f.isDirectory() ? files(join(dir, f.name)) : /\.tsx?$/.test(f.name) ? [join(dir, f.name)] : []));

describe("fields", () => {
  it("have no example that looks filled in", () => {
    const bad = files("src").flatMap((f) => [...readFileSync(f, "utf8").matchAll(/placeholder(?:=|: )["`]([^"`]+)["`]/g)].filter((m) => !FINE.test(m[1])).map((m) => `${f}: ${m[1]}`));
    expect(bad).toEqual([]);
  });
});
