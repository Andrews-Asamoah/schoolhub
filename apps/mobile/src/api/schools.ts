import { z } from "zod";
import { defineEndpoint } from "./endpoint";
// Shape verified against SchoolsService.getMemberRoles; no shared response schema exists.
export const schoolRolesSchema = z.object({
  primaryRole: z.string(),
  roles: z.array(z.string()),
});
export const getSchoolRoles = defineEndpoint({
  method: "GET",
  path: "/schools/roles",
  roles: ["teacher", "student", "guardian"],
  scope: "discovery",
  response: schoolRolesSchema,
});

/** The school's name and contact details, for printed and shared documents. */
export const getCurrentSchool = defineEndpoint({
  method: "GET",
  path: "/schools/current",
  roles: ["teacher", "student", "guardian"],
  scope: "tenant",
  response: z.object({
    name: z.string(),
    code: z.string().nullish(),
    motto: z.string().nullish(),
    address: z.string().nullish(),
    phone: z.string().nullish(),
    email: z.string().nullish(),
    website: z.string().nullish(),
  }),
});
