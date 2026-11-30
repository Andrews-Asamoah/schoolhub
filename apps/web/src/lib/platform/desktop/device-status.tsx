import { useEffect } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useSession } from "@/lib/auth-client";
import { registerDesktopDevice } from "./session";
import { toast } from "@/components/ui/toaster";

export default function DesktopDeviceStatus() {
  const { data: session } = useSession();
  if (!session?.user || session.user.mustChangePassword) return null;
  return <Installation key={session.session.id} />;
}
function Installation() {
  const queryClient = useQueryClient();
  useEffect(() => {
    let active = true;
    void registerDesktopDevice().then(() => {
      if (active) void queryClient.invalidateQueries({ queryKey: ["sync-devices"] });
    }).catch((error: unknown) => {
      if (active) toast.error(typeof error === "string" ? error : error instanceof Error ? error.message : "Could not register this installation.");
    });
    return () => { active = false; };
  }, [queryClient]);
  // Device registration is a background task. Its success must not insert a
  // full-width strip above the school workspace; failures use the global toast.
  return null;
}
