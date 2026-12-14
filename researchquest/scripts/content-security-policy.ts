const crossrefOrigin = "https://api.crossref.org";

function backendSources(value: string | undefined, allowLoopback: boolean) {
  if (!value) return [];
  const url = new URL(value);
  const isLoopback = allowLoopback && /^(?:localhost|127\.0\.0\.1|\[::1\])$/.test(url.hostname);
  if (!(url.protocol === "https:" || (isLoopback && url.protocol === "http:")) ||
    url.username || url.password || url.search || url.hash || url.pathname !== "/") {
    throw new Error("Expected a bare HTTPS Supabase origin for Content-Security-Policy");
  }
  const socket = new URL(url.origin);
  socket.protocol = url.protocol === "https:" ? "wss:" : "ws:";
  return [url.origin, socket.origin];
}

export function contentSecurityPolicy(supabaseUrl: string | undefined, { header = false, allowLoopback = false } = {}) {
  const connect = ["'self'", crossrefOrigin, ...backendSources(supabaseUrl, allowLoopback)];
  return [
    "default-src 'self'",
    "script-src 'self'",
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "font-src 'self' data:",
    `connect-src ${[...new Set(connect)].join(" ")}`,
    "base-uri 'self'",
    "form-action 'self'",
    "object-src 'none'",
    ...(header ? ["frame-ancestors 'none'"] : []),
  ].join("; ") + ";";
}
