import type { LucideIcon } from "lucide-react-native";
import type { ColorValue } from "react-native";

type IconProps = { color: ColorValue; size: number; focused: boolean };

export function tabIcon(Icon: LucideIcon) {
  return function TabIcon({ color, size, focused }: IconProps) {
    return (
      <Icon
        color={color as string}
        size={size}
        strokeWidth={focused ? 2.4 : 1.9}
      />
    );
  };
}
