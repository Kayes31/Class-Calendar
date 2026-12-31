import { connect } from "../lib/firebase.mjs";
import { announce, answered, asked, caller, mayPost } from "../lib/push.mjs";

const reply = (status, data) => Response.json(data, { status });

export default async (req) => {
  if (req.method !== "POST") return reply(405, { error: "POST only" });
  const fb = connect();
  if (!fb) return reply(503, { error: "Notifications are not set up" });
  let who;
  try {
    who = await fb.auth.verifyIdToken((req.headers.get("authorization") || "").replace("Bearer ", ""));
  } catch {
    return reply(401, { error: "Log in first" });
  }
  const { classId, itemId, kind, guest } = await req.json().catch(() => ({}));
  const ok = (x) => typeof x === "string" && /^[a-z0-9-]{1,120}$/i.test(x);
  if (!ok(classId) || (itemId && !ok(itemId))) return reply(400, { error: "Bad request" });
  if (kind === "ask") {
    const roll = await caller(fb.db, who.uid, who.email);
    if (!roll) return reply(403, { error: "Not allowed" });
    return reply(200, { sent: await asked(fb.db, fb.messaging, fb.remove, classId, roll) });
  }
  if (!(await mayPost(fb.db, who.uid, who.email, classId))) return reply(403, { error: "Not allowed" });
  if (kind === "answer") {
    if (!/^\d{6,12}$/.test(guest || "")) return reply(400, { error: "Bad request" });
    return reply(200, { sent: await answered(fb.db, fb.messaging, fb.remove, classId, guest) });
  }
  return reply(200, { sent: await announce(fb.db, fb.messaging, fb.remove, classId, itemId) });
};
