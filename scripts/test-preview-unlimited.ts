import assert from "node:assert/strict";
import test from "node:test";
import {
  emailMatchesPreviewUnlimitedAllowlist,
  previewUnlimitedEmailList,
  sessionGenRemaining,
} from "../worker/preview-unlimited.ts";

test("empty allowlist matches nobody", () => {
  assert.deepEqual(previewUnlimitedEmailList(undefined), []);
  assert.deepEqual(previewUnlimitedEmailList(""), []);
  assert.deepEqual(previewUnlimitedEmailList("   "), []);
  assert.equal(emailMatchesPreviewUnlimitedAllowlist("", "someone@example.com"), false);
  assert.equal(emailMatchesPreviewUnlimitedAllowlist(undefined, "someone@example.com"), false);
});

test("case-insensitive full-email match only", () => {
  const raw = "Tester.User@Example.COM";
  assert.equal(emailMatchesPreviewUnlimitedAllowlist(raw, "tester.user@example.com"), true);
  assert.equal(emailMatchesPreviewUnlimitedAllowlist(raw, "TESTER.USER@EXAMPLE.COM"), true);
  assert.equal(emailMatchesPreviewUnlimitedAllowlist(raw, "other@example.com"), false);
  // Must not match a public email_hint.
  assert.equal(emailMatchesPreviewUnlimitedAllowlist(raw, "t***@example.com"), false);
  assert.equal(emailMatchesPreviewUnlimitedAllowlist(raw, null), false);
  assert.equal(emailMatchesPreviewUnlimitedAllowlist(raw, ""), false);
});

test("comma-separated list and leftover whitespace", () => {
  const raw = " alpha@example.com , BETA@example.com ";
  assert.deepEqual(previewUnlimitedEmailList(raw), ["alpha@example.com", "beta@example.com"]);
  assert.equal(emailMatchesPreviewUnlimitedAllowlist(raw, "beta@example.com"), true);
});

test("session remaining stays non-exhausted when unlimited", () => {
  assert.equal(sessionGenRemaining(3, 0, false), 3);
  assert.equal(sessionGenRemaining(3, 3, false), 0);
  assert.equal(sessionGenRemaining(3, 9, false), 0);
  assert.equal(sessionGenRemaining(3, 9, true), 3);
  assert.equal(sessionGenRemaining(3, 0, true), 3);
  assert.equal(sessionGenRemaining(0, 0, true), 1);
});
