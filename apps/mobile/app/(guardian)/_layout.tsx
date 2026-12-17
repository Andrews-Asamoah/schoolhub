import { RoleStack } from "@/components/RoleStack";
import { GuardianProvider } from "@/features/guardian/context";

// A deep link to a pushed screen still has the tabs underneath to go back to.
export const unstable_settings = { anchor: "(tabs)" };

export default function GuardianLayout() {
  return (
    <GuardianProvider>
      <RoleStack />
    </GuardianProvider>
  );
}
