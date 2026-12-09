import { Text, type TextProps } from "react-native";
import { colors, type as typeScale } from "@/theme/tokens";

type Variant = keyof typeof typeScale;
type Tone = "ink" | "muted" | "faint" | "primary" | "danger" | "success" | "onPrimary";

const toneColor: Record<Tone, string> = {
  ink: colors.ink,
  muted: colors.inkMuted,
  faint: colors.inkFaint,
  primary: colors.primary,
  danger: colors.danger,
  success: colors.success,
  onPrimary: colors.onPrimary,
};

export interface AppTextProps extends TextProps {
  variant?: Variant;
  tone?: Tone;
}

export function AppText({ variant = "body", tone = "ink", style, ...props }: AppTextProps) {
  return <Text {...props} style={[typeScale[variant], { color: toneColor[tone] }, style]} />;
}
