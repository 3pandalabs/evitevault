// node scripts/help-check.mjs: the panda helper picks the right answer, typos
// included, and admits when it has none.
import assert from "node:assert";
import { registerHooks } from "node:module";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";

const src = new URL("../src/", import.meta.url);
registerHooks({
  resolve(spec, ctx, next) {
    if (!spec.startsWith("@/")) return next(spec, ctx);
    const url = new URL(spec.slice(2) + ".ts", src);
    return next(existsSync(fileURLToPath(url)) ? url.href : spec, ctx);
  },
});
const { matchTopics } = await import("../src/lib/help/match.ts");
const { TOPICS, STARTERS } = await import("../src/lib/help/topics.ts");

const CASES = {
  "how does rsvpvault work": "start",
  "how do I create an invitation": "create",
  "how do I add guests": "guests",
  "how do I track rsvps": "rsvp",
  "do my guests need an app": "guestaccount",
  "how do I share the invitation link": "share",
  "can I make a video invitation": "video",
  "what is a greeting card": "greetings",
  "can guests send a cash gift": "gifts",
  "how does chip in work": "chipin",
  "how does the photo album work": "album",
  "can I add a co host": "cohost",
  "can I send a reminder": "reminders",
  "can guests vote on the date": "poll",
  "i forgot my pasword": "login",
  "delete my account": "delete",
  "how do I contact you": "contact",
  "what is the weather in paris": null,
  "asdf qwer": null,
  "": null,
};
let bad = 0;
for (const [q, want] of Object.entries(CASES)) {
  const got = matchTopics(q, TOPICS)[0]?.id ?? null;
  if (got !== want) {
    bad++;
    console.error(`"${q}": wanted ${want}, got ${got}`);
  }
}
assert.equal(new Set(TOPICS.map((t) => t.id)).size, TOPICS.length);
for (const id of STARTERS) assert(TOPICS.some((t) => t.id === id), id);
for (const t of TOPICS) assert.equal(matchTopics(t.q, TOPICS)[0]?.id, t.id, `its own question: ${t.q}`);
assert.equal(bad, 0);
console.log(`ok: ${Object.keys(CASES).length} questions, ${TOPICS.length} topics`);
