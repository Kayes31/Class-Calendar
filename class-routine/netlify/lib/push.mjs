export const OWNER = "AR66QPSNfLUnwmaxc7SNAAsi3Tp1";

const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const NAMES = { quiz: "quiz", exam: "exam", assignment: "assignment", notice: "notice", holiday: "holiday" };

export const plain = (x) => String(x || "").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "");

export const today = (now = new Date()) =>
  new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Dhaka", year: "numeric", month: "2-digit", day: "2-digit" }).format(now);

export function addDays(day, n) {
  const d = new Date(day + "T00:00:00Z");
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

export function showDay(day) {
  const d = new Date(day + "T00:00:00Z");
  return `${DAYS[d.getUTCDay()]} ${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}`;
}

export function showTime(t) {
  if (!t) return "";
  const [h, m] = t.split(":").map(Number);
  return `${h % 12 || 12}:${String(m).padStart(2, "0")} ${h < 12 ? "AM" : "PM"}`;
}

const line = (...parts) => parts.filter(Boolean).join(", ");

export async function people(db, classId, course, everyone) {
  const list = new Map();
  const members = await db.collection("users").where("classId", "==", classId).get();
  members.docs.forEach((d) => {
    if (!d.data().blocked) list.set(d.id, "");
  });
  const guests = await db.collection(`rooms/${classId}/guests`).get();
  for (const g of guests.docs) {
    const subjects = g.data().subjects || [];
    const match = course ? subjects.some((s) => plain(s) === plain(course)) : everyone && subjects.length > 0;
    if (!match || list.has(g.id)) continue;
    const user = await db.doc("users/" + g.id).get();
    if (user.exists && !user.data().blocked) list.set(g.id, classId + "/");
  }
  return list;
}

export async function send(db, messaging, list, itemId, note, remove, skipDone) {
  const owners = new Map();
  const rolls = [...list.keys()];
  for (let i = 0; i < rolls.length; i += 100) {
    const docs = await db.getAll(...rolls.slice(i, i + 100).map((r) => db.doc("push/" + r)));
    for (const d of docs) {
      if (!d.exists) continue;
      if (skipDone && (d.data().done || []).includes(list.get(d.id) + itemId)) continue;
      (d.data().tokens || []).forEach((t) => owners.set(t, d.id));
    }
  }
  const tokens = [...owners.keys()];
  let sent = 0;
  for (let i = 0; i < tokens.length; i += 500) {
    const part = tokens.slice(i, i + 500);
    const result = await messaging.sendEachForMulticast({
      tokens: part,
      data: { title: note.title, body: note.body, day: note.day || "", tag: note.tag },
      webpush: { headers: { Urgency: "high", TTL: "86400" } }
    });
    sent += result.successCount;
    await Promise.all(result.responses.map((r, n) => {
      const code = r.error?.code || "";
      if (!/registration-token-not-registered|invalid-registration-token/.test(code)) return null;
      return db.doc("push/" + owners.get(part[n])).update({ tokens: remove(part[n]) });
    }));
  }
  return sent;
}

export async function caller(db, uid, email) {
  const roll = String(email || "").split("@")[0].split(".")[0];
  if (!/^\d{6,12}$/.test(roll)) return null;
  const [user, login] = await db.getAll(db.doc("users/" + roll), db.doc("logins/" + roll));
  if (!user.exists || user.data().blocked) return null;
  const ok = login.exists ? user.data().staffUid === uid : email === roll + "@student.example.com";
  return ok ? roll : null;
}

async function once(db, id, sign, now) {
  const mark = db.doc("sent/" + id);
  const before = await mark.get();
  if (before.exists && before.data().sign === sign) return false;
  await mark.set({ sign, at: now.getTime() });
  return true;
}

export async function asked(db, messaging, remove, classId, roll, now = new Date()) {
  const guest = await db.doc(`rooms/${classId}/guests/${roll}`).get();
  const g = guest.exists ? guest.data() : {};
  if (!g.want?.length || !(await once(db, `${classId}_ask_${roll}`, g.want.join("|"), now))) return 0;
  const members = await db.collection("users").where("classId", "==", classId).get();
  const list = new Map(members.docs.filter((d) => ["cr", "dcr"].includes(d.data().role) && !d.data().blocked).map((d) => [d.id, ""]));
  return send(db, messaging, list, "", { title: "Subject request from " + g.name, body: g.want.join(", ") + ". Open Class list to approve.", tag: "ask-" + roll }, remove, false);
}

export async function answered(db, messaging, remove, classId, roll, now = new Date()) {
  const guest = await db.doc(`rooms/${classId}/guests/${roll}`).get();
  if (!guest.exists) return 0;
  const g = guest.data();
  if (!(await once(db, `${classId}_answer_${roll}`, [g.subjects.join("|"), g.no.join("|")].join("/"), now))) return 0;
  const body = [g.subjects.length && "Approved: " + g.subjects.join(", "), g.no.length && "Not approved: " + g.no.join(", ")].filter(Boolean).join(". ");
  if (!body) return 0;
  return send(db, messaging, new Map([[roll, ""]]), "", { title: "Your subject request", body, tag: "answer-" + classId }, remove, false);
}

export async function mayPost(db, uid, email, classId) {
  if (uid === OWNER) return true;
  const roll = String(email || "").split("@")[0].split(".")[0];
  if (!/^\d{6,12}$/.test(roll)) return false;
  const user = await db.doc("users/" + roll).get();
  if (!user.exists) return false;
  const u = user.data();
  return u.staffUid === uid && u.classId === classId && !u.blocked && ["cr", "dcr"].includes(u.role);
}

export async function announce(db, messaging, remove, classId, itemId, now = new Date()) {
  if (!itemId) {
    const mark = db.doc(`sent/${classId}_routine`);
    const last = await mark.get();
    if (last.exists && now.getTime() - last.data().at < 30 * 60 * 1000) return 0;
    await mark.set({ at: now.getTime() });
    const list = await people(db, classId, "", false);
    return send(db, messaging, list, "", { title: "Class routine updated", body: "Open to see the new times.", tag: "routine" }, remove, false);
  }
  const snap = await db.doc(`rooms/${classId}/items/${itemId}`).get();
  if (!snap.exists) return 0;
  const item = snap.data();
  if (item.date < today(now)) return 0;
  const sign = [item.type, item.date, item.time, item.title, item.course].map((x) => x || "").join("|");
  const mark = db.doc(`sent/${classId}_${itemId}`);
  const before = await mark.get();
  if (before.exists && before.data().sign === sign) return 0;
  await mark.set({ sign, at: now.getTime() });
  let title;
  let course = item.course || "";
  let body = line(course, showDay(item.date), showTime(item.time));
  if (item.type === "cancel") {
    const lesson = await db.doc(`rooms/${classId}/classes/${item.classId}`).get();
    if (!lesson.exists) return 0;
    course = lesson.data().name;
    title = "Class cancelled: " + course;
    body = line(showDay(item.date), showTime(lesson.data().start));
  } else {
    title = `${before.exists ? "Changed" : "New"} ${NAMES[item.type] || "notice"}: ${item.title}`;
  }
  const list = await people(db, classId, course, item.type === "holiday");
  return send(db, messaging, list, itemId, { title, body, day: item.date, tag: itemId }, remove, false);
}

export async function remind(db, messaging, remove, now = new Date()) {
  const day = today(now);
  try {
    await db.doc("sent/remind_" + day).create({ at: now.getTime() });
  } catch {
    return 0;
  }
  let sent = 0;
  const rooms = await db.collection("rooms").get();
  for (const room of rooms.docs) {
    const items = await db.collection(`rooms/${room.id}/items`)
      .where("date", ">=", addDays(day, 1)).where("date", "<=", addDays(day, 3)).get();
    for (const doc of items.docs) {
      const item = doc.data();
      const left = [1, 2, 3].find((n) => addDays(day, n) === item.date);
      const wanted = item.type === "assignment" || (["quiz", "exam"].includes(item.type) && left === 1);
      if (!wanted) continue;
      const when = left === 1 ? "tomorrow" : `in ${left} days`;
      const title = item.type === "assignment" ? `Due ${when}: ${item.title}` : `${item.type === "quiz" ? "Quiz" : "Exam"} tomorrow: ${item.title}`;
      const list = await people(db, room.id, item.course, false);
      sent += await send(db, messaging, list, doc.id, {
        title, body: line(item.course, showDay(item.date), showTime(item.time)), day: item.date, tag: "due-" + doc.id
      }, remove, true);
    }
  }
  return sent;
}
