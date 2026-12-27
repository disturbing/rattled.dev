# Rattled roadmaps

[![Test](https://github.com/disturbing/rattled.dev/actions/workflows/test.yml/badge.svg)](https://github.com/disturbing/rattled.dev/actions/workflows/test.yml)

Turn a public GitHub project's goals into a cached SVG for its README.
[Browse projects](https://roadmap.rattled.dev) · [File format](FORMAT.md) · [Costs and limits](COSTS.md)

[![Rattle project roadmap](https://roadmap.rattled.dev/disturbing/rattle.svg)](https://roadmap.rattled.dev/disturbing/rattle)

## Embed a roadmap

Choose a project and click **Copy Markdown** or paste this example.

```md
[![Rattle roadmap](https://roadmap.rattled.dev/disturbing/rattle.svg)](https://roadmap.rattled.dev/disturbing/rattle)
```

| Path | Result |
| --- | --- |
| [/{owner}/{repo}](https://roadmap.rattled.dev/disturbing/rattle) | Project page, task links and embed code |
| [/{owner}/{repo}.svg](https://roadmap.rattled.dev/disturbing/rattle.svg) | A snapshot of up to 12 goals |
| [/{owner}/{repo}.json](https://roadmap.rattled.dev/disturbing/rattle.json) | Full index with commit SHA and UTC timestamp |

## Add a project

1. Put [GOALS.md](FORMAT.md) on your public repository’s default branch, or use Rattle goal crates.
2. Add an entry to [src/projects.mjs](src/projects.mjs), such as `{ repo: 'owner/name', format: 'markdown' }`.
3. Run the tests and check the preview locally. Open a PR linking the goals and your project’s open source license.

A maintainer reviews the source and deploys the updated list. No GitHub app, webhook or Cloudflare account is needed to embed a registered project. Unknown projects return 404. The hosted service has a [small polling budget](COSTS.md).

## How refresh works

A Cloudflare Cron Trigger runs at 00:17, 06:17, 12:17 and 18:17 UTC.
The Worker resolves the default branch to a commit, reads the goals at that SHA
and stores the JSON and rendered SVG together in one KV value per project.
The Cloudflare integration can use a preview branch while its first GOALS.md is awaiting merge.
The default branch takes precedence as soon as the file appears.

Readers never trigger GitHub requests. The Worker caches KV reads and sends a
five-minute browser cache lifetime. GitHub's image proxy can add delay.
If a source fails, the scheduled event reports failure and keeps that project's
previous snapshot. Other projects still refresh. Before the first success,
the project returns 503. Check the timestamp on the card for freshness.

## Local development

Use Node.js 22.19 or later. The tests use in-memory fixtures.

```sh
npm ci
npm test
npm run deploy:check
npm run dev
```

Trigger one local sync in another terminal, adjusting the port to Wrangler's URL.
This reads public GitHub files and writes only to local KV.

```sh
curl 'http://localhost:8787/cdn-cgi/handler/scheduled'
open http://localhost:8787/  # or visit in your browser
```

To inspect the bulk KV payload without writing to KV, run `npm run --silent index`.

## Self-host

Create a namespace with `npx wrangler kv namespace create roadmap-snapshots`.
Replace the binding ID and custom domain in [wrangler.jsonc](wrangler.jsonc) with
your own. Adjust the branding in [src/render.mjs](src/render.mjs) and
[src/page.mjs](src/page.mjs), then run `npm run deploy`.
To seed the namespace before the first cron tick, run the following from the checkout.

```sh
node src/index-local.mjs > .wrangler/snapshots.json &&
  npx wrangler kv bulk put .wrangler/snapshots.json --binding SNAPSHOTS --remote
```

The [optional Action](.github/workflows/index.yml) can replace the cron.
See [setup and tradeoffs](COSTS.md#github-actions).

[Apache 2.0](LICENSE)
