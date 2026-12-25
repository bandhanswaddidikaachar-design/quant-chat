// SQL backup of the remote D1 database, verified by loading it into a local SQLite.
// Usage: node scripts/backup-d1.mjs <output-directory>      (needs `cf auth login`)
// Tables are read one page at a time, so writes made during the run may be only partly included.
// For a consistent point in time use D1 Time Travel; the bookmark printed here marks the start.
import { spawnSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, isAbsolute, join, relative, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { fileURLToPath } from "node:url";

const PAGE = 500;
const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const database = JSON.parse(readFileSync(join(root, "wrangler.jsonc"), "utf8").replace(/^\s*\/\/.*$/gm, "")).d1_databases[0];

const out = process.argv[2] ? resolve(process.argv[2]) : "";
if (!out) throw new Error("Give an output directory outside the repository");
const fromRepo = relative(resolve(root, "../.."), out);
if (!fromRepo.startsWith("..") && !isAbsolute(fromRepo)) throw new Error("The backup holds user data. Keep it outside the repository.");

function cf(...args) {
  const run = spawnSync(process.execPath, [join(root, "node_modules/cf/bin/cf"), ...args], {
    cwd: root,
    encoding: "utf8",
    maxBuffer: 256 * 1024 * 1024,
  });
  if (run.status !== 0) throw new Error(run.stderr || run.stdout);
  return JSON.parse(run.stdout);
}

const query = (sql) => cf("d1", "query", database.database_id, "--sql", sql)[0].results;
const quoted = (name) => `"${name.replaceAll('"', '""')}"`;

const bookmark = cf("d1", "time-travel", "get-bookmark", database.database_id).bookmark;
const schema = query("SELECT type, name, sql FROM sqlite_master WHERE sql IS NOT NULL ORDER BY rootpage").filter(
  (entry) => !/^(sqlite_|_cf_)/.test(entry.name),
);
const tables = schema.filter((entry) => entry.type === "table").map((entry) => entry.name);

/** One INSERT statement per row, with every value escaped by SQLite itself. */
function inserts(table) {
  const columns = query(`PRAGMA table_info(${quoted(table)})`).map((c) => c.name);
  const values = columns.map((c) => `quote(${quoted(c)})`).join(` || ',' || `);
  const names = columns.map(quoted).join(",").replaceAll("'", "''");
  const lines = [];
  for (let offset = 0; ; offset += PAGE) {
    const rows = query(
      `SELECT 'INSERT INTO ${quoted(table)} (${names}) VALUES (' || ${values} || ');' AS line
       FROM ${quoted(table)} ORDER BY rowid LIMIT ${PAGE} OFFSET ${offset}`,
    );
    lines.push(...rows.map((r) => r.line));
    if (rows.length < PAGE) return lines;
  }
}

const counts = new Map();
const statements = schema.filter((entry) => entry.type === "table").map((entry) => `${entry.sql};`);
for (const table of tables) {
  const rows = inserts(table);
  counts.set(table, rows.length);
  statements.push(...rows);
}
// Keeps AUTOINCREMENT from reusing ids of deleted rows; message ids must keep increasing.
statements.push("DELETE FROM sqlite_sequence;", ...inserts("sqlite_sequence"));
statements.push(...schema.filter((entry) => entry.type !== "table").map((entry) => `${entry.sql};`));
const sql = `${statements.join("\n")}\n`;

const check = new DatabaseSync(":memory:");
check.exec(sql);
for (const [table, expected] of counts) {
  const { n } = check.prepare(`SELECT COUNT(*) AS n FROM ${quoted(table)}`).get();
  if (n !== expected) throw new Error(`Verification failed: ${table} has ${n} rows, expected ${expected}`);
}

mkdirSync(out, { recursive: true });
const file = join(out, `${database.database_name}-${new Date().toISOString().replace(/[:.]/g, "-")}.sql`);
writeFileSync(file, sql, { mode: 0o600 });
console.log(`saved ${file}`);
console.log(`verified: ${[...counts].map(([table, n]) => `${table}=${n}`).join(" ")}`);
console.log(`time-travel bookmark at start: ${bookmark}`);
