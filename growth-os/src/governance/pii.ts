/**
 * PII redaction — privacy by design.
 *
 * Anything that leaves the trust boundary for a model provider is redacted
 * first. This is a data-minimization control (GDPR Art. 5(1)(c)): the
 * orchestrator only needs the *shape* of a contact's journey to choose a next
 * action, not their raw email or phone number.
 *
 * @see https://gdpr-info.eu/art-5-gdpr/
 */

const EMAIL = /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g;
// E.164-ish and common formatted phone numbers.
const PHONE = /(?<!\d)(\+?\d[\d\s().-]{7,}\d)(?!\d)/g;
// Long digit runs that look like card / account numbers.
const LONG_DIGITS = /(?<!\d)\d{12,19}(?!\d)/g;

export interface RedactionResult {
  text: string;
  /** Count of each kind of redaction performed, for the audit log. */
  counts: { email: number; phone: number; number: number };
}

/** Replace PII with typed placeholders and report what was removed. */
export function redact(input: string): RedactionResult {
  const counts = { email: 0, phone: 0, number: 0 };
  let text = input.replace(EMAIL, () => {
    counts.email += 1;
    return "[EMAIL]";
  });
  // Card/account numbers before generic phone so long runs are typed correctly.
  text = text.replace(LONG_DIGITS, () => {
    counts.number += 1;
    return "[NUMBER]";
  });
  text = text.replace(PHONE, () => {
    counts.phone += 1;
    return "[PHONE]";
  });
  return { text, counts };
}

/** True if the string still appears to contain email or phone PII. */
export function containsPii(input: string): boolean {
  // Reset lastIndex: EMAIL/PHONE carry the global flag and .test() is stateful.
  EMAIL.lastIndex = 0;
  PHONE.lastIndex = 0;
  return EMAIL.test(input) || PHONE.test(input);
}
