/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** Base origin of the backend API, e.g. https://api.liveroom.com */
  readonly VITE_API_URL?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
