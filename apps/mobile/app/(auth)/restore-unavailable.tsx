import { useState } from "react";
import { router } from "expo-router";
import { Button } from "@/components/Button";
import { ConfirmDialog } from "@/components/Dialogs";
import { draftCount } from "@/lib/drafts";
import { pendingRegisterCount } from "@/lib/register-queue";
import { useSession } from "@/lib/session";
import { Screen } from "@/components/Screen";
import { Text } from "@/components/Typography";
import { retrySession } from "@/lib/restore-session";
import { signOut } from "@/lib/sign-out";

export default function RestoreUnavailableScreen() {
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const { subdomain } = useSession();
  const [warning, setWarning] = useState<string | null>(null);

  async function confirmSignOut() {
    let lost = "Any unsynced registers and unsaved marks on this device";
    try {
      const [queued, drafts] = await Promise.all([
        pendingRegisterCount(subdomain ?? ""),
        draftCount(subdomain ?? ""),
      ]);
      lost = `${queued} unsynced register${queued === 1 ? "" : "s"} and ${drafts} unsaved draft${drafts === 1 ? "" : "s"}`;
    } catch {
      // Unreadable storage: keep the general wording.
    }
    setWarning(`${lost} will be permanently deleted.`);
  }

  async function retry() {
    setBusy(true);
    setFailed(false);
    try {
      await retrySession();
      router.replace("/");
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Screen title="Reconnect to schoolHub">
      <Text>
        Connect to the internet so schoolHub can verify your saved session.
      </Text>
      {failed ? (
        <Text accessibilityRole="alert">schoolHub is still unreachable.</Text>
      ) : null}
      <Button label="Try again" loading={busy} onPress={() => void retry()} />
      <Button
        label="Sign out and clear offline changes"
        variant="secondary"
        disabled={busy}
        onPress={() => void confirmSignOut()}
      />
      <ConfirmDialog
        visible={warning !== null}
        title="Sign out and lose offline work?"
        message={warning ?? ""}
        confirmLabel="Delete and sign out"
        destructive
        onClose={() => setWarning(null)}
        onConfirm={() => {
          setWarning(null);
          void signOut()
            .catch(() => undefined)
            .finally(() => router.replace("/"));
        }}
      />
    </Screen>
  );
}
