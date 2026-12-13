import { lstatSync, statSync } from "node:fs";
import { dirname } from "node:path";

/** A marker pauses MyDoc. An unavailable control directory also pauses it. */
export function isMyDocPaused(marker: string | undefined): boolean {
  if (!marker) return false;
  try {
    lstatSync(marker);
    return true;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") return true;
    try {
      return !statSync(dirname(marker)).isDirectory();
    } catch {
      return true;
    }
  }
}
