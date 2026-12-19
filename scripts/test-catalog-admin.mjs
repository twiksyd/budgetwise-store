// Unit + static security tests for admin catalog management (/admin/catalog).
//   node --test scripts/test-catalog-admin.mjs
// Database behaviour (auth, duplicates, stale edits, archive/restore, audit)
// is covered by scripts/test-catalog-management-db.mjs against local Postgres.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  catalogNameKey,
  catalogRpcErrorMessage,
  cleanCatalogName,
  interpretCatalogRpcResult,
  parseArchiveGamepassInput,
  parseCreateGamepassInput,
  parseUpdateGamepassInput,
} from "../src/lib/catalog-admin-input.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const read = (path) => readFileSync(join(ROOT, path), "utf8");

const GAME = "10000000-0000-0000-0000-000000000001";
const PASS = "20000000-0000-0000-0000-000000000001";
const valid = { gameId: GAME, name: "Sakura Pass", robuxAmount: 99, price: 39 };
const expected = {
  name: "Sakura Pass",
  robuxAmount: 99,
  price: 39,
  displayName: null,
  availabilityStatus: "available",
  isActive: true,
};

test("valid create input is normalized", () => {
  const result = parseCreateGamepassInput({ ...valid, name: "  Sakura   Pass ", robuxAmount: "1,299", price: "₱39.50", displayName: "  " });
  assert.equal(result.ok, true);
  assert.deepEqual(result.value, { gameId: GAME, name: "Sakura Pass", robuxAmount: 1299, price: 39.5, displayName: null });
});

test("internal and ownership fields cannot be mass-assigned", () => {
  for (const key of ["your_cost", "cost", "profit", "robux_rate", "status", "user_id", "game_id", "is_active", "availability_status", "id"]) {
    const result = parseCreateGamepassInput({ ...valid, [key]: 1 });
    assert.equal(result.ok, false, key);
    assert.match(result.error, /Unexpected field/);
  }
  const update = parseUpdateGamepassInput({ ...valid, gamepassId: PASS, expected, your_cost: 0 });
  assert.equal(update.ok, false);
  const nested = parseUpdateGamepassInput({ ...valid, gamepassId: PASS, expected: { ...expected, your_cost: 0 } });
  assert.equal(nested.ok, false);
  const archive = parseArchiveGamepassInput({ gameId: GAME, gamepassId: PASS, archived: true, hardDelete: true });
  assert.equal(archive.ok, false);
});

test("invalid Robux amounts are rejected", () => {
  for (const robuxAmount of [0, -1, 1.5, "abc", "1e3", "", null, undefined, 2_000_000, NaN]) {
    assert.equal(parseCreateGamepassInput({ ...valid, robuxAmount }).ok, false, String(robuxAmount));
  }
});

test("invalid selling prices are rejected", () => {
  for (const price of [0, -5, "0", "abc", "1.234", 1.234, "", null, Infinity, 2_000_000]) {
    assert.equal(parseCreateGamepassInput({ ...valid, price }).ok, false, String(price));
  }
  assert.equal(parseCreateGamepassInput({ ...valid, price: 0.29 }).ok, true);
});

test("names are required, bounded and free of control characters", () => {
  assert.equal(parseCreateGamepassInput({ ...valid, name: "   " }).ok, false);
  assert.equal(parseCreateGamepassInput({ ...valid, name: 42 }).ok, false);
  assert.equal(parseCreateGamepassInput({ ...valid, name: "x".repeat(121) }).ok, false);
  assert.equal(parseCreateGamepassInput({ ...valid, name: "Bad\u0000Name" }).ok, false);
  assert.equal(parseCreateGamepassInput({ ...valid, displayName: "y".repeat(81) }).ok, false);
});

test("ids must be UUIDs", () => {
  assert.equal(parseCreateGamepassInput({ ...valid, gameId: "1; drop table games" }).ok, false);
  assert.equal(parseUpdateGamepassInput({ ...valid, gamepassId: "nope", expected }).ok, false);
  assert.equal(parseArchiveGamepassInput({ gameId: GAME, gamepassId: PASS, archived: "yes" }).ok, false);
});

test("edits require the snapshot the admin was looking at", () => {
  assert.equal(parseUpdateGamepassInput({ ...valid, gamepassId: PASS }).ok, false);
  assert.equal(parseUpdateGamepassInput({ ...valid, gamepassId: PASS, expected: { ...expected, availabilityStatus: "deleted" } }).ok, false);
  const ok = parseUpdateGamepassInput({ ...valid, gamepassId: PASS, expected });
  assert.equal(ok.ok, true);
  assert.deepEqual(ok.value.expected, expected);
});

test("duplicate keys match the database rule exactly (no fuzzy matching)", () => {
  assert.equal(catalogNameKey("  Sakura   PASS "), "sakura pass");
  assert.notEqual(catalogNameKey("Sakura Pass II"), catalogNameKey("Sakura Pass"));
  assert.notEqual(catalogNameKey("SakuraPass"), catalogNameKey("Sakura Pass"));
  assert.equal(cleanCatalogName(" a \t b "), "a b");
});

