/**
 * Phones travel through the system as digits with the country prefix: "77771234567"
 * (the format POST /patients expects in cl_phone). GET /patients returns them as
 * "+7 777 123 45 67", and the filter format is undocumented, so search tries variants.
 */

/** Normalises user input to digits with the country prefix, or null if it is not a phone. */
export function normalizePhone(input: string, defaultCountryPrefix = "7"): string | null {
  let digits = input.replace(/\D/g, "");
  if (defaultCountryPrefix === "7") {
    // Kazakhstan / Russia: local trunk prefix "8" and 10-digit numbers without the prefix.
    if (digits.length === 11 && digits.startsWith("8")) digits = `7${digits.slice(1)}`;
    if (digits.length === 10 && digits.startsWith("7")) digits = `7${digits}`;
  }
  if (digits.length < 11 || digits.length > 15) return null;
  if (defaultCountryPrefix === "7" && digits.startsWith("7") && digits.length !== 11) return null;
  return digits;
}

/** "77771234567" → "+7 777 123 45 67". Other countries fall back to "+<digits>". */
export function formatPhone(normalized: string): string {
  const d = normalized.replace(/\D/g, "");
  if (d.length === 11 && d.startsWith("7")) {
    return `+7 ${d.slice(1, 4)} ${d.slice(4, 7)} ${d.slice(7, 9)} ${d.slice(9, 11)}`;
  }
  return `+${d}`;
}

/** "77771234567" → "+7 777 ••• •• 67" — safe to show in lists and logs. */
export function maskPhone(normalized: string): string {
  const d = normalized.replace(/\D/g, "");
  if (d.length === 11 && d.startsWith("7")) {
    return `+7 ${d.slice(1, 4)} ••• •• ${d.slice(9, 11)}`;
  }
  return `+${"•".repeat(Math.max(0, d.length - 2))}${d.slice(-2)}`;
}

/** Variants to try in GET /patients?phone= because the filter format is not documented. */
export function phoneSearchVariants(normalized: string): string[] {
  const variants = [normalized, `+${normalized}`, formatPhone(normalized)];
  if (normalized.length === 11 && normalized.startsWith("7"))
    variants.push(`8${normalized.slice(1)}`);
  return [...new Set(variants)];
}
