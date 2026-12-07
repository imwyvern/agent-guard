# Documentation site

Keep the documentation, search index and sitemap on their normal public routes. Reserve the decoy routes for synthetic content. A docs site can independently opt into a D4 reference in an existing `/llms.txt`, an HTML comment on selected pages, a robots group, or a machine-readable content preference. Each automatic response change is off by default.

## Select the pages and publish the preference

```js
const docsOptions = {
    lures: {
        llmsTxt: true,
        htmlComment: { paths: ['/docs/integrations'] },
        robots: 'append',
        contentUsage: { 'train-ai': 'n', search: 'y' },
    },
};
```

Merge these options into the host guard configuration. Node and Web append a reference to the configured D4 OpenAPI path to an existing successful `/llms.txt`. A selected HTML page receives a short comment pointing to the D3 notes route. Preserve the original sitemap and keep decoy URLs out of visible navigation. A static build can call `appendLlmsTxt(body, '/api/internal/openapi.json')` directly.

`robots: 'append'` adds `Disallow` lines for the guard's decoy routes to the host's robots file. Use a suitable existing user-agent group. To publish a separate group with both a preference and exclusions, use manual robots mode and generate the group once:

```js
import { aiprefRobotsLines, appendRobots } from '@imwyvern/agent-guard/web';

export function docsRobots(guard, existing) {
    return appendRobots(existing, [
        ...aiprefRobotsLines({ 'train-ai': 'n', search: 'y' }, '*'),
        ...guard.robotsLines(),
    ]);
}
```

An ordinary response with these options receives `Content-Usage: train-ai=n, search=y`. An existing host header takes precedence. IETF AIPREF expresses the publisher's preference. Ignoring it alone produces no event, score or block. Keep access control in the application's authentication and authorization layers.

## Verify delivery and crawler behavior

- Fetch `/llms.txt`, `/docs/integrations` and an unselected page on loopback. Check the D4 reference, the selected-page comment, and the original bytes on the unselected page. With all lures off, `guard.applyLures(request, response)` returns the original response object.
- Check an ordinary decoy response for `X-Robots-Tag: noindex` (with additional directives), `Cache-Control: no-store` and no `Set-Cookie`. Verify that search engines see the host's native 404 on those routes under the configured crawler policy. On Web, use a trusted `crawler.customVerify` for verified identities. The default Web UA bypass alone does not authenticate a crawler.
- With Web Bot Auth enabled, repeat with a valid signature bound to a configured trusted agent. Expect 404, one debug `crawler_bypass` observation and zero decoy exposures. Check ordinary public documentation still loads. [Scenario tests](../../test/unit/lures-scenarios.test.ts) · [Web integration](../edge.md)
