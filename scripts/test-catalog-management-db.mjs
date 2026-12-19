// Database tests for 0039 (admin catalog management). Runs ONLY against a
// throwaway LOCAL Postgres — never production:
//
//   PGHOST=127.0.0.1 PGPORT=54329 PGUSER=postgres node scripts/test-catalog-management-db.mjs
//
// Creates a fresh database, loads the Supabase + live-catalog stand-ins,
// applies 0039 twice (proving it is rerunnable), runs the checks, applies
// the rollback, re-applies 0039, then drops the database.
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import pg from "pg";

const HOST = process.env.PGHOST ?? "127.0.0.1";
if (!["127.0.0.1", "localhost", "::1"].includes(HOST)) {
  console.error(`Refusing to run database tests against a non-local host: ${HOST}`);
  process.exit(1);
}
const base = {
  host: HOST,
  port: Number(process.env.PGPORT ?? 5432),
  user: process.env.PGUSER ?? "postgres",
  password: process.env.PGPASSWORD,
};
const ROOT = join(dirname(fileURLToPath(import.meta.url)), "../supabase");
const DB = `bw_test_catalog_${process.pid}`;
const sql = (path) => readFileSync(join(ROOT, path), "utf8");

async function run(client, notices, path, { report = false } = {}) {
  notices.length = 0;
  try {
    await client.query(sql(path));
  } catch (error) {
    console.error(`FAILED in ${path}: ${error.message}`);
    throw error;
  }
  if (report) {
    for (const message of notices) {
      if (message.startsWith("ok - ") || message.startsWith("PASSED")) console.log(message);
    }
  }
}

const admin = new pg.Client({ ...base, database: "postgres" });
await admin.connect();
await admin.query(`drop database if exists ${DB}`);
await admin.query(`create database ${DB} encoding 'UTF8' lc_collate 'C' lc_ctype 'C' template template0`);

let failed = false;
try {
  const client = new pg.Client({ ...base, database: DB });
  const notices = [];
  client.on("notice", (notice) => notices.push(notice.message));
  await client.connect();
  try {
    await run(client, notices, "tests/00_supabase_stub.sql");
    await run(client, notices, "tests/60_catalog_stub.sql");
    await run(client, notices, "migrations/0039_store_admin_catalog_management.sql");
    await run(client, notices, "migrations/0039_store_admin_catalog_management.sql"); // rerun
    console.log("--- 0039 applied twice");
    await run(client, notices, "tests/61_catalog_management_test.sql", { report: true });

    // Rollback refuses while product audit history exists ...
    let refused = false;
    try {
      await client.query(sql("rollback/0039_down.sql"));
    } catch (error) {
      refused = /rollback refused/.test(error.message);
      await client.query("rollback").catch(() => {});
    }
    if (!refused) throw new Error("FAIL 0039 rollback did not refuse with audit history present");
    console.log("ok - rollback refuses while product audit history exists");

    // ... and is clean once that history has been removed explicitly.
    await client.query(
      "delete from public.storefront_presentation_audit_log where action like 'product_%'",
    );
    const before = await client.query("select count(*)::int as n from public.gamepasses");
    await run(client, notices, "rollback/0039_down.sql");
    const after = await client.query("select count(*)::int as n from public.gamepasses");
    if (before.rows[0].n !== after.rows[0].n) throw new Error("FAIL rollback changed gamepasses");
    console.log("ok - rollback leaves every gamepasses row in place");
    await run(client, notices, "migrations/0039_store_admin_catalog_management.sql");
    console.log("ok - 0039 re-applies after rollback");
  } finally {
    await client.end();
  }
} catch (error) {
  failed = true;
  console.error(error.message);
} finally {
  await admin.query(`drop database if exists ${DB}`);
  await admin.end();
}

if (failed) {
  console.error("Catalog management DB tests FAILED");
  process.exit(1);
}
console.log("Catalog management DB tests PASSED");
