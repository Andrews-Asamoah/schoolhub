import { usePullRefresh } from "@/lib/use-pull-refresh";
import { HeaderBackButton } from "@/components/HeaderButtons";
import type { ReactNode } from "react";
import { KeyboardAvoidingView, Platform, View } from "react-native";
import { router, type Href } from "expo-router";
import { Screen } from "@/components/Screen";
import { Card } from "@/components/Surface";
import { Text } from "@/components/Typography";
import { Button } from "@/components/Button";
import { InlineAlert } from "@/components/InlineAlert";
import { SkeletonRow } from "@/components/Skeleton";
import { ErrorState, EmptyState } from "@/components/States";
import { spacing, type, useTheme } from "@/theme/theme";
export function Copy({
  children,
  heading = false,
}: {
  children: ReactNode;
  heading?: boolean;
}) {
  const { colors } = useTheme();
  return (
    <Text
      accessibilityRole={heading ? "header" : undefined}
      style={[
        heading ? type.headline : type.body,
        { color: colors.foreground },
      ]}
    >
      {children}
    </Text>
  );
}
export function TeacherPage({
  title,
  subtitle,
  right,
  children,
  query,
  back = false,
  scroll = true,
}: {
  title: string;
  subtitle?: string;
  right?: ReactNode;
  children: ReactNode;
  back?: boolean;
  scroll?: boolean;
  query?: { isRefetching: boolean; refetch: () => unknown };
}) {
  const pull = usePullRefresh(() => query?.refetch());
  return (
    <KeyboardAvoidingView
      style={{ flex: 1 }}
      behavior={Platform.OS === "ios" ? "padding" : undefined}
    >
      <Screen
        scroll={scroll}
        title={title}
        subtitle={subtitle}
        right={right}
        {...(query ? pull : {})}
        left={back ? <HeaderBackButton /> : undefined}
      >
        <View style={[{ gap: spacing.lg }, !scroll && { flex: 1 }]}>
          {children}
        </View>
      </Screen>
    </KeyboardAvoidingView>
  );
}
/** A request the server refused says why; a dropped connection says to retry. */
function failureMessage(error: unknown) {
  const status = (error as { status?: unknown } | null)?.status;
  if (
    error instanceof Error &&
    typeof status === "number" &&
    status >= 400 &&
    status < 500 &&
    error.message
  )
    return error.message;
  return "Check your connection and try again.";
}
export function QueryState({
  query,
  empty = false,
  children,
}: {
  query: {
    isPending: boolean;
    isError: boolean;
    data?: unknown;
    error?: unknown;
    refetch: () => unknown;
  };
  empty?: boolean;
  children: ReactNode;
}) {
  if (query.isPending)
    return (
      <View accessibilityLabel="Loading teacher data">
        <SkeletonRow />
        <SkeletonRow />
      </View>
    );
  if (query.isError && query.data === undefined)
    return (
      <ErrorState
        title="Unable to load teacher data"
        message={failureMessage(query.error)}
        actionLabel="Retry"
        onAction={() => {
          void query.refetch();
        }}
      />
    );
  if (empty)
    return (
      <EmptyState
        title="Nothing here yet"
        message="No records are available for this selection."
        hue="indigo"
      />
    );
  return <>{children}</>;
}
export function MutationState({
  mutation,
}: {
  mutation: { isError: boolean; isSuccess: boolean };
}) {
  return mutation.isError ? (
    <InlineAlert tone="error">
      The server did not confirm this change. Check the current policy or
      refresh to resolve changed records, then try again.
    </InlineAlert>
  ) : mutation.isSuccess ? (
    <InlineAlert tone="success">Saved successfully.</InlineAlert>
  ) : null;
}
export function Panel({
  title,
  children,
}: {
  title: string;
  children: ReactNode;
}) {
  return (
    <Card>
      <View style={{ gap: spacing.md }}>
        <Copy heading>{title}</Copy>
        {children}
      </View>
    </Card>
  );
}
export function LinkButton({ label, href }: { label: string; href: Href }) {
  return (
    <Button
      label={label}
      variant="secondary"
      onPress={() => router.push(href)}
    />
  );
}
