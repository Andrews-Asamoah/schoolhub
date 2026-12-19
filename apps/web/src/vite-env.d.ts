/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** Comma-separated domains whose first label names a school, or `none`. */
  readonly VITE_TENANT_ROOT_DOMAINS?: string;
}
