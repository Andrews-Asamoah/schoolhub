import {
  createStudentSchema,
  updateStudentRecordSchema,
  type CreateStudentInput,
} from "@schoolhub/shared";
import type { StudentProfileData } from "@/components/school/student-profile-panel";

/**
 * Form values for editing a student, taken from the student's full record.
 *
 * The directory list only carries a few fields, so building the form from it left
 * nationality, address, emergency contact and health details blank — and saving then
 * wrote those blanks over the stored values. Always start an edit from the full record.
 */
export function studentFormValuesFrom(detail: StudentProfileData) {
  const profile = detail.profile;
  return {
    firstName: profile.firstName,
    lastName: profile.lastName,
    otherNames: profile.otherNames ?? "",
    gender: (profile.gender ?? "MALE") as CreateStudentInput["gender"],
    dateOfBirth: profile.dateOfBirth ? profile.dateOfBirth.slice(0, 10) : "",
    nationality: profile.nationality ?? "",
    residentialAddress: profile.residentialAddress ?? "",
    city: profile.city ?? "",
    region: profile.region ?? "",
    emergencyContactName: profile.emergencyContactName ?? "",
    emergencyContactPhone: profile.emergencyContactPhone ?? "",
    emergencyRelationship: profile.emergencyRelationship ?? "",
    bloodGroup: detail.health.bloodGroup ?? "",
    allergies: detail.health.allergies ?? "",
    medicalConditions: detail.health.medicalConditions ?? "",
    departmentId: detail.department?.id ?? "",
    houseId: detail.house?.id ?? "",
    status: detail.status,
  };
}

const fieldLabels: Record<string, string> = {
  firstName: "First name",
  lastName: "Last name",
  dateOfBirth: "Date of birth",
  guardians: "Guardians",
};

/**
 * Validates the form for the API. A failure becomes one readable sentence rather than the
 * raw list of validation issues that `schema.parse` throws.
 */
export function parseStudentPayload(editing: boolean, values: unknown) {
  const result = (editing ? updateStudentRecordSchema : createStudentSchema).safeParse(values);
  if (result.success) return result.data;
  const issue = result.error.issues[0];
  const label = issue ? fieldLabels[String(issue.path[0])] : undefined;
  const message = issue?.message ?? "Check the student details and try again.";
  throw new Error(label && !message.startsWith(label) ? `${label}: ${message}` : message);
}
