import { connect } from "../lib/firebase.mjs";
import { remind } from "../lib/push.mjs";

export default async () => {
  const fb = connect();
  if (!fb) return;
  const sent = await remind(fb.db, fb.messaging, fb.remove);
  console.log("Reminders sent:", sent);
};

export const config = { schedule: "0 13 * * *" };
