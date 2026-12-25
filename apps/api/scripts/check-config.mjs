// Tests run against wrangler.jsonc but `cf deploy` reads cloudflare.config.ts. Fail if they drift apart.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import config from "../cloudflare.config.ts";

const wrangler = JSON.parse(readFileSync(new URL("../wrangler.jsonc", import.meta.url), "utf8").replace(/^\s*\/\/.*$/gm, ""));
const deployed = config.worker;
const bindings = Object.entries(deployed.env);
const ofType = (type) => bindings.filter(([, b]) => b.type === type);

assert.equal(deployed.name, wrangler.name);
assert.equal(deployed.entrypoint, wrangler.main);
assert.equal(deployed.compatibilityDate, wrangler.compatibility_date);
assert.deepEqual(deployed.compatibilityFlags, wrangler.compatibility_flags);
assert.equal(deployed.observability.logs.invocationLogs, wrangler.observability.logs.invocation_logs);
assert.deepEqual(
  ofType("d1").map(([binding, b]) => [binding, b.name, b.id]),
  wrangler.d1_databases.map((d) => [d.binding, d.database_name, d.database_id]),
);
assert.deepEqual(
  ofType("r2").map(([binding, b]) => [binding, b.name]),
  wrangler.r2_buckets.map((r) => [r.binding, r.bucket_name]),
);
assert.deepEqual(
  ofType("durable-object").map(([binding, b]) => [binding, b.exportName]),
  wrangler.durable_objects.bindings.map((d) => [d.name, d.class_name]),
);
assert.deepEqual(Object.keys(deployed.exports), wrangler.migrations.flatMap((m) => m.new_sqlite_classes));
console.log("cloudflare.config.ts matches wrangler.jsonc");
