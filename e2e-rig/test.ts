import { test as base } from '@playwright/test';

export { expect } from '@playwright/test';
export type { Page } from '@playwright/test';

// The rig specs' `test`: Playwright's, with the page's gateway requests sent as Decaid sees them
// from a skin it serves.
//
// Decaid checks the browser `Origin` of its management requests (installing, switching and
// configuring skins and plugins, and every `POST /api/v1/settings`, whose preflight it refuses
// before the body is known) and trusts only its own origins: http on localhost with the port of
// the skin it serves, of its API or of its API docs. On the tablet the skin runs from the port
// Decaid serves it on, so its requests pass. Here the skin runs from the dev server's own port,
// which Decaid refuses with 403 "Extension management is not allowed from this browser origin",
// and the preflight's refusal reaches the page as a fetch that got no answer. So every request of
// the page to the gateway is sent on from here with the API's own origin, and its answer carries
// the page's origin back; the request, its body and Decaid's answer are otherwise unchanged.
// A spec's own `page.route` comes first; WebSockets are not routed and need no origin.

const GATEWAY = 'http://localhost:8080';
/** ms; an install by URL downloads the ZIP before it answers */
const FORWARD_TIMEOUT_MS = 120_000;

export const test = base.extend({
  context: async ({ context }, use) => {
    await context.route(`${GATEWAY}/**`, async (route) => {
      const request = route.request();
      const pageOrigin = request.headers()['origin'];
      let response;
      try {
        response = await route.fetch({
          headers: { ...request.headers(), origin: GATEWAY },
          timeout: FORWARD_TIMEOUT_MS,
        });
      } catch {
        // No gateway, or no answer in time: the page sees a request that failed, as without the route.
        await route.abort('connectionfailed').catch(() => undefined);
        return;
      }
      const headers = { ...response.headers() };
      if (pageOrigin) headers['access-control-allow-origin'] = pageOrigin;
      await route.fulfill({ response, headers }).catch(() => undefined);
    });
    await use(context);
  },
});