test("RPC outcomes map to admin-facing results", () => {
  const product = { id: PASS, gameId: GAME, name: "Sakura Pass", displayName: null, robuxAmount: 99, price: 39, availabilityStatus: "available", isActive: true, your_cost: 30 };
  const ok = interpretCatalogRpcResult({ status: "ok", changed: true, product });
  assert.equal(ok.ok, true);
  assert.equal("your_cost" in ok.product, false, "internal fields are dropped even if returned");

  const conflict = interpretCatalogRpcResult({ status: "conflict", conflict: { id: PASS, name: "VIP", archived: true } });
  assert.equal(conflict.code, "conflict");
  assert.match(conflict.error, /archived/);
  assert.match(conflict.error, /Restore/);

  assert.equal(interpretCatalogRpcResult({ status: "stale", product }).code, "stale");
  assert.equal(interpretCatalogRpcResult({ status: "cost_rate_missing" }).code, "unknown");
  assert.equal(interpretCatalogRpcResult(null).ok, false);
});

test("raised database errors become safe messages", () => {
  assert.match(catalogRpcErrorMessage({ code: "PGRST202", message: "Could not find the function" }), /0039/);
  assert.match(catalogRpcErrorMessage({ code: "42501", message: "Product x does not belong to game y" }), /doesn't belong/);
  assert.match(catalogRpcErrorMessage({ code: "42501", message: "actor is not an admin" }), /not allowed/);
  assert.match(catalogRpcErrorMessage({ code: "P0002", message: "Product x does not exist" }), /no longer exists/);
  assert.equal(catalogRpcErrorMessage({ code: "XX000", message: "internal detail" }), "Couldn't save the change. Please try again.");
});

// ---------------------------------------------------------------- static
test("every catalog Server Action authorizes before doing anything", () => {
  const source = read("src/app/admin/(protected)/catalog/actions.ts");
  assert.match(source, /^"use server";/);
  const actions = [...source.matchAll(/export async function (\w+)\([^)]*\)[^{]*\{\r?\n([^\r\n]*)/g)];
  assert.equal(actions.length, 3);
  for (const [, name, firstLine] of actions) {
    assert.match(firstLine, /await requireAdmin\(\)/, `${name} must call requireAdmin() first`);
  }
  assert.doesNotMatch(source, /\.from\("gamepasses"\)/, "writes only through the 0039 RPCs");
  assert.doesNotMatch(source, /\.delete\(/, "no hard deletes");
});

test("catalog pages authorize before reading", () => {
  for (const path of ["src/app/admin/(protected)/catalog/page.tsx", "src/app/admin/(protected)/catalog/[gameId]/page.tsx"]) {
    const source = read(path);
    const guard = source.indexOf("await requireAdmin()");
    assert.ok(guard > 0, `${path} calls requireAdmin()`);
    assert.ok(guard < source.indexOf("getCatalogGamesForAdmin()") || guard < source.indexOf("getGameCatalogForAdmin("), `${path} guards before reading`);
  }
});

test("admin catalog reads never select internal financial columns", () => {
  const source = read("src/lib/queries/admin-game-catalog.ts");
  const selects = [...source.matchAll(/\.select\("([^"]*)"\)/g)].map((match) => match[1]);
  assert.ok(selects.length >= 5);
  for (const columns of selects) {
    assert.doesNotMatch(columns, /cost|profit|robux_rate|competitor|suggested|\*/, columns);
  }
});

test("client components never touch the service-role client or cost data", () => {
  for (const path of ["src/components/admin/game-product-catalog.tsx", "src/components/admin/catalog-game-picker.tsx"]) {
    const source = read(path);
    assert.match(source, /^"use client";/);
    assert.doesNotMatch(source, /supabase\/admin|SERVICE_ROLE|createAdminClient/);
    assert.doesNotMatch(source, /your_cost|profit|robux_rate|costPerRobux/i);
  }
});

test("0039 grants the mutation RPCs to service_role only", () => {
  const sql = read("supabase/migrations/0039_store_admin_catalog_management.sql");
  for (const fn of ["store_admin_create_gamepass", "store_admin_update_gamepass", "store_admin_set_gamepass_archived"]) {
    assert.match(sql, new RegExp(`revoke all on function public\\.${fn}\\([^)]*\\) from public, anon, authenticated;`));
    const grants = [...sql.matchAll(new RegExp(`grant execute on function public\\.${fn}\\([^)]*\\) to ([^;]+);`, "g"))];
    assert.deepEqual(grants.map((grant) => grant[1].trim()), ["service_role"]);
  }
  assert.doesNotMatch(sql, /delete from public\.gamepasses/i);
  assert.doesNotMatch(sql, /store_catalog_cost_rates|create table/i, "no new tables: fixed 290/1,000 basis");
  assert.match(sql, /round\(p_robux_amount \* 0\.29, 2\)/);
  assert.doesNotMatch(sql, /update public\.gamepasses\s+set[^;]*where (?!id = p_gamepass_id)/i, "updates only target one product id");
  assert.doesNotMatch(sql, /\bexecute\s+format|execute\s+'/i, "no dynamic SQL");
  const definers = (sql.match(/security definer/g) ?? []).length;
  const searchPaths = (sql.match(/set search_path = pg_catalog, pg_temp/g) ?? []).length;
  assert.ok(searchPaths >= definers, "every SECURITY DEFINER function pins search_path");
});
