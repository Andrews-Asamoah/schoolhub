import { RoleStack } from "@/components/RoleStack";
import { RegisterSyncProvider } from "@/features/teacher/RegisterSync";

// A deep link to a pushed screen still has the tabs underneath to go back to.
export const unstable_settings = { anchor: "(tabs)" };

export default function TeacherLayout() {
  return (
    <RegisterSyncProvider>
      <RoleStack />
    </RegisterSyncProvider>
  );
}
