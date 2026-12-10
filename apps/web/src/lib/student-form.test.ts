import { describe, expect, it } from "vitest";
import type { StudentProfileData } from "@/components/school/student-profile-panel";
import { parseStudentPayload, studentFormValuesFrom } from "./student-form";

const record: StudentProfileData = {
  id: "s1",
  studentId: "STU-1",
  admissionNumber: "ABC260001",
  username: null,
  loginEmail: null,
  status: "SUSPENDED",
  admissionDate: null,
  profile: {
    firstName: "Ama",
    lastName: "Mensah",
    otherNames: null,
    gender: "FEMALE",
    dateOfBirth: "2012-04-09T00:00:00.000Z",
    nationality: "Togolese",
    residentialAddress: "12 Palm Street",
    city: "Accra",
    region: "Greater Accra",
    email: null,
    emergencyContactName: "Kofi Mensah",
    emergencyContactPhone: "0240000000",
    emergencyRelationship: "Uncle",
  },
  class: null,
  department: { id: "dept-1", name: "Primary" },
  house: { id: "house-1", name: "Blue" },
  previousSchool: null,
  previousClass: null,
  health: { bloodGroup: "O+", allergies: "Peanuts", medicalConditions: "Asthma" },
  guardians: [],
  subjects: [],
};

describe("studentFormValuesFrom", () => {
  it("keeps the stored address, emergency contact, nationality and health details", () => {
    const values = studentFormValuesFrom(record);
    expect(values).toMatchObject({
      nationality: "Togolese",
      residentialAddress: "12 Palm Street",
      city: "Accra",
      region: "Greater Accra",
      emergencyContactName: "Kofi Mensah",
      emergencyContactPhone: "0240000000",
      emergencyRelationship: "Uncle",
      bloodGroup: "O+",
      allergies: "Peanuts",
      medicalConditions: "Asthma",
      departmentId: "dept-1",
      houseId: "house-1",
      status: "SUSPENDED",
      gender: "FEMALE",
      dateOfBirth: "2012-04-09",
    });
  });

  it("turns missing values into empty strings the form can show", () => {
    const values = studentFormValuesFrom({
      ...record,
      department: null,
      house: null,
      profile: { ...record.profile, nationality: null, city: null },
      health: { bloodGroup: null, allergies: null, medicalConditions: null },
    });
    expect(values).toMatchObject({ nationality: "", city: "", bloodGroup: "", departmentId: "", houseId: "" });
  });
});

describe("parseStudentPayload", () => {
  it("sends an unchanged edit back with every stored value intact", () => {
    const payload = parseStudentPayload(true, studentFormValuesFrom(record));
    expect(payload).toMatchObject({
      nationality: "Togolese",
      residentialAddress: "12 Palm Street",
      emergencyContactName: "Kofi Mensah",
      bloodGroup: "O+",
      allergies: "Peanuts",
      status: "SUSPENDED",
    });
  });

  it("reports a bad date as a readable message, not a list of issues", () => {
    expect(() => parseStudentPayload(true, { ...studentFormValuesFrom(record), dateOfBirth: "09/04/2012" })).toThrow(
      "Date of birth: Format: YYYY-MM-DD",
    );
  });

  it("explains a missing name when creating", () => {
    expect(() => parseStudentPayload(false, { firstName: "", lastName: "X", dateOfBirth: "2012-04-09", guardians: [] })).toThrow(
      "First name is required",
    );
  });
});
