/**
 * The catalogue people edit. catalogue.json is the starting point; a saved row replaces the product with the
 * same id, and a deleted row hides it. loadCompany() loads both before anything matches or prices a tender.
 */
import { getDb } from "../db";
import { files } from "../files";
import { nowIso } from "../time";
import catalogue from "./catalogue.json";
import type { Product } from "./index";

const STARTING = catalogue as Product[];
type Row = { id: string; json: string; deleted_at: string | null };

export async function readProducts(env: Env): Promise<Product[]> {
  const rows = (await (await getDb(env)).prepare("SELECT id, json, deleted_at FROM products").all<Row>()).results;
  const saved = new Map(rows.map((r) => [r.id, r]));
  const kept = STARTING.filter((p) => !saved.has(p.id));
  return [...rows.filter((r) => !r.deleted_at).map((r) => JSON.parse(r.json) as Product), ...kept].sort((a, b) => a.name.localeCompare(b.name));
}

export async function saveProduct(env: Env, p: Product, by: string): Promise<void> {
  await (await getDb(env))
    .prepare("INSERT INTO products (id, json, deleted_at, updated_at, updated_by) VALUES (?1, ?2, NULL, ?3, ?4) ON CONFLICT (id) DO UPDATE SET json = ?2, deleted_at = NULL, updated_at = ?3, updated_by = ?4")
    .bind(p.id, JSON.stringify(p), nowIso(), by)
    .run();
}

export async function deleteProduct(env: Env, p: Product, by: string): Promise<void> {
  await (await getDb(env))
    .prepare("INSERT INTO products (id, json, deleted_at, updated_at, updated_by) VALUES (?1, ?2, ?3, ?3, ?4) ON CONFLICT (id) DO UPDATE SET deleted_at = ?3, updated_at = ?3, updated_by = ?4")
    .bind(p.id, JSON.stringify(p), nowIso(), by)
    .run();
}

const TYPES: [string, (b: Uint8Array) => boolean][] = [
  ["image/png", (b) => b[0] === 0x89 && b[1] === 0x50],
  ["image/jpeg", (b) => b[0] === 0xff && b[1] === 0xd8],
  ["image/webp", (b) => String.fromCharCode(...b.slice(8, 12)) === "WEBP"],
];
export const imageType = (b: Uint8Array) => TYPES.find(([, is]) => is(b))?.[0] ?? null;

export async function savePhoto(env: Env, id: string, bytes: Uint8Array): Promise<string> {
  const type = imageType(bytes);
  if (!type) throw new Error("Use a PNG, JPEG or WebP photo");
  await files(env).put(`products/${id}`, bytes, type);
  return `/files/products/${id}?v=${Date.now().toString(36)}`;
}
