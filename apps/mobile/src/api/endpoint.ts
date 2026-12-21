import { File, Paths } from "expo-file-system";
import * as Sharing from "expo-sharing";
import type { z } from "zod";
import { apiBytes, apiFetch, publicFetch } from "@/lib/api";
import {
  assertFeature,
  assertMobileRole,
  type MobileRole,
} from "@/lib/permissions";
import { SessionChangedError } from "@/lib/api-error";
import { sessionStore } from "@/lib/session";

type QueryValue = string | number | boolean | null | undefined;
type Query = Readonly<Record<string, QueryValue | readonly QueryValue[]>>;
export type EndpointQuery = Query;
type BaseOptions = {
  params?: Readonly<Record<string, string>>;
  query?: Query;
  subdomain?: string;
  signal?: AbortSignal;
  /** Only for endpoints declared `idempotent`; sent as the `Idempotency-Key` header. */
  idempotencyKey?: string;
};
type EndpointOptions<TRequest> = BaseOptions & { request?: TRequest };
type EndpointArguments<TRequestSchema extends z.ZodType | undefined> =
  TRequestSchema extends z.ZodType
    ? [
        options: EndpointOptions<z.input<TRequestSchema>> & {
          request: z.input<TRequestSchema>;
        },
      ]
    : [options?: EndpointOptions<never>];
type EndpointScope = "public" | "session" | "discovery" | "tenant";
/** Mirrors the API's accepted idempotency-key format. */
const IDEMPOTENCY_KEY = /^[A-Za-z0-9._:-]{8,128}$/;
export function isValidIdempotencyKey(value: string): boolean {
  return IDEMPOTENCY_KEY.test(value);
}

const publicEndpoints = new Set([
  "GET /schools/public/:subdomain",
  "GET /schools/public/access/:identifier",
  "POST /schools/public/:subdomain/resolve-login",
  "POST /account/password-recovery/request",
  "POST /account/password-recovery/complete",
]);
const sessionEndpoints = new Set(["GET /me", "POST /account/change-password"]);
const discoveryEndpoints = new Set(["GET /schools/roles"]);
const tenantEndpoints = new Set([
  "GET /schools/academic-context",
  "GET /schools/current",
  "GET /schools/current/me/profile",
  "PATCH /schools/current/me/profile",
  "PUT /schools/current/me/avatar",
  "DELETE /schools/current/me/avatar",
]);
const MAX_AVATAR_BYTES = 2 * 1024 * 1024;
const avatarMimeTypes = new Set(["image/jpeg", "image/png", "image/webp"]);
let downloadSequence = 0;

