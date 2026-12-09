/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** App version from package.json, injected by vite.config.ts. */
  readonly LWH_VERSION: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
