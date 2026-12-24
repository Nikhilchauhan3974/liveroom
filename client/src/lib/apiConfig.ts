/**
 * Base URL for backend API calls, used only when the frontend is deployed
 * on a separate origin from the API server (e.g. Render Static Site for the
 * client + Render Web Service for the server).
 *
 * Defaults to "" so local Vite dev keeps using the vite.config.ts proxy
 * (/api and /socket.io → localhost:3000) unchanged.
 */
export const VITE_API_URL = (import.meta.env.VITE_API_URL ?? '').replace(/\/+$/, '');

/**
 * Prefix a relative API path with VITE_API_URL when set.
 *   apiBase('/api/health') → 'https://api.example.com/api/health'
 *   apiBase('/api/health') → '/api/health'              (when VITE_API_URL is unset)
 */
export function apiBase(path: string): string {
  return `${VITE_API_URL}${path}`;
}
