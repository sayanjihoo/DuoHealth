import { StyleSheet, type StyleProp, type TextStyle } from "react-native";
import { create } from "zustand";
import { readPref, writePref } from "@/lib/prefs";

/**
 * Text size chosen in the app, on top of the phone's own setting (Dynamic Type / font scale):
 * many patients are older and do not know where that setting is on their phone.
 */
export type TextSize = "normal" | "large" | "xlarge";

export const TEXT_SCALE: Record<TextSize, number> = { normal: 1, large: 1.15, xlarge: 1.3 };

const KEY = "mydoc.textSize";

const isTextSize = (v: unknown): v is TextSize =>
  typeof v === "string" && Object.prototype.hasOwnProperty.call(TEXT_SCALE, v);

export const useTextSize = create<{ size: TextSize; setSize(size: TextSize): void }>((set) => ({
  size: "normal",
  setSize(size) {
    set({ size });
    void writePref(KEY, size);
  },
}));

export async function restoreTextSize(): Promise<void> {
  const stored = await readPref(KEY);
  if (isTextSize(stored)) useTextSize.setState({ size: stored });
}

export function useTextScale(): number {
  return TEXT_SCALE[useTextSize((s) => s.size)];
}

/** The same style with font size, line height and letter spacing multiplied by `scale`. */
export function scaleTextStyle(style: StyleProp<TextStyle>, scale: number): TextStyle {
  const flat = StyleSheet.flatten(style) ?? {};
  if (scale === 1) return flat;
  return {
    ...flat,
    ...(typeof flat.fontSize === "number" ? { fontSize: Math.round(flat.fontSize * scale) } : {}),
    ...(typeof flat.lineHeight === "number"
      ? { lineHeight: Math.round(flat.lineHeight * scale) }
      : {}),
    ...(typeof flat.letterSpacing === "number"
      ? { letterSpacing: flat.letterSpacing * scale }
      : {}),
  };
}
