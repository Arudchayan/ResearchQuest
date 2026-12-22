import { expect, test as base } from "@playwright/test";

/** Calls that would read or write account data on a hosted backend. */
const isDataRequest = (url: URL) =>
  /\.supabase\.(co|in)$/.test(url.hostname) || /^\/(rest|auth|functions|storage|realtime)\/v1\//.test(url.pathname);
const isExternal = (url: URL) => url.hostname !== "127.0.0.1";

/**
 * Test for demo-mode specs: nothing leaves the dev server, and any attempt to
 * reach a data backend fails the test. Public lookups are blocked quietly.
 */
export const test = base.extend({
  context: async ({ context }, use) => {
    const attempts: string[] = [];
    await context.route(isExternal, (route) => {
      const url = new URL(route.request().url());
      if (isDataRequest(url)) attempts.push(url.href);
      return route.abort();
    });
    await context.routeWebSocket(isExternal, (socket) => {
      attempts.push(socket.url());
      void socket.close();
    });
    await use(context);
    expect(attempts, "demo mode must not call a data backend").toEqual([]);
  },
});

export { expect };
