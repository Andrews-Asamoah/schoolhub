/** Better Auth's Admin plugin role is global; grant only its support capability to school admins. */
export function authRoleForSchoolRoles(roles: readonly string[]): "schoolSupportAdmin" | "user" {
  return roles.some((role) => role === "owner" || role === "admin")
    ? "schoolSupportAdmin"
    : "user";
}
