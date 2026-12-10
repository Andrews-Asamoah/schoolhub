import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
// These pull in a browser auth client at import time and are irrelevant to the photo.
vi.mock("@/components/school/school-role-switcher", () => ({ useSchoolRole: () => ({ activeRole: "admin" }) }));
vi.mock("@/components/school/student-deletion-panel", () => ({ StudentDeletionPanel: () => null }));
vi.mock("@/components/ui/form-modal", () => ({ FormModal: () => null }));
vi.mock("@/lib/api", () => ({ apiFetch: vi.fn() }));

import { PersonPhotoPicker } from "./person-photo-picker";
import { StudentProfileCard, type StudentProfileData } from "./student-profile-panel";

const base: StudentProfileData = {
  id: "s1",
  studentId: "STU-1",
  admissionNumber: null,
  username: null,
  loginEmail: null,
  status: "ACTIVE",
  admissionDate: null,
  profile: {
    firstName: "Ama",
    lastName: "Mensah",
    otherNames: null,
    gender: "FEMALE",
    dateOfBirth: null,
    nationality: null,
    residentialAddress: null,
    city: null,
    region: null,
    email: null,
    emergencyContactName: null,
    emergencyContactPhone: null,
    emergencyRelationship: null,
  },
  class: null,
  department: null,
  house: null,
  previousSchool: null,
  previousClass: null,
  health: { bloodGroup: null, allergies: null, medicalConditions: null },
  guardians: [],
  subjects: [],
};

describe("student profile card photo", () => {
  it("shows the uploaded photo", () => {
    const html = renderToStaticMarkup(
      <StudentProfileCard data={{ ...base, profile: { ...base.profile, image: "https://files.example/ama.webp" } }} showSubjects={false} />,
    );
    expect(html).toContain('src="https://files.example/ama.webp"');
  });

  it("falls back to initials when the student has no photo", () => {
    const html = renderToStaticMarkup(<StudentProfileCard data={base} showSubjects={false} />);
    expect(html).not.toContain("<img");
    expect(html).toContain("AM");
  });
});

describe("person photo picker", () => {
  it("shows the photo already on file so an edit does not look like it has none", () => {
    const html = renderToStaticMarkup(
      <PersonPhotoPicker file={null} onChange={() => undefined} currentImage="https://files.example/ama.webp" />,
    );
    expect(html).toContain('src="https://files.example/ama.webp"');
    expect(html).toContain("Current photo");
  });

  it("shows no photo block when there is none", () => {
    expect(renderToStaticMarkup(<PersonPhotoPicker file={null} onChange={() => undefined} />)).not.toContain("<img");
  });
});
