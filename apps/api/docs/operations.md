# Operations

## Logs

Workers Logs is on (`observability` in `cloudflare.config.ts`). View it in the Cloudflare dashboard under
Workers, `quantchat-api`, Logs, or stream it with `cf observability tail`.

- Automatic invocation logs are off, because the WebSocket URL carries the access token.
- The Worker writes one JSON line for every server error, rate-limit refusal, request slower than 2 s,
  and operator action: `{"event","route","code","ms"}`. It contains no URL query, body, token or user text.
- Retention is a few days (see the current [Workers Logs limits](https://developers.cloudflare.com/workers/observability/logs/workers-logs/)).
  If the law requires longer retention (CERT-In asks for 180 days), logs must be shipped elsewhere. That is not set up.

## Backup

```
cf auth login
node scripts/backup-d1.mjs <directory outside the repository>
```

The script writes the schema and every row as SQL, loads the file into a local SQLite to check the row counts, and
prints the Time Travel bookmark. The file holds personal data and password hashes: keep it encrypted and delete old copies.
It is not scheduled. Run it before every migration. It is slow: about 4 minutes for an almost empty database.

Writes made while it runs may be only partly included. `cf d1 export` does not exist in the `cf` version pinned here.

Not covered: R2 media, and the Durable Objects (undelivered inbox, sockets, rate-limit counters, ringing calls).
Message history is in D1, so losing a Durable Object loses no history.

## Restore

**Undo a bad migration or delete** (keeps the same database). Time Travel covers the last 7 days on the free plan.

```
cf d1 time-travel get-bookmark 9a2eb167-07cd-48eb-b95f-c76372c1f90e --timestamp 2026-01-01T10:00:00Z
cf d1 time-travel restore 9a2eb167-07cd-48eb-b95f-c76372c1f90e --bookmark <bookmark>
```

A restore overwrites the database. Note the current bookmark first, so the restore itself can be undone.
Anything written after the chosen point is lost.

**Rebuild from a backup file** (older than the Time Travel window, or a new account):

1. `cf d1 create --name quantchat-restore`
2. Load the file. `wrangler d1 execute quantchat-restore --remote --file <backup.sql>` accepts large files but needs
   `wrangler login` or `CLOUDFLARE_API_TOKEN`.
3. Put the new database id into `cloudflare.config.ts` and `wrangler.jsonc`, then deploy.

The restore-from-file steps have not been rehearsed against Cloudflare.

## Reports

There is no admin web page. Use:

```
QC_URL=https://quantchat-api.quantrinity.workers.dev QC_ADMIN_TOKEN=... node scripts/reports.mjs list
node scripts/reports.mjs remove <reportId>
node scripts/reports.mjs dismiss <reportId>
```

## Load

`test/load.test.ts` runs in CI on Miniflare: a full group with every member connected, concurrent senders,
then everyone reconnecting at once. It checks that nothing is lost, duplicated or reordered. Its timings say nothing
about production. Do not load test the deployed Worker: the account's free quota is shared with other Workers.
