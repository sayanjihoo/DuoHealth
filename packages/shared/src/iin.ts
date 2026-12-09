/**
 * ИИН (individual identification number of Kazakhstan): 12 digits, the main patient key in MyDoc.
 * We never store it — it only passes through to MyDoc — and always mask it in the UI.
 */

const IIN_RE = /^\d{12}$/;
const WEIGHTS_1 = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11];
const WEIGHTS_2 = [3, 4, 5, 6, 7, 8, 9, 10, 11, 1, 2];

export function isIinFormat(value: string): boolean {
  return IIN_RE.test(value);
}

/** Official control-digit check. Used only as a soft hint: MyDoc remains the source of truth. */
export function hasValidIinChecksum(iin: string): boolean {
  if (!isIinFormat(iin)) return false;
  const digits = [...iin].map(Number);
  const weighted = (weights: number[]): number =>
    weights.reduce((sum, w, i) => sum + w * (digits[i] ?? 0), 0) % 11;
  let control = weighted(WEIGHTS_1);
  if (control === 10) control = weighted(WEIGHTS_2);
  if (control === 10) return false;
  return control === digits[11];
}

/** "900101300123" → "••••••••0123". */
export function maskIin(iin: string): string {
  const digits = iin.replace(/\D/g, "");
  if (digits.length <= 4) return "•".repeat(digits.length);
  return `${"•".repeat(digits.length - 4)}${digits.slice(-4)}`;
}