function assertDefinition(
  method: string,
  path: string,
  scope: EndpointScope | undefined,
  roles: readonly MobileRole[],
) {
  if (!path.startsWith("/") || path.startsWith("/api/") || /[?#]/.test(path))
    throw new Error("Endpoint paths must be API-relative route templates.");
  const key = `${method} ${path}`;
  if (/(?:^|\/)(?:external-exams|bece)(?:\/|$)/.test(path)) {
    const supported = [
      "GET /external-exams",
      "GET /external-exams/:id/summary",
      "GET /external-exams/papers/:id",
      "PUT /external-exams/results",
    ];
    if (
      scope ||
      roles.length !== 1 ||
      roles[0] !== "teacher" ||
      !supported.includes(key)
    )
      throw new Error(
        "External examinations require a supported teacher-only endpoint.",
      );
  }
  if (scope === "public" && !publicEndpoints.has(key))
    throw new Error("Unsupported anonymous mobile endpoint.");
  if (scope === "session" && !sessionEndpoints.has(key))
    throw new Error("Unsupported role-independent session endpoint.");
  if (scope === "discovery" && !discoveryEndpoints.has(key))
    throw new Error("Unsupported role-discovery endpoint.");
  if (scope === "tenant" && !tenantEndpoints.has(key))
    throw new Error("Unsupported tenant-scoped mobile endpoint.");
  if (scope && scope !== "discovery" && scope !== "tenant" && roles.length)
    throw new Error("Non-role endpoints cannot declare school roles.");
  if ((scope === "tenant" || !scope) && !roles.length)
    throw new Error("A school endpoint must declare at least one mobile role.");
}

function buildPath(path: string, options: BaseOptions): string {
  const resolved = path.replace(
    /:([A-Za-z][A-Za-z0-9_]*)/g,
    (_, name: string) => {
      const value = options.params?.[name];
      if (value === undefined || value.length === 0)
        throw new Error("A required route parameter is missing.");
      return encodeURIComponent(value);
    },
  );
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(options.query ?? {})) {
    if (Array.isArray(value)) {
      for (const entry of value) {
        if (entry !== null && entry !== undefined)
          search.append(key, String(entry));
      }
    } else if (value !== null && value !== undefined) {
      search.set(key, String(value));
    }
  }
  const query = search.toString();
  return query ? `${resolved}?${query}` : resolved;
}

function assertScope(
  scope: EndpointScope | undefined,
  roles: readonly MobileRole[],
) {
  const session = sessionStore.getSnapshot();
  if (scope === "public") return session;
  if (!session.token || !session.subdomain)
    throw new Error("A school session is required.");
  if (scope === "session") return session;
  if (scope === "discovery") return session;
  assertMobileRole(session.activeRole);
  if (
    session.status !== "ready" ||
    !session.roles.includes(session.activeRole) ||
    !roles.includes(session.activeRole)
  )
    throw new Error("This feature is unavailable for the active role.");
  return session;
}

/** Only this adapter may call the transport; verify-endpoints checks every declaration. */
export function defineEndpoint<
  TResponse,
  TRequestSchema extends z.ZodType | undefined = undefined,
>(definition: {
  method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  path: string;
  roles: readonly MobileRole[];
  scope?: EndpointScope;
  request?: TRequestSchema;
  response: z.ZodType<TResponse>;
  multipart?: (request: z.output<NonNullable<TRequestSchema>>) => FormData;
  /** Writes the server de-duplicates by `Idempotency-Key` (offline retries). */
  idempotent?: boolean;
}) {
  if (
    definition.idempotent &&
    !["POST", "PUT", "PATCH"].includes(definition.method)
  )
    throw new Error("Only write endpoints can be idempotent.");
  assertDefinition(
    definition.method,
    definition.path,
    definition.scope,
    definition.roles,
  );
  return async (
    ...args: EndpointArguments<TRequestSchema>
  ): Promise<TResponse> => {
    const options = args[0] ?? {};
    assertScope(definition.scope, definition.roles);
    if (
      definition.scope !== "public" &&
      /(?:^|\/)(?:external-exams|bece)(?:\/|$)/.test(definition.path)
    )
      assertFeature(sessionStore.getSnapshot().activeRole, "bece");

    const path = buildPath(definition.path, options);
    let body: string | FormData | undefined;
    if (definition.request) {
      const request = definition.request.parse(options.request);
      body = definition.multipart
        ? definition.multipart(request as z.output<NonNullable<TRequestSchema>>)
        : JSON.stringify(request);
    } else if (options.request !== undefined) {
      throw new Error("This endpoint does not accept a request body.");
    }
    if (options.idempotencyKey !== undefined) {
      if (!definition.idempotent)
        throw new Error("This endpoint does not accept an idempotency key.");
      if (!isValidIdempotencyKey(options.idempotencyKey))
        throw new Error("Invalid idempotency key.");
    }
    const init: RequestInit = {
      method: definition.method,
      signal: options.signal,
      ...(options.idempotencyKey === undefined
        ? {}
        : { headers: { "Idempotency-Key": options.idempotencyKey } }),
      ...(body === undefined ? {} : { body }),
    };
    const result =
      definition.scope === "public"
        ? await publicFetch<unknown>(
            path,
            options.subdomain ?? options.params?.subdomain,
            init,
          )
        : await apiFetch<unknown>(path, init);
    return definition.response.parse(result);
  };
}

/** Expo Fetch can read an Expo File directly without constructing an RN Blob. */
export function appendUploadFile(
  body: FormData,
  field: string,
  file: Blob,
  name: string,
  mimeType: string,
) {
  if (file instanceof File) {
    body.append(field, file);
    return;
  }
  body.append(field, file.slice(0, file.size, mimeType), name);
}

/** Uploads a resized profile image as multipart form data. */
export function defineUpload<TResponse>(definition: {
  method: "PUT";
  path: string;
  roles: readonly MobileRole[];
  scope: "tenant";
  field: string;
  response: z.ZodType<TResponse>;
}) {
  assertDefinition(
    definition.method,
    definition.path,
    definition.scope,
    definition.roles,
  );
  return async (input: {
    file: Blob;
    mimeType: string;
    signal?: AbortSignal;
  }): Promise<TResponse> => {
    assertScope(definition.scope, definition.roles);
    if (!avatarMimeTypes.has(input.mimeType))
      throw new Error("Choose a JPEG, PNG, or WebP image.");
    if (!input.file.size || input.file.size > MAX_AVATAR_BYTES)
      throw new Error("The resized profile photo must be under 2 MB.");
    const body = new FormData();
    appendUploadFile(
      body,
      definition.field,
      input.file,
      `profile.${input.mimeType.slice(6)}`,
      input.mimeType,
    );
    const result = await apiFetch<unknown>(definition.path, {
      method: definition.method,
      body,
      signal: input.signal,
    });
    return definition.response.parse(result);
  };
}

const downloadExtensions = {
  "application/pdf": "pdf",
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/webp": "webp",
} as const;
type DownloadMimeType = keyof typeof downloadExtensions;
export function isDownloadMimeType(value: string): value is DownloadMimeType {
  return Object.hasOwn(downloadExtensions, value);
}

/** Shares an authenticated download from the cache and removes the temporary file. */
export function defineDownload(definition: {
  method: "GET";
  path: string;
  roles: readonly MobileRole[];
}) {
  assertDefinition(
    definition.method,
    definition.path,
    undefined,
    definition.roles,
  );
  return async (
    options: BaseOptions & { mimeType?: DownloadMimeType } = {},
  ): Promise<void> => {
    assertScope(undefined, definition.roles);
    const path = buildPath(definition.path, options);
    const mimeType = options.mimeType ?? "application/pdf";
    if (!isDownloadMimeType(mimeType))
      throw new Error("This file type is unavailable on mobile.");
    const extension = downloadExtensions[mimeType];
    const revision = sessionStore.getRevision();
    const bytes = await apiBytes(path, {
      method: definition.method,
      signal: options.signal,
    });
    const filename = `schoolhub-document-${Date.now()}-${++downloadSequence}.${extension}`;
    const file = new File(Paths.cache, filename);
    try {
      await file.write(bytes);
      if (!(await Sharing.isAvailableAsync()))
        throw new Error("File sharing is not available on this device.");
      if (sessionStore.getRevision() !== revision)
        throw new SessionChangedError();
      await Sharing.shareAsync(file.uri, {
        dialogTitle:
          mimeType === "application/pdf" ? "Share PDF" : "Share document",
        mimeType,
      });
    } finally {
      if (file.exists) await file.delete();
    }
  };
}
