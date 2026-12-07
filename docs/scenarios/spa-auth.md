# SPA with an authentication API

A staging marker in a JavaScript banner lets the application recognize a later replay at its login API. Loading the bundle or opening a source map is an ordinary read. The marker grants no access and the real login handler retains control of authentication.

## Register the build marker

Set `AG_CANARY_SECRET` in the build environment and the server's secret store. Use the same registry and environment on both sides. From a source checkout with the CLI built, register one placement per intended rotation and keep its output in a private build directory.

```sh
mkdir -p .build-private
node dist/cli/main.js canary new --env staging --placement 'SPA:bundle-banner#token' \
  --registry .build-private/agent-guard.canaries.json > .build-private/banner-entry.json
```

Read that entry in the build script. Pass the resulting string to the bundler's JavaScript banner option before it generates source maps or calculates asset hashes. This preserves mappings and integrity metadata. For an HTML template, select `format: 'html'` and insert the comment in the generated shell. Only the inert comment belongs in the public build.

```js
import { readFileSync } from 'node:fs';
import { spaBundleComment } from '@imwyvern/agent-guard';

const entry = JSON.parse(readFileSync('.build-private/banner-entry.json', 'utf8'));
const banner = spaBundleComment({ token: entry.token, endpoint: '/api/internal/auth/login' });
export const bundleOptions = { banner: { js: banner }, sourcemap: true };
```

## Keep the real and decoy routes separate

Mount the guard before the authentication router. On Node HTTP or Express, install a bounded host body parser first so the guard can inspect the parsed login body. Merge the following options into your guard configuration. Keep the generated registry private and retain previous placements for as long as old bundles remain in circulation.

```js
const authOptions = {
    mode: 'detect',
    env: 'staging',
    canary: {
        secret: process.env.AG_CANARY_SECRET,
        registry: '.build-private/agent-guard.canaries.json',
    },
    decoys: { paths: { D5: '/api/internal/auth/login' } },
    canaryScan: { bodyPaths: ['/api/auth/*'] },
};
```

The application owns `POST /api/auth/login`. Reserve `/api/internal/auth/login` exclusively for the isolated D5 responder. Its synthetic response carries `noindex` and `no-store` and sets no session cookie. On Web/Edge, supply the registry as an in-memory object on the server. A verified crawler or trusted Web Bot Auth request to D5 receives the host's 404 bypass.

## Verify the placement locally

1. Run `agent-guard lint <placement-file>` on the rendered banner and inspect the final bundle to confirm the minifier kept it. The CLI also checks all built-in placements.
2. Against a local app, submit both a successful and a failed human login. Compare status, body and session behavior with the guard disabled. Both requests should produce zero alerts.
3. Repeat with the registered banner token as the password. Expect one `canary_replay` carrying the placement and the host's ordinary login result. The token itself must grant no access. The [scenario tests](../../test/unit/lures-scenarios.test.ts) cover both paths.
4. Compare the same routes with guard off and on in Lighthouse. The repository's `npm run lhci` exercises the local demo pages on desktop and mobile. For the SPA itself, repeat on the login shell with equivalent production builds, compare median performance, accessibility, best-practices and SEO scores, and inspect LCP, TBT and CLS. Check the gated comparisons before claiming zero regression for that build. [Lighthouse runner](../../bench/lighthouse.ts)
