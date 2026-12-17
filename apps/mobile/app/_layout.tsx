// Per-weight imports: the package's root entry would bundle all 18 font files (~6 MB).
import { Inter_400Regular } from "@expo-google-fonts/inter/400Regular";
import { Inter_500Medium } from "@expo-google-fonts/inter/500Medium";
import { Inter_600SemiBold } from "@expo-google-fonts/inter/600SemiBold";
import { useFonts } from "expo-font";
import { BottomSheetModalProvider } from "@gorhom/bottom-sheet";
import { PersistQueryClientProvider } from "@tanstack/react-query-persist-client";
import { Stack } from "expo-router";
import * as SplashScreen from "expo-splash-screen";
import { StatusBar } from "expo-status-bar";
import { useEffect, useState } from "react";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { AnimatedSplash } from "@/components/AnimatedSplash";
import { openPortalTool } from "@/lib/portal-tools";
import { ToastProvider, useToast } from "@/components/Toast";
import { persistOptions, queryClient } from "@/lib/query-client";
import { useSession, onSessionEvent } from "@/lib/session";
import { restoreSession, retrySession } from "@/lib/restore-session";
import { onlineManager } from "@tanstack/react-query";
import { connectQueryLifecycle } from "@/lib/query-lifecycle";
import { canEnterRole, isAuthorizedSession } from "@/lib/permissions";
import { useSchoolPush } from "@/features/shared/push";
import { ThemeProvider, useTheme } from "@/theme/theme";

void SplashScreen.preventAutoHideAsync();
connectQueryLifecycle();

export { AppErrorBoundary as ErrorBoundary } from "@/components/AppErrorBoundary";

function openPushUpdates() {
  openPortalTool("/notifications");
}

function Shell() {
  const { isDark, reduceMotion } = useTheme();
  const session = useSession();
  const { show } = useToast();
  useSchoolPush(openPushUpdates);
  // Ask the server to confirm an offline session as soon as it can.
  useEffect(() => {
    if (!session.offline) return;
    const verify = () => void retrySession().catch(() => undefined);
    const unsubscribe = onlineManager.subscribe((online) => {
      if (online) verify();
    });
    const timer = setInterval(verify, 60_000);
    return () => {
      unsubscribe();
      clearInterval(timer);
    };
  }, [session.offline]);
  useEffect(
    () =>
      onSessionEvent((event) => {
        const messages = {
          unauthorized: "Your session has expired. Please sign in again.",
          "password-change-required": "Set a new password to continue.",
          "subscription-inactive":
            "School access is paused. Please contact your school administrator.",
          "two-factor-required":
            "Additional verification is required. Sign out and contact your school administrator.",
        };
        show({ message: messages[event.type], tone: "error" });
      }),
    [show],
  );
  const ready = isAuthorizedSession(session);
  return (
    <>
      <StatusBar style={isDark ? "light" : "dark"} />
      <Stack
        screenOptions={{
          headerShown: false,
          animation: reduceMotion ? "none" : "fade",
          contentStyle: { backgroundColor: "transparent" },
        }}
      >
        <Stack.Screen name="index" />
        <Stack.Screen name="password-recovery-link" />
        <Stack.Protected guard={!ready}>
          <Stack.Screen name="(auth)" />
        </Stack.Protected>
        <Stack.Protected guard={ready}>
          <Stack.Screen name="(shared)" />
        </Stack.Protected>
        <Stack.Protected guard={canEnterRole(session, "teacher")}>
          <Stack.Screen name="(teacher)" />
        </Stack.Protected>
        <Stack.Protected guard={canEnterRole(session, "student")}>
          <Stack.Screen name="(student)" />
        </Stack.Protected>
        <Stack.Protected guard={canEnterRole(session, "guardian")}>
          <Stack.Screen name="(guardian)" />
        </Stack.Protected>
      </Stack>
    </>
  );
}

export default function RootLayout() {
  const [fontsLoaded, fontError] = useFonts({
    Inter_400Regular,
    Inter_500Medium,
    Inter_600SemiBold,
  });
  const session = useSession();
  useEffect(() => {
    void restoreSession();
  }, []);

  const ready = fontsLoaded && session.status !== "loading";
  const [splashDone, setSplashDone] = useState(false);
  if (fontError) throw fontError;
  if (!ready) return null;

  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <SafeAreaProvider>
        <ThemeProvider>
          <PersistQueryClientProvider
            client={queryClient}
            persistOptions={persistOptions}
          >
            <BottomSheetModalProvider>
              <ToastProvider>
                <Shell />
              </ToastProvider>
            </BottomSheetModalProvider>
          </PersistQueryClientProvider>
        </ThemeProvider>
        {splashDone ? null : (
          <AnimatedSplash onFinish={() => setSplashDone(true)} />
        )}
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}
