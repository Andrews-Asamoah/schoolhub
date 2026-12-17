import { Stack } from "expo-router";
import { useTheme } from "@/theme/theme";
import { NavEntryContext } from "./navigation-context";

/**
 * One native stack per role: the tabs at the bottom, every other screen pushed
 * above them with the platform transition and back gesture.
 */
export function RoleStack() {
  const { colors, reduceMotion } = useTheme();
  return (
    <NavEntryContext.Provider value="detail">
      <Stack
        screenOptions={{
          headerShown: false,
          animation: reduceMotion ? "none" : "default",
          contentStyle: { backgroundColor: colors.background },
        }}
      >
        <Stack.Screen name="(tabs)" />
      </Stack>
    </NavEntryContext.Provider>
  );
}
