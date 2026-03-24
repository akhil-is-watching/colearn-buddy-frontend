/**
 * API origin for REST (`fetch`) and Socket.IO (same host/port as the Nest server).
 *
 * Resolution order:
 * 1. `import.meta.env.VITE_API_URL` — set at bundle time via `define` in [build.ts](../../build.ts)
 * 2. `process.env.VITE_API_URL` / `process.env.REACT_APP_API_URL` — available when inlined by the bundler or dev
 * 3. Default `http://localhost:3000`
 *
 * **Development:** e.g. `VITE_API_URL=http://localhost:3000 bun run dev`
 *
 * **CORS:** the Nest app enables HTTP CORS from `CORS_ORIGIN` (often `*` in dev); WebSocket uses its own gateway CORS.
 * Point the browser at an origin allowed by the server when not using `*`.
 */
export function getApiOrigin(): string {
  const fromMeta = import.meta.env?.VITE_API_URL?.trim();
  if (fromMeta) return stripTrailingSlash(fromMeta);

  const fromProcess =
    typeof process !== "undefined"
      ? (process.env.VITE_API_URL?.trim() ?? process.env.REACT_APP_API_URL?.trim())
      : undefined;
  if (fromProcess) return stripTrailingSlash(fromProcess);

  return "http://localhost:3000";
}

function stripTrailingSlash(url: string): string {
  return url.replace(/\/$/, "");
}
