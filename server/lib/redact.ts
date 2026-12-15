/**
 * Hides personal data in text before it goes to the AI provider, for workspaces whose admins turned on
 * "Hide personal data from the AI". It catches the patterns that are reliably recognisable: email
 * addresses, phone numbers, payment card numbers (checked with the Luhn sum), US Social Security numbers
 * and IBANs. It can't recognise names or addresses written in prose, and files sent for reading (images,
 * PDFs) go as they are.
 */
const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;
const SSN = /\b\d{3}-\d{2}-\d{4}\b/g;
const IBAN = /\b[A-Z]{2}\d{2}(?: ?[A-Z0-9]{4}){2,7}(?: ?[A-Z0-9]{1,3})?\b/g;
const CARD = /\b(?:\d[ -]?){12,18}\d\b/g;
const PHONE = /(?<![\w.])\+?\(?\d[\d\s().-]{7,18}\d(?![\w.])/g;

function luhn(digits: string) {
  let sum = 0;
  for (let i = 0; i < digits.length; i++) {
    let d = Number(digits[digits.length - 1 - i]);
    if (i % 2 === 1) { d *= 2; if (d > 9) d -= 9; }
    sum += d;
  }
  return sum % 10 === 0;
}

export function redactPii(text: string): string {
  if (!text) return text;
  return text
    .replace(EMAIL, "[email]")
    .replace(SSN, "[id number]")
    .replace(IBAN, (m) => (/\d{6,}/.test(m.replace(/\s/g, "")) ? "[bank account]" : m))
    .replace(CARD, (m) => { const d = m.replace(/\D/g, ""); return d.length >= 13 && d.length <= 19 && luhn(d) ? "[card number]" : m; })
    .replace(PHONE, (m) => {
      const d = m.replace(/\D/g, "");
      // Not dates (2026-12-15), times or plain years and amounts.
      if (d.length < 9 || d.length > 15 || /^\d{4}[-/.]\d{1,2}[-/.]\d{1,2}$/.test(m.trim()) || /^\d+$/.test(m.trim()) && !m.trim().startsWith("+")) return m;
      return "[phone]";
    });
}
