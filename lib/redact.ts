/**
 * Keeps identifiers we have no use for (serials, account and document numbers,
 * addresses) out of what gets sent or saved, even if the model transcribes them.
 */

const PATTERNS = [
  // "Serial No: 7716-150…", "S/N AB1234", "MPAN 12000…"
  /\b(serial( ?(no|number))?|s\/n|mpan|mprn|account( ?(no|number))?)\b\.?\s*[:#]?\s*(?=[A-Z\/-]*\d)[A-Z0-9][A-Z0-9\/-]{4,}/gi,
  // Card-length and supply-point numbers.
  /\b\d(?:[ -]?\d){11,}\b/g,
  // UK postcodes.
  /\b[A-Z]{1,2}\d[A-Z\d]? ?\d[A-Z]{2}\b/g,
];

function scrub(text: string, patterns: RegExp[]): string {
  const cut = patterns.reduce((out, pattern) => out.replace(pattern, ""), text);
  // Only tidy up after a removal, so readings like "-18°C" are left as written.
  if (cut === text) return text;
  return cut
    .replace(/\s{2,}/g, " ")
    .replace(/^[\s,;:·-]+|[\s,;:·-]+$/g, "");
}

export const redact = (text: string) => scrub(text, PATTERNS);
