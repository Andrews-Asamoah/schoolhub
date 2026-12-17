import { Check, Moon, Sun, SunMoon } from "lucide-react-native";
import { useState } from "react";
import { Pressable } from "react-native";
import { spacing, type, useTheme, type ThemePreference } from "@/theme/theme";
import { Dialog } from "./Dialogs";
import { HeaderIconButton } from "./HeaderButtons";
import { Text } from "./Typography";

const options = [
  { value: "system", label: "Match device", Icon: SunMoon },
  { value: "light", label: "Light", Icon: Sun },
  { value: "dark", label: "Dark", Icon: Moon },
] as const satisfies readonly {
  value: ThemePreference;
  label: string;
  Icon: typeof Sun;
}[];

/** App-bar control for choosing the appearance. */
export function ThemeButton() {
  const { colors, preference, setPreference } = useTheme();
  const [open, setOpen] = useState(false);
  const current =
    options.find((option) => option.value === preference) ?? options[0];
  return (
    <>
      <HeaderIconButton
        label={`Theme: ${current.label}`}
        onPress={() => setOpen(true)}
      >
        <current.Icon size={20} color={colors.foreground} />
      </HeaderIconButton>
      {open ? (
        <Dialog visible title="Appearance" onClose={() => setOpen(false)}>
          {options.map(({ value, label, Icon }) => (
            <Pressable
              key={value}
              accessibilityRole="radio"
              accessibilityLabel={label}
              accessibilityState={{ checked: value === current.value }}
              onPress={() => {
                setPreference(value);
                setOpen(false);
              }}
              style={{
                minHeight: 48,
                flexDirection: "row",
                alignItems: "center",
                gap: spacing.md,
              }}
            >
              <Icon size={20} color={colors.foreground} />
              <Text style={[type.body, { color: colors.foreground, flex: 1 }]}>
                {label}
              </Text>
              {value === current.value ? (
                <Check size={20} color={colors.primary} />
              ) : null}
            </Pressable>
          ))}
        </Dialog>
      ) : null}
    </>
  );
}
