// wa.me wants digits only: no +, spaces, brackets or dashes.
//
// A bare 10-digit number is ambiguous (an Indian mobile without 91, a US
// number without 1), and guessing a country code would silently open a chat
// with the wrong person. So:
//  - 11+ digits: already carries a country code, used as is;
//  - 0 + an Indian mobile (0 then 6-9 then 9 digits): clearly Indian (the
//    domestic trunk prefix; no US number looks like that) -> 91 + the 10;
//  - a bare 10-digit number starting 6-9 when the host's market is India
//    (API users.market) -> 91 + the 10;
//  - anything else: null, and the caller falls back to WhatsApp's contact
//    picker, where the host chooses (mildly less convenient, never wrong).
// US behaviour is unchanged: a bare 10-digit US number still opens the picker.

const INDIAN_MOBILE = /^[6-9]\d{9}$/;

export function whatsappNumber(phone: string | null | undefined, market?: string | null): string | null {
  if (!phone) return null;
  const digits = phone.replace(/\D/g, "");
  if (digits.length === 11 && digits.startsWith("0") && INDIAN_MOBILE.test(digits.slice(1))) return `91${digits.slice(1)}`;
  if (digits.length >= 11) return digits;
  if (market === "IN" && INDIAN_MOBILE.test(digits)) return `91${digits}`;
  return null;
}

export function whatsappUrl(message: string, phone?: string | null, market?: string | null): string {
  const num = whatsappNumber(phone, market);
  const text = encodeURIComponent(message);
  return num ? `https://wa.me/${num}?text=${text}` : `https://wa.me/?text=${text}`;
}
