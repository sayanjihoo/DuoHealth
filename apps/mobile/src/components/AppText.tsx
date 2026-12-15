import { Text, type TextProps } from "react-native";
import { scaleTextStyle, useTextScale } from "@/state/textSize";
import { colors, type as typeScale } from "@/theme/tokens";

type Variant = keyof typeof typeScale;
type Tone =
  | "ink"
  | "muted"
  | "faint"
  | "primary"
  | "danger"
  | "success"
  | "onPrimary"
  | "onMidnight"
  | "onMidnightMuted"
  | "lime";

const toneColor: Record<Tone, string> = {
  ink: colors.ink,
  muted: colors.inkMuted,
  faint: colors.inkFaint,
  primary: colors.primary,
  danger: colors.danger,
  success: colors.success,
  onPrimary: colors.onPrimary,
  onMidnight: colors.onMidnight,
  onMidnightMuted: colors.onMidnightMuted,
  lime: colors.lime,
};

/**
 * How far the phone's own font setting may grow already large text: body text grows freely,
 * a 44 pt time or a 32 pt title would otherwise not fit the screen at 200%.
 */
const maxOsScale: Partial<Record<Variant, number>> = { time: 1.3, title1: 1.4, title2: 1.6 };

/** Screen and section titles are headings for screen readers (VoiceOver «Заголовки»). */
const headings: Partial<Record<Variant, true>> = { title1: true, title2: true };

export interface AppTextProps extends TextProps {
  variant?: Variant;
  tone?: Tone;
}

/** All interface text: the type scale, the in-app text size and the phone's font setting. */
export function AppText({ variant = "body", tone = "ink", style, ...props }: AppTextProps) {
  const scale = useTextScale();
  return (
    <Text
      accessibilityRole={headings[variant] ? "header" : undefined}
      maxFontSizeMultiplier={maxOsScale[variant]}
      {...props}
      style={scaleTextStyle([typeScale[variant], { color: toneColor[tone] }, style], scale)}
    />
  );
}
