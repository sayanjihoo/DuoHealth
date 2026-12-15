import { useWindowDimensions } from "react-native";
import { layout } from "@/theme/tokens";

/** Desktop browser or tablet: wider than a phone held upright. */
export function useWide(): boolean {
  return useWindowDimensions().width >= layout.wide;
}
