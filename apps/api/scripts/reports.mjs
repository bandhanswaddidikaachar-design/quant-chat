// Operator review of user reports, and the takedown actions that go with them.
// Usage (QC_URL and QC_ADMIN_TOKEN set):
//   node scripts/reports.mjs list [open|actioned|dismissed]
//   node scripts/reports.mjs remove <reportId>     takes down the reported item, then marks the report actioned
//   node scripts/reports.mjs dismiss <reportId>
const base = (process.env.QC_URL ?? "").replace(/\/$/, "");
const adminToken = process.env.QC_ADMIN_TOKEN ?? "";
if (!base || !adminToken) throw new Error("Set QC_URL and QC_ADMIN_TOKEN");

async function admin(path, body) {
  const response = await fetch(`${base}/admin/${path}`, {
    method: "POST",
    headers: { "content-type": "application/json", "x-admin-token": adminToken },
    body: JSON.stringify(body),
  });
  const reply = await response.json();
  if (!reply.success) throw new Error(`${path} -> ${reply.code} ${reply.msg}`);
  return reply.data;
}

const STATUS = { open: 0, actioned: 1, dismissed: 2 };
/** How each kind of reported item is taken down. A reported user is disabled, which can be undone. */
const REMOVE = {
  message: (id) => ["message/remove", { msgId: id }],
  feed: (id) => ["feed/remove", { feedId: id }],
  comment: (id) => ["comment/remove", { commentId: id }],
  group: (id) => ["group/remove", { roomId: id }],
  story: (id) => ["story/remove", { storyId: id }],
  channel: (id) => ["channel/remove", { channelId: id }],
  channelPost: (id) => ["channel/post/remove", { postId: id }],
  user: (id) => ["user", { uid: id, disabled: true }],
};

/** Reported text is untrusted: strip control characters so it cannot drive the terminal. */
const printable = (value) => String(value).replace(/[\u0000-\u001f\u007f-\u009f]/g, " ");

const [command, argument] = process.argv.slice(2);

if (command === "list") {
  const status = STATUS[argument ?? "open"];
  if (status === undefined) throw new Error("Status is open, actioned or dismissed");
  let after = 0;
  let total = 0;
  for (;;) {
    const page = await admin("reports", { status, after });
    for (const r of page) {
      console.log(`#${r.id}  ${new Date(r.created_at).toISOString()}  ${r.target_type} ${r.target_id}  by user ${r.reporter_id}`);
      console.log(`    reason: ${printable(r.reason)}`);
      console.log(`    seen:   ${printable(JSON.stringify(r.snapshot)).slice(0, 400)}`);
    }
    total += page.length;
    if (page.length < 100) break;
    after = page.at(-1).id;
  }
  console.log(`${total} report(s)`);
} else if (command === "remove" || command === "dismiss") {
  const id = Number(argument);
  const [report] = await admin("reports", { status: 0, after: id - 1 });
  if (report?.id !== id) throw new Error(`No open report #${argument}`);
  if (command === "remove") {
    const [path, body] = REMOVE[report.target_type](report.target_id);
    await admin(path, body);
    console.log(`removed ${report.target_type} ${report.target_id}`);
  }
  await admin("report/resolve", { id, status: command === "remove" ? STATUS.actioned : STATUS.dismissed });
  console.log(`report #${id} ${command === "remove" ? "actioned" : "dismissed"}`);
} else {
  console.log("Usage: node scripts/reports.mjs list [open|actioned|dismissed] | remove <id> | dismiss <id>");
  process.exitCode = 1;
}
