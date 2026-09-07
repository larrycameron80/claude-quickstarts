import { test } from "node:test";
import assert from "node:assert/strict";
import { redact, containsPii } from "../src/governance/pii";

test("redacts email addresses", () => {
  const { text, counts } = redact("reach ops@apexrealty.example today");
  assert.equal(text, "reach [EMAIL] today");
  assert.equal(counts.email, 1);
});

test("redacts phone numbers", () => {
  const { text, counts } = redact("call +1 415 555 0101 now");
  assert.ok(text.includes("[PHONE]"), text);
  assert.equal(counts.phone, 1);
});

test("redacts long account/card numbers before phone matching", () => {
  const { text, counts } = redact("card 4111111111111111 on file");
  assert.equal(text, "card [NUMBER] on file");
  assert.equal(counts.number, 1);
  assert.equal(counts.phone, 0);
});

test("leaves clean text untouched", () => {
  const input = "send the growth playbook";
  const { text, counts } = redact(input);
  assert.equal(text, input);
  assert.equal(counts.email + counts.phone + counts.number, 0);
});

test("containsPii is stable across repeated calls (no lastIndex drift)", () => {
  const s = "email a@b.co";
  assert.equal(containsPii(s), true);
  assert.equal(containsPii(s), true);
  assert.equal(containsPii("nothing here"), false);
  assert.equal(containsPii("nothing here"), false);
});
