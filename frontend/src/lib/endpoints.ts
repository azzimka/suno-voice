function trimTrailingSlash(url: string): string {
  return url.trim().replace(/\/+$/, "");
}

const API_BASE = trimTrailingSlash(import.meta.env.VITE_API_BASE_URL ?? "");
const WS_BASE_OVERRIDE = trimTrailingSlash(import.meta.env.VITE_WS_BASE_URL ?? "");

/**
 * Resolves an API path against `VITE_API_BASE_URL` when deployed separately
 * (e.g. Cloudflare Pages -> Oracle Cloud), or uses same-origin relative paths locally.
 */
export function apiUrl(path: string): string {
  const normalized = path.startsWith("/") ? path : `/${path}`;
  return API_BASE ? `${API_BASE}${normalized}` : normalized;
}

/**
 * Resolves a WebSocket path against `VITE_WS_BASE_URL` or `VITE_API_BASE_URL`
 * (upgrading http/https to ws/wss), or falls back to the current window host locally.
 */
export function wsUrl(path: string): string {
  const normalized = path.startsWith("/") ? path : `/${path}`;

  if (WS_BASE_OVERRIDE) {
    return `${WS_BASE_OVERRIDE}${normalized}`;
  }

  if (API_BASE) {
    const wsBase = API_BASE.replace(/^https:\/\//i, "wss://").replace(/^http:\/\//i, "ws://");
    return `${wsBase}${normalized}`;
  }

  const proto = window.location.protocol === "https:" ? "wss:" : "ws:";
  return `${proto}//${window.location.host}${normalized}`;
}
