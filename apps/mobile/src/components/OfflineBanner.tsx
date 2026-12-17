import { WifiOff } from "lucide-react-native";
import { View } from "react-native";
import { Text } from "@/components/Typography";
import { formatUpdated } from "@/lib/dates";
import { useOffline } from "@/lib/network-status";
import { queryClient } from "@/lib/query-client";
import { modulePalette } from "@/theme/palette";
import { radius, spacing, type, useTheme } from "@/theme/theme";

export function OfflineNotice({
  offline,
  updatedAt,
}: {
  offline: boolean;
  /** When the oldest information on screen was fetched. */
  updatedAt?: number;
}) {
  const { scheme } = useTheme();
  const p = modulePalette("amber", scheme);
  if (!offline) return null;
  return (
    <View
      accessibilityLiveRegion="polite"
      style={{
        backgroundColor: p.tint,
        padding: spacing.md,
        marginBottom: spacing.md,
        borderRadius: radius.md,
        flexDirection: "row",
        gap: spacing.md,
        alignItems: "center",
      }}
    >
      <WifiOff color={p.ink} size={20} accessibilityElementsHidden />
      <Text style={[type.caption, { color: p.ink, flex: 1 }]}>
        {updatedAt
          ? `You’re offline. Last updated ${formatUpdated(updatedAt)}.`
          : "You’re offline. Connect to refresh school information."}
      </Text>
    </View>
  );
}

function OfflineStatus() {
  const times = queryClient
    .getQueryCache()
    .findAll({ type: "active" })
    .map((query) => query.state.dataUpdatedAt)
    .filter(Boolean);
  return (
    <OfflineNotice
      offline
      updatedAt={times.length ? Math.min(...times) : undefined}
    />
  );
}

export function OfflineBanner() {
  return useOffline() ? <OfflineStatus /> : null;
}
