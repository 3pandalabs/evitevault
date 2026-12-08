import { test } from "node:test";
import assert from "node:assert/strict";
import { redactUrl, serializeRequest } from "./logRedact.js";

test("query values are redacted, keys kept", () => {
  assert.equal(
    redactUrl("/public/events/abc/rsvp?t=7b1e0c9a-1111-2222-3333-444455556666"),
    "/public/events/abc/rsvp?t=[redacted]",
  );
  assert.equal(redactUrl("/admin/users?q=someone@example.com&x=1"), "/admin/users?q=[redacted]&x=[redacted]");
  assert.equal(redactUrl("/health?"), "/health");
});

test("co-host invite tokens in the path are redacted", () => {
  assert.equal(redactUrl("/cohost-invites/secret-token"), "/cohost-invites/[redacted]");
  assert.equal(redactUrl("/webhooks/gelato/whtoken123"), "/webhooks/gelato/[redacted]");
  assert.equal(redactUrl("/cohost-invites/secret-token/accept"), "/cohost-invites/[redacted]/accept");
});

test("ordinary paths pass through", () => {
  assert.equal(redactUrl("/events/123/guests"), "/events/123/guests");
  assert.equal(redactUrl(undefined), "");
});

test("serializer drops the client address", () => {
  const out = serializeRequest({ method: "GET", url: "/x?t=abc", hostname: "api.rsvpvault.3pandalabs.com" });
  assert.deepEqual(out, { method: "GET", url: "/x?t=[redacted]", hostname: "api.rsvpvault.3pandalabs.com" });
  assert.equal(JSON.stringify(out).includes("abc"), false);
});
