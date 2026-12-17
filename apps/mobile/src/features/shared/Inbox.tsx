import { useState } from "react";
import { HeaderOverrideContext } from "@/components/navigation-context";
import { SegmentedControl } from "@/components/SegmentedControl";
import Announcements from "../../../app/(shared)/announcements";
import Notifications from "../../../app/(shared)/notifications";
import Messages from "./Messages";

const sections = [
  { value: "messages", label: "Messages" },
  { value: "announcements", label: "Notices" },
  { value: "notifications", label: "Alerts" },
] as const;
const screens = {
  messages: Messages,
  announcements: Announcements,
  notifications: Notifications,
};

/** Messages, announcements and notifications in one place. */
export default function Inbox() {
  const [section, setSection] = useState<keyof typeof screens>("messages");
  const Current = screens[section];
  return (
    <HeaderOverrideContext.Provider
      value={{
        title: "Inbox",
        below: (
          <SegmentedControl
            accessibilityLabel="Inbox section"
            value={section}
            onChange={setSection}
            options={sections}
          />
        ),
      }}
    >
      <Current />
    </HeaderOverrideContext.Provider>
  );
}
