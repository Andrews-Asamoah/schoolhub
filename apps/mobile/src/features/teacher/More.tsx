import {
  CalendarDays,
  BookOpen,
  ChartNoAxesColumn,
  GraduationCap,
  ClipboardList,
  Files,
  ReceiptText,
  UsersRound,
} from "lucide-react-native";
import { PortalMenu, SchoolAccountMenu } from "@/components/PortalMenu";
import { TeacherPage } from "./ui";

export default function TeacherMore() {
  return (
    <TeacherPage title="More" back>
      <PortalMenu
        title="Teaching tools"
        hue="violet"
        links={[
          {
            label: "Students",
            href: "/(teacher)/teacher-students",
            icon: GraduationCap,
          },
          {
            label: "Subjects",
            href: "/(teacher)/teacher-subjects",
            icon: BookOpen,
          },
          {
            label: "School reports",
            href: "/(teacher)/teacher-school-reports",
            icon: ChartNoAxesColumn,
          },
          {
            label: "Weekly timetable",
            href: "/(teacher)/teacher-timetable",
            icon: CalendarDays,
          },
          {
            label: "Report recommendations",
            href: "/(teacher)/teacher-report-review",
            icon: ClipboardList,
          },
          {
            label: "Clubs",
            href: "/(teacher)/teacher-clubs",
            icon: UsersRound,
          },
        ]}
      />
      <PortalMenu
        title="School resources"
        hue="amber"
        links={[
          {
            label: "My payroll",
            href: "/(teacher)/teacher-payroll",
            icon: ReceiptText,
          },
          {
            label: "Staff documents",
            href: "/(teacher)/teacher-documents",
            icon: Files,
          },
        ]}
      />
      <SchoolAccountMenu role="teacher" />
    </TeacherPage>
  );
}
